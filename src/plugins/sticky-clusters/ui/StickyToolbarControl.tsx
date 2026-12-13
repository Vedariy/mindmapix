// SPDX-License-Identifier: Apache-2.0

import { GitBranchPlus, Plus, StickyNote, Trash2, X } from 'lucide-react';
import React from 'react';
import { isFreeRootNode } from '../../../core/model/document';
import type { MapDocument, Point } from '../../../core/model/types';
import type {
  CreationMenuItemDescriptor,
  DockContextShelfDescriptor,
  PluginEditorContext,
} from '../../../core/plugins/types';
import type { EditorController } from '../../../core/store/editorStore';
import {
  createStickyLeaflet,
  crystallizeStickyLeafletsToBranch,
  deleteStickyLeaflets,
  setStickyLeafletTone,
  toggleStickyQuickDropMode,
} from '../stickyActions';
import {
  STICKY_TONE_SWATCHES,
  STICKY_TONES_ORDER,
  computeLeafletDimensions,
  getStickyDocData,
  rectGapBetweenLeaflets,
  resolveLeafletRawWorldPoint,
  resolveStickyScene,
} from '../stickyModel';
import { selectStickyNote, stickyUiStore } from '../stickyUiStore';

export interface VisibleCanvasViewportHint {
  width: number;
  height: number;
  offsetLeft?: number;
  offsetTop?: number;
}

/**
 * Находит локальный центр (относительно левого верхнего угла `svg.canvas-stage`)
 * реально видимой части холста с учётом Split-View и открытых боковых панелей.
 */
function resolveVisibleCanvasLocalCenter(viewportHint?: VisibleCanvasViewportHint): Point {
  if (viewportHint && viewportHint.width > 0 && viewportHint.height > 0) {
    return {
      x: (viewportHint.offsetLeft ?? 0) + viewportHint.width * 0.5,
      y: (viewportHint.offsetTop ?? 0) + viewportHint.height * 0.5,
    };
  }

  if (typeof document !== 'undefined') {
    const pane = document.querySelector<HTMLElement>('.editor-map-pane');
    if (pane && (pane.scrollLeft !== 0 || pane.scrollTop !== 0)) {
      pane.scrollLeft = 0;
      pane.scrollTop = 0;
    }

    const stage = document.querySelector<SVGSVGElement>('svg.canvas-stage') ?? pane;

    if (stage) {
      const rect = stage.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        let visLeft = rect.left;
        let visRight = rect.right;
        let visTop = rect.top;
        let visBottom = rect.bottom;

        if (
          typeof window !== 'undefined' &&
          window.innerWidth > 0 &&
          window.innerHeight > 0 &&
          (rect.left < 0 || rect.top < 0)
        ) {
          visLeft = Math.max(visLeft, 0);
          visRight = Math.min(visRight, window.innerWidth);
          visTop = Math.max(visTop, 0);
          visBottom = Math.min(visBottom, window.innerHeight);
          if (visRight - visLeft < 80) {
            visLeft = rect.left;
            visRight = rect.right;
          }
          if (visBottom - visTop < 80) {
            visTop = rect.top;
            visBottom = rect.bottom;
          }
        }

        // Учитываем открытые плавающие панели слева (Структура / История) и справа (Инспектор),
        // чтобы новая заметка появлялась строго по центру открытого окна холста, а не под панелью.
        const leftDrawers = document.querySelectorAll<HTMLElement>(
          '.outline-drawer, .fast-toolbar-floating.dock-left',
        );
        for (const el of leftDrawers) {
          const r = el.getBoundingClientRect();
          if (
            r.width > 0 &&
            r.height > 0 &&
            r.left <= rect.left + 40 &&
            r.right > visLeft &&
            visRight - r.right >= 200
          ) {
            visLeft = r.right;
          }
        }

        const rightDrawers = document.querySelectorAll<HTMLElement>('.inspector-drawer');
        for (const el of rightDrawers) {
          const r = el.getBoundingClientRect();
          if (
            r.width > 0 &&
            r.height > 0 &&
            r.right >= rect.right - 40 &&
            r.left < visRight &&
            r.left - visLeft >= 200
          ) {
            visRight = r.left;
          }
        }

        return {
          x: (visLeft + visRight) * 0.5 - rect.left,
          y: (visTop + visBottom) * 0.5 - rect.top,
        };
      }

      if (stage.clientWidth > 0 && stage.clientHeight > 0) {
        return {
          x: stage.clientWidth * 0.5,
          y: stage.clientHeight * 0.5,
        };
      }
    }
  }

  if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
    return {
      x: window.innerWidth * 0.5,
      y: window.innerHeight * 0.5,
    };
  }

  return { x: 640, y: 400 };
}

