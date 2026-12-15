// SPDX-License-Identifier: MIT

import { evalCubic } from '../geometry/bezier';
import { computeDisplayBranchCurve } from '../geometry/textLayout';
import { applySmartLayoutInPlace, computeNodeWorldBounds2D } from '../layout/smartLayout';
import { getNodeContent, resolveContentDisplaySummary } from './content';
import {
  type FreeNoteTone,
  createChildNode,
  createEmptyMapDocument,
  createFreeNode,
  createId,
  getSubtreeIds,
  getVisibleNodeIds,
  resolveEffectiveMapTitle,
} from './document';
import {
  type AtomicVoiceSeedDraft,
  type BranchArtifactFormat,
  type BubbleConstellationDraft,
  DEFAULT_WORKSPACE_ID,
  type DocumentSourceAnchor,
  type FieldGhostProposal,
  type FieldParticipantKind,
  type HorizonPossibility,
  type MapDocument,
  type MapHorizonMeta,
  type MapRootOriginLink,
  type ParticipantFacet,
  type Point,
  type RootNodeAnchor,
  type SeedPlantingMode,
  type WeIntentionCandidateDraft,
} from './types';

export interface ResolvedActiveMapFocus {
  kind: 'goal' | 'custom-goal' | 'intention';
  label: string;
  possibility?: HorizonPossibility;
}

export function ensureHorizonMeta(meta: MapHorizonMeta | undefined): MapHorizonMeta {
  if (!meta) {
    return { possibilities: [] };
  }
  return {
    ...meta,
    possibilities: Array.isArray(meta.possibilities) ? meta.possibilities : [],
  };
}

/**
 * Определяет активную Цель карты (выбранная возможность Горизонта со статусом focused
 * или customGoal). Возвращает null, если выбрано только общее Намерение или ничего не задано.
 */
export function resolveActiveGoalLabel(doc: MapDocument): {
  label: string;
  possibility?: HorizonPossibility;
} | null {
  const h = doc.meta.horizon;
  if (!h) return null;

  if (h.focusedPossibilityId) {
    const found = h.possibilities?.find((p) => p.id === h.focusedPossibilityId);
    if (found && found.title.trim()) {
      return { label: found.title.trim(), possibility: found };
    }
  }

  const focusedCard = h.possibilities?.find((p) => p.state === 'focused' && p.title.trim());
  if (focusedCard) {
    return { label: focusedCard.title.trim(), possibility: focusedCard };
  }

  if (h.customGoal && h.customGoal.trim()) {
    return { label: h.customGoal.trim() };
  }

  return null;
}

/**
 * Вычисляет главный смысловой ориентир карты (приоритет: Цель Горизонта -> customGoal -> Намерение).
 */
export function resolveActiveMapFocus(doc: MapDocument): ResolvedActiveMapFocus | null {
  const goal = resolveActiveGoalLabel(doc);
  if (goal) {
    return {
      kind: goal.possibility ? 'goal' : 'custom-goal',
      label: goal.label,
      possibility: goal.possibility,
    };
  }
  const intention = doc.meta.horizon?.intention?.trim();
  if (intention) {
    return { kind: 'intention', label: intention };
  }
  return null;
}

/**
 * Извлекает читаемый однострочный текст узла для слепка корня (`RootNodeAnchor`).
 */
export function summarizeNodeForRootAnchor(doc: MapDocument, nodeId: string): RootNodeAnchor | null {
  const node = doc.nodes[nodeId];
  if (!node) return null;
  const text =
    resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation)
      .replace(/\s+/g, ' ')
      .trim() || 'Узел без названия';
  return {
    sourceNodeId: node.id,
    snapshotText: text,
    branchColor: node.style.branchColor,
  };
}

/**
 * Собирает запись о корневой связи (`MapRootOriginLink`) с исходной картой знаний.
 * Сохраняет текстовые слепки питающих узлов и названия карты-источника, чтобы файл `.omx`
 * оставался полностью самодостаточным даже вне исходной библиотеки.
 */
export function buildRootOriginLink(params: {
  sourceDoc: MapDocument;
  sourceNodeIds?: string[];
  contextSurface?: string;
  sourcePossibilityId?: string;
}): MapRootOriginLink {
  const { sourceDoc, sourceNodeIds = [], contextSurface, sourcePossibilityId } = params;
  const effectiveNodeIds =
    sourceNodeIds.length > 0
      ? sourceNodeIds.filter((id) => Boolean(sourceDoc.nodes[id]))
      : sourceDoc.rootIds.slice(0, 1);

  const seen = new Set<string>();
  const rootNodes: RootNodeAnchor[] = [];
  for (const nid of effectiveNodeIds) {
    if (seen.has(nid)) continue;
    seen.add(nid);
    const anchor = summarizeNodeForRootAnchor(sourceDoc, nid);
    if (anchor) rootNodes.push(anchor);
  }

  return {
    id: createId({ entity: 'link', origin: 'crystallized' }),
    sourceMapId: sourceDoc.id,
    sourceMapTitle: resolveEffectiveMapTitle(sourceDoc),
    ...(contextSurface?.trim() ? { contextSurface: contextSurface.trim() } : {}),
    ...(sourcePossibilityId ? { sourcePossibilityId } : {}),
    rootNodes,
    createdAt: new Date().toISOString(),
  };
}

const SEED_NOTE_TONES: ReadonlyArray<Exclude<FreeNoteTone, 'auto'>> = [
  'mint',
  'sky',
  'amber',
  'lavender',
  'rose',
];

/**
 * Вычисляет координаты полукруга/орбиты вокруг центральной идеи для свободного посева заметок-семян.
 */
export function computeSeedLeafletOrbitPositions(
  count: number,
  centerX = 0,
  centerY = 0,
): Array<{ x: number; y: number }> {
  if (count <= 0) return [];
  const positions: Array<{ x: number; y: number }> = [];
  const rx = 310;
  const ry = 205;

  for (let i = 0; i < count; i += 1) {
    // Чередуем правую и левую полудуги для визуального баланса вокруг центра
    const side = i % 2 === 0 ? 1 : -1;
    const slotInSide = Math.floor(i / 2);
    const totalInSide = Math.ceil((count - (side === 1 ? 0 : 1)) / 2);
    const spreadRad = Math.min(Math.PI * 0.68, Math.max(0.45, (totalInSide - 1) * 0.44));
    const localAngle =
      totalInSide <= 1 ? 0 : -spreadRad * 0.5 + (spreadRad * slotInSide) / (totalInSide - 1);
    const angle = side === 1 ? localAngle : Math.PI - localAngle;
    const ringBoost = Math.floor(slotInSide / 4) * 145;

    positions.push({
      x: Math.round(centerX + Math.cos(angle) * (rx + ringBoost)),
      y: Math.round(centerY + Math.sin(angle) * (ry + ringBoost * 0.6)),
    });
  }
  return positions;
}

