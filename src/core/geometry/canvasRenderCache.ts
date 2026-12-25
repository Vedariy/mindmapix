// SPDX-License-Identifier: MIT

import type { MapDocument, MindNode } from '../model/types';
import { type CubicBezier, cubicToSvgPath, getNodeExitDirection } from './bezier';
import { computeOpticalBranchWidths } from './gentleZoomOptics';
import { computeTaperedBranchPath, getBranchWidths } from './taperedPolygon';
import {
  type OrganicTextGuide,
  computeDisplayBranchCurve,
  computeOrganicTextGuide,
} from './textLayout';

export interface CachedBranchRenderPath {
  startWidth: number;
  endWidth: number;
  strokePathD: string;
  polyD: string;
}

interface CurveCacheEntry {
  node: MindNode;
  parent: MindNode;
  organicness: number;
  steepness: number | undefined;
  isSpeed: boolean;
  speedExitDir: 1 | -1;
  curve: CubicBezier;
}

interface TextGuideCacheEntry {
  node: MindNode;
  parent: MindNode;
  curve: CubicBezier;
  startWidth: number;
  endWidth: number;
  displayLabel: string;
  guide: OrganicTextGuide;
}

export interface LiveCameraViewport {
  x: number;
  y: number;
  zoom: number;
}

type LiveCameraListener = (viewport: LiveCameraViewport) => void;
const liveCameraListenersByHost = new WeakMap<object, Set<LiveCameraListener>>();

/**
 * Сверхлёгкий канал прямого оповещения о «живой» камере во время непрерывного
 * паннинга/зума (обновляет DOM-рамку миникарты и `%` масштаба без ререндера React).
 */
