// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { Store } from '@tanstack/store';
import { FolderOpen, Globe, ImageIcon, Type, X } from 'lucide-react';
import { requestWebResource, resourceAddress, webAddress } from '../../core/plugins/webResource';
import React, { useEffect, useRef, useState } from 'react';
import {
  BUILTIN_FALLBACK_ICON_SPECS,
  type ContentCaptionLayout,
  fitSingleLineText,
  layoutContentCaption,
  resolveContentTypography,
} from '../../core/geometry/fallbackVisuals';
import {
  computeBoxDimensions,
  estimateTextWidth,
} from '../../core/geometry/textLayout';
import {
  type BuiltinFallbackIcon,
  type ContentPayload,
  type FallbackRepresentation,
  formatMediaDuration,
  getNodeContent,
  inferFileGlyphIcon,
  isGenericClipboardAutoName,
  resolveFallbackRepresentation,
} from '../../core/model/content';
import {
  createId,
  getFreeRootIds,
  inferFreeNodePresentation,
  isFreeRootNode,
} from '../../core/model/document';
import type { AssetMeta, AttachedFile, MapDocument, MindNode, Point } from '../../core/model/types';
import type { ContentTextStyle, MindMapixPlugin } from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import {
  getCachedAssetObjectUrl,
  mapRepository,
} from '../../io/storage/mapRepository';

export const MEDIA_CONTENT_PLUGIN_ID = 'media-content';
const MAX_MEDIA_ASSET_BYTES = 25 * 1024 * 1024; // 25 МБ локально
const P2P_MEDIA_ASSET_LIMIT_BYTES = 10 * 1024 * 1024; // 10 МБ для WebRTC P2P-стриминга

interface MediaPlaybackState {
  playingAudioOwnerId: string | null;
  activeVideoModal: {
    ownerId: string;
    assetId: string;
    title?: string;
  } | null;
  notice: string | null;
}

const mediaPlaybackStore = new Store<MediaPlaybackState>({
  playingAudioOwnerId: null,
  activeVideoModal: null,
  notice: null,
});

let sharedAudioEl: HTMLAudioElement | null = null;

function toggleInlineAudioPlayback(mapId: string, ownerId: string, assetId: string): void {
  if (typeof Audio === 'undefined') return;
  const currentOwner = mediaPlaybackStore.state.playingAudioOwnerId;
  if (currentOwner === ownerId && sharedAudioEl) {
    sharedAudioEl.pause();
    sharedAudioEl = null;
    mediaPlaybackStore.setState((prev) => ({ ...prev, playingAudioOwnerId: null }));
    return;
  }

  if (sharedAudioEl) {
    sharedAudioEl.pause();
    sharedAudioEl = null;
  }

  const url = getCachedAssetObjectUrl(mapId, assetId);
  if (!url) return;

  const audio = new Audio(url);
  sharedAudioEl = audio;
  mediaPlaybackStore.setState((prev) => ({ ...prev, playingAudioOwnerId: ownerId }));

  const clear = () => {
    if (sharedAudioEl === audio) {
      sharedAudioEl = null;
    }
    mediaPlaybackStore.setState((prev) =>
      prev.playingAudioOwnerId === ownerId ? { ...prev, playingAudioOwnerId: null } : prev,
    );
  };
  audio.onended = clear;
  audio.onerror = clear;
  void audio.play().catch(clear);
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function stripFileExtension(name: string): string {
  return name.replace(/\.[a-z0-9]{1,6}$/i, '').trim();
}

function renderCaptionWorldSvg(cap: ContentCaptionLayout, textColor: string): React.ReactNode {
  return (
    <text
      x={0}
      y={cap.lines.length === 1 ? cap.firstBaselineY : undefined}
      textAnchor="middle"
      fontFamily={`${cap.fontFamily}, sans-serif`}
      fontSize={cap.fontSize}
      fontWeight={cap.fontWeight}
      fontStyle={cap.fontStyle}
      fill={textColor}
      fillOpacity={cap.opacity}
      pointerEvents="none"
    >
      {cap.lines.length === 1
        ? cap.lines[0]
        : cap.lines.map((ln, idx) => (
            <tspan key={idx} x={0} y={cap.firstBaselineY + idx * cap.lineHeight}>
              {ln}
            </tspan>
          ))}
    </text>
  );
}

function buildCaptionStandaloneSvg(cap: ContentCaptionLayout | null, textColor: string): string {
  if (!cap) return '';
  const inner =
    cap.lines.length === 1
      ? escapeXml(cap.lines[0]!)
      : cap.lines
          .map(
            (ln, idx) =>
              `<tspan x="0" y="${(cap.firstBaselineY + idx * cap.lineHeight).toFixed(1)}">${escapeXml(ln)}</tspan>`,
          )
          .join('');
  const yAttr = cap.lines.length === 1 ? ` y="${cap.firstBaselineY.toFixed(1)}"` : '';
  return `<text x="0"${yAttr} text-anchor="middle" font-family="${escapeXml(cap.fontFamily)}, sans-serif" font-size="${cap.fontSize}" font-weight="${cap.fontWeight}" font-style="${cap.fontStyle}" fill="${escapeXml(textColor)}">${inner}</text>`;
}

function isRealBrowserMediaDecoderAvailable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (typeof navigator !== 'undefined' && /jsdom|happy-dom/i.test(navigator.userAgent || '')) {
    return false;
  }
  return true;
}

function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  try {
    const b64 = dataUrl.slice(commaIdx + 1);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out.byteLength > 64 ? out : null;
  } catch {
    return null;
  }
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('Не удалось прочитать файл'));
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Пытается извлечь реальный кадр (poster) и длительность из видеофайла в браузере.
 * Если кодек не содержит видеодорожки, недоступен или среда headless — безопасно возвращает `null` («видео без кадра»).
 */
async function tryExtractVideoPosterFrame(objectUrl: string): Promise<{
  posterBytes: Uint8Array | null;
  width?: number;
  height?: number;
  durationSec?: number;
}> {
  if (!objectUrl || typeof document === 'undefined') {
    return { posterBytes: null };
  }

  return await new Promise((resolve) => {
    let settled = false;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    const finish = (res: {
      posterBytes: Uint8Array | null;
      width?: number;
      height?: number;
      durationSec?: number;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore cleanup errors in headless DOM
      }
      resolve(res);
    };

    const timer = setTimeout(() => finish({ posterBytes: null }), 750);

    const captureCurrentFrame = () => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const dur =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
      if (!vw || !vh) {
        finish({ posterBytes: null, durationSec: dur });
        return;
      }
      try {
        const scale = Math.min(1, 480 / vw, 360 / vh);
        const cw = Math.max(2, Math.round(vw * scale));
        const ch = Math.max(2, Math.round(vh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish({ posterBytes: null, width: vw, height: vh, durationSec: dur });
          return;
        }
        ctx.drawImage(video, 0, 0, cw, ch);
        const bytes = dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.86));
        finish({
          posterBytes: bytes,
          width: vw,
          height: vh,
          durationSec: dur,
        });
      } catch {
        finish({ posterBytes: null, width: vw, height: vh, durationSec: dur });
      }
    };

    video.onerror = () => finish({ posterBytes: null });
    video.onloadeddata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const seekTarget = dur > 0.2 ? Math.min(0.15, dur * 0.1) : 0;
      if (seekTarget > 0) {
        video.onseeked = captureCurrentFrame;
        try {
          video.currentTime = seekTarget;
          return;
        } catch {
          // fallback to immediate frame capture
        }
      }
      captureCurrentFrame();
    };

    try {
      video.src = objectUrl;
      video.load();
    } catch {
      finish({ posterBytes: null });
    }
  });
}