/**
 * Проращивает выбранную возможность Горизонта в самостоятельное интеллектуальное пространство (`MapDocument`),
 * НЕ обрезая и НЕ мутируя дерево исходной карты (`sourceDoc`).
 */
export function sproutProjectedMap(params: {
  sourceDoc: MapDocument;
  possibility: HorizonPossibility;
  targetWorkspaceId?: string;
  plantingMode?: SeedPlantingMode;
}): {
  document: MapDocument;
  originLink: MapRootOriginLink;
} {
  const {
    sourceDoc,
    possibility,
    targetWorkspaceId = sourceDoc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID,
    plantingMode = 'soil-leaflets',
  } = params;

  const cleanTitle = possibility.title.replace(/\s*\n\s*/g, ' ').trim() || 'Новое пространство';
  const sproutedDoc = createEmptyMapDocument(cleanTitle, {
    entity: 'map',
    origin: 'crystallized',
  });

  sproutedDoc.settings = structuredClone(sourceDoc.settings);
  sproutedDoc.meta.workspaceId = targetWorkspaceId;

  const originLink = buildRootOriginLink({
    sourceDoc,
    sourceNodeIds: possibility.sourceNodeIds,
    contextSurface: possibility.contextSurface,
    sourcePossibilityId: possibility.id,
  });

  sproutedDoc.meta.rootOrigins = [originLink];
  sproutedDoc.meta.horizon = {
    intention: possibility.summary?.trim()
      ? `${cleanTitle} — ${possibility.summary.trim()}`
      : `Развить направление «${cleanTitle}»${
          possibility.contextSurface ? ` в контексте «${possibility.contextSurface}»` : ''
        }`,
    customGoal: cleanTitle,
    possibilities: [],
  };

  const centralId = sproutedDoc.rootIds[0]!;
  const central = sproutedDoc.nodes[centralId]!;

  // Формируем список питающих семян: сначала конкретные питающие ветки исходной карты (кроме самого корня, если есть другие), затем suggestedSeeds
  const seedItems: Array<{ text: string; branchColor?: string }> = [];
  const seenTexts = new Set<string>([cleanTitle.toLowerCase()]);

  const nonRootAnchors =
    originLink.rootNodes.length > 1
      ? originLink.rootNodes.filter((a) => !sourceDoc.rootIds.includes(a.sourceNodeId))
      : originLink.rootNodes;
  const effectiveAnchors = nonRootAnchors.length > 0 ? nonRootAnchors : originLink.rootNodes;

  for (const anchor of effectiveAnchors) {
    const key = anchor.snapshotText.toLowerCase();
    if (seenTexts.has(key)) continue;
    seenTexts.add(key);
    seedItems.push({
      text: anchor.snapshotText,
      branchColor: anchor.branchColor,
    });
  }

  for (const rawSeed of possibility.suggestedSeeds ?? []) {
    const trimmed = rawSeed.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenTexts.has(key)) continue;
    seenTexts.add(key);
    seedItems.push({ text: trimmed });
  }

  if (plantingMode === 'soil-leaflets' && seedItems.length > 0) {
    const positions = computeSeedLeafletOrbitPositions(
      seedItems.length,
      central.geometry.x,
      central.geometry.y,
    );
    seedItems.forEach((seed, idx) => {
      const pos = positions[idx]!;
      const tone = SEED_NOTE_TONES[idx % SEED_NOTE_TONES.length]!;
      const leaflet = createFreeNode({
        doc: sproutedDoc,
        text: seed.text,
        presentation: 'sticky-note',
        idHint: { entity: 'note', origin: 'crystallized', traits: ['free', 'note'] },
        x: pos.x,
        y: pos.y,
        colorTone: tone,
        projection: {
          anchorNodeId: centralId,
          offsetX: pos.x - central.geometry.x,
          offsetY: pos.y - central.geometry.y,
        },
        pluginData: {
          'sticky-clusters': {
            colorTone: tone,
            variant: 'note',
          },
        },
      });
      sproutedDoc.nodes[leaflet.id] = leaflet;
    });
  } else if (plantingMode === 'initial-branches' && seedItems.length > 0) {
    seedItems.forEach((seed, idx) => {
      const side = idx % 2 === 0 ? 1 : -1;
      const child = createChildNode({
        doc: sproutedDoc,
        parentId: centralId,
        kind: 'organic',
        text: seed.text,
        idHint: { entity: 'node', origin: 'crystallized', traits: ['organic'] },
        x: side * 240,
        y: (Math.floor(idx / 2) - 1) * 70,
        branchColor: seed.branchColor,
      });
      sproutedDoc.nodes[child.id] = child;
      central.childrenIds.push(child.id);
    });
    applySmartLayoutInPlace(sproutedDoc);
  }

  return {
    document: sproutedDoc,
    originLink,
  };
}

/**
 * Вычисляет множество узлов для подсветки питающих корней на холсте:
 * сами выбранные питающие узлы (`seedNodeIds`) плюс цепочка их родителей до центральной идеи,
 * чтобы путь ветви от корня дерева до питающего листа читался непрерывно.
 */
export function computeRootLineageHighlightSet(
  doc: Pick<MapDocument, 'nodes'>,
  seedNodeIds: readonly string[],
): {
  anchorSet: Set<string>;
  lineageSet: Set<string>;
} {
  const anchorSet = new Set<string>();
  const lineageSet = new Set<string>();

  for (const rawId of seedNodeIds) {
    let cur = doc.nodes[rawId];
    if (!cur) continue;
    anchorSet.add(cur.id);
    const visited = new Set<string>();
    while (cur && !visited.has(cur.id)) {
      visited.add(cur.id);
      lineageSet.add(cur.id);
      if (cur.parentId && doc.nodes[cur.parentId]) {
        cur = doc.nodes[cur.parentId];
      } else if (cur.projection?.anchorNodeId && doc.nodes[cur.projection.anchorNodeId]) {
        cur = doc.nodes[cur.projection.anchorNodeId];
      } else {
        break;
      }
    }
  }

  return { anchorSet, lineageSet };
}

