// SPDX-License-Identifier: MIT

import { getEffectiveVisibleChildrenIds } from '../model/decisionForks';
import {
  type ProgressiveLodFocusStep,
  type ResolvedSemanticLodState,
  computeProgressiveLodFocusTarget,
  resolveSemanticLodState,
} from '../model/gardenPulseAndLod';
import type { MapDocument, MindNode, Point } from '../model/types';
import { applySmartLayoutInPlace } from './smartLayout';

export interface AdaptiveNodeGeometryOverride {
  x: number;
  y: number;
  clearControlPoints: boolean;
}

/**
 * Вычисляет неразрушающую проекцию координат для текущего слоя `Semantic LOD`:
 * запускает 2D `SmartLayout` на облегчённой виртуальной копии документа, где
 * оптически скрытые потомки временно исключены из `childrenIds`, чтобы оставшиеся
 * ветви компактно и сбалансированно собирались вокруг центра без длинных пустых хвостов.
 *
 * Возвращает `null`, когда `Semantic LOD` не скрывает ни одной ветви — на рабочем
 * масштабе документ отображается строго в своих исходных сохранённых координатах.
 */
export function computeAdaptiveZoomLayoutCoords(
  doc: MapDocument,
  semanticLod: Pick<
    ResolvedSemanticLodState,
    'isLodActive' | 'lodVisibleNodeIds' | 'retractedCountByHostId'
  >,
): Map<string, AdaptiveNodeGeometryOverride> | null {
  if (!semanticLod.isLodActive) return null;
  let hasRetracted = false;
  for (const count of Object.values(semanticLod.retractedCountByHostId)) {
    if (count > 0) {
      hasRetracted = true;
      break;
    }
  }
  if (!hasRetracted) return null;

  const visibleSet = new Set(semanticLod.lodVisibleNodeIds);
  const scratchNodes: Record<string, MindNode> = {};

  for (const id of semanticLod.lodVisibleNodeIds) {
    const src = doc.nodes[id];
    if (!src) continue;
    const filteredChildren = src.childrenIds.filter((cid) => visibleSet.has(cid));
    scratchNodes[id] = {
      ...src,
      childrenIds: filteredChildren,
      geometry: {
        ...src.geometry,
        ...(src.geometry.controlPoints
          ? {
              controlPoints: [
                { ...src.geometry.controlPoints[0] },
                { ...src.geometry.controlPoints[1] },
              ] as [typeof src.geometry.controlPoints[0], typeof src.geometry.controlPoints[1]],
            }
          : {}),
      },
    };
  }

  const scratchDoc: MapDocument = {
    ...doc,
    nodes: scratchNodes,
  };

  applySmartLayoutInPlace(scratchDoc);

  const overrides = new Map<string, AdaptiveNodeGeometryOverride>();
  for (const id of semanticLod.lodVisibleNodeIds) {
    const orig = doc.nodes[id];
    const laidOut = scratchDoc.nodes[id];
    if (!orig || !laidOut) continue;
    const dx = laidOut.geometry.x - orig.geometry.x;
    const dy = laidOut.geometry.y - orig.geometry.y;
    const moved = Math.hypot(dx, dy) > 0.5;
    const cpCleared = Boolean(orig.geometry.controlPoints && !laidOut.geometry.controlPoints);
    if (moved || cpCleared) {
      overrides.set(id, {
        x: Math.round(laidOut.geometry.x * 10) / 10,
        y: Math.round(laidOut.geometry.y * 10) / 10,
        clearControlPoints: Boolean(orig.geometry.controlPoints) && (cpCleared || moved),
      });
    }
  }

  return overrides.size > 0 ? overrides : null;
}

export function applyAdaptiveCoordsToNodes(
  nodes: Record<string, MindNode>,
  overrides: ReadonlyMap<string, AdaptiveNodeGeometryOverride> | null,
): Record<string, MindNode> {
  if (!overrides || overrides.size === 0) return nodes;
  const nextNodes: Record<string, MindNode> = { ...nodes };
  let changed = false;

  for (const [id, ov] of overrides) {
    const orig = nodes[id];
    if (!orig) continue;
    nextNodes[id] = {
      ...orig,
      geometry: {
        ...orig.geometry,
        x: ov.x,
        y: ov.y,
        ...(ov.clearControlPoints ? { controlPoints: undefined } : {}),
      },
    };
    changed = true;
  }

  return changed ? nextNodes : nodes;
}

/**
 * Накладывает проекционные координаты на документ без мутации исходного `doc`
 * (сохраняя настоящие `childrenIds`, `collapsed`, `style`, `content`, `viewport`).
 */
export function applyAdaptiveCoordsToDoc(
  doc: MapDocument,
  overrides: ReadonlyMap<string, AdaptiveNodeGeometryOverride> | null,
): MapDocument {
  const nextNodes = applyAdaptiveCoordsToNodes(doc.nodes, overrides);
  return nextNodes === doc.nodes ? doc : { ...doc, nodes: nextNodes };
}

/**
 * Быстро строит проекционный документ для конкретного состояния `Semantic LOD`.
 */
export function buildAdaptiveZoomLayoutDoc(
  doc: MapDocument,
  semanticLod: Pick<
    ResolvedSemanticLodState,
    'isLodActive' | 'lodVisibleNodeIds' | 'retractedCountByHostId'
  >,
  enabled: boolean,
): MapDocument {
  if (!enabled) return doc;
  const overrides = computeAdaptiveZoomLayoutCoords(doc, semanticLod);
  return applyAdaptiveCoordsToDoc(doc, overrides);
}