function triggerAssetDownload(mapId: string, assetId: string, fallbackName: string): void {
  if (typeof document === 'undefined') return;
  const url = getCachedAssetObjectUrl(mapId, assetId);
  if (!url) return;
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackName || 'download';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export interface IngestedContentUnit {
  content: ContentPayload;
  fallbackRepresentation: FallbackRepresentation;
  assetMeta: AssetMeta;
  extraAssetMetas?: AssetMeta[];
}

export async function ingestFileToContentUnit(
  mapId: string,
  file: File,
  options?: { forFreeNode?: boolean },
): Promise<IngestedContentUnit | null> {
  if (file.size <= 0) {
    return null;
  }
  if (file.size > MAX_MEDIA_ASSET_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    mediaPlaybackStore.setState((prev) => ({
      ...prev,
      notice: `Файл «${file.name}» (${sizeMb} МБ) превышает лимит 25 МБ и не был добавлен.`,
    }));
    return null;
  }
  if (file.size > P2P_MEDIA_ASSET_LIMIT_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    mediaPlaybackStore.setState((prev) => ({
      ...prev,
      notice: `Файл «${file.name}» (${sizeMb} МБ) сохранён локально, но файлы > 10 МБ не передаются по P2P.`,
    }));
  }

  const forFreeNode = Boolean(options?.forFreeNode);
  const mime = (file.type || '').toLowerCase();
  const lowerName = (file.name || '').toLowerCase();
  const isImg =
    mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/.test(lowerName);
  const isAud =
    mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/.test(lowerName);
  const isVid =
    mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|avi)$/.test(lowerName);

  const bytes = await readBlobBytes(file);
  const contentType = isImg ? 'image' : isAud ? 'audio' : isVid ? 'video' : 'file';
  const assetId = createId({
    entity: 'asset',
    pluginId: MEDIA_CONTENT_PLUGIN_ID,
    origin: 'manual',
    contentType,
  });
  const effectiveMime =
    mime ||
    (isImg
      ? 'image/png'
      : isAud
        ? 'audio/mpeg'
        : isVid
          ? 'video/mp4'
          : 'application/octet-stream');
  const objectUrl = await mapRepository.saveSingleAsset(
    mapId,
    assetId,
    bytes,
    effectiveMime,
  );

  const strippedName = stripFileExtension(file.name);
  const hasMeaningfulFileName = Boolean(file.name?.trim()) && !isGenericClipboardAutoName(file.name);
  const branchCaption = hasMeaningfulFileName && strippedName ? strippedName : undefined;
  // Если вставляется реальный именованный файл (а не сырой буферный `image.png` / `blob`), показываем его имя файла
  const freeFileNameLabel =
    forFreeNode && hasMeaningfulFileName ? file.name.trim() : undefined;

  if (isImg) {
    let width = 160;
    let height = 108;
    // Быстрое чтение реальных размеров PNG из заголовка IHDR (0 мс без ожидания декодера)
    if (
      bytes.byteLength >= 24 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const pw = dv.getUint32(16, false);
      const ph = dv.getUint32(20, false);
      if (pw > 0 && ph > 0 && pw <= 16384 && ph <= 16384) {
        width = pw;
        height = ph;
      }
    } else if (objectUrl && typeof Image !== 'undefined' && isRealBrowserMediaDecoderAvailable()) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 350);
        const img = new Image();
        img.onload = () => {
          clearTimeout(timer);
          width = img.naturalWidth || 160;
          height = img.naturalHeight || 108;
          resolve();
        };
        img.onerror = () => {
          clearTimeout(timer);
          resolve();
        };
        img.src = objectUrl;
      });
    }

    const assetMeta: AssetMeta = {
      id: assetId,
      mimeType: effectiveMime,
      byteSize: bytes.byteLength,
      width,
      height,
      originalName: file.name || undefined,
    };
    const imageText = forFreeNode ? freeFileNameLabel : branchCaption;
    return {
      content: { type: 'image', assetId, width, height, mimeType: effectiveMime },
      fallbackRepresentation: {
        visual: { kind: 'asset', assetId },
        ...(imageText ? { text: imageText } : {}),
      },
      assetMeta,
    };
  }

  const assetMeta: AssetMeta = {
    id: assetId,
    mimeType: effectiveMime,
    byteSize: bytes.byteLength,
    originalName: file.name || undefined,
  };

  if (isAud) {
    const audioText = forFreeNode ? freeFileNameLabel : branchCaption;
    return {
      content: { type: 'audio', assetId, mimeType: effectiveMime },
      fallbackRepresentation: {
        visual: { kind: 'icon', icon: 'speaker' },
        ...(audioText ? { text: audioText } : {}),
      },
      assetMeta,
    };
  }

  if (isVid) {
    const extracted =
      objectUrl && isRealBrowserMediaDecoderAvailable()
        ? await tryExtractVideoPosterFrame(objectUrl)
        : { posterBytes: null };
    const videoText = forFreeNode ? freeFileNameLabel : branchCaption;

    if (extracted.posterBytes) {
      const posterAssetId = createId({
        entity: 'asset',
        pluginId: MEDIA_CONTENT_PLUGIN_ID,
        origin: 'manual',
        contentType: 'image',
      });
      await mapRepository.saveSingleAsset(
        mapId,
        posterAssetId,
        extracted.posterBytes,
        'image/jpeg',
      );
      const posterMeta: AssetMeta = {
        id: posterAssetId,
        mimeType: 'image/jpeg',
        byteSize: extracted.posterBytes.byteLength,
        width: extracted.width,
        height: extracted.height,
      };
      return {
        content: {
          type: 'video',
          assetId,
          posterAssetId,
          width: extracted.width,
          height: extracted.height,
          durationSec: extracted.durationSec,
          mimeType: effectiveMime,
        },
        fallbackRepresentation: {
          visual: { kind: 'asset', assetId: posterAssetId },
          ...(videoText ? { text: videoText } : {}),
        },
        assetMeta,
        extraAssetMetas: [posterMeta],
      };
    }

    return {
      content: {
        type: 'video',
        assetId,
        width: extracted.width,
        height: extracted.height,
        durationSec: extracted.durationSec,
        mimeType: effectiveMime,
      },
      fallbackRepresentation: {
        visual: { kind: 'icon', icon: forFreeNode ? 'video' : 'play' },
        ...(videoText ? { text: videoText } : {}),
      },
      assetMeta,
    };
  }

  // Произвольный нетекстовый файл (zip-архив, PDF, таблица, код, бинарный пакет и т.п.)
  const glyphIcon = inferFileGlyphIcon(file.name, effectiveMime);
  const fileLabel = hasMeaningfulFileName ? file.name.trim() : undefined;
  return {
    content: {
      type: 'file',
      assetId,
      fileName: file.name || undefined,
      mimeType: effectiveMime,
      byteSize: bytes.byteLength,
    },
    fallbackRepresentation: {
      visual: { kind: 'icon', icon: glyphIcon },
      ...(fileLabel ? { text: fileLabel } : {}),
    },
    assetMeta,
  };
}

/**
 * Компактный медальон векторного глифа (с опциональным именем файла под иконкой, без внешней рамки в покое)
 * для нетекстового «Свободного узла», не представимого в виде картинки (динамик, видео без кадра, zip-архив, файл, таблица, код).
 */
function measureFreeGlyphDimensions(
  rawLabel?: string,
  textStyle?: ContentTextStyle,
): { width: number; height: number } {
  const clean = rawLabel?.trim() ?? '';
  if (!clean) {
    return { width: 56, height: 56 };
  }
  const typo = resolveContentTypography(textStyle, 11.5);
  const lw = estimateTextWidth(
    clean,
    typo.fontSize,
    typo.fontFamily,
    typo.fontWeight,
    typo.fontStyle === 'italic',
  );
  const width = Math.max(68, Math.min(280, Math.ceil(lw + 16)));
  const cap = layoutContentCaption({
    text: clean,
    maxWidth: width - 8,
    containerHeight: 1000,
    minVisualHeight: 0,
    bottomPad: 5,
    textStyle,
    defaultFontSize: 11.5,
  });
  return {
    width,
    height: Math.max(74, 50 + (cap ? cap.bandHeight : 22)),
  };
}

