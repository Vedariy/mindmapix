// SPDX-License-Identifier: Apache-2.0

import { Plus, StickyNote } from 'lucide-react';
import React from 'react';
import { getNodeExitDirection } from '../../../core/geometry/bezier';
import type { MapDocument, Point } from '../../../core/model/types';
import type { EditorController } from '../../../core/store/editorStore';
import { createStickyLeaflet, toggleStickyQuickDropMode } from '../stickyActions';
import {
  computeLeafletDimensions,
  getStickyDocData,
  rectGapBetweenLeaflets,
  resolveLeafletRawWorldPoint,
} from '../stickyModel';

/**
 * Выбирает удобную свободную точку рядом с выбранным узлом (или в центре экрана) для быстрого сброса листка.
 */
export function pickSmartStickyDropSpot(doc: MapDocument, selectedNodeId: string | null): Point {
  const targetId = selectedNodeId && doc.nodes[selectedNodeId] ? selectedNodeId : doc.rootIds[0];
  const anchor = targetId ? doc.nodes[targetId] : undefined;

  let baseX = 0;
  let baseY = 0;
  if (anchor) {
    const dir = anchor.parentId ? getNodeExitDirection(doc, anchor.id) : 1;
    baseX = anchor.geometry.x + dir * (anchor.kind === 'central' ? 210 : 120);
    baseY = anchor.geometry.y + (anchor.kind === 'central' ? -135 : 78);
  } else if (typeof window !== 'undefined') {
    baseX = (window.innerWidth * 0.5 - doc.viewport.x) / doc.viewport.zoom;
    baseY = (window.innerHeight * 0.5 - doc.viewport.y) / doc.viewport.zoom;
  }

  const data = getStickyDocData(doc);
  const newDims = computeLeafletDimensions('');
  const existing = Object.values(data.notes).map((n) => {
    const p = resolveLeafletRawWorldPoint(doc, n);
    const d = computeLeafletDimensions(n, doc);
    return { x: p.x, y: p.y, width: d.width, height: d.height };
  });

  // Слегка сдвигаем по спирали/сетке внутри радиуса кластера, чтобы последовательные нажатия «+»
  // сами складывались в аккуратный органический кластер без наложения друг на друга
  const slots: Point[] = [
    { x: 0, y: 0 },
    { x: 142, y: 8 },
    { x: 12, y: 68 },
    { x: 146, y: 74 },
    { x: -138, y: 12 },
    { x: 24, y: 136 },
    { x: 156, y: 140 },
    { x: 286, y: 16 },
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
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
      <button
        type="button"
        className={`icon-btn ${active ? 'active' : ''}`}
        onClick={() => toggleStickyQuickDropMode(editor)}
        aria-pressed={active}
        title={
          active
            ? 'Режим заметок-листков включён: двойной клик по пустому фону бросает листок (нажмите, чтобы выключить)'
            : 'Включить режим заметок-листков (двойной клик по пустому фону создаёт листок; Alt + двойной клик работает всегда)'
        }
      >
        <StickyNote size={16} color={active ? '#eab308' : undefined} />
        <span className="toolbar-plugin-label">
          Листки{notesCount > 0 ? ` (${notesCount})` : ''}
        </span>
      </button>

      <button
        type="button"
        className="icon-btn"
        style={{ padding: '0 6px' }}
        onClick={() => {
          const pos = pickSmartStickyDropSpot(doc, editor.store.state.selectedNodeId);
          createStickyLeaflet(editor, { worldPos: pos, startEdit: true });
        }}
        title="Бросить новую заметку-листок рядом с текущей веткой"
        aria-label="Добавить заметку-листок"
      >
        <Plus size={14} />
      </button>
    </div>
  );
};
