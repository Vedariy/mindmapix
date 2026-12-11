// SPDX-License-Identifier: MIT

import { getVisibleNodeIds } from '../model/document';
import type { MapDocument } from '../model/types';
import { getReorderableSiblingGroups } from './smartLayout';

const NUMBERED_PREFIX_RE = /^\s*\d+[.)]\s+/;

export function isNumberedNodeText(text: string | undefined): boolean {
  return Boolean(text && NUMBERED_PREFIX_RE.test(text));
}

/**
 * Вычисляет глубину (ранг) узла в дереве от корня:
 * `0` — Центральная идея, `1` — главные ветви, `2` — под-ветви 2-го уровня и т.д.
 */
export function getNodeRankDepth(
  doc: Pick<MapDocument, 'nodes'>,
  nodeId: string,
): number {
  let depth = 0;
  let cur = doc.nodes[nodeId];
  const visited = new Set<string>();
  while (cur && cur.parentId && !visited.has(cur.id)) {
    visited.add(cur.id);
    const parent = doc.nodes[cur.parentId];
    if (!parent) break;
    depth += 1;
    cur = parent;
  }
  return depth;
}

/**
 * Группирует выделенные разблокированные узлы в одноранговые списки для нумерации (`>= 2` узлов в группе):
 * 1. Приоритетно — одноранговые сиблинги одного родителя (`parentId`), чтобы каждая семья нумеровалась `1..k`,
 *    а случайно попавший в рамку одиночный родитель не смешивался со своими детьми.
 * 2. Если общих сиблингов `>= 2` нет, проверяет наличие `>= 2` узлов на одной глубине дерева (`rankDepth`),
 *    например одноранговых пунктов одного уровня в разных ветвях/квадрантах.
 */
export function getNumberableRankGroups(
  doc: MapDocument,
  nodeIds: string[],
): string[][] {
  const siblingGroups = getReorderableSiblingGroups(doc, nodeIds);
  if (siblingGroups.length > 0) {
    return siblingGroups.map((g) => g.siblingIds);
  }

  const uniqueIds = Array.from(new Set(nodeIds));
  const byDepth = new Map<number, string[]>();
  for (const id of uniqueIds) {
    const node = doc.nodes[id];
    if (!node || node.locked) continue;
    const depth = getNodeRankDepth(doc, id);
    const bucket = byDepth.get(depth);
    if (bucket) {
      bucket.push(id);
    } else {
      byDepth.set(depth, [id]);
    }
  }

  const rankGroups: string[][] = [];
  for (const ids of byDepth.values()) {
    if (ids.length >= 2) {
      rankGroups.push(ids);
    }
  }
  return rankGroups;
}

/**
 * Есть ли среди выделенных разблокированных узлов уже пронумерованные (чтобы можно было снять нумерацию).
 */
export function canUnnumberNodesInSelection(
  doc: MapDocument,
  nodeIds: string[],
): boolean {
  for (const id of nodeIds) {
    const node = doc.nodes[id];
    if (node && !node.locked && isNumberedNodeText(node.text)) {
      return true;
    }
  }
  return false;
}

/**
 * Имеет ли смысл инструмент «Нумерация (1. 2. 3.)» для текущего выделения:
 * истинно только когда выделено больше 1 разблокированного узла в одном ранге
 * (либо когда выделен уже пронумерованный разблокированный узел для снятия нумерации).
 */
export function canNumberNodesInSelection(
  doc: MapDocument,
  nodeIds: string[],
): boolean {
  if (nodeIds.length === 0) return false;
  if (getNumberableRankGroups(doc, nodeIds).length > 0) {
    return true;
  }
  return canUnnumberNodesInSelection(doc, nodeIds);
}

/**
 * Возвращает верхнеуровневые ветви из выделения, к которым осмысленно применить/снять облачную границу:
 * облачная граница обводит поддерево ветки (`kind !== 'central'`), либо снимает уже существующее облако.
 */
export function getEligibleBoundaryTargetIds(
  doc: MapDocument,
  nodeIds: string[],
): string[] {
  const unique = Array.from(new Set(nodeIds)).filter((id) => {
    const n = doc.nodes[id];
    if (!n) return false;
    const hasExisting = Boolean(doc.boundaries?.some((b) => b.nodeId === id));
    return hasExisting || (n.kind !== 'central' && !n.locked);
  });
  if (unique.length <= 1) return unique;

  const selectedSet = new Set(unique);
  return unique.filter((id) => {
    const hasExisting = Boolean(doc.boundaries?.some((b) => b.nodeId === id));
    if (hasExisting) return true;
    let cur = doc.nodes[id];
    const visited = new Set<string>();
    while (cur && cur.parentId && !visited.has(cur.id)) {
      visited.add(cur.id);
      if (selectedSet.has(cur.parentId)) return false;
      cur = doc.nodes[cur.parentId];
    }
    return true;
  });
}

export function canToggleBoundaryOnSelection(
  doc: MapDocument,
  nodeIds: string[],
): boolean {
  return getEligibleBoundaryTargetIds(doc, nodeIds).length > 0;
}

/**
 * Закрепление позиции (`Pin`) имеет смысл, когда выбран хотя бы один разблокированный узел.
 */
export function canPinSelection(doc: MapDocument, nodeIds: string[]): boolean {
  return nodeIds.some((id) => {
    const n = doc.nodes[id];
    return Boolean(n && !n.locked);
  });
}

/**
 * Блокировка/разблокировка (`Lock`) имеет смысл, когда выделен хотя бы один узел.
 */
export function canLockSelection(doc: MapDocument, nodeIds: string[]): boolean {
  return nodeIds.some((id) => Boolean(doc.nodes[id]));
}

/**
 * Сворачивание/разворачивание ветки имеет смысл только если среди выделенных узлов есть родительские (`childrenIds.length > 0`).
 */
export function canToggleCollapseOnSelection(
  doc: MapDocument,
  nodeIds: string[],
): boolean {
  return nodeIds.some((id) => (doc.nodes[id]?.childrenIds.length ?? 0) > 0);
}

/**
 * Авто-выравнивание раскладки (`SmartLayout / Clean Up`) имеет смысл, когда на карте есть хотя бы одна
 * видимая незакреплённая и незаблокированная ветка.
 */
export function canCleanUpMapLayout(doc: MapDocument): boolean {
  const visibleIds = getVisibleNodeIds(doc);
  return visibleIds.some((id) => {
    const n = doc.nodes[id];
    return Boolean(n && n.kind !== 'central' && !n.pinned && !n.locked);
  });
}

export function hasAnyBranchesInMap(doc: MapDocument): boolean {
  return Object.values(doc.nodes).some((n) => n.parentId !== null);
}

export function hasAnyCollapsedSubtrees(doc: MapDocument): boolean {
  return Object.values(doc.nodes).some((n) => Boolean(n.collapsed && n.childrenIds.length > 0));
}

export function hasDepthBeyondLevel1(doc: MapDocument): boolean {
  return Object.values(doc.nodes).some(
    (n) => n.kind !== 'central' && n.childrenIds.length > 0,
  );
}
