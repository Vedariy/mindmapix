import { Store } from '@tanstack/store';
import { type Patch, applyPatches, enablePatches, produceWithPatches } from 'immer';
import { computeRelationshipCurve } from '../geometry/annotations';
import {
  absControlPointToRel,
  computeBranchCurve,
  getNodeExitDirection,
  mirrorNodeOwnAttachmentsAndCurve,
  relControlPointToAbs,
} from '../geometry/bezier';
import { type BoxRolePresetId, getBoxRolePreset } from '../geometry/boxShapes';
import {
  adjustOrganicBranchLengthForText,
  computeBoxDimensions,
  computeMapBoundingBox,
} from '../geometry/textLayout';
import {
  type SiblingReorderMode,
  alignSubtreeToExitDirection,
  applySmartLayoutInPlace,
  computeNewChildPlacement,
  measureVisibleSubtreeBoundsY,
  rebalanceSimpleLeafSiblingsFan,
  reorderSiblingNodesInPlace,
  resolveCartesianQuadrant,
  resolveTreeOverlapsFromNode,
} from '../layout/smartLayout';
import { appSettingsStore } from './appSettingsStore';
import {
  isNonTextContent,
  resolveFallbackRepresentation,
  resolveTextMirror,
} from '../model/content';
import {
  type EntityIdHint,
  createCentralNode,
  createChildNode,
  createEmptyMapDocument,
  createId,
  getFirstCentralNodeTitle,
  getNextPaletteColor,
  getSubtreeIds,
  getVisibleNodeIds,
  normalizeSingleLineTitle,
} from '../model/document';
import {
  MAP_THEME_PRESETS,
  isDarkBackgroundColor,
  isDarkThemeId,
  lightenHex,
  tintForTheme,
} from '../model/palettes';
import type {
  AssetMeta,
  AttachedFile,
  BoxShape,
  BranchImage,
  CentralShape,
  ContentPayload,
  FallbackRepresentation,
  MapDocument,
  MindNode,
  QuadrantSlot,
  NodeKind,
  NodeLink,
  Point,
  Relationship,
  RelationshipAttachments,
  RelationshipStyle,
  WorkspaceViewMode,
} from '../model/types';

enablePatches();

export interface HistoryEntry {
  id: string;
  label: string;
  timestamp: string;
  patches: Patch[];
  inversePatches: Patch[];
}

export interface DocumentDiffSummary {
  addedNodes: number;
  removedNodes: number;
  modifiedNodes: number;
  relDelta: number;
  identical: boolean;
}

/**
 * Сравнивает текущий документ с историческим снимком (показывает, чем текущая карта отличается от снимка).
 */
export function computeDocumentDiffSummary(
  currentDoc: MapDocument,
  snapshotDoc: MapDocument,
): DocumentDiffSummary {
  const curNodes = currentDoc.nodes;
  const snapNodes = snapshotDoc.nodes;
  let addedNodes = 0;
  let removedNodes = 0;
  let modifiedNodes = 0;

  for (const id of Object.keys(curNodes)) {
    if (!snapNodes[id]) {
      addedNodes += 1;
    } else {
      const a = curNodes[id]!;
      const b = snapNodes[id]!;
      if (
        a.text !== b.text ||
        a.parentId !== b.parentId ||
        a.kind !== b.kind ||
        a.collapsed !== b.collapsed ||
        a.style.branchColor !== b.style.branchColor ||
        a.style.boxShape !== b.style.boxShape ||
        Math.abs(a.geometry.x - b.geometry.x) > 1 ||
        Math.abs(a.geometry.y - b.geometry.y) > 1 ||
        (a.attachments.notesHtml ?? '') !== (b.attachments.notesHtml ?? '')
      ) {
        modifiedNodes += 1;
      }
    }
  }

  for (const id of Object.keys(snapNodes)) {
    if (!curNodes[id]) {
      removedNodes += 1;
    }
  }

  const curRelCount = currentDoc.relationships?.length ?? 0;
  const snapRelCount = snapshotDoc.relationships?.length ?? 0;
  const relDelta = curRelCount - snapRelCount;
  const identical =
    addedNodes === 0 &&
    removedNodes === 0 &&
    modifiedNodes === 0 &&
    relDelta === 0 &&
    currentDoc.meta.title === snapshotDoc.meta.title &&
    currentDoc.settings.themeId === snapshotDoc.settings.themeId &&
    currentDoc.settings.backgroundColor === snapshotDoc.settings.backgroundColor &&
    JSON.stringify(currentDoc.pluginData ?? null) ===
      JSON.stringify(snapshotDoc.pluginData ?? null);

  return { addedNodes, removedNodes, modifiedNodes, relDelta, identical };
}

export interface ActiveTransaction {
  label: string;
  patches: Patch[];
  inversePatches: Patch[];
}

export interface ExternalUndoAdapter {
  undo: () => void;
  redo: () => void;
  stopCapturing?: () => void;
}

export interface EditorState {
  doc: MapDocument;
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  selectionAnchorId: string | null;
  selectedRelIds: string[];
  editingNodeId: string | null;
  editingRelId: string | null;
  /** ID только что созданной интерактивной ветки до её первого подтверждения текстом (для удаления пустой ветки по Esc) */
  freshlyCreatedNodeId: string | null;
  hoveredNodeId: string | null;
  past: HistoryEntry[];
  future: HistoryEntry[];
  collabCanUndo: boolean;
  collabCanRedo: boolean;
  collabActive: boolean;
  activeTransaction: ActiveTransaction | null;
  saveStatus: 'saved' | 'saving' | 'unsaved';
  revision: number;
  lastChangeOrigin: 'local' | 'remote';
}

const MAX_HISTORY_STEPS = 150;

export function getMinimalTopLevelNodeIds(doc: MapDocument, nodeIds: string[]): string[] {
  const unique = Array.from(new Set(nodeIds.filter((id) => Boolean(doc.nodes[id]))));
  if (unique.length <= 1) return unique;
  const set = new Set(unique);
  return unique.filter((id) => {
    let cur = doc.nodes[id];
    const visited = new Set<string>();
    while (cur && cur.parentId && !visited.has(cur.id)) {
      visited.add(cur.id);
      if (set.has(cur.parentId)) return false;
      cur = doc.nodes[cur.parentId];
    }
    return true;
  });
}

function computeSiblingRange(
  doc: MapDocument,
  anchorId: string,
  targetId: string,
  orderMode: 'visual' | 'tree' = 'visual',
): string[] | null {
  const anchor = doc.nodes[anchorId];
  const target = doc.nodes[targetId];
  if (!anchor || !target) return null;
  if (anchor.parentId !== target.parentId) return null;

  let ordered: string[];
  if (anchor.parentId === null) {
    ordered = doc.rootIds.filter((id) => Boolean(doc.nodes[id]));
  } else {
    const parent = doc.nodes[anchor.parentId];
    if (!parent) return null;
    const base = parent.childrenIds.filter((id) => Boolean(doc.nodes[id]));
    if (orderMode === 'tree') {
      ordered = base;
    } else {
      const indexMap = new Map<string, number>();
      base.forEach((id, idx) => indexMap.set(id, idx));

      if (parent.kind === 'central') {
        const anchorRight = anchor.geometry.x >= parent.geometry.x;
        const targetRight = target.geometry.x >= parent.geometry.x;
        if (anchorRight === targetRight) {
          ordered = base
            .filter((id) => (doc.nodes[id]!.geometry.x >= parent.geometry.x) === anchorRight)
            .sort((a, b) => {
              const dy = doc.nodes[a]!.geometry.y - doc.nodes[b]!.geometry.y;
              if (Math.abs(dy) > 1e-3) return dy;
              return (indexMap.get(a) ?? 0) - (indexMap.get(b) ?? 0);
            });
        } else {
          ordered = base;
        }
      } else {
        ordered = [...base].sort((a, b) => {
          const dy = doc.nodes[a]!.geometry.y - doc.nodes[b]!.geometry.y;
          if (Math.abs(dy) > 1e-3) return dy;
          return (indexMap.get(a) ?? 0) - (indexMap.get(b) ?? 0);
        });
      }
    }
  }

  const i1 = ordered.indexOf(anchorId);
  const i2 = ordered.indexOf(targetId);
  if (i1 === -1 || i2 === -1) return null;
  const start = Math.min(i1, i2);
  const end = Math.max(i1, i2);
  return ordered.slice(start, end + 1);
}

function pruneSelectionForDoc(
  doc: MapDocument,
  prev: Pick<EditorState, 'selectedNodeId' | 'selectedNodeIds' | 'selectionAnchorId' | 'selectedRelIds'>,
  fallbackToFirstRoot = true,
): Pick<EditorState, 'selectedNodeId' | 'selectedNodeIds' | 'selectionAnchorId' | 'selectedRelIds'> {
  const validIds = Array.from(new Set(prev.selectedNodeIds.filter((id) => Boolean(doc.nodes[id]))));
  const relIdSet = new Set((doc.relationships ?? []).map((r) => r.id));
  const nextRelIds = prev.selectedRelIds.filter((rid) => relIdSet.has(rid));

  let primary: string | null =
    prev.selectedNodeId && doc.nodes[prev.selectedNodeId]
      ? prev.selectedNodeId
      : (validIds[validIds.length - 1] ?? null);

  if (!primary && nextRelIds.length === 0 && fallbackToFirstRoot) {
    primary = doc.rootIds[0] ?? null;
  }

  const nextSelectedNodeIds = primary
    ? validIds.includes(primary)
      ? validIds
      : [...validIds, primary]
    : validIds;

  const anchor =
    prev.selectionAnchorId && doc.nodes[prev.selectionAnchorId]
      ? prev.selectionAnchorId
      : primary;

  return {
    selectedNodeId: primary,
    selectedNodeIds: nextSelectedNodeIds,
    selectionAnchorId: anchor,
    selectedRelIds: nextRelIds,
  };
}

function ensureRelationshipAttachments(rel: Relationship): RelationshipAttachments {
  if (!rel.attachments) {
    rel.attachments = {
      links: [],
      branchImages: [],
    };
  } else {
    if (!rel.attachments.links) rel.attachments.links = [];
    if (!rel.attachments.branchImages) rel.attachments.branchImages = [];
  }
  return rel.attachments;
}

function ensureRelationshipStyle(rel: Relationship): RelationshipStyle {
  if (!rel.style) {
    rel.style = {};
  }
  return rel.style;
}

