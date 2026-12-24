// SPDX-License-Identifier: MIT

import { CircleDot, StickyNote, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef } from 'react';
import type { AttachedFile, MapDocument, Point } from '../../core/model/types';
import { useLanguage } from '../../core/model/interfaceLanguage';
import type {
  CanvasCreateActionContext,
  CanvasCreateCapabilityStatus,
  CanvasCreateItemContribution,
} from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';

export const CanvasHoldProgressRing: React.FC<{
  localX: number;
  localY: number;
  durationMs: number;
  isDark: boolean;
}> = ({ localX, localY, durationMs, isDark }) => {
  const radius = 16;
  const circumference = 2 * Math.PI * radius;

  return (
    <div
      className="canvas-hold-progress-ring"
      data-testid="canvas-hold-progress-ring"
      style={{
        left: `${localX}px`,
        top: `${localY}px`,
      }}
      aria-hidden="true"
    >
      <svg width={42} height={42} viewBox="0 0 42 42">
        <circle
          cx={21}
          cy={21}
          r={radius}
          fill="none"
          stroke={isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(15, 23, 42, 0.14)'}
          strokeWidth={2.5}
        />
        <circle
          cx={21}
          cy={21}
          r={radius}
          fill="none"
          stroke={isDark ? '#38bdf8' : '#0284c7'}
          strokeWidth={2.7}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference}
          transform="rotate(-90 21 21)"
          style={{
            animation: `mmx-hold-ring-sweep ${Math.max(120, durationMs)}ms linear forwards`,
          }}
        />
        <circle
          cx={21}
          cy={21}
          r={3}
          fill={isDark ? '#38bdf8' : '#0284c7'}
        />
      </svg>
    </div>
  );
};

interface ResolvedCreateTile {
  id: string;
  label: string;
  subtitle?: string;
  order: number;
  accentColor: string;
  icon: React.ReactNode;
  capability: CanvasCreateCapabilityStatus;
  filePicker?: CanvasCreateItemContribution['filePicker'];
  onSelect?: (ctx: CanvasCreateActionContext) => Promise<void> | void;
}

export interface CanvasCreatePadProps {
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  worldPoint: Point;
  clientPoint: Point;
  localPoint: Point;
  containerWidth: number;
  containerHeight: number;
  pluginItems: CanvasCreateItemContribution[];
  onCreateCentralIdea: (worldPoint: Point) => void;
  onCreateStickyNote: (worldPoint: Point) => void;
  onOpenAttachedFiles?: (
    files: AttachedFile[],
    activeIndex: number,
    sourceLabel?: string,
  ) => void;
  onOpenInspectorTab?: (tab: 'style' | 'content') => void;
  onClose: () => void;
}

