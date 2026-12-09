// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { Store } from '@tanstack/store';
import { Film, ImageIcon, Link2, Type, Volume2, X } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { estimateTextWidth } from '../../core/geometry/textLayout';
import {
  type ContentPayload,
  type FallbackRepresentation,
  formatMediaDuration,
  getNodeContent,
  resolveFallbackRepresentation,
} from '../../core/model/content';
import { createId } from '../../core/model/document';
import type { AssetMeta, MapDocument, MindNode, Point } from '../../core/model/types';
import type { MindMapixPlugin } from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import {
  getCachedAssetObjectUrl,
  mapRepository,
} from '../../io/storage/mapRepository';
import { createStickyLeaflet } from '../sticky-clusters';

export const MEDIA_CONTENT_PLUGIN_ID = 'media-content';
const MAX_MEDIA_ASSET_BYTES = 10 * 1024 * 1024; // 10 МБ

interface MediaPlaybackState {
  playingAudioOwnerId: string | null;
  activeVideoModal: {
    ownerId: string;
    assetId: string;
    title?: string;
  } | null;
}

const mediaPlaybackStore = new Store<MediaPlaybackState>({
  playingAudioOwnerId: null,
  activeVideoModal: null,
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
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
}

export async function ingestFileToContentUnit(
  mapId: string,
  file: File,
): Promise<{
  content: ContentPayload;
  fallbackRepresentation: FallbackRepresentation;
  assetMeta: AssetMeta;
} | null> {
  if (file.size <= 0 || file.size > MAX_MEDIA_ASSET_BYTES) {
    return null;
  }

  const mime = (file.type || '').toLowerCase();
  const lowerName = file.name.toLowerCase();
  const isImg =
    mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif)$/.test(lowerName);
  const isAud =
    mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/.test(lowerName);
  const isVid =
    mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/.test(lowerName);

  if (!isImg && !isAud && !isVid) {
    return null;
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const contentType = isImg ? 'image' : isAud ? 'audio' : 'video';
  const assetId = createId({
    entity: 'asset',
    pluginId: MEDIA_CONTENT_PLUGIN_ID,
    origin: 'manual',
    contentType,
  });
  const effectiveMime =
    mime || (isImg ? 'image/png' : isAud ? 'audio/mpeg' : 'video/mp4');
  const objectUrl = await mapRepository.saveSingleAsset(
    mapId,
    assetId,
    bytes,
    effectiveMime,
  );

  const cleanCaption = stripFileExtension(file.name) || undefined;

  if (isImg) {
    let width = 160;
    let height = 108;
    if (objectUrl && typeof Image !== 'undefined') {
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
      originalName: file.name,
    };
    return {
      content: { type: 'image', assetId, width, height, mimeType: effectiveMime },
      fallbackRepresentation: {
        visual: { kind: 'asset', assetId },
        text: cleanCaption,
      },
      assetMeta,
    };
  }

  const assetMeta: AssetMeta = {
    id: assetId,
    mimeType: effectiveMime,
    byteSize: bytes.byteLength,
    originalName: file.name,
  };

  if (isAud) {
    return {
      content: { type: 'audio', assetId, mimeType: effectiveMime },
      fallbackRepresentation: {
        visual: { kind: 'icon', icon: 'speaker' },
        text: cleanCaption,
      },
      assetMeta,
    };
  }

  return {
    content: { type: 'video', assetId, mimeType: effectiveMime },
    fallbackRepresentation: {
      visual: { kind: 'icon', icon: 'play' },
      text: cleanCaption,
    },
    assetMeta,
  };
}

const AudioWidgetWorldSvg: React.FC<{
  doc: MapDocument;
  ownerId: string;
  assetId: string;
  durationSec?: number;
  label?: string;
  width: number;
  accentColor: string;
  textColor: string;
  isDark: boolean;
}> = ({ doc, ownerId, assetId, durationSec, label, width, accentColor, textColor, isDark }) => {
  const playingOwnerId = useStore(mediaPlaybackStore, (s) => s.playingAudioOwnerId);
  const isPlaying = playingOwnerId === ownerId;
  const hasLocalBlob = Boolean(getCachedAssetObjectUrl(doc.id, assetId));

  const durText = formatMediaDuration(durationSec);
  const displayCaption =
    label && durText && label !== durText
      ? `${durText} · ${label}`
      : label || durText || 'Аудио';
  const clipped = displayCaption.length > 20 ? `${displayCaption.slice(0, 19)}…` : displayCaption;

  const btnCx = -width / 2 + 18;
  const barsStart = btnCx + 20;
  const barHeights = [7, 13, 18, 10, 16, 11, 6];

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
        x={barsStart + barHeights.length * 4.5 + 5}
        y={4}
        textAnchor="start"
        fontFamily="Inter, sans-serif"
        fontSize={11.5}
        fontWeight={600}
        fill={textColor}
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
  isDark,
}) => {
  const posterUrl = posterAssetId ? getCachedAssetObjectUrl(doc.id, posterAssetId) : null;
  const hasVideoBlob = Boolean(getCachedAssetObjectUrl(doc.id, assetId));
  const durBadge = formatMediaDuration(durationSec);
  const hasCaption = Boolean(label?.trim());
  const frameW = Math.max(64, width - 8);
  const frameH = Math.max(40, height - (hasCaption ? 22 : 6));
  const frameY = hasCaption ? -height / 2 + 3 : -frameH / 2;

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

      {hasCaption && (
        <text
          x={0}
          y={height / 2 - 4}
          textAnchor="middle"
          fontFamily="Inter, sans-serif"
          fontSize={11}
          fontWeight={600}
          fill={textColor}
          pointerEvents="none"
        >
          {label!.length > 22 ? `${label!.slice(0, 21)}…` : label}
        </text>
      )}
    </g>
  );
};

