import { getNodeExitDirection, mirrorNodeOwnAttachmentsAndCurve } from '../geometry/bezier';
import { computeBoxDimensions, estimateTextWidth } from '../geometry/textLayout';
import { getSubtreeIds } from '../model/document';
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

function computeNodeOwnHeight(node: MindNode): number {
  if (node.kind === 'box') {
    return computeBoxDimensions(node).height + 16;
  }
  return Math.max(46, node.style.fontSize * 2.1);
}

function computeSubtreeHeight(doc: MapDocument, nodeId: string, verticalGap = 24): number {
  const node = doc.nodes[nodeId];
  if (!node) return 48;
  const ownHeight = computeNodeOwnHeight(node);
  if (node.collapsed || node.childrenIds.length === 0) {
    return ownHeight;
  }

  let sum = 0;
  for (let i = 0; i < node.childrenIds.length; i++) {
    sum += computeSubtreeHeight(doc, node.childrenIds[i]!, verticalGap);
    if (i > 0) sum += verticalGap;
  }
  return Math.max(ownHeight, sum);
}

function computeHorizontalSpan(node: MindNode, depth: number): number {
  if (node.kind === 'box') {
    const dims = computeBoxDimensions(node);
    return (depth === 1 ? 150 : 95) + dims.width * 0.5;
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

  const span = computeHorizontalSpan(node, depth);
  let outboundX = anchorX + direction * span;

  if (!node.pinned && !node.locked) {
    if (node.kind === 'box') {
      const dims = computeBoxDimensions(node);
      const leadLength = depth === 1 ? 145 : 92;
      const boxCenterX = anchorX + direction * (leadLength + dims.width / 2);
      node.geometry.x = boxCenterX;
      node.geometry.y = centerY;
      node.geometry.width = dims.width;
      node.geometry.height = dims.height;
      outboundX = boxCenterX + direction * (dims.width / 2);
    } else {
      node.geometry.x = anchorX + direction * span;
      node.geometry.y = centerY;
      outboundX = node.geometry.x;
    }
    node.geometry.controlPoints = undefined;
  } else {
    const pinnedDir = getNodeExitDirection(doc, nodeId);
    if (node.kind === 'box') {
      const dims = computeBoxDimensions(node);
      outboundX = node.geometry.x + pinnedDir * (dims.width / 2);
    } else {
      outboundX = node.geometry.x;
    }
    direction = pinnedDir;
  }

  if (node.collapsed || node.childrenIds.length === 0) {
    return;
  }

  const childHeights = node.childrenIds.map((cid) => computeSubtreeHeight(doc, cid, verticalGap));
  const totalChildrenHeight =
    childHeights.reduce((acc, h) => acc + h, 0) +
    Math.max(0, node.childrenIds.length - 1) * verticalGap;

  let cursorY = node.geometry.y - totalChildrenHeight / 2;
  for (let i = 0; i < node.childrenIds.length; i++) {
    const childId = node.childrenIds[i]!;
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
}

export function applySmartLayoutInPlace(doc: MapDocument): void {
  const verticalGap = 24;

  for (const rootId of doc.rootIds) {
    const root = doc.nodes[rootId];
    if (!root) continue;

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

      const quadrantAxisGap = 76;
      const siblingGap = verticalGap + 12;

      const placeQuadrantColumn = (
        topIds: string[],
        bottomIds: string[],
        direction: 1 | -1,
      ) => {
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
              root.geometry.x,
              cursorY + h / 2,
              direction,
              1,
              verticalGap,
            );
            cursorY += h + siblingGap;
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
              root.geometry.x,
              cursorY + h / 2,
              direction,
              1,
              verticalGap,
            );
            cursorY += h + siblingGap;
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

    for (const childId of root.childrenIds) {
      const child = doc.nodes[childId];
      if (!child) continue;
      const h = computeSubtreeHeight(doc, childId, verticalGap);

      // Если узел закреплён или заблокирован, оставляем его в полушарии его конечной касательной
      if (child.pinned || child.locked) {
        if (getNodeExitDirection(doc, childId) === 1) {
          rightIds.push(childId);
          rightHeight += h;
        } else {
          leftIds.push(childId);
          leftHeight += h;
        }
        continue;
      }

      if (rightHeight <= leftHeight) {
        rightIds.push(childId);
        rightHeight += h;
      } else {
        leftIds.push(childId);
        leftHeight += h;
      }
    }

    const placeHemisphere = (ids: string[], direction: 1 | -1) => {
      if (ids.length === 0) return;
      const heights = ids.map((id) => computeSubtreeHeight(doc, id, verticalGap));
      const totalH =
        heights.reduce((acc, h) => acc + h, 0) + Math.max(0, ids.length - 1) * (verticalGap + 12);
      const rootEdgeX =
        root.geometry.x + direction * Math.max(80, (root.geometry.width ?? 220) * 0.5 - 10);
      let cursorY = root.geometry.y - totalH / 2;

      for (let i = 0; i < ids.length; i++) {
        const id = ids[i]!;
        const h = heights[i]!;
        const centerY = cursorY + h / 2;
        layoutSubtreeSide(doc, id, rootEdgeX, centerY, direction, 1, verticalGap);
        cursorY += h + verticalGap + 12;
      }
    };

    placeHemisphere(rightIds, 1);
    placeHemisphere(leftIds, -1);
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

  if (parent.kind === 'central') {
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
      if (isTop) {
        const minY = Math.min(...sameQuadrantSiblings.map((s) => s.geometry.y));
        return {
          x: parent.geometry.x + direction * dist,
          y: Math.min(parent.geometry.y - 60, minY - 76),
        };
      }
      const maxY = Math.max(...sameQuadrantSiblings.map((s) => s.geometry.y));
      return {
        x: parent.geometry.x + direction * dist,
        y: Math.max(parent.geometry.y + 60, maxY + 76),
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

    const dist = kind === 'box' ? 240 : 210;
    if (sameSideSiblings.length === 0) {
      return { x: parent.geometry.x + direction * dist, y: parent.geometry.y - 24 };
    }
    const maxY = Math.max(...sameSideSiblings.map((s) => s.geometry.y));
    return {
      x: parent.geometry.x + direction * dist,
      y: maxY + 78,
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
  const maxY = Math.max(...existingChildren.map((c) => c.geometry.y));
  return {
    x: anchorX + direction * dist,
    y: maxY + 54,
  };
}