export const CanvasCreatePad: React.FC<CanvasCreatePadProps> = ({
  doc,
  editor,
  isDark,
  worldPoint,
  clientPoint,
  localPoint,
  containerWidth,
  containerHeight,
  pluginItems,
  onCreateCentralIdea,
  onCreateStickyNote,
  onOpenAttachedFiles,
  onOpenInspectorTab,
  onClose,
}) => {
  const { t, format } = useLanguage();
  const padRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const onOutsidePointerDown = (e: PointerEvent) => {
      if (padRef.current && !padRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onOutsidePointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onOutsidePointerDown, true);
    };
  }, [onClose]);

  const actionCtx: CanvasCreateActionContext = useMemo(
    () => ({
      doc,
      editor,
      isDark,
      worldPoint,
      clientPoint,
      onOpenAttachedFiles,
      onOpenInspectorTab,
      closePad: onClose,
    }),
    [
      doc,
      editor,
      isDark,
      worldPoint,
      clientPoint,
      onOpenAttachedFiles,
      onOpenInspectorTab,
      onClose,
    ],
  );

  const tiles = useMemo<ResolvedCreateTile[]>(() => {
    const coreTiles: ResolvedCreateTile[] = [
      {
        id: 'central-idea',
        label: t('Центральная мысль'),
        subtitle: t('Новая ось карты'),
        order: 10,
        accentColor: '#10b981',
        icon: <CircleDot size={18} color="#10b981" />,
        capability: { available: true },
        onSelect: ({ worldPoint: pt }) => {
          onCreateCentralIdea(pt);
        },
      },
      {
        id: 'sticky-note',
        label: t('Заметка'),
        subtitle: t('Двойной щелчок'),
        order: 20,
        accentColor: '#eab308',
        icon: <StickyNote size={18} color="#eab308" />,
        capability: { available: true },
        onSelect: ({ worldPoint: pt }) => {
          onCreateStickyNote(pt);
        },
      },
    ];

    const resolvedPlugins: ResolvedCreateTile[] = [];
    for (const item of pluginItems) {
      const cap = item.resolveCapability ? item.resolveCapability({ doc }) : { available: true };
      if (!cap.available && cap.hideWhenUnavailable) {
        continue;
      }
      resolvedPlugins.push({
        id: item.id,
        label: t(item.label),
        subtitle: !cap.available && cap.reason ? t(cap.reason) : item.subtitle ? t(item.subtitle) : undefined,
        order: item.order ?? 100,
        accentColor: item.accentColor ?? '#38bdf8',
        icon: item.icon,
        capability: cap,
        filePicker: item.filePicker,
        onSelect: item.onSelect,
      });
    }

    return [...coreTiles, ...resolvedPlugins].sort((a, b) => a.order - b.order);
  }, [doc, onCreateCentralIdea, onCreateStickyNote, pluginItems, t]);

  const padWidth = 304;
  const rows = Math.max(1, Math.ceil(tiles.length / 2));
  const estHeight = 52 + rows * 62;
  const safeW = containerWidth > 0 ? containerWidth : 1280;
  const safeH = containerHeight > 0 ? containerHeight : 800;

  const clampedLeft = Math.min(
    Math.max(16, localPoint.x - padWidth / 2),
    Math.max(16, safeW - padWidth - 16),
  );
  const placeAbove = localPoint.y + 20 + estHeight > safeH - 16 && localPoint.y - 20 - estHeight >= 16;
  const clampedTop = placeAbove
    ? Math.max(16, localPoint.y - 18 - estHeight)
    : Math.min(Math.max(16, localPoint.y + 18), Math.max(16, safeH - estHeight - 16));

  return (
    <>
      <div
        className="canvas-create-reticle"
        data-testid="canvas-create-reticle"
        style={{
          left: `${localPoint.x}px`,
          top: `${localPoint.y}px`,
        }}
        aria-hidden="true"
      />
      <div
        ref={padRef}
        className={`canvas-create-pad ${isDark ? 'is-dark' : 'is-light'}`}
        data-testid="canvas-create-pad"
        role="menu"
        aria-label={t('Пульт создания')}
        style={{
          left: `${clampedLeft}px`,
          top: `${clampedTop}px`,
          width: `${padWidth}px`,
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="canvas-create-pad-header">
          <span className="canvas-create-pad-title">{t('Пульт создания')}</span>
          <button
            type="button"
            className="icon-btn canvas-create-pad-close"
            onClick={onClose}
            aria-label={t('Закрыть пульт создания')}
            title={t('Закрыть (Esc)')}
          >
            <X size={14} />
          </button>
        </div>

        <div className="canvas-create-pad-grid">
          {tiles.map((tile) => {
            const isAvailable = tile.capability.available;
            const titleText = !isAvailable
              ? (tile.capability.reason ? t(tile.capability.reason) : null) ||
                format('{label} — недоступно', { label: tile.label })
              : tile.subtitle
                ? `${tile.label} · ${tile.subtitle}`
                : tile.label;

            if (tile.filePicker && isAvailable) {
              const picker = tile.filePicker;
              return (
                <label
                  key={tile.id}
                  role="menuitem"
                  data-canvas-create-item={tile.id}
                  className="canvas-create-tile"
                  title={titleText}
                  style={
                    {
                      '--tile-accent': tile.accentColor,
                    } as React.CSSProperties
                  }
                >
                  <input
                    type="file"
                    data-canvas-create-input={tile.id}
                    accept={picker.accept}
                    multiple={picker.multiple}
                    capture={picker.capture}
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const pickedFiles = Array.from(e.target.files ?? []);
                      e.target.value = '';
                      if (pickedFiles.length === 0) return;
                      await picker.onFilesSelected(pickedFiles, actionCtx);
                      onClose();
                    }}
                  />
                  <span className="canvas-create-tile-icon">{tile.icon}</span>
                  <span className="canvas-create-tile-copy">
                    <span className="canvas-create-tile-label">{tile.label}</span>
                    {tile.subtitle && (
                      <span className="canvas-create-tile-subtitle">{tile.subtitle}</span>
                    )}
                  </span>
                </label>
              );
            }

            return (
              <button
                key={tile.id}
                type="button"
                role="menuitem"
                data-canvas-create-item={tile.id}
                className={`canvas-create-tile ${!isAvailable ? 'is-disabled' : ''}`}
                disabled={!isAvailable}
                aria-disabled={!isAvailable}
                title={titleText}
                style={
                  {
                    '--tile-accent': tile.accentColor,
                  } as React.CSSProperties
                }
                onClick={async () => {
                  if (!isAvailable) return;
                  await tile.onSelect?.(actionCtx);
                  onClose();
                }}
              >
                <span className="canvas-create-tile-icon">{tile.icon}</span>
                <span className="canvas-create-tile-copy">
                  <span className="canvas-create-tile-label">{tile.label}</span>
                  {tile.subtitle && (
                    <span className="canvas-create-tile-subtitle">{tile.subtitle}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
};
