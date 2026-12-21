import {
  type CubicBezier,
  evalCubic,
  evalCubicTangent,
  getNaturalNodeGrowthAngle,
  getNodeExitDirection,
  getOutwardGizmoAnchor,
  hasExplicitGrowthAngle,
  isNonHorizontalGrowthAngle,
  mirrorNodeOwnAttachmentsAndCurve,
  normalizeAngleRad,
  quantizeGrowthAngleRad,
} from '../geometry/bezier';
import {
  adjustOrganicBranchLengthForText,
  computeBoxDimensions,
  computeCentralDimensions,
  computeDisplayBranchCurve,
  computeOrganicTextGuide,
  computeSpeedPillMetrics,
  estimateTextWidth,
  resolveOrganicTextLeftSide,
} from '../geometry/textLayout';
import {
  getEffectiveVisibleChildrenIds,
  getFreeRootIds,
  getSubtreeIds,
  isInFreeSubtree,
} from '../model/document';
import type { MapDocument, MindNode, NodeKind, Point, QuadrantSlot } from '../model/types';

export function resolveCartesianQuadrant(nodePos: Point, rootPos: Point): QuadrantSlot {
  const isRight = nodePos.x >= rootPos.x;
  const isTop = nodePos.y < rootPos.y;
  if (isRight) return isTop ? 'ne' : 'se';
  return isTop ? 'nw' : 'sw';
}

export function mirrorSubtreeAcrossX(
  doc: MapDocument,
  rootNodeId: string,
  axisX: number,
  includeRoot = true,
): void {
  const ids = getSubtreeIds(doc, rootNodeId, includeRoot);
  for (const id of ids) {
    const n = doc.nodes[id];
    if (!n || n.locked) continue;
    n.geometry.x = 2 * axisX - n.geometry.x;
    mirrorNodeOwnAttachmentsAndCurve(n);
  }
}

/**
 * Зеркально отражает по горизонтали те дочерние поддеревья узла `nodeId`,
 * которые направлены против знака X конечного вектора C2 -> P3 родительской ветки.
 */
export function alignSubtreeToExitDirection(doc: MapDocument, nodeId: string): void {
  const node = doc.nodes[nodeId];
  if (!node || node.childrenIds.length === 0) return;

  if (node.kind === 'central' || !node.parentId) {
    for (const childId of node.childrenIds) {
      alignSubtreeToExitDirection(doc, childId);
    }
    return;
  }

  if (hasExplicitGrowthAngle(node.geometry.growthAngle)) {
    return;
  }

  const exitDir = getNodeExitDirection(doc, nodeId);
  const pivotX = node.geometry.x;

  for (const childId of node.childrenIds) {
    const child = doc.nodes[childId];
    if (!child) continue;
    const relX = child.geometry.x - pivotX;
    if (relX * exitDir < -0.5) {
      mirrorSubtreeAcrossX(doc, childId, pivotX, true);
    }
    alignSubtreeToExitDirection(doc, childId);
  }
}

function hasNodeBoundary(doc: MapDocument, nodeId: string): boolean {
  return Boolean(doc.boundaries?.some((b) => b.nodeId === nodeId));
}

function computeNodeOwnHeight(doc: MapDocument, node: MindNode): number {
  const vBounds = computeNodeVerticalBounds(doc, node);
  const boundaryPad = hasNodeBoundary(doc, node.id) ? 36 : 0;
  if (node.kind === 'box') {
    return Math.max(computeBoxDimensions(node, doc).height + 16, vBounds.height + 10) + boundaryPad;
  }
  if (doc.settings.viewMode === 'speed' && node.kind === 'organic') {
    const pill = computeSpeedPillMetrics(doc, node);
    return Math.max(pill.pillH + 14, vBounds.height + 10) + boundaryPad;
  }
  return Math.max(46, node.style.fontSize * 2.1, vBounds.height + 8) + boundaryPad;
}

function computeSubtreeHeight(doc: MapDocument, nodeId: string, verticalGap = 24): number {
  const node = doc.nodes[nodeId];
  if (!node) return 48;
  const ownHeight = computeNodeOwnHeight(doc, node);
  const effectiveChildren = getEffectiveVisibleChildrenIds(doc, nodeId);
  if (node.collapsed || effectiveChildren.length === 0) {
    return ownHeight;
  }
  if (hasExplicitGrowthAngle(node.geometry.growthAngle)) {
    const boundaryWrapPad = hasNodeBoundary(doc, nodeId) ? 32 : 0;
    return Math.max(ownHeight, measureVisibleSubtreeBoundsY(doc, nodeId).height + boundaryWrapPad);
  }

  let sum = 0;
  for (let i = 0; i < effectiveChildren.length; i++) {
    sum += computeSubtreeHeight(doc, effectiveChildren[i]!, verticalGap);
    if (i > 0) sum += verticalGap;
  }
  const boundaryWrapPad = hasNodeBoundary(doc, nodeId) ? 32 : 0;
  return Math.max(ownHeight, sum + boundaryWrapPad);
}

function computeHorizontalSpan(doc: MapDocument, node: MindNode, depth: number): number {
  if (node.kind === 'box') {
    const dims = computeBoxDimensions(node, doc);
    return (depth === 1 ? 145 : 92) + dims.width * 0.5;
  }
  if (doc.settings.viewMode === 'speed') {
    const pill = computeSpeedPillMetrics(doc, node);
    const stemLen = depth === 1 ? 82 : 56;
    return stemLen + pill.pillW;
  }
  const textW = estimateTextWidth(
    node.text,
    node.style.fontSize,
    node.style.fontFamily,
    node.style.bold,
    node.style.italic,
  );
  const basePadding = depth === 1 ? 110 : 76;
  return Math.max(depth === 1 ? 185 : 132, textW + basePadding);
}

/**
 * Определяет порядок дочерних ветвей для автоформатирования:
 * - Для новых узлов с `createdAt` опирается на единый логический порядок `referenceOrder` (`parent.childrenIds`),
 *   который отражает очерёдность создания (Tab), явную вставку рядом (Enter / Shift+Enter), вторичное
 *   ручное перемещение по соседству листа и явные сортировки.
 * - Для старых/импортированных карт без `createdAt` бережно сохраняет текущий визуальный порядок.
 * - Для смешанных вееров сохраняет визуальный порядок старых узлов и встраивает новые на их места из `referenceOrder`.
 */
function resolveSiblingOrderForLayout(
  doc: MapDocument,
  ids: string[],
  referenceOrder: string[],
  getVisualLat: (id: string) => number,
): string[] {
  if (ids.length < 2) return [...ids];
  const indexMap = new Map(referenceOrder.map((id, idx) => [id, idx]));
  const byRef = [...ids].sort((a, b) => (indexMap.get(a) ?? 0) - (indexMap.get(b) ?? 0));

  const hasCreatedAt = (id: string) => typeof doc.nodes[id]?.createdAt === 'number';
  const legacyIds = byRef.filter((id) => !hasCreatedAt(id));
  const trackedIds = byRef.filter((id) => hasCreatedAt(id));

  // Все ветви имеют метку создания -> используем единый логический порядок (создание + ручные перестановки)
  if (legacyIds.length === 0) {
    return byRef;
  }

  const sortVisually = (subset: string[]): string[] => {
    if (subset.length < 2) return [...subset];
    const lats = subset.map((id) => getVisualLat(id));
    if (Math.max(...lats) - Math.min(...lats) <= 2) {
      return [...subset];
    }
    return [...subset]
      .map((id, idx) => ({ id, lat: lats[idx]!, origIdx: indexMap.get(id) ?? idx }))
      .sort((a, b) => {
        const d = a.lat - b.lat;
        if (Math.abs(d) > 1.5) return d;
        return a.origIdx - b.origIdx;
      })
      .map((it) => it.id);
  };

  // Все ветви старые (без createdAt) -> бережно сохраняем их текущий визуальный порядок
  if (trackedIds.length === 0) {
    return sortVisually(byRef);
  }

  // Смешанный веер: старые узлы сохраняют визуальный порядок, новые встраиваются по своей позиции в referenceOrder
  const result = sortVisually(legacyIds);
  const legacyRefIndices = legacyIds.map((id) => indexMap.get(id) ?? 0);
  const minLegacyRefIdx = Math.min(...legacyRefIndices);
  const maxLegacyRefIdx = Math.max(...legacyRefIndices);

  for (const id of trackedIds) {
    const refIdx = indexMap.get(id) ?? Number.MAX_SAFE_INTEGER;
    if (refIdx > maxLegacyRefIdx) {
      result.push(id);
      continue;
    }
    if (refIdx < minLegacyRefIdx) {
      let insertAt = 0;
      while (insertAt < result.length) {
        const curId = result[insertAt]!;
        if (!hasCreatedAt(curId) || (indexMap.get(curId) ?? 0) > refIdx) break;
        insertAt += 1;
      }
      result.splice(insertAt, 0, id);
      continue;
    }

    let placed = false;
    for (let k = refIdx - 1; k >= 0; k--) {
      const prevId = referenceOrder[k];
      if (!prevId) continue;
      const pos = result.indexOf(prevId);
      if (pos !== -1) {
        result.splice(pos + 1, 0, id);
        placed = true;
        break;
      }
    }
    if (!placed) {
      for (let k = refIdx + 1; k < referenceOrder.length; k++) {
        const nextId = referenceOrder[k];
        if (!nextId) continue;
        const pos = result.indexOf(nextId);
        if (pos !== -1) {
          result.splice(pos, 0, id);
          placed = true;
          break;
        }
      }
    }
    if (!placed) {
      result.push(id);
    }
  }

  return result;
}

function sortNodeIdsByVisualY(doc: MapDocument, ids: string[], referenceOrder: string[]): string[] {
  return resolveSiblingOrderForLayout(
    doc,
    ids,
    referenceOrder,
    (id) => doc.nodes[id]?.geometry.y ?? 0,
  );
}

export interface WorldBounds2D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export function computeNodeWorldBounds2D(doc: MapDocument, node: MindNode): WorldBounds2D {
  let minX: number;
  let maxX: number;
  let minY: number;
  let maxY: number;

  if (node.kind === 'central') {
    const dims = computeCentralDimensions(node);
    minX = node.geometry.x - dims.width * 0.5 - 12;
    maxX = node.geometry.x + dims.width * 0.5 + 12;
    minY = node.geometry.y - dims.height * 0.5 - 12;
    maxY = node.geometry.y + dims.height * 0.5 + 12;
  } else if (node.kind === 'box') {
    const dims = computeBoxDimensions(node, doc);
    const dir = node.parentId ? getNodeExitDirection(doc, node.id) : 1;
    const foldedPad = node.collapsed && node.childrenIds.length > 0 ? 42 : 0;
    minX = node.geometry.x - dims.width * 0.5 - 8 - (dir === -1 ? foldedPad : 0);
    maxX = node.geometry.x + dims.width * 0.5 + 8 + (dir === 1 ? foldedPad : 0);
    minY = node.geometry.y - dims.height * 0.5 - 8;
    maxY = node.geometry.y + dims.height * 0.5 + 8;
  } else {
    const dir = node.parentId ? getNodeExitDirection(doc, node.id) : 1;
    const foldedPad = node.collapsed && node.childrenIds.length > 0 ? 42 : 0;
    const parent = node.parentId ? doc.nodes[node.parentId] : undefined;
    const anchorX = parent
      ? parent.kind === 'box'
        ? parent.geometry.x + dir * (computeBoxDimensions(parent, doc).width * 0.5)
        : parent.geometry.x
      : node.geometry.x;

    if (doc.settings.viewMode === 'speed') {
      const pill = computeSpeedPillMetrics(doc, node);
      minX = Math.min(anchorX, pill.pillX) - 8 - (dir === -1 ? foldedPad : 0);
      maxX = Math.max(anchorX, pill.pillX + pill.pillW) + 8 + (dir === 1 ? foldedPad : 0);
      minY = node.geometry.y - pill.pillH * 0.5 - 8;
      maxY = node.geometry.y + pill.pillH * 0.5 + 8;
    } else {
      const vBounds = computeNodeVerticalBounds(doc, node);
      minX = Math.min(anchorX, node.geometry.x) - 16 - (dir === -1 ? foldedPad : 0);
      maxX = Math.max(anchorX, node.geometry.x) + 16 + (dir === 1 ? foldedPad : 0);
      minY = vBounds.minY;
      maxY = vBounds.maxY;
      if (parent && isNonHorizontalGrowthAngle(parent.geometry.growthAngle)) {
        minY = Math.min(minY, parent.geometry.y - 12);
        maxY = Math.max(maxY, parent.geometry.y + 12);
      }
      if (
        parent &&
        (Boolean(node.geometry.controlPoints) || hasExplicitGrowthAngle(node.geometry.growthAngle))
      ) {
        const curve = computeDisplayBranchCurve(doc, node, parent);
        for (const t of [0.35, 0.72]) {
          const pt = evalCubic(curve, t);
          minX = Math.min(minX, pt.x - 18);
          maxX = Math.max(maxX, pt.x + 18);
          minY = Math.min(minY, pt.y - 18);
          maxY = Math.max(maxY, pt.y + 18);
        }
      }
    }
  }

  for (const img of node.attachments.branchImages) {
    const rad = ((img.rotation ?? 0) * Math.PI) / 180;
    const rotW = Math.abs(img.width * Math.cos(rad)) + Math.abs(img.height * Math.sin(rad));
    const rotH = Math.abs(img.width * Math.sin(rad)) + Math.abs(img.height * Math.cos(rad));
    const cx = node.geometry.x + img.offsetX;
    const cy = node.geometry.y + img.offsetY;
    minX = Math.min(minX, cx - rotW * 0.5 - 6);
    maxX = Math.max(maxX, cx + rotW * 0.5 + 6);
    minY = Math.min(minY, cy - rotH * 0.5 - 6);
    maxY = Math.max(maxY, cy + rotH * 0.5 + 6);
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    width: Math.max(24, maxX - minX),
    height: Math.max(24, maxY - minY),
  };
}

/**
 * Измеряет полные 2D-границы видимого дерева/поддерева `rootId` в мировых координатах,
 * включая реальные размеры центральной фигуры, блоков, капсул Speed Mode, бейджей «+N»,
 * облаков границ (boundary) и прикреплённых изображений.
 */
export function measureVisibleTreeBounds2D(doc: MapDocument, rootId: string): WorldBounds2D {
  const root = doc.nodes[rootId];
  if (!root) {
    return { minX: -110, maxX: 110, minY: -55, maxY: 55, width: 220, height: 110 };
  }

  const visited = new Set<string>();
  const measureSubtree = (nid: string): WorldBounds2D => {
    visited.add(nid);
    const n = doc.nodes[nid];
    if (!n) {
      return {
        minX: root.geometry.x,
        maxX: root.geometry.x,
        minY: root.geometry.y,
        maxY: root.geometry.y,
        width: 0,
        height: 0,
      };
    }
    const own = computeNodeWorldBounds2D(doc, n);
    let { minX, maxX, minY, maxY } = own;

    if (!n.collapsed) {
      for (const cid of getEffectiveVisibleChildrenIds(doc, nid)) {
        if (visited.has(cid)) continue;
        const cb = measureSubtree(cid);
        if (cb.minX < minX) minX = cb.minX;
        if (cb.maxX > maxX) maxX = cb.maxX;
        if (cb.minY < minY) minY = cb.minY;
        if (cb.maxY > maxY) maxY = cb.maxY;
      }
    }

    if (hasNodeBoundary(doc, nid)) {
      minX -= 28;
      maxX += 28;
      minY -= 28;
      maxY += 28;
    }

    return {
      minX,
      maxX,
      minY,
      maxY,
      width: Math.max(24, maxX - minX),
      height: Math.max(24, maxY - minY),
    };
  };

  return measureSubtree(rootId);
}

function isRootTreeImmovable(doc: MapDocument, rootId: string): boolean {
  const root = doc.nodes[rootId];
  if (!root || root.pinned || root.locked) return true;
  for (const id of getSubtreeIds(doc, rootId, false)) {
    if (doc.nodes[id]?.locked) return true;
  }
  return false;
}

function translateRootTreeInPlace(
  doc: MapDocument,
  rootId: string,
  dx: number,
  dy: number,
): void {
  const rdx = Math.round(dx);
  const rdy = Math.round(dy);
  if (rdx === 0 && rdy === 0) return;

  for (const id of getSubtreeIds(doc, rootId, true)) {
    const node = doc.nodes[id];
    if (!node || node.locked) continue;
    node.geometry.x = Math.round(node.geometry.x + rdx);
    node.geometry.y = Math.round(node.geometry.y + rdy);
  }
}

function shiftWorldBounds2D(b: WorldBounds2D, dx: number, dy: number): WorldBounds2D {
  const rdx = Math.round(dx);
  const rdy = Math.round(dy);
  return {
    minX: b.minX + rdx,
    maxX: b.maxX + rdx,
    minY: b.minY + rdy,
    maxY: b.maxY + rdy,
    width: b.width,
    height: b.height,
  };
}

/**
 * Раздвигает отдельные деревья MultiMaps (несколько Центральных идей на одном холсте) так,
 * чтобы их развёрнутые 2D-территории (ветви, блоки, бейджи «+N», облака) никогда не наезжали
 * друг на друга, сохраняя взаимную пространственную топологию подкарт на холсте.
 */