const FreeNodeGlyphMedallionSvg: React.FC<{
  widgetKind: 'audio' | 'video' | 'file';
  icon: BuiltinFallbackIcon;
  width: number;
  height: number;
  label?: string;
  accentColor: string;
  textColor: string;
  textStyle?: ContentTextStyle;
  isDark: boolean;
  isActive?: boolean;
  onActivate?: () => void;
}> = ({
  widgetKind,
  icon,
  width,
  height,
  label,
  accentColor,
  textColor,
  textStyle,
  isDark,
  isActive = false,
  onActivate,
}) => {
  const downRef = useRef<{ x: number; y: number } | null>(null);
  const spec = BUILTIN_FALLBACK_ICON_SPECS[icon] ?? BUILTIN_FALLBACK_ICON_SPECS.file;
  const cap = layoutContentCaption({
    text: label,
    maxWidth: Math.max(44, width - 8),
    containerHeight: height,
    minVisualHeight: Math.min(48, Math.round(height * 0.52)),
    bottomPad: 5,
    textStyle,
    defaultFontSize: 11.5,
  });
  const hasLabel = Boolean(cap);

  const badgeSize = hasLabel ? 46 : 52;
  const badgeCy = hasLabel ? -height / 2 + badgeSize / 2 + 2 : 0;
  const iconScale = hasLabel ? 1.04 : 1.16;
  const fillBg = isActive
    ? accentColor
    : isDark
      ? '#172133'
      : '#ffffff';
  const glyphColor = isActive ? (isDark ? '#0f172a' : '#ffffff') : accentColor;

  return (
    <g
      className={`free-node-glyph-medallion media-${widgetKind}-widget`}
      data-media-widget={widgetKind}
      data-free-node-glyph={icon}
      style={{ cursor: onActivate ? 'pointer' : undefined }}
      onPointerDown={(e) => {
        downRef.current = { x: e.clientX, y: e.clientY };
      }}
      onClick={(e) => {
        if (!onActivate) return;
        const down = downRef.current;
        if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 4) {
          return;
        }
        e.stopPropagation();
        onActivate();
      }}
    >
      <rect
        x={-badgeSize / 2 + 1}
        y={badgeCy - badgeSize / 2 + 2.5}
        width={badgeSize}
        height={badgeSize}
        rx={14}
        fill="#0f172a"
        fillOpacity={isDark ? 0.42 : 0.11}
        pointerEvents="none"
      />
      <rect
        x={-badgeSize / 2}
        y={badgeCy - badgeSize / 2}
        width={badgeSize}
        height={badgeSize}
        rx={14}
        fill={fillBg}
        stroke={accentColor}
        strokeWidth={isActive ? 2.2 : 1.6}
      />
      <g transform={`translate(0, ${badgeCy.toFixed(1)}) scale(${iconScale})`} pointerEvents="none">
        {(spec.fillPaths ?? []).map((d, idx) => (
          <path key={`f-${idx}`} d={d} fill={glyphColor} />
        ))}
        {(spec.strokePaths ?? []).map((d, idx) => (
          <path
            key={`s-${idx}`}
            d={d}
            fill="none"
            stroke={glyphColor}
            strokeWidth={1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>
      {cap && renderCaptionWorldSvg(cap, textColor)}
    </g>
  );
};

const FreeNodeAudioGlyphSvg: React.FC<{
  doc: MapDocument;
  ownerId: string;
  assetId: string;
  label?: string;
  width: number;
  height: number;
  accentColor: string;
  textColor: string;
  textStyle?: ContentTextStyle;
  isDark: boolean;
}> = ({ doc, ownerId, assetId, label, width, height, accentColor, textColor, textStyle, isDark }) => {
  const playingOwnerId = useStore(mediaPlaybackStore, (s) => s.playingAudioOwnerId);
  const isPlaying = playingOwnerId === ownerId;
  const hasLocalBlob = Boolean(getCachedAssetObjectUrl(doc.id, assetId));

  return (
    <FreeNodeGlyphMedallionSvg
      widgetKind="audio"
      icon="speaker"
      width={width}
      height={height}
      label={label}
      accentColor={accentColor}
      textColor={textColor}
      textStyle={textStyle}
      isDark={isDark}
      isActive={isPlaying}
      onActivate={
        hasLocalBlob ? () => toggleInlineAudioPlayback(doc.id, ownerId, assetId) : undefined
      }
    />
  );
};

const FreeNodeVideoFrameSvg: React.FC<{
  doc: MapDocument;
  ownerId: string;
  assetId: string;
  posterUrl: string;
  durationSec?: number;
  label?: string;
  width: number;
  height: number;
  textColor: string;
  textStyle?: ContentTextStyle;
  isDark: boolean;
}> = ({
  doc,
  ownerId,
  assetId,
  posterUrl,
  durationSec,
  label,
  width,
  height,
  textColor,
  textStyle,
  isDark,
}) => {
  const downRef = useRef<{ x: number; y: number } | null>(null);
  const hasVideoBlob = Boolean(getCachedAssetObjectUrl(doc.id, assetId));
  const durBadge = formatMediaDuration(durationSec);
  const cleanLabel = label?.trim() ?? '';
  const cap = layoutContentCaption({
    text: cleanLabel,
    maxWidth: Math.max(44, width - 8),
    containerHeight: height,
    bottomPad: 4,
    textStyle,
    defaultFontSize: 11,
  });
  const frameW = width;
  const frameH = Math.max(40, height - (cap ? cap.bandHeight : 0));
  const frameY = -height / 2;
  const clipId = `free-vid-clip-${ownerId}`;

  return (
    <g className="media-video-widget free-node-video-frame" data-media-widget="video">
      <defs>
        <clipPath id={clipId}>
          <rect x={-frameW / 2} y={frameY} width={frameW} height={frameH} rx={8} />
        </clipPath>
      </defs>
      <rect
        x={-frameW / 2 + 1}
        y={frameY + 3}
        width={frameW}
        height={frameH}
        rx={8}
        fill="#0f172a"
        fillOpacity={isDark ? 0.45 : 0.16}
        pointerEvents="none"
      />
      <image
        href={posterUrl}
        x={-frameW / 2}
        y={frameY}
        width={frameW}
        height={frameH}
        preserveAspectRatio="xMidYMid slice"
        clipPath={`url(#${clipId})`}
        pointerEvents="none"
      />
      <g
        transform={`translate(0, ${(frameY + frameH / 2).toFixed(1)})`}
        style={{ cursor: hasVideoBlob ? 'pointer' : undefined }}
        onPointerDown={(e) => {
          downRef.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={(e) => {
          if (!hasVideoBlob) return;
          const down = downRef.current;
          if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 4) {
            return;
          }
          e.stopPropagation();
          mediaPlaybackStore.setState((prev) => ({
            ...prev,
            activeVideoModal: {
              ownerId,
              assetId,
              title: cleanLabel || doc.assets[assetId]?.originalName,
            },
          }));
        }}
      >
        <circle
          cx={0}
          cy={0}
          r={15}
          fill="rgba(15, 23, 42, 0.72)"
          stroke="#ffffff"
          strokeWidth={1.6}
        />
        <path d="M -3.5 -5.8 L 6.8 0 L -3.5 5.8 Z" fill="#ffffff" />
      </g>
      {durBadge && (
        <g
          transform={`translate(${(frameW / 2 - 22).toFixed(1)}, ${(frameY + frameH - 11).toFixed(1)})`}
          pointerEvents="none"
        >
          <rect x={-18} y={-7.5} width={36} height={15} rx={5} fill="rgba(15,23,42,0.82)" />
          <text
            x={0}
            y={3.5}
            textAnchor="middle"
            fontFamily="Inter, sans-serif"
            fontSize={9.5}
            fontWeight={700}
            fill="#ffffff"
          >
            {durBadge}
          </text>
        </g>
      )}
      {cap && renderCaptionWorldSvg(cap, textColor)}
    </g>
  );
};

const AudioWidgetWorldSvg: React.FC<{
  doc: MapDocument;
  ownerId: string;
  assetId: string;
  durationSec?: number;
  label?: string;
  width: number;
  accentColor: string;
  textColor: string;
  textStyle?: ContentTextStyle;
  isDark: boolean;
}> = ({ doc, ownerId, assetId, durationSec, label, width, accentColor, textColor, textStyle, isDark }) => {
  const playingOwnerId = useStore(mediaPlaybackStore, (s) => s.playingAudioOwnerId);
  const isPlaying = playingOwnerId === ownerId;
  const hasLocalBlob = Boolean(getCachedAssetObjectUrl(doc.id, assetId));
  const typo = resolveContentTypography(textStyle, 11.5);

  const durText = formatMediaDuration(durationSec);
  const displayCaption =
    label && durText && label !== durText
      ? `${durText} · ${label}`
      : label || durText || 'Аудио';

  const btnCx = -width / 2 + 18;
  const barsStart = btnCx + 20;
  const barHeights = [7, 13, 18, 10, 16, 11, 6];
  const textX = barsStart + barHeights.length * 4.5 + 5;
  const availTextW = Math.max(24, width / 2 - textX - 4);
  const clipped = fitSingleLineText(
    displayCaption,
    availTextW,
    typo.fontSize,
    typo.fontFamily,
    typo.fontWeight,
    typo.fontStyle === 'italic',
  );

  return (
    <g className="media-audio-widget" data-media-widget="audio">
      <g
        style={{ cursor: hasLocalBlob ? 'pointer' : 'default' }}
        onPointerDown={(e) => {
          if (!hasLocalBlob) return;
          e.stopPropagation();
        }}
        onClick={(e) => {
          if (!hasLocalBlob) return;
          e.stopPropagation();
          toggleInlineAudioPlayback(doc.id, ownerId, assetId);
        }}
      >
        <circle
          cx={btnCx}
          cy={0}
          r={13.5}
          fill={isPlaying ? accentColor : isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.07)'}
          stroke={accentColor}
          strokeWidth={1.6}
        />
        {isPlaying ? (
          <g fill={isDark ? '#0f172a' : '#ffffff'}>
            <rect x={btnCx - 4.2} y={-4.8} width={3} height={9.6} rx={1} />
            <rect x={btnCx + 1.2} y={-4.8} width={3} height={9.6} rx={1} />
          </g>
        ) : (
          <g transform={`translate(${btnCx}, 0) scale(0.72)`}>
            <path
              d="M -8 -3.5 L -3.5 -3.5 L 1.5 -8 L 1.5 8 L -3.5 3.5 L -8 3.5 Z"
              fill={accentColor}
            />
            <path
              d="M 4.5 -4.2 C 6.6 -2.2 6.6 2.2 4.5 4.2"
              fill="none"
              stroke={accentColor}
              strokeWidth={2}
              strokeLinecap="round"
            />
          </g>
        )}
      </g>

      {/* Мини-волна сигнала */}
      {barHeights.map((bh, idx) => (
        <rect
          key={idx}
          x={barsStart + idx * 4.5}
          y={-bh / 2}
          width={2.6}
          height={bh}
          rx={1.3}
          fill={accentColor}
          opacity={isPlaying ? 0.95 : 0.48}
          pointerEvents="none"
        />
      ))}

      <text
        x={textX}
        y={Math.round(typo.fontSize * 0.35 * 10) / 10}
        textAnchor="start"
        fontFamily={`${typo.fontFamily}, sans-serif`}
        fontSize={typo.fontSize}
        fontWeight={typo.fontWeight}
        fontStyle={typo.fontStyle}
        fill={textColor}
        fillOpacity={typo.opacity}
        pointerEvents="none"
      >
        {clipped}
      </text>
    </g>
  );
};

const VideoWidgetWorldSvg: React.FC<{
  doc: MapDocument;
  ownerId: string;
  assetId: string;
  posterAssetId?: string;
  durationSec?: number;
  label?: string;
  width: number;
  height: number;
  accentColor: string;
  textColor: string;
  textStyle?: ContentTextStyle;
  isDark: boolean;
}> = ({
  doc,
  ownerId,
  assetId,
  posterAssetId,
  durationSec,
  label,
  width,
  height,
  accentColor,
  textColor,
  textStyle,
  isDark,
}) => {
  const posterUrl = posterAssetId ? getCachedAssetObjectUrl(doc.id, posterAssetId) : null;
  const hasVideoBlob = Boolean(getCachedAssetObjectUrl(doc.id, assetId));
  const durBadge = formatMediaDuration(durationSec);
  const cap = layoutContentCaption({
    text: label,
    maxWidth: Math.max(44, width - 8),
    containerHeight: height,
    bottomPad: 4,
    textStyle,
    defaultFontSize: 11,
  });
  const frameW = Math.max(64, width - 8);
  const frameH = Math.max(40, height - (cap ? cap.bandHeight + 3 : 6));
  const frameY = cap ? -height / 2 + 3 : -frameH / 2;

  return (
    <g className="media-video-widget" data-media-widget="video">
      <rect
        x={-frameW / 2}
        y={frameY}
        width={frameW}
        height={frameH}
        rx={8}
        fill={isDark ? '#0f172a' : '#1e293b'}
        stroke={accentColor}
        strokeOpacity={0.45}
        strokeWidth={1.2}
      />
      {posterUrl && (
        <image
          href={posterUrl}
          x={-frameW / 2 + 1}
          y={frameY + 1}
          width={frameW - 2}
          height={frameH - 2}
          preserveAspectRatio="xMidYMid slice"
          pointerEvents="none"
        />
      )}

      {/* Центральная кнопка Play */}
      <g
        transform={`translate(0, ${(frameY + frameH / 2).toFixed(1)})`}
        style={{ cursor: hasVideoBlob ? 'pointer' : 'default' }}
        onPointerDown={(e) => {
          if (!hasVideoBlob) return;
          e.stopPropagation();
        }}
        onClick={(e) => {
          if (!hasVideoBlob) return;
          e.stopPropagation();
          mediaPlaybackStore.setState((prev) => ({
            ...prev,
            activeVideoModal: {
              ownerId,
              assetId,
              title: label,
            },
          }));
        }}
      >
        <circle
          cx={0}
          cy={0}
          r={15}
          fill="rgba(15, 23, 42, 0.76)"
          stroke="#ffffff"
          strokeWidth={1.6}
        />
        <path d="M -3.5 -5.8 L 6.8 0 L -3.5 5.8 Z" fill="#ffffff" />
      </g>

      {durBadge && (
        <g
          transform={`translate(${(frameW / 2 - 22).toFixed(1)}, ${(frameY + frameH - 11).toFixed(1)})`}
          pointerEvents="none"
        >
          <rect x={-18} y={-7.5} width={36} height={15} rx={5} fill="rgba(15,23,42,0.82)" />
          <text
            x={0}
            y={3.5}
            textAnchor="middle"
            fontFamily="Inter, sans-serif"
            fontSize={9.5}
            fontWeight={700}
            fill="#ffffff"
          >
            {durBadge}
          </text>
        </g>
      )}

      {cap && renderCaptionWorldSvg(cap, textColor)}
    </g>
  );
};

const MediaVideoModalHud: React.FC<{ doc: MapDocument; isDark: boolean }> = ({ doc, isDark }) => {
  const modal = useStore(mediaPlaybackStore, (s) => s.activeVideoModal);
  const notice = useStore(mediaPlaybackStore, (s) => s.notice);

  useEffect(() => {
    if (!modal && !notice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (modal) {
          e.preventDefault();
          mediaPlaybackStore.setState((prev) => ({ ...prev, activeVideoModal: null }));
        } else if (notice) {
          mediaPlaybackStore.setState((prev) => ({ ...prev, notice: null }));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal, notice]);

  const url = modal ? getCachedAssetObjectUrl(doc.id, modal.assetId) : null;
  if (!url && !notice) return null;

  return (
    <>
      {notice && (
        <div
          data-testid="media-limit-notice"
          role="status"
          className="floating-panel"
          style={{
            position: 'absolute',
            left: '50%',
            bottom: 84,
            transform: 'translateX(-50%)',
            zIndex: 54,
            maxWidth: 'min(460px, calc(100vw - 32px))',
            padding: '8px 12px',
            borderRadius: 12,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
            background: isDark ? 'rgba(30, 41, 59, 0.96)' : 'rgba(255, 251, 235, 0.98)',
            border: '1px solid rgba(245, 158, 11, 0.45)',
            color: isDark ? '#fde68a' : '#92400e',
            pointerEvents: 'auto',
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span>⚠ {notice}</span>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22, padding: 0 }}
            onClick={() => mediaPlaybackStore.setState((prev) => ({ ...prev, notice: null }))}
            aria-label="Закрыть уведомление"
          >
            <X size={12} />
          </button>
        </div>
      )}
      {modal && url && (
        <div
          className="floating-panel media-video-popover"
          role="dialog"
          aria-label={modal.title || 'Видеозаметка'}
          style={{
            position: 'absolute',
            right: 20,
            bottom: 20,
            width: 340,
            padding: 10,
            borderRadius: 14,
            zIndex: 55,
            background: isDark ? '#141c2b' : '#ffffff',
            boxShadow: '0 18px 42px rgba(15, 23, 42, 0.34)',
            pointerEvents: 'auto',
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
            }}
          >
            <span style={{ fontSize: 12.5, fontWeight: 700 }}>
              🎬 {modal.title || 'Видеозаметка'}
            </span>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 24, height: 24, padding: 0 }}
              onClick={() =>
                mediaPlaybackStore.setState((prev) => ({ ...prev, activeVideoModal: null }))
              }
              aria-label="Закрыть видеоплеер"
            >
              <X size={14} />
            </button>
          </div>
          <video
            src={url}
            controls
            autoPlay
            style={{
              width: '100%',
              maxHeight: 220,
              borderRadius: 9,
              background: '#000000',
              display: 'block',
            }}
          />
        </div>
      )}
    </>
  );
};

const MediaNodeInspectorSection: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  node: MindNode;
  isDark: boolean;
}> = ({ doc, editor, node, isDark }) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [linkDraft, setLinkDraft] = useState('');
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkError, setLinkError] = useState(false);

  const commitLinkDraft = (rawValue: string) => {
    const raw = rawValue.trim();
    const cleaned = webAddress(/^[^\s/:?#]+\.[^\s/:?#]+(?:[/?#]|$)/.test(raw) ? 'https://' + raw : raw);
    if (!cleaned) {
      setLinkError(true);
      return;
    }
    editor.setNodeContent(
      node.id,
      { type: 'link', url: cleaned, previewTitle: node.text.trim() || undefined },
      {
        fallbackRepresentation: {
          visual: { kind: 'icon', icon: 'link' },
          text: node.text.trim() || undefined,
        },
      },
    );
    setLinkDraft('');
    setShowLinkInput(false);
  };

  if (node.locked) return null;
  const content = getNodeContent(node);
  const markdown = node.attachments.notesFormat === 'markdown';
  const htmlNote = node.attachments.notesFormat === 'html';

  return (
    <div
      style={{
        marginTop: 12,
        paddingTop: 12,
        borderTop: `1px solid ${isDark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.08)'}`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 8,
        }}
      >
        <span style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.78 }}>
          ТИП КОНТЕНТА УЗЛА
        </span>
        <span
          className="badge"
          style={{ fontSize: 10.5, padding: '2px 7px', textTransform: 'uppercase' }}
        >
          {htmlNote && content.type === 'text'
            ? 'HTML'
            : markdown && content.type === 'text'
              ? 'MD'
              : content.type === 'link'
                ? 'Веб-ресурс'
                : content.type}
        </span>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*,audio/*,video/*"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const unit = await ingestFileToContentUnit(doc.id, file);
          if (!unit) return;
          editor.setNodeContent(node.id, unit.content, {
            fallbackRepresentation: unit.fallbackRepresentation,
            assetMetas: [unit.assetMeta, ...(unit.extraAssetMetas ?? [])],
          });
        }}
      />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {content.type !== 'text' && (
          <button
            type="button"
            className="btn"
            style={{ height: 28, padding: '0 9px', fontSize: 11.5 }}
            onClick={() =>
              editor.setNodeContent(node.id, {
                type: 'text',
                text: node.text || 'Ветка',
              })
            }
            title="Переключить узел обратно в обычный текстовый режим"
          >
            <Type size={13} />
            <span>Текст</span>
          </button>
        )}

        <button
          type="button"
          className="btn"
          style={{ height: 28, padding: '0 9px', fontSize: 11.5 }}
          onClick={() => fileRef.current?.click()}
          title="Задать картинку, аудио или видео основным контентом узла"
        >
          <ImageIcon size={13} />
          <span>Медиа…</span>
        </button>

        <button
          type="button"
          className="btn"
          style={{ height: 28, padding: '0 9px', fontSize: 11.5 }}
          onClick={() => {
            setLinkDraft(resourceAddress(node) ?? '');
            setLinkError(false);
            setShowLinkInput((v) => !v);
          }}
          title="Задать адрес веб-ресурса"
          aria-expanded={showLinkInput}
        >
          <Globe size={13} />
          <span>{content.type === 'link' ? 'Изменить адрес' : 'Веб-ресурс'}</span>
        </button>
        <button
          type="button"
          className={markdown ? 'btn btn-primary' : 'btn'}
          style={{ height: 28, padding: '0 8px', fontSize: 11.5 }}
          aria-pressed={markdown}
          title={markdown ? 'Вернуть обычный редактор заметки' : 'Открывать заметку как Markdown'}
          onClick={() => editor.toggleMarkdownNote(node.id)}
        >
          MD
        </button>
        <button
          type="button"
          className={htmlNote ? 'btn btn-primary' : 'btn'}
          style={{ height: 28, padding: '0 8px', fontSize: 11.5 }}
          aria-pressed={htmlNote}
          title={htmlNote ? 'Вернуть обычный редактор заметки' : 'Открывать заметку как HTML-страницу'}
          onClick={() => editor.toggleHtmlNote(node.id)}
        >
          HTML
        </button>
      </div>

      {content.type === 'link' && !showLinkInput && (
        <div style={{display: 'grid', gap: 6, marginTop: 8}}>
          <span dir="ltr" style={{fontSize:12, overflowWrap:'anywhere'}}>{content.url}</span>
          <button type="button" className="btn" onClick={() => requestWebResource(editor, node.id)}>
            <Globe size={14}/> Открыть справа
          </button>
        </div>
      )}
      {showLinkInput && (
        <div style={{ display: 'flex', flexWrap:'wrap', gap: 6, marginTop: 8 }}>
          <input
            type="url"
            autoFocus
            aria-label="Адрес веб-ресурса"
            aria-invalid={linkError}
            className="input"
            placeholder="https://..."
            value={linkDraft}
            onChange={(e) => { setLinkError(false); setLinkDraft(e.target.value); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && linkDraft.trim()) {
                e.preventDefault();
                commitLinkDraft(linkDraft);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setLinkDraft('');
                setShowLinkInput(false);
              }
            }}
            style={{ flex: 1, minWidth: 110, height: 28, fontSize: 12 }}
          />
          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 28, padding: '0 10px', fontSize: 11.5 }}
            onClick={() => commitLinkDraft(linkDraft)}
          >
            Сохранить
          </button>
          {linkError && <small role="alert">Укажите HTTPS-адрес или локальный HTTP без логина и пароля.</small>}
          <small style={{flexBasis:'100%'}}>Двойной клик по узлу или нажатие на 🔗 откроет сайт справа.</small>
        </div>
      )}
    </div>
  );
};

function buildStandaloneFreeNodeGlyphSvg(params: {
  cssClass: string;
  icon: BuiltinFallbackIcon;
  width: number;
  height: number;
  label?: string;
  accentColor: string;
  textColor: string;
  textStyle?: ContentTextStyle;
  isDark: boolean;
}): string {
  const { cssClass, icon, width, height, label, accentColor, textColor, textStyle, isDark } = params;
  const spec = BUILTIN_FALLBACK_ICON_SPECS[icon] ?? BUILTIN_FALLBACK_ICON_SPECS.file;
  const cap = layoutContentCaption({
    text: label,
    maxWidth: Math.max(44, width - 8),
    containerHeight: height,
    minVisualHeight: Math.min(48, Math.round(height * 0.52)),
    bottomPad: 5,
    textStyle,
    defaultFontSize: 11.5,
  });
  const hasLabel = Boolean(cap);
  const badgeSize = hasLabel ? 46 : 52;
  const badgeCy = hasLabel ? -height / 2 + badgeSize / 2 + 2 : 0;
  const iconScale = hasLabel ? 1.04 : 1.16;
  const bg = isDark ? '#172133' : '#ffffff';

  const iconParts: string[] = [];
  for (const d of spec.fillPaths ?? []) {
    iconParts.push(`<path d="${d}" fill="${escapeXml(accentColor)}" />`);
  }
  for (const d of spec.strokePaths ?? []) {
    iconParts.push(
      `<path d="${d}" fill="none" stroke="${escapeXml(accentColor)}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  }
  const labelSvg = buildCaptionStandaloneSvg(cap, textColor);
  return `<g class="${cssClass}" data-free-node-glyph="${icon}"><rect x="${(-badgeSize / 2).toFixed(1)}" y="${(badgeCy - badgeSize / 2).toFixed(1)}" width="${badgeSize}" height="${badgeSize}" rx="14" fill="${bg}" stroke="${escapeXml(accentColor)}" stroke-width="1.6" /><g transform="translate(0, ${badgeCy.toFixed(1)}) scale(${iconScale})">${iconParts.join('')}</g>${labelSvg}</g>`;
}

export async function ingestExternalFilesOntoCanvas(params: {
  doc: MapDocument;
  editor: EditorController;
  files: File[];
  worldPoint: Point;
  targetNodeId: string | null;
  replaceNodeId?: string | null;
  captionOverride?: string;
  source: 'drop' | 'paste' | 'picker';
}): Promise<boolean> {
  const { doc, editor, files, worldPoint, targetNodeId, replaceNodeId, captionOverride, source } =
    params;
  let handledCount = 0;
  let pendingReplaceNodeId =
    replaceNodeId && doc.nodes[replaceNodeId] && !doc.nodes[replaceNodeId]!.locked
      ? replaceNodeId
      : null;
  const canAttachToTargetTreeNode = Boolean(
    targetNodeId &&
      doc.nodes[targetNodeId] &&
      !doc.nodes[targetNodeId]!.locked &&
      !isFreeRootNode(doc, targetNodeId),
  );
  // Если на момент Paste выбран свободный узел — размещаем новые свободные узлы рядом с ним в кластер
  let lastCreatedFreeId: string | null =
    source === 'paste' && targetNodeId && isFreeRootNode(doc, targetNodeId)
      ? targetNodeId
      : null;

  for (let idx = 0; idx < files.length; idx++) {
    const file = files[idx]!;
    const unit = await ingestFileToContentUnit(doc.id, file, {
      forFreeNode: true,
    });
    if (!unit) continue;

    handledCount += 1;
    const allAssetMetas = [unit.assetMeta, ...(unit.extraAssetMetas ?? [])];
    const hasMeaningfulName =
      Boolean(file.name?.trim()) && !isGenericClipboardAutoName(file.name);
    const shouldAttachFileRecord = unit.content.type === 'file' || hasMeaningfulName;
    const attachedFiles: AttachedFile[] | undefined = shouldAttachFileRecord
      ? [
          {
            id: createId({
              entity: 'attachment',
              pluginId: MEDIA_CONTENT_PLUGIN_ID,
              origin: 'manual',
            }),
            assetId: unit.assetMeta.id,
            name: file.name?.trim() || unit.assetMeta.originalName || 'file',
            mimeType: unit.assetMeta.mimeType,
            byteSize: unit.assetMeta.byteSize,
          },
        ]
      : undefined;
    const idContentType =
      unit.content.type === 'file' &&
      inferFileGlyphIcon(file.name, unit.assetMeta.mimeType) === 'archive'
        ? 'archive'
        : unit.content.type;
    const presentation = inferFreeNodePresentation(
      unit.content,
      unit.fallbackRepresentation,
      false,
    );

    if (pendingReplaceNodeId) {
      const targetId = pendingReplaceNodeId;
      pendingReplaceNodeId = null;
      const existingNode = editor.store.state.doc.nodes[targetId];
      if (existingNode && !existingNode.locked) {
        const trimmedCaption = captionOverride?.trim();
        const mergedFallback: FallbackRepresentation = trimmedCaption
          ? { ...unit.fallbackRepresentation, text: trimmedCaption }
          : unit.fallbackRepresentation;
        editor.setNodeContent(targetId, unit.content, {
          fallbackRepresentation: mergedFallback,
          assetMetas: allAssetMetas,
          kind: existingNode.kind === 'central' ? undefined : 'box',
          presentation: existingNode.kind === 'central' ? undefined : presentation,
          attachedFiles,
        });
        editor.selectNode(targetId);
        if (isFreeRootNode(editor.store.state.doc, targetId)) {
          lastCreatedFreeId = targetId;
        }
        continue;
      }
    }

    if (canAttachToTargetTreeNode && targetNodeId) {
      editor.addChildNode(targetNodeId, 'box', {
        content: unit.content,
        fallbackRepresentation: unit.fallbackRepresentation,
        presentation,
        assetMetas: allAssetMetas,
        attachedFiles,
        idHint: {
          entity: 'node',
          pluginId: MEDIA_CONTENT_PLUGIN_ID,
          origin: 'manual',
          contentType: idContentType,
        },
        startEdit: false,
      });
    } else {
      const liveDoc = editor.store.state.doc;
      let targetPos: Point = {
        x: worldPoint.x + (idx % 3) * 168,
        y: worldPoint.y + Math.floor(idx / 3) * 124,
      };

      if (lastCreatedFreeId && liveDoc.nodes[lastCreatedFreeId]) {
        const refNode = liveDoc.nodes[lastCreatedFreeId]!;
        const newDims = computeBoxDimensions(
          {
            ...refNode,
            text: unit.fallbackRepresentation.text ?? '',
            content: unit.content,
            fallbackRepresentation: unit.fallbackRepresentation,
            presentation,
            geometry: {
              ...refNode.geometry,
              width: undefined,
              height: undefined,
              userSized: false,
            },
          },
          liveDoc,
        );
        const existingBoxes = getFreeRootIds(liveDoc)
          .map((fid) => {
            const n = liveDoc.nodes[fid];
            if (!n) return null;
            const d = computeBoxDimensions(n, liveDoc);
            return {
              id: fid,
              x: n.geometry.x,
              y: n.geometry.y,
              width: d.width,
              height: d.height,
            };
          })
          .filter(
            (b): b is { id: string; x: number; y: number; width: number; height: number } =>
              Boolean(b),
          );
        const boxEdgeGap = (
          a: { x: number; y: number; width: number; height: number },
          b: { x: number; y: number; width: number; height: number },
        ) =>
          Math.hypot(
            Math.max(0, Math.abs(a.x - b.x) - (a.width + b.width) * 0.5),
            Math.max(0, Math.abs(a.y - b.y) - (a.height + b.height) * 0.5),
          );

        const clusterBoxes = existingBoxes.filter((b) => b.id === lastCreatedFreeId);
        const visitedIds = new Set<string>([lastCreatedFreeId]);
        const queue = [...clusterBoxes];
        while (queue.length > 0) {
          const cur = queue.shift()!;
          for (const other of existingBoxes) {
            if (!visitedIds.has(other.id) && boxEdgeGap(cur, other) <= 92) {
              visitedIds.add(other.id);
              clusterBoxes.push(other);
              queue.push(other);
            }
          }
        }

        const candidates: Point[] = [];
        for (const member of clusterBoxes) {
          const stepX = (member.width + newDims.width) * 0.5 + 16;
          const stepY = (member.height + newDims.height) * 0.5 + 16;
          candidates.push(
            { x: member.x + stepX, y: member.y },
            { x: member.x, y: member.y + stepY },
            { x: member.x - stepX, y: member.y },
            { x: member.x, y: member.y - stepY },
            { x: member.x + stepX, y: member.y + stepY * 0.6 },
            { x: member.x - stepX, y: member.y + stepY * 0.6 },
          );
        }
        const validCandidate = candidates.find((pt) => {
          const cand = { x: pt.x, y: pt.y, width: newDims.width, height: newDims.height };
          const noOverlap = existingBoxes.every((ex) => boxEdgeGap(cand, ex) >= 12);
          const linksToCluster = clusterBoxes.some((mb) => boxEdgeGap(cand, mb) <= 82);
          return noOverlap && linksToCluster;
        });
        if (validCandidate) {
          targetPos = {
            x: Math.round(validCandidate.x * 10) / 10,
            y: Math.round(validCandidate.y * 10) / 10,
          };
        } else {
          const lastMb = clusterBoxes[clusterBoxes.length - 1] ?? {
            x: refNode.geometry.x,
            y: refNode.geometry.y,
            width: 140,
            height: 60,
          };
          targetPos = {
            x: Math.round((lastMb.x + (lastMb.width + newDims.width) * 0.5 + 16) * 10) / 10,
            y: Math.round(lastMb.y * 10) / 10,
          };
        }
      }

      const createdId = editor.addFreeNode({
        position: targetPos,
        content: unit.content,
        fallbackRepresentation: unit.fallbackRepresentation,
        presentation,
        assetMetas: allAssetMetas,
        attachedFiles,
        idHint: {
          entity: 'node',
          pluginId: MEDIA_CONTENT_PLUGIN_ID,
          origin: 'manual',
          traits: ['free'],
          contentType: idContentType,
        },
        startEdit: false,
      });
      if (createdId) {
        lastCreatedFreeId = createdId;
      }
    }
  }
  return handledCount > 0;
}

export const mediaContentPlugin: MindMapixPlugin = {
  id: MEDIA_CONTENT_PLUGIN_ID,
  name: 'Polymorphic Media Content (Image, Audio, Video, Archives & Files)',
  version: '1.1.0',
  license: 'Apache-2.0',
  description:
    'Обработчики мультимедийного и файлового контента для узлов карты и свободных узлов холста: вставка изображений и видеокадров как есть без рамок, векторные глифы для звука, видео без кадра, zip-архивов и файлов.',
  enabledByDefault: true,
  contentHandlers: [
    {
      id: 'builtin-media-content-handler',
      contentTypes: ['image', 'audio', 'video', 'file', 'link'],
      measure: ({ doc, content, fallback, surface, textStyle }) => {
        const isFreeSurface = surface === 'sticky-leaflet';
        const caption = fallback.text?.trim() ?? '';
        const capTypo = resolveContentTypography(textStyle, 11);
        const capItalic = capTypo.fontStyle === 'italic';
        const captionW = caption
          ? estimateTextWidth(
              caption,
              capTypo.fontSize,
              capTypo.fontFamily,
              capTypo.fontWeight,
              capItalic,
            )
          : 0;

        if (content.type === 'image') {
          if (isFreeSurface && !getCachedAssetObjectUrl(doc.id, content.assetId)) {
            return measureFreeGlyphDimensions(caption, textStyle);
          }
          const meta = doc.assets[content.assetId];
          const rawW = content.width ?? meta?.width ?? 160;
          const rawH = content.height ?? meta?.height ?? 108;
          const maxW = surface === 'node-organic' ? 136 : isFreeSurface ? 236 : 176;
          const maxH = surface === 'node-organic' ? 92 : isFreeSurface ? 176 : 122;
          const scale = Math.min(1, maxW / Math.max(1, rawW), maxH / Math.max(1, rawH));
          const imgW = Math.max(56, Math.round(rawW * scale));
          const imgH = Math.max(44, Math.round(rawH * scale));
          if (isFreeSurface) {
            if (!caption) {
              return { width: imgW, height: imgH };
            }
            const width = Math.max(imgW, Math.min(Math.max(260, imgW, 340), Math.ceil(captionW + 16)));
            const cap = layoutContentCaption({
              text: caption,
              maxWidth: width - 8,
              containerHeight: 1000,
              minVisualHeight: 0,
              bottomPad: 4,
              textStyle,
              defaultFontSize: 11,
            });
            return {
              width,
              height: imgH + (cap ? cap.bandHeight : 0),
            };
          }
          const maxBoxCapW = surface === 'node-organic' ? 220 : Math.max(imgW + 10, 320);
          const width = Math.max(imgW + 10, Math.min(maxBoxCapW, Math.ceil(captionW + 22)));
          const cap = layoutContentCaption({
            text: caption,
            maxWidth: width - 8,
            containerHeight: 1000,
            minVisualHeight: 0,
            bottomPad: 5,
            textStyle,
            defaultFontSize: 11,
          });
          return {
            width,
            height: imgH + (cap ? cap.bandHeight + 4 : 8),
          };
        }

        if (content.type === 'audio') {
          if (isFreeSurface) {
            return measureFreeGlyphDimensions(caption, textStyle);
          }
          const typo = resolveContentTypography(textStyle, 11.5);
          const dur = formatMediaDuration(content.durationSec);
          const display = caption || dur || 'Аудио';
          const textW = estimateTextWidth(
            display,
            typo.fontSize,
            typo.fontFamily,
            typo.fontWeight,
            typo.fontStyle === 'italic',
          );
          const baseH = surface === 'node-organic' ? 38 : 44;
          return {
            width: Math.max(138, Math.min(340, Math.ceil(78 + textW + 16))),
            height: Math.max(baseH, Math.ceil(typo.fontSize * 1.5 + 16)),
          };
        }

        if (content.type === 'video') {
          if (isFreeSurface) {
            const hasPoster = Boolean(
              content.posterAssetId && getCachedAssetObjectUrl(doc.id, content.posterAssetId),
            );
            if (!hasPoster) {
              return measureFreeGlyphDimensions(caption, textStyle);
            }
            const pMeta = content.posterAssetId ? doc.assets[content.posterAssetId] : undefined;
            const rawW = content.width ?? pMeta?.width ?? 176;
            const rawH = content.height ?? pMeta?.height ?? 104;
            const scale = Math.min(1, 236 / Math.max(1, rawW), 176 / Math.max(1, rawH));
            const frameW = Math.max(88, Math.round(rawW * scale));
            const frameH = Math.max(56, Math.round(rawH * scale));
            if (!caption) {
              return { width: frameW, height: frameH };
            }
            const width = Math.max(frameW, Math.min(Math.max(260, frameW, 340), Math.ceil(captionW + 16)));
            const cap = layoutContentCaption({
              text: caption,
              maxWidth: width - 8,
              containerHeight: 1000,
              minVisualHeight: 0,
              bottomPad: 4,
              textStyle,
              defaultFontSize: 11,
            });
            return {
              width,
              height: frameH + (cap ? cap.bandHeight : 0),
            };
          }
          const baseW = surface === 'node-organic' ? 132 : 154;
          const baseH = surface === 'node-organic' ? 76 : 88;
          const maxBoxCapW = surface === 'node-organic' ? 220 : 320;
          const width = Math.max(baseW, Math.min(maxBoxCapW, Math.ceil(captionW + 20)));
          const cap = layoutContentCaption({
            text: caption,
            maxWidth: width - 8,
            containerHeight: 1000,
            minVisualHeight: 0,
            bottomPad: 4,
            textStyle,
            defaultFontSize: 11,
          });
          return {
            width,
            height: baseH + (cap ? cap.bandHeight + 3 : 6),
          };
        }

        if (content.type === 'file') {
          if (isFreeSurface) {
            return measureFreeGlyphDimensions(caption, textStyle);
          }
          const typo = resolveContentTypography(textStyle, 11.8);
          const label = caption || content.fileName || 'Файл';
          const lw = estimateTextWidth(
            label,
            typo.fontSize,
            typo.fontFamily,
            typo.fontWeight,
            typo.fontStyle === 'italic',
          );
          return {
            width: Math.max(116, Math.min(340, Math.ceil(lw + 52))),
            height: Math.max(38, Math.ceil(typo.fontSize * 1.5 + 16)),
          };
        }

        if (content.type === 'link') {
          const typo = resolveContentTypography(textStyle, 11.8);
          const label = caption || content.previewTitle || content.url;
          const lw = estimateTextWidth(
            label,
            typo.fontSize,
            typo.fontFamily,
            typo.fontWeight,
            typo.fontStyle === 'italic',
          );
          const baseH = isFreeSurface ? 44 : 38;
          return {
            width: Math.max(122, Math.min(340, Math.ceil(lw + 52))),
            height: Math.max(baseH, Math.ceil(typo.fontSize * 1.5 + 18)),
          };
        }

        return null;
      },
      renderWorldSvg: ({
        doc,
        editor,
        ownerId,
        content,
        fallback,
        width,
        height,
        accentColor,
        textColor,
        textStyle,
        isDark,
        surface,
        onOpenAttachedFiles,
      }) => {
        const isFreeSurface = surface === 'sticky-leaflet';

        if (content.type === 'image') {
          const url = getCachedAssetObjectUrl(doc.id, content.assetId);
          // Если блоб недоступен — возвращаем null, чтобы нарисовался глиф FallbackRepresentation!
          if (!url) return null;
          const caption = fallback.text?.trim();

          if (isFreeSurface) {
            const cap = layoutContentCaption({
              text: caption,
              maxWidth: Math.max(40, width - 8),
              containerHeight: height,
              bottomPad: 4,
              textStyle,
              defaultFontSize: 11,
            });
            const imgW = width;
            const imgH = Math.max(32, height - (cap ? cap.bandHeight : 0));
            const imgY = -height / 2;
            const clipId = `free-img-clip-${ownerId}`;

            return (
              <g className="media-image-widget free-node-image-asis" data-media-widget="image">
                <defs>
                  <clipPath id={clipId}>
                    <rect x={-imgW / 2} y={imgY} width={imgW} height={imgH} rx={8} />
                  </clipPath>
                </defs>
                <rect
                  x={-imgW / 2 + 1}
                  y={imgY + 3}
                  width={imgW}
                  height={imgH}
                  rx={8}
                  fill="#0f172a"
                  fillOpacity={isDark ? 0.42 : 0.14}
                  pointerEvents="none"
                />
                <image
                  href={url}
                  x={-imgW / 2}
                  y={imgY}
                  width={imgW}
                  height={imgH}
                  preserveAspectRatio="xMidYMid meet"
                  clipPath={`url(#${clipId})`}
                  pointerEvents="none"
                />
                {cap && renderCaptionWorldSvg(cap, textColor)}
              </g>
            );
          }

          const cap = layoutContentCaption({
            text: caption,
            maxWidth: Math.max(40, width - 8),
            containerHeight: height,
            bottomPad: 5,
            textStyle,
            defaultFontSize: 11,
          });
          const imgW = Math.max(44, width - 8);
          const imgH = Math.max(32, height - (cap ? cap.bandHeight + 3 : 6));
          const imgY = cap ? -height / 2 + 3 : -imgH / 2;

          return (
            <g className="media-image-widget" data-media-widget="image">
              <image
                href={url}
                x={-imgW / 2}
                y={imgY}
                width={imgW}
                height={imgH}
                preserveAspectRatio="xMidYMid meet"
                pointerEvents="none"
              />
              {cap && renderCaptionWorldSvg(cap, textColor)}
            </g>
          );
        }

        if (content.type === 'audio') {
          if (isFreeSurface) {
            return (
              <FreeNodeAudioGlyphSvg
                doc={doc}
                ownerId={ownerId}
                assetId={content.assetId}
                label={fallback.text}
                width={width}
                height={height}
                accentColor={accentColor}
                textColor={textColor}
                textStyle={textStyle}
                isDark={isDark}
              />
            );
          }
          return (
            <AudioWidgetWorldSvg
              doc={doc}
              ownerId={ownerId}
              assetId={content.assetId}
              durationSec={content.durationSec}
              label={fallback.text ?? content.transcript}
              width={width}
              accentColor={accentColor}
              textColor={textColor}
              textStyle={textStyle}
              isDark={isDark}
            />
          );
        }

        if (content.type === 'video') {
          if (isFreeSurface) {
            const posterUrl = content.posterAssetId
              ? getCachedAssetObjectUrl(doc.id, content.posterAssetId)
              : null;
            if (posterUrl) {
              return (
                <FreeNodeVideoFrameSvg
                  doc={doc}
                  ownerId={ownerId}
                  assetId={content.assetId}
                  posterUrl={posterUrl}
                  durationSec={content.durationSec}
                  label={fallback.text}
                  width={width}
                  height={height}
                  textColor={textColor}
                  textStyle={textStyle}
                  isDark={isDark}
                />
              );
            }
            const hasVideoBlob = Boolean(getCachedAssetObjectUrl(doc.id, content.assetId));
            return (
              <FreeNodeGlyphMedallionSvg
                widgetKind="video"
                icon="video"
                width={width}
                height={height}
                label={fallback.text}
                accentColor={accentColor}
                textColor={textColor}
                textStyle={textStyle}
                isDark={isDark}
                onActivate={
                  hasVideoBlob
                    ? () =>
                        mediaPlaybackStore.setState((prev) => ({
                          ...prev,
                          activeVideoModal: {
                            ownerId,
                            assetId: content.assetId,
                            title:
                              fallback.text ||
                              doc.assets[content.assetId]?.originalName,
                          },
                        }))
                    : undefined
                }
              />
            );
          }

          return (
            <VideoWidgetWorldSvg
              doc={doc}
              ownerId={ownerId}
              assetId={content.assetId}
              posterAssetId={content.posterAssetId}
              durationSec={content.durationSec}
              label={fallback.text}
              width={width}
              height={height}
              accentColor={accentColor}
              textColor={textColor}
              textStyle={textStyle}
              isDark={isDark}
            />
          );
        }

        if (content.type === 'file') {
          const icon =
            fallback.visual.kind === 'icon'
              ? fallback.visual.icon
              : inferFileGlyphIcon(content.fileName, content.mimeType);
          const hasBlob = Boolean(getCachedAssetObjectUrl(doc.id, content.assetId));
          const downloadName =
            content.fileName || doc.assets[content.assetId]?.originalName || 'file';
          const ownerNode = doc.nodes[ownerId];
          const ownerFiles = ownerNode?.attachments.attachedFiles ?? [];
          const handleActivateFile = () => {
            if (onOpenAttachedFiles && ownerFiles.length > 0) {
              onOpenAttachedFiles(ownerFiles, 0, ownerNode?.text || downloadName);
              return;
            }
            if (hasBlob) {
              triggerAssetDownload(doc.id, content.assetId, downloadName);
            }
          };
          const canActivate = Boolean(
            hasBlob || (onOpenAttachedFiles && ownerFiles.length > 0),
          );

          if (isFreeSurface) {
            return (
              <FreeNodeGlyphMedallionSvg
                widgetKind="file"
                icon={icon}
                width={width}
                height={height}
                label={fallback.text}
                accentColor={accentColor}
                textColor={textColor}
                textStyle={textStyle}
                isDark={isDark}
                onActivate={canActivate ? handleActivateFile : undefined}
              />
            );
          }

          const spec = BUILTIN_FALLBACK_ICON_SPECS[icon] ?? BUILTIN_FALLBACK_ICON_SPECS.file;
          const typo = resolveContentTypography(textStyle, 11.8);
          const label = fallback.text || content.fileName || 'Файл';
          const iconCx = -width / 2 + 18;
          const textX = iconCx + 19;
          const clipped = fitSingleLineText(
            label,
            Math.max(24, width / 2 - textX - 4),
            typo.fontSize,
            typo.fontFamily,
            typo.fontWeight,
            typo.fontStyle === 'italic',
          );
          return (
            <g
              className="media-file-widget"
              data-media-widget="file"
              data-free-node-glyph={icon}
              style={{ cursor: canActivate ? 'pointer' : undefined }}
              onDoubleClick={(e) => {
                if (!canActivate) return;
                e.stopPropagation();
                handleActivateFile();
              }}
            >
              <circle
                cx={iconCx}
                cy={0}
                r={12.5}
                fill={isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.07)'}
                stroke={accentColor}
                strokeWidth={1.4}
              />
              <g transform={`translate(${iconCx}, 0) scale(0.76)`} pointerEvents="none">
                {(spec.fillPaths ?? []).map((d, idx) => (
                  <path key={`f-${idx}`} d={d} fill={accentColor} />
                ))}
                {(spec.strokePaths ?? []).map((d, idx) => (
                  <path
                    key={`s-${idx}`}
                    d={d}
                    fill="none"
                    stroke={accentColor}
                    strokeWidth={1.9}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
              </g>
              <text
                x={textX}
                y={Math.round(typo.fontSize * 0.35 * 10) / 10}
                textAnchor="start"
                fontFamily={`${typo.fontFamily}, sans-serif`}
                fontSize={typo.fontSize}
                fontWeight={typo.fontWeight}
                fontStyle={typo.fontStyle}
                fill={textColor}
                pointerEvents="none"
              >
                {clipped}
              </text>
            </g>
          );
        }

        if (content.type === 'link') {
          const resolvedFb = resolveFallbackRepresentation(content, fallback);
          const typo = resolveContentTypography(textStyle, 11.8);
          const label = resolvedFb.text || content.url;
          const iconCx = -width / 2 + 18;
          const textX = iconCx + 19;
          const clipped = fitSingleLineText(
            label,
            Math.max(24, width / 2 - textX - 4),
            typo.fontSize,
            typo.fontFamily,
            typo.fontWeight,
            typo.fontStyle === 'italic',
          );

          return (
            <g
              className="media-link-widget"
              data-media-widget="link"
              onDoubleClick={(e) => {
                e.stopPropagation();
                requestWebResource(editor, ownerId);
              }}
            >
              <title>{content.url} · Двойной клик для открытия справа</title>
              {!isFreeSurface && (
                <rect x={-width / 2} y={-15} width={width} height={30} rx={12} fill="transparent" />
              )}
              {isFreeSurface && (
                <rect
                  x={-width / 2}
                  y={-height / 2}
                  width={width}
                  height={height}
                  rx={14}
                  fill={isDark ? '#172133' : '#ffffff'}
                  stroke={accentColor}
                  strokeWidth={1.5}
                />
              )}
              <circle
                cx={iconCx}
                cy={0}
                r={12.5}
                role="button"
                tabIndex={0}
                aria-label="Открыть веб-ресурс справа"
                style={{ cursor:'pointer' }}
                onPointerDown={e => e.stopPropagation()}
                onClick={e => { e.stopPropagation(); if (e.detail < 2) requestWebResource(editor, ownerId); }}
                onDoubleClick={e => e.stopPropagation()}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    requestWebResource(editor, ownerId);
                  }
                }}
                fill={isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.07)'}
                stroke={accentColor}
                strokeWidth={1.4}
              />
              <text x={iconCx} y={4.5} textAnchor="middle" fontSize={12} pointerEvents="none">
                🔗
              </text>
              <text
                x={textX}
                y={Math.round(typo.fontSize * 0.35 * 10) / 10}
                textAnchor="start"
                fontFamily={`${typo.fontFamily}, sans-serif`}
                fontSize={typo.fontSize}
                fontWeight={typo.fontWeight}
                fontStyle={typo.fontStyle}
                fill={accentColor}
                fillOpacity={typo.opacity}
                textDecoration="underline"
                pointerEvents="all"
              >
                {clipped}
              </text>
            </g>
          );
        }

        return null;
      },
      renderStandaloneSvg: ({
        content,
        fallback,
        width,
        height,
        accentColor,
        textColor,
        textStyle,
        isDark,
        surface,
        resolveAssetDataUrl,
      }) => {
        const isFreeSurface = surface === 'sticky-leaflet';

        if (content.type === 'image') {
          const href = resolveAssetDataUrl(content.assetId);
          if (!href) return null;
          const caption = fallback.text?.trim();
          const cap = layoutContentCaption({
            text: caption,
            maxWidth: Math.max(40, width - 8),
            containerHeight: height,
            bottomPad: isFreeSurface ? 4 : 5,
            textStyle,
            defaultFontSize: 11,
          });
          const imgW = isFreeSurface ? width : Math.max(44, width - 8);
          const imgH = isFreeSurface
            ? Math.max(32, height - (cap ? cap.bandHeight : 0))
            : Math.max(32, height - (cap ? cap.bandHeight + 3 : 6));
          const imgY = isFreeSurface ? -height / 2 : cap ? -height / 2 + 3 : -imgH / 2;
          const capSvg = buildCaptionStandaloneSvg(cap, textColor);
          return `<g class="exp-media-image"><image href="${href}" x="${(-imgW / 2).toFixed(1)}" y="${imgY.toFixed(1)}" width="${imgW.toFixed(1)}" height="${imgH.toFixed(1)}" preserveAspectRatio="xMidYMid meet" />${capSvg}</g>`;
        }

        if (content.type === 'audio') {
          if (isFreeSurface) {
            return buildStandaloneFreeNodeGlyphSvg({
              cssClass: 'exp-media-audio',
              icon: 'speaker',
              width,
              height,
              label: fallback.text,
              accentColor,
              textColor,
              textStyle,
              isDark,
            });
          }
          const typo = resolveContentTypography(textStyle, 11.5);
          const btnCx = -width / 2 + 18;
          const barsStart = btnCx + 20;
          const barHeights = [7, 13, 18, 10, 16, 11, 6];
          const durText = formatMediaDuration(content.durationSec);
          const label = fallback.text || content.transcript || durText || 'Аудио';
          const textX = barsStart + barHeights.length * 4.5 + 5;
          const clipped = fitSingleLineText(
            label,
            Math.max(24, width / 2 - textX - 4),
            typo.fontSize,
            typo.fontFamily,
            typo.fontWeight,
            typo.fontStyle === 'italic',
          );
          const barsSvg = barHeights
            .map(
              (bh, i) =>
                `<rect x="${(barsStart + i * 4.5).toFixed(1)}" y="${(-bh / 2).toFixed(1)}" width="2.6" height="${bh}" rx="1.3" fill="${escapeXml(accentColor)}" opacity="0.55" />`,
            )
            .join('');
          return `<g class="exp-media-audio"><circle cx="${btnCx.toFixed(1)}" cy="0" r="13" fill="rgba(15,23,42,0.07)" stroke="${escapeXml(accentColor)}" stroke-width="1.5" /><g transform="translate(${btnCx.toFixed(1)}, 0) scale(0.72)"><path d="M -8 -3.5 L -3.5 -3.5 L 1.5 -8 L 1.5 8 L -3.5 3.5 L -8 3.5 Z" fill="${escapeXml(accentColor)}" /></g>${barsSvg}<text x="${textX.toFixed(1)}" y="${(typo.fontSize * 0.35).toFixed(1)}" font-family="${escapeXml(typo.fontFamily)}, sans-serif" font-size="${typo.fontSize}" font-weight="${typo.fontWeight}" font-style="${typo.fontStyle}" fill="${escapeXml(textColor)}">${escapeXml(clipped)}</text></g>`;
        }

        if (content.type === 'video') {
          const caption = fallback.text?.trim();
          const posterHref = resolveAssetDataUrl(content.posterAssetId);
          if (isFreeSurface && !posterHref) {
            return buildStandaloneFreeNodeGlyphSvg({
              cssClass: 'exp-media-video',
              icon: 'video',
              width,
              height,
              label: caption,
              accentColor,
              textColor,
              textStyle,
              isDark,
            });
          }
          const cap = layoutContentCaption({
            text: caption,
            maxWidth: Math.max(40, width - 8),
            containerHeight: height,
            bottomPad: 4,
            textStyle,
            defaultFontSize: 11,
          });
          const frameW = isFreeSurface ? width : Math.max(64, width - 8);
          const frameH = isFreeSurface
            ? Math.max(40, height - (cap ? cap.bandHeight : 0))
            : Math.max(40, height - (cap ? cap.bandHeight + 3 : 6));
          const frameY = isFreeSurface ? -height / 2 : cap ? -height / 2 + 3 : -frameH / 2;
          const posterSvg = posterHref
            ? `<image href="${posterHref}" x="${(-frameW / 2 + (isFreeSurface ? 0 : 1)).toFixed(1)}" y="${(frameY + (isFreeSurface ? 0 : 1)).toFixed(1)}" width="${(frameW - (isFreeSurface ? 0 : 2)).toFixed(1)}" height="${(frameH - (isFreeSurface ? 0 : 2)).toFixed(1)}" preserveAspectRatio="xMidYMid slice" />`
            : `<rect x="${(-frameW / 2).toFixed(1)}" y="${frameY.toFixed(1)}" width="${frameW.toFixed(1)}" height="${frameH.toFixed(1)}" rx="8" fill="#1e293b" />`;
          const capSvg = buildCaptionStandaloneSvg(cap, textColor);
          return `<g class="exp-media-video">${posterSvg}<g transform="translate(0, ${(frameY + frameH / 2).toFixed(1)})"><circle cx="0" cy="0" r="14" fill="rgba(15,23,42,0.78)" stroke="#ffffff" stroke-width="1.5" /><path d="M -3.2 -5.4 L 6.4 0 L -3.2 5.4 Z" fill="#ffffff" /></g>${capSvg}</g>`;
        }

        if (content.type === 'file') {
          const icon =
            fallback.visual.kind === 'icon'
              ? fallback.visual.icon
              : inferFileGlyphIcon(content.fileName, content.mimeType);
          if (isFreeSurface) {
            return buildStandaloneFreeNodeGlyphSvg({
              cssClass: 'exp-media-file',
              icon,
              width,
              height,
              label: fallback.text,
              accentColor,
              textColor,
              textStyle,
              isDark,
            });
          }
        }

        return null;
      },
    },
  ],
  canvasCreateItems: [
    {
      id: 'media-photo',
      label: 'Фото',
      subtitle: 'Изображение с диска',
      category: 'media',
      order: 30,
      accentColor: '#0ea5e9',
      icon: <ImageIcon size={18} color="#0ea5e9" />,
      resolveCapability: ({ doc }) => ({
        available: doc.settings.viewMode !== 'radial',
        reason: 'Свободные фото-узлы доступны на органическом холсте',
        hideWhenUnavailable: true,
      }),
      filePicker: {
        accept: 'image/*',
        multiple: true,
        onFilesSelected: async (files, ctx) => {
          await ingestExternalFilesOntoCanvas({
            doc: ctx.doc,
            editor: ctx.editor,
            files,
            worldPoint: ctx.worldPoint,
            targetNodeId: null,
            source: 'picker',
          });
        },
      },
    },
    {
      id: 'media-file-resource',
      label: 'Файловый ресурс',
      subtitle: 'Файл, архив, документ',
      category: 'media',
      order: 40,
      accentColor: '#8b5cf6',
      icon: <FolderOpen size={18} color="#8b5cf6" />,
      resolveCapability: ({ doc }) => ({
        available: doc.settings.viewMode !== 'radial',
        reason: 'Свободные файловые узлы доступны на органическом холсте',
        hideWhenUnavailable: true,
      }),
      filePicker: {
        accept: '*/*',
        multiple: true,
        onFilesSelected: async (files, ctx) => {
          await ingestExternalFilesOntoCanvas({
            doc: ctx.doc,
            editor: ctx.editor,
            files,
            worldPoint: ctx.worldPoint,
            targetNodeId: null,
            source: 'picker',
          });
        },
      },
    },
  ],
  canvasOverlays: [
    {
      id: 'media-content-drop-and-player-hud',
      renderHudOverlay: ({ doc, isDark }) =>
        React.createElement(MediaVideoModalHud, { doc, isDark }),
      onCanvasExternalFiles: async ({
        doc,
        editor,
        files,
        worldPoint,
        targetNodeId,
        replaceNodeId,
        captionOverride,
        source,
      }) =>
        ingestExternalFilesOntoCanvas({
          doc,
          editor,
          files,
          worldPoint,
          targetNodeId,
          replaceNodeId,
          captionOverride,
          source,
        }),
    },
  ],
  inspectorSections: [
    {
      id: 'media-content-node-inspector',
      renderNodeSection: ({ doc, editor, node, isDark }) =>
        React.createElement(MediaNodeInspectorSection, { key: node.id, doc, editor, node, isDark }),
    },
  ],
};