/**
 * Выбирает свободную мировую точку по центру видимой части экрана для создания заметки-листка.
 * Последовательные клики без панорамирования аккуратно раскладываются вокруг центра в органический кластер.
 */
export function pickSmartStickyDropSpot(
  doc: MapDocument,
  _selectedNodeId?: string | null,
  viewportHint?: VisibleCanvasViewportHint,
): Point {
  const localCenter = resolveVisibleCanvasLocalCenter(viewportHint);
  const zoom = doc.viewport.zoom > 0 ? doc.viewport.zoom : 1;
  const baseX = (localCenter.x - doc.viewport.x) / zoom;
  const baseY = (localCenter.y - doc.viewport.y) / zoom;

  const data = getStickyDocData(doc);
  const newDims = computeLeafletDimensions('');
  const existing = Object.values(data.notes).map((n) => {
    const p = resolveLeafletRawWorldPoint(doc, n);
    const d = computeLeafletDimensions(n, doc);
    return { x: p.x, y: p.y, width: d.width, height: d.height };
  });

  // Первый клик ставит заметку ровно в центр видимой области экрана; последующие нажатия «+»
  // симметрично раскладываются вокруг центра внутри радиуса кластера без наложения друг на друга.
  const slots: Point[] = [
    { x: 0, y: 0 },
    { x: 142, y: 8 },
    { x: 12, y: 68 },
    { x: -138, y: 10 },
    { x: -8, y: -66 },
    { x: 146, y: 74 },
    { x: -134, y: 76 },
    { x: 138, y: -58 },
    { x: -140, y: -58 },
  ];

  for (const s of slots) {
    const cand = {
      x: baseX + s.x,
      y: baseY + s.y,
      width: newDims.width,
      height: newDims.height,
    };
    if (!existing.some((b) => rectGapBetweenLeaflets(cand, b) < 8)) {
      return { x: cand.x, y: cand.y };
    }
  }

  // Если все 9 центральных слотов заняты, раскручиваем компактную спираль от центра экрана
  for (let ring = 1; ring <= 16; ring++) {
    const angle = ring * 2.399963; // золотой угол
    const radius = 150 + ring * 24;
    const cand = {
      x: baseX + Math.cos(angle) * radius,
      y: baseY + Math.sin(angle) * radius * 0.72,
      width: newDims.width,
      height: newDims.height,
    };
    if (!existing.some((b) => rectGapBetweenLeaflets(cand, b) < 8)) {
      return { x: cand.x, y: cand.y };
    }
  }

  return { x: baseX + 24, y: baseY + 24 };
}

export const StickyToolbarControl: React.FC<{
  doc: MapDocument;
  editor: EditorController;
}> = ({ doc, editor }) => {
  const data = getStickyDocData(doc);
  const active = Boolean(data.quickDropMode);
  const notesCount = Object.keys(data.notes).length;

  return (
    <div className="sticky-dock-split-pill">
      <button
        type="button"
        data-dock-tool-id="sticky-clusters-mode"
        className={`icon-btn fast-toolbar-btn ${active ? 'active' : ''}`}
        onClick={() => toggleStickyQuickDropMode(editor)}
        aria-pressed={active}
        title={
          active
            ? 'Режим заметок-листков включён (двойной щелчок по пустому холсту создаёт заметку; удержание — Пульт создания)'
            : 'Заметки-листки (двойной щелчок по пустому месту холста создаёт заметку всегда; удержание — Пульт создания)'
        }
      >
        <StickyNote size={16} color={active ? '#eab308' : undefined} />
        <span className="dock-tool-label">
          Листки{notesCount > 0 ? ` (${notesCount})` : ''}
        </span>
      </button>

      <button
        type="button"
        className="icon-btn fast-toolbar-btn sticky-dock-add-btn"
        onClick={() => {
          const pos = pickSmartStickyDropSpot(doc, editor.store.state.selectedNodeId);
          createStickyLeaflet(editor, { worldPos: pos, startEdit: true });
        }}
        title="Добавить свободную заметку-листок по центру видимого экрана"
        aria-label="Добавить заметку-листок"
      >
        <Plus size={14} />
      </button>
    </div>
  );
};

export function getStickyCreationMenuItems(
  ctx: PluginEditorContext,
): CreationMenuItemDescriptor[] {
  const { doc, editor } = ctx;
  const data = getStickyDocData(doc);
  const notesCount = Object.keys(data.notes).length;

  return [
    {
      id: 'create-sticky-note',
      label: 'Заметка',
      badge: notesCount > 0 ? notesCount : undefined,
      accentColor: '#eab308',
      title: 'Добавить свободную заметку-листок (или двойной щелчок по пустому месту холста)',
      icon: <StickyNote size={16} color="#eab308" />,
      onCreate: () => {
        const pos = pickSmartStickyDropSpot(doc, editor.store.state.selectedNodeId);
        createStickyLeaflet(editor, { worldPos: pos, startEdit: true });
        return pos;
      },
    },
  ];
}