function resolveMultiMapForestCollisionsInPlace(
  doc: MapDocument,
  origRootCenters: Map<string, Point>,
): void {
  const validRoots = doc.rootIds.filter((id) => Boolean(doc.nodes[id]));
  if (validRoots.length < 2) return;

  const INTER_TREE_GAP_X = 112;
  const INTER_TREE_GAP_Y = 92;

  const fixedById = new Map<string, boolean>();
  const boundsById = new Map<string, WorldBounds2D>();
  for (const rootId of validRoots) {
    fixedById.set(rootId, isRootTreeImmovable(doc, rootId));
    boundsById.set(rootId, measureVisibleTreeBounds2D(doc, rootId));
  }

  const primaryRootId = validRoots[0]!;
  const primaryOrig = origRootCenters.get(primaryRootId) ?? { x: 0, y: 0 };
  const rootOrderIndex = new Map(validRoots.map((id, idx) => [id, idx]));

  // Якорями выступают закреплённые/заблокированные деревья, затем главное дерево карты (rootIds[0]),
  // затем остальные деревья в порядке удаления от главного центра
  const orderedRoots = [...validRoots].sort((a, b) => {
    const fa = fixedById.get(a) ? 0 : a === primaryRootId ? 1 : 2;
    const fb = fixedById.get(b) ? 0 : b === primaryRootId ? 1 : 2;
    if (fa !== fb) return fa - fb;
    const oa = origRootCenters.get(a) ?? { x: 0, y: 0 };
    const ob = origRootCenters.get(b) ?? { x: 0, y: 0 };
    const da = Math.hypot(oa.x - primaryOrig.x, oa.y - primaryOrig.y);
    const db = Math.hypot(ob.x - primaryOrig.x, ob.y - primaryOrig.y);
    if (Math.abs(da - db) > 1) return da - db;
    return (rootOrderIndex.get(a) ?? 0) - (rootOrderIndex.get(b) ?? 0);
  });

  for (let pass = 0; pass < 10; pass++) {
    let movedInPass = false;

    for (let i = 0; i < orderedRoots.length; i++) {
      for (let j = i + 1; j < orderedRoots.length; j++) {
        const idA = orderedRoots[i]!;
        const idB = orderedRoots[j]!;
        const fixedA = Boolean(fixedById.get(idA));
        const fixedB = Boolean(fixedById.get(idB));
        if (fixedA && fixedB) continue;

        const bA = boundsById.get(idA)!;
        const bB = boundsById.get(idB)!;

        const sepRight = bA.maxX + INTER_TREE_GAP_X - bB.minX;
        const sepLeft = bB.maxX + INTER_TREE_GAP_X - bA.minX;
        const sepDown = bA.maxY + INTER_TREE_GAP_Y - bB.minY;
        const sepUp = bB.maxY + INTER_TREE_GAP_Y - bA.minY;

        if (!(sepRight > 0.5 && sepLeft > 0.5 && sepDown > 0.5 && sepUp > 0.5)) {
          continue;
        }

        const origA = origRootCenters.get(idA) ?? {
          x: (bA.minX + bA.maxX) * 0.5,
          y: (bA.minY + bA.maxY) * 0.5,
        };
        const origB = origRootCenters.get(idB) ?? {
          x: (bB.minX + bB.maxX) * 0.5,
          y: (bB.minY + bB.maxY) * 0.5,
        };
        const origDx = origB.x - origA.x;
        const origDy = origB.y - origA.y;
        const absDx = Math.abs(origDx);
        const absDy = Math.abs(origDy);

        const dirX: 1 | -1 = origDx >= -1 ? 1 : -1;
        const dirY: 1 | -1 = origDy >= -1 ? 1 : -1;
        const shiftAlongX = dirX === 1 ? sepRight : -sepLeft;
        const shiftAlongY = dirY === 1 ? sepDown : -sepUp;

        let deltaX = 0;
        let deltaY = 0;
        if (absDx > absDy * 1.35 || (absDx < 2 && absDy < 2)) {
          deltaX = shiftAlongX;
        } else if (absDy > absDx * 1.35) {
          deltaY = shiftAlongY;
        } else if (Math.abs(shiftAlongX) <= Math.abs(shiftAlongY)) {
          deltaX = shiftAlongX;
        } else {
          deltaY = shiftAlongY;
        }

        if (!fixedB) {
          translateRootTreeInPlace(doc, idB, deltaX, deltaY);
          boundsById.set(idB, shiftWorldBounds2D(bB, deltaX, deltaY));
        } else {
          translateRootTreeInPlace(doc, idA, -deltaX, -deltaY);
          boundsById.set(idA, shiftWorldBounds2D(bA, -deltaX, -deltaY));
        }
        movedInPass = true;
      }
    }

    if (!movedInPass) break;
  }
}

const SKYLINE_BUCKET_PX = 16;
const MAX_REL_CANOPY_TURN_RAD = (98 * Math.PI) / 180;

interface SkylineBucketRange {
  minV: number;
  maxV: number;
}

interface SubtreeSkyline2D {
  bodyBuckets: Map<number, SkylineBucketRange>;
  descendantBuckets: Map<number, SkylineBucketRange>;
  tipBuckets: Map<number, SkylineBucketRange>;
  rootStemBuckets: Map<number, SkylineBucketRange>;
  minV: number;
  maxV: number;
  tipV: number;
}

/**
 * Каноническая единичная поперечная ось веера v ⊥ u:
 * для горизонтальных веток (0° и 180°) всегда направлена сверху вниз (+Y),
 * для вертикальных (±90°) — слева направо (+X).
 */
export function canonicalLateralAxis(angleRad: number): Point {
  const vx = -Math.sin(angleRad);
  const vy = Math.cos(angleRad);
  if (vy < -1e-6 || (Math.abs(vy) <= 1e-6 && vx < 0)) {
    return { x: -vx, y: -vy };
  }
  return { x: vx, y: vy };
}

function subtreeHasImmovableNode(doc: MapDocument, rootId: string): boolean {
  const visited = new Set<string>();
  const walk = (nid: string): boolean => {
    if (visited.has(nid)) return false;
    visited.add(nid);
    const n = doc.nodes[nid];
    if (!n) return false;
    if (n.pinned || n.locked) return true;
    if (n.collapsed) return false;
    for (const cid of n.childrenIds) {
      if (walk(cid)) return true;
    }
    return false;
  };
  return walk(rootId);
}

function translateSubtreeByVectorInPlace(
  doc: MapDocument,
  rootId: string,
  dx: number,
  dy: number,
): void {
  if (Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25) return;
  for (const id of getSubtreeIds(doc, rootId, true)) {
    const n = doc.nodes[id];
    if (!n || n.locked || n.pinned) continue;
    n.geometry.x = Math.round((n.geometry.x + dx) * 10) / 10;
    n.geometry.y = Math.round((n.geometry.y + dy) * 10) / 10;
  }
}

function rotateUnlockedCanopyToAngleInPlace(
  doc: MapDocument,
  nodeId: string,
  nextAngleRaw: number,
  parentFlowAngle: number,
  naturalHemisphereAngle: number,
): void {
  const node = doc.nodes[nodeId];
  if (!node || !hasExplicitGrowthAngle(node.geometry.growthAngle)) return;
  const curAngle = normalizeAngleRad(node.geometry.growthAngle);
  const nextAngle = normalizeAngleRad(nextAngleRaw);
  const delta = normalizeAngleRad(nextAngle - curAngle);

  const isBackToNatural =
    !isNonHorizontalGrowthAngle(parentFlowAngle) &&
    Math.abs(normalizeAngleRad(nextAngle - naturalHemisphereAngle)) <= 0.015;
  node.geometry.growthAngle = isBackToNatural
    ? undefined
    : quantizeGrowthAngleRad(nextAngle);

  if (Math.abs(delta) < 1e-4) return;

  const cosD = Math.cos(delta);
  const sinD = Math.sin(delta);
  const pivotX = node.geometry.x;
  const pivotY = node.geometry.y;

  for (const descId of getSubtreeIds(doc, nodeId, false)) {
    const desc = doc.nodes[descId];
    if (!desc || desc.locked || desc.pinned) continue;
    const rx = desc.geometry.x - pivotX;
    const ry = desc.geometry.y - pivotY;
    desc.geometry.x = Math.round((pivotX + rx * cosD - ry * sinD) * 10) / 10;
    desc.geometry.y = Math.round((pivotY + rx * sinD + ry * cosD) * 10) / 10;
    if (hasExplicitGrowthAngle(desc.geometry.growthAngle)) {
      const nextDesc = normalizeAngleRad(desc.geometry.growthAngle + delta);
      desc.geometry.growthAngle =
        isBackToNatural &&
        Math.abs(normalizeAngleRad(nextDesc - naturalHemisphereAngle)) <= 0.015
          ? undefined
          : quantizeGrowthAngleRad(nextDesc);
    }
  }
}

/**
 * Санитизирует угол одиночного узла по сектору полушария и острой обратной шпильке (> 98° на собственный ствол).
 */
function sanitizeSingleCanopySectorAndHairpinInPlace(
  doc: MapDocument,
  nodeId: string,
  parentFlowAngle: number,
  naturalHemisphereAngle: number,
): void {
  const node = doc.nodes[nodeId];
  if (!node || node.pinned || node.locked || node.kind === 'central') return;

  if (node.childrenIds.length === 0) {
    if (hasExplicitGrowthAngle(node.geometry.growthAngle)) {
      node.geometry.growthAngle = isNonHorizontalGrowthAngle(parentFlowAngle)
        ? quantizeGrowthAngleRad(parentFlowAngle)
        : undefined;
    }
    return;
  }

  if (!hasExplicitGrowthAngle(node.geometry.growthAngle)) return;

  const hemisphereDir: 1 | -1 = Math.cos(naturalHemisphereAngle) >= 0 ? 1 : -1;
  let targetAngle = normalizeAngleRad(node.geometry.growthAngle);

  // 1. Внешний сектор полушария (без прострела через вертикальную ось карты в чужое полушарие)
  if (hemisphereDir === 1 && Math.cos(targetAngle) < -0.14) {
    targetAngle = targetAngle < 0 ? -Math.PI / 2 : Math.PI / 2;
  } else if (hemisphereDir === -1 && Math.cos(targetAngle) > 0.14) {
    targetAngle = targetAngle < 0 ? -Math.PI / 2 : Math.PI / 2;
  }

  // 2. Защита от острой шпильки назад на собственный подводящий ствол (> 98°)
  const relTurn = normalizeAngleRad(targetAngle - parentFlowAngle);
  if (Math.abs(relTurn) > MAX_REL_CANOPY_TURN_RAD) {
    const cand = normalizeAngleRad(
      parentFlowAngle + (relTurn >= 0 ? 1 : -1) * (Math.PI / 2),
    );
    const crossesHemisphere =
      (hemisphereDir === 1 && Math.cos(cand) < -0.14) ||
      (hemisphereDir === -1 && Math.cos(cand) > 0.14);
    targetAngle = crossesHemisphere ? parentFlowAngle : cand;
  }

  if (Math.abs(normalizeAngleRad(targetAngle - node.geometry.growthAngle)) > 1e-3) {
    rotateUnlockedCanopyToAngleInPlace(
      doc,
      nodeId,
      targetAngle,
      parentFlowAngle,
      naturalHemisphereAngle,
    );
  }
}

interface SpineCanopyRepresentative {
  canopyNodeId: string | null;
  canopyParentFlow: number;
  angle: number;
}

/**
 * Находит первую явно повёрнутую крону вдоль одиночного неразветвлённого хребта `startId -> child -> ...`
 * (предварительно санитизируя сектор полушария и шпильки), чтобы сравнивать реальные встречные потоки соседних сиблингов.
 */
function resolveAndSanitizeSpineCanopyInPlace(
  doc: MapDocument,
  startId: string,
  parentFlowAngle: number,
  naturalHemisphereAngle: number,
): SpineCanopyRepresentative {
  let curId: string | undefined = startId;
  let curParentFlow = parentFlowAngle;
  const visited = new Set<string>();

  while (curId && !visited.has(curId)) {
    visited.add(curId);
    const cur: MindNode | undefined = doc.nodes[curId];
    if (!cur || cur.kind === 'central') break;

    sanitizeSingleCanopySectorAndHairpinInPlace(
      doc,
      curId,
      curParentFlow,
      naturalHemisphereAngle,
    );

    if (cur.collapsed || cur.childrenIds.length === 0) {
      return { canopyNodeId: null, canopyParentFlow: curParentFlow, angle: curParentFlow };
    }

    const curAngle = hasExplicitGrowthAngle(cur.geometry.growthAngle)
      ? normalizeAngleRad(cur.geometry.growthAngle)
      : curParentFlow;
    const turnFromSpine = Math.abs(normalizeAngleRad(curAngle - parentFlowAngle));

    if (turnFromSpine > 0.08) {
      return {
        canopyNodeId: cur.pinned || cur.locked ? null : curId,
        canopyParentFlow: curParentFlow,
        angle: curAngle,
      };
    }

    if (cur.childrenIds.length > 1) {
      return { canopyNodeId: null, canopyParentFlow: curParentFlow, angle: curAngle };
    }

    curParentFlow = curAngle;
    curId = cur.childrenIds[0];
  }

  return { canopyNodeId: null, canopyParentFlow: parentFlowAngle, angle: parentFlowAngle };
}

/**
 * Топологическое согласование углов повёрнутых крон перед раскладкой:
 * 1) Удерживает кроны в пределах внешнего сектора своего полушария (левые ветки не стреляют в правое полушарие и наоборот);
 * 2) Раскрывает острые обратные шпильки (> 98° назад на собственный родительский ствол);
 * 3) Устраняет только реальные жёсткие встречные «ножницы» (попарная сходимость потоков C = (u_upper - u_lower)·v > 0.78, > 51°),
 *    полностью сохраняя намеренные горизонтальные выравнивания крон (0° / 180°), сонаправленные повороты и внешние веера
 *    (их бесконфликтный разнос обеспечивает 2D-контурный упаковщик `packChildrenAlongLateralAxis2D`).
 */
function reconcileSiblingGroupCanopyAnglesInPlace(
  doc: MapDocument,
  orderedSiblingIds: string[],
  parentFlowAngle: number,
  naturalHemisphereAngle: number,
  prevCoords: Map<string, Point>,
): void {
  const vParent = canonicalLateralAxis(parentFlowAngle);
  const count = orderedSiblingIds.length;

  const spineReps = orderedSiblingIds.map((sid) =>
    resolveAndSanitizeSpineCanopyInPlace(doc, sid, parentFlowAngle, naturalHemisphereAngle),
  );

  const isCanonicalHorizontal = (angle: number) =>
    Math.abs(normalizeAngleRad(angle - naturalHemisphereAngle)) <= 0.28;

  // Попарная проверка реальных встречных «ножниц» и прострела вдоль поперечной оси стека в ствол соседа
  for (let i = 0; i < count - 1; i++) {
    const upper = spineReps[i]!;
    const lower = spineReps[i + 1]!;
    const dUpper = Math.cos(upper.angle) * vParent.x + Math.sin(upper.angle) * vParent.y;
    const dLower = Math.cos(lower.angle) * vParent.x + Math.sin(lower.angle) * vParent.y;
    const pairwiseConvergence = dUpper - dLower;

    const upperShootsIntoLowerTrunk =
      upper.canopyNodeId !== null && dUpper > 0.85 && !isCanonicalHorizontal(upper.angle);
    const lowerShootsIntoUpperTrunk =
      lower.canopyNodeId !== null && dLower < -0.85 && !isCanonicalHorizontal(lower.angle);
    const upperScissor =
      pairwiseConvergence > 0.78 &&
      upper.canopyNodeId !== null &&
      dUpper > 0.22 &&
      !isCanonicalHorizontal(upper.angle);
    const lowerScissor =
      pairwiseConvergence > 0.78 &&
      lower.canopyNodeId !== null &&
      dLower < -0.22 &&
      !isCanonicalHorizontal(lower.angle);

    if ((upperShootsIntoLowerTrunk || upperScissor) && upper.canopyNodeId) {
      rotateUnlockedCanopyToAngleInPlace(
        doc,
        upper.canopyNodeId,
        upper.canopyParentFlow,
        upper.canopyParentFlow,
        naturalHemisphereAngle,
      );
      upper.angle = upper.canopyParentFlow;
      upper.canopyNodeId = null;
    }
    if ((lowerShootsIntoUpperTrunk || lowerScissor) && lower.canopyNodeId) {
      rotateUnlockedCanopyToAngleInPlace(
        doc,
        lower.canopyNodeId,
        lower.canopyParentFlow,
        lower.canopyParentFlow,
        naturalHemisphereAngle,
      );
      lower.angle = lower.canopyParentFlow;
      lower.canopyNodeId = null;
    }
  }

  for (let i = 0; i < count; i++) {
    const nodeId = orderedSiblingIds[i]!;
    const node = doc.nodes[nodeId];
    if (!node || node.collapsed || node.childrenIds.length === 0) continue;

    const nextFlow =
      node.kind !== 'central' && hasExplicitGrowthAngle(node.geometry.growthAngle)
        ? normalizeAngleRad(node.geometry.growthAngle)
        : parentFlowAngle;
    const vChild = canonicalLateralAxis(nextFlow);
    const parentRefPos = prevCoords.get(nodeId) ?? { x: node.geometry.x, y: node.geometry.y };
    const orderedGrandChildren = sortChildrenAlongLateralAxis(
      doc,
      node.childrenIds,
      node.childrenIds,
      parentRefPos,
      vChild,
      prevCoords,
    );

    reconcileSiblingGroupCanopyAnglesInPlace(
      doc,
      orderedGrandChildren,
      nextFlow,
      naturalHemisphereAngle,
      prevCoords,
    );
  }
}

