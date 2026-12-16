// SPDX-License-Identifier: Apache-2.0
import { useMemo } from 'react';
import { Layers } from 'lucide-react';
import type { PluginEditorContext, CanvasFoldView } from '../../core/plugins/types';
import { edgesOf, nodeCaption } from '../../core/model/thoughtDepth';
import type { MapDocument } from '../../core/model/types';
import type { ThoughtSpace } from '../../core/model/thoughtSpace';
import { bounds } from './scene';
import { PROJECTION } from '../../core/model/projections';

export function DepthConnections({ doc, canvasFolds, isDark }: PluginEditorContext) {
  if (!canvasFolds?.hidden.size) return null;
  const { hidden, visible } = canvasFolds;
  const drawn = new Set<string>();
  return (
    <g
      fill="none"
      stroke={isDark ? '#67d8c8' : '#188879'}
      strokeWidth="1.75"
      strokeDasharray="5 5"
      pointerEvents="none"
    >
      {edgesOf(doc).map((edge) => {
        const from = hidden.get(edge.from) ?? edge.from,
          to = hidden.get(edge.to) ?? edge.to;
        if (
          from === to ||
          (from === edge.from && to === edge.to) ||
          !visible.has(from) ||
          !visible.has(to)
        )
          return null;
        const a = doc.nodes[from]?.geometry,
          b = doc.nodes[to]?.geometry;
        const key = JSON.stringify([from, to]);
        if (!a || !b || drawn.has(key)) return null;
        drawn.add(key);
        return (
          <path
            key={key}
            data-fold-edge={key}
            d={'M' + a.x + ' ' + a.y + ' L' + b.x + ' ' + b.y}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </g>
  );
}

export function DepthMarks({
  doc,
  space,
  folds,
  enter,
}: {
  doc: MapDocument;
  space: ThoughtSpace;
  folds: CanvasFoldView;
  enter: (id: string) => void;
}) {
  const marks = useMemo(() => {
    const ids = new Set(Object.keys(space.origins));
    for (const c of Object.values(space.contours)) if (c.revealsNodeId) ids.add(c.revealsNodeId);
    for (const n of Object.values(doc.nodes)) {
      if (n.attachments.linkedMapId || n.pluginData?.[PROJECTION]) ids.add(n.id);
    }
    return [...bounds(doc, [...ids].filter((id) => doc.nodes[id]))];
  }, [space, doc.nodes, doc.settings]);
  const { x, y, zoom } = doc.viewport;
  if (zoom < 0.38) return null;
  return (
    <>
      {marks.map(([id, b]) => {
        if (!folds.visible.has(id)) return null;
        const label = nodeCaption(doc, id);
        return (
          <button
            className="ts-depth-mark"
            key={id}
            aria-label={'Погрузиться в «' + label + '»'}
            title={'Погрузиться в «' + label + '»'}
            onClick={() => enter(id)}
            style={{ left: x + b.minX * zoom, top: y + b.minY * zoom }}
          >
            <Layers />
          </button>
        );
      })}
    </>
  );
}
