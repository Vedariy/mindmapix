// SPDX-License-Identifier: MIT

import { applySmartLayoutInPlace } from '../layout/smartLayout';
import { getNodeContent, resolveContentDisplaySummary } from './content';
import {
  type FreeNoteTone,
  createChildNode,
  createEmptyMapDocument,
  createFreeNode,
  createId,
  resolveEffectiveMapTitle,
} from './document';
import {
  DEFAULT_WORKSPACE_ID,
  type HorizonPossibility,
  type MapDocument,
  type MapHorizonMeta,
  type MapRootOriginLink,
  type RootNodeAnchor,
  type SeedPlantingMode,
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