interface OrganicAsymmetricUvExtents {
  negU: number;
  posU: number;
  negV: number;
  posV: number;
}

/**
 * Вычисляет асимметричный вылет органической ветки и её SVG `<textPath>` в произвольном
 * ортонормированном базисе (uAxis, vAxis) вдоль реальной нормали стороны глифов `up = (readTy, -readTx)`.
 */
function computeOrganicAsymmetricExtents(
  curve: CubicBezier,
  tan: Point,
  fontSize: number,
  parentGrowthAngle: number | undefined,
  uAxis: Point,
  vAxis: Point,
  minStemReach = 7,
): OrganicAsymmetricUvExtents {
  const leftSide = resolveOrganicTextLeftSide(curve, tan, parentGrowthAngle);
  const readTx = leftSide ? -tan.x : tan.x;
  const readTy = leftSide ? -tan.y : tan.y;
  const upX = readTy;
  const upY = -readTx;

  const nu = upX * uAxis.x + upY * uAxis.y;
  const nv = upX * vAxis.x + upY * vAxis.y;
  const stemReach = Math.max(7, minStemReach);
  const textReach = Math.max(20, Math.round(fontSize * 1.38));
  const extra = Math.max(0, textReach - stemReach);

  return {
    negU: stemReach + Math.max(0, -nu) * extra,
    posU: stemReach + Math.max(0, nu) * extra,
    negV: stemReach + Math.max(0, -nv) * extra,
    posV: stemReach + Math.max(0, nv) * extra,
  };
}

/**
 * Строит точный 2D-профиль (skyline contour) видимого поддерева `subtreeRootId`
 * в ортонормированном базисе (origin, uAxis, vAxis), учитывая тела узлов, блоки,
 * капсулы Speed Mode, бейджи «+N», облачные границы, изображения и реальные кривые Безье ветвей
 * с асимметричным вылетом SVG `<textPath>` и непрерывной разбивкой сегментов без бакет-дыр.
 */
function measureSubtreeSkyline2D(
  doc: MapDocument,
  subtreeRootId: string,
  origin: Point,
  uAxis: Point,
  vAxis: Point,
  includeRootIncomingStem: boolean,
): SubtreeSkyline2D {
  const bodyBuckets = new Map<number, SkylineBucketRange>();
  const descendantBuckets = new Map<number, SkylineBucketRange>();
  const tipBuckets = new Map<number, SkylineBucketRange>();
  const rootStemBuckets = new Map<number, SkylineBucketRange>();
  let globalMinV = Number.POSITIVE_INFINITY;
  let globalMaxV = Number.NEGATIVE_INFINITY;

  const rootNode = doc.nodes[subtreeRootId];
  const tipV = rootNode
    ? (rootNode.geometry.x - origin.x) * vAxis.x + (rootNode.geometry.y - origin.y) * vAxis.y
    : 0;

  const recordUvSpan = (
    target: Map<number, SkylineBucketRange>,
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    updateGlobal: boolean,
  ) => {
    if (updateGlobal) {
      if (v0 < globalMinV) globalMinV = v0;
      if (v1 > globalMaxV) globalMaxV = v1;
    }
    const bStart = Math.floor((u0 - 2) / SKYLINE_BUCKET_PX);
    const bEnd = Math.floor((u1 + 2) / SKYLINE_BUCKET_PX);
    for (let b = bStart; b <= bEnd; b++) {
      const cur = target.get(b);
      if (!cur) {
        target.set(b, { minV: v0, maxV: v1 });
      } else {
        if (v0 < cur.minV) cur.minV = v0;
        if (v1 > cur.maxV) cur.maxV = v1;
      }
    }
  };

  // Ориентированный бокс прямо в локальном базисе (uAxis, vAxis) — без диагонального раздувания на √2 под углами ±45°
  const addAsymmetricWorldPt = (
    target: Map<number, SkylineBucketRange>,
    wx: number,
    wy: number,
    negU: number,
    posU: number,
    negV: number,
    posV: number,
    updateGlobal = true,
  ) => {
    const dx = wx - origin.x;
    const dy = wy - origin.y;
    const u = dx * uAxis.x + dy * uAxis.y;
    const v = dx * vAxis.x + dy * vAxis.y;
    recordUvSpan(target, u - negU, u + posU, v - negV, v + posV, updateGlobal);
  };

  // Непрерывная запись участка кривой Безье [t0, t1] подсегментами ≤ 20px (исключает дыры между 32px-бакетами)
  const recordCurveSegmentSpan = (
    target: Map<number, SkylineBucketRange>,
    curve: CubicBezier,
    t0: number,
    t1: number,
    negU: number,
    posU: number,
    negV: number,
    posV: number,
    updateGlobal: boolean,
  ) => {
    const pStart = evalCubic(curve, t0);
    const pEnd = evalCubic(curve, t1);
    const chord = Math.hypot(pEnd.x - pStart.x, pEnd.y - pStart.y);
    const steps = Math.max(1, Math.min(32, Math.ceil(chord / 14)));
    let prevU = (pStart.x - origin.x) * uAxis.x + (pStart.y - origin.y) * uAxis.y;
    let prevV = (pStart.x - origin.x) * vAxis.x + (pStart.y - origin.y) * vAxis.y;

    for (let s = 1; s <= steps; s++) {
      const t = t0 + ((t1 - t0) * s) / steps;
      const pt = s === steps ? pEnd : evalCubic(curve, t);
      const curU = (pt.x - origin.x) * uAxis.x + (pt.y - origin.y) * uAxis.y;
      const curV = (pt.x - origin.x) * vAxis.x + (pt.y - origin.y) * vAxis.y;
      recordUvSpan(
        target,
        Math.min(prevU, curU) - negU,
        Math.max(prevU, curU) + posU,
        Math.min(prevV, curV) - negV,
        Math.max(prevV, curV) + posV,
        updateGlobal,
      );
      prevU = curU;
      prevV = curV;
    }
  };

  const visited = new Set<string>();
  const walk = (nid: string, extraBoundaryPad: number) => {
    if (visited.has(nid)) return;
    visited.add(nid);
    const n = doc.nodes[nid];
    if (!n) return;
    const isDescendant = nid !== subtreeRootId;
    const isRootEdge = !isDescendant;
    const ownBoundaryPad = extraBoundaryPad + (hasNodeBoundary(doc, nid) ? 24 : 0);
    const parent = n.parentId ? doc.nodes[n.parentId] : undefined;
    const curve = parent ? computeDisplayBranchCurve(doc, n, parent) : undefined;
    const parentGrowthAngle =
      parent && parent.kind !== 'central' ? parent.geometry.growthAngle : undefined;

    const recordBodyAndDesc = (u0: number, u1: number, v0: number, v1: number, alsoTip = false) => {
      recordUvSpan(bodyBuckets, u0, u1, v0, v1, true);
      if (isDescendant) {
        recordUvSpan(descendantBuckets, u0, u1, v0, v1, false);
      } else if (alsoTip) {
        recordUvSpan(tipBuckets, u0, u1, v0, v1, false);
      }
    };

    const addWorldBodyBox = (
      cx: number,
      cy: number,
      halfW: number,
      halfH: number,
      pad = 0,
      alsoTip = false,
    ) => {
      const hw = halfW + pad;
      const hh = halfH + pad;
      const corners: [number, number][] = [
        [cx - hw - origin.x, cy - hh - origin.y],
        [cx + hw - origin.x, cy - hh - origin.y],
        [cx - hw - origin.x, cy + hh - origin.y],
        [cx + hw - origin.x, cy + hh - origin.y],
      ];
      let u0 = Number.POSITIVE_INFINITY;
      let u1 = Number.NEGATIVE_INFINITY;
      let v0 = Number.POSITIVE_INFINITY;
      let v1 = Number.NEGATIVE_INFINITY;
      for (const [dx, dy] of corners) {
        const u = dx * uAxis.x + dy * uAxis.y;
        const v = dx * vAxis.x + dy * vAxis.y;
        if (u < u0) u0 = u;
        if (u > u1) u1 = u;
        if (v < v0) v0 = v;
        if (v > v1) v1 = v;
      }
      recordBodyAndDesc(u0, u1, v0, v1, alsoTip);
    };

    if (n.kind === 'central') {
      const dims = computeCentralDimensions(n);
      addWorldBodyBox(
        n.geometry.x,
        n.geometry.y,
        dims.width * 0.5 + 10,
        dims.height * 0.5 + 10,
        ownBoundaryPad,
        isRootEdge,
      );
    } else if (n.kind === 'box') {
      const dims = computeBoxDimensions(n, doc);
      const foldPad = n.collapsed && n.childrenIds.length > 0 ? 34 : 0;
      addWorldBodyBox(
        n.geometry.x,
        n.geometry.y,
        dims.width * 0.5 + 8 + foldPad,
        dims.height * 0.5 + 8 + foldPad,
        ownBoundaryPad,
        isRootEdge,
      );
    } else if (doc.settings.viewMode === 'speed') {
      const pill = computeSpeedPillMetrics(doc, n);
      const foldPad = n.collapsed && n.childrenIds.length > 0 ? 34 : 0;
      addWorldBodyBox(
        pill.centerX,
        n.geometry.y,
        pill.pillW * 0.5 + 8 + foldPad,
        pill.pillH * 0.5 + 7,
        ownBoundaryPad,
        isRootEdge,
      );
    } else {
      const hasVisibleChildren = n.childrenIds.length > 0 && !n.collapsed;
      const foldPad = n.collapsed && n.childrenIds.length > 0 ? 34 : 0;
      const tipMinReach = hasVisibleChildren ? 12 : 7;
      const fallbackCurve: CubicBezier = curve ?? {
        p0: origin,
        c1: origin,
        c2: n.geometry,
        p3: n.geometry,
      };
      const tipTan = curve ? evalCubicTangent(curve, 0.80) : uAxis;
      const ext =
        n.text.trim().length > 0
          ? computeOrganicAsymmetricExtents(
              fallbackCurve,
              tipTan,
              n.style.fontSize,
              parentGrowthAngle,
              uAxis,
              vAxis,
              tipMinReach,
            )
          : { negU: tipMinReach, posU: tipMinReach, negV: tipMinReach, posV: tipMinReach };

      const dx = n.geometry.x - origin.x;
      const dy = n.geometry.y - origin.y;
      const u = dx * uAxis.x + dy * uAxis.y;
      const v = dx * vAxis.x + dy * vAxis.y;
      const negU = Math.max(13, ext.negU) + ownBoundaryPad;
      const posU = Math.max(13, ext.posU) + foldPad + ownBoundaryPad;
      const negV = ext.negV + ownBoundaryPad;
      const posV = ext.posV + ownBoundaryPad;
      recordBodyAndDesc(u - negU, u + posU, v - negV, v + posV);

      if (isRootEdge) {
        if (curve) {
          recordCurveSegmentSpan(
            tipBuckets,
            curve,
            0.93,
            1.0,
            Math.min(8, ext.negU) + ownBoundaryPad,
            Math.min(10, ext.posU) + foldPad + ownBoundaryPad,
            negV,
            posV,
            false,
          );
        } else {
          recordUvSpan(tipBuckets, u - 8, u + 10 + foldPad, v - negV, v + posV, false);
        }
        if (hasVisibleChildren) {
          // Розетка 4-точечного пульта на развилке сиблинга должна оставаться свободной от длинных подписей соседей
          const gizmoPt = getOutwardGizmoAnchor(n, parent);
          const rGizmo = 12 + ownBoundaryPad;
          addAsymmetricWorldPt(
            descendantBuckets,
            gizmoPt.x,
            gizmoPt.y,
            rGizmo,
            rGizmo,
            rGizmo,
            rGizmo,
            false,
          );
        }
      }
    }

    for (const img of n.attachments.branchImages) {
      const rad = ((img.rotation ?? 0) * Math.PI) / 180;
      const rotW = Math.abs(img.width * Math.cos(rad)) + Math.abs(img.height * Math.sin(rad));
      const rotH = Math.abs(img.width * Math.sin(rad)) + Math.abs(img.height * Math.cos(rad));
      addWorldBodyBox(
        n.geometry.x + img.offsetX,
        n.geometry.y + img.offsetY,
        rotW * 0.5 + 5,
        rotH * 0.5 + 5,
        ownBoundaryPad,
        isRootEdge,
      );
    }

    if ((!isRootEdge || includeRootIncomingStem) && parent && curve) {
      const midTan = evalCubicTangent(curve, 0.66);
      const isLabeledOrganic =
        n.kind === 'organic' && doc.settings.viewMode !== 'speed' && n.text.trim().length > 0;

      if (isRootEdge) {
        // Корневой ствол и его <textPath> проверяются против глубоких потомков (descendantBuckets)
        // и кончиков более коротких сиблингов (tipBuckets в том же u-бакете) без саморасталкивания у хаба
        if (isLabeledOrganic) {
          const stemExt = computeOrganicAsymmetricExtents(
            curve,
            midTan,
            n.style.fontSize,
            parentGrowthAngle,
            uAxis,
            vAxis,
            7,
          );
          if (parent.kind !== 'central') {
            recordCurveSegmentSpan(rootStemBuckets, curve, 0.22, 0.34, 7, 7, 7, 7, false);
          }
          recordCurveSegmentSpan(
            rootStemBuckets,
            curve,
            0.34,
            0.96,
            stemExt.negU,
            stemExt.posU,
            stemExt.negV,
            stemExt.posV,
            false,
          );
        } else {
          recordCurveSegmentSpan(rootStemBuckets, curve, 0.30, 0.94, 8, 8, 8, 8, false);
        }
      } else {
        const padHalf = ownBoundaryPad * 0.5;
        const baseR = 7 + padHalf;
        recordCurveSegmentSpan(bodyBuckets, curve, 0.12, 0.26, baseR, baseR, baseR, baseR, true);
        recordCurveSegmentSpan(
          descendantBuckets,
          curve,
          0.12,
          0.26,
          baseR,
          baseR,
          baseR,
          baseR,
          false,
        );

        if (isLabeledOrganic) {
          const descExt = computeOrganicAsymmetricExtents(
            curve,
            midTan,
            n.style.fontSize,
            parentGrowthAngle,
            uAxis,
            vAxis,
            7,
          );
          recordCurveSegmentSpan(
            bodyBuckets,
            curve,
            0.26,
            0.96,
            descExt.negU + padHalf,
            descExt.posU + padHalf,
            descExt.negV + padHalf,
            descExt.posV + padHalf,
            true,
          );
          recordCurveSegmentSpan(
            descendantBuckets,
            curve,
            0.26,
            0.96,
            descExt.negU + padHalf,
            descExt.posU + padHalf,
            descExt.negV + padHalf,
            descExt.posV + padHalf,
            false,
          );
        } else {
          const r = 8 + padHalf;
          recordCurveSegmentSpan(bodyBuckets, curve, 0.26, 0.96, r, r, r, r, true);
          recordCurveSegmentSpan(descendantBuckets, curve, 0.26, 0.96, r, r, r, r, false);
        }
      }
    }

    if (n.collapsed) return;
    for (const cid of n.childrenIds) {
      walk(cid, ownBoundaryPad);
    }
  };

  walk(subtreeRootId, 0);

  if (!Number.isFinite(globalMinV) || !Number.isFinite(globalMaxV)) {
    globalMinV = tipV - 20;
    globalMaxV = tipV + 20;
  }

  return {
    bodyBuckets,
    descendantBuckets,
    tipBuckets,
    rootStemBuckets,
    minV: globalMinV,
    maxV: globalMaxV,
    tipV,
  };
}

function computeBucketMapPairClearance(
  upperMap: Map<number, SkylineBucketRange>,
  upperShift: number,
  lowerMap: Map<number, SkylineBucketRange>,
  clearanceGap: number,
  currentReq: number,
  bucketWindow = 1,
): number {
  let req = currentReq;
  for (const [b, lowRange] of lowerMap.entries()) {
    for (let db = -bucketWindow; db <= bucketWindow; db++) {
      const upRange = upperMap.get(b + db);
      if (!upRange) continue;
      const cand = upRange.maxV + upperShift + clearanceGap - lowRange.minV;
      if (cand > req) {
        req = cand;
      }
    }
  }
  return req;
}

