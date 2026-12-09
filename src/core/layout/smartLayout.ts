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

    const dist = kind === 'box' ? 240 : 206;
    if (sameSideSiblings.length === 0) {
      return { x: parent.geometry.x + direction * dist, y: parent.geometry.y };
    }
    const minY = Math.min(...sameSideSiblings.map((s) => s.geometry.y));
    const maxY = Math.max(...sameSideSiblings.map((s) => s.geometry.y));
    const distAbove = Math.abs(minY - 76 - parent.geometry.y);
    const distBelow = Math.abs(maxY + 76 - parent.geometry.y);
    return {
      x: parent.geometry.x + direction * dist,
      y: distBelow <= distAbove ? maxY + 76 : minY - 76,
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
  const step = kind === 'box' ? 60 : 50;
  const minY = Math.min(...existingChildren.map((c) => c.geometry.y));
  const maxY = Math.max(...existingChildren.map((c) => c.geometry.y));
  const distAbove = Math.abs(minY - step - parent.geometry.y);
  const distBelow = Math.abs(maxY + step - parent.geometry.y);
  return {
    x: anchorX + direction * dist,
    y: distBelow <= distAbove ? maxY + step : minY - step,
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
  const step = hasBoxes ? 60 : 48;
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

  for (const id of uniqueIds) {
    const node = doc.nodes[id];
    if (!node || node.locked) continue;
    const pKey = node.parentId ?? null;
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
  let minY = baseY - computeNodeOwnHeight(root) * 0.5;
  let maxY = baseY + computeNodeOwnHeight(root) * 0.5;

  const walk = (nid: string) => {
    const n = doc.nodes[nid];
    if (!n) return;
    const halfH = computeNodeOwnHeight(n) * 0.5;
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