export function escapePlainTextToNoteParagraph(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  return `<p>${escaped}</p>`;
}

/**
 * Добавляет, обновляет или очищает личную грань субъекта внутри Призмы Мы-Намерения.
 * Если и `lensNote`, и `opticId` пусты — грань участника удаляется без остаточного шума.
 */
export function upsertHorizonParticipantFacet(
  meta: MapHorizonMeta | undefined,
  input: {
    participantId: string;
    participantName: string;
    participantKind?: FieldParticipantKind;
    color?: string;
    lensNote?: string;
    opticId?: string;
    updatedAt?: string;
  },
): MapHorizonMeta {
  const base = ensureHorizonMeta(meta);
  const pid = input.participantId.trim();
  if (!pid) return base;

  const cleanNote = input.lensNote?.trim() || undefined;
  const cleanOptic = input.opticId?.trim() || undefined;
  const prevFacets = Array.isArray(base.facets) ? [...base.facets] : [];

  if (!cleanNote && !cleanOptic) {
    const filtered = prevFacets.filter((f) => f.participantId !== pid);
    return {
      ...base,
      facets: filtered.length > 0 ? filtered : undefined,
    };
  }

  const now = input.updatedAt ?? new Date().toISOString();
  const existingIdx = prevFacets.findIndex((f) => f.participantId === pid);
  const prevEntry = existingIdx >= 0 ? prevFacets[existingIdx] : undefined;

  const entry: ParticipantFacet = {
    participantId: pid,
    participantName: input.participantName.trim() || prevEntry?.participantName || 'Участник',
    participantKind: input.participantKind ?? prevEntry?.participantKind ?? 'human',
    color: input.color?.trim() || prevEntry?.color || '#0284c7',
    ...(cleanNote ? { lensNote: cleanNote } : {}),
    ...(cleanOptic ? { opticId: cleanOptic } : {}),
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    prevFacets[existingIdx] = entry;
  } else {
    prevFacets.push(entry);
  }

  return {
    ...base,
    facets: prevFacets,
  };
}

/**
 * Удаляет личную грань участника из Призмы Мы-Намерения.
 */
export function removeHorizonParticipantFacet(
  meta: MapHorizonMeta | undefined,
  participantId: string,
): MapHorizonMeta {
  const base = ensureHorizonMeta(meta);
  if (!base.facets || base.facets.length === 0) return base;
  const filtered = base.facets.filter((f) => f.participantId !== participantId);
  return {
    ...base,
    facets: filtered.length > 0 ? filtered : undefined,
  };
}

/**
 * Переключает орбиту созвучия (`resonatingParticipantIds`) участника на карточке Горизонта
 * без превращения выбора в числовое голосование баллами.
 */
export function toggleHorizonPossibilityOrbitResonance(
  meta: MapHorizonMeta | undefined,
  possibilityId: string,
  participantId: string,
  updatedAt?: string,
): MapHorizonMeta {
  const base = ensureHorizonMeta(meta);
  const pid = participantId.trim();
  if (!pid) return base;

  const idx = base.possibilities.findIndex((p) => p.id === possibilityId);
  if (idx < 0) return base;

  const target = base.possibilities[idx]!;
  const currentSet = new Set(target.resonatingParticipantIds ?? []);
  if (currentSet.has(pid)) {
    currentSet.delete(pid);
  } else {
    currentSet.add(pid);
  }

  const nextIds = Array.from(currentSet);
  const nextPossibilities = [...base.possibilities];
  nextPossibilities[idx] = {
    ...target,
    resonatingParticipantIds: nextIds.length > 0 ? nextIds : undefined,
    updatedAt: updatedAt ?? new Date().toISOString(),
  };

  return {
    ...base,
    possibilities: nextPossibilities,
  };
}

// Find the closest clear position along either axis without moving existing branches.
function placeProposalNote(doc: MapDocument, note: MapDocument['nodes'][string]): void {
  const box = computeNodeWorldBounds2D(doc, note);
  const { x, y } = note.geometry;
  const horizontal: [number, number][] = [];
  const vertical: [number, number][] = [];
  const halfW = box.width / 2 + 12;
  const halfH = box.height / 2 + 12;
  function avoid(left: number, right: number, top: number, bottom: number) {
    if (y > top - halfH && y < bottom + halfH) horizontal.push([left - halfW, right + halfW]);
    if (x > left - halfW && x < right + halfW) vertical.push([top - halfH, bottom + halfH]);
  }
  for (const id of getVisibleNodeIds(doc)) {
    const node = doc.nodes[id]!;
    const b = computeNodeWorldBounds2D(doc, node);
    avoid(b.minX, b.maxX, b.minY, b.maxY);
    const parent = node.parentId && doc.nodes[node.parentId];
    if (!parent) continue;
    const curve = computeDisplayBranchCurve(doc, node, parent);
    const pad = node.kind === 'organic' ? Math.max(18, node.style.fontSize * 1.5) : 12;
    let prev = curve.p0;
    for (let i = 1; i <= 16; i++) {
      const pt = evalCubic(curve, i / 16);
      avoid(Math.min(prev.x, pt.x) - pad, Math.max(prev.x, pt.x) + pad,
        Math.min(prev.y, pt.y) - pad, Math.max(prev.y, pt.y) + pad);
      prev = pt;
    }
  }

  function nearest(value: number, intervals: [number, number][]) {
    intervals.sort((a, b) => a[0] - b[0]);
    let start = Infinity;
    let end = -Infinity;
    for (const [lo, hi] of intervals) {
      if (lo > end) {
        if (end >= value) break;
        start = lo;
      }
      end = Math.max(end, hi);
    }
    if (value <= start || value >= end) return value;
    return value - start < end - value ? start : end;
  }
  const nx = nearest(x, horizontal);
  const ny = nearest(y, vertical);
  if (Math.abs(nx - x) < Math.abs(ny - y)) note.geometry.x = nx;
  else note.geometry.y = ny;
}

export interface GraftedProposalOutcome {
  graftedEntityId: string;
  graftedKind: 'node' | 'relationship' | 'possibility' | 'intention';
}

/**
 * Прививает (`Graft`) Эфирный побег из изолированного слоя предложений непосредственно в живой граф `MapDocument`,
 * СТРОГО СОХРАНЯЯ исходный `proposal.id` неизменным (инвариант идентичности узла и генеалогии рождения).
 */