export function subscribeLiveCameraPreview(
  host: object,
  listener: LiveCameraListener,
): () => void {
  let set = liveCameraListenersByHost.get(host);
  if (!set) {
    set = new Set();
    liveCameraListenersByHost.set(host, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

export function emitLiveCameraPreview(
  host: object,
  viewport: LiveCameraViewport,
): void {
  const set = liveCameraListenersByHost.get(host);
  if (!set || set.size === 0) return;
  for (const listener of set) {
    listener(viewport);
  }
}

interface BranchPathCacheEntry {
  curve: CubicBezier;
  startWidth: number;
  endWidth: number;
  strokePathD: string;
  polyD: string;
  hasPolyD: boolean;
  result: CachedBranchRenderPath;
}

export interface BranchGeometryCacheStats {
  curveHits: number;
  curveMisses: number;
  guideHits: number;
  guideMisses: number;
  pathHits: number;
  pathMisses: number;
}

/**
 * Инкрементальный кэш геометрии ветвей для холста редактора.
 *
 * Поскольку Immer сохраняет ссылочную идентичность всех незатронутых узлов `MindNode`,
 * при перетаскивании одной ветки на большой карте (300–1000+ узлов) пересчитываются
 * только изменившиеся ветви и их прямые потомки, а не вся карта целиком.
 */
export class BranchRenderGeometryCache {
  private readonly curveCache = new Map<string, CurveCacheEntry>();
  private readonly guideCache = new Map<string, TextGuideCacheEntry>();
  private readonly pathCache = new Map<string, BranchPathCacheEntry>();

  public stats: BranchGeometryCacheStats = {
    curveHits: 0,
    curveMisses: 0,
    guideHits: 0,
    guideMisses: 0,
    pathHits: 0,
    pathMisses: 0,
  };

  resetStats(): void {
    this.stats = {
      curveHits: 0,
      curveMisses: 0,
      guideHits: 0,
      guideMisses: 0,
      pathHits: 0,
      pathMisses: 0,
    };
  }

  clear(): void {
    this.curveCache.clear();
    this.guideCache.clear();
    this.pathCache.clear();
  }

  resolveCurves(
    doc: Pick<MapDocument, 'nodes' | 'settings'>,
    visibleIds: readonly string[],
    visibleSet: ReadonlySet<string>,
    effectiveSteepness?: number,
  ): Map<string, CubicBezier> {
    const result = new Map<string, CubicBezier>();
    const isSpeed = doc.settings.viewMode === 'speed';
    const organicness = doc.settings.organicness;

    for (const id of visibleIds) {
      const node = doc.nodes[id];
      if (!node || !node.parentId || !visibleSet.has(node.parentId)) continue;
      const parent = doc.nodes[node.parentId];
      if (!parent) continue;

      const speedExitDir: 1 | -1 =
        isSpeed && node.kind === 'organic' ? getNodeExitDirection(doc, id) : 1;

      const prev = this.curveCache.get(id);
      if (
        prev &&
        prev.node === node &&
        prev.parent === parent &&
        prev.organicness === organicness &&
        prev.steepness === effectiveSteepness &&
        prev.isSpeed === isSpeed &&
        prev.speedExitDir === speedExitDir
      ) {
        this.stats.curveHits += 1;
        result.set(id, prev.curve);
        continue;
      }

      this.stats.curveMisses += 1;
      const curve = computeDisplayBranchCurve(doc, node, parent, effectiveSteepness);
      this.curveCache.set(id, {
        node,
        parent,
        organicness,
        steepness: effectiveSteepness,
        isSpeed,
        speedExitDir,
        curve,
      });
      result.set(id, curve);
    }

    if (this.curveCache.size > visibleIds.length + 64) {
      for (const key of this.curveCache.keys()) {
        if (!result.has(key)) this.curveCache.delete(key);
      }
    }

    return result;
  }

  resolveOrganicTextGuides(
    nodes: Record<string, MindNode>,
    branchThickness: [number, number, number],
    viewMode: MapDocument['settings']['viewMode'],
    visibleIds: readonly string[],
    branchCurves: ReadonlyMap<string, CubicBezier>,
  ): Map<string, OrganicTextGuide> {
    const result = new Map<string, OrganicTextGuide>();
    if (viewMode === 'speed') return result;

    for (const id of visibleIds) {
      const node = nodes[id];
      const curve = branchCurves.get(id);
      if (!node || node.kind !== 'organic' || !node.parentId || !curve) continue;
      const parent = nodes[node.parentId];
      if (!parent) continue;

      const { startWidth, endWidth } = getBranchWidths(parent, branchThickness, nodes);
      const iconPrefix = node.attachments.icons?.length
        ? node.attachments.icons.join('') + ' '
        : '';
      const displayLabel = `${iconPrefix}${node.text}`;

      const prev = this.guideCache.get(id);
      if (
        prev &&
        prev.node === node &&
        prev.parent === parent &&
        prev.curve === curve &&
        prev.startWidth === startWidth &&
        prev.endWidth === endWidth &&
        prev.displayLabel === displayLabel
      ) {
        this.stats.guideHits += 1;
        result.set(id, prev.guide);
        continue;
      }

      this.stats.guideMisses += 1;
      const guide = computeOrganicTextGuide(
        node,
        parent,
        curve,
        branchThickness,
        displayLabel,
        nodes,
      );
      this.guideCache.set(id, {
        node,
        parent,
        curve,
        startWidth,
        endWidth,
        displayLabel,
        guide,
      });
      result.set(id, guide);
    }

    if (this.guideCache.size > visibleIds.length + 64) {
      for (const key of this.guideCache.keys()) {
        if (!result.has(key)) this.guideCache.delete(key);
      }
    }

    return result;
  }

  resolveBranchPaths(
    nodes: Record<string, MindNode>,
    branchThickness: [number, number, number],
    visibleIds: readonly string[],
    branchCurves: ReadonlyMap<string, CubicBezier>,
    options: {
      zoom: number;
      isGentleZoom: boolean;
      uiControlScale: number;
      isSpeedMode: boolean;
    },
  ): Map<string, CachedBranchRenderPath> {
    const result = new Map<string, CachedBranchRenderPath>();
    const needPoly = !options.isSpeedMode;

    for (const id of visibleIds) {
      const node = nodes[id];
      const curve = branchCurves.get(id);
      if (!node || !node.parentId || !curve) continue;
      const parent = nodes[node.parentId];
      if (!parent) continue;

      const rawWidths = getBranchWidths(parent, branchThickness, nodes);
      const { startWidth, endWidth } = computeOpticalBranchWidths(
        rawWidths.startWidth,
        rawWidths.endWidth,
        options.zoom,
        options.isGentleZoom,
        options.uiControlScale,
      );

      const prev = this.pathCache.get(id);
      if (
        prev &&
        prev.curve === curve &&
        prev.startWidth === startWidth &&
        prev.endWidth === endWidth &&
        (!needPoly || prev.hasPolyD)
      ) {
        this.stats.pathHits += 1;
        result.set(id, prev.result);
        continue;
      }

      this.stats.pathMisses += 1;
      const strokePathD =
        prev && prev.curve === curve ? prev.strokePathD : cubicToSvgPath(curve);
      const polyD = needPoly
        ? computeTaperedBranchPath(curve, startWidth, endWidth, 28)
        : '';
      const cachedResult: CachedBranchRenderPath = {
        startWidth,
        endWidth,
        strokePathD,
        polyD,
      };

      this.pathCache.set(id, {
        curve,
        startWidth,
        endWidth,
        strokePathD,
        polyD,
        hasPolyD: needPoly,
        result: cachedResult,
      });
      result.set(id, cachedResult);
    }

    if (this.pathCache.size > visibleIds.length + 64) {
      for (const key of this.pathCache.keys()) {
        if (!result.has(key)) this.pathCache.delete(key);
      }
    }

    return result;
  }
}