const MediaVideoModalHud: React.FC<{ doc: MapDocument; isDark: boolean }> = ({ doc, isDark }) => {
  const modal = useStore(mediaPlaybackStore, (s) => s.activeVideoModal);
  if (!modal) return null;
  const url = getCachedAssetObjectUrl(doc.id, modal.assetId);
  if (!url) return null;

  return (
    <div
      className="floating-panel media-video-popover"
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

  if (node.locked) return null;
  const content = getNodeContent(node);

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
          {content.type}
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
            assetMetas: [unit.assetMeta],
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
          <Volume2 size={13} />
          <Film size={13} />
          <span>Медиа…</span>
        </button>

        <button
          type="button"
          className="btn"
          style={{ height: 28, padding: '0 9px', fontSize: 11.5 }}
          onClick={() => setShowLinkInput((v) => !v)}
          title="Сделать узел карточкой веб-ссылки"
        >
          <Link2 size={13} />
          <span>Ссылка</span>
        </button>
      </div>

      {showLinkInput && (
        <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
          <input
            type="url"
            className="input"
            placeholder="https://..."
            value={linkDraft}
            onChange={(e) => setLinkDraft(e.target.value)}
            style={{ flex: 1, height: 28, fontSize: 12 }}
          />
          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 28, padding: '0 10px', fontSize: 11.5 }}
            onClick={() => {
              const cleaned = linkDraft.trim();
              if (!cleaned) return;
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
            }}
          >
            OK
          </button>
        </div>
      )}
    </div>
  );
};