export function graftGhostProposalIntoDocument(
  doc: MapDocument,
  proposal: FieldGhostProposal,
  options?: { mode?: 'default' | 'plant-as-seed' },
): GraftedProposalOutcome | null {
  const cleanTitle = proposal.title.trim();
  const cleanId = proposal.id.trim();
  if (!cleanTitle || !cleanId) return null;

  const mode = options?.mode ?? 'default';

  // 1. Посев свободным семенем-листком в почву холста
  if (mode === 'plant-as-seed' || proposal.morphology === 'soil-seed') {
    if (doc.nodes[cleanId]) {
      return { graftedEntityId: cleanId, graftedKind: 'node' };
    }
    const anchor =
      (proposal.anchorNodeId && doc.nodes[proposal.anchorNodeId]) ||
      (doc.rootIds[0] ? doc.nodes[doc.rootIds[0]] : undefined);
    const baseX = anchor?.geometry.x ?? 0;
    const baseY = anchor?.geometry.y ?? 0;
    const existingFreeCount = Object.values(doc.nodes).filter(
      (n) => n.parentId === null && !doc.rootIds.includes(n.id),
    ).length;
    const angle = -0.55 + (existingFreeCount % 7) * 0.42;
    const radius = anchor?.kind === 'central' ? 275 : 185;
    const side = baseX < 0 ? -1 : 1;
    const x = Math.round(baseX + side * Math.cos(angle) * radius);
    const y = Math.round(baseY + Math.sin(angle) * (radius * 0.72));

    const leaflet = createFreeNode({
      doc,
      id: cleanId,
      text: cleanTitle,
      presentation: 'sticky-note',
      x,
      y,
      colorTone: 'lavender',
      ...(anchor
        ? {
            projection: {
              anchorNodeId: anchor.id,
              offsetX: x - baseX,
              offsetY: y - baseY,
            },
          }
        : {}),
      pluginData: {
        'sticky-clusters': {
          colorTone: 'lavender',
          variant: 'note',
        },
      },
    });
    if (proposal.rationale?.trim()) {
      leaflet.attachments.notesHtml = escapePlainTextToNoteParagraph(proposal.rationale.trim());
    }
    if (proposal.sourceAnchor) {
      leaflet.pluginData = {
        ...leaflet.pluginData,
        sourceAnchor: structuredClone(proposal.sourceAnchor),
      };
    }
    placeProposalNote(doc, leaflet);
    if (leaflet.projection) {
      leaflet.projection.offsetX = leaflet.geometry.x - baseX;
      leaflet.projection.offsetY = leaflet.geometry.y - baseY;
    }
    doc.nodes[leaflet.id] = leaflet;
    return { graftedEntityId: leaflet.id, graftedKind: 'node' };
  }

  // 2. Прививка перекрёстного моста связи между двумя ветвями
  if (proposal.morphology === 'cross-bridge') {
    const srcId = proposal.anchorNodeId;
    const dstId = proposal.secondaryNodeId;
    if (!srcId || !dstId || srcId === dstId || !doc.nodes[srcId] || !doc.nodes[dstId]) {
      return null;
    }
    if (!doc.relationships) {
      doc.relationships = [];
    }
    if (!doc.relationships.some((r) => r.id === cleanId)) {
      const relNotes = proposal.rationale?.trim()
        ? {
            notesHtml: escapePlainTextToNoteParagraph(proposal.rationale.trim()),
            links: [],
            branchImages: [],
          }
        : undefined;
      doc.relationships.push({
        id: cleanId,
        sourceNodeId: srcId,
        targetNodeId: dstId,
        label: cleanTitle,
        color: proposal.authorColor?.trim() || '#6366f1',
        style: {
          lineStyle: 'dashed',
          arrowEnds: 'end',
        },
        ...(relNotes ? { attachments: relNotes } : {}),
        ...(proposal.sourceAnchor
          ? { pluginData: { sourceAnchor: structuredClone(proposal.sourceAnchor) } }
          : {}),
      });
    }
    return { graftedEntityId: cleanId, graftedKind: 'relationship' };
  }

  // 3. Отблеск на Поверхности Горизонта или кристаллизация общего Мы-Намерения
  if (proposal.morphology === 'horizon-whisper') {
    doc.meta.horizon = ensureHorizonMeta(doc.meta.horizon);
    if (!proposal.contextSurface?.trim() && !doc.meta.horizon.intention?.trim()) {
      doc.meta.horizon.intention = cleanTitle;
      return { graftedEntityId: cleanId, graftedKind: 'intention' };
    }
    if (!doc.meta.horizon.possibilities.some((p) => p.id === cleanId)) {
      const now = new Date().toISOString();
      const validSources = Array.from(
        new Set((proposal.sourceNodeIds ?? []).filter((id) => Boolean(doc.nodes[id]))),
      );
      const cleanSeeds = (proposal.childSeeds ?? []).map((s) => s.trim()).filter(Boolean);
      doc.meta.horizon.possibilities.push({
        id: cleanId,
        contextSurface: proposal.contextSurface?.trim() || 'Общий контекст',
        title: cleanTitle,
        ...(proposal.rationale?.trim() ? { summary: proposal.rationale.trim() } : {}),
        sourceNodeIds: validSources,
        ...(cleanSeeds.length > 0 ? { suggestedSeeds: cleanSeeds } : {}),
        state: 'latent',
        createdAt: proposal.createdAt || now,
        updatedAt: now,
      });
    }
    return { graftedEntityId: cleanId, graftedKind: 'possibility' };
  }

  // 4. Прививка органического ростка ветви ('branch-sprout')
  const parent =
    (proposal.anchorNodeId && doc.nodes[proposal.anchorNodeId]) ||
    (doc.rootIds[0] ? doc.nodes[doc.rootIds[0]] : undefined);
  if (!parent) return null;
  if (doc.nodes[cleanId]) {
    return { graftedEntityId: cleanId, graftedKind: 'node' };
  }

  const siblingCount = parent.childrenIds.length;
  const centralRoot = doc.rootIds[0] ? doc.nodes[doc.rootIds[0]] : undefined;
  const side =
    parent.kind === 'central'
      ? siblingCount % 2 === 0
        ? 1
        : -1
      : parent.geometry.x < (centralRoot?.geometry.x ?? 0)
        ? -1
        : 1;
  const stepX = parent.kind === 'central' ? 235 : 195;
  const offsetY =
    siblingCount === 0
      ? 0
      : (Math.ceil(siblingCount / 2) * 68) * (siblingCount % 2 === 0 ? -1 : 1);

  const child = createChildNode({
    doc,
    id: cleanId,
    parentId: parent.id,
    kind: 'organic',
    text: cleanTitle,
    x: Math.round(parent.geometry.x + side * stepX),
    y: Math.round(parent.geometry.y + offsetY),
  });
  if (proposal.rationale?.trim()) {
    child.attachments.notesHtml = escapePlainTextToNoteParagraph(proposal.rationale.trim());
  }
  if (proposal.sourceAnchor) {
    child.pluginData = {
      ...child.pluginData,
      sourceAnchor: structuredClone(proposal.sourceAnchor),
    };
  }
  doc.nodes[child.id] = child;
  parent.childrenIds.push(child.id);

  const subSeeds = (proposal.childSeeds ?? []).map((s) => s.trim()).filter(Boolean);
  subSeeds.forEach((seedText, idx) => {
    const subChild = createChildNode({
      doc,
      parentId: child.id,
      kind: 'organic',
      text: seedText,
      idHint: { entity: 'node', origin: 'crystallized', traits: ['organic'] },
      x: Math.round(child.geometry.x + side * 175),
      y: Math.round(child.geometry.y + (idx - (subSeeds.length - 1) / 2) * 56),
      branchColor: child.style.branchColor,
    });
    doc.nodes[subChild.id] = subChild;
    child.childrenIds.push(subChild.id);
  });

  return { graftedEntityId: child.id, graftedKind: 'node' };
}

