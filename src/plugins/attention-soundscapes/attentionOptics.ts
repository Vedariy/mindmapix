// SPDX-License-Identifier: Apache-2.0

import { getSubtreeIds, isFreeRootNode } from '../../core/model/document';
import type { MapDocument, Relationship } from '../../core/model/types';
import type {
  CanvasAttentionMaskInput,
  ResolvedCanvasAttentionMask,
} from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import { COGNITIVE_ATTENTION_MODES, clamp01 } from './soundscapePresets';
import type {
  AttentionFocusDocData,
  CognitiveAttentionModeId,
  CognitiveVisualOpticsProfile,
  SpotlightSubtreeScope,
  SpotlightTargetMode,
} from './soundscapeTypes';

export const ATTENTION_FOCUS_DOC_NAMESPACE = 'attentionFocus';

export const COGNITIVE_VISUAL_OPTICS: Record<
  CognitiveAttentionModeId,
  CognitiveVisualOpticsProfile
> = {
  focused: {
    modeId: 'focused',
    opticsLabel: 'Узкий луч',
    opticsSummary:
      'Максимальное отсечение визуального шума: в фокусе только активная ветвь и тонкая нить контекста к ядру карты.',
    basePeripheralOpacity: 0.16,
    ancestorLineageOpacity: 0.74,
    siblingOpacity: 0.16,
    crossRelationshipOpacity: 0.22,
    crossTargetNodeOpacity: 0.16,
    unanchoredFreeNotesOpacity: 0.16,
    useTopologicalGradient: false,
    haloOpacity: 0.16,
  },
  convergent: {
    modeId: 'convergent',
    opticsLabel: 'Контур синтеза',
    opticsSummary:
      'Подсвечивает поддерево, полутон соседних альтернатив одного яруса, привязанные листки и прямые зависимости.',
    basePeripheralOpacity: 0.24,
    ancestorLineageOpacity: 0.88,
    siblingOpacity: 0.54,
    crossRelationshipOpacity: 0.9,
    crossTargetNodeOpacity: 0.74,
    unanchoredFreeNotesOpacity: 0.24,
    useTopologicalGradient: false,
    haloOpacity: 0.18,
  },
  divergent: {
    modeId: 'divergent',
    opticsLabel: 'Ассоциативное поле',
    opticsSummary:
      'Проявляет перекрёстные мосты к далёким ветвям-резонаторам и оставляет открытыми все свободные листки-семена на холсте.',
    basePeripheralOpacity: 0.32,
    ancestorLineageOpacity: 0.8,
    siblingOpacity: 0.44,
    crossRelationshipOpacity: 1.0,
    crossTargetNodeOpacity: 0.88,
    unanchoredFreeNotesOpacity: 0.82,
    useTopologicalGradient: false,
    haloOpacity: 0.22,
  },
  creative: {
    modeId: 'creative',
    opticsLabel: 'Градиентный ореол',
    opticsSummary:
      'Плавное затухание внимания по топологическим шагам графа без жёстких границ с мягким ореолом созерцания.',
    basePeripheralOpacity: 0.36,
    ancestorLineageOpacity: 0.86,
    siblingOpacity: 0.64,
    crossRelationshipOpacity: 0.86,
    crossTargetNodeOpacity: 0.78,
    unanchoredFreeNotesOpacity: 0.58,
    useTopologicalGradient: true,
    haloOpacity: 0.28,
  },
};

export function getAttentionFocusDocData(doc: MapDocument): AttentionFocusDocData {
  const raw = doc.pluginData?.[ATTENTION_FOCUS_DOC_NAMESPACE];
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const rec = raw as Record<string, unknown>;
  const anchorNodeIds = Array.isArray(rec.anchorNodeIds)
    ? rec.anchorNodeIds.filter(
        (id): id is string => typeof id === 'string' && Boolean(doc.nodes[id]),
      )
    : undefined;
  const intentionNote =
    typeof rec.intentionNote === 'string' && rec.intentionNote.trim().length > 0
      ? rec.intentionNote
      : undefined;
  return {
    anchorNodeIds: anchorNodeIds && anchorNodeIds.length > 0 ? anchorNodeIds : undefined,
    intentionNote,
  };
}

export function getValidIntentionAnchorIds(doc: MapDocument): string[] {
  return getAttentionFocusDocData(doc).anchorNodeIds ?? [];
}

export function isNodeIntentionAnchor(doc: MapDocument, nodeId: string): boolean {
  const ids = getValidIntentionAnchorIds(doc);
  return ids.includes(nodeId);
}

