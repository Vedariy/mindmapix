// SPDX-License-Identifier: Apache-2.0
import { computeNodeWorldBounds2D } from '../../core/layout/smartLayout';
import { getVisibleNodeIds } from '../../core/model/document';
import type { MapDocument, Point } from '../../core/model/types';
import {
  nodeIds,
  readSpace,
  summary,
  type ThoughtSpace,
  type Revision,
} from '../../core/model/thoughtSpace';
import { outline, type Box } from './outline';
export type { Box } from './outline';

export const colors = ['#0d9488', '#9061c9', '#ce7544', '#437acc'];
export function bounds(doc: MapDocument, ids = getVisibleNodeIds(doc)) {
  return new Map(ids.map((id) => [id, computeNodeWorldBounds2D(doc, doc.nodes[id])]));
}
export function nearby(rects: Map<string, Box>, skip: Set<string>, at: Point, zoom: number) {
  const hits: { id: string; distance: number }[] = [];
  for (const [id, b] of rects) {
    if (skip.has(id)) continue;
    const distance =
      Math.hypot(
        Math.max(0, b.minX - at.x, at.x - b.maxX),
        Math.max(0, b.minY - at.y, at.y - b.maxY),
      ) * zoom;
    if (distance <= 160) hits.push({ id, distance });
  }
  return hits.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id)).slice(0, 3);
}
export function cardBounds(p: Point) {
  return { minX: p.x - 105, minY: p.y - 51, maxX: p.x + 105, maxY: p.y + 51 };
}
function parts(
  s: ThoughtSpace,
  rev: Revision | undefined,
  rects: Map<string, Box>,
  hidden?: ReadonlyMap<string, string>,
) {
  const boxes = new Map<string, Box>();
  if (!rev) return boxes;
  for (const m of rev.members) {
    if (hidden?.has(m.id)) continue;
    if (m.kind === 'placement' && s.placements[m.id]) {
      boxes.set(m.id, cardBounds(s.placements[m.id].position));
    } else {
      for (const id of m.kind === 'node' ? [m.id] : nodeIds(s, s.revisions[m.revisionId ?? ''])) {
        const b = rects.get(id);
        if (b) boxes.set(id, b);
      }
    }
  }
  return boxes;
}

export function scene(
  doc: MapDocument,
  s: ThoughtSpace,
  rects: Map<string, Box>,
  hidden?: ReadonlyMap<string, string>,
  steepness?: number,
) {
  const labels: Point[] = [];
  const contours = Object.values(s.contours).flatMap((c, i) => {
    const r = s.revisions[c.headRevisionId];
    if (c.revealsNodeId) return [];
    const members = parts(s, r, rects, hidden);
    if (!members.size) return [];
    const shape = outline(doc, members, steepness);
    const at = c.position ? { ...c.position } : shape.at;
    while (
      !c.position &&
      labels.some((l) => Math.abs(l.x - at.x) < 140 && Math.abs(l.y - at.y) < 28)
    )
      at.y -= 30;
    labels.push(at);
    return [
      {
        id: c.id,
        pathD: shape.pathD,
        boxes: [
          shape.bounds,
          { minX: at.x - 66, minY: at.y - 13, maxX: at.x + 66, maxY: at.y + 13 },
        ],
        at,
        label: c.title || 'Вместе · ' + (r?.members.length ?? 0),
        color: colors[i % colors.length],
      },
    ];
  });
  const placements = Object.values(s.placements)
    .filter((p) => !hidden?.has(p.id))
    .map((p) => {
      const r = s.revisions[p.revisionId];
      const title = r?.contourId && s.contours[r.contourId]?.title;
      return {
        ...p,
        title: title || summary(r),
        topics: p.contextRefs.map((id) => doc.nodes[id]?.text || 'Недоступно').join(' + '),
      };
    });
  return { contours, placements };
}

export function clip(text: string, length = 24) {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > length ? line.slice(0, length - 1) + '…' : line;
}
const escape = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export function standalone({ doc, isDarkTheme }: { doc: MapDocument; isDarkTheme: boolean }) {
  const s = readSpace(doc);
  if (!s) return null;
  const { contours, placements } = scene(doc, s, bounds(doc));
  const extents: Box[] = [];
  const lines: string[] = [],
    cards: string[] = [];
  const ink = isDarkTheme ? '#e5f6f4' : '#20363b';
  const paper = isDarkTheme ? '#192831' : '#fff';
  for (const { pathD, boxes, at, color, label } of contours) {
    lines.push(`<path d="${pathD}" stroke="${color}" fill="none" stroke-width="2"/>`);
    lines.push(
      `<text x="${at.x}" y="${at.y}" text-anchor="middle" font-size="13" fill="${ink}">${escape(clip(label, 18))}</text>`,
    );
    extents.push(cardBounds(at), ...boxes);
  }
  for (const p of placements) {
    extents.push(cardBounds(p.position));
    cards.push(
      `<g transform="translate(${p.position.x} ${p.position.y})"><rect x="-105" y="-51" width="210" height="102" rx="16" fill="${paper}" stroke="#0d9488"/>` +
        ['↗ Проекция', p.title, p.topics, p.note || '']
          .map(
            (v, i) =>
              `<text x="-91" y="${i * 21 - 28}" font-size="12" fill="${ink}">${escape(clip(v, 22))}</text>`,
          )
          .join('') +
        '</g>',
    );
  }
  if (!extents.length) return null;
  const box = extents.reduce((a, b) => ({
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  }));
  return { underlaySvg: lines.join(''), overlaySvg: cards.join(''), bounds: box };
}