export function createEditorStore(initialDoc?: MapDocument) {
  const doc = initialDoc ?? createEmptyMapDocument();
  const initialSelected = doc.rootIds[0] ?? null;
  let externalUndoAdapter: ExternalUndoAdapter | null = null;

  const store = new Store<EditorState>({
    doc,
    selectedNodeId: initialSelected,
    selectedNodeIds: initialSelected ? [initialSelected] : [],
    selectionAnchorId: initialSelected,
    selectedRelIds: [],
    editingNodeId: null,
    editingRelId: null,
    freshlyCreatedNodeId: null,
    hoveredNodeId: null,
    past: [],
    future: [],
    collabCanUndo: false,
    collabCanRedo: false,
    collabActive: false,
    activeTransaction: null,
    saveStatus: 'saved',
    revision: 0,
    lastChangeOrigin: 'local',
  });

  const applyDocRecipe = (
    label: string,
    recipe: (draft: MapDocument) => void,
    options?: { recordHistory?: boolean; inTransaction?: boolean },
  ) => {
    const recordHistory = options?.recordHistory ?? true;
    const inTransaction = options?.inTransaction ?? false;

    store.setState((prev) => {
      const [nextDoc, patches, inversePatches] = produceWithPatches(prev.doc, (draft) => {
        recipe(draft);
        draft.meta.updatedAt = new Date().toISOString();
      });

      if (patches.length === 0) {
        return prev;
      }

      if (inTransaction && prev.activeTransaction) {
        return {
          ...prev,
          doc: nextDoc,
          activeTransaction: {
            label: prev.activeTransaction.label,
            patches: [...prev.activeTransaction.patches, ...patches],
            inversePatches: [...inversePatches, ...prev.activeTransaction.inversePatches],
          },
          saveStatus: 'unsaved',
          revision: prev.revision + 1,
          lastChangeOrigin: 'local',
        };
      }

      if (!recordHistory) {
        return {
          ...prev,
          doc: nextDoc,
          saveStatus: 'unsaved',
          revision: prev.revision + 1,
          lastChangeOrigin: 'local',
        };
      }

      const nextPast = [
        ...prev.past,
        {
          id: createId({ entity: 'history', origin: 'system' }),
          label,
          timestamp: new Date().toISOString(),
          patches,
          inversePatches,
        },
      ];
      if (nextPast.length > MAX_HISTORY_STEPS) {
        nextPast.splice(0, nextPast.length - MAX_HISTORY_STEPS);
      }

      return {
        ...prev,
        doc: nextDoc,
        past: nextPast,
        future: [],
        saveStatus: 'unsaved',
        revision: prev.revision + 1,
        lastChangeOrigin: 'local',
      };
    });
  };

  return {
    store,

    setExternalUndoAdapter(
      adapter: ExternalUndoAdapter | null,
      flags?: { canUndo: boolean; canRedo: boolean },
    ) {
      externalUndoAdapter = adapter;
      store.setState((prev) => ({
        ...prev,
        collabActive: Boolean(adapter),
        collabCanUndo: flags?.canUndo ?? false,
        collabCanRedo: flags?.canRedo ?? false,
      }));
    },

    updateCollabUndoFlags(canUndo: boolean, canRedo: boolean) {
      store.setState((prev) =>
        prev.collabCanUndo === canUndo && prev.collabCanRedo === canRedo
          ? prev
          : { ...prev, collabCanUndo: canUndo, collabCanRedo: canRedo },
      );
    },

    applyRemoteDocument(remoteDoc: MapDocument) {
      store.setState((prev) => {
        // Строго сохраняем локальные viewport и viewMode текущего участника
        const mergedDoc: MapDocument = {
          ...remoteDoc,
          viewport: prev.doc.viewport,
          settings: {
            ...remoteDoc.settings,
            viewMode: prev.doc.settings.viewMode,
          },
        };
        const nextSelection = pruneSelectionForDoc(mergedDoc, prev, true);
        const editingStillExists =
          prev.editingNodeId && Boolean(mergedDoc.nodes[prev.editingNodeId]);
        const editingRelStillExists =
          prev.editingRelId &&
          Boolean(mergedDoc.relationships?.some((r) => r.id === prev.editingRelId));

        return {
          ...prev,
          doc: mergedDoc,
          ...nextSelection,
          editingNodeId: editingStillExists ? prev.editingNodeId : null,
          editingRelId: editingRelStillExists ? prev.editingRelId : null,
          saveStatus: 'unsaved',
          revision: prev.revision + 1,
          lastChangeOrigin: 'remote',
        };
      });
    },

    loadDocument(nextDoc: MapDocument) {
      const firstRoot = nextDoc.rootIds[0] ?? null;
      store.setState((prev) => ({
        doc: nextDoc,
        selectedNodeId: firstRoot,
        selectedNodeIds: firstRoot ? [firstRoot] : [],
        selectionAnchorId: firstRoot,
        selectedRelIds: [],
        editingNodeId: null,
        editingRelId: null,
        freshlyCreatedNodeId: null,
        hoveredNodeId: null,
        past: [],
        future: [],
        collabCanUndo: prev.collabCanUndo,
        collabCanRedo: prev.collabCanRedo,
        collabActive: prev.collabActive,
        activeTransaction: null,
        saveStatus: 'saved',
        revision: 0,
        lastChangeOrigin: 'remote',
      }));
    },

    setSaveStatus(saveStatus: EditorState['saveStatus']) {
      store.setState((prev) => ({ ...prev, saveStatus }));
    },

    selectNode(nodeId: string | null) {
      store.setState((prev) => ({
        ...prev,
        selectedNodeId: nodeId,
        selectedNodeIds: nodeId ? [nodeId] : [],
        selectionAnchorId: nodeId,
        selectedRelIds: [],
        editingNodeId: prev.editingNodeId && prev.editingNodeId !== nodeId ? null : prev.editingNodeId,
        editingRelId: null,
      }));
    },

    toggleNodeSelection(nodeId: string) {
      store.setState((prev) => {
        if (!prev.doc.nodes[nodeId]) return prev;
        const exists = prev.selectedNodeIds.includes(nodeId);
        const nextIds = exists
          ? prev.selectedNodeIds.filter((id) => id !== nodeId)
          : [...prev.selectedNodeIds, nodeId];
        const nextPrimary = exists
          ? (nextIds[nextIds.length - 1] ?? null)
          : nodeId;
        return {
          ...prev,
          selectedNodeId: nextPrimary,
          selectedNodeIds: nextIds,
          selectionAnchorId: nextPrimary,
          editingNodeId: null,
          editingRelId: null,
        };
      });
    },

    selectSiblingRange(
      targetNodeId: string,
      options?: { orderMode?: 'visual' | 'tree'; additive?: boolean },
    ) {
      store.setState((prev) => {
        if (!prev.doc.nodes[targetNodeId]) return prev;
        const anchorId = prev.selectionAnchorId ?? prev.selectedNodeId;
        const additive = options?.additive ?? false;

        if (!anchorId || !prev.doc.nodes[anchorId]) {
          return {
            ...prev,
            selectedNodeId: targetNodeId,
            selectedNodeIds: [targetNodeId],
            selectionAnchorId: targetNodeId,
            selectedRelIds: additive ? prev.selectedRelIds : [],
            editingNodeId: null,
            editingRelId: null,
          };
        }

        const range = computeSiblingRange(
          prev.doc,
          anchorId,
          targetNodeId,
          options?.orderMode ?? 'visual',
        );

        if (!range) {
          // Узлы не являются одноранговыми с одним родителем
          if (additive) {
            const nextIds = prev.selectedNodeIds.includes(targetNodeId)
              ? prev.selectedNodeIds
              : [...prev.selectedNodeIds, targetNodeId];
            return {
              ...prev,
              selectedNodeId: targetNodeId,
              selectedNodeIds: nextIds,
              selectionAnchorId: targetNodeId,
              editingNodeId: null,
              editingRelId: null,
            };
          }
          return {
            ...prev,
            selectedNodeId: targetNodeId,
            selectedNodeIds: [targetNodeId],
            selectionAnchorId: targetNodeId,
            selectedRelIds: [],
            editingNodeId: null,
            editingRelId: null,
          };
        }

        const nextIds = additive
          ? Array.from(new Set([...prev.selectedNodeIds, ...range]))
          : range;

        return {
          ...prev,
          selectedNodeId: targetNodeId,
          selectedNodeIds: nextIds,
          selectionAnchorId: anchorId,
          selectedRelIds: additive ? prev.selectedRelIds : [],
          editingNodeId: null,
          editingRelId: null,
        };
      });
    },

    setSelectedNodes(nodeIds: string[], primaryId?: string | null) {
      store.setState((prev) => {
        const valid = Array.from(new Set(nodeIds.filter((id) => Boolean(prev.doc.nodes[id]))));
        const primary =
          primaryId && valid.includes(primaryId)
            ? primaryId
            : (valid[valid.length - 1] ?? null);
        return {
          ...prev,
          selectedNodeId: primary,
          selectedNodeIds: valid,
          selectionAnchorId: valid[0] ?? null,
          selectedRelIds: [],
          editingNodeId: null,
          editingRelId: null,
        };
      });
    },

    selectRelationship(relId: string | null, additive = false) {
      store.setState((prev) => {
        if (!relId) {
          return prev.selectedRelIds.length === 0 && prev.editingRelId === null
            ? prev
            : { ...prev, selectedRelIds: [], editingRelId: null };
        }
        const existsInDoc = Boolean(prev.doc.relationships?.some((r) => r.id === relId));
        if (!existsInDoc) return prev;
        if (additive) {
          const already = prev.selectedRelIds.includes(relId);
          return {
            ...prev,
            selectedRelIds: already
              ? prev.selectedRelIds.filter((id) => id !== relId)
              : [...prev.selectedRelIds, relId],
            editingNodeId: null,
            editingRelId: null,
          };
        }
        return {
          ...prev,
          selectedNodeId: null,
          selectedNodeIds: [],
          selectionAnchorId: null,
          selectedRelIds: [relId],
          editingNodeId: null,
          editingRelId: prev.editingRelId && prev.editingRelId !== relId ? null : prev.editingRelId,
        };
      });
    },

    setHoveredNode(nodeId: string | null) {
      store.setState((prev) =>
        prev.hoveredNodeId === nodeId ? prev : { ...prev, hoveredNodeId: nodeId },
      );
    },

    startEditing(nodeId: string, isFreshlyCreated = false) {
      const target = store.state.doc.nodes[nodeId];
      if (!target || target.locked) return;
      store.setState((prev) => ({
        ...prev,
        selectedNodeId: nodeId,
        selectedNodeIds: [nodeId],
        selectionAnchorId: nodeId,
        selectedRelIds: [],
        editingNodeId: nodeId,
        editingRelId: null,
        freshlyCreatedNodeId: isFreshlyCreated ? nodeId : null,
      }));
    },

    startEditingRelationship(relId: string) {
      const exists = Boolean(store.state.doc.relationships?.some((r) => r.id === relId));
      if (!exists) return;
      store.setState((prev) => ({
        ...prev,
        selectedNodeId: null,
        selectedNodeIds: [],
        selectionAnchorId: null,
        selectedRelIds: [relId],
        editingNodeId: null,
        editingRelId: relId,
        freshlyCreatedNodeId: null,
      }));
    },

    stopEditing() {
      store.setState((prev) =>
        prev.editingNodeId === null &&
        prev.editingRelId === null &&
        prev.freshlyCreatedNodeId === null
          ? prev
          : { ...prev, editingNodeId: null, editingRelId: null, freshlyCreatedNodeId: null },
      );
    },

    cancelEditing() {
      const { editingNodeId, freshlyCreatedNodeId, collabActive, past, doc } = store.state;
      if (editingNodeId && freshlyCreatedNodeId === editingNodeId && doc.nodes[editingNodeId]) {
        const targetNode = doc.nodes[editingNodeId]!;
        const fallbackParentId = targetNode.parentId ?? doc.rootIds[0] ?? null;

        // В локальном режиме бесшовно откатываем последний шаг создания пустой ветки без засорения истории Undo
        if (!collabActive && past.length > 0 && targetNode.childrenIds.length === 0) {
          const lastEntry = past[past.length - 1]!;
          const revertedDoc = applyPatches(doc, lastEntry.inversePatches);
          if (!revertedDoc.nodes[editingNodeId]) {
            const safeSelect =
              fallbackParentId && revertedDoc.nodes[fallbackParentId]
                ? fallbackParentId
                : (revertedDoc.rootIds[0] ?? null);
            store.setState((prev) => ({
              ...prev,
              doc: revertedDoc,
              past: prev.past.slice(0, -1),
              selectedNodeId: safeSelect,
              selectedNodeIds: safeSelect ? [safeSelect] : [],
              selectionAnchorId: safeSelect,
              selectedRelIds: [],
              editingNodeId: null,
              editingRelId: null,
              freshlyCreatedNodeId: null,
              saveStatus: prev.past.length <= 1 ? 'saved' : 'unsaved',
              revision: prev.revision + 1,
              lastChangeOrigin: 'local',
            }));
            return;
          }
        }

        // В режиме P2P коллаборации (или если после создания были ещё патчи) удаляем узел штатно
        this.stopEditing();
        this.deleteNode(editingNodeId);
        return;
      }

      this.stopEditing();
    },

    beginTransaction(label: string) {
      store.setState((prev) => ({
        ...prev,
        activeTransaction: prev.activeTransaction ?? {
          label,
          patches: [],
          inversePatches: [],
        },
      }));
    },

    commitTransaction(overrideLabel?: string) {
      externalUndoAdapter?.stopCapturing?.();
      store.setState((prev) => {
        const tx = prev.activeTransaction;
        if (!tx || tx.patches.length === 0) {
          return { ...prev, activeTransaction: null };
        }
        const nextPast = [
          ...prev.past,
          {
            id: createId({ entity: 'history', origin: 'system' }),
            label: overrideLabel ?? tx.label,
            timestamp: new Date().toISOString(),
            patches: tx.patches,
            inversePatches: tx.inversePatches,
          },
        ];
        if (nextPast.length > MAX_HISTORY_STEPS) {
          nextPast.splice(0, nextPast.length - MAX_HISTORY_STEPS);
        }
        return {
          ...prev,
          past: nextPast,
          future: [],
          activeTransaction: null,
        };
      });
    },

    cancelTransaction() {
      externalUndoAdapter?.stopCapturing?.();
      store.setState((prev) => {
        const tx = prev.activeTransaction;
        if (!tx || tx.inversePatches.length === 0) {
          return { ...prev, activeTransaction: null };
        }
        const restoredDoc = applyPatches(prev.doc, tx.inversePatches);
        const nextSelection = pruneSelectionForDoc(restoredDoc, prev, true);
        return {
          ...prev,
          doc: restoredDoc,
          ...nextSelection,
          activeTransaction: null,
          revision: prev.revision + 1,
          lastChangeOrigin: 'local',
        };
      });
    },

    undo() {
      if (externalUndoAdapter) {
        externalUndoAdapter.undo();
        return;
      }
      store.setState((prev) => {
        if (prev.past.length === 0) return prev;
        const entry = prev.past[prev.past.length - 1]!;
        const restoredDoc = applyPatches(prev.doc, entry.inversePatches);
        const nextSelection = pruneSelectionForDoc(restoredDoc, prev, true);
        return {
          ...prev,
          doc: restoredDoc,
          ...nextSelection,
          editingNodeId: null,
          editingRelId: null,
          past: prev.past.slice(0, -1),
          future: [entry, ...prev.future],
          activeTransaction: null,
          saveStatus: 'unsaved',
          revision: prev.revision + 1,
          lastChangeOrigin: 'local',
        };
      });
    },

    redo() {
      if (externalUndoAdapter) {
        externalUndoAdapter.redo();
        return;
      }
      store.setState((prev) => {
        if (prev.future.length === 0) return prev;
        const [entry, ...restFuture] = prev.future;
        const reappliedDoc = applyPatches(prev.doc, entry!.patches);
        const nextSelection = pruneSelectionForDoc(reappliedDoc, prev, true);
        return {
          ...prev,
          doc: reappliedDoc,
          ...nextSelection,
          editingNodeId: null,
          editingRelId: null,
          past: [...prev.past, entry!],
          future: restFuture,
          activeTransaction: null,
          saveStatus: 'unsaved',
          revision: prev.revision + 1,
          lastChangeOrigin: 'local',
        };
      });
    },

    /**
     * Мгновенный переход к произвольному шагу в локальной ленте истории сессии (`0` — исходное состояние,
     * `past.length` — текущее, `past.length + future.length` — самый свежий шаг Redo).
     */
    jumpToHistoryIndex(targetPastLength: number) {
      if (externalUndoAdapter) return;
      store.setState((prev) => {
        const total = prev.past.length + prev.future.length;
        const clamped = Math.max(0, Math.min(total, Math.round(targetPastLength)));
        if (clamped === prev.past.length) return prev;

        let nextDoc = prev.doc;
        let nextPast = [...prev.past];
        let nextFuture = [...prev.future];

        if (clamped < prev.past.length) {
          const stepsBack = prev.past.length - clamped;
          const moved: HistoryEntry[] = [];
          for (let i = 0; i < stepsBack; i++) {
            const entry = nextPast.pop()!;
            nextDoc = applyPatches(nextDoc, entry.inversePatches);
            moved.unshift(entry);
          }
          nextFuture = [...moved, ...nextFuture];
        } else {
          const stepsForward = clamped - prev.past.length;
          for (let i = 0; i < stepsForward; i++) {
            const entry = nextFuture.shift()!;
            nextDoc = applyPatches(nextDoc, entry.patches);
            nextPast.push(entry);
          }
        }

        const nextSelection = pruneSelectionForDoc(nextDoc, prev, true);
        return {
          ...prev,
          doc: nextDoc,
          ...nextSelection,
          editingNodeId: null,
          editingRelId: null,
          freshlyCreatedNodeId: null,
          past: nextPast,
          future: nextFuture,
          activeTransaction: null,
          saveStatus: 'unsaved',
          revision: prev.revision + 1,
          lastChangeOrigin: 'local',
        };
      });
    },

    /**
     * Неразрушающее восстановление документа из сохранённого снимка версии (записывается как 1 шаг Undo
     * и сохраняет идентификатор карты, пространство, иерархию подкарт и текущий viewport).
     */
    restoreDocumentSnapshot(snapshotDoc: MapDocument, label?: string) {
      const cloned = structuredClone(snapshotDoc);
      applyDocRecipe(label ? `Восстановление: ${label}` : 'Восстановление версии из истории', (draft) => {
        draft.rootIds = cloned.rootIds;
        draft.nodes = cloned.nodes;
        draft.relationships = cloned.relationships;
        draft.boundaries = cloned.boundaries;
        draft.assets = { ...draft.assets, ...cloned.assets };
        draft.pluginData = cloned.pluginData;
        draft.settings = {
          ...cloned.settings,
          viewMode: draft.settings.viewMode ?? cloned.settings.viewMode,
        };
        draft.meta.title = cloned.meta.title;
        draft.meta.titleCustomized = cloned.meta.titleCustomized;
      });
      store.setState((prev) => ({
        ...prev,
        ...pruneSelectionForDoc(prev.doc, prev, true),
        editingNodeId: null,
        editingRelId: null,
        freshlyCreatedNodeId: null,
      }));
    },

    setViewport(viewport: { x: number; y: number; zoom: number }) {
      const clampedZoom = Math.max(0.12, Math.min(4, viewport.zoom));
      store.setState((prev) => ({
        ...prev,
        doc: {
          ...prev.doc,
          viewport: {
            x: viewport.x,
            y: viewport.y,
            zoom: clampedZoom,
          },
        },
      }));
    },

    panBy(dx: number, dy: number) {
      const vp = store.state.doc.viewport;
      this.setViewport({ x: vp.x + dx, y: vp.y + dy, zoom: vp.zoom });
    },

    zoomAtScreenPoint(factor: number, screenX: number, screenY: number) {
      const vp = store.state.doc.viewport;
      const nextZoom = Math.max(0.12, Math.min(4, vp.zoom * factor));
      const worldX = (screenX - vp.x) / vp.zoom;
      const worldY = (screenY - vp.y) / vp.zoom;
      this.setViewport({
        x: screenX - worldX * nextZoom,
        y: screenY - worldY * nextZoom,
        zoom: nextZoom,
      });
    },

    fitToViewport(canvasWidth: number, canvasHeight: number) {
      const bbox = computeMapBoundingBox(store.state.doc, 90);
      const scaleX = canvasWidth / bbox.width;
      const scaleY = canvasHeight / bbox.height;
      const zoom = Math.max(0.18, Math.min(1.5, Math.min(scaleX, scaleY)));
      const x = canvasWidth / 2 - bbox.centerX * zoom;
      const y = canvasHeight / 2 - bbox.centerY * zoom;
      this.setViewport({ x, y, zoom });
    },

    setMapTitle(title: string) {
      applyDocRecipe('Переименование карты', (draft) => {
        const cleaned = title.replace(/^\s+/, '');
        const normalized = normalizeSingleLineTitle(title);
        if (!normalized) {
          draft.meta.titleCustomized = undefined;
          draft.meta.title = getFirstCentralNodeTitle(draft) ?? 'Без названия';
          return;
        }
        draft.meta.title = cleaned;
        const firstRootTitle = getFirstCentralNodeTitle(draft);
        draft.meta.titleCustomized = normalized !== firstRootTitle ? true : undefined;
      });
    },

    addCentralIdea(position?: Point, text = 'Новая идея'): string {
      let createdId = '';
      applyDocRecipe('Добавление центральной идеи', (draft) => {
        const bbox = computeMapBoundingBox(draft, 40);
        const pos = position ?? {
          x: bbox.maxX + 260,
          y: bbox.centerY,
        };
        const palette = draft.settings.palette;
        const color = palette[draft.rootIds.length % Math.max(1, palette.length)] ?? '#0088ce';
        const node = createCentralNode({
          text,
          x: pos.x,
          y: pos.y,
          branchColor: color,
        });
        createdId = node.id;
        draft.nodes[node.id] = node;
        draft.rootIds.push(node.id);
      });
      if (createdId) {
        this.startEditing(createdId);
      }
      return createdId;
    },

    addChildNode(
      parentId: string,
      kind: Exclude<NodeKind, 'central'> = 'organic',
      options?: {
        position?: Point;
        text?: string;
        content?: ContentPayload;
        fallbackRepresentation?: FallbackRepresentation;
        assetMetas?: AssetMeta[];
        idHint?: EntityIdHint;
        startEdit?: boolean;
        boxShape?: BoxShape;
        quadrantSlot?: QuadrantSlot;
        branchColor?: string;
        notesHtml?: string;
        icons?: string[];
        pluginData?: Record<string, unknown>;
      },
    ): string | null {
      if (!store.state.doc.nodes[parentId]) return null;
      let createdId = '';

      applyDocRecipe('Добавление дочерней ветки', (draft) => {
        const parent = draft.nodes[parentId];
        if (!parent) return;
        for (const meta of options?.assetMetas ?? []) {
          draft.assets[meta.id] = meta;
        }
        parent.collapsed = false;
        const pos =
          options?.position ??
          computeNewChildPlacement(draft, parentId, kind, options?.quadrantSlot);
        const child = createChildNode({
          doc: draft,
          parentId,
          kind,
          text: options?.text,
          content: options?.content,
          fallbackRepresentation: options?.fallbackRepresentation,
          idHint: options?.idHint,
          x: pos.x,
          y: pos.y,
          branchColor: options?.branchColor,
          boxShape: options?.boxShape,
        });
        if (options?.quadrantSlot && parent.kind === 'central') {
          child.geometry.quadrantSlot = options.quadrantSlot;
        }
        if (options?.notesHtml) {
          child.attachments.notesHtml = options.notesHtml;
        }
        if (options?.icons && options.icons.length > 0) {
          child.attachments.icons = [...options.icons];
        }
        if (options?.pluginData) {
          child.pluginData = structuredClone(options.pluginData);
        }
        createdId = child.id;
        draft.nodes[child.id] = child;
        parent.childrenIds.push(child.id);
        if (!options?.position) {
          rebalanceSimpleLeafSiblingsFan(draft, parentId);
        }
        if (child.kind === 'organic') {
          adjustOrganicBranchLengthForText(draft, child.id);
        } else if (child.kind === 'box') {
          child.geometry.width = undefined;
          child.geometry.height = undefined;
          const dims = computeBoxDimensions(child, draft);
          child.geometry.width = dims.width;
          child.geometry.height = dims.height;
        }
        if (!options?.position) {
          resolveTreeOverlapsFromNode(draft, parentId, { anchorChildId: child.id });
        }
      });

      if (createdId) {
        const defaultStartEdit = !isNonTextContent(options?.content);
        if (options?.startEdit ?? defaultStartEdit) {
          this.startEditing(createdId, !options?.text && !options?.content);
        } else {
          this.selectNode(createdId);
        }
      }
      return createdId || null;
    },

    addSiblingNode(
      referenceNodeId: string,
      placeAbove = false,
      kindOverride?: Exclude<NodeKind, 'central'>,
    ): string | null {
      const refNode = store.state.doc.nodes[referenceNodeId];
      if (!refNode) return null;
      if (!refNode.parentId) {
        return this.addChildNode(referenceNodeId, kindOverride ?? 'organic');
      }

      let createdId = '';
      applyDocRecipe('Добавление соседней ветки', (draft) => {
        const ref = draft.nodes[referenceNodeId];
        if (!ref || !ref.parentId) return;
        const parent = draft.nodes[ref.parentId];
        if (!parent) return;

        const kind = kindOverride ?? (ref.kind === 'box' ? 'box' : 'organic');
        const refBounds = measureVisibleSubtreeBoundsY(draft, ref.id);
        const gap = parent.kind === 'central' ? 22 : 14;
        const newTopPad = kind === 'box' ? 32 : 34;
        const newBottomPad = kind === 'box' ? 32 : 20;
        const nextY = placeAbove
          ? Math.round(refBounds.minY - gap - newBottomPad)
          : Math.round(refBounds.maxY + gap + newTopPad);

        const child = createChildNode({
          doc: draft,
          parentId: parent.id,
          kind,
          x: ref.geometry.x,
          y: nextY,
          branchColor: parent.kind === 'central' ? undefined : ref.style.branchColor,
          boxShape: kind === 'box' && ref.kind === 'box' ? ref.style.boxShape : undefined,
        });
        if (parent.kind === 'central' && ref.geometry.quadrantSlot !== undefined) {
          child.geometry.quadrantSlot = ref.geometry.quadrantSlot;
        }
        createdId = child.id;
        draft.nodes[child.id] = child;

        const idx = parent.childrenIds.indexOf(referenceNodeId);
        if (idx === -1) {
          parent.childrenIds.push(child.id);
        } else {
          parent.childrenIds.splice(placeAbove ? idx : idx + 1, 0, child.id);
        }
        rebalanceSimpleLeafSiblingsFan(draft, parent.id);
        if (child.kind === 'organic') {
          adjustOrganicBranchLengthForText(draft, child.id);
        } else if (child.kind === 'box') {
          child.geometry.width = undefined;
          child.geometry.height = undefined;
          const dims = computeBoxDimensions(child, draft);
          child.geometry.width = dims.width;
          child.geometry.height = dims.height;
        }
        resolveTreeOverlapsFromNode(draft, parent.id, { anchorChildId: child.id });
      });

      if (createdId) {
        this.startEditing(createdId, true);
      }
      return createdId || null;
    },

    updateNodeText(nodeId: string, text: string) {
      if (store.state.freshlyCreatedNodeId === nodeId && text.trim().length === 0) {
        this.cancelEditing();
        return;
      }
      if (store.state.freshlyCreatedNodeId === nodeId) {
        store.setState((prev) => ({ ...prev, freshlyCreatedNodeId: null }));
      }
      applyDocRecipe('Изменение текста узла', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        if (isNonTextContent(node.content)) {
          const baseFb =
            node.fallbackRepresentation ?? resolveFallbackRepresentation(node.content!);
          const cleanCaption = text.trim();
          node.fallbackRepresentation = {
            ...baseFb,
            text: cleanCaption.length > 0 ? cleanCaption : undefined,
          };
          node.text = cleanCaption;
        } else {
          node.text = text;
          if (node.content?.type === 'text') {
            node.content = { type: 'text', text };
          }
        }
        if (!draft.meta.titleCustomized && !draft.meta.sourceImxVersion && draft.rootIds[0] === nodeId) {
          const derivedTitle = getFirstCentralNodeTitle(draft);
          if (derivedTitle) {
            draft.meta.title = derivedTitle;
          }
        }
        if (node.kind === 'organic') {
          adjustOrganicBranchLengthForText(draft, nodeId, { shrinkToFit: true });
        } else if (node.kind === 'box' && !node.geometry.userSized) {
          const prevH = node.geometry.height ?? 48;
          const dims = computeBoxDimensions(node, draft);
          node.geometry.width = dims.width;
          node.geometry.height = dims.height;
          if (dims.height > prevH + 2 && node.parentId) {
            resolveTreeOverlapsFromNode(draft, node.parentId, { anchorChildId: node.id });
          }
        }
      });
    },

    setNodeContent(
      nodeId: string,
      content: ContentPayload,
      options?: {
        fallbackRepresentation?: FallbackRepresentation;
        assetMetas?: AssetMeta[];
      },
    ) {
      applyDocRecipe('Обновление контента узла', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        for (const meta of options?.assetMetas ?? []) {
          draft.assets[meta.id] = meta;
        }
        node.content = structuredClone(content);
        node.fallbackRepresentation = options?.fallbackRepresentation
          ? structuredClone(options.fallbackRepresentation)
          : undefined;
        node.text = resolveTextMirror(content, options?.fallbackRepresentation);

        if (!draft.meta.titleCustomized && !draft.meta.sourceImxVersion && draft.rootIds[0] === nodeId) {
          const derivedTitle = getFirstCentralNodeTitle(draft);
          if (derivedTitle) {
            draft.meta.title = derivedTitle;
          }
        }

        if (node.kind === 'organic') {
          adjustOrganicBranchLengthForText(draft, nodeId, { shrinkToFit: true });
        } else if (node.kind === 'box' && !node.geometry.userSized) {
          node.geometry.width = undefined;
          node.geometry.height = undefined;
          const dims = computeBoxDimensions(node, draft);
          node.geometry.width = dims.width;
          node.geometry.height = dims.height;
        } else if (node.kind === 'central' && !node.geometry.userSized && isNonTextContent(content)) {
          node.geometry.width = Math.max(node.geometry.width ?? 220, 220);
          node.geometry.height = Math.max(node.geometry.height ?? 124, 132);
        }
      });
    },

    numberNodes(
      nodeIds: string[],
      options?: { startAt?: number; format?: 'dot' | 'paren'; orderBy?: 'visual' | 'selection' },
    ) {
      const uniqueIds = Array.from(new Set(nodeIds));
      if (uniqueIds.length === 0) return;

      const startAt = options?.startAt ?? 1;
      const sep = options?.format === 'paren' ? ') ' : '. ';
      const orderBy = options?.orderBy ?? 'visual';

      applyDocRecipe('Нумерация выбранных узлов', (draft) => {
        const editable = uniqueIds
          .map((id) => draft.nodes[id])
          .filter((n): n is MindNode => Boolean(n && !n.locked));
        if (editable.length === 0) return;

        if (orderBy === 'visual') {
          editable.sort((a, b) => {
            const dy = a.geometry.y - b.geometry.y;
            if (Math.abs(dy) > 4) return dy;
            return a.geometry.x - b.geometry.x;
          });
        }

        editable.forEach((node, idx) => {
          const base = node.text.replace(/^\s*\d+[.)]\s+/, '');
          node.text = `${startAt + idx}${sep}${base}`;
          if (node.kind === 'organic') {
            adjustOrganicBranchLengthForText(draft, node.id);
          } else if (node.kind === 'box' && !node.geometry.userSized) {
            const dims = computeBoxDimensions(node);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
          }
        });
      });
    },

    unnumberNodes(nodeIds: string[]) {
      const uniqueIds = Array.from(new Set(nodeIds));
      if (uniqueIds.length === 0) return;

      applyDocRecipe('Снятие нумерации с узлов', (draft) => {
        for (const id of uniqueIds) {
          const node = draft.nodes[id];
          if (!node || node.locked) continue;
          const stripped = node.text.replace(/^\s*\d+[.)]\s+/, '');
          if (stripped === node.text) continue;
          node.text = stripped;
          if (node.kind === 'organic') {
            adjustOrganicBranchLengthForText(draft, node.id);
          } else if (node.kind === 'box' && !node.geometry.userSized) {
            const dims = computeBoxDimensions(node);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
          }
        }
      });
    },

    reorderSiblingNodes(nodeIds: string[], mode: SiblingReorderMode): boolean {
      if (nodeIds.length < 2) return false;
      const label =
        mode === 'rotate-cw'
          ? 'Сдвиг одноранговых ветвей по часовой стрелке'
          : mode === 'rotate-ccw'
            ? 'Сдвиг одноранговых ветвей против часовой стрелки'
            : mode === 'sort-cw'
              ? 'Сортировка одноранговых ветвей по часовой стрелке'
              : 'Сортировка одноранговых ветвей против часовой стрелки';
      let changed = false;
      applyDocRecipe(label, (draft) => {
        changed = reorderSiblingNodesInPlace(draft, nodeIds, mode);
      });
      return changed;
    },

    linkNodeToSubmap(
      nodeId: string,
      linkedMapId: string,
      linkedMapTitle?: string,
      options?: { clearChildren?: boolean },
    ) {
      applyDocRecipe('Привязка вложенной карты', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        node.attachments.linkedMapId = linkedMapId;
        node.attachments.linkedMapTitle = linkedMapTitle;

        if (options?.clearChildren && node.childrenIds.length > 0) {
          const toDelete = new Set<string>();
          const collect = (parentId: string) => {
            const p = draft.nodes[parentId];
            if (!p) return;
            for (const cid of p.childrenIds) {
              toDelete.add(cid);
              collect(cid);
            }
          };
          collect(nodeId);
          node.childrenIds = [];
          node.collapsed = false;
          for (const id of toDelete) {
            delete draft.nodes[id];
          }
          if (draft.relationships) {
            draft.relationships = draft.relationships.filter(
              (r) => !toDelete.has(r.sourceNodeId) && !toDelete.has(r.targetNodeId),
            );
          }
          if (draft.boundaries) {
            draft.boundaries = draft.boundaries.filter((b) => !toDelete.has(b.nodeId));
          }
        }
      });
    },

    unlinkNodeSubmap(nodeId: string) {
      applyDocRecipe('Отвязка вложенной карты', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        delete node.attachments.linkedMapId;
        delete node.attachments.linkedMapTitle;
      });
    },

    deleteNode(nodeId: string) {
      const state = store.state;
      const target = state.doc.nodes[nodeId];
      if (!target) return;

      // Не удаляем заблокированную ветку и поддеревья, содержащие заблокированные узлы
      if (getSubtreeIds(state.doc, nodeId, true).some((id) => state.doc.nodes[id]?.locked)) {
        return;
      }

      // Не удаляем единственную корневую центральную идею на карте
      if (target.kind === 'central' && state.doc.rootIds.length <= 1) {
        return;
      }

      let nextSelected: string | null = target.parentId;

      applyDocRecipe('Удаление ветки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node) return;

        if (node.parentId) {
          const parent = draft.nodes[node.parentId];
          if (parent) {
            const idx = parent.childrenIds.indexOf(nodeId);
            if (idx !== -1) {
              parent.childrenIds.splice(idx, 1);
              nextSelected =
                parent.childrenIds[Math.min(idx, parent.childrenIds.length - 1)] ?? parent.id;
            }
          }
        } else {
          draft.rootIds = draft.rootIds.filter((id) => id !== nodeId);
          nextSelected = draft.rootIds[0] ?? null;
        }

        const subtreeIds = getSubtreeIds(draft, nodeId, true);
        const deletedSet = new Set(subtreeIds);
        for (const id of subtreeIds) {
          delete draft.nodes[id];
        }
        if (draft.boundaries) {
          draft.boundaries = draft.boundaries.filter((b) => !deletedSet.has(b.nodeId));
        }
        if (draft.relationships) {
          draft.relationships = draft.relationships.filter(
            (r) => !deletedSet.has(r.sourceNodeId) && !deletedSet.has(r.targetNodeId),
          );
        }
      });

      this.selectNode(nextSelected);
    },

    deleteNodes(nodeIds: string[]) {
      const currentDoc = store.state.doc;
      const topIds = getMinimalTopLevelNodeIds(currentDoc, nodeIds);
      if (topIds.length === 0) return;
      if (topIds.length === 1) {
        this.deleteNode(topIds[0]!);
        return;
      }

      let nextSelected: string | null = null;
      applyDocRecipe('Удаление выделенных веток', (draft) => {
        const deletedSet = new Set<string>();
        let remainingRoots = draft.rootIds.length;

        for (const nodeId of topIds) {
          const node = draft.nodes[nodeId];
          if (!node) continue;
          const subtreeIds = getSubtreeIds(draft, nodeId, true);
          if (subtreeIds.some((sid) => draft.nodes[sid]?.locked)) continue;
          if (node.kind === 'central') {
            if (remainingRoots <= 1) continue;
            remainingRoots -= 1;
            draft.rootIds = draft.rootIds.filter((id) => id !== nodeId);
          } else if (node.parentId) {
            const parent = draft.nodes[node.parentId];
            if (parent) {
              parent.childrenIds = parent.childrenIds.filter((id) => id !== nodeId);
              if (!nextSelected) nextSelected = parent.id;
            }
          }
          for (const sid of subtreeIds) {
            deletedSet.add(sid);
          }
        }

        for (const id of deletedSet) {
          delete draft.nodes[id];
        }
        if (draft.boundaries) {
          draft.boundaries = draft.boundaries.filter((b) => !deletedSet.has(b.nodeId));
        }
        if (draft.relationships) {
          draft.relationships = draft.relationships.filter(
            (r) => !deletedSet.has(r.sourceNodeId) && !deletedSet.has(r.targetNodeId),
          );
        }

        if (!nextSelected || !draft.nodes[nextSelected]) {
          nextSelected = draft.rootIds[0] ?? null;
        }
      });

      this.selectNode(nextSelected);
    },

    removeRelationships(relIds: string[]) {
      if (relIds.length === 0) return;
      const toRemove = new Set(relIds);
      applyDocRecipe('Удаление связей', (draft) => {
        if (!draft.relationships) return;
        draft.relationships = draft.relationships.filter((r) => !toRemove.has(r.id));
      });
      store.setState((prev) => ({
        ...prev,
        selectedRelIds: prev.selectedRelIds.filter((id) => !toRemove.has(id)),
        editingRelId: prev.editingRelId && toRemove.has(prev.editingRelId) ? null : prev.editingRelId,
      }));
    },

    insertParentNode(nodeId: string): string | null {
      const target = store.state.doc.nodes[nodeId];
      if (!target || !target.parentId || target.locked) return null;

      let insertedId = '';
      applyDocRecipe('Вставка промежуточной родительской ветки', (draft) => {
        const child = draft.nodes[nodeId];
        if (!child || !child.parentId) return;
        const oldParent = draft.nodes[child.parentId];
        if (!oldParent) return;

        const dir: 1 | -1 = getNodeExitDirection(draft, nodeId);
        const midX = (oldParent.geometry.x + child.geometry.x) * 0.5;
        const midY = (oldParent.geometry.y + child.geometry.y) * 0.5;

        const intermediate = createChildNode({
          doc: draft,
          parentId: oldParent.id,
          kind: 'organic',
          text: 'Ветка',
          x: Math.abs(midX - oldParent.geometry.x) < 110 ? oldParent.geometry.x + dir * 130 : midX,
          y: midY,
          branchColor: child.style.branchColor,
        });
        insertedId = intermediate.id;
        draft.nodes[intermediate.id] = intermediate;

        // Переподключаем oldParent -> intermediate -> child
        const idx = oldParent.childrenIds.indexOf(nodeId);
        if (idx !== -1) {
          oldParent.childrenIds[idx] = intermediate.id;
        } else {
          oldParent.childrenIds.push(intermediate.id);
        }
        intermediate.childrenIds = [child.id];
        child.parentId = intermediate.id;

        // Отодвигаем дочернее поддерево наружу, чтобы освободить место новой ветке
        const shiftX = dir * 135;
        const subtreeIds = getSubtreeIds(draft, child.id, true);
        for (const sid of subtreeIds) {
          const sn = draft.nodes[sid];
          if (sn) sn.geometry.x += shiftX;
        }
      });

      if (insertedId) {
        this.startEditing(insertedId);
      }
      return insertedId || null;
    },

    toggleBoundary(nodeId: string) {
      if (!store.state.doc.nodes[nodeId]) return;
      applyDocRecipe('Облачная граница поддерева', (draft) => {
        if (!draft.boundaries) draft.boundaries = [];
        const existingIdx = draft.boundaries.findIndex((b) => b.nodeId === nodeId);
        if (existingIdx !== -1) {
          draft.boundaries.splice(existingIdx, 1);
          return;
        }
        const node = draft.nodes[nodeId]!;
        draft.boundaries.push({
          id: createId({ entity: 'boundary', origin: 'manual' }),
          nodeId,
          color: node.style.branchColor,
          fillColor: lightenHex(node.style.branchColor, 0.88),
          style: 'cloud',
        });
      });
    },

    addRelationship(sourceNodeId: string, targetNodeId: string, label?: string): string | null {
      if (
        !sourceNodeId ||
        !targetNodeId ||
        sourceNodeId === targetNodeId ||
        !store.state.doc.nodes[sourceNodeId] ||
        !store.state.doc.nodes[targetNodeId]
      ) {
        return null;
      }

      let relId = '';
      applyDocRecipe('Добавление связи между узлами', (draft) => {
        if (!draft.relationships) draft.relationships = [];
        const duplicate = draft.relationships.find(
          (r) =>
            (r.sourceNodeId === sourceNodeId && r.targetNodeId === targetNodeId) ||
            (r.sourceNodeId === targetNodeId && r.targetNodeId === sourceNodeId),
        );
        if (duplicate) {
          relId = duplicate.id;
          return;
        }
        relId = createId({ entity: 'relationship', origin: 'manual' });
        draft.relationships.push({
          id: relId,
          sourceNodeId,
          targetNodeId,
          label: label?.trim() || undefined,
          color: '#65a30d',
          curvatureOffset: -60,
        });
      });
      return relId || null;
    },

    updateRelationshipLabel(relId: string, label: string) {
      applyDocRecipe('Подпись связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (rel) {
          rel.label = label.trim() || undefined;
        }
      });
    },

    removeRelationship(relId: string) {
      this.removeRelationships([relId]);
    },

    setRelationshipsColor(relIds: string[], color: string) {
      if (relIds.length === 0) return;
      const targetSet = new Set(relIds);
      applyDocRecipe('Цвет соединительной линии', (draft) => {
        if (!draft.relationships) return;
        for (const rel of draft.relationships) {
          if (targetSet.has(rel.id)) {
            rel.color = color;
          }
        }
      });
    },

    updateRelationshipsStyle(relIds: string[], patch: Partial<RelationshipStyle>) {
      if (relIds.length === 0) return;
      const targetSet = new Set(relIds);
      applyDocRecipe('Стиль соединительной линии', (draft) => {
        if (!draft.relationships) return;
        for (const rel of draft.relationships) {
          if (!targetSet.has(rel.id)) continue;
          const st = ensureRelationshipStyle(rel);
          if (patch.lineStyle !== undefined) st.lineStyle = patch.lineStyle;
          if (patch.strokeWidth !== undefined) {
            st.strokeWidth = Math.max(1.5, Math.min(8, Math.round(patch.strokeWidth * 10) / 10));
          }
          if (patch.arrowEnds !== undefined) st.arrowEnds = patch.arrowEnds;
          if (patch.fillColor !== undefined) st.fillColor = patch.fillColor;
          if (patch.fontFamily !== undefined) st.fontFamily = patch.fontFamily;
          if (patch.fontSize !== undefined) {
            st.fontSize = Math.max(10, Math.min(36, Math.round(patch.fontSize)));
          }
          if (patch.bold !== undefined) st.bold = patch.bold;
          if (patch.italic !== undefined) st.italic = patch.italic;
          if (patch.textColor !== undefined) st.textColor = patch.textColor;
        }
      });
    },

    updateRelationshipCurvature(relId: string, curvatureOffset: number, inTransaction = false) {
      applyDocRecipe(
        'Изгиб соединительной линии',
        (draft) => {
          const rel = draft.relationships?.find((r) => r.id === relId);
          if (!rel) return;
          rel.curvatureOffset = Math.round(curvatureOffset * 10) / 10;
        },
        { inTransaction },
      );
    },

    reverseRelationshipDirection(relId: string) {
      applyDocRecipe('Разворот направления связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (!rel) return;
        const prevSource = rel.sourceNodeId;
        rel.sourceNodeId = rel.targetNodeId;
        rel.targetNodeId = prevSource;
        // Инвертируем знак смещения нормали, чтобы дуга осталась на том же месте визуально
        rel.curvatureOffset = -(rel.curvatureOffset ?? -60);
      });
    },

    setRelationshipNotesHtml(relId: string, notesHtml: string) {
      applyDocRecipe('Заметка связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (!rel) return;
        const att = ensureRelationshipAttachments(rel);
        const trimmed = notesHtml.trim();
        att.notesHtml = trimmed.length > 0 ? notesHtml : undefined;
      });
    },

    addRelationshipLink(relId: string, url: string, kind: NodeLink['kind'] = 'WEB') {
      const cleaned = url.trim();
      if (!cleaned) return;
      applyDocRecipe('Ссылка связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (!rel) return;
        const att = ensureRelationshipAttachments(rel);
        att.links.push({
          id: createId({ entity: 'link', origin: 'manual' }),
          url: cleaned,
          kind,
        });
      });
    },

    removeRelationshipLink(relId: string, linkId: string) {
      applyDocRecipe('Удаление ссылки связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (!rel?.attachments) return;
        rel.attachments.links = rel.attachments.links.filter((l) => l.id !== linkId);
      });
    },

    attachFileToRelationship(relId: string, assetMeta: AssetMeta) {
      applyDocRecipe('Прикрепление файла к связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (!rel) return;
        draft.assets[assetMeta.id] = assetMeta;
        const att = ensureRelationshipAttachments(rel);
        const item: AttachedFile = {
          id: createId({ entity: 'attachment', origin: 'manual' }),
          assetId: assetMeta.id,
          name: assetMeta.originalName || 'file',
          mimeType: assetMeta.mimeType || 'application/octet-stream',
          byteSize: assetMeta.byteSize,
        };
        att.attachedFiles = [...(att.attachedFiles ?? []), item];
      });
    },

    removeFileFromRelationship(relId: string, fileId: string) {
      applyDocRecipe('Удаление файла из связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (!rel?.attachments?.attachedFiles) return;
        const next = rel.attachments.attachedFiles.filter((f) => f.id !== fileId);
        rel.attachments.attachedFiles = next.length > 0 ? next : undefined;
      });
    },

    attachImageToRelationship(relId: string, assetMeta: AssetMeta) {
      applyDocRecipe('Прикрепление изображения к связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (!rel) return;
        draft.assets[assetMeta.id] = assetMeta;
        const att = ensureRelationshipAttachments(rel);
        const maxSide = 150;
        const rawW = assetMeta.width ?? 140;
        const rawH = assetMeta.height ?? 100;
        const scale = Math.min(1, maxSide / Math.max(rawW, rawH));
        const w = Math.round(rawW * scale);
        const h = Math.round(rawH * scale);
        att.branchImages.push({
          id: createId(),
          assetId: assetMeta.id,
          width: w,
          height: h,
          offsetX: 0,
          offsetY: -(h / 2 + 24),
        });
      });
    },

    updateRelationshipImage(
      relId: string,
      imageId: string,
      patch: Partial<Pick<BranchImage, 'width' | 'height' | 'offsetX' | 'offsetY' | 'rotation'>>,
      inTransaction = false,
    ) {
      applyDocRecipe(
        'Перемещение изображения связи',
        (draft) => {
          const rel = draft.relationships?.find((r) => r.id === relId);
          const img = rel?.attachments?.branchImages?.find((b) => b.id === imageId);
          if (!img) return;
          if (patch.width !== undefined) {
            img.width = Math.max(32, Math.min(1600, Math.round(patch.width)));
          }
          if (patch.height !== undefined) {
            img.height = Math.max(32, Math.min(1600, Math.round(patch.height)));
          }
          if (patch.offsetX !== undefined) {
            img.offsetX = Math.round(patch.offsetX * 10) / 10;
          }
          if (patch.offsetY !== undefined) {
            img.offsetY = Math.round(patch.offsetY * 10) / 10;
          }
          if (patch.rotation !== undefined) {
            const norm = ((((patch.rotation + 180) % 360) + 360) % 360) - 180;
            img.rotation = Math.abs(norm) < 0.05 ? undefined : Math.round(norm * 10) / 10;
          }
        },
        { inTransaction },
      );
    },

    removeRelationshipImage(relId: string, imageId: string) {
      applyDocRecipe('Удаление изображения связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (!rel?.attachments?.branchImages) return;
        rel.attachments.branchImages = rel.attachments.branchImages.filter(
          (img) => img.id !== imageId,
        );
      });
    },

    toggleRelationshipIcon(relId: string, icon: string) {
      applyDocRecipe('Иконка связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (!rel) return;
        const att = ensureRelationshipAttachments(rel);
        const current = [...(att.icons ?? [])];
        const idx = current.indexOf(icon);
        if (idx !== -1) {
          current.splice(idx, 1);
        } else {
          current.push(icon);
        }
        att.icons = current.length > 0 ? current : undefined;
      });
    },

    toggleNodeIcon(nodeId: string, icon: string) {
      applyDocRecipe('Иконка узла', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        const current = node.attachments.icons ?? [];
        const idx = current.indexOf(icon);
        if (idx !== -1) {
          current.splice(idx, 1);
        } else {
          current.push(icon);
        }
        node.attachments.icons = current.length > 0 ? current : undefined;
      });
    },

    reparentNode(
      nodeId: string,
      newParentId: string,
      options?: {
        inTransaction?: boolean;
        arrangeOnCanvas?: boolean;
        dropWorld?: Point;
      },
    ): boolean {
      return this.reparentNodes([nodeId], newParentId, options) > 0;
    },

    reparentNodes(
      nodeIds: string[],
      newParentId: string,
      options?: {
        inTransaction?: boolean;
        arrangeOnCanvas?: boolean;
        dropWorld?: Point;
      },
    ): number {
      const currentDoc = store.state.doc;
      const newParent = currentDoc.nodes[newParentId];
      if (!newParent || newParent.locked) {
        return 0;
      }

      const topIds = getMinimalTopLevelNodeIds(currentDoc, nodeIds);
      const validIds = topIds.filter((nodeId) => {
        const node = currentDoc.nodes[nodeId];
        if (!node || node.kind === 'central' || node.locked || nodeId === newParentId) {
          return false;
        }
        if (node.parentId === newParentId) {
          return false;
        }
        // Защита от циклов: нельзя перенести узел внутрь собственного потомка
        const ownSubtree = new Set(getSubtreeIds(currentDoc, nodeId, true));
        return !ownSubtree.has(newParentId);
      });

      if (validIds.length === 0) {
        return 0;
      }

      const orderedIds = [...validIds].sort((a, b) => {
        const na = currentDoc.nodes[a];
        const nb = currentDoc.nodes[b];
        if (!na || !nb) return 0;
        const dy = na.geometry.y - nb.geometry.y;
        return Math.abs(dy) > 4 ? dy : na.geometry.x - nb.geometry.x;
      });

      applyDocRecipe(
        orderedIds.length > 1
          ? 'Перепривязка веток к новому родителю'
          : 'Перепривязка ветки к новому родителю',
        (draft) => {
          const targetParent = draft.nodes[newParentId];
          if (!targetParent || targetParent.locked) return;
          targetParent.collapsed = false;
          const isDark = isDarkThemeId(draft.settings.themeId);

          for (const nodeId of orderedIds) {
            const targetNode = draft.nodes[nodeId];
            if (!targetNode || targetNode.locked || targetNode.kind === 'central') continue;

            if (targetNode.parentId && draft.nodes[targetNode.parentId]) {
              const oldParent = draft.nodes[targetNode.parentId]!;
              oldParent.childrenIds = oldParent.childrenIds.filter((id) => id !== nodeId);
            }

            const nextColor =
              targetParent.kind === 'central'
                ? getNextPaletteColor(draft, targetParent.id)
                : targetParent.style.branchColor;

            if (options?.arrangeOnCanvas) {
              let desiredPos: Point | null = null;

              if (targetParent.kind === 'central') {
                const dropX = options.dropWorld?.x;
                const dir: 1 | -1 =
                  dropX !== undefined && Math.abs(dropX - targetParent.geometry.x) > 20
                    ? dropX < targetParent.geometry.x
                      ? -1
                      : 1
                    : targetNode.geometry.x < targetParent.geometry.x
                      ? -1
                      : 1;
                const minClearX =
                  (targetParent.geometry.width ?? 220) * 0.5 +
                  (targetNode.kind === 'box' ? 110 : 120);
                const relOutX = (targetNode.geometry.x - targetParent.geometry.x) * dir;
                const sameSideSiblings = targetParent.childrenIds
                  .map((cid) => draft.nodes[cid])
                  .filter(
                    (c): c is MindNode =>
                      Boolean(c) &&
                      (dir === 1
                        ? c!.geometry.x >= targetParent.geometry.x
                        : c!.geometry.x < targetParent.geometry.x),
                  );
                const collides = sameSideSiblings.some(
                  (s) =>
                    Math.abs(s.geometry.y - targetNode.geometry.y) < 42 &&
                    Math.abs(s.geometry.x - targetNode.geometry.x) < 150,
                );
                if (relOutX < minClearX || relOutX > 520 || collides) {
                  const dist = targetNode.kind === 'box' ? 240 : 206;
                  if (sameSideSiblings.length === 0) {
                    desiredPos = {
                      x: targetParent.geometry.x + dir * dist,
                      y: targetParent.geometry.y,
                    };
                  } else {
                    const minY = Math.min(...sameSideSiblings.map((s) => s.geometry.y));
                    const maxY = Math.max(...sameSideSiblings.map((s) => s.geometry.y));
                    const refY = options.dropWorld?.y ?? targetNode.geometry.y;
                    const distAbove = Math.abs(minY - 76 - refY);
                    const distBelow = Math.abs(maxY + 76 - refY);
                    desiredPos = {
                      x: targetParent.geometry.x + dir * dist,
                      y: distBelow <= distAbove ? maxY + 76 : minY - 76,
                    };
                  }
                }
              } else {
                const exitDir: 1 | -1 = getNodeExitDirection(draft, targetParent.id);
                const anchorX =
                  targetParent.kind === 'box'
                    ? targetParent.geometry.x +
                      exitDir * ((targetParent.geometry.width ?? 164) * 0.5)
                    : targetParent.geometry.x;
                const minOutX = targetNode.kind === 'box' ? 120 : 96;
                const relOutX = (targetNode.geometry.x - anchorX) * exitDir;
                const existingChildren = targetParent.childrenIds
                  .map((cid) => draft.nodes[cid])
                  .filter((c): c is MindNode => Boolean(c));
                const collides = existingChildren.some(
                  (s) =>
                    Math.abs(s.geometry.y - targetNode.geometry.y) < 38 &&
                    Math.abs(s.geometry.x - targetNode.geometry.x) < 140,
                );
                if (relOutX < minOutX || relOutX > 460 || collides) {
                  desiredPos = computeNewChildPlacement(draft, newParentId, targetNode.kind);
                }
              }

              if (desiredPos) {
                const shiftX = desiredPos.x - targetNode.geometry.x;
                const shiftY = desiredPos.y - targetNode.geometry.y;
                for (const sid of getSubtreeIds(draft, nodeId, true)) {
                  const sub = draft.nodes[sid];
                  if (!sub || sub.locked) continue;
                  sub.geometry.x += shiftX;
                  sub.geometry.y += shiftY;
                }
              }
            }

            targetParent.childrenIds.push(nodeId);
            targetNode.parentId = newParentId;
            targetNode.geometry.capturePos = undefined;
            targetNode.geometry.controlPoints = undefined;
            targetNode.geometry.quadrantSlot =
              targetParent.kind === 'central'
                ? resolveCartesianQuadrant(targetNode.geometry, targetParent.geometry)
                : undefined;

            for (const sid of getSubtreeIds(draft, nodeId, true)) {
              const sub = draft.nodes[sid];
              if (!sub) continue;
              sub.style.branchColor = nextColor;
              if (sub.kind === 'box') {
                sub.style.fillColor = tintForTheme(nextColor, isDark);
              }
            }

            alignSubtreeToExitDirection(draft, nodeId);
            if (targetNode.kind === 'organic') {
              adjustOrganicBranchLengthForText(draft, nodeId);
            }
            if (options?.arrangeOnCanvas) {
              resolveTreeOverlapsFromNode(draft, newParentId, { anchorChildId: nodeId });
            }
          }
        },
        { inTransaction: options?.inTransaction },
      );

      if (orderedIds.length === 1) {
        this.selectNode(orderedIds[0]!);
      } else {
        const primary = orderedIds[0]!;
        store.setState((prev) => ({
          ...prev,
          selectedNodeId: primary,
          selectedNodeIds: orderedIds,
          selectionAnchorId: primary,
          selectedRelIds: [],
          editingNodeId: null,
          editingRelId: null,
        }));
      }
      return orderedIds.length;
    },

    setNodeCapturePosition(nodeId: string, pos: Point, inTransaction = false) {
      applyDocRecipe(
        'Перемещение пузыря идеи',
        (draft) => {
          const node = draft.nodes[nodeId];
          if (!node || node.locked) return;
          node.geometry.capturePos = { x: pos.x, y: pos.y };
        },
        { inTransaction },
      );
    },

    resetCapturePositions() {
      applyDocRecipe('Авто-группировка пузырей', (draft) => {
        for (const node of Object.values(draft.nodes)) {
          if (node.locked) continue;
          node.geometry.capturePos = undefined;
        }
      });
    },

    moveNodeBy(nodeId: string, dx: number, dy: number, inTransaction = false) {
      this.moveNodesBy([nodeId], dx, dy, inTransaction);
    },

    moveNodesBy(nodeIds: string[], dx: number, dy: number, inTransaction = false) {
      if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) return;
      if (nodeIds.length === 0) return;
      applyDocRecipe(
        nodeIds.length > 1 ? 'Перемещение выделенных веток' : 'Перемещение ветки',
        (draft) => {
          const topIds = getMinimalTopLevelNodeIds(draft, nodeIds);
          for (const rootId of topIds) {
            const target = draft.nodes[rootId];
            if (!target || target.locked) continue;

            const parent = target.parentId ? draft.nodes[target.parentId] : undefined;
            const prevSide: 1 | -1 =
              parent && target.geometry.x < parent.geometry.x ? -1 : 1;

            const subtreeIds = getSubtreeIds(draft, rootId, true);
            for (const id of subtreeIds) {
              const n = draft.nodes[id];
              if (!n || n.locked) continue;
              n.geometry.x += dx;
              n.geometry.y += dy;
            }

            if (parent && appSettingsStore.state.autoFlipSubtreeOnDrag) {
              const nextSide: 1 | -1 = target.geometry.x < parent.geometry.x ? -1 : 1;
              if (prevSide !== nextSide) {
                mirrorNodeOwnAttachmentsAndCurve(target);
              }
              alignSubtreeToExitDirection(draft, rootId);
            }
            if (parent?.kind === 'central' && target.geometry.quadrantSlot !== undefined) {
              target.geometry.quadrantSlot = resolveCartesianQuadrant(
                target.geometry,
                parent.geometry,
              );
            }
          }
        },
        { inTransaction },
      );
    },

    moveNodeTo(nodeId: string, targetX: number, targetY: number, inTransaction = false) {
      const node = store.state.doc.nodes[nodeId];
      if (!node || node.locked) return;
      this.moveNodeBy(nodeId, targetX - node.geometry.x, targetY - node.geometry.y, inTransaction);
    },

    updateControlPoint(
      nodeId: string,
      pointIndex: 0 | 1,
      absPos: Point,
      inTransaction = false,
    ) {
      applyDocRecipe(
        'Изменение изгиба ветки',
        (draft) => {
          const node = draft.nodes[nodeId];
          if (!node || !node.parentId || node.locked) return;
          const parent = draft.nodes[node.parentId];
          if (!parent) return;

          const currentCurve = computeBranchCurve(node, parent, draft.settings.organicness);
          const existing = node.geometry.controlPoints ?? [
            absControlPointToRel(currentCurve.p0, currentCurve.p3, currentCurve.c1),
            absControlPointToRel(currentCurve.p0, currentCurve.p3, currentCurve.c2),
          ];

          const updatedRel = absControlPointToRel(currentCurve.p0, currentCurve.p3, absPos);
          node.geometry.controlPoints =
            pointIndex === 0 ? [updatedRel, existing[1]] : [existing[0], updatedRel];
          if (appSettingsStore.state.autoFlipSubtreeOnDrag) {
            alignSubtreeToExitDirection(draft, nodeId);
          }
        },
        { inTransaction },
      );
    },

    resetControlPoints(nodeId: string) {
      this.resetNodesControlPoints([nodeId]);
    },

    resetNodesControlPoints(nodeIds: string[]) {
      if (nodeIds.length === 0) return;
      applyDocRecipe('Сброс изгиба веток', (draft) => {
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (node && !node.locked) {
            node.geometry.controlPoints = undefined;
            if (appSettingsStore.state.autoFlipSubtreeOnDrag) {
              alignSubtreeToExitDirection(draft, nodeId);
            }
          }
        }
      });
    },

    resizeBoxNode(nodeId: string, width: number, height: number, inTransaction = false) {
      applyDocRecipe(
        'Изменение размера блока',
        (draft) => {
          const node = draft.nodes[nodeId];
          if (!node || node.locked || (node.kind !== 'box' && node.kind !== 'central')) return;
          node.geometry.width = Math.max(90, Math.round(width));
          node.geometry.height = Math.max(38, Math.round(height));
          node.geometry.userSized = true;
        },
        { inTransaction },
      );
    },

    toggleCollapse(nodeId: string, options?: { recursive?: boolean }) {
      this.toggleCollapseNodes([nodeId], options);
    },

    toggleCollapseNodes(nodeIds: string[], options?: { recursive?: boolean }) {
      if (nodeIds.length === 0) return;
      applyDocRecipe(
        options?.recursive
          ? 'Рекурсивное сворачивание/разворачивание поддерева'
          : 'Сворачивание/разворачивание веток',
        (draft) => {
          const eligible = nodeIds
            .map((id) => draft.nodes[id])
            .filter((n): n is MindNode => Boolean(n && n.childrenIds.length > 0));
          if (eligible.length === 0) return;
          const shouldCollapse = eligible.some((n) => !n.collapsed);
          for (const node of eligible) {
            if (options?.recursive) {
              for (const sid of getSubtreeIds(draft, node.id, true)) {
                const sub = draft.nodes[sid];
                if (sub && sub.childrenIds.length > 0) {
                  sub.collapsed = shouldCollapse;
                }
              }
            } else {
              node.collapsed = shouldCollapse;
            }
            if (!node.collapsed) {
              alignSubtreeToExitDirection(draft, node.id);
            }
          }
        },
      );
      this.liftHiddenSelectionToVisibleAncestor();
    },

    setSubtreeCollapsed(nodeId: string, collapsed: boolean) {
      if (!store.state.doc.nodes[nodeId]) return;
      applyDocRecipe(
        collapsed ? 'Сворачивание всего поддерева' : 'Разворачивание всего поддерева',
        (draft) => {
          const rootTarget = draft.nodes[nodeId];
          if (!rootTarget) return;
          for (const sid of getSubtreeIds(draft, nodeId, true)) {
            const sub = draft.nodes[sid];
            if (!sub || sub.childrenIds.length === 0) continue;
            if (collapsed && sid === nodeId && sub.kind === 'central') {
              sub.collapsed = false;
            } else {
              sub.collapsed = collapsed;
            }
          }
          if (!rootTarget.collapsed) {
            alignSubtreeToExitDirection(draft, nodeId);
          }
        },
      );
      this.liftHiddenSelectionToVisibleAncestor();
    },

    expandAll() {
      const hasCollapsed = Object.values(store.state.doc.nodes).some(
        (n) => n.collapsed && n.childrenIds.length > 0,
      );
      if (!hasCollapsed) return;
      applyDocRecipe('Разворачивание всего дерева', (draft) => {
        for (const node of Object.values(draft.nodes)) {
          if (node.collapsed) {
            node.collapsed = false;
          }
        }
        for (const rootId of draft.rootIds) {
          alignSubtreeToExitDirection(draft, rootId);
        }
      });
    },

    collapseToLevel(maxVisibleDepth: number) {
      const clampedLevel = Math.max(0, Math.round(maxVisibleDepth));
      applyDocRecipe(
        clampedLevel === 0
          ? 'Сворачивание до центральных идей'
          : `Сворачивание дерева до уровня ${clampedLevel}`,
        (draft) => {
          const visited = new Set<string>();
          const walk = (id: string, depth: number) => {
            if (visited.has(id)) return;
            visited.add(id);
            const node = draft.nodes[id];
            if (!node) return;
            if (node.childrenIds.length > 0) {
              node.collapsed = depth >= clampedLevel;
            } else if (node.collapsed) {
              node.collapsed = false;
            }
            for (const cid of node.childrenIds) {
              walk(cid, depth + 1);
            }
          };
          for (const rootId of draft.rootIds) {
            walk(rootId, 0);
            if (!draft.nodes[rootId]?.collapsed) {
              alignSubtreeToExitDirection(draft, rootId);
            }
          }
        },
      );
      this.liftHiddenSelectionToVisibleAncestor();
    },

    liftHiddenSelectionToVisibleAncestor() {
      store.setState((prev) => {
        const visibleSet = new Set(getVisibleNodeIds(prev.doc));
        const liftId = (id: string | null): string | null => {
          if (!id || !prev.doc.nodes[id]) return null;
          if (visibleSet.has(id)) return id;
          let cur = prev.doc.nodes[id];
          const seen = new Set<string>();
          while (cur && cur.parentId && !seen.has(cur.id)) {
            seen.add(cur.id);
            const p = prev.doc.nodes[cur.parentId];
            if (!p) break;
            if (visibleSet.has(p.id)) return p.id;
            cur = p;
          }
          return prev.doc.rootIds[0] ?? null;
        };

        const allVisible =
          prev.selectedNodeIds.every((id) => visibleSet.has(id)) &&
          (!prev.selectedNodeId || visibleSet.has(prev.selectedNodeId)) &&
          (!prev.editingNodeId || visibleSet.has(prev.editingNodeId));
        if (allVisible) return prev;

        const liftedIds = Array.from(
          new Set(
            prev.selectedNodeIds
              .map((id) => liftId(id))
              .filter((id): id is string => Boolean(id)),
          ),
        );
        const liftedPrimary =
          liftId(prev.selectedNodeId) ?? liftedIds[0] ?? prev.doc.rootIds[0] ?? null;
        const nextIds =
          liftedPrimary && !liftedIds.includes(liftedPrimary)
            ? [...liftedIds, liftedPrimary]
            : liftedIds;

        return {
          ...prev,
          selectedNodeId: liftedPrimary,
          selectedNodeIds: nextIds,
          selectionAnchorId: liftId(prev.selectionAnchorId) ?? liftedPrimary,
          editingNodeId:
            prev.editingNodeId && visibleSet.has(prev.editingNodeId) ? prev.editingNodeId : null,
        };
      });
    },

    togglePin(nodeId: string) {
      this.togglePinNodes([nodeId]);
    },

    togglePinNodes(nodeIds: string[]) {
      if (nodeIds.length === 0) return;
      applyDocRecipe('Закрепление веток', (draft) => {
        const eligible = nodeIds
          .map((id) => draft.nodes[id])
          .filter((n): n is MindNode => Boolean(n && !n.locked));
        if (eligible.length === 0) return;
        const shouldPin = eligible.some((n) => !n.pinned);
        for (const node of eligible) {
          node.pinned = shouldPin;
        }
      });
    },

    toggleLock(nodeId: string) {
      this.toggleLockNodes([nodeId]);
    },

    toggleLockNodes(nodeIds: string[]) {
      if (nodeIds.length === 0) return;
      let lockedIdsToStopEdit: Set<string> | null = null;
      applyDocRecipe('Блокировка веток', (draft) => {
        const eligible = nodeIds
          .map((id) => draft.nodes[id])
          .filter((n): n is MindNode => Boolean(n));
        if (eligible.length === 0) return;
        const shouldLock = eligible.some((n) => !n.locked);
        if (shouldLock) {
          lockedIdsToStopEdit = new Set(eligible.map((n) => n.id));
        }
        for (const node of eligible) {
          node.locked = shouldLock ? true : undefined;
        }
      });
      if (lockedIdsToStopEdit && store.state.editingNodeId) {
        const set: Set<string> = lockedIdsToStopEdit;
        if (set.has(store.state.editingNodeId)) {
          this.stopEditing();
        }
      }
    },

    setBranchColor(nodeId: string, color: string, propagateToSubtree = true) {
      this.setBranchesColor([nodeId], color, propagateToSubtree);
    },

    setBranchesColor(nodeIds: string[], color: string, propagateToSubtree = true) {
      if (nodeIds.length === 0) return;
      applyDocRecipe('Изменение цвета веток', (draft) => {
        const touched = new Set<string>();
        for (const nodeId of nodeIds) {
          const rootTarget = draft.nodes[nodeId];
          if (!rootTarget || rootTarget.locked) continue;
          const ids = propagateToSubtree ? getSubtreeIds(draft, nodeId, true) : [nodeId];
          for (const id of ids) {
            if (touched.has(id)) continue;
            touched.add(id);
            const n = draft.nodes[id];
            if (!n || n.locked) continue;
            n.style.branchColor = color;
            if (n.kind === 'box') {
              n.style.fillColor = lightenHex(color, 0.85);
            }
          }
        }
      });
    },

    setFillColor(nodeId: string, fillColor: string) {
      this.setFillColors([nodeId], fillColor);
    },

    setFillColors(nodeIds: string[], fillColor: string) {
      if (nodeIds.length === 0) return;
      applyDocRecipe('Изменение цвета заливки', (draft) => {
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked) continue;
          node.style.fillColor = fillColor;
        }
      });
    },

    setNodeKind(nodeId: string, kind: Exclude<NodeKind, 'central'>) {
      this.setNodesKind([nodeId], kind);
    },

    setNodesKind(nodeIds: string[], kind: Exclude<NodeKind, 'central'>) {
      if (nodeIds.length === 0) return;
      applyDocRecipe('Смена типа веток', (draft) => {
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked || node.kind === 'central' || node.kind === kind) continue;

          node.kind = kind;
          if (kind === 'box') {
            node.style.fillColor = node.style.fillColor ?? lightenHex(node.style.branchColor, 0.85);
            const dims = computeBoxDimensions(node);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
            node.geometry.userSized = false;
          } else {
            node.geometry.width = undefined;
            node.geometry.height = undefined;
            node.geometry.userSized = undefined;
            adjustOrganicBranchLengthForText(draft, nodeId);
          }
        }
      });
    },

    setBoxShape(nodeId: string, boxShape: BoxShape) {
      this.setBoxesShape([nodeId], boxShape);
    },

    setBoxesShape(nodeIds: string[], boxShape: BoxShape) {
      if (nodeIds.length === 0) return;
      applyDocRecipe('Смена формы блока', (draft) => {
        const isDark =
          isDarkThemeId(draft.settings.themeId) ||
          isDarkBackgroundColor(draft.settings.backgroundColor);
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked || node.kind === 'central') continue;

          const wasOrganic = node.kind !== 'box';
          if (wasOrganic) {
            node.kind = 'box';
            node.style.fillColor = node.style.fillColor ?? tintForTheme(node.style.branchColor, isDark);
            node.geometry.userSized = false;
          }
          node.style.boxShape = boxShape;
          if (wasOrganic || !node.geometry.userSized) {
            node.geometry.width = undefined;
            node.geometry.height = undefined;
            const dims = computeBoxDimensions(node);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
          }
        }
      });
    },

    applyBoxRolePreset(nodeIds: string[], presetId: BoxRolePresetId) {
      if (nodeIds.length === 0) return;
      const preset = getBoxRolePreset(presetId);
      if (!preset) return;
      applyDocRecipe(`Пресет роли: ${preset.label}`, (draft) => {
        const isDark =
          isDarkThemeId(draft.settings.themeId) ||
          isDarkBackgroundColor(draft.settings.backgroundColor);
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked || node.kind === 'central') continue;

          const wasOrganic = node.kind !== 'box';
          node.kind = 'box';
          node.style.boxShape = preset.boxShape;
          node.style.branchColor = preset.color;
          node.style.fillColor = tintForTheme(preset.color, isDark);
          node.style.bold = preset.bold;

          if (wasOrganic || !node.geometry.userSized) {
            node.geometry.userSized = false;
            node.geometry.width = undefined;
            node.geometry.height = undefined;
            const dims = computeBoxDimensions(node);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
          }
        }
      });
    },

    setCentralShape(nodeId: string, centralShape: CentralShape) {
      this.setCentralsShape([nodeId], centralShape);
    },

    setCentralsShape(nodeIds: string[], centralShape: CentralShape) {
      if (nodeIds.length === 0) return;
      applyDocRecipe('Смена формы центральной идеи', (draft) => {
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked || node.kind !== 'central') continue;

          node.style.centralShape = centralShape;
          if (!node.geometry.userSized && !node.attachments.centralImageAssetId) {
            if (centralShape === 'diamond') {
              node.geometry.width = 252;
              node.geometry.height = 148;
            } else if (centralShape === 'cloud') {
              node.geometry.width = 246;
              node.geometry.height = 138;
            } else {
              node.geometry.width = 220;
              node.geometry.height = 124;
            }
          }
        }
      });
    },

    updateNodeStyle(
      nodeId: string,
      patch: Partial<Pick<MindNode['style'], 'fontFamily' | 'fontSize' | 'bold' | 'italic' | 'textColor'>>,
    ) {
      this.updateNodesStyle([nodeId], patch);
    },

    updateNodesStyle(
      nodeIds: string[],
      patch: Partial<Pick<MindNode['style'], 'fontFamily' | 'fontSize' | 'bold' | 'italic' | 'textColor'>>,
    ) {
      if (nodeIds.length === 0) return;
      applyDocRecipe('Изменение стиля текста', (draft) => {
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked) continue;
          if (patch.fontFamily !== undefined) node.style.fontFamily = patch.fontFamily;
          if (patch.fontSize !== undefined) {
            node.style.fontSize = Math.max(10, Math.min(64, patch.fontSize));
          }
          if (patch.bold !== undefined) node.style.bold = patch.bold;
          if (patch.italic !== undefined) node.style.italic = patch.italic;
          if (patch.textColor !== undefined) node.style.textColor = patch.textColor;

          if (node.kind === 'organic') {
            adjustOrganicBranchLengthForText(draft, nodeId);
          } else if (node.kind === 'box' && !node.geometry.userSized) {
            const dims = computeBoxDimensions(node);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
          }
        }
      });
    },

    setNotesHtml(nodeId: string, notesHtml: string) {
      applyDocRecipe('Обновление заметки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        const trimmed = notesHtml.trim();
        node.attachments.notesHtml = trimmed.length > 0 ? notesHtml : undefined;
      });
    },

    addLink(nodeId: string, url: string, kind: NodeLink['kind'] = 'WEB') {
      const cleaned = url.trim();
      if (!cleaned) return;
      applyDocRecipe('Добавление ссылки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        node.attachments.links.push({
          id: createId({ entity: 'link', origin: 'manual' }),
          url: cleaned,
          kind,
        });
      });
    },

    removeLink(nodeId: string, linkId: string) {
      applyDocRecipe('Удаление ссылки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        node.attachments.links = node.attachments.links.filter((l) => l.id !== linkId);
      });
    },

    attachFileToNode(nodeId: string, assetMeta: AssetMeta) {
      applyDocRecipe('Прикрепление файла к ветке', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        draft.assets[assetMeta.id] = assetMeta;
        const item: AttachedFile = {
          id: createId({ entity: 'attachment', origin: 'manual' }),
          assetId: assetMeta.id,
          name: assetMeta.originalName || 'file',
          mimeType: assetMeta.mimeType || 'application/octet-stream',
          byteSize: assetMeta.byteSize,
        };
        node.attachments.attachedFiles = [...(node.attachments.attachedFiles ?? []), item];
      });
    },

    removeFileFromNode(nodeId: string, fileId: string) {
      applyDocRecipe('Удаление файла из ветки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked || !node.attachments.attachedFiles) return;
        const next = node.attachments.attachedFiles.filter((f) => f.id !== fileId);
        node.attachments.attachedFiles = next.length > 0 ? next : undefined;
      });
    },

    registerAssetAndAttach(
      nodeId: string,
      assetMeta: AssetMeta,
      mode: 'central' | 'branch',
    ) {
      applyDocRecipe('Прикрепление изображения', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        draft.assets[assetMeta.id] = assetMeta;

        if (mode === 'central' || node.kind === 'central') {
          node.attachments.centralImageAssetId = assetMeta.id;
          if (assetMeta.width && assetMeta.height) {
            const scale = Math.min(1, 260 / Math.max(assetMeta.width, assetMeta.height));
            node.geometry.width = Math.max(140, Math.round(assetMeta.width * scale));
            node.geometry.height = Math.max(100, Math.round(assetMeta.height * scale));
          }
        } else {
          const maxSide = 160;
          const rawW = assetMeta.width ?? 140;
          const rawH = assetMeta.height ?? 100;
          const scale = Math.min(1, maxSide / Math.max(rawW, rawH));
          const w = Math.round(rawW * scale);
          const h = Math.round(rawH * scale);
          const img: BranchImage = {
            id: createId(),
            assetId: assetMeta.id,
            width: w,
            height: h,
            offsetX: 0,
            offsetY: -(h / 2 + 28),
          };
          node.attachments.branchImages.push(img);
        }
      });
    },

    removeImageAttachment(nodeId: string, branchImageId?: string) {
      applyDocRecipe('Удаление изображения', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        if (!branchImageId && node.kind === 'central') {
          node.attachments.centralImageAssetId = undefined;
        } else if (branchImageId) {
          node.attachments.branchImages = node.attachments.branchImages.filter(
            (img) => img.id !== branchImageId,
          );
        }
      });
    },

    updateBranchImage(
      nodeId: string,
      branchImageId: string,
      patch: Partial<Pick<BranchImage, 'width' | 'height' | 'offsetX' | 'offsetY' | 'rotation'>>,
      inTransaction = false,
    ) {
      applyDocRecipe(
        'Трансформация изображения',
        (draft) => {
          const node = draft.nodes[nodeId];
          if (!node || node.locked) return;
          const img = node.attachments.branchImages.find((b) => b.id === branchImageId);
          if (!img) return;
          if (patch.width !== undefined) {
            img.width = Math.max(32, Math.min(1600, Math.round(patch.width)));
          }
          if (patch.height !== undefined) {
            img.height = Math.max(32, Math.min(1600, Math.round(patch.height)));
          }
          if (patch.offsetX !== undefined) {
            img.offsetX = Math.round(patch.offsetX * 10) / 10;
          }
          if (patch.offsetY !== undefined) {
            img.offsetY = Math.round(patch.offsetY * 10) / 10;
          }
          if (patch.rotation !== undefined) {
            const norm = ((((patch.rotation + 180) % 360) + 360) % 360) - 180;
            img.rotation = Math.abs(norm) < 0.05 ? undefined : Math.round(norm * 10) / 10;
          }
        },
        { inTransaction },
      );
    },

    updateSettings(patch: Partial<MapDocument['settings']>) {
      applyDocRecipe('Изменение настроек карты', (draft) => {
        Object.assign(draft.settings, patch);
      });
    },

    cleanUpLayout() {
      applyDocRecipe('Авто-выравнивание карты', (draft) => {
        applySmartLayoutInPlace(draft);
      });
    },

    setViewMode(viewMode: WorkspaceViewMode) {
      applyDocRecipe(
        'Переключение режима отображения',
        (draft) => {
          draft.settings.viewMode = viewMode;
        },
        { recordHistory: false },
      );
    },

    applyThemePreset(themeId: string) {
      const preset = MAP_THEME_PRESETS.find((t) => t.id === themeId);
      if (!preset) return;

      applyDocRecipe(`Тема: ${preset.name}`, (draft) => {
        draft.settings.themeId = preset.id;
        draft.settings.backgroundColor = preset.backgroundColor;
        draft.settings.palette = [...preset.palette];

        let rootIdx = 0;
        for (const rootId of draft.rootIds) {
          const root = draft.nodes[rootId];
          if (!root) continue;
          root.style.branchColor = preset.palette[rootIdx % preset.palette.length]!;
          root.style.fillColor = preset.centralFill;
          root.style.textColor = preset.textColor;
          rootIdx += 1;

          root.childrenIds.forEach((branchId, bIdx) => {
            const branchColor = preset.palette[bIdx % preset.palette.length]!;
            const subtreeIds = getSubtreeIds(draft, branchId, true);
            for (const sid of subtreeIds) {
              const n = draft.nodes[sid];
              if (!n) continue;
              n.style.branchColor = branchColor;
              n.style.textColor = preset.textColor;
              if (n.kind === 'box') {
                n.style.fillColor = tintForTheme(branchColor, preset.isDark);
              }
            }
          });
        }

        if (draft.boundaries) {
          for (const b of draft.boundaries) {
            const host = draft.nodes[b.nodeId];
            if (host) {
              b.color = host.style.branchColor;
              b.fillColor = tintForTheme(host.style.branchColor, preset.isDark);
            }
          }
        }
      });
    },

    focusNodeInViewport(
      nodeId: string,
      canvasWidth: number,
      canvasHeight: number,
      targetZoom?: number,
    ) {
      const node = store.state.doc.nodes[nodeId];
      if (!node) return;
      this.selectNode(nodeId);

      // Разворачиваем свёрнутых предков, чтобы узел точно стал видимым
      const ancestorsToExpand: string[] = [];
      let cur = node.parentId ? store.state.doc.nodes[node.parentId] : undefined;
      while (cur) {
        if (cur.collapsed) ancestorsToExpand.push(cur.id);
        cur = cur.parentId ? store.state.doc.nodes[cur.parentId] : undefined;
      }
      if (ancestorsToExpand.length > 0) {
        applyDocRecipe(
          'Разворачивание ветки к фокусу',
          (draft) => {
            for (const aid of ancestorsToExpand) {
              if (draft.nodes[aid]) draft.nodes[aid]!.collapsed = false;
            }
          },
          { recordHistory: false },
        );
      }

      const startVp = { ...store.state.doc.viewport };
      const endZoom = targetZoom ?? Math.max(0.95, Math.min(1.4, startVp.zoom));
      const endX = canvasWidth / 2 - node.geometry.x * endZoom;
      const endY = canvasHeight / 2 - node.geometry.y * endZoom;

      if (
        typeof window === 'undefined' ||
        typeof window.requestAnimationFrame !== 'function' ||
        (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
      ) {
        this.setViewport({ x: endX, y: endY, zoom: endZoom });
        return;
      }

      const durationMs = 340;
      const t0 = performance.now();
      const step = (now: number) => {
        const elapsed = Math.min(1, (now - t0) / durationMs);
        const ease = 1 - Math.pow(1 - elapsed, 3);
        this.setViewport({
          x: startVp.x + (endX - startVp.x) * ease,
          y: startVp.y + (endY - startVp.y) * ease,
          zoom: startVp.zoom + (endZoom - startVp.zoom) * ease,
        });
        if (elapsed < 1) {
          window.requestAnimationFrame(step);
        }
      };
      window.requestAnimationFrame(step);
    },

    focusRelationshipInViewport(
      relId: string,
      canvasWidth: number,
      canvasHeight: number,
      targetZoom?: number,
    ) {
      const rel = store.state.doc.relationships?.find((r) => r.id === relId);
      if (!rel) return;
      const src = store.state.doc.nodes[rel.sourceNodeId];
      const tgt = store.state.doc.nodes[rel.targetNodeId];
      if (!src || !tgt) return;

      this.selectRelationship(relId);

      // Разворачиваем свёрнутых предков обоих концов связи, чтобы она была видима
      const ancestorsToExpand = new Set<string>();
      for (const endpoint of [src, tgt]) {
        let cur = endpoint.parentId ? store.state.doc.nodes[endpoint.parentId] : undefined;
        while (cur) {
          if (cur.collapsed) ancestorsToExpand.add(cur.id);
          cur = cur.parentId ? store.state.doc.nodes[cur.parentId] : undefined;
        }
      }
      if (ancestorsToExpand.size > 0) {
        applyDocRecipe(
          'Разворачивание веток к связи',
          (draft) => {
            for (const aid of ancestorsToExpand) {
              if (draft.nodes[aid]) draft.nodes[aid]!.collapsed = false;
            }
          },
          { recordHistory: false },
        );
      }

      const { midPoint } = computeRelationshipCurve(src, tgt, rel.curvatureOffset ?? -60);
      const startVp = { ...store.state.doc.viewport };
      const endZoom = targetZoom ?? Math.max(0.95, Math.min(1.4, startVp.zoom));
      const endX = canvasWidth / 2 - midPoint.x * endZoom;
      const endY = canvasHeight / 2 - midPoint.y * endZoom;

      if (
        typeof window === 'undefined' ||
        typeof window.requestAnimationFrame !== 'function' ||
        (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
      ) {
        this.setViewport({ x: endX, y: endY, zoom: endZoom });
        return;
      }

      const durationMs = 340;
      const t0 = performance.now();
      const step = (now: number) => {
        const elapsed = Math.min(1, (now - t0) / durationMs);
        const ease = 1 - Math.pow(1 - elapsed, 3);
        this.setViewport({
          x: startVp.x + (endX - startVp.x) * ease,
          y: startVp.y + (endY - startVp.y) * ease,
          zoom: startVp.zoom + (endZoom - startVp.zoom) * ease,
        });
        if (elapsed < 1) {
          window.requestAnimationFrame(step);
        }
      };
      window.requestAnimationFrame(step);
    },

    navigateByArrow(direction: 'up' | 'down' | 'left' | 'right') {
      const { doc, selectedNodeId } = store.state;
      if (!selectedNodeId) {
        if (doc.rootIds[0]) this.selectNode(doc.rootIds[0]);
        return;
      }
      const current = doc.nodes[selectedNodeId];
      if (!current) return;

      if (direction === 'up' || direction === 'down') {
        if (current.parentId) {
          const parent = doc.nodes[current.parentId];
          if (parent && parent.childrenIds.length > 1) {
            const sameHemisphere = parent.childrenIds
              .map((id) => doc.nodes[id])
              .filter(
                (n): n is MindNode =>
                  Boolean(n) &&
                  (current.geometry.x >= parent.geometry.x
                    ? n!.geometry.x >= parent.geometry.x
                    : n!.geometry.x < parent.geometry.x),
              )
              .sort((a, b) => a.geometry.y - b.geometry.y);

            const idx = sameHemisphere.findIndex((n) => n.id === current.id);
            const nextIdx = direction === 'up' ? idx - 1 : idx + 1;
            if (nextIdx >= 0 && nextIdx < sameHemisphere.length) {
              this.selectNode(sameHemisphere[nextIdx]!.id);
              return;
            }
          }
        }
      }

      // Пространственный поиск ближайшего видимого узла в нужном направлении
      const visibleIds = getVisibleNodeIds(doc);
      let bestId: string | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      for (const id of visibleIds) {
        if (id === current.id) continue;
        const candidate = doc.nodes[id];
        if (!candidate) continue;
        const dx = candidate.geometry.x - current.geometry.x;
        const dy = candidate.geometry.y - current.geometry.y;

        if (direction === 'right' && dx <= 15) continue;
        if (direction === 'left' && dx >= -15) continue;
        if (direction === 'down' && dy <= 10) continue;
        if (direction === 'up' && dy >= -10) continue;

        const primary = direction === 'left' || direction === 'right' ? Math.abs(dx) : Math.abs(dy);
        const secondary =
          direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx);
        const score = primary + secondary * 2.2;
        if (score < bestScore) {
          bestScore = score;
          bestId = id;
        }
      }

      if (bestId) {
        this.selectNode(bestId);
      }
    },

    setDocPluginData(namespace: string, value: Record<string, unknown> | null) {
      applyDocRecipe(`Настройки плагина (${namespace})`, (draft) => {
        if (value === null) {
          if (draft.pluginData) {
            delete draft.pluginData[namespace];
            if (Object.keys(draft.pluginData).length === 0) {
              draft.pluginData = undefined;
            }
          }
          return;
        }
        const prev =
          (draft.pluginData?.[namespace] as Record<string, unknown> | undefined) ?? {};
        draft.pluginData = {
          ...(draft.pluginData ?? {}),
          [namespace]: { ...prev, ...structuredClone(value) },
        };
      });
    },

    setNodesPluginData(
      nodeIds: string[],
      namespace: string,
      patch: Record<string, unknown> | null,
    ) {
      if (nodeIds.length === 0) return;
      applyDocRecipe(`Метаданные узлов (${namespace})`, (draft) => {
        for (const id of nodeIds) {
          const node = draft.nodes[id];
          if (!node || node.locked) continue;
          if (patch === null) {
            if (node.pluginData) {
              delete node.pluginData[namespace];
              if (Object.keys(node.pluginData).length === 0) {
                node.pluginData = undefined;
              }
            }
            continue;
          }
          const prev =
            (node.pluginData?.[namespace] as Record<string, unknown> | undefined) ?? {};
          node.pluginData = {
            ...(node.pluginData ?? {}),
            [namespace]: { ...prev, ...structuredClone(patch) },
          };
        }
      });
    },

    setRelationshipsPluginData(
      relIds: string[],
      namespace: string,
      patch: Record<string, unknown> | null,
    ) {
      if (relIds.length === 0) return;
      const targetSet = new Set(relIds);
      applyDocRecipe(`Метаданные связей (${namespace})`, (draft) => {
        if (!draft.relationships) return;
        for (const rel of draft.relationships) {
          if (!targetSet.has(rel.id)) continue;
          if (patch === null) {
            if (rel.pluginData) {
              delete rel.pluginData[namespace];
              if (Object.keys(rel.pluginData).length === 0) {
                rel.pluginData = undefined;
              }
            }
            continue;
          }
          const prev =
            (rel.pluginData?.[namespace] as Record<string, unknown> | undefined) ?? {};
          rel.pluginData = {
            ...(rel.pluginData ?? {}),
            [namespace]: { ...prev, ...structuredClone(patch) },
          };
        }
      });
    },

    setNodeQuadrantSlot(
      nodeId: string,
      slot: QuadrantSlot | undefined,
      options?: { relayout?: boolean },
    ) {
      applyDocRecipe('Сектор квадранта ветки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        node.geometry.quadrantSlot = slot;
        if (options?.relayout) {
          applySmartLayoutInPlace(draft);
        }
      });
    },

    applyDocMutation(
      label: string,
      mutator: (draft: MapDocument) => void,
      options?: { recordHistory?: boolean; inTransaction?: boolean },
    ) {
      applyDocRecipe(label, mutator, options);
    },
  };
}

export type EditorController = ReturnType<typeof createEditorStore>;

export { relControlPointToAbs };