export function resolveStickyDockContextShelf(
  ctx: PluginEditorContext,
): DockContextShelfDescriptor | null {
  const { doc, editor, isDark } = ctx;
  const data = getStickyDocData(doc);
  const uiState = stickyUiStore.state;
  const editorSelectedFreeIds = editor.store.state.selectedNodeIds.filter((id) =>
    isFreeRootNode(doc, id),
  );
  const validSelectedIds =
    editorSelectedFreeIds.length > 0
      ? editorSelectedFreeIds
      : uiState.selectedNoteIds.filter((id) => Boolean(data.notes[id]));

  if (validSelectedIds.length > 1) {
    const scene = resolveStickyScene(doc, null);
    const primaryLf = scene.leaflets.find((l) => l.note.id === validSelectedIds[0]);
    const targetNodeId = primaryLf?.effectiveAnchorId ?? doc.rootIds[0];

    return {
      id: 'sticky-multi-select-context',
      anchorToolId: 'tool-create',
      accentColor: '#eab308',
      priority: 96,
      ariaLabel: 'Групповые действия с выбранными заметками-листками',
      content: (
        <>
          <span className="dock-shelf-title">Выбрано листков: {validSelectedIds.length}</span>
          <div className="toolbar-divider" />
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {STICKY_TONES_ORDER.map((tone) => {
              const swatch =
                tone === 'auto' ? '#0284c7' : STICKY_TONE_SWATCHES[tone].strokeLight;
              return (
                <button
                  key={tone}
                  type="button"
                  aria-label={`Окрасить выбранные листки: ${tone}`}
                  title={tone === 'auto' ? 'В цвет ближайшей ветки' : `Оттенок: ${tone}`}
                  onClick={() => setStickyLeafletTone(editor, validSelectedIds, tone)}
                  style={{
                    width: 15,
                    height: 15,
                    borderRadius: '50%',
                    border: `1px solid ${isDark ? 'rgba(226,232,240,0.4)' : 'rgba(15,23,42,0.25)'}`,
                    background: swatch,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                />
              );
            })}
          </div>
          {targetNodeId && (
            <>
              <div className="toolbar-divider" />
              <button
                type="button"
                className="btn btn-primary dock-shelf-chip"
                onClick={(e) =>
                  crystallizeStickyLeafletsToBranch(editor, {
                    noteIds: validSelectedIds,
                    targetNodeId,
                    clone: e.shiftKey,
                  })
                }
                title="Превратить выбранные листки в ветви ближайшего узла"
              >
                <GitBranchPlus size={13} />
                <span>В ветки</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="btn dock-shelf-chip"
            style={{ color: '#ef4444' }}
            onClick={() => deleteStickyLeaflets(editor, validSelectedIds)}
            title="Удалить выбранные листки (Delete)"
          >
            <Trash2 size={13} />
            <span>Удалить</span>
          </button>
          <button
            type="button"
            className="icon-btn dock-shelf-dismiss"
            onClick={() => {
              editor.selectNode(null);
              selectStickyNote(null);
            }}
            aria-label="Сбросить выделение листков"
            title="Сбросить выделение листков (Esc)"
          >
            <X size={14} />
          </button>
        </>
      ),
    };
  }

  if (data.quickDropMode && !uiState.editingNoteId) {
    return {
      id: 'sticky-quick-drop-context',
      anchorToolId: 'tool-create',
      accentColor: '#eab308',
      priority: 85,
      ariaLabel: 'Режим быстрого создания заметок-листков',
      content: (
        <>
          <span className="dock-shelf-title">Листки · 2× клик по холсту</span>
          <div className="toolbar-divider" />
          <button
            type="button"
            className="btn dock-shelf-chip"
            onClick={() => {
              const pos = pickSmartStickyDropSpot(doc, editor.store.state.selectedNodeId);
              createStickyLeaflet(editor, { worldPos: pos, startEdit: true });
            }}
            title="Добавить заметку-листок в центр экрана"
          >
            <Plus size={13} />
            <span>Новый листок</span>
          </button>
          <button
            type="button"
            className="icon-btn dock-shelf-dismiss"
            onClick={() => toggleStickyQuickDropMode(editor)}
            aria-label="Выключить режим листков"
            title="Выключить режим быстрого создания листков"
          >
            <X size={14} />
          </button>
        </>
      ),
    };
  }

  return null;
}