const BALANCED_SECTOR_ANGLES_RAD = [
  0,
  Math.PI,
  -Math.PI / 2,
  Math.PI / 2,
  -Math.PI / 4,
  (3 * Math.PI) / 4,
  Math.PI / 4,
  (-3 * Math.PI) / 4,
] as const;

/**
 * Вычисляет устойчивый угловой сектор орбитальной Личной поляны участника (-PI..PI],
 * разводя участников по противоположным сторонам сада без столкновений.
 */
export function computeParticipantSectorAngleRad(
  participantId: string,
  preferredSlotIndex?: number,
): number {
  if (
    preferredSlotIndex !== undefined &&
    preferredSlotIndex >= 0 &&
    preferredSlotIndex < BALANCED_SECTOR_ANGLES_RAD.length
  ) {
    return BALANCED_SECTOR_ANGLES_RAD[preferredSlotIndex]!;
  }
  let hash = 2166136261;
  for (let i = 0; i < participantId.length; i += 1) {
    hash ^= participantId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const idx = (hash >>> 0) % BALANCED_SECTOR_ANGLES_RAD.length;
  return BALANCED_SECTOR_ANGLES_RAD[idx]!;
}

/**
 * Вычисляет центр и радиус орбитальной Личной поляны в открытой почве вокруг основного дерева карты.
 */
export function computePersonalGladeOrbitCenter(
  doc: Pick<MapDocument, 'rootIds' | 'nodes'>,
  sectorAngleRad: number,
): { x: number; y: number; radius: number } {
  const rootNode = doc.rootIds[0] ? doc.nodes[doc.rootIds[0]] : undefined;
  const cx = rootNode?.geometry.x ?? 0;
  const cy = rootNode?.geometry.y ?? 0;

  let maxDx = 180;
  let maxDy = 130;
  const rootSet = new Set(doc.rootIds);

  for (const node of Object.values(doc.nodes)) {
    // Учитываем только узлы основного дерева, чтобы сами поляны не раздували радиус орбиты рекурсивно
    if (node.parentId === null && !rootSet.has(node.id)) continue;
    maxDx = Math.max(maxDx, Math.abs(node.geometry.x - cx));
    maxDy = Math.max(maxDy, Math.abs(node.geometry.y - cy));
  }

  const orbitRx = Math.min(1450, Math.max(540, maxDx + 320));
  const orbitRy = Math.min(1080, Math.max(380, maxDy + 250));

  return {
    x: Math.round(cx + Math.cos(sectorAngleRad) * orbitRx),
    y: Math.round(cy + Math.sin(sectorAngleRad) * orbitRy),
    radius: 230,
  };
}

/**
 * Вычисляет координаты очередного семени внутри орбитальной Личной поляны без перекрытий с соседними семенами.
 */
export function computePersonalGladeSeedPosition(
  doc: Pick<MapDocument, 'rootIds' | 'nodes'>,
  sectorAngleRad: number,
  seedIndex: number,
): Point {
  const center = computePersonalGladeOrbitCenter(doc, sectorAngleRad);
  if (seedIndex <= 0) {
    return { x: center.x, y: center.y };
  }
  // Спираль Фибоначчи (золотой угол ~2.39996 рад) внутри радиуса поляны
  const goldenAngle = 2.399963229728653;
  const ringDist = Math.min(center.radius - 28, 72 * Math.sqrt(seedIndex));
  const theta = sectorAngleRad + seedIndex * goldenAngle;
  return {
    x: Math.round(center.x + Math.cos(theta) * ringDist),
    y: Math.round(center.y + Math.sin(theta) * (ringDist * 0.78)),
  };
}

/**
 * Собирает идентификаторы негруппированных «сырых» пузырей для намечивания Эфирных созвездий в `FastCaptureView`:
 * прямые листовые дети целевого узла-прицела (без собственных поддеревьев) + свободные семена на открытой почве холста.
 * Если текущий прицел стоит на самом листовом пузыре, автоматически поднимается к его родителю или корню карты.
 */
export function collectUngroupedCaptureBubbleIds(
  doc: Pick<MapDocument, 'rootIds' | 'nodes'>,
  targetParentId?: string,
): { anchorParentId: string; bubbleIds: string[] } {
  const rootSet = new Set(doc.rootIds);
  const defaultRootId = doc.rootIds[0] ?? '';
  let anchorId = targetParentId && doc.nodes[targetParentId] ? targetParentId : defaultRootId;
  const anchorNode = doc.nodes[anchorId];

  if (anchorNode && anchorNode.childrenIds.length === 0 && anchorNode.parentId) {
    anchorId = anchorNode.parentId;
  }

  const collectForAnchor = (pid: string): string[] => {
    const parent = doc.nodes[pid];
    if (!parent) return [];
    const out: string[] = [];
    for (const cid of parent.childrenIds) {
      const child = doc.nodes[cid];
      if (!child || child.locked || rootSet.has(cid)) continue;
      if (child.childrenIds.length === 0) {
        out.push(cid);
      }
    }
    if (rootSet.has(pid)) {
      for (const node of Object.values(doc.nodes)) {
        if (node.parentId === null && !rootSet.has(node.id) && !node.locked) {
          out.push(node.id);
        }
      }
    }
    return Array.from(new Set(out));
  };

  let bubbleIds = collectForAnchor(anchorId);
  if (bubbleIds.length < 2 && anchorId !== defaultRootId && defaultRootId) {
    anchorId = defaultRootId;
    bubbleIds = collectForAnchor(defaultRootId);
  }

  return { anchorParentId: anchorId, bubbleIds };
}

const SPEECH_FILLER_PREFIX_RE =
  /^(?:эм+|мм+|ну|короче(?:\s+говоря)?|значит|так\s+сказать|в\s+общем|слушай|смотри|далее|плюс|также|и\s+ещё|а\s+ещё|uh+|um+|like|so|also|and\s+then)(?=[\s,.:;-]|$)[\s,.:;-]*/iu;

/**
 * Детерминированно нарезает непрерывный голосовой транскрипт или устный поток мыслей
 * на лаконичные атомарные семена-пузыри (`0` токенов, `0 мс`, работает полностью офлайн).
 */
export function splitSpeechTranscriptIntoAtomicSeeds(
  transcript: string,
  maxSeeds = 16,
): string[] {
  const normalized = transcript.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const rawChunks = normalized
    .split(
      /(?:[.!?;]+|\n+|\s+—\s+|\s+\/\s+|,\s+(?:а\s+также|при\s+этом|кроме\s+того|плюс\s+к\s+этому|и\s+ещё|а\s+ещё|во-первых|во-вторых|в-третьих|далее|затем|plus|also|moreover)\s+)/i,
    )
    .map((chunk) => chunk.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const seenLower = new Set<string>();
  const seeds: string[] = [];

  for (const raw of rawChunks) {
    if (seeds.length >= maxSeeds) break;
    let cleaned = raw
      .replace(/^[-*•\d.)\s]+/, '')
      .replace(/[.,;:!?]+$/, '')
      .trim();
    while (SPEECH_FILLER_PREFIX_RE.test(cleaned)) {
      cleaned = cleaned.replace(SPEECH_FILLER_PREFIX_RE, '').trim();
    }

    if (cleaned.length < 2) continue;
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    const key = cleaned.toLowerCase();
    if (seenLower.has(key)) continue;
    seenLower.add(key);
    seeds.push(cleaned);
  }

  return seeds;
}

/**
 * Атомарно прививает подтверждённые автором Эфирные созвездия (`BubbleConstellationDraft[]`) в граф `MapDocument`,
 * создавая родительские узлы кластеров С СОХРАНЕНИЕМ исходного `constellation.id` (включая `Authority ProID`)
 * и переподвешивая в них выбранные сырые пузыри.
 */
export function graftBubbleConstellationsIntoDocument(
  doc: MapDocument,
  constellations: readonly BubbleConstellationDraft[],
): string[] {
  const rootSet = new Set(doc.rootIds);
  const claimedMemberIds = new Set<string>();
  const createdClusterIds: string[] = [];

  for (const idxConstellation of constellations) {
    const cleanTitle = idxConstellation.title.trim();
    if (!cleanTitle) continue;

    const parentId =
      idxConstellation.parentId && doc.nodes[idxConstellation.parentId]
        ? idxConstellation.parentId
        : (doc.rootIds[0] ?? '');
    const parentNode = doc.nodes[parentId];
    if (!parentNode || parentNode.locked) continue;

    const validMembers = Array.from(new Set(idxConstellation.memberNodeIds)).filter((mid) => {
      if (claimedMemberIds.has(mid) || mid === parentId || rootSet.has(mid)) return false;
      const member = doc.nodes[mid];
      if (!member || member.locked) return false;
      // Защита от циклов: нельзя вложить предка parentId внутрь его потомка
      const memberSubtree = new Set(getSubtreeIds(doc, mid, true));
      return !memberSubtree.has(parentId);
    });

    if (validMembers.length === 0) continue;

    const desiredId = idxConstellation.id?.trim();
    const preservedId = desiredId && !doc.nodes[desiredId] ? desiredId : undefined;
    const existingRootChildren = parentNode.childrenIds.length;
    const side = existingRootChildren % 2 === 0 ? 1 : -1;

    const clusterNode = createChildNode({
      doc,
      id: preservedId,
      parentId,
      kind: 'organic',
      text: cleanTitle,
      x: parentNode.geometry.x + side * 230,
      y: parentNode.geometry.y + (Math.floor(existingRootChildren / 2) - 1) * 92,
      ...(idxConstellation.color ? { branchColor: idxConstellation.color } : {}),
    });

    if (idxConstellation.rationale?.trim()) {
      clusterNode.attachments.notesHtml = escapePlainTextToNoteParagraph(
        idxConstellation.rationale.trim(),
      );
    }

    doc.nodes[clusterNode.id] = clusterNode;
    parentNode.collapsed = false;
    parentNode.childrenIds.push(clusterNode.id);

    for (const mid of validMembers) {
      claimedMemberIds.add(mid);
      const member = doc.nodes[mid]!;
      if (member.parentId && doc.nodes[member.parentId]) {
        const oldParent = doc.nodes[member.parentId]!;
        oldParent.childrenIds = oldParent.childrenIds.filter((cid) => cid !== mid);
      }
      member.parentId = clusterNode.id;
      if (member.presentation === 'sticky-note') {
        member.presentation = undefined;
      }
      member.projection = undefined;
      member.geometry.capturePos = undefined;
      member.geometry.controlPoints = undefined;
      member.geometry.quadrantSlot = undefined;
      clusterNode.childrenIds.push(mid);

      for (const sid of getSubtreeIds(doc, mid, true)) {
        const sub = doc.nodes[sid];
        if (sub) {
          sub.style.branchColor = clusterNode.style.branchColor;
        }
      }
    }

    createdClusterIds.push(clusterNode.id);
  }

  return createdClusterIds;
}

/**
 * Засевает пачку атомарных пузырей из голосового или текстового потока под целевой узел карты,
 * сохраняя предварительно выданные `seed.id` (включая серверные `Authority ProID`).
 */
export function seedAtomicBubblesIntoDocument(
  doc: MapDocument,
  params: {
    targetParentId: string;
    seeds: readonly AtomicVoiceSeedDraft[];
  },
): string[] {
  const parentId =
    params.targetParentId && doc.nodes[params.targetParentId]
      ? params.targetParentId
      : (doc.rootIds[0] ?? '');
  const parent = doc.nodes[parentId];
  if (!parent || parent.locked) return [];

  const createdIds: string[] = [];
  parent.collapsed = false;

  for (const seed of params.seeds) {
    const cleanText = seed.text.trim();
    if (!cleanText) continue;
    const preservedId = seed.id?.trim() && !doc.nodes[seed.id.trim()] ? seed.id.trim() : undefined;
    const idx = parent.childrenIds.length;
    const side = parent.kind === 'central' ? (idx % 2 === 0 ? 1 : -1) : parent.geometry.x < 0 ? -1 : 1;
    const child = createChildNode({
      doc,
      id: preservedId,
      parentId,
      kind: 'organic',
      text: cleanText,
      x: parent.geometry.x + side * (parent.kind === 'central' ? 220 : 180),
      y: parent.geometry.y + (idx - 1) * 58,
      ...(parent.kind !== 'central' ? { branchColor: parent.style.branchColor } : {}),
    });
    doc.nodes[child.id] = child;
    parent.childrenIds.push(child.id);
    createdIds.push(child.id);
  }

  return createdIds;
}

function stripNoteHtmlToPlain(rawHtml: string | undefined): string {
  if (!rawHtml || !rawHtml.trim()) return '';
  return rawHtml
    .replace(/<\s*(?:br|\/p|\/div|\/li|\/h[1-6])\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function sanitizeArtifactFileSlug(rawTitle: string, format: BranchArtifactFormat): string {
  const prefix =
    format === 'rfc-spec'
      ? 'RFC'
      : format === 'adr-decision'
        ? 'ADR'
        : format === 'action-plan'
          ? 'Plan'
          : 'Brief';
  const cleaned = rawTitle
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 56);
  return `${prefix}_${cleaned || 'Branch'}.md`;
}

/**
 * Детерминированно собирает чистовой Markdown-артефакт (`RFC`, `ADR`, `Резюме`, `План действий`)
 * из выбранной ветви или мульти-выделения со всеми заметками, якорями первоисточников и перекрёстными связями (`0` токенов, работает в `Air-Gapped`).
 */
export function compileSubtreeDeterministicMarkdown(params: {
  doc: MapDocument;
  focusNodeIds: readonly string[];
  format: BranchArtifactFormat;
  customInstruction?: string;
}): {
  title: string;
  fileName: string;
  markdown: string;
  referencedNodeIds: string[];
} {
  const { doc, focusNodeIds, format, customInstruction } = params;
  const validFocus = Array.from(
    new Set(focusNodeIds.filter((id) => Boolean(doc.nodes[id]))),
  );
  const seedRoots = validFocus.length > 0 ? validFocus : doc.rootIds.slice(0, 1);

  // Оставляем только верхние корни поддеревьев, чтобы не дублировать вложенные узлы
  const focusSet = new Set(seedRoots);
  const topRoots = seedRoots.filter((id) => {
    let cur = doc.nodes[id]?.parentId ?? null;
    while (cur) {
      if (focusSet.has(cur)) return false;
      cur = doc.nodes[cur]?.parentId ?? null;
    }
    return Boolean(doc.nodes[id]);
  });

  const primaryNode = topRoots[0] ? doc.nodes[topRoots[0]] : undefined;
  const baseTitle =
    topRoots.length === 1 && primaryNode
      ? primaryNode.text?.trim() || resolveEffectiveMapTitle(doc)
      : topRoots.length > 1
        ? `${resolveEffectiveMapTitle(doc)} (${topRoots.length} ветв.)`
        : resolveEffectiveMapTitle(doc);

  const formatHeading =
    format === 'rfc-spec'
      ? `RFC: ${baseTitle}`
      : format === 'adr-decision'
        ? `ADR: ${baseTitle}`
        : format === 'action-plan'
          ? `План действий: ${baseTitle}`
          : baseTitle;

  const referencedIds: string[] = [];
  const referencedSet = new Set<string>();
  const recordRef = (nodeId: string) => {
    if (!referencedSet.has(nodeId)) {
      referencedSet.add(nodeId);
      referencedIds.push(nodeId);
    }
  };

  const renderNodeLines = (nodeId: string, depth: number): string[] => {
    const node = doc.nodes[nodeId];
    if (!node) return [];
    recordRef(nodeId);

    const titleText =
      resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation)
        .replace(/\s+/g, ' ')
        .trim() || 'Узел';
    const noteText = stripNoteHtmlToPlain(node.attachments?.notesHtml);
    const sourceAnchor = node.pluginData?.sourceAnchor as DocumentSourceAnchor | undefined;

    const lines: string[] = [];
    if (depth === 0) {
      lines.push(`### ${titleText}`);
      if (noteText) {
        lines.push('', noteText);
      }
      if (sourceAnchor?.fileName) {
        lines.push(
          '',
          `> 📄 *Источник: «${sourceAnchor.fileName}»*${
            sourceAnchor.quoteExcerpt ? ` — «${sourceAnchor.quoteExcerpt}»` : ''
          }`,
        );
      }
    } else {
      const indent = '  '.repeat(Math.max(0, depth - 1));
      const bulletPrefix = format === 'action-plan' ? `${indent}- [ ] ` : `${indent}- `;
      lines.push(`${bulletPrefix}**${titleText}**`);
      if (noteText) {
        for (const nl of noteText.split('\n')) {
          if (nl.trim()) {
            lines.push(`${indent}  ${nl.trim()}`);
          }
        }
      }
      if (sourceAnchor?.fileName) {
        lines.push(
          `${indent}  *(Источник: «${sourceAnchor.fileName}»${
            sourceAnchor.quoteExcerpt ? ` — «${sourceAnchor.quoteExcerpt}»` : ''
          })*`,
        );
      }
    }

    for (const cid of node.childrenIds) {
      lines.push(...renderNodeLines(cid, depth + 1));
    }
    return lines;
  };

  const bodySections: string[] = [];
  for (const rid of topRoots) {
    bodySections.push(renderNodeLines(rid, 0).join('\n'));
  }

  const relevantRels = (doc.relationships ?? []).filter(
    (rel) => referencedSet.has(rel.sourceNodeId) || referencedSet.has(rel.targetNodeId),
  );

  const intention = doc.meta.horizon?.intention?.trim();
  const activeGoal = resolveActiveGoalLabel(doc);
  const facets = doc.meta.horizon?.facets ?? [];

  const mdParts: string[] = [`# ${formatHeading}`, ''];

  if (format === 'adr-decision') {
    mdParts.push(
      '- **Статус:** Предложено (собрано из живого графа MindMapix)',
      `- **Карта-источник:** ${resolveEffectiveMapTitle(doc)}`,
    );
    if (intention) mdParts.push(`- **Мы-Намерение:** ${intention}`);
    if (activeGoal) mdParts.push(`- **Целевой ориентир:** ${activeGoal.label}`);
    mdParts.push('');
    mdParts.push('## 1. Контекст и предпосылки');
    if (facets.length > 0) {
      for (const f of facets) {
        mdParts.push(`- **${f.participantName}:** ${f.lensNote || f.opticId || 'в круге'}`);
      }
    } else {
      mdParts.push(
        intention ||
          `Архитектурное решение выкристаллизовано в ходе проработки ветви «${baseTitle}».`,
      );
    }
    if (customInstruction?.trim()) {
      mdParts.push('', `> Фокус сборки: ${customInstruction.trim()}`);
    }
    mdParts.push('', '## 2. Принятое решение и структура', '', bodySections.join('\n\n'));
  } else if (format === 'rfc-spec') {
    mdParts.push(`> **Карта:** ${resolveEffectiveMapTitle(doc)}`);
    if (intention) mdParts.push(`> **Мы-Намерение:** ${intention}`);
    if (activeGoal) mdParts.push(`> **Цель:** ${activeGoal.label}`);
    if (customInstruction?.trim()) mdParts.push(`> **Фокус:** ${customInstruction.trim()}`);
    mdParts.push('', '## 1. Назначение и контекст');
    mdParts.push(
      intention || `Техническое предложение по развитию направления «${baseTitle}».`,
    );
    if (facets.length > 0) {
      mdParts.push('', '### Грани участников круга');
      for (const f of facets) {
        mdParts.push(`- **${f.participantName}:** ${f.lensNote || f.opticId || 'в круге'}`);
      }
    }
    mdParts.push('', '## 2. Архитектура и ключевые тезисы', '', bodySections.join('\n\n'));
  } else if (format === 'action-plan') {
    if (intention || activeGoal) {
      mdParts.push(
        `> **Ориентир:** ${activeGoal?.label || intention}`,
        '',
      );
    }
    mdParts.push('## Шаги и задачи по ветви', '', bodySections.join('\n\n'));
  } else {
    if (intention) {
      mdParts.push(`> **Мы-Намерение:** ${intention}`);
    }
    if (activeGoal) {
      mdParts.push(`> **Текущая Цель:** ${activeGoal.label}`);
    }
    if (intention || activeGoal) {
      mdParts.push('');
    }
    mdParts.push('## Ключевая структура', '', bodySections.join('\n\n'));
  }

  if (relevantRels.length > 0) {
    mdParts.push('', '## Системные связи и зависимости', '');
    for (const rel of relevantRels) {
      const fromText = doc.nodes[rel.sourceNodeId]?.text?.trim() || rel.sourceNodeId;
      const toText = doc.nodes[rel.targetNodeId]?.text?.trim() || rel.targetNodeId;
      const label = rel.label?.trim() ? ` — *${rel.label.trim()}*` : '';
      mdParts.push(`- **${fromText}** → **${toText}**${label}`);
    }
  }

  return {
    title: formatHeading,
    fileName: sanitizeArtifactFileSlug(baseTitle, format),
    markdown: `${mdParts.join('\n').trim()}\n`,
    referencedNodeIds: referencedIds,
  };
}

/**
 * Детерминированно синтезирует кандидатов общего `Мы-Намерения` из личных граней участников (`ParticipantFacet[]`)
 * и ведущих ветвей карты (используется как мгновенный fallback при отсутствии внешнего LLM).
 */
export function buildDeterministicWeIntentionCandidates(
  doc: MapDocument,
): WeIntentionCandidateDraft[] {
  const title = resolveEffectiveMapTitle(doc);
  const facets = (doc.meta.horizon?.facets ?? []).filter((f) =>
    Boolean(f.lensNote?.trim() || f.opticId?.trim()),
  );
  const rootId = doc.rootIds[0];
  const rootNode = rootId ? doc.nodes[rootId] : undefined;
  const topBranches = (rootNode?.childrenIds ?? [])
    .map((cid) => doc.nodes[cid])
    .filter((n): n is NonNullable<typeof n> => Boolean(n && n.text?.trim()))
    .slice(0, 3);
  const sourceNodeIds =
    topBranches.length > 0
      ? topBranches.map((b) => b.id)
      : rootId
        ? [rootId]
        : [];

  const candidates: WeIntentionCandidateDraft[] = [];

  if (facets.length >= 2) {
    const lensSummary = facets
      .slice(0, 3)
      .map((f) => f.lensNote?.trim() || f.opticId?.trim())
      .filter(Boolean)
      .join(' и ');
    candidates.push({
      intention: `Соединить в «${title}» ${lensSummary} без потери целостности поля`,
      rationale: `Интегрирует личные грани участников (${facets
        .map((f) => f.participantName)
        .join(', ')}) в общее ядро.`,
      sourceNodeIds,
    });
  } else if (facets.length === 1) {
    const singleLens = facets[0]!.lensNote?.trim() || facets[0]!.opticId?.trim();
    candidates.push({
      intention: `Раскрыть «${title}» через фокус на «${singleLens}»`,
      rationale: `Опирается на заявленную грань (${facets[0]!.participantName}) и ключевые ветви карты.`,
      sourceNodeIds,
    });
  }

  if (topBranches.length >= 2) {
    candidates.push({
      intention: `Выстроить целостную архитектуру «${title}» на стыке «${topBranches[0]!.text.trim()}» и «${topBranches[1]!.text.trim()}»`,
      rationale: 'Кристаллизовано из ведущих опорных направлений графа.',
      sourceNodeIds,
    });
  } else {
    candidates.push({
      intention: `Прояснить системное ядро и точки роста пространства «${title}»`,
      rationale: 'Опорный вектор исследования карты.',
      sourceNodeIds,
    });
  }

  return candidates.slice(0, 3);
}