/**
 * Интерполирует карту проекционных координат между предыдущим отображением `startPositions`
 * и целевым состоянием `targetOverrides` (или исходными координатами `doc`, если `targetOverrides === null`).
 */
export function interpolateAdaptiveCoords(
  doc: MapDocument,
  visibleIds: readonly string[],
  startPositions: ReadonlyMap<string, Point>,
  targetOverrides: ReadonlyMap<string, AdaptiveNodeGeometryOverride> | null,
  ease: number,
): Map<string, AdaptiveNodeGeometryOverride> {
  const out = new Map<string, AdaptiveNodeGeometryOverride>();
  const t = Math.max(0, Math.min(1, ease));

  const resolveStartPoint = (id: string, targetX: number, targetY: number): Point => {
    const direct = startPositions.get(id);
    if (direct) return direct;
    // Новораскрывшийся потомок плавно «вырастает» из предыдущей позиции своего видимого предка
    let cur = doc.nodes[id]?.parentId ?? null;
    const guard = new Set<string>();
    while (cur && !guard.has(cur)) {
      guard.add(cur);
      const ancStart = startPositions.get(cur);
      if (ancStart) {
        return {
          x: ancStart.x + (targetX - ancStart.x) * 0.3,
          y: ancStart.y + (targetY - ancStart.y) * 0.3,
        };
      }
      cur = doc.nodes[cur]?.parentId ?? null;
    }
    return { x: targetX, y: targetY };
  };

  for (const id of visibleIds) {
    const orig = doc.nodes[id];
    if (!orig) continue;
    const targetOv = targetOverrides?.get(id);
    const targetX = targetOv ? targetOv.x : orig.geometry.x;
    const targetY = targetOv ? targetOv.y : orig.geometry.y;
    const start = resolveStartPoint(id, targetX, targetY);
    const curX = start.x + (targetX - start.x) * t;
    const curY = start.y + (targetY - start.y) * t;
    const differsFromRaw = Math.hypot(curX - orig.geometry.x, curY - orig.geometry.y) > 0.35;
    if (differsFromRaw || targetOv?.clearControlPoints) {
      out.set(id, {
        x: Math.round(curX * 10) / 10,
        y: Math.round(curY * 10) / 10,
        clearControlPoints: Boolean(orig.geometry.controlPoints) && (Boolean(targetOv?.clearControlPoints) || differsFromRaw),
      });
    }
  }

  return out;
}

/**
 * Вычисляет целевой шаг поэтапного приближения (`·N` / капсула кроны) с учётом
 * того, где именно окажется узел и его раскрываемый слой ПОСЛЕ адаптивной перекладки
 * на целевом масштабе — камера летит прямо в точку приземления ветви без «убегания».
 */
export function resolveProgressiveLodFocusWithAdaptiveLayout(
  rawDoc: MapDocument,
  hostId: string,
  options: {
    currentZoom: number;
    uiControlScale?: number;
    paneWidth: number;
    paneHeight: number;
    localPreviewByNodeId?: Record<string, string>;
    semanticLodEnabled?: boolean;
    adaptiveZoomLayoutEnabled?: boolean;
  },
): ProgressiveLodFocusStep | null {
  const step = computeProgressiveLodFocusTarget(rawDoc, hostId, options);
  if (!step) return null;
  if (!options.adaptiveZoomLayoutEnabled || options.semanticLodEnabled === false) {
    return step;
  }

  const nextLod = resolveSemanticLodState(rawDoc, {
    zoom: step.targetZoom,
    uiControlScale: options.uiControlScale,
    enabled: true,
    selectedNodeIds: [hostId],
    localPreviewByNodeId: options.localPreviewByNodeId,
  });
  const nextDoc = buildAdaptiveZoomLayoutDoc(rawDoc, nextLod, true);
  const host = nextDoc.nodes[hostId];
  if (!host) return step;

  const nextVisibleSet = new Set(nextLod.lodVisibleNodeIds);
  const directChildIds = getEffectiveVisibleChildrenIds(nextDoc, hostId, {
    localPreviewByNodeId: options.localPreviewByNodeId,
  }).filter((cid) => nextVisibleSet.has(cid));

  const layerNodes: MindNode[] = [host];
  for (const cid of directChildIds) {
    const child = nextDoc.nodes[cid];
    if (child) layerNodes.push(child);
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of layerNodes) {
    const hw = Math.max(60, (n.geometry.width ?? 160) / 2);
    const hh = Math.max(24, (n.geometry.height ?? 48) / 2);
    minX = Math.min(minX, n.geometry.x - hw);
    maxX = Math.max(maxX, n.geometry.x + hw);
    minY = Math.min(minY, n.geometry.y - hh);
    maxY = Math.max(maxY, n.geometry.y + hh);
  }
  const boxCenterX = (minX + maxX) / 2;
  const boxCenterY = (minY + maxY) / 2;

  return {
    ...step,
    focusPoint: {
      x: Math.round((boxCenterX * 0.72 + host.geometry.x * 0.28) * 10) / 10,
      y: Math.round((boxCenterY * 0.72 + host.geometry.y * 0.28) * 10) / 10,
    },
  };
}