export function setIntentionAnchorNodes(
  editor: EditorController,
  nodeIds: string[],
): void {
  const doc = editor.store.state.doc;
  const valid = Array.from(new Set(nodeIds.filter((id) => Boolean(doc.nodes[id]))));
  const prev = getAttentionFocusDocData(doc);
  if (valid.length === 0 && !prev.intentionNote) {
    editor.setDocPluginData(ATTENTION_FOCUS_DOC_NAMESPACE, null);
    return;
  }
  editor.setDocPluginData(ATTENTION_FOCUS_DOC_NAMESPACE, {
    anchorNodeIds: valid.length > 0 ? valid : undefined,
    intentionNote: prev.intentionNote,
  });
}

export function toggleIntentionAnchorNodes(
  editor: EditorController,
  nodeIds: string[],
): boolean {
  const doc = editor.store.state.doc;
  const validTargets = Array.from(new Set(nodeIds.filter((id) => Boolean(doc.nodes[id]))));
  if (validTargets.length === 0) return false;

  const existing = new Set(getValidIntentionAnchorIds(doc));
  const allAlreadyAnchored = validTargets.every((id) => existing.has(id));

  if (allAlreadyAnchored) {
    for (const id of validTargets) existing.delete(id);
  } else {
    for (const id of validTargets) existing.add(id);
  }

  const next = Array.from(existing);
  setIntentionAnchorNodes(editor, next);
  return !allAlreadyAnchored;
}

export function clearIntentionAnchors(editor: EditorController): void {
  const prev = getAttentionFocusDocData(editor.store.state.doc);
  if (!prev.intentionNote) {
    editor.setDocPluginData(ATTENTION_FOCUS_DOC_NAMESPACE, null);
  } else {
    editor.setDocPluginData(ATTENTION_FOCUS_DOC_NAMESPACE, {
      anchorNodeIds: undefined,
      intentionNote: prev.intentionNote,
    });
  }
}

export function setMapIntentionNote(editor: EditorController, note: string): void {
  const doc = editor.store.state.doc;
  const prev = getAttentionFocusDocData(doc);
  const trimmed = note.trim();
  if (!trimmed && (!prev.anchorNodeIds || prev.anchorNodeIds.length === 0)) {
    editor.setDocPluginData(ATTENTION_FOCUS_DOC_NAMESPACE, null);
    return;
  }
  editor.setDocPluginData(ATTENTION_FOCUS_DOC_NAMESPACE, {
    anchorNodeIds: prev.anchorNodeIds,
    intentionNote: note.length > 0 ? note : undefined,
  });
}

/**
 * Пересчитывает базовую прозрачность периферии с учётом пользовательского регулятора глубины [0.2..1.0].
 * При эталонном значении 0.75 возвращает точную константу когнитивного профиля.
 */
export function computeEffectivePeripheralOpacity(
  basePeripheralOpacity: number,
  intensity: number,
): number {
  const clamped = Math.max(0.2, Math.min(1, Number.isFinite(intensity) ? intensity : 0.75));
  if (Math.abs(clamped - 0.75) < 0.005) {
    return basePeripheralOpacity;
  }
  if (clamped > 0.75) {
    const t = (clamped - 0.75) / 0.25;
    const deepest = Math.max(0.06, basePeripheralOpacity * 0.52);
    return Math.round((basePeripheralOpacity + (deepest - basePeripheralOpacity) * t) * 100) / 100;
  }
  const t = (0.75 - clamped) / 0.55;
  const lightest = Math.max(basePeripheralOpacity, 0.68);
  return Math.round((basePeripheralOpacity + (lightest - basePeripheralOpacity) * t) * 100) / 100;
}

export interface ResolveCognitiveSpotlightParams extends CanvasAttentionMaskInput {
  spotlightEnabled: boolean;
  cognitiveMode: CognitiveAttentionModeId;
  targetMode: SpotlightTargetMode;
  scope: SpotlightSubtreeScope;
  intensity: number;
  hoverPeekEnabled: boolean;
}

export function resolveFocusRootIds(params: {
  doc: MapDocument;
  selectedNodeIds: string[];
  viewMode: CanvasAttentionMaskInput['viewMode'];
  captureTargetId?: string | null;
  targetMode: SpotlightTargetMode;
  anchorNodeIds: string[];
}): string[] {
  const { doc, selectedNodeIds, viewMode, captureTargetId, targetMode, anchorNodeIds } = params;
  const rawSelection =
    viewMode === 'capture' && selectedNodeIds.length === 0 && captureTargetId
      ? [captureTargetId]
      : selectedNodeIds;
  const validSelection = rawSelection.filter((id) => Boolean(doc.nodes[id]));
  const validAnchors = anchorNodeIds.filter((id) => Boolean(doc.nodes[id]));

  if (targetMode === 'selection') {
    return Array.from(new Set(validSelection));
  }
  if (targetMode === 'anchor') {
    return Array.from(new Set(validAnchors.length > 0 ? validAnchors : validSelection));
  }
  // 'hybrid': удерживает и якорь намерения, и текущую выделенную ветвь
  return Array.from(new Set([...validAnchors, ...validSelection]));
}

