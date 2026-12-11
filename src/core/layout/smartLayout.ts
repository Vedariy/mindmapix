import { getNodeExitDirection, mirrorNodeOwnAttachmentsAndCurve } from '../geometry/bezier';
import {
  computeBoxDimensions,
  computeCentralDimensions,
  computeSpeedPillMetrics,
  estimateTextWidth,
} from '../geometry/textLayout';
import { getFreeRootIds, getSubtreeIds, isInFreeSubtree } from '../model/document';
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
  if (node.collapsed || node.childrenIds.length === 0) {
    return ownHeight;
  }

  let sum = 0;
  for (let i = 0; i < node.childrenIds.length; i++) {
    sum += computeSubtreeHeight(doc, node.childrenIds[i]!, verticalGap);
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

function sortNodeIdsByVisualY(doc: MapDocument, ids: string[], referenceOrder: string[]): string[] {
  if (ids.length < 2) return [...ids];
  const indexMap = new Map(referenceOrder.map((id, idx) => [id, idx]));
  const ys = ids.map((id) => doc.nodes[id]?.geometry.y ?? 0);
  const hasDistinctY = Math.max(...ys) - Math.min(...ys) > 2;
  if (!hasDistinctY) return [...ids];

  return [...ids].sort((a, b) => {
    const ay = doc.nodes[a]?.geometry.y ?? 0;
    const by = doc.nodes[b]?.geometry.y ?? 0;
    const dy = ay - by;
    if (Math.abs(dy) > 1.5) return dy;
    return (indexMap.get(a) ?? 0) - (indexMap.get(b) ?? 0);
  });
}

function layoutSubtreeSide(
  doc: MapDocument,
  nodeId: string,
  anchorX: number,
  centerY: number,
  direction: 1 | -1,
  depth: number,
  verticalGap: number,
): void {
  const node = doc.nodes[nodeId];
  if (!node) return;

  const oldX = node.geometry.x;
  const oldY = node.geometry.y;
  const oldDir: 1 | -1 = node.parentId ? getNodeExitDirection(doc, nodeId) : direction;

  const span = computeHorizontalSpan(doc, node, depth);
  let outboundX = anchorX + direction * span;

  if (!node.pinned && !node.locked) {
    if (node.kind === 'box') {
      const dims = computeBoxDimensions(node, doc);
      const leadLength = depth === 1 ? 145 : 92;
      const boxCenterX = Math.round(anchorX + direction * (leadLength + dims.width / 2));
      node.geometry.x = boxCenterX;
      node.geometry.y = Math.round(centerY);
      node.geometry.width = dims.width;
      node.geometry.height = dims.height;
      outboundX = boxCenterX + direction * (dims.width / 2);
    } else {
      node.geometry.x = Math.round(anchorX + direction * span);
      node.geometry.y = Math.round(centerY);
      outboundX = node.geometry.x;
    }
    node.geometry.controlPoints = undefined;
    if (oldDir !== direction) {
      mirrorNodeOwnAttachmentsAndCurve(node);
    }
  } else {
    const pinnedDir = getNodeExitDirection(doc, nodeId);
    if (node.kind === 'box') {
      const dims = computeBoxDimensions(node, doc);
      outboundX = node.geometry.x + pinnedDir * (dims.width / 2);
    } else {
      outboundX = node.geometry.x;
    }
    direction = pinnedDir;
  }

  if (node.collapsed || node.childrenIds.length === 0) {
    // Если поддерево свёрнуто (+N), переносим скрытых потомков синхронно вместе с родителем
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
      if (oldDir !== direction) {
        alignSubtreeToExitDirection(doc, nodeId);
      }
    }
    return;
  }

  const orderedChildren = sortNodeIdsByVisualY(doc, node.childrenIds, node.childrenIds);
  const childHeights = orderedChildren.map((cid) => computeSubtreeHeight(doc, cid, verticalGap));
  const totalChildrenHeight =
    childHeights.reduce((acc, h) => acc + h, 0) +
    Math.max(0, orderedChildren.length - 1) * verticalGap;

  let cursorY = node.geometry.y - totalChildrenHeight / 2;
  for (let i = 0; i < orderedChildren.length; i++) {
    const childId = orderedChildren[i]!;
    const h = childHeights[i]!;
    const childCenterY = cursorY + h / 2;
    layoutSubtreeSide(
      doc,
      childId,
      outboundX,
      childCenterY,
      direction,
      depth + 1,
      Math.max(16, verticalGap - 4),
    );
    cursorY += h + verticalGap;
  }

  if (orderedChildren.some((cid) => Boolean(doc.nodes[cid]?.pinned || doc.nodes[cid]?.locked))) {
    separateVerticalSiblingGroup(doc, orderedChildren, null, verticalGap);
  }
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
      for (const cid of n.childrenIds) {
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

    const hasQuadrantSlots = root.childrenIds.some(
      (cid) => doc.nodes[cid]?.geometry.quadrantSlot !== undefined,
    );

    if (hasQuadrantSlots) {
      const buckets: Record<QuadrantSlot, string[]> = {
        ne: [],
        se: [],
        sw: [],
        nw: [],
      };

      for (const childId of root.childrenIds) {
        const child = doc.nodes[childId];
        if (!child) continue;
        const slot =
          child.geometry.quadrantSlot ??
          resolveCartesianQuadrant(child.geometry, root.geometry);
        child.geometry.quadrantSlot = slot;
        buckets[slot].push(childId);
      }

      buckets.ne = sortNodeIdsByVisualY(doc, buckets.ne, root.childrenIds);
      buckets.se = sortNodeIdsByVisualY(doc, buckets.se, root.childrenIds);
      buckets.nw = sortNodeIdsByVisualY(doc, buckets.nw, root.childrenIds);
      buckets.sw = sortNodeIdsByVisualY(doc, buckets.sw, root.childrenIds);

      const quadrantAxisGap = Math.max(76, Math.round(rootDims.height * 0.34));
      const siblingGap = verticalGap + 12;

      const placeQuadrantColumn = (
        topIds: string[],
        bottomIds: string[],
        direction: 1 | -1,
      ) => {
        const rootEdgeX = root.geometry.x + direction * rootHalfSpanX;
        if (topIds.length > 0) {
          const topHeights = topIds.map((id) => computeSubtreeHeight(doc, id, verticalGap));
          const totalTopH =
            topHeights.reduce((acc, h) => acc + h, 0) +
            Math.max(0, topIds.length - 1) * siblingGap;
          let cursorY = root.geometry.y - quadrantAxisGap / 2 - totalTopH;
          for (let i = 0; i < topIds.length; i++) {
            const h = topHeights[i]!;
            layoutSubtreeSide(
              doc,
              topIds[i]!,
              rootEdgeX,
              cursorY + h / 2,
              direction,
              1,
              verticalGap,
            );
            cursorY += h + siblingGap;
          }
          if (topIds.some((cid) => Boolean(doc.nodes[cid]?.pinned || doc.nodes[cid]?.locked))) {
            separateVerticalSiblingGroup(doc, topIds, null, siblingGap, {
              maxBottom: root.geometry.y - 20,
            });
          }
        }

        if (bottomIds.length > 0) {
          const botHeights = bottomIds.map((id) => computeSubtreeHeight(doc, id, verticalGap));
          let cursorY = root.geometry.y + quadrantAxisGap / 2;
          for (let i = 0; i < bottomIds.length; i++) {
            const h = botHeights[i]!;
            layoutSubtreeSide(
              doc,
              bottomIds[i]!,
              rootEdgeX,
              cursorY + h / 2,
              direction,
              1,
              verticalGap,
            );
            cursorY += h + siblingGap;
          }
          if (bottomIds.some((cid) => Boolean(doc.nodes[cid]?.pinned || doc.nodes[cid]?.locked))) {
            separateVerticalSiblingGroup(doc, bottomIds, null, siblingGap, {
              minTop: root.geometry.y + 20,
            });
          }
        }
      };

      placeQuadrantColumn(buckets.ne, buckets.se, 1);
      placeQuadrantColumn(buckets.nw, buckets.sw, -1);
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

    for (const childId of root.childrenIds) {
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

    const placeHemisphere = (ids: string[], direction: 1 | -1) => {
      if (ids.length === 0) return;
      const rootEdgeX = root.geometry.x + direction * rootHalfSpanX;

      if (ids.length === 1) {
        const loneId = ids[0]!;
        const lone = doc.nodes[loneId];
        let targetCenterY = root.geometry.y;
        if (
          lone &&
          !lone.pinned &&
          !lone.locked &&
          (lone.childrenIds.length === 0 || lone.collapsed) &&
          doc.settings.viewMode !== 'speed'
        ) {
          const origOffsetY = lone.geometry.y - root.geometry.y;
          if (Math.abs(origOffsetY) >= 36) {
            // Сохраняем естественную органическую дугу одиночной ветки вместо плоского горизонтального «копья»
            const archOffset =
              Math.sign(origOffsetY) *
              Math.round(Math.min(54, Math.max(36, Math.abs(origOffsetY) * 0.32)));
            targetCenterY = root.geometry.y + archOffset;
          }
        }
        layoutSubtreeSide(doc, loneId, rootEdgeX, targetCenterY, direction, 1, verticalGap);
        return;
      }

      const heights = ids.map((id) => computeSubtreeHeight(doc, id, verticalGap));
      const siblingGap = verticalGap + 12;
      const totalH =
        heights.reduce((acc, h) => acc + h, 0) + Math.max(0, ids.length - 1) * siblingGap;
      let cursorY = root.geometry.y - totalH / 2;

      for (let i = 0; i < ids.length; i++) {
        const id = ids[i]!;
        const h = heights[i]!;
        const centerY = cursorY + h / 2;
        layoutSubtreeSide(doc, id, rootEdgeX, centerY, direction, 1, verticalGap);
        cursorY += h + siblingGap;
      }

      if (ids.some((cid) => Boolean(doc.nodes[cid]?.pinned || doc.nodes[cid]?.locked))) {
        separateVerticalSiblingGroup(doc, ids, null, siblingGap);
      }
    };

    placeHemisphere(sortedRightIds, 1);
    placeHemisphere(sortedLeftIds, -1);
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
          y: parent.geometry.y + (isTop ? -125 : 125),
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
    const distAbove = Math.abs(candAboveY - parent.geometry.y);
    const distBelow = Math.abs(candBelowY - parent.geometry.y);
    return {
      x: parent.geometry.x + direction * dist,
      y: distBelow <= distAbove ? candBelowY : candAboveY,
    };
  }

  const direction: 1 | -1 = getNodeExitDirection(doc, parentId);

  const anchorX =
    parent.kind === 'box'
      ? parent.geometry.x + direction * ((parent.geometry.width ?? 164) / 2)
      : parent.geometry.x;

  const dist = kind === 'box' ? 195 : 148;
  const existingChildren = parent.childrenIds
    .map((cid) => doc.nodes[cid])
    .filter((c): c is MindNode => Boolean(c));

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
 * Симметрично центрирует веер простых незакреплённых листовых под-веток вокруг Y родителя,
 * чтобы при последовательном наборе (Tab / Enter) поддерево раскрывалось равномерно вверх и вниз, а не свисало вниз.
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
  const maxLeafHeight = Math.max(...children.map((c) => computeNodeVerticalBounds(doc, c).height));
  const step = Math.max(hasBoxes ? 68 : 54, Math.ceil(maxLeafHeight + 14));
  const totalSpan = (children.length - 1) * step;
  const startY = parent.geometry.y - totalSpan / 2;

  for (let i = 0; i < children.length; i++) {
    children[i]!.geometry.y = Math.round(startY + i * step);
  }
}

export type SiblingReorderMode = 'rotate-cw' | 'rotate-ccw' | 'sort-cw' | 'sort-ccw';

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

    const sameSlotAssignment = nextCwNodes.every((n, i) => n.id === cwCurrentNodes[i]!.id);
    const sameTreeOrder = occupiedIndices.every(
      (arrIdx, i) => childrenArray[arrIdx] === nextCwNodes[i]?.id,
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

    // Синхронизируем порядок в parent.childrenIds / doc.rootIds строго по часовой стрелке
    for (let i = 0; i < occupiedIndices.length && i < nextCwNodes.length; i++) {
      childrenArray[occupiedIndices[i]!] = nextCwNodes[i]!.id;
    }
  }

  return anyChanged;
}
