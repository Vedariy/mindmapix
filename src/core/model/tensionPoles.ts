// SPDX-License-Identifier: MIT

import { getNodeContent, resolveContentDisplaySummary } from './content';
import { getEffectiveVisibleChildrenIds } from './decisionForks';
import type {
  MapDocument,
  MindNode,
  Point,
  Relationship,
  TensionPoleAxis,
  TensionPolesDocMeta,
  TensionPoleVector,
} from './types';

export const TENSION_POLES_NAMESPACE = 'tension-poles';

export const TENSION_POLE_PALETTE = [
  '#0284c7', // sky
  '#d97706', // amber
  '#7c3aed', // violet
  '#059669', // emerald
  '#e11d48', // rose
] as const;

export function isTensionRelationship(rel: Relationship): boolean {
  const streamMeta = rel.pluginData?.streamOrigin as { shift?: string } | undefined;
  if (streamMeta?.shift === 'tension') return true;
  const aqalMeta = rel.pluginData?.aqal as { isPolarity?: boolean; hotSpot?: boolean } | undefined;
  if (aqalMeta?.isPolarity || aqalMeta?.hotSpot) return true;
  const label = (rel.label ?? '').trim();
  return label.includes('⚡') || /^но\b/i.test(label);
}

export function getTensionPolesDocMeta(doc: Pick<MapDocument, 'pluginData'>): TensionPolesDocMeta | null {
  const raw = doc.pluginData?.[TENSION_POLES_NAMESPACE] as Partial<TensionPolesDocMeta> | undefined;
  if (!raw || !Array.isArray(raw.poles)) return null;

  const poles: TensionPoleAxis[] = raw.poles
    .filter(
      (p): p is TensionPoleAxis =>
        Boolean(p && typeof p.id === 'string' && p.id.trim() && typeof p.label === 'string'),
    )
    .slice(0, 5)
    .map((p, idx) => ({
      id: p.id.trim(),
      label: p.label.trim() || `Полюс ${idx + 1}`,
      color:
        typeof p.color === 'string' && p.color.trim()
          ? p.color.trim()
          : TENSION_POLE_PALETTE[idx % TENSION_POLE_PALETTE.length]!,
      weight:
        typeof p.weight === 'number' && Number.isFinite(p.weight)
          ? Math.max(0.35, Math.min(2.5, p.weight))
          : 1,
      ...(typeof p.sourceNodeId === 'string' ? { sourceNodeId: p.sourceNodeId } : {}),
      ...(typeof p.sourceFacetParticipantId === 'string'
        ? { sourceFacetParticipantId: p.sourceFacetParticipantId }
        : {}),
    }));

  const poleIdSet = new Set(poles.map((p) => p.id));
  const nodeVectors: Record<string, TensionPoleVector[]> = {};
  if (raw.nodeVectors && typeof raw.nodeVectors === 'object') {
    for (const [nid, list] of Object.entries(raw.nodeVectors)) {
      if (!Array.isArray(list)) continue;
      const clean = list
        .filter(
          (v): v is TensionPoleVector =>
            Boolean(
              v &&
                typeof v.poleId === 'string' &&
                poleIdSet.has(v.poleId) &&
                (v.polarity === 'attract' || v.polarity === 'repel'),
            ),
        )
        .map((v) => ({
          poleId: v.poleId,
          polarity: v.polarity,
          strength:
            typeof v.strength === 'number' && Number.isFinite(v.strength)
              ? Math.max(0.2, Math.min(1, v.strength))
              : 0.7,
          source:
            v.source === 'manual' || v.source === 'inherited' || v.source === 'system1-draft'
              ? v.source
              : 'manual',
        }));
      if (clean.length > 0) {
        nodeVectors[nid] = clean;
      }
    }
  }

  return {
    poles,
    nodeVectors,
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

function summarizeNodeShortLabel(node: MindNode): string {
  const clean = resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation)
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'Полюс';
  return clean.length > 32 ? `${clean.slice(0, 31).trim()}…` : clean;
}

/**
 * Автоматически подбирает 2–5 стартовых полюсов:
 * - если `fromCircleFacets: true` (явная опция в Круге со-мышления) — из `ParticipantFacet[]`;
 * - иначе из узлов с максимальным числом струн `⚡ но` / `polarity` / `hotSpot`,
 *   либо из верхних веток активного корня.
 */
export function suggestInitialPolesFromDocument(
  doc: MapDocument,
  options?: { fromCircleFacets?: boolean; maxPoles?: number },
): TensionPoleAxis[] {
  const maxPoles = Math.max(2, Math.min(5, options?.maxPoles ?? 4));

  if (options?.fromCircleFacets) {
    const facets = (doc.meta.horizon?.facets ?? []).filter((f) => Boolean(f.lensNote?.trim()));
    if (facets.length >= 2) {
      return facets.slice(0, maxPoles).map((facet, idx) => {
        const note = (facet.lensNote ?? '').trim();
        return {
          id: `pole-facet-${facet.participantId}`,
          label:
            note.length > 34
              ? `${note.slice(0, 33)}…`
              : `${facet.participantName}: ${note}`.slice(0, 36),
          color: facet.color || TENSION_POLE_PALETTE[idx % TENSION_POLE_PALETTE.length]!,
          weight: 1,
          sourceFacetParticipantId: facet.participantId,
        };
      });
    }
  }

  // Приоритет 1: узлы, участвующие в связях напряжения (`⚡ но` / `polarity` / `hotSpot`)
  const tensionScore = new Map<string, number>();
  for (const rel of doc.relationships ?? []) {
    if (!isTensionRelationship(rel)) continue;
    if (doc.nodes[rel.sourceNodeId]) {
      tensionScore.set(rel.sourceNodeId, (tensionScore.get(rel.sourceNodeId) ?? 0) + 1);
    }
    if (doc.nodes[rel.targetNodeId]) {
      tensionScore.set(rel.targetNodeId, (tensionScore.get(rel.targetNodeId) ?? 0) + 1);
    }
  }

  const chosenNodeIds: string[] = Array.from(tensionScore.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([nid]) => nid)
    .slice(0, maxPoles);

  // Приоритет 2: добиваем до 2..3 полюсов из верхних веток первого корня
  if (chosenNodeIds.length < 2) {
    const primaryRootId = doc.rootIds[0];
    if (primaryRootId) {
      const topChildren = getEffectiveVisibleChildrenIds(doc, primaryRootId);
      for (const cid of topChildren) {
        if (chosenNodeIds.length >= Math.min(3, maxPoles)) break;
        if (!chosenNodeIds.includes(cid) && doc.nodes[cid]) {
          chosenNodeIds.push(cid);
        }
      }
    }
  }

  if (chosenNodeIds.length >= 2) {
    return chosenNodeIds.map((nid, idx) => {
      const node = doc.nodes[nid]!;
      return {
        id: `pole-node-${nid}`,
        label: summarizeNodeShortLabel(node),
        color: node.style.branchColor || TENSION_POLE_PALETTE[idx % TENSION_POLE_PALETTE.length]!,
        weight: 1,
        sourceNodeId: nid,
      };
    });
  }

  return [
    { id: 'pole-speed', label: 'Скорость / Простота', color: TENSION_POLE_PALETTE[0], weight: 1 },
    { id: 'pole-depth', label: 'Надёжность / Глубина', color: TENSION_POLE_PALETTE[1], weight: 1 },
  ];
}

export function createPolesFromTensionRelationship(
  doc: MapDocument,
  relId: string,
): TensionPoleAxis[] | null {
  const rel = (doc.relationships ?? []).find((r) => r.id === relId);
  if (!rel) return null;
  const src = doc.nodes[rel.sourceNodeId];
  const tgt = doc.nodes[rel.targetNodeId];
  if (!src || !tgt) return null;
  return [
    {
      id: `pole-node-${src.id}`,
      label: summarizeNodeShortLabel(src),
      color: src.style.branchColor || TENSION_POLE_PALETTE[0],
      weight: 1,
      sourceNodeId: src.id,
    },
    {
      id: `pole-node-${tgt.id}`,
      label: summarizeNodeShortLabel(tgt),
      color: tgt.style.branchColor || TENSION_POLE_PALETTE[1],
      weight: 1,
      sourceNodeId: tgt.id,
    },
  ];
}

function tokenizeSimple(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return new Set(tokens.map((w) => (w.length > 5 ? w.slice(0, 5) : w)));
}

function isDescendantOf(doc: MapDocument, nodeId: string, ancestorId: string): boolean {
  let cur: MindNode | undefined = doc.nodes[nodeId];
  const visited = new Set<string>();
  while (cur && !visited.has(cur.id)) {
    if (cur.id === ancestorId) return true;
    visited.add(cur.id);
    cur = cur.parentId ? doc.nodes[cur.parentId] : undefined;
  }
  return false;
}

/**
 * Детерминированная `< 1 мс` (`air-gapped`) пред-разметка векторов `+ / −` от узлов к полюсам
 * на основе структуры поддеревьев, струн `⚡ но` и лексического пересечения.
 */
export function estimateTensionVectorsDeterministic(
  doc: MapDocument,
  poles: readonly TensionPoleAxis[],
  candidateNodeIds?: readonly string[],
): Record<string, TensionPoleVector[]> {
  if (poles.length === 0) return {};

  const poleBySourceNode = new Map<string, TensionPoleAxis>();
  const poleTokens = new Map<string, Set<string>>();
  for (const pole of poles) {
    if (pole.sourceNodeId) poleBySourceNode.set(pole.sourceNodeId, pole);
    poleTokens.set(pole.id, tokenizeSimple(pole.label));
  }

  const tensionNeighbors = new Map<string, Set<string>>();
  for (const rel of doc.relationships ?? []) {
    if (!isTensionRelationship(rel)) continue;
    const s = tensionNeighbors.get(rel.sourceNodeId) ?? new Set<string>();
    s.add(rel.targetNodeId);
    tensionNeighbors.set(rel.sourceNodeId, s);
    const t = tensionNeighbors.get(rel.targetNodeId) ?? new Set<string>();
    t.add(rel.sourceNodeId);
    tensionNeighbors.set(rel.targetNodeId, t);
  }

  const nodeIds = candidateNodeIds
    ? Array.from(candidateNodeIds)
    : Object.keys(doc.nodes);
  const out: Record<string, TensionPoleVector[]> = {};

  for (const nid of nodeIds) {
    const node = doc.nodes[nid];
    if (!node || node.kind === 'central') continue;
    if (poleBySourceNode.has(nid)) continue;

    const vectors: TensionPoleVector[] = [];
    const nodeWords = tokenizeSimple(node.text ?? '');
    const tNeighbors = tensionNeighbors.get(nid);

    for (const pole of poles) {
      let polarity: 'attract' | 'repel' | null = null;
      let strength = 0;

      if (pole.sourceNodeId && isDescendantOf(doc, nid, pole.sourceNodeId)) {
        polarity = 'attract';
        strength = 0.82;
      } else if (pole.sourceNodeId && tNeighbors?.has(pole.sourceNodeId)) {
        polarity = 'repel';
        strength = 0.78;
      } else {
        const pWords = poleTokens.get(pole.id);
        if (pWords && pWords.size > 0 && nodeWords.size > 0) {
          let overlap = 0;
          for (const w of nodeWords) {
            if (pWords.has(w)) overlap += 1;
          }
          if (overlap > 0) {
            polarity = 'attract';
            strength = Math.min(0.85, 0.45 + overlap * 0.2);
          }
        }
      }

      // Если узел связан струной `⚡ но` с потомком другого полюса — добавим отталкивание/двойное притяжение
      if (!polarity && tNeighbors && tNeighbors.size > 0 && pole.sourceNodeId) {
        for (const otherId of tNeighbors) {
          if (isDescendantOf(doc, otherId, pole.sourceNodeId)) {
            polarity = 'attract';
            strength = 0.65;
            break;
          }
        }
      }

      if (polarity && strength >= 0.2) {
        vectors.push({
          poleId: pole.id,
          polarity,
          strength: Math.round(strength * 100) / 100,
          source: 'inherited',
        });
      }
    }

    if (vectors.length > 0) {
      out[nid] = vectors;
    }
  }

  return out;
}

export interface TensionPoleAnchor extends TensionPoleAxis {
  angleRad: number;
  x: number;
  y: number;
}

export function computePoleAnchorPositions(
  poles: readonly TensionPoleAxis[],
  arenaRadius: number,
): TensionPoleAnchor[] {
  if (poles.length === 0) return [];
  const startAngle = -Math.PI / 2;
  return poles.map((pole, idx) => {
    const angleRad = startAngle + (idx / poles.length) * Math.PI * 2;
    return {
      ...pole,
      angleRad,
      x: Math.cos(angleRad) * arenaRadius,
      y: Math.sin(angleRad) * arenaRadius,
    };
  });
}

export interface TensionBodyState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface TensionNodeMetric {
  nodeId: string;
  x: number;
  y: number;
  /** Внутренняя энергия растяжения противоположными полюсами (`sum(|F_i|) - |sum(F_i)|`) */
  tensionEnergy: number;
  /** Перетянутый узел (кандидат на расщепление противоречия ТРИЗ) */
  isOverstretched: boolean;
  /** Периферийный балласт (узел без активных векторов к полюсам) */
  isBallast: boolean;
  /** Пара самых сильных конкурирующих полюсов для перетянутого узла */
  competingPoleIds: [string, string] | null;
}

export interface TensionLacunaSector {
  poleAId: string;
  poleBId: string;
  poleALabel: string;
  poleBLabel: string;
  midAngleRad: number;
  x: number;
  y: number;
}

export interface TensionFieldAnalysis {
  nodes: Record<string, TensionNodeMetric>;
  overstretchedNodeIds: string[];
  ballastNodeIds: string[];
  lacunas: TensionLacunaSector[];
}

export function initializeTensionBodies(
  nodeIds: readonly string[],
  arenaRadius: number,
): Record<string, TensionBodyState> {
  const bodies: Record<string, TensionBodyState> = {};
  const count = Math.max(1, nodeIds.length);
  nodeIds.forEach((nid, idx) => {
    const angle = (idx / count) * Math.PI * 2;
    const r = arenaRadius * (0.28 + ((idx * 37) % 100) / 260);
    bodies[nid] = {
      x: Math.cos(angle) * r,
      y: Math.sin(angle) * r,
      vx: 0,
      vy: 0,
    };
  });
  return bodies;
}

/**
 * Один шаг локального 60 FPS пружинного солвера равновесия на круговой арене.
 * Никогда не мутирует `MindNode.geometry`.
 */
export function stepTensionForceSimulation(params: {
  nodeIds: readonly string[];
  anchors: readonly TensionPoleAnchor[];
  vectorsByNodeId: Readonly<Record<string, TensionPoleVector[]>>;
  bodies: Record<string, TensionBodyState>;
  arenaRadius: number;
  dt?: number;
}): number {
  const { nodeIds, anchors, vectorsByNodeId, bodies, arenaRadius } = params;
  const dt = Math.min(0.05, Math.max(0.008, params.dt ?? 0.016));
  const anchorById = new Map(anchors.map((a) => [a.id, a]));

  const forces = new Map<string, Point>();
  for (const nid of nodeIds) {
    forces.set(nid, { x: 0, y: 0 });
  }

  // 1. Притяжение/отталкивание к полюсам + мягкое центрирование (или вынос балласта на периферию)
  for (const nid of nodeIds) {
    const body = bodies[nid];
    if (!body) continue;
    const f = forces.get(nid)!;
    const vectors = vectorsByNodeId[nid] ?? [];

    if (vectors.length === 0) {
      // Периферийный балласт мягко дрейфует к внешнему кольцу 0.88R
      const dist = Math.hypot(body.x, body.y) || 1;
      const targetR = arenaRadius * 0.88;
      const radialDelta = targetR - dist;
      f.x += (body.x / dist) * radialDelta * 1.4;
      f.y += (body.y / dist) * radialDelta * 1.4;
      continue;
    }

    // Слабый возврат к центру, чтобы узлы не слипались прямо поверх кольца полюса
    f.x += -body.x * 0.45;
    f.y += -body.y * 0.45;

    for (const vec of vectors) {
      const anchor = anchorById.get(vec.poleId);
      if (!anchor) continue;
      const weight = anchor.weight * vec.strength;
      if (vec.polarity === 'attract') {
        const targetX = anchor.x * 0.72;
        const targetY = anchor.y * 0.72;
        f.x += (targetX - body.x) * weight * 2.8;
        f.y += (targetY - body.y) * weight * 2.8;
      } else {
        // Отталкивание: вектор от полюса в противоположную сторону
        const dx = body.x - anchor.x;
        const dy = body.y - anchor.y;
        const dist = Math.max(42, Math.hypot(dx, dy));
        const push = (arenaRadius * 1.25 * weight) / dist;
        f.x += (dx / dist) * push * 42;
        f.y += (dy / dist) * push * 42;
      }
    }
  }

  // 2. Мягкое анти-перекрытие между узлами (O(N^2), N обычно <= 120)
  const minDist = 66;
  for (let i = 0; i < nodeIds.length; i++) {
    const idA = nodeIds[i]!;
    const a = bodies[idA];
    if (!a) continue;
    for (let j = i + 1; j < nodeIds.length; j++) {
      const idB = nodeIds[j]!;
      const b = bodies[idB];
      if (!b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 0.01;
      if (dist < minDist) {
        const overlap = (minDist - dist) * 4.5;
        const nx = dx / dist;
        const ny = dy / dist;
        const fA = forces.get(idA)!;
        const fB = forces.get(idB)!;
        fA.x -= nx * overlap;
        fA.y -= ny * overlap;
        fB.x += nx * overlap;
        fB.y += ny * overlap;
      }
    }
  }

  // 3. Интеграция с демпфированием и ограничением внутри обода арены
  const damping = 0.84;
  const maxR = arenaRadius * 0.94;
  let totalSpeed = 0;

  for (const nid of nodeIds) {
    const body = bodies[nid];
    const f = forces.get(nid);
    if (!body || !f) continue;

    body.vx = (body.vx + f.x * dt) * damping;
    body.vy = (body.vy + f.y * dt) * damping;
    body.x += body.vx * dt * 14;
    body.y += body.vy * dt * 14;

    const r = Math.hypot(body.x, body.y);
    if (r > maxR) {
      body.x = (body.x / r) * maxR;
      body.y = (body.y / r) * maxR;
    }

    totalSpeed += Math.hypot(body.vx, body.vy);
  }

  return totalSpeed / Math.max(1, nodeIds.length);
}

/**
 * Вычисляет диагностические метрики поля: перетянутые узлы (ТРИЗ-противоречия),
 * пустые лакуны между соседними полюсами и периферийный балласт.
 */
export function analyzeTensionFieldState(params: {
  nodeIds: readonly string[];
  anchors: readonly TensionPoleAnchor[];
  vectorsByNodeId: Readonly<Record<string, TensionPoleVector[]>>;
  bodies: Readonly<Record<string, TensionBodyState>>;
  arenaRadius: number;
}): TensionFieldAnalysis {
  const { nodeIds, anchors, vectorsByNodeId, bodies, arenaRadius } = params;
  const anchorById = new Map(anchors.map((a) => [a.id, a]));
  const nodes: Record<string, TensionNodeMetric> = {};
  const overstretchedNodeIds: string[] = [];
  const ballastNodeIds: string[] = [];

  for (const nid of nodeIds) {
    const body = bodies[nid] ?? { x: 0, y: 0, vx: 0, vy: 0 };
    const vectors = vectorsByNodeId[nid] ?? [];
    const isBallast = vectors.length === 0;
    if (isBallast) {
      ballastNodeIds.push(nid);
    }

    // Энергия внутреннего растяжения = sum(|F_i|) - |sum(F_i)|
    let sumMag = 0;
    let netX = 0;
    let netY = 0;
    const weightedPoles: Array<{ poleId: string; mag: number; ux: number; uy: number }> = [];

    for (const vec of vectors) {
      const anchor = anchorById.get(vec.poleId);
      if (!anchor) continue;
      const dist = Math.hypot(anchor.x, anchor.y) || 1;
      const dir = vec.polarity === 'attract' ? 1 : -1;
      const mag = vec.strength * anchor.weight;
      const ux = (anchor.x / dist) * dir;
      const uy = (anchor.y / dist) * dir;
      sumMag += mag;
      netX += ux * mag;
      netY += uy * mag;
      weightedPoles.push({ poleId: vec.poleId, mag, ux, uy });
    }

    const netMag = Math.hypot(netX, netY);
    const tensionEnergy = Math.round(Math.max(0, sumMag - netMag) * 100) / 100;

    // Пара наиболее противонаправленных сильных полюсов
    let competingPoleIds: [string, string] | null = null;
    let bestConflictScore = 0;
    for (let i = 0; i < weightedPoles.length; i++) {
      for (let j = i + 1; j < weightedPoles.length; j++) {
        const a = weightedPoles[i]!;
        const b = weightedPoles[j]!;
        const dot = a.ux * b.ux + a.uy * b.uy;
        const conflict = Math.min(a.mag, b.mag) * Math.max(0, 1 - dot);
        if (conflict > bestConflictScore) {
          bestConflictScore = conflict;
          competingPoleIds = [a.poleId, b.poleId];
        }
      }
    }

    const isOverstretched = vectors.length >= 2 && tensionEnergy >= 0.55 && bestConflictScore >= 0.45;
    if (isOverstretched) {
      overstretchedNodeIds.push(nid);
    }

    nodes[nid] = {
      nodeId: nid,
      x: body.x,
      y: body.y,
      tensionEnergy,
      isOverstretched,
      isBallast,
      competingPoleIds,
    };
  }

  // Пустые лакуны между соседними полюсами на ободе (при >= 2 полюсах)
  const lacunas: TensionLacunaSector[] = [];
  if (anchors.length >= 2) {
    const sectorPairs = anchors.length === 2 ? [[0, 1]] : anchors.map((_, i) => [i, (i + 1) % anchors.length]);
    for (const [idxA, idxB] of sectorPairs) {
      const a = anchors[idxA!]!;
      const b = anchors[idxB!]!;
      let diff = b.angleRad - a.angleRad;
      while (diff <= 0) diff += Math.PI * 2;
      const midAngleRad = a.angleRad + diff / 2;
      const mx = Math.cos(midAngleRad) * arenaRadius * 0.58;
      const my = Math.sin(midAngleRad) * arenaRadius * 0.58;

      const hasBridgeNearMid = nodeIds.some((nid) => {
        const m = nodes[nid];
        if (!m || m.isBallast) return false;
        const vecs = vectorsByNodeId[nid] ?? [];
        const attractsBoth =
          vecs.some((v) => v.poleId === a.id && v.polarity === 'attract') &&
          vecs.some((v) => v.poleId === b.id && v.polarity === 'attract');
        if (attractsBoth) return true;
        return Math.hypot(m.x - mx, m.y - my) < arenaRadius * 0.24;
      });

      if (!hasBridgeNearMid) {
        lacunas.push({
          poleAId: a.id,
          poleBId: b.id,
          poleALabel: a.label,
          poleBLabel: b.label,
          midAngleRad,
          x: Math.round(mx * 10) / 10,
          y: Math.round(my * 10) / 10,
        });
      }
    }
  }

  return {
    nodes,
    overstretchedNodeIds,
    ballastNodeIds,
    lacunas,
  };
}