export const mediaContentPlugin: MindMapixPlugin = {
  id: MEDIA_CONTENT_PLUGIN_ID,
  name: 'Polymorphic Media Content (Image, Audio, Video & Links)',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Обработчики мультимедийного контента для узлов карты и заметок-листков: превью картинок, инлайн-аудиоплеер, видеокарточки с плеером, ссылки и Drag&Drop / Paste файлов на холст.',
  enabledByDefault: true,
  contentHandlers: [
    {
      id: 'builtin-media-content-handler',
      contentTypes: ['image', 'audio', 'video', 'link'],
      measure: ({ doc, content, fallback, surface }) => {
        const caption = fallback.text?.trim() ?? '';
        const captionW = caption ? estimateTextWidth(caption, 11.5, 'Inter', true) : 0;

        if (content.type === 'image') {
          const meta = doc.assets[content.assetId];
          const rawW = content.width ?? meta?.width ?? 156;
          const rawH = content.height ?? meta?.height ?? 104;
          const maxW = surface === 'node-organic' ? 136 : 176;
          const maxH = surface === 'node-organic' ? 92 : 122;
          const scale = Math.min(1, maxW / Math.max(1, rawW), maxH / Math.max(1, rawH));
          const imgW = Math.max(68, Math.round(rawW * scale));
          const imgH = Math.max(46, Math.round(rawH * scale));
          return {
            width: Math.max(imgW + 10, Math.min(196, Math.ceil(captionW + 22))),
            height: imgH + (caption ? 24 : 8),
          };
        }

        if (content.type === 'audio') {
          const dur = formatMediaDuration(content.durationSec);
          const display = caption || dur || 'Аудио';
          const textW = estimateTextWidth(display, 11.5, 'Inter', true);
          return {
            width: Math.max(138, Math.min(210, Math.ceil(78 + textW + 16))),
            height: surface === 'node-organic' ? 38 : 44,
          };
        }

        if (content.type === 'video') {
          const baseW = surface === 'node-organic' ? 132 : 154;
          const baseH = surface === 'node-organic' ? 76 : 88;
          return {
            width: Math.max(baseW, Math.min(196, Math.ceil(captionW + 20))),
            height: baseH + (caption ? 20 : 6),
          };
        }

        if (content.type === 'link') {
          const label = caption || content.previewTitle || content.url;
          const lw = estimateTextWidth(label.slice(0, 28), 12, 'Inter', true);
          return {
            width: Math.max(122, Math.min(210, Math.ceil(lw + 52))),
            height: 38,
          };
        }

        return null;
      },
      renderWorldSvg: ({
        doc,
        ownerId,
        content,
        fallback,
        width,
        height,
        accentColor,
        textColor,
        isDark,
      }) => {
        if (content.type === 'image') {
          const url = getCachedAssetObjectUrl(doc.id, content.assetId);
          // Если блоб ещё не докачался по P2P — возвращаем null, чтобы ядро показало FallbackRepresentation!
          if (!url) return null;
          const caption = fallback.text?.trim();
          const imgW = Math.max(44, width - 8);
          const imgH = Math.max(32, height - (caption ? 24 : 6));
          const imgY = caption ? -height / 2 + 3 : -imgH / 2;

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
              {caption && (
                <text
                  x={0}
                  y={height / 2 - 5}
                  textAnchor="middle"
                  fontFamily="Inter, sans-serif"
                  fontSize={11}
                  fontWeight={600}
                  fill={textColor}
                  pointerEvents="none"
                >
                  {caption.length > 24 ? `${caption.slice(0, 23)}…` : caption}
                </text>
              )}
            </g>
          );
        }

        if (content.type === 'audio') {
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
              isDark={isDark}
            />
          );
        }

        if (content.type === 'video') {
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
              isDark={isDark}
            />
          );
        }

        if (content.type === 'link') {
          const resolvedFb = resolveFallbackRepresentation(content, fallback);
          const label = resolvedFb.text || content.url;
          const clipped = label.length > 24 ? `${label.slice(0, 23)}…` : label;
          const iconCx = -width / 2 + 18;

          return (
            <g
              className="media-link-widget"
              data-media-widget="link"
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (typeof window !== 'undefined') {
                  window.open(content.url, '_blank', 'noopener,noreferrer');
                }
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
              <text x={iconCx} y={4.5} textAnchor="middle" fontSize={12} pointerEvents="none">
                🔗
              </text>
              <text
                x={iconCx + 19}
                y={4}
                textAnchor="start"
                fontFamily="Inter, sans-serif"
                fontSize={11.8}
                fontWeight={600}
                fill={accentColor}
                textDecoration="underline"
                pointerEvents="none"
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
        resolveAssetDataUrl,
      }) => {
        if (content.type === 'image') {
          const href = resolveAssetDataUrl(content.assetId);
          if (!href) return null;
          const caption = fallback.text?.trim();
          const imgW = Math.max(44, width - 8);
          const imgH = Math.max(32, height - (caption ? 24 : 6));
          const imgY = caption ? -height / 2 + 3 : -imgH / 2;
          const capSvg = caption
            ? `<text x="0" y="${(height / 2 - 5).toFixed(1)}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="${escapeXml(textColor)}">${escapeXml(caption.slice(0, 24))}</text>`
            : '';
          return `<g class="exp-media-image"><image href="${href}" x="${(-imgW / 2).toFixed(1)}" y="${imgY.toFixed(1)}" width="${imgW.toFixed(1)}" height="${imgH.toFixed(1)}" preserveAspectRatio="xMidYMid meet" />${capSvg}</g>`;
        }

        if (content.type === 'audio') {
          const btnCx = -width / 2 + 18;
          const barsStart = btnCx + 20;
          const barHeights = [7, 13, 18, 10, 16, 11, 6];
          const durText = formatMediaDuration(content.durationSec);
          const label = fallback.text || content.transcript || durText || 'Аудио';
          const barsSvg = barHeights
            .map(
              (bh, i) =>
                `<rect x="${(barsStart + i * 4.5).toFixed(1)}" y="${(-bh / 2).toFixed(1)}" width="2.6" height="${bh}" rx="1.3" fill="${escapeXml(accentColor)}" opacity="0.55" />`,
            )
            .join('');
          return `<g class="exp-media-audio"><circle cx="${btnCx.toFixed(1)}" cy="0" r="13" fill="rgba(15,23,42,0.07)" stroke="${escapeXml(accentColor)}" stroke-width="1.5" /><g transform="translate(${btnCx.toFixed(1)}, 0) scale(0.72)"><path d="M -8 -3.5 L -3.5 -3.5 L 1.5 -8 L 1.5 8 L -3.5 3.5 L -8 3.5 Z" fill="${escapeXml(accentColor)}" /></g>${barsSvg}<text x="${(barsStart + barHeights.length * 4.5 + 5).toFixed(1)}" y="4" font-family="Inter, sans-serif" font-size="11.5" font-weight="600" fill="${escapeXml(textColor)}">${escapeXml(label.slice(0, 20))}</text></g>`;
        }

        if (content.type === 'video') {
          const caption = fallback.text?.trim();
          const frameW = Math.max(64, width - 8);
          const frameH = Math.max(40, height - (caption ? 22 : 6));
          const frameY = caption ? -height / 2 + 3 : -frameH / 2;
          const posterHref = resolveAssetDataUrl(content.posterAssetId);
          const posterSvg = posterHref
            ? `<image href="${posterHref}" x="${(-frameW / 2 + 1).toFixed(1)}" y="${(frameY + 1).toFixed(1)}" width="${(frameW - 2).toFixed(1)}" height="${(frameH - 2).toFixed(1)}" preserveAspectRatio="xMidYMid slice" />`
            : '';
          const capSvg = caption
            ? `<text x="0" y="${(height / 2 - 4).toFixed(1)}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="${escapeXml(textColor)}">${escapeXml(caption.slice(0, 22))}</text>`
            : '';
          return `<g class="exp-media-video"><rect x="${(-frameW / 2).toFixed(1)}" y="${frameY.toFixed(1)}" width="${frameW.toFixed(1)}" height="${frameH.toFixed(1)}" rx="8" fill="#1e293b" />${posterSvg}<g transform="translate(0, ${(frameY + frameH / 2).toFixed(1)})"><circle cx="0" cy="0" r="14" fill="rgba(15,23,42,0.78)" stroke="#ffffff" stroke-width="1.5" /><path d="M -3.2 -5.4 L 6.4 0 L -3.2 5.4 Z" fill="#ffffff" /></g>${capSvg}</g>`;
        }

        return null;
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
        source,
      }) => {
        let handledCount = 0;
        for (let idx = 0; idx < files.length; idx++) {
          const file = files[idx]!;
          const unit = await ingestFileToContentUnit(doc.id, file);
          if (!unit) continue;
          handledCount += 1;

          // Если файл брошен прямо на узел карты — создаём дочерний медиа-узел;
          // если на свободное место холста (или вставлен через Paste) — бросаем как медиа-листок!
          if (source === 'drop' && targetNodeId && doc.nodes[targetNodeId] && !doc.nodes[targetNodeId]!.locked) {
            editor.addChildNode(targetNodeId, 'box', {
              content: unit.content,
              fallbackRepresentation: unit.fallbackRepresentation,
              assetMetas: [unit.assetMeta],
              idHint: {
                entity: 'node',
                pluginId: MEDIA_CONTENT_PLUGIN_ID,
                origin: 'manual',
                contentType: unit.content.type,
              },
              startEdit: false,
            });
          } else {
            const offsetPos: Point = {
              x: worldPoint.x + (idx % 3) * 168,
              y: worldPoint.y + Math.floor(idx / 3) * 118,
            };
            createStickyLeaflet(editor, {
              worldPos: offsetPos,
              content: unit.content,
              fallbackRepresentation: unit.fallbackRepresentation,
              assetMetas: [unit.assetMeta],
              startEdit: false,
              idHint: {
                entity: 'note',
                pluginId: MEDIA_CONTENT_PLUGIN_ID,
                origin: 'manual',
                contentType: unit.content.type,
              },
            });
          }
        }
        return handledCount > 0;
      },
    },
  ],
  inspectorSections: [
    {
      id: 'media-content-node-inspector',
      renderNodeSection: ({ doc, editor, node, isDark }) =>
        React.createElement(MediaNodeInspectorSection, { doc, editor, node, isDark }),
    },
  ],
};