/**
 * Вычисляет графовую маску визуального внимания (Spotlight / Focus Subtree Dimming) за O(V + E).
 */
export function resolveCognitiveAttentionMask(
  params: ResolveCognitiveSpotlightParams,
): ResolvedCanvasAttentionMask | null {
  const {
    doc,
    selectedNodeIds,
    hoveredNodeId,
    editingNodeId,
    viewMode,
    captureTargetId,
    spotlightEnabled,
    cognitiveMode,
    targetMode,
    scope,
    intensity,
    hoverPeekEnabled,
  } = params;

  if (!spotlightEnabled) return null;

  const anchorList = getValidIntentionAnchorIds(doc);
  const focusRootsList = resolveFocusRootIds({
    doc,
    selectedNodeIds,
    viewMode,
    captureTargetId,
    targetMode,
    anchorNodeIds: anchorList,
  });

  if (focusRootsList.length === 0) {
    return null;
  }

  const profile = COGNITIVE_VISUAL_OPTICS[cognitiveMode] ?? COGNITIVE_VISUAL_OPTICS.focused;
  const modeMeta = COGNITIVE_ATTENTION_MODES[cognitiveMode] ?? COGNITIVE_ATTENTION_MODES.focused;
  const peripheralOpacity = computeEffectivePeripheralOpacity(
    profile.basePeripheralOpacity,
    intensity,
  );

  const anchorSet = new Set(anchorList);
  const focusRootSet = new Set(focusRootsList);
  const coreFocusSet = new Set<string>();
  const nodeWeights = new Map<string, number>();

  const raiseWeight = (nodeId: string, weight: number) => {
    if (!doc.nodes[nodeId]) return;
    const prev = nodeWeights.get(nodeId) ?? 0;
    if (weight > prev) {
      nodeWeights.set(nodeId, clamp01(weight, 1));
    }
  };

  // 1. Ядро фокуса: выбранное поддерево / непосредственные дети / центральный ствол
  for (const rootId of focusRootsList) {
    const rootNode = doc.nodes[rootId];
    if (!rootNode) continue;

    coreFocusSet.add(rootId);
    raiseWeight(rootId, 1);

    if (rootNode.kind === 'central') {
      // Фокус на Центральной идее высвечивает ядро (1.0) и главные ветви 1-го уровня (0.94),
      // мягко приглушая дальнюю крону 2+ уровня
      for (const childId of rootNode.childrenIds) {
        if (!doc.nodes[childId]) continue;
        coreFocusSet.add(childId);
        raiseWeight(childId, 0.94);
      }
    } else if (scope === 'immediate') {
      for (const childId of rootNode.childrenIds) {
        if (!doc.nodes[childId]) continue;
        coreFocusSet.add(childId);
        raiseWeight(childId, 0.94);
      }
    } else {
      for (const subId of getSubtreeIds(doc, rootId, true)) {
        coreFocusSet.add(subId);
        raiseWeight(subId, 1);
      }
    }

    // Если в фокусе свободная заметка — подсвечиваем её опорную ветвь
    if (isFreeRootNode(doc, rootId) && rootNode.projection?.anchorNodeId) {
      const hostId = rootNode.projection.anchorNodeId;
      if (doc.nodes[hostId]) {
        raiseWeight(hostId, 0.86);
        let anc = doc.nodes[hostId]?.parentId;
        while (anc && doc.nodes[anc]) {
          raiseWeight(anc, profile.ancestorLineageOpacity);
          anc = doc.nodes[anc]!.parentId;
        }
      }
    }

    // 2. Нить контекста к корню (Ancestor Lineage)
    let curParentId = rootNode.parentId;
    const visitedAnc = new Set<string>();
    while (curParentId && doc.nodes[curParentId] && !visitedAnc.has(curParentId)) {
      visitedAnc.add(curParentId);
      raiseWeight(curParentId, profile.ancestorLineageOpacity);
      curParentId = doc.nodes[curParentId]!.parentId;
    }

    // 3. Соседние альтернативы того же родителя (Siblings — особенно важны в Конвергентном синтезе)
    if (rootNode.parentId && doc.nodes[rootNode.parentId]) {
      const parent = doc.nodes[rootNode.parentId]!;
      if (profile.siblingOpacity > peripheralOpacity) {
        for (const sibId of parent.childrenIds) {
          if (sibId !== rootId) {
            raiseWeight(sibId, profile.siblingOpacity);
          }
        }
      }
    }
  }

  // 4. Свободные узлы и заметки-листки: привязанные к ядру фокуса светятся на 1.0, остальные — по оптике режима
  for (const [id, node] of Object.entries(doc.nodes)) {
    if (!isFreeRootNode(doc, id)) continue;
    const hostId = node.projection?.anchorNodeId;
    if (hostId && coreFocusSet.has(hostId)) {
      coreFocusSet.add(id);
      raiseWeight(id, 1);
    } else if (profile.unanchoredFreeNotesOpacity > peripheralOpacity) {
      raiseWeight(id, profile.unanchoredFreeNotesOpacity);
    }
  }

  // 5. Перекрёстные связи (Relationships) — ассоциативные и системные мосты
  const relOpacities = new Map<string, number>();
  for (const rel of doc.relationships ?? []) {
    const srcInCore = coreFocusSet.has(rel.sourceNodeId);
    const tgtInCore = coreFocusSet.has(rel.targetNodeId);

    if (srcInCore && tgtInCore) {
      relOpacities.set(rel.id, 1);
    } else if (srcInCore || tgtInCore) {
      const bridgeOp = Math.max(peripheralOpacity, profile.crossRelationshipOpacity);
      relOpacities.set(rel.id, bridgeOp);

      const counterpartId = srcInCore ? rel.targetNodeId : rel.sourceNodeId;
      if (profile.crossTargetNodeOpacity > peripheralOpacity) {
        raiseWeight(counterpartId, profile.crossTargetNodeOpacity);
        // В дивергентном режиме слегка приоткрываем и ближайшие побеги узла-резонатора
        if (cognitiveMode === 'divergent') {
          const cpNode = doc.nodes[counterpartId];
          for (const cid of cpNode?.childrenIds ?? []) {
            raiseWeight(cid, Math.max(peripheralOpacity, 0.68));
          }
        }
      }
    }
  }

  // 6. Плавный топологический градиент (Творческий режим)
  if (profile.useTopologicalGradient) {
    const adjacency = new Map<string, string[]>();
    const addEdge = (a: string, b: string) => {
      if (!doc.nodes[a] || !doc.nodes[b]) return;
      let listA = adjacency.get(a);
      if (!listA) {
        listA = [];
        adjacency.set(a, listA);
      }
      listA.push(b);
    };

    for (const n of Object.values(doc.nodes)) {
      if (n.parentId) {
        addEdge(n.id, n.parentId);
        addEdge(n.parentId, n.id);
      }
      if (n.projection?.anchorNodeId) {
        addEdge(n.id, n.projection.anchorNodeId);
        addEdge(n.projection.anchorNodeId, n.id);
      }
    }
    for (const rel of doc.relationships ?? []) {
      addEdge(rel.sourceNodeId, rel.targetNodeId);
      addEdge(rel.targetNodeId, rel.sourceNodeId);
    }

    const dist = new Map<string, number>();
    const queue: string[] = [];
    for (const cid of coreFocusSet) {
      dist.set(cid, 0);
      queue.push(cid);
    }

    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++]!;
      const d = dist.get(cur)!;
      if (d >= 2) continue;
      for (const next of adjacency.get(cur) ?? []) {
        if (!dist.has(next)) {
          const nd = d + 1;
          dist.set(next, nd);
          queue.push(next);
          const gradWeight = nd === 1 ? 0.84 : 0.58;
          raiseWeight(next, Math.max(peripheralOpacity, gradWeight));
        }
      }
    }
  }

  // 7. Защита активного inline-редактирования и мягкий Hover Peek периферии
  if (editingNodeId && doc.nodes[editingNodeId]) {
    raiseWeight(editingNodeId, 1);
    let p = doc.nodes[editingNodeId]!.parentId;
    while (p && doc.nodes[p]) {
      raiseWeight(p, 0.72);
      p = doc.nodes[p]!.parentId;
    }
  }

  if (hoverPeekEnabled && hoveredNodeId && doc.nodes[hoveredNodeId]) {
    raiseWeight(hoveredNodeId, 0.66);
  }

  const getNodeOpacity = (nodeId: string): number => {
    return nodeWeights.get(nodeId) ?? peripheralOpacity;
  };

  const getBranchOpacity = (nodeId: string): number => {
    return getNodeOpacity(nodeId);
  };

  const getRelationshipOpacity = (rel: Relationship): number => {
    const explicit = relOpacities.get(rel.id);
    if (explicit !== undefined) return explicit;
    return Math.min(
      getNodeOpacity(rel.sourceNodeId),
      getNodeOpacity(rel.targetNodeId),
      Math.max(peripheralOpacity, 0.42),
    );
  };

  const getBoundaryOpacity = (nodeId: string): number => {
    return getNodeOpacity(nodeId);
  };

  return {
    profileId: cognitiveMode,
    accentColor: modeMeta.accentColor,
    peripheralOpacity,
    anchorNodeIds: anchorSet,
    focusRootIds: focusRootSet,
    getNodeOpacity,
    getBranchOpacity,
    getRelationshipOpacity,
    getBoundaryOpacity,
  };
}