function computeSkylineRequiredPairSeparation(
  upper: SubtreeSkyline2D,
  upperShift: number,
  lower: SubtreeSkyline2D,
  gap: number,
  minTipGap: number,
): number {
  let reqLowerShift = upper.tipV + upperShift + minTipGap - lower.tipV;

  // 1. Тела и потомки верхнего поддерева против тел и потомков нижнего поддерева
  reqLowerShift = computeBucketMapPairClearance(
    upper.bodyBuckets,
    upperShift,
    lower.bodyBuckets,
    gap,
    reqLowerShift,
    1,
  );

  // 2. Глубокие потомки и развилки одного сиблинга не пересекают корневой ствол и <textPath> другого сиблинга
  const stemClearance = Math.max(14, Math.round(gap * 0.85));
  reqLowerShift = computeBucketMapPairClearance(
    upper.descendantBuckets,
    upperShift,
    lower.rootStemBuckets,
    stemClearance,
    reqLowerShift,
    1,
  );
  reqLowerShift = computeBucketMapPairClearance(
    upper.rootStemBuckets,
    upperShift,
    lower.descendantBuckets,
    stemClearance,
    reqLowerShift,
    1,
  );

  // 3. Кончик более короткого сиблинга не врезается в середину длинного соседнего ствола (строго в том же u-бакете db=0)
  reqLowerShift = computeBucketMapPairClearance(
    upper.tipBuckets,
    upperShift,
    lower.rootStemBuckets,
    stemClearance,
    reqLowerShift,
    0,
  );
  reqLowerShift = computeBucketMapPairClearance(
    upper.rootStemBuckets,
    upperShift,
    lower.tipBuckets,
    stemClearance,
    reqLowerShift,
    0,
  );

  return reqLowerShift;
}

/**
 * Точная проверка зазора (без AABB-лестничного раздувания бакетов) между реальными глифами
 * `<textPath>` одной органической ветки и кривой Безье соседнего сиблинга в общих координатах u.
 */
function computeAdjacentOrganicTextShelfClearance(
  doc: MapDocument,
  upperId: string,
  upperShift: number,
  lowerId: string,
  origin: Point,
  uAxis: Point,
  vAxis: Point,
): number {
  if (doc.settings.viewMode === 'speed') return -Infinity;
  const upperNode = doc.nodes[upperId];
  const lowerNode = doc.nodes[lowerId];
  if (!upperNode || !lowerNode) return -Infinity;
  if (upperNode.kind !== 'organic' || lowerNode.kind !== 'organic') return -Infinity;
  if (!upperNode.parentId || upperNode.parentId !== lowerNode.parentId) return -Infinity;
  const parent = doc.nodes[upperNode.parentId];
  if (!parent) return -Infinity;

  const upperCurve = computeDisplayBranchCurve(doc, upperNode, parent);
  const lowerCurve = computeDisplayBranchCurve(doc, lowerNode, parent);
  const parentGrowthAngle = parent.kind !== 'central' ? parent.geometry.growthAngle : undefined;

  const projectCurveUv = (curve: CubicBezier): Array<{ u: number; v: number }> => {
    const pts: Array<{ u: number; v: number }> = [];
    for (let k = 0; k <= 16; k++) {
      const t = 0.16 + (0.84 * k) / 16;
      const pt = evalCubic(curve, t);
      const dx = pt.x - origin.x;
      const dy = pt.y - origin.y;
      pts.push({
        u: dx * uAxis.x + dy * uAxis.y,
        v: dx * vAxis.x + dy * vAxis.y,
      });
    }
    return pts;
  };

  const evalCurveVAtU = (pts: Array<{ u: number; v: number }>, targetU: number): number | null => {
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1]!;
      const b = pts[k]!;
      const minU = Math.min(a.u, b.u);
      const maxU = Math.max(a.u, b.u);
      if (targetU >= minU - 0.5 && targetU <= maxU + 0.5) {
        const span = b.u - a.u;
        const alpha = Math.abs(span) > 1e-4 ? Math.max(0, Math.min(1, (targetU - a.u) / span)) : 0.5;
        return a.v + (b.v - a.v) * alpha;
      }
    }
    return null;
  };

  const upperUv = projectCurveUv(upperCurve);
  const lowerUv = projectCurveUv(lowerCurve);
  const stemClear = 7 + 8; // половина толщины соседнего ствола + чистый зрительный воздух (8px)
  let req = -Infinity;

  const checkTextAgainstNeighbor = (
    textNode: MindNode,
    textCurve: CubicBezier,
    neighborUv: Array<{ u: number; v: number }>,
    isLowerText: boolean,
  ) => {
    if (!textNode.text.trim()) return;
    const guide = computeOrganicTextGuide(
      textNode,
      parent,
      textCurve,
      doc.settings.branchThickness,
      textNode.text,
      doc.nodes,
    );
    const t0 = Math.max(0.28, guide.tStart);
    const t1 = Math.max(t0 + 0.04, Math.min(0.98, guide.tEnd));
    const midTan = evalCubicTangent(textCurve, (t0 + t1) * 0.5);
    const leftSide = resolveOrganicTextLeftSide(textCurve, midTan, parentGrowthAngle);
    const capReach = 7 + Math.max(12, textNode.style.fontSize * 0.92);

    for (let k = 0; k <= 8; k++) {
      const t = t0 + ((t1 - t0) * k) / 8;
      const basePt = evalCubic(textCurve, t);
      const tan = evalCubicTangent(textCurve, t);
      const readTx = leftSide ? -tan.x : tan.x;
      const readTy = leftSide ? -tan.y : tan.y;
      const upX = readTy;
      const upY = -readTx;
      const upDotV = upX * vAxis.x + upY * vAxis.y;

      if (isLowerText && upDotV >= -0.15) continue;
      if (!isLowerText && upDotV <= 0.15) continue;

      const capX = basePt.x + upX * capReach;
      const capY = basePt.y + upY * capReach;
      const capU = (capX - origin.x) * uAxis.x + (capY - origin.y) * uAxis.y;
      const capV = (capX - origin.x) * vAxis.x + (capY - origin.y) * vAxis.y;
      const neighborV = evalCurveVAtU(neighborUv, capU);
      if (neighborV === null) continue;

      const cand = isLowerText
        ? neighborV + upperShift + stemClear - capV
        : capV + upperShift + stemClear - neighborV;
      if (cand > req) {
        req = cand;
      }
    }
  };

  checkTextAgainstNeighbor(lowerNode, lowerCurve, upperUv, true);
  checkTextAgainstNeighbor(upperNode, upperCurve, lowerUv, false);
  return req;
}

function sortChildrenAlongLateralAxis(
  doc: MapDocument,
  childrenIds: string[],
  referenceOrder: string[],
  parentRefPos: Point,
  vAxis: Point,
  prevCoords: Map<string, Point>,
): string[] {
  return resolveSiblingOrderForLayout(doc, childrenIds, referenceOrder, (cid) => {
    const p = prevCoords.get(cid) ?? doc.nodes[cid]?.geometry ?? parentRefPos;
    return (p.x - parentRefPos.x) * vAxis.x + (p.y - parentRefPos.y) * vAxis.y;
  });
}

interface PackLateralOptions {
  clampMaxV?: number;
  clampMinV?: number;
  centralObstacle?: { halfW: number; halfH: number; centerOffsetU: number };
}

/**
 * Двухпроходная 2D-упаковка дочерних поддеревьев вдоль поперечной оси vAxis:
 * - Проход 1 разводит полные 2D-контуры поддеревьев (включая вложенные повёрнутые кроны на любой глубине)
 *   и центрирует развилку непосредственных дочерних стволов относительно origin;
 * - Проход 2 перемеряет реальные финальные кривые Безье подводящих стволов (origin -> child)
 *   и устраняет любые остаточные касания стволов, соседних крон или Центральной идеи.
 */
function packChildrenAlongLateralAxis2D(
  doc: MapDocument,
  orderedChildren: string[],
  origin: Point,
  uAxis: Point,
  vAxis: Point,
  gap: number,
  options?: PackLateralOptions,
): void {
  if (orderedChildren.length === 0) return;

  const fixedFlags = orderedChildren.map((cid) => subtreeHasImmovableNode(doc, cid));
  const hasAnyFixed = fixedFlags.some(Boolean);
  const minTipGap = Math.max(42, gap + 27);

  const solveShifts = (skylines: SubtreeSkyline2D[], centerTips: boolean): number[] => {
    const n = skylines.length;
    const shifts = new Array<number>(n).fill(0);
    if (n === 0) return shifts;

    if (!hasAnyFixed) {
      shifts[0] = 0;
      for (let i = 1; i < n; i++) {
        let req = -Infinity;
        for (let j = 0; j < i; j++) {
          const cand = computeSkylineRequiredPairSeparation(
            skylines[j]!,
            shifts[j]!,
            skylines[i]!,
            gap,
            j === i - 1 ? minTipGap : 12,
          );
          if (cand > req) req = cand;
        }
        shifts[i] = Number.isFinite(req) ? req : shifts[i - 1]!;
      }

      if (options?.clampMaxV !== undefined) {
        let maxV = -Infinity;
        for (let i = 0; i < n; i++) {
          maxV = Math.max(maxV, skylines[i]!.maxV + shifts[i]!);
        }
        const offset = options.clampMaxV - maxV;
        for (let i = 0; i < n; i++) shifts[i]! += offset;
      } else if (options?.clampMinV !== undefined) {
        let minV = Infinity;
        for (let i = 0; i < n; i++) {
          minV = Math.min(minV, skylines[i]!.minV + shifts[i]!);
        }
        const offset = options.clampMinV - minV;
        for (let i = 0; i < n; i++) shifts[i]! += offset;
      } else if (centerTips) {
        const firstTip = skylines[0]!.tipV + shifts[0]!;
        const lastTip = skylines[n - 1]!.tipV + shifts[n - 1]!;
        const midTip = (firstTip + lastTip) * 0.5;
        for (let i = 0; i < n; i++) {
          shifts[i]! -= midTip;
        }
      }
      return shifts;
    }

    // Если среди сиблингов есть закреплённые (pinned/locked), опираемся на первый закреплённый как на якорь
    const anchorIdx = fixedFlags.findIndex(Boolean);
    shifts[anchorIdx] = 0;

    for (let i = anchorIdx + 1; i < n; i++) {
      if (fixedFlags[i]) {
        shifts[i] = 0;
        continue;
      }
      let req = -Infinity;
      for (let j = 0; j < i; j++) {
        const cand = computeSkylineRequiredPairSeparation(
          skylines[j]!,
          shifts[j]!,
          skylines[i]!,
          gap,
          j === i - 1 ? minTipGap : 12,
        );
        if (cand > req) req = cand;
      }
      shifts[i] = Number.isFinite(req) ? Math.max(0, req) : 0;
    }

    for (let i = anchorIdx - 1; i >= 0; i--) {
      if (fixedFlags[i]) {
        shifts[i] = 0;
        continue;
      }
      let maxAllowed = Infinity;
      for (let j = i + 1; j < n; j++) {
        const reqLower = computeSkylineRequiredPairSeparation(
          skylines[i]!,
          0,
          skylines[j]!,
          gap,
          j === i + 1 ? minTipGap : 12,
        ) - shifts[j]!;
        const allowedI = -reqLower;
        if (allowedI < maxAllowed) maxAllowed = allowedI;
      }
      shifts[i] = Number.isFinite(maxAllowed) ? Math.min(0, maxAllowed) : 0;
    }

    return shifts;
  };

  // Проход 1: упаковка внутренних контуров поддеревьев и выравнивание длины подписей под финальный поперечный вынос
  if (
    orderedChildren.length >= 2 ||
    options?.clampMaxV !== undefined ||
    options?.clampMinV !== undefined
  ) {
    const pass1Skylines = orderedChildren.map((cid) =>
      measureSubtreeSkyline2D(doc, cid, origin, uAxis, vAxis, false),
    );
    const pass1Shifts = solveShifts(pass1Skylines, true);
    for (let i = 0; i < orderedChildren.length; i++) {
      if (fixedFlags[i]) continue;
      const cid = orderedChildren[i]!;
      const s = pass1Shifts[i]!;
      const childNode = doc.nodes[cid];
      // Мягкая скруглённая дуга букета только для компактных листовых вееров (|s| <= 235px);
      // на высоких крутых ветвях не подтягиваем кончики назад, чтобы сохранялась пологая полка под текст
      const isLeafOrganic =
        Boolean(childNode && childNode.kind === 'organic' && childNode.childrenIds.length === 0);
      const bouquetPullback =
        isLeafOrganic && orderedChildren.length >= 3 && Math.abs(s) <= 235
          ? -Math.min(26, Math.max(0, (Math.abs(s) - 44) * 0.14))
          : 0;
      translateSubtreeByVectorInPlace(
        doc,
        cid,
        vAxis.x * s + uAxis.x * bouquetPullback,
        vAxis.y * s + uAxis.y * bouquetPullback,
      );
      if (childNode && childNode.kind === 'organic' && !childNode.pinned && !childNode.locked) {
        adjustOrganicBranchLengthForText(doc, cid, { moveDescendants: true });
      }
    }
  }

  // Проход 2: проверка с реальными кривыми подводящих стволов (origin -> child) и защитой овала Центральной идеи
  const pass2Skylines = orderedChildren.map((cid) =>
    measureSubtreeSkyline2D(doc, cid, origin, uAxis, vAxis, true),
  );

  if (orderedChildren.length >= 2) {
    let adjusted = false;
    const extraShifts = new Array<number>(orderedChildren.length).fill(0);
    for (let i = 1; i < orderedChildren.length; i++) {
      if (fixedFlags[i]) continue;
      let deficit = 0;
      for (let j = 0; j < i; j++) {
        // Адаптивный вертикальный ритм: компактный на пологих веерах (<= 240px)
        // и плавно раскрывающийся на высоких крутых ветвях (~60–75px), чтобы дуги и подписи дышали свободно
        const maxAbsTipV = Math.max(
          Math.abs(pass2Skylines[j]!.tipV),
          Math.abs(pass2Skylines[i]!.tipV),
        );
        const steepTipBonus =
          maxAbsTipV > 240 ? Math.min(22, Math.round((maxAbsTipV - 240) * 0.095)) : 0;
        let req = computeSkylineRequiredPairSeparation(
          pass2Skylines[j]!,
          extraShifts[j]!,
          pass2Skylines[i]!,
          gap,
          j === i - 1 ? minTipGap + steepTipBonus : 12,
        );
        if (j === i - 1) {
          const textReq = computeAdjacentOrganicTextShelfClearance(
            doc,
            orderedChildren[j]!,
            extraShifts[j]!,
            orderedChildren[i]!,
            origin,
            uAxis,
            vAxis,
          );
          if (textReq > req) req = textReq;
        }
        if (req > deficit) deficit = req;
      }
      if (deficit > 0.5) {
        extraShifts[i] = deficit;
        adjusted = true;
      }
    }

    if (adjusted) {
      if (!hasAnyFixed) {
        if (options?.clampMaxV !== undefined) {
          const totalShift = extraShifts[orderedChildren.length - 1]!;
          for (let i = 0; i < extraShifts.length; i++) {
            extraShifts[i]! -= totalShift;
          }
        } else if (options?.clampMinV === undefined) {
          const halfSpread = extraShifts[orderedChildren.length - 1]! * 0.5;
          for (let i = 0; i < extraShifts.length; i++) {
            extraShifts[i]! -= halfSpread;
          }
        }
      }
      for (let i = 0; i < orderedChildren.length; i++) {
        if (fixedFlags[i] || Math.abs(extraShifts[i]!) < 0.5) continue;
        const cid = orderedChildren[i]!;
        const s = extraShifts[i]!;
        translateSubtreeByVectorInPlace(doc, cid, vAxis.x * s, vAxis.y * s);
        const childNode = doc.nodes[cid];
        if (
          Math.abs(s) >= 8 &&
          childNode &&
          childNode.kind === 'organic' &&
          !childNode.pinned &&
          !childNode.locked
        ) {
          adjustOrganicBranchLengthForText(doc, cid, { moveDescendants: true });
        }
      }
    }
  }

  // Защита от наезда повёрнутой назад кроны на саму фигуру Центральной идеи
  if (options?.centralObstacle) {
    const obs = options.centralObstacle;
    const bMin = Math.floor((obs.centerOffsetU - obs.halfW - 14) / SKYLINE_BUCKET_PX);
    const bMax = Math.floor((obs.centerOffsetU + obs.halfW + 14) / SKYLINE_BUCKET_PX);
    const obsMinV = -obs.halfH - 20;
    const obsMaxV = obs.halfH + 20;

    const refreshed = orderedChildren.map((cid) =>
      measureSubtreeSkyline2D(doc, cid, origin, uAxis, vAxis, true),
    );
    for (let i = 0; i < orderedChildren.length; i++) {
      if (fixedFlags[i]) continue;
      const sk = refreshed[i]!;
      let overlapMinV = Infinity;
      let overlapMaxV = -Infinity;
      for (let b = bMin; b <= bMax; b++) {
        const r = sk.bodyBuckets.get(b);
        if (!r) continue;
        if (r.maxV > obsMinV && r.minV < obsMaxV) {
          overlapMinV = Math.min(overlapMinV, r.minV);
          overlapMaxV = Math.max(overlapMaxV, r.maxV);
        }
      }
      if (overlapMinV <= overlapMaxV) {
        const pushUp = obsMinV - overlapMaxV;
        const pushDown = obsMaxV - overlapMinV;
        const delta =
          sk.tipV < -2
            ? pushUp
            : sk.tipV > 2
              ? pushDown
              : Math.abs(pushUp) <= Math.abs(pushDown)
                ? pushUp
                : pushDown;
        if (delta < 0) {
          for (let k = 0; k <= i; k++) {
            if (!fixedFlags[k]) {
              translateSubtreeByVectorInPlace(doc, orderedChildren[k]!, vAxis.x * delta, vAxis.y * delta);
            }
          }
        } else if (delta > 0) {
          for (let k = i; k < orderedChildren.length; k++) {
            if (!fixedFlags[k]) {
              translateSubtreeByVectorInPlace(doc, orderedChildren[k]!, vAxis.x * delta, vAxis.y * delta);
            }
          }
        }
      }
    }
  }
}

