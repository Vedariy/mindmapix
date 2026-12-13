// SPDX-License-Identifier: Apache-2.0

import { Store } from '@tanstack/store';
import {
  hasExplicitGrowthAngle,
  normalizeAngleRad,
} from '../../core/geometry/bezier';
import { isFreeRootNode } from '../../core/model/document';
import type { MapDocument, MindNode, Point } from '../../core/model/types';

export type CanopySnapKind = 'cardinal' | 'diagonal' | 'natural' | 'step15' | 'free';

export interface BranchRotationDragSession {
  nodeId: string;
  pivotWorld: Point;
  naturalAngleRad: number;
  startGrowthAngleRad: number;
  currentGrowthAngleRad: number;
  rawGrowthAngleRad: number;
  cursorWorld: Point;
  snapped: boolean;
  snapKind: CanopySnapKind;
  moved: boolean;
}

export interface BranchRotationUiState {
  activeSession: BranchRotationDragSession | null;
}

export const branchRotationStore = new Store<BranchRotationUiState>({
  activeSession: null,
});

export function setBranchRotationSession(session: BranchRotationDragSession | null): void {
  branchRotationStore.setState(() => ({ activeSession: session }));
}

export function subscribeBranchRotationPinnedNode(listener: () => void): () => void {
  let prevId = branchRotationStore.state.activeSession?.nodeId ?? null;
  return branchRotationStore.subscribe(() => {
    const nextId = branchRotationStore.state.activeSession?.nodeId ?? null;
    if (nextId !== prevId) {
      prevId = nextId;
      listener();
    }
  });
}

export function getBranchRotationPinnedNodeId(): string | null {
  const s = branchRotationStore.state.activeSession;
  return s && s.moved ? s.nodeId : null;
}

/**
 * Кнопка вращения кроны на холсте показывается только у развёрнутых разблокированных веток/блоков дерева,
 * у которых уже есть хотя бы одна дочерняя под-ветка.
 */
export function isBranchCanopyRotatable(
  doc: MapDocument,
  node: MindNode | undefined,
  options?: { allowCollapsedIfRotated?: boolean },
): boolean {
  if (!node || node.locked || node.kind === 'central') return false;
  if (isFreeRootNode(doc, node.id)) return false;
  if (node.childrenIds.length === 0) return false;
  if (node.collapsed) {
    return Boolean(options?.allowCollapsedIfRotated && hasExplicitGrowthAngle(node.geometry.growthAngle));
  }
  return true;
}

const COMPASS_TARGETS_DEG: Array<{ deg: number; kind: 'cardinal' | 'diagonal' }> = [
  { deg: 0, kind: 'cardinal' },
  { deg: 45, kind: 'diagonal' },
  { deg: 90, kind: 'cardinal' },
  { deg: 135, kind: 'diagonal' },
  { deg: 180, kind: 'cardinal' },
  { deg: -135, kind: 'diagonal' },
  { deg: -90, kind: 'cardinal' },
  { deg: -45, kind: 'diagonal' },
];

const MAGNETIC_SNAP_TOLERANCE_RAD = (4.5 * Math.PI) / 180;