/**
 * Рекурсивно форматирует и распутывает поддерево `nodeId` в произвольном 2D-базисе `flowAngle`,
 * сохраняя намеренные повороты крон на любой глубине и исключая пересечения ветвей и петель.
 */
function layoutSubtreeInBasis(
  doc: MapDocument,
  nodeId: string,
  anchorPoint: Point,
  flowAngle: number,
  naturalHemisphereAngle: number,
  depth: number,
  gap: number,
  prevCoords: Map<string, Point>,
  initialLateralOffset = 0,
  siblingCount = 1,
): void {
  const node = doc.nodes[nodeId];
  if (!node) return;

  const oldX = node.geometry.x;
  const oldY = node.geometry.y;
  const uFlow: Point = { x: Math.cos(flowAngle), y: Math.sin(flowAngle) };
  const vFlow = canonicalLateralAxis(flowAngle);
  const horizDir: 1 | -1 = Math.cos(flowAngle) >= -0.01 ? 1 : -1;
  const hasPinnedDesc = subtreeHasImmovableNode(doc, nodeId);

  if (!node.pinned && !node.locked) {
    // Синхронизируем наследуемый угол потока у внутренних узлов повёрнутой кроны
    if (!hasExplicitGrowthAngle(node.geometry.growthAngle) && isNonHorizontalGrowthAngle(flowAngle)) {
      node.geometry.growthAngle = quantizeGrowthAngleRad(flowAngle);
    }

    const latOffset = hasPinnedDesc
      ? (oldX - anchorPoint.x) * vFlow.x + (oldY - anchorPoint.y) * vFlow.y
      : initialLateralOffset;

    node.geometry.controlPoints = undefined;
    if (node.kind === 'box') {
      const dims = computeBoxDimensions(node, doc);
      const leadLength = depth === 1 ? 145 : 92;
      const halfAlong =
        (Math.abs(dims.width * uFlow.x) + Math.abs(dims.height * uFlow.y)) * 0.5;
      const distAlong = leadLength + halfAlong;
      node.geometry.x = Math.round(anchorPoint.x + uFlow.x * distAlong + vFlow.x * latOffset);
      node.geometry.y = Math.round(anchorPoint.y + uFlow.y * distAlong + vFlow.y * latOffset);
      node.geometry.width = dims.width;
      node.geometry.height = dims.height;
    } else {
      const fanThroatBonus =
        doc.settings.viewMode !== 'speed'
          ? Math.min(24, Math.round(Math.max(0, siblingCount - 5) * 4.5))
          : 0;
      const span = computeHorizontalSpan(doc, node, depth) + fanThroatBonus;
      node.geometry.x = Math.round(anchorPoint.x + uFlow.x * span + vFlow.x * latOffset);
      node.geometry.y = Math.round(anchorPoint.y + uFlow.y * span + vFlow.y * latOffset);
      adjustOrganicBranchLengthForText(doc, nodeId, { moveDescendants: false });
    }

    if (depth === 1 && !isNonHorizontalGrowthAngle(flowAngle) && node.parentId) {
      const parentObj = doc.nodes[node.parentId];
      if (parentObj?.kind === 'central') {
        const prevNode = prevCoords.get(nodeId) ?? { x: oldX, y: oldY };
        const prevRoot = prevCoords.get(parentObj.id) ?? parentObj.geometry;
        const prevWorldSide: 1 | -1 = prevNode.x < prevRoot.x - 1 ? -1 : 1;
        if (prevWorldSide !== horizDir) {
          mirrorNodeOwnAttachmentsAndCurve(node);
          if (hasExplicitGrowthAngle(node.geometry.growthAngle)) {
            mirrorSubtreeAcrossX(doc, nodeId, node.geometry.x, false);
          } else {
            alignSubtreeToExitDirection(doc, nodeId);
          }
        }
      }
    }
  }

  if (node.collapsed || node.childrenIds.length === 0) {
    if (node.collapsed && node.childrenIds.length > 0) {
      const dx = node.geometry.x - oldX;
      const dy = node.geometry.y - oldY;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        for (const descId of getSubtreeIds(doc, nodeId, false)) {
          const desc = doc.nodes[descId];
          if (desc && !desc.locked) {
            desc.geometry.x = Math.round(desc.geometry.x + dx);
            desc.geometry.y = Math.round(desc.geometry.y + dy);
          }
        }
      }
    }
    return;
  }

  const parent = node.parentId ? doc.nodes[node.parentId] : undefined;
  const childFlowAngle = hasExplicitGrowthAngle(node.geometry.growthAngle)
    ? normalizeAngleRad(node.geometry.growthAngle)
    : flowAngle;
  const uChild: Point = { x: Math.cos(childFlowAngle), y: Math.sin(childFlowAngle) };
  const vChild = canonicalLateralAxis(childFlowAngle);
  const childHorizDir: 1 | -1 = Math.cos(childFlowAngle) >= -0.01 ? 1 : -1;
  const outAnchor = getOutwardGizmoAnchor(node, parent, childHorizDir);
  const prevNodePos = prevCoords.get(nodeId) ?? { x: oldX, y: oldY };

  const effectiveBasisChildren = getEffectiveVisibleChildrenIds(doc, nodeId);
  const orderedChildren = sortChildrenAlongLateralAxis(
    doc,
    effectiveBasisChildren,
    effectiveBasisChildren,
    prevNodePos,
    vChild,
    prevCoords,
  );

  const baseNextGap = depth === 1 ? Math.max(17, gap - 7) : Math.max(15, gap - 2);
  const crowdGapBonus = Math.min(5, Math.max(0, orderedChildren.length - 4) * 1.0);
  const packGap = Math.round(baseNextGap + crowdGapBonus);

  for (const cid of orderedChildren) {
    layoutSubtreeInBasis(
      doc,
      cid,
      outAnchor,
      childFlowAngle,
      naturalHemisphereAngle,
      depth + 1,
      baseNextGap,
      prevCoords,
      0,
      orderedChildren.length,
    );
  }

  packChildrenAlongLateralAxis2D(doc, orderedChildren, outAnchor, uChild, vChild, packGap);
}

/**
 * Если широкая вертикальная крона одного полушария заходит в X-полосу другого полушария,
 * попарно и монотонно (по знаку центроидов Y, без осцилляций между проходами) разводит поддеревья по вертикали.
 */
function resolveCrossHemisphereCanopyOverlaps(
  doc: MapDocument,
  rightIds: string[],
  leftIds: string[],
  rootCenter: Point,
  gap: number,
): void {
  if (rightIds.length === 0 || leftIds.length === 0) return;
  const worldU: Point = { x: 1, y: 0 };
  const worldV: Point = { x: 0, y: 1 };

  for (let pass = 0; pass < 4; pass++) {
    let anyMoved = false;

    for (const rId of rightIds) {
      const rFixed = subtreeHasImmovableNode(doc, rId);
      for (const lId of leftIds) {
        const lFixed = subtreeHasImmovableNode(doc, lId);
        if (rFixed && lFixed) continue;

        const rSk = measureSubtreeSkyline2D(doc, rId, rootCenter, worldU, worldV, true);
        const lSk = measureSubtreeSkyline2D(doc, lId, rootCenter, worldU, worldV, true);

        const rCenterV = (rSk.minV + rSk.maxV) * 0.5;
        const lCenterV = (lSk.minV + lSk.maxV) * 0.5;
        const pushRightDown = rCenterV >= lCenterV;

        let reqShift = 0;
        for (const [b, rRange] of rSk.bodyBuckets.entries()) {
          for (let db = -1; db <= 1; db++) {
            const lRange = lSk.bodyBuckets.get(b + db);
            if (!lRange) continue;
            if (rRange.maxV + gap <= lRange.minV || lRange.maxV + gap <= rRange.minV) {
              continue;
            }
            const needed = pushRightDown
              ? lRange.maxV + gap - rRange.minV
              : rRange.maxV + gap - lRange.minV;
            if (needed > reqShift) {
              reqShift = needed;
            }
          }
        }

        if (reqShift <= 0.5) continue;
        const sign = pushRightDown ? 1 : -1;
        if (!rFixed && !lFixed) {
          translateSubtreeByVectorInPlace(doc, rId, 0, sign * reqShift * 0.5);
          translateSubtreeByVectorInPlace(doc, lId, 0, -sign * reqShift * 0.5);
        } else if (!rFixed) {
          translateSubtreeByVectorInPlace(doc, rId, 0, sign * reqShift);
        } else {
          translateSubtreeByVectorInPlace(doc, lId, 0, -sign * reqShift);
        }
        anyMoved = true;
      }
    }

    if (!anyMoved) break;
  }
}

/**
 * Мягко выталкивает незаблокированные свободные заметки-листки с траекторий ветвей и узлов дерева,
 * если после перестроения ветки заметка оказалась прямо поверх ствола (например, карточка «Макет»).
 */
function nudgeFreeNotesOffTreeStemsInPlace(doc: MapDocument): void {
  const freeRoots = getFreeRootIds(doc).filter((id) => {
    const n = doc.nodes[id];
    return Boolean(n && !n.locked && !n.pinned);
  });
  if (freeRoots.length === 0) return;

  const treeObstacles: Array<{ minX: number; maxX: number; minY: number; maxY: number }> = [];
  const visited = new Set<string>();
  const collectTree = (nid: string) => {
    if (visited.has(nid)) return;
    visited.add(nid);
    const n = doc.nodes[nid];
    if (!n) return;
    const b = computeNodeWorldBounds2D(doc, n);
    treeObstacles.push({ minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY });

    if (n.parentId && doc.nodes[n.parentId]) {
      const curve = computeDisplayBranchCurve(doc, n, doc.nodes[n.parentId]!);
      for (const t of [0.22, 0.45, 0.68, 0.88]) {
        const pt = evalCubic(curve, t);
        treeObstacles.push({
          minX: pt.x - 18,
          maxX: pt.x + 18,
          minY: pt.y - 20,
          maxY: pt.y + 18,
        });
      }
    }

    if (n.collapsed) return;
    for (const cid of n.childrenIds) {
      collectTree(cid);
    }
  };
  for (const rid of doc.rootIds) {
    collectTree(rid);
  }
  if (treeObstacles.length === 0) return;

  for (const freeId of freeRoots) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const fb = measureVisibleTreeBounds2D(doc, freeId);
      const pad = 16;
      let hit: { minX: number; maxX: number; minY: number; maxY: number } | null = null;
      for (const obs of treeObstacles) {
        if (
          fb.maxX + pad > obs.minX &&
          fb.minX - pad < obs.maxX &&
          fb.maxY + pad > obs.minY &&
          fb.minY - pad < obs.maxY
        ) {
          hit = obs;
          break;
        }
      }
      if (!hit) break;

      const pushLeft = hit.minX - pad - fb.maxX;
      const pushRight = hit.maxX + pad - fb.minX;
      const pushUp = hit.minY - pad - fb.maxY;
      const pushDown = hit.maxY + pad - fb.minY;

      const cands: Array<[number, number]> = [
        [pushLeft, 0],
        [pushRight, 0],
        [0, pushUp],
        [0, pushDown],
      ];
      cands.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
      const [dx, dy] = cands[0]!;
      translateSubtreeByVectorInPlace(doc, freeId, dx, dy);
    }
  }
}

export function applySmartLayoutInPlace(doc: MapDocument): void {
  const verticalGap = 24;
  const prevTreeNodeCoords = new Map<string, Point>();
  for (const [id, n] of Object.entries(doc.nodes)) {
    if (!n || isInFreeSubtree(doc, id)) continue;
    prevTreeNodeCoords.set(id, { x: n.geometry.x, y: n.geometry.y });
  }

  const origRootCenters = new Map<string, Point>();
  for (const rootId of doc.rootIds) {
    const r = doc.nodes[rootId];
    if (r) {
      origRootCenters.set(rootId, { x: r.geometry.x, y: r.geometry.y });
    }
  }

  for (const rootId of doc.rootIds) {
    const root = doc.nodes[rootId];
    if (!root) continue;

    const rootDims = computeCentralDimensions(root);
    const rootHalfSpanX = Math.max(80, rootDims.width * 0.5 - 8);

    const rootEffectiveChildren = getEffectiveVisibleChildrenIds(doc, rootId);
    const hasQuadrantSlots = rootEffectiveChildren.some(
      (cid) => doc.nodes[cid]?.geometry.quadrantSlot !== undefined,
    );

    if (hasQuadrantSlots) {
      const buckets: Record<QuadrantSlot, string[]> = {
        ne: [],
        se: [],
        sw: [],
        nw: [],
      };

      for (const childId of rootEffectiveChildren) {
        const child = doc.nodes[childId];
        if (!child) continue;
        const slot =
          child.geometry.quadrantSlot ??
          resolveCartesianQuadrant(child.geometry, root.geometry);
        child.geometry.quadrantSlot = slot;
        buckets[slot].push(childId);
      }

      buckets.ne = sortNodeIdsByVisualY(doc, buckets.ne, rootEffectiveChildren);
      buckets.se = sortNodeIdsByVisualY(doc, buckets.se, rootEffectiveChildren);
      buckets.nw = sortNodeIdsByVisualY(doc, buckets.nw, rootEffectiveChildren);
      buckets.sw = sortNodeIdsByVisualY(doc, buckets.sw, rootEffectiveChildren);

      const quadrantAxisGap = Math.max(76, Math.round(rootDims.height * 0.34));
      const siblingGap = verticalGap + 12;

      reconcileSiblingGroupCanopyAnglesInPlace(
        doc,
        [...buckets.ne, ...buckets.se],
        0,
        0,
        prevTreeNodeCoords,
      );
      reconcileSiblingGroupCanopyAnglesInPlace(
        doc,
        [...buckets.nw, ...buckets.sw],
        Math.PI,
        Math.PI,
        prevTreeNodeCoords,
      );

      const placeQuadrantColumn2D = (
        topIds: string[],
        bottomIds: string[],
        direction: 1 | -1,
      ) => {
        const flowAngle = direction === 1 ? 0 : Math.PI;
        const uAxis: Point = { x: direction, y: 0 };
        const vAxis: Point = { x: 0, y: 1 };
        const rootEdge: Point = {
          x: root.geometry.x + direction * rootHalfSpanX,
          y: root.geometry.y,
        };

        if (topIds.length > 0) {
          for (const id of topIds) {
            layoutSubtreeInBasis(
              doc,
              id,
              rootEdge,
              flowAngle,
              flowAngle,
              1,
              verticalGap,
              prevTreeNodeCoords,
            );
          }
          packChildrenAlongLateralAxis2D(doc, topIds, rootEdge, uAxis, vAxis, siblingGap, {
            clampMaxV: -quadrantAxisGap / 2,
            centralObstacle: {
              halfW: rootDims.width * 0.5,
              halfH: rootDims.height * 0.5,
              centerOffsetU: -rootHalfSpanX,
            },
          });
        }

        if (bottomIds.length > 0) {
          for (const id of bottomIds) {
            layoutSubtreeInBasis(
              doc,
              id,
              rootEdge,
              flowAngle,
              flowAngle,
              1,
              verticalGap,
              prevTreeNodeCoords,
            );
          }
          packChildrenAlongLateralAxis2D(doc, bottomIds, rootEdge, uAxis, vAxis, siblingGap, {
            clampMinV: quadrantAxisGap / 2,
            centralObstacle: {
              halfW: rootDims.width * 0.5,
              halfH: rootDims.height * 0.5,
              centerOffsetU: -rootHalfSpanX,
            },
          });
        }
      };

      placeQuadrantColumn2D(buckets.ne, buckets.se, 1);
      placeQuadrantColumn2D(buckets.nw, buckets.sw, -1);
      resolveCrossHemisphereCanopyOverlaps(
        doc,
        [...buckets.ne, ...buckets.se],
        [...buckets.nw, ...buckets.sw],
        root.geometry,
        siblingGap,
      );
      continue;
    }

    const rightIds: string[] = [];
    const leftIds: string[] = [];
    let rightHeight = 0;
    let leftHeight = 0;

    const movableChildren: Array<{ id: string; height: number; curSide: 1 | -1 }> = [];
    let curRightCount = 0;
    let curLeftCount = 0;
    let curRightTotalH = 0;
    let curLeftTotalH = 0;

    for (const childId of rootEffectiveChildren) {
      const child = doc.nodes[childId];
      if (!child) continue;
      const h = computeSubtreeHeight(doc, childId, verticalGap);

      // Закреплённые и заблокированные узлы остаются в полушарии своей конечной касательной
      if (child.pinned || child.locked) {
        if (getNodeExitDirection(doc, childId) === 1) {
          rightIds.push(childId);
          rightHeight += h;
          curRightCount += 1;
          curRightTotalH += h;
        } else {
          leftIds.push(childId);
          leftHeight += h;
          curLeftCount += 1;
          curLeftTotalH += h;
        }
        continue;
      }

      const curSide: 1 | -1 = child.geometry.x < root.geometry.x - 12 ? -1 : 1;
      if (curSide === 1) {
        curRightCount += 1;
        curRightTotalH += h;
      } else {
        curLeftCount += 1;
        curLeftTotalH += h;
      }
      movableChildren.push({ id: childId, height: h, curSide });
    }

    const totalChildrenCount = curRightCount + curLeftCount;
    const totalBothH = curRightTotalH + curLeftTotalH;
    const preserveIntentionalHemispheres =
      totalChildrenCount === 1 ||
      (curRightCount > 0 &&
        curLeftCount > 0 &&
        totalBothH > 0 &&
        Math.max(curRightTotalH, curLeftTotalH) / totalBothH <= 0.72);

    if (preserveIntentionalHemispheres) {
      for (const item of movableChildren) {
        if (item.curSide === 1) {
          rightIds.push(item.id);
          rightHeight += item.height;
        } else {
          leftIds.push(item.id);
          leftHeight += item.height;
        }
      }
    } else {
      for (const item of movableChildren) {
        const preferRight =
          Math.abs(rightHeight - leftHeight) <= 12
            ? item.curSide === 1 && rightIds.length <= leftIds.length
            : rightHeight < leftHeight;
        if (preferRight) {
          rightIds.push(item.id);
          rightHeight += item.height;
        } else {
          leftIds.push(item.id);
          leftHeight += item.height;
        }
      }
    }

    const sortedRightIds = sortNodeIdsByVisualY(doc, rightIds, root.childrenIds);
    const sortedLeftIds = sortNodeIdsByVisualY(doc, leftIds, root.childrenIds);

    reconcileSiblingGroupCanopyAnglesInPlace(
      doc,
      sortedRightIds,
      0,
      0,
      prevTreeNodeCoords,
    );
    reconcileSiblingGroupCanopyAnglesInPlace(
      doc,
      sortedLeftIds,
      Math.PI,
      Math.PI,
      prevTreeNodeCoords,
    );

    const siblingGap = verticalGap + 12;
    const placeHemisphere2D = (ids: string[], direction: 1 | -1) => {
      if (ids.length === 0) return;
      const flowAngle = direction === 1 ? 0 : Math.PI;
      const uAxis: Point = { x: direction, y: 0 };
      const vAxis: Point = { x: 0, y: 1 };
      const rootEdge: Point = {
        x: root.geometry.x + direction * rootHalfSpanX,
        y: root.geometry.y,
      };

      if (ids.length === 1) {
        const loneId = ids[0]!;
        const lone = doc.nodes[loneId];
        let archOffset = 0;
        if (
          lone &&
          !lone.pinned &&
          !lone.locked &&
          (lone.childrenIds.length === 0 || lone.collapsed) &&
          doc.settings.viewMode !== 'speed'
        ) {
          const origOffsetY = lone.geometry.y - root.geometry.y;
          if (Math.abs(origOffsetY) >= 36) {
            archOffset =
              Math.sign(origOffsetY) *
              Math.round(Math.min(54, Math.max(36, Math.abs(origOffsetY) * 0.32)));
          }
        }
        layoutSubtreeInBasis(
          doc,
          loneId,
          rootEdge,
          flowAngle,
          flowAngle,
          1,
          verticalGap,
          prevTreeNodeCoords,
          archOffset,
        );
        packChildrenAlongLateralAxis2D(doc, ids, rootEdge, uAxis, vAxis, siblingGap, {
          centralObstacle: {
            halfW: rootDims.width * 0.5,
            halfH: rootDims.height * 0.5,
            centerOffsetU: -rootHalfSpanX,
          },
        });
        return;
      }

      for (const id of ids) {
        layoutSubtreeInBasis(
          doc,
          id,
          rootEdge,
          flowAngle,
          flowAngle,
          1,
          verticalGap,
          prevTreeNodeCoords,
          0,
        );
      }

      packChildrenAlongLateralAxis2D(doc, ids, rootEdge, uAxis, vAxis, siblingGap, {
        centralObstacle: {
          halfW: rootDims.width * 0.5,
          halfH: rootDims.height * 0.5,
          centerOffsetU: -rootHalfSpanX,
        },
      });
    };

    placeHemisphere2D(sortedRightIds, 1);
    placeHemisphere2D(sortedLeftIds, -1);
    resolveCrossHemisphereCanopyOverlaps(
      doc,
      sortedRightIds,
      sortedLeftIds,
      root.geometry,
      siblingGap,
    );
  }

  // Фаза 2: разведение независимых деревьев (MultiMaps) на общем холсте без пересечения их 2D-территорий
  resolveMultiMapForestCollisionsInPlace(doc, origRootCenters);

  // Фаза 3: синхронное следование свободных узлов и кластеров за своими проекционными ветками
  for (const freeRootId of getFreeRootIds(doc)) {
    const freeRoot = doc.nodes[freeRootId];
    if (!freeRoot || freeRoot.locked) continue;
    const anchorId = freeRoot.projection?.anchorNodeId;
    if (!anchorId) continue;
    const prevAnchor = prevTreeNodeCoords.get(anchorId);
    const nextAnchor = doc.nodes[anchorId];
    if (!prevAnchor || !nextAnchor) continue;
    const dx = nextAnchor.geometry.x - prevAnchor.x;
    const dy = nextAnchor.geometry.y - prevAnchor.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    for (const sid of getSubtreeIds(doc, freeRootId, true)) {
      const sub = doc.nodes[sid];
      if (!sub || sub.locked) continue;
      sub.geometry.x = Math.round((sub.geometry.x + dx) * 10) / 10;
      sub.geometry.y = Math.round((sub.geometry.y + dy) * 10) / 10;
    }
  }
  nudgeFreeNotesOffTreeStemsInPlace(doc);
}