export function resolveSnappedCanopyAngle(
  rawAngleRad: number,
  naturalAngleRad: number,
  modifiers?: { shiftKey?: boolean; freeKey?: boolean },
): { angleRad: number; snapped: boolean; snapKind: CanopySnapKind } {
  const normRaw = normalizeAngleRad(rawAngleRad);

  if (modifiers?.freeKey) {
    return { angleRad: normRaw, snapped: false, snapKind: 'free' };
  }

  if (modifiers?.shiftKey) {
    const rawDeg = (normRaw * 180) / Math.PI;
    const stepDeg = Math.round(rawDeg / 15) * 15;
    const snappedRad = normalizeAngleRad((stepDeg * Math.PI) / 180);
    const isNatural = Math.abs(normalizeAngleRad(snappedRad - naturalAngleRad)) <= 0.015;
    return {
      angleRad: isNatural ? normalizeAngleRad(naturalAngleRad) : snappedRad,
      snapped: true,
      snapKind: isNatural ? 'natural' : 'step15',
    };
  }

  if (Math.abs(normalizeAngleRad(normRaw - naturalAngleRad)) <= MAGNETIC_SNAP_TOLERANCE_RAD) {
    return {
      angleRad: normalizeAngleRad(naturalAngleRad),
      snapped: true,
      snapKind: 'natural',
    };
  }

  let bestTarget: { rad: number; dist: number; kind: 'cardinal' | 'diagonal' } | null = null;
  for (const cand of COMPASS_TARGETS_DEG) {
    const candRad = normalizeAngleRad((cand.deg * Math.PI) / 180);
    const dist = Math.abs(normalizeAngleRad(normRaw - candRad));
    if (dist <= MAGNETIC_SNAP_TOLERANCE_RAD && (!bestTarget || dist < bestTarget.dist)) {
      bestTarget = { rad: candRad, dist, kind: cand.kind };
    }
  }

  if (bestTarget) {
    return {
      angleRad: bestTarget.rad,
      snapped: true,
      snapKind: bestTarget.kind,
    };
  }

  return {
    angleRad: normRaw,
    snapped: false,
    snapKind: 'free',
  };
}

export function formatCanopyDirectionLabel(
  angleRad: number,
  naturalAngleRad?: number,
): { arrow: string; shortName: string; degText: string; isNatural: boolean } {
  const norm = normalizeAngleRad(angleRad);
  const deg = Math.round((norm * 180) / Math.PI);
  const isNatural =
    naturalAngleRad !== undefined &&
    Math.abs(normalizeAngleRad(norm - naturalAngleRad)) <= 0.015;

  const abs180 = Math.abs(deg) >= 178 ? 180 : deg;

  if (Math.abs(abs180) <= 2) {
    return { arrow: '→', shortName: 'Вправо', degText: '0°', isNatural };
  }
  if (Math.abs(abs180 - -45) <= 2) {
    return { arrow: '↗', shortName: 'Вверх-вправо', degText: '−45°', isNatural };
  }
  if (Math.abs(abs180 - -90) <= 2) {
    return { arrow: '↑', shortName: 'Вверх', degText: '−90°', isNatural };
  }
  if (Math.abs(abs180 - -135) <= 2) {
    return { arrow: '↖', shortName: 'Вверх-влево', degText: '−135°', isNatural };
  }
  if (abs180 === 180) {
    return { arrow: '←', shortName: 'Влево', degText: '180°', isNatural };
  }
  if (Math.abs(abs180 - 135) <= 2) {
    return { arrow: '↙', shortName: 'Вниз-влево', degText: '+135°', isNatural };
  }
  if (Math.abs(abs180 - 90) <= 2) {
    return { arrow: '↓', shortName: 'Вниз', degText: '+90°', isNatural };
  }
  if (Math.abs(abs180 - 45) <= 2) {
    return { arrow: '↘', shortName: 'Вниз-вправо', degText: '+45°', isNatural };
  }

  let arrow = '→';
  if (norm >= -Math.PI / 8 && norm < Math.PI / 8) arrow = '→';
  else if (norm >= Math.PI / 8 && norm < (3 * Math.PI) / 8) arrow = '↘';
  else if (norm >= (3 * Math.PI) / 8 && norm < (5 * Math.PI) / 8) arrow = '↓';
  else if (norm >= (5 * Math.PI) / 8 && norm < (7 * Math.PI) / 8) arrow = '↙';
  else if (norm <= -Math.PI / 8 && norm > (-3 * Math.PI) / 8) arrow = '↗';
  else if (norm <= (-3 * Math.PI) / 8 && norm > (-5 * Math.PI) / 8) arrow = '↑';
  else if (norm <= (-5 * Math.PI) / 8 && norm > (-7 * Math.PI) / 8) arrow = '↖';
  else arrow = '←';

  const signPrefix = deg > 0 ? '+' : deg < 0 ? '−' : '';
  const degText = `${signPrefix}${Math.abs(deg)}°`;
  return { arrow, shortName: degText, degText, isNatural };
}