export interface VerticalBounds {
  minY: number;
  maxY: number;
  height: number;
}

/**
 * Вычисляет реальные вертикальные границы одного узла с учётом того, что у органической ветки
 * текст расположен НАД кривой, у блока/центра — симметрично от высоты фигуры, а также учитывает
 * прикреплённые к ветке изображения.
 */
export function computeNodeVerticalBounds(doc: MapDocument, node: MindNode): VerticalBounds {
  const y = node.geometry.y;
  let minY: number;
  let maxY: number;

  if (node.kind === 'central') {
    const dims = computeCentralDimensions(node);
    minY = y - dims.height * 0.5 - 8;
    maxY = y + dims.height * 0.5 + 8;
  } else if (node.kind === 'box') {
    const dims = computeBoxDimensions(node, doc);
    minY = y - dims.height * 0.5 - 6;
    maxY = y + dims.height * 0.5 + 6;
  } else if (doc.settings.viewMode === 'speed') {
    const pill = computeSpeedPillMetrics(doc, node);
    minY = y - pill.pillH * 0.5 - 6;
    maxY = y + pill.pillH * 0.5 + 6;
  } else {
    // Органическая ветка: текст лежит сверху над дугой, снизу — толщина ветки и зазор
    minY = y - Math.max(24, node.style.fontSize * 1.55);
    maxY = y + Math.max(12, node.style.fontSize * 0.55);
  }

  for (const img of node.attachments.branchImages) {
    const rad = ((img.rotation ?? 0) * Math.PI) / 180;
    const rotH = Math.abs(img.width * Math.sin(rad)) + Math.abs(img.height * Math.cos(rad));
    const cy = y + img.offsetY;
    minY = Math.min(minY, cy - rotH * 0.5 - 4);
    maxY = Math.max(maxY, cy + rotH * 0.5 + 4);
  }

  return { minY, maxY, height: Math.max(32, maxY - minY) };
}

/**
 * Измеряет полные видимые вертикальные границы поддерева узла `rootId` в мировых координатах Y.
 */
export function measureVisibleSubtreeBoundsY(doc: MapDocument, rootId: string): VerticalBounds {
  const root = doc.nodes[rootId];
  if (!root) return { minY: -24, maxY: 24, height: 48 };
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const visited = new Set<string>();

  const walk = (nid: string) => {
    if (visited.has(nid)) return;
    visited.add(nid);
    const n = doc.nodes[nid];
    if (!n) return;
    const b = computeNodeVerticalBounds(doc, n);
    if (b.minY < minY) minY = b.minY;
    if (b.maxY > maxY) maxY = b.maxY;
    if (n.collapsed) return;
    for (const cid of n.childrenIds) {
      walk(cid);
    }
  };
  walk(rootId);

  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
    return { minY: root.geometry.y - 24, maxY: root.geometry.y + 24, height: 48 };
  }
  return { minY, maxY, height: Math.max(32, maxY - minY) };
}

function shiftSubtreeYInPlace(doc: MapDocument, rootId: string, dy: number): boolean {
  if (Math.abs(dy) < 0.5) return false;
  const root = doc.nodes[rootId];
  if (!root || root.pinned || root.locked) return false;
  for (const sid of getSubtreeIds(doc, rootId, true)) {
    const n = doc.nodes[sid];
    if (!n || n.locked) continue;
    n.geometry.y = Math.round(n.geometry.y + dy);
  }
  if (
    root.kind === 'organic' &&
    !root.geometry.controlPoints &&
    !doc.meta.sourceImxVersion
  ) {
    adjustOrganicBranchLengthForText(doc, rootId);
  }
  return true;
}

function separateVerticalSiblingGroup(
  doc: MapDocument,
  siblingIds: string[],
  anchorChildId: string | null,
  gap: number,
  clampBounds?: { minTop?: number; maxBottom?: number },
): void {
  const indexMap = new Map(siblingIds.map((id, idx) => [id, idx]));
  const items = siblingIds
    .map((id) => doc.nodes[id])
    .filter((n): n is MindNode => Boolean(n))
    .sort((a, b) => {
      const dy = a.geometry.y - b.geometry.y;
      if (Math.abs(dy) > 0.5) return dy;
      return (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0);
    })
    .map((node) => {
      const bounds = measureVisibleSubtreeBoundsY(doc, node.id);
      return {
        id: node.id,
        pinnedOrLocked: Boolean(node.pinned || node.locked),
        minY: bounds.minY,
        maxY: bounds.maxY,
      };
    });

  if (items.length < 2) {
    if (items.length === 1 && clampBounds && !items[0]!.pinnedOrLocked) {
      const single = items[0]!;
      if (clampBounds.maxBottom !== undefined && single.maxY > clampBounds.maxBottom) {
        shiftSubtreeYInPlace(doc, single.id, clampBounds.maxBottom - single.maxY);
      } else if (clampBounds.minTop !== undefined && single.minY < clampBounds.minTop) {
        shiftSubtreeYInPlace(doc, single.id, clampBounds.minTop - single.minY);
      }
    }
    return;
  }

  const foundAnchor = anchorChildId ? items.findIndex((it) => it.id === anchorChildId) : -1;
  const anchorIdx = foundAnchor >= 0 ? foundAnchor : Math.floor(items.length / 2);

  // 1. Раздвигаем верхних соседей вверх от якорного поддерева
  for (let i = anchorIdx - 1; i >= 0; i--) {
    const upper = items[i]!;
    const lower = items[i + 1]!;
    const overlap = upper.maxY + gap - lower.minY;
    if (overlap > 0.5) {
      if (!upper.pinnedOrLocked) {
        shiftSubtreeYInPlace(doc, upper.id, -overlap);
        upper.minY -= overlap;
        upper.maxY -= overlap;
      } else {
        // Верхний сосед закреплён — сдвигаем всё ниже него вниз
        for (let j = i + 1; j < items.length; j++) {
          const item = items[j]!;
          if (!item.pinnedOrLocked) {
            shiftSubtreeYInPlace(doc, item.id, overlap);
            item.minY += overlap;
            item.maxY += overlap;
          }
        }
      }
    }
  }

  // 2. Раздвигаем нижних соседей вниз от якорного поддерева
  for (let i = anchorIdx + 1; i < items.length; i++) {
    const upper = items[i - 1]!;
    const lower = items[i]!;
    const overlap = upper.maxY + gap - lower.minY;
    if (overlap > 0.5) {
      if (!lower.pinnedOrLocked) {
        shiftSubtreeYInPlace(doc, lower.id, overlap);
        lower.minY += overlap;
        lower.maxY += overlap;
      } else {
        // Нижний сосед закреплён — сдвигаем всё выше него вверх
        for (let j = i - 1; j >= 0; j--) {
          const item = items[j]!;
          if (!item.pinnedOrLocked) {
            shiftSubtreeYInPlace(doc, item.id, -overlap);
            item.minY -= overlap;
            item.maxY -= overlap;
          }
        }
      }
    }
  }

  // 3. Для AQAL-квадрантов удерживаем верхние ветви строго выше оси корня, а нижние — строго ниже
  if (clampBounds?.maxBottom !== undefined) {
    const bottomMost = items[items.length - 1]!;
    const excess = bottomMost.maxY - clampBounds.maxBottom;
    if (excess > 0.5) {
      for (const item of items) {
        if (!item.pinnedOrLocked) {
          shiftSubtreeYInPlace(doc, item.id, -excess);
          item.minY -= excess;
          item.maxY -= excess;
        }
      }
    }
  }
  if (clampBounds?.minTop !== undefined) {
    const topMost = items[0]!;
    const deficit = clampBounds.minTop - topMost.minY;
    if (deficit > 0.5) {
      for (const item of items) {
        if (!item.pinnedOrLocked) {
          shiftSubtreeYInPlace(doc, item.id, deficit);
          item.minY += deficit;
          item.maxY += deficit;
        }
      }
    }
  }
}

export interface LateralAxisBounds {
  minLat: number;
  maxLat: number;
  span: number;
}

export function measureVisibleSubtreeLateralBounds(
  doc: MapDocument,
  rootId: string,
  origin: Point,
  latAxis: Point,
): LateralAxisBounds {
  const root = doc.nodes[rootId];
  if (!root) return { minLat: -24, maxLat: 24, span: 48 };
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  const visited = new Set<string>();

  const walk = (nid: string) => {
    if (visited.has(nid)) return;
    visited.add(nid);
    const n = doc.nodes[nid];
    if (!n) return;
    const centerLat =
      (n.geometry.x - origin.x) * latAxis.x + (n.geometry.y - origin.y) * latAxis.y;
    let halfLat: number;
    if (n.kind === 'box') {
      const dims = computeBoxDimensions(n, doc);
      halfLat =
        (Math.abs(dims.width * latAxis.x) + Math.abs(dims.height * latAxis.y)) * 0.5 + 6;
    } else if (doc.settings.viewMode === 'speed') {
      const pill = computeSpeedPillMetrics(doc, n);
      halfLat =
        (Math.abs(pill.pillW * latAxis.x) + Math.abs(pill.pillH * latAxis.y)) * 0.5 + 6;
    } else {
      halfLat = Math.max(20, n.style.fontSize * 1.15);
    }
    if (centerLat - halfLat < minLat) minLat = centerLat - halfLat;
    if (centerLat + halfLat > maxLat) maxLat = centerLat + halfLat;
    if (n.collapsed) return;
    for (const cid of n.childrenIds) {
      walk(cid);
    }
  };
  walk(rootId);

  if (!Number.isFinite(minLat) || !Number.isFinite(maxLat)) {
    return { minLat: -24, maxLat: 24, span: 48 };
  }
  return { minLat, maxLat, span: Math.max(32, maxLat - minLat) };
}

function shiftSubtreeAlongAxisInPlace(
  doc: MapDocument,
  rootId: string,
  axis: Point,
  delta: number,
): boolean {
  if (Math.abs(delta) < 0.5) return false;
  const root = doc.nodes[rootId];
  if (!root || root.pinned || root.locked) return false;
  const dx = axis.x * delta;
  const dy = axis.y * delta;
  for (const sid of getSubtreeIds(doc, rootId, true)) {
    const n = doc.nodes[sid];
    if (!n || n.locked) continue;
    n.geometry.x = Math.round((n.geometry.x + dx) * 10) / 10;
    n.geometry.y = Math.round((n.geometry.y + dy) * 10) / 10;
  }
  if (
    root.kind === 'organic' &&
    !root.geometry.controlPoints &&
    !doc.meta.sourceImxVersion
  ) {
    adjustOrganicBranchLengthForText(doc, rootId);
  }
  return true;
}

function separateRotatedSiblingGroup(
  doc: MapDocument,
  parent: MindNode,
  siblingIds: string[],
  anchorChildId: string | null,
  gap: number,
): void {
  const angle = parent.geometry.growthAngle!;
  const latAxis: Point = { x: -Math.sin(angle), y: Math.cos(angle) };
  const grandParent = parent.parentId ? doc.nodes[parent.parentId] : undefined;
  const origin = getOutwardGizmoAnchor(parent, grandParent);
  const indexMap = new Map(siblingIds.map((id, idx) => [id, idx]));

  const items = siblingIds
    .map((id) => doc.nodes[id])
    .filter((n): n is MindNode => Boolean(n))
    .map((node) => {
      const centerLat =
        (node.geometry.x - origin.x) * latAxis.x + (node.geometry.y - origin.y) * latAxis.y;
      const bounds = measureVisibleSubtreeLateralBounds(doc, node.id, origin, latAxis);
      return {
        id: node.id,
        centerLat,
        pinnedOrLocked: Boolean(node.pinned || node.locked),
        minLat: bounds.minLat,
        maxLat: bounds.maxLat,
      };
    })
    .sort((a, b) => {
      const d = a.centerLat - b.centerLat;
      if (Math.abs(d) > 0.5) return d;
      return (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0);
    });

  if (items.length < 2) return;

  const foundAnchor = anchorChildId ? items.findIndex((it) => it.id === anchorChildId) : -1;
  const anchorIdx = foundAnchor >= 0 ? foundAnchor : Math.floor(items.length / 2);

  for (let i = anchorIdx - 1; i >= 0; i--) {
    const prevItem = items[i]!;
    const nextItem = items[i + 1]!;
    const overlap = prevItem.maxLat + gap - nextItem.minLat;
    if (overlap > 0.5) {
      if (!prevItem.pinnedOrLocked) {
        shiftSubtreeAlongAxisInPlace(doc, prevItem.id, latAxis, -overlap);
        prevItem.minLat -= overlap;
        prevItem.maxLat -= overlap;
      } else {
        for (let j = i + 1; j < items.length; j++) {
          const item = items[j]!;
          if (!item.pinnedOrLocked) {
            shiftSubtreeAlongAxisInPlace(doc, item.id, latAxis, overlap);
            item.minLat += overlap;
            item.maxLat += overlap;
          }
        }
      }
    }
  }

  for (let i = anchorIdx + 1; i < items.length; i++) {
    const prevItem = items[i - 1]!;
    const nextItem = items[i]!;
    const overlap = prevItem.maxLat + gap - nextItem.minLat;
    if (overlap > 0.5) {
      if (!nextItem.pinnedOrLocked) {
        shiftSubtreeAlongAxisInPlace(doc, nextItem.id, latAxis, overlap);
        nextItem.minLat += overlap;
        nextItem.maxLat += overlap;
      } else {
        for (let j = i - 1; j >= 0; j--) {
          const item = items[j]!;
          if (!item.pinnedOrLocked) {
            shiftSubtreeAlongAxisInPlace(doc, item.id, latAxis, -overlap);
            item.minLat -= overlap;
            item.maxLat -= overlap;
          }
        }
      }
    }
  }
}

/**
 * Снизу вверх от родителя `startParentId` до корня карты раздвигает перекрывающиеся
 * соседние поддеревья, не трогая ручные X-координаты, кривые Безье и закреплённые ветви.
 * Используется при создании/вставке/перепривязке/разворачивании узлов, чтобы узлы никогда
 * не накладывались друг на друга в конечном положении.
 */
export function resolveTreeOverlapsFromNode(
  doc: MapDocument,
  startParentId: string,
  options?: {
    anchorChildId?: string | null;
    branchGap?: number;
    rootGap?: number;
  },
): void {
  const branchGap = options?.branchGap ?? 14;
  const rootGap = options?.rootGap ?? 22;

  let curId: string | null = startParentId;
  let anchorChildId: string | null = options?.anchorChildId ?? null;
  const visited = new Set<string>();

  while (curId && !visited.has(curId)) {
    visited.add(curId);
    const parent: MindNode | undefined = doc.nodes[curId];
    if (!parent) break;

    if (!parent.collapsed && parent.childrenIds.length >= 2) {
      if (parent.kind === 'central') {
        const hasQuadrantSlots = parent.childrenIds.some(
          (cid) => doc.nodes[cid]?.geometry.quadrantSlot !== undefined,
        );
        if (hasQuadrantSlots) {
          const buckets: Record<QuadrantSlot, string[]> = { ne: [], se: [], nw: [], sw: [] };
          for (const cid of parent.childrenIds) {
            const c = doc.nodes[cid];
            if (!c) continue;
            const slot =
              c.geometry.quadrantSlot ?? resolveCartesianQuadrant(c.geometry, parent.geometry);
            buckets[slot].push(cid);
          }
          const axisMargin = 24;
          separateVerticalSiblingGroup(doc, buckets.ne, anchorChildId, rootGap, {
            maxBottom: parent.geometry.y - axisMargin,
          });
          separateVerticalSiblingGroup(doc, buckets.se, anchorChildId, rootGap, {
            minTop: parent.geometry.y + axisMargin,
          });
          separateVerticalSiblingGroup(doc, buckets.nw, anchorChildId, rootGap, {
            maxBottom: parent.geometry.y - axisMargin,
          });
          separateVerticalSiblingGroup(doc, buckets.sw, anchorChildId, rootGap, {
            minTop: parent.geometry.y + axisMargin,
          });
        } else {
          const rightIds: string[] = [];
          const leftIds: string[] = [];
          for (const cid of parent.childrenIds) {
            const c = doc.nodes[cid];
            if (!c) continue;
            if (c.geometry.x >= parent.geometry.x) rightIds.push(cid);
            else leftIds.push(cid);
          }
          separateVerticalSiblingGroup(doc, rightIds, anchorChildId, rootGap);
          separateVerticalSiblingGroup(doc, leftIds, anchorChildId, rootGap);
        }
      } else if (isNonHorizontalGrowthAngle(parent.geometry.growthAngle)) {
        separateRotatedSiblingGroup(doc, parent, parent.childrenIds, anchorChildId, branchGap);
      } else {
        separateVerticalSiblingGroup(doc, parent.childrenIds, anchorChildId, branchGap);
      }
    }

    anchorChildId = parent.id;
    curId = parent.parentId;
  }
}

export function computeNewChildPlacement(
  doc: MapDocument,
  parentId: string,
  kind: Exclude<NodeKind, 'central'>,
  quadrantSlot?: QuadrantSlot,
): Point {
  const parent = doc.nodes[parentId];
  if (!parent) return { x: 200, y: 0 };

  const newTopPad = kind === 'box' ? 32 : 34;
  const newBottomPad = kind === 'box' ? 32 : 20;

  if (parent.kind === 'central') {
    const rootGap = 22;
    const quadrantOffset = 125;
    if (quadrantSlot) {
      const direction: 1 | -1 = quadrantSlot === 'ne' || quadrantSlot === 'se' ? 1 : -1;
      const isTop = quadrantSlot === 'ne' || quadrantSlot === 'nw';
      const dist = kind === 'box' ? 245 : 215;
      const sameQuadrantSiblings = parent.childrenIds
        .map((cid) => doc.nodes[cid])
        .filter((c): c is MindNode => {
          if (!c) return false;
          const slot =
            c.geometry.quadrantSlot ?? resolveCartesianQuadrant(c.geometry, parent.geometry);
          return slot === quadrantSlot;
        });

      if (sameQuadrantSiblings.length === 0) {
        return {
          x: parent.geometry.x + direction * dist,
          y: parent.geometry.y + (isTop ? -quadrantOffset : quadrantOffset),
        };
      }
      const bounds = sameQuadrantSiblings.map((s) => measureVisibleSubtreeBoundsY(doc, s.id));
      if (isTop) {
        const minTopY = Math.min(...bounds.map((b) => b.minY));
        return {
          x: parent.geometry.x + direction * dist,
          y: Math.min(parent.geometry.y - 60, Math.round(minTopY - rootGap - newBottomPad)),
        };
      }
      const maxBottomY = Math.max(...bounds.map((b) => b.maxY));
      return {
        x: parent.geometry.x + direction * dist,
        y: Math.max(parent.geometry.y + 60, Math.round(maxBottomY + rootGap + newTopPad)),
      };
    }

    let rightCount = 0;
    let leftCount = 0;
    for (const cid of parent.childrenIds) {
      const c = doc.nodes[cid];
      if (!c) continue;
      if (c.geometry.x >= parent.geometry.x) rightCount += 1;
      else leftCount += 1;
    }
    const direction: 1 | -1 = rightCount <= leftCount ? 1 : -1;
    const sameSideSiblings = parent.childrenIds
      .map((cid) => doc.nodes[cid])
      .filter(
        (c): c is MindNode =>
          Boolean(c) &&
          (direction === 1 ? c!.geometry.x >= parent.geometry.x : c!.geometry.x < parent.geometry.x),
      );

    const dist = kind === 'box' ? 240 : 206;
    if (sameSideSiblings.length === 0) {
      return { x: parent.geometry.x + direction * dist, y: parent.geometry.y };
    }
    const bounds = sameSideSiblings.map((s) => measureVisibleSubtreeBoundsY(doc, s.id));
    const minTopY = Math.min(...bounds.map((b) => b.minY));
    const maxBottomY = Math.max(...bounds.map((b) => b.maxY));
    const candAboveY = Math.round(minTopY - rootGap - newBottomPad);
    const candBelowY = Math.round(maxBottomY + rootGap + newTopPad);
    // Если все ветви на этой стороне уходят вверх или вниз, занимаем свободную
    // четверть. Одного зазора между кончиками недостаточно для разведения дуг у центра.
    const rootY = parent.geometry.y;
    const x = parent.geometry.x + direction * dist;
    if (sameSideSiblings.every((s) => s.geometry.y <= rootY)) {
      return { x, y: Math.max(rootY + quadrantOffset, candBelowY) };
    }
    if (sameSideSiblings.every((s) => s.geometry.y >= rootY)) {
      return { x, y: Math.min(rootY - quadrantOffset, candAboveY) };
    }
    const distAbove = Math.abs(candAboveY - parent.geometry.y);
    const distBelow = Math.abs(candBelowY - parent.geometry.y);
    return { x, y: distBelow <= distAbove ? candBelowY : candAboveY };
  }

  const dist = kind === 'box' ? 195 : 148;
  const existingChildren = parent.childrenIds
    .map((cid) => doc.nodes[cid])
    .filter((c): c is MindNode => Boolean(c));

  if (hasExplicitGrowthAngle(parent.geometry.growthAngle)) {
    const angle = parent.geometry.growthAngle;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const latAxis: Point = { x: -uy, y: ux };
    const grandParent = parent.parentId ? doc.nodes[parent.parentId] : undefined;
    const anchor = getOutwardGizmoAnchor(parent, grandParent);

    if (existingChildren.length === 0) {
      return {
        x: Math.round(anchor.x + ux * dist),
        y: Math.round(anchor.y + uy * dist),
      };
    }

    const branchGap = 14;
    const bounds = existingChildren.map((c) =>
      measureVisibleSubtreeLateralBounds(doc, c.id, anchor, latAxis),
    );
    const minLat = Math.min(...bounds.map((b) => b.minLat));
    const maxLat = Math.max(...bounds.map((b) => b.maxLat));
    const candNeg = minLat - branchGap - newBottomPad;
    const candPos = maxLat + branchGap + newTopPad;
    const chosenLat = Math.abs(candPos) <= Math.abs(candNeg) ? candPos : candNeg;
    return {
      x: Math.round(anchor.x + ux * dist + latAxis.x * chosenLat),
      y: Math.round(anchor.y + uy * dist + latAxis.y * chosenLat),
    };
  }

  const direction: 1 | -1 = getNodeExitDirection(doc, parentId);

  const anchorX =
    parent.kind === 'box'
      ? parent.geometry.x + direction * ((parent.geometry.width ?? 164) / 2)
      : parent.geometry.x;

  if (existingChildren.length === 0) {
    return { x: anchorX + direction * dist, y: parent.geometry.y };
  }
  const branchGap = 14;
  const bounds = existingChildren.map((c) => measureVisibleSubtreeBoundsY(doc, c.id));
  const minTopY = Math.min(...bounds.map((b) => b.minY));
  const maxBottomY = Math.max(...bounds.map((b) => b.maxY));
  const candAboveY = Math.round(minTopY - branchGap - newBottomPad);
  const candBelowY = Math.round(maxBottomY + branchGap + newTopPad);
  const distAbove = Math.abs(candAboveY - parent.geometry.y);
  const distBelow = Math.abs(candBelowY - parent.geometry.y);
  return {
    x: anchorX + direction * dist,
    y: distBelow <= distAbove ? candBelowY : candAboveY,
  };
}

/**
 * Симметрично центрирует веер простых незакреплённых листовых под-веток вокруг оси родителя,
 * чтобы при последовательном наборе (Tab / Enter) поддерево раскрывалось равномерно, а не свисало в одну сторону.
 */
export function rebalanceSimpleLeafSiblingsFan(doc: MapDocument, parentId: string): void {
  const parent = doc.nodes[parentId];
  if (!parent || parent.kind === 'central') return;
  const children = parent.childrenIds
    .map((cid) => doc.nodes[cid])
    .filter((c): c is MindNode => Boolean(c));
  if (children.length < 2) return;

  // Перебалансируем только простые листовые сиблинги без ручного закрепления, блокировок и собственных поддеревьев
  const allSimpleLeaves = children.every(
    (c) => !c.pinned && !c.locked && c.childrenIds.length === 0 && !c.geometry.controlPoints,
  );
  if (!allSimpleLeaves) return;

  const hasBoxes = children.some((c) => c.kind === 'box');

  if (isNonHorizontalGrowthAngle(parent.geometry.growthAngle)) {
    const angle = parent.geometry.growthAngle!;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const vx = -uy;
    const vy = ux;
    const grandParent = parent.parentId ? doc.nodes[parent.parentId] : undefined;
    const anchor = getOutwardGizmoAnchor(parent, grandParent);
    const orderedRotIds = resolveSiblingOrderForLayout(
      doc,
      children.map((c) => c.id),
      parent.childrenIds,
      (cid) => {
        const n = doc.nodes[cid];
        return n ? (n.geometry.x - anchor.x) * vx + (n.geometry.y - anchor.y) * vy : 0;
      },
    );
    const orderedChildren = orderedRotIds
      .map((cid) => doc.nodes[cid])
      .filter((c): c is MindNode => Boolean(c));
    const step = hasBoxes ? 96 : 62;
    const totalSpan = (orderedChildren.length - 1) * step;
    const startLat = -totalSpan / 2;

    for (let i = 0; i < orderedChildren.length; i++) {
      const child = orderedChildren[i]!;
      const relX = child.geometry.x - anchor.x;
      const relY = child.geometry.y - anchor.y;
      const along = Math.max(child.kind === 'box' ? 160 : 120, relX * ux + relY * uy);
      const lat = startLat + i * step;
      child.geometry.x = Math.round(anchor.x + ux * along + vx * lat);
      child.geometry.y = Math.round(anchor.y + uy * along + vy * lat);
      if (child.kind === 'organic' && !doc.meta.sourceImxVersion) {
        adjustOrganicBranchLengthForText(doc, child.id);
      }
    }
    return;
  }

  const orderedHorizIds = resolveSiblingOrderForLayout(
    doc,
    children.map((c) => c.id),
    parent.childrenIds,
    (cid) => doc.nodes[cid]?.geometry.y ?? 0,
  );
  const orderedChildren = orderedHorizIds
    .map((cid) => doc.nodes[cid])
    .filter((c): c is MindNode => Boolean(c));

  const maxLeafHeight = Math.max(
    ...orderedChildren.map((c) => computeNodeVerticalBounds(doc, c).height),
  );
  const step = Math.max(hasBoxes ? 68 : 54, Math.ceil(maxLeafHeight + 14));
  const totalSpan = (orderedChildren.length - 1) * step;
  const startY = parent.geometry.y - totalSpan / 2;

  for (let i = 0; i < orderedChildren.length; i++) {
    const child = orderedChildren[i]!;
    child.geometry.y = Math.round(startY + i * step);
    if (child.kind === 'organic' && !doc.meta.sourceImxVersion) {
      adjustOrganicBranchLengthForText(doc, child.id);
    }
  }
}

export type SiblingReorderMode =
  | 'rotate-cw'
  | 'rotate-ccw'
  | 'sort-cw'
  | 'sort-ccw'
  | 'sort-created-cw'
  | 'sort-created-ccw';

/**
 * При вторичном ручном перемещении ветви `movedNodeId` (или её переподвешивании через Alt+Drag)
 * вычисляет нового соседа по 2D-близости кончика/листа ветви (`geometry.x, geometry.y`) к кончикам
 * прямых сиблингов в том же полушарии/кроне и обновляет логический порядок в `parent.childrenIds`.
 *
 * Чисто горизонтальное удлинение/укорочение ветви (`|Δv| < 16px` без пересечения соседей и смены полушария)
 * не меняет порядок сиблингов, если не передан флаг `force: true`.
 */
export function reorderMovedSiblingByLeafNeighborInPlace(
  doc: MapDocument,
  movedNodeId: string,
  startPos: Point,
  options?: { force?: boolean; referencePos?: Point },
): boolean {
  const movedNode = doc.nodes[movedNodeId];
  if (!movedNode || movedNode.locked || !movedNode.parentId) return false;
  const parent = doc.nodes[movedNode.parentId];
  if (!parent || parent.childrenIds.length < 2) return false;

  const targetPos: Point = options?.referencePos ?? movedNode.geometry;
  const origin: Point = { x: parent.geometry.x, y: parent.geometry.y };
  let vAxis: Point;
  let sameGroupSiblingIds: string[];
  let sideChanged = false;

  if (parent.kind === 'central') {
    vAxis = { x: 0, y: 1 };
    const startSide: 1 | -1 = startPos.x < origin.x - 1 ? -1 : 1;
    const endSide: 1 | -1 = targetPos.x < origin.x - 1 ? -1 : 1;
    if (movedNode.geometry.quadrantSlot !== undefined) {
      const startSlot = resolveCartesianQuadrant(startPos, origin);
      const endSlot = movedNode.geometry.quadrantSlot;
      sideChanged = startSlot !== endSlot;
      sameGroupSiblingIds = parent.childrenIds.filter((cid) => {
        if (cid === movedNodeId) return false;
        const sib = doc.nodes[cid];
        if (!sib) return false;
        const slot = sib.geometry.quadrantSlot ?? resolveCartesianQuadrant(sib.geometry, origin);
        return slot === endSlot;
      });
    } else {
      sideChanged = startSide !== endSide;
      sameGroupSiblingIds = parent.childrenIds.filter((cid) => {
        if (cid === movedNodeId) return false;
        const sib = doc.nodes[cid];
        if (!sib) return false;
        const sibSide: 1 | -1 = sib.geometry.x < origin.x - 1 ? -1 : 1;
        return sibSide === endSide;
      });
    }
  } else {
    const flowAngle = hasExplicitGrowthAngle(parent.geometry.growthAngle)
      ? normalizeAngleRad(parent.geometry.growthAngle)
      : getNaturalNodeGrowthAngle(doc, parent.id);
    vAxis = canonicalLateralAxis(flowAngle);
    sameGroupSiblingIds = parent.childrenIds.filter(
      (cid) => cid !== movedNodeId && Boolean(doc.nodes[cid]),
    );
  }

  if (sameGroupSiblingIds.length === 0) return false;

  const latOf = (pt: Point) => (pt.x - origin.x) * vAxis.x + (pt.y - origin.y) * vAxis.y;
  const startLat = latOf(startPos);
  const endLat = latOf(targetPos);
  const deltaLat = Math.abs(endLat - startLat);

  const candidates = sameGroupSiblingIds
    .map((id) => {
      const n = doc.nodes[id]!;
      const lat = latOf(n.geometry);
      const dist = Math.hypot(targetPos.x - n.geometry.x, targetPos.y - n.geometry.y);
      return { id, lat, dist };
    });

  const crossedAnySibling = candidates.some(
    (c) => (startLat - c.lat) * (endLat - c.lat) <= 0 && Math.abs(endLat - startLat) > 1,
  );

  if (!options?.force && !sideChanged && !crossedAnySibling && deltaLat < 16) {
    return false;
  }

  // Находим крайние сиблинги по поперечной оси и ближайшего соседа по 2D-расстоянию между кончиками (листьями)
  let topSib = candidates[0]!;
  let bottomSib = candidates[0]!;
  let nearestSib = candidates[0]!;

  for (const cand of candidates) {
    if (cand.lat < topSib.lat) topSib = cand;
    if (cand.lat > bottomSib.lat) bottomSib = cand;
    if (
      cand.dist < nearestSib.dist - 0.5 ||
      (Math.abs(cand.dist - nearestSib.dist) <= 0.5 &&
        Math.abs(endLat - cand.lat) < Math.abs(endLat - nearestSib.lat))
    ) {
      nearestSib = cand;
    }
  }

  let anchorId: string;
  let placement: 'before' | 'after';
  if (endLat < topSib.lat - 4) {
    anchorId = topSib.id;
    placement = 'before';
  } else if (endLat > bottomSib.lat + 4) {
    anchorId = bottomSib.id;
    placement = 'after';
  } else {
    anchorId = nearestSib.id;
    placement = endLat < nearestSib.lat ? 'before' : 'after';
  }

  const prevIdx = parent.childrenIds.indexOf(movedNodeId);
  if (prevIdx === -1) return false;

  const withoutMoved = parent.childrenIds.filter((id) => id !== movedNodeId);
  const anchorIdx = withoutMoved.indexOf(anchorId);
  if (anchorIdx === -1) return false;

  const insertIdx = placement === 'before' ? anchorIdx : anchorIdx + 1;
  withoutMoved.splice(insertIdx, 0, movedNodeId);

  const changed = withoutMoved.some((id, i) => parent.childrenIds[i] !== id);
  if (!changed) return false;

  parent.childrenIds = withoutMoved;
  return true;
}

const NATURAL_NODE_COLLATOR = new Intl.Collator(['ru', 'en'], {
  numeric: true,
  sensitivity: 'base',
});

export interface ReorderableSiblingGroup {
  parentId: string | null;
  siblingIds: string[];
}

/**
 * Группирует выделенные разблокированные узлы по общему родителю и возвращает группы,
 * в которых выбрано минимум 2 одноранговых узла/ветви.
 */
export function getReorderableSiblingGroups(
  doc: MapDocument,
  nodeIds: string[],
): ReorderableSiblingGroup[] {
  const uniqueIds = Array.from(new Set(nodeIds));
  const byParent = new Map<string | null, string[]>();

  const rootSet = new Set(doc.rootIds);
  for (const id of uniqueIds) {
    const node = doc.nodes[id];
    if (!node || node.locked) continue;
    const pKey = node.parentId ?? null;
    if (pKey === null && !rootSet.has(id)) continue;
    if (pKey !== null && !doc.nodes[pKey]) continue;
    const bucket = byParent.get(pKey);
    if (bucket) {
      bucket.push(id);
    } else {
      byParent.set(pKey, [id]);
    }
  }

  const groups: ReorderableSiblingGroup[] = [];
  for (const [parentId, siblingIds] of byParent.entries()) {
    if (siblingIds.length >= 2) {
      groups.push({ parentId, siblingIds });
    }
  }
  return groups;
}

export function canReorderSiblingNodes(doc: MapDocument, nodeIds: string[]): boolean {
  return getReorderableSiblingGroups(doc, nodeIds).length > 0;
}

function measureVisibleSubtreeExtentY(
  doc: MapDocument,
  rootId: string,
): { topRel: number; bottomRel: number; height: number } {
  const root = doc.nodes[rootId];
  if (!root) return { topRel: -24, bottomRel: 24, height: 48 };
  const baseY = root.geometry.y;
  let minY = baseY - computeNodeOwnHeight(doc, root) * 0.5;
  let maxY = baseY + computeNodeOwnHeight(doc, root) * 0.5;

  const walk = (nid: string) => {
    const n = doc.nodes[nid];
    if (!n) return;
    const halfH = computeNodeOwnHeight(doc, n) * 0.5;
    minY = Math.min(minY, n.geometry.y - halfH);
    maxY = Math.max(maxY, n.geometry.y + halfH);
    if (n.collapsed) return;
    for (const cid of n.childrenIds) {
      walk(cid);
    }
  };
  walk(rootId);

  return {
    topRel: minY - baseY,
    bottomRel: maxY - baseY,
    height: Math.max(36, maxY - minY),
  };
}

/**
 * Переупорядочивает одноранговые выделенные ветви вокруг их общего родителя:
 * - 'rotate-cw'  — циклический сдвиг на 1 позицию по часовой стрелке (↻)
 * - 'rotate-ccw' — циклический сдвиг на 1 позицию против часовой стрелки (↺)
 * - 'sort-cw'    — естественная сортировка (1→9, А→Я, A→Z) по часовой стрелке (↻)
 * - 'sort-ccw'   — естественная сортировка (1→9, А→Я, A→Z) против часовой стрелки (↺)
 *
 * Синхронно обновляет как 2D-позиции ветвей с их поддеревьями (включая зеркалирование при переходе
 * между левым и правым полушариями и защиту от наложения высоких поддеревьев), так и порядок в parent.childrenIds.
 */
export function reorderSiblingNodesInPlace(
  doc: MapDocument,
  nodeIds: string[],
  mode: SiblingReorderMode,
): boolean {
  const groups = getReorderableSiblingGroups(doc, nodeIds);
  if (groups.length === 0) return false;

  let anyChanged = false;
  const isRadialMode = doc.settings.viewMode === 'radial';

  for (const group of groups) {
    const parent = group.parentId ? doc.nodes[group.parentId] : undefined;
    const childrenArray = parent ? parent.childrenIds : doc.rootIds;
    const siblings = group.siblingIds
      .map((id) => doc.nodes[id])
      .filter((n): n is MindNode => Boolean(n && !n.locked));
    if (siblings.length < 2) continue;

    const pivot: Point = parent
      ? { x: parent.geometry.x, y: parent.geometry.y }
      : {
          x: siblings.reduce((acc, n) => acc + n.geometry.x, 0) / siblings.length,
          y: siblings.reduce((acc, n) => acc + n.geometry.y, 0) / siblings.length,
        };

    const resolveSide = (n: MindNode): 1 | -1 => {
      const dx = n.geometry.x - pivot.x;
      if (dx > 0.5) return 1;
      if (dx < -0.5) return -1;
      return group.parentId ? getNodeExitDirection(doc, n.id) : 1;
    };

    const treeIndexOf = (id: string) => {
      const idx = childrenArray.indexOf(id);
      return idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
    };

    // Текущий порядок одноранговых ветвей по часовой стрелке (от 12 часов):
    // правое полушарие сверху вниз (12 -> 3 -> 6 ч), затем левое полушарие снизу вверх (6 -> 9 -> 12 ч)
    let cwCurrentNodes: MindNode[];
    if (isRadialMode) {
      cwCurrentNodes = [...siblings].sort((a, b) => treeIndexOf(a.id) - treeIndexOf(b.id));
    } else {
      const rightSide = siblings
        .filter((n) => resolveSide(n) === 1)
        .sort((a, b) => {
          const dy = a.geometry.y - b.geometry.y;
          return Math.abs(dy) > 1 ? dy : treeIndexOf(a.id) - treeIndexOf(b.id);
        });
      const leftSide = siblings
        .filter((n) => resolveSide(n) === -1)
        .sort((a, b) => {
          const dy = b.geometry.y - a.geometry.y;
          return Math.abs(dy) > 1 ? dy : treeIndexOf(a.id) - treeIndexOf(b.id);
        });
      cwCurrentNodes = [...rightSide, ...leftSide];
    }

    const k = cwCurrentNodes.length;
    const cwSlots = cwCurrentNodes.map((n) => ({
      side: resolveSide(n),
      x: n.geometry.x,
      y: n.geometry.y,
      quadrantSlot: n.geometry.quadrantSlot,
    }));

    let nextCwNodes: MindNode[];
    if (mode === 'rotate-cw') {
      nextCwNodes = [cwCurrentNodes[k - 1]!, ...cwCurrentNodes.slice(0, k - 1)];
    } else if (mode === 'rotate-ccw') {
      nextCwNodes = [...cwCurrentNodes.slice(1), cwCurrentNodes[0]!];
    } else if (mode === 'sort-created-cw' || mode === 'sort-created-ccw') {
      const currentOrderIndex = new Map(cwCurrentNodes.map((n, idx) => [n.id, idx]));
      const sorted = [...cwCurrentNodes].sort((a, b) => {
        // Старые узлы без createdAt считаем созданными раньше новых, с fallback на исходный индекс в childrenIds
        const ta = typeof a.createdAt === 'number' ? a.createdAt : Number.NEGATIVE_INFINITY;
        const tb = typeof b.createdAt === 'number' ? b.createdAt : Number.NEGATIVE_INFINITY;
        if (ta !== tb) return ta - tb;
        const idxA = treeIndexOf(a.id);
        const idxB = treeIndexOf(b.id);
        if (idxA !== idxB) return idxA - idxB;
        return (currentOrderIndex.get(a.id) ?? 0) - (currentOrderIndex.get(b.id) ?? 0);
      });
      nextCwNodes = mode === 'sort-created-cw' ? sorted : sorted.reverse();
    } else {
      const currentOrderIndex = new Map(cwCurrentNodes.map((n, idx) => [n.id, idx]));
      const sorted = [...cwCurrentNodes].sort((a, b) => {
        const cmp = NATURAL_NODE_COLLATOR.compare(a.text.trim(), b.text.trim());
        if (cmp !== 0) return cmp;
        return (currentOrderIndex.get(a.id) ?? 0) - (currentOrderIndex.get(b.id) ?? 0);
      });
      nextCwNodes = mode === 'sort-cw' ? sorted : sorted.reverse();
    }

    // Проверяем, изменился ли порядок в слотах или в массиве childrenIds
    const selectedSet = new Set(cwCurrentNodes.map((n) => n.id));
    const occupiedIndices: number[] = [];
    for (let idx = 0; idx < childrenArray.length; idx++) {
      if (selectedSet.has(childrenArray[idx]!)) {
        occupiedIndices.push(idx);
      }
    }

    // В левом полушарии (когда все выделенные сиблинги строго слева) часовой обход идёт снизу вверх,
    // а логический порядок в parent.childrenIds хранится сверху вниз для согласованности с автовыравниванием.
    const isPureLeftSideGroup = !isRadialMode && cwSlots.every((s) => s.side === -1);
    const nextTreeNodes = isPureLeftSideGroup ? [...nextCwNodes].reverse() : nextCwNodes;

    const sameSlotAssignment = nextCwNodes.every((n, i) => n.id === cwCurrentNodes[i]!.id);
    const sameTreeOrder = occupiedIndices.every(
      (arrIdx, i) => childrenArray[arrIdx] === nextTreeNodes[i]?.id,
    );
    if (sameSlotAssignment && sameTreeOrder) {
      continue;
    }
    anyChanged = true;

    // Рассчитываем целевые Y по каждому полушарию с учётом высот развёрнутых поддеревьев, чтобы исключить наложение
    const targetSlotY = cwSlots.map((s) => s.y);
    const extentsById = new Map(
      cwCurrentNodes.map((n) => [n.id, measureVisibleSubtreeExtentY(doc, n.id)]),
    );

    for (const side of [1, -1] as const) {
      const sideSlotIndices = cwSlots
        .map((s, idx) => ({ s, idx }))
        .filter((item) => item.s.side === side)
        .sort((a, b) => a.s.y - b.s.y)
        .map((item) => item.idx);

      if (sideSlotIndices.length < 2) continue;

      const anyExpandedSubtree = sideSlotIndices.some((slotIdx) => {
        const assigned = nextCwNodes[slotIdx]!;
        return assigned.childrenIds.length > 0 && !assigned.collapsed;
      });
      if (!anyExpandedSubtree) continue;

      const firstOrigNode = cwCurrentNodes[sideSlotIndices[0]!]!;
      const lastOrigNode = cwCurrentNodes[sideSlotIndices[sideSlotIndices.length - 1]!]!;
      const origBandTop =
        firstOrigNode.geometry.y + (extentsById.get(firstOrigNode.id)?.topRel ?? -24);
      const origBandBottom =
        lastOrigNode.geometry.y + (extentsById.get(lastOrigNode.id)?.bottomRel ?? 24);
      const origBandCenterY = (origBandTop + origBandBottom) * 0.5;

      const origHeightsSum = sideSlotIndices.reduce(
        (acc, idx) => acc + (extentsById.get(cwCurrentNodes[idx]!.id)?.height ?? 48),
        0,
      );
      const avgGap = Math.max(
        18,
        ((origBandBottom - origBandTop) - origHeightsSum) / Math.max(1, sideSlotIndices.length - 1),
      );

      const newHeightsSum = sideSlotIndices.reduce(
        (acc, idx) => acc + (extentsById.get(nextCwNodes[idx]!.id)?.height ?? 48),
        0,
      );
      const totalNewBandH = newHeightsSum + avgGap * (sideSlotIndices.length - 1);
      let cursorTop = origBandCenterY - totalNewBandH * 0.5;

      for (const slotIdx of sideSlotIndices) {
        const assigned = nextCwNodes[slotIdx]!;
        const ext = extentsById.get(assigned.id) ?? { topRel: -24, bottomRel: 24, height: 48 };
        targetSlotY[slotIdx] = Math.round(cursorTop - ext.topRel);
        cursorTop += ext.height + avgGap;
      }
    }

    // Снимаем исходные координаты и списки потомков до мутации
    const snapshots = nextCwNodes.map((node, slotIdx) => ({
      node,
      slot: cwSlots[slotIdx]!,
      nextY: targetSlotY[slotIdx]!,
      oldX: node.geometry.x,
      oldY: node.geometry.y,
      oldSide: resolveSide(node),
      descendantIds: getSubtreeIds(doc, node.id, false),
    }));

    for (const snap of snapshots) {
      const { node, slot, nextY, oldX, oldY, oldSide, descendantIds } = snap;
      const ownSpanX = Math.max(40, Math.abs(oldX - pivot.x));
      const nextX = group.parentId ? pivot.x + slot.side * ownSpanX : slot.x;
      const dx = nextX - oldX;
      const dy = nextY - oldY;

      node.geometry.x = nextX;
      node.geometry.y = nextY;

      if (
        parent?.kind === 'central' &&
        (node.geometry.quadrantSlot !== undefined || slot.quadrantSlot !== undefined)
      ) {
        node.geometry.quadrantSlot =
          slot.quadrantSlot ?? resolveCartesianQuadrant({ x: nextX, y: nextY }, pivot);
      }

      for (const cid of descendantIds) {
        const desc = doc.nodes[cid];
        if (desc && !desc.locked) {
          desc.geometry.x += dx;
          desc.geometry.y += dy;
        }
      }

      if (group.parentId && slot.side !== oldSide) {
        mirrorNodeOwnAttachmentsAndCurve(node);
        alignSubtreeToExitDirection(doc, node.id);
      }
    }

    // Синхронизируем порядок в parent.childrenIds / doc.rootIds
    for (let i = 0; i < occupiedIndices.length && i < nextTreeNodes.length; i++) {
      childrenArray[occupiedIndices[i]!] = nextTreeNodes[i]!.id;
    }
  }

  return anyChanged;
}
