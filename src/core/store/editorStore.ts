// SPDX-License-Identifier: MIT

import { Store } from '@tanstack/store';
import { type Patch, applyPatches, enablePatches, produceWithPatches } from 'immer';
import { computeRelationshipCurve } from '../geometry/annotations';
import { readSpace, removeOrigins } from '../model/thoughtSpace';
import { isLikelyHtmlDocument, markdownNoteHtml, markdownSource } from '../model/markdownNote';
import {
  type MarkdownBranchDraft,
  serializeChildrenToMarkdown,
} from '../model/noteBranchTransfer';
import {
  type SubtreeGraftPlacement,
  type SubtreeTransferPacket,
  graftPacketIntoDocumentInPlace,
  removeMovedNodesFromDocumentInPlace,
} from '../model/subtreeTransfer';
import { remapClonedProjections } from '../model/projections';
import {
  absControlPointToRel,
  evalCubic,
  getEffectiveNodeGrowthAngle,
  getNaturalNodeGrowthAngle,
  getNodeExitDirection,
  getOutwardGizmoAnchor,
  hasExplicitGrowthAngle,
  isNonHorizontalGrowthAngle,
  mirrorNodeOwnAttachmentsAndCurve,
  normalizeAngleRad,
  quantizeGrowthAngleRad,
  relControlPointToAbs,
} from '../geometry/bezier';
import { type BoxRolePresetId, getBoxRolePreset } from '../geometry/boxShapes';
import {
  DEFAULT_NODE_DROP_CAPTURE_RADIUS,
  distancePointToCanvasNode,
  findNearestTreeNodeId,
} from '../geometry/hitTest';
import {
  adjustOrganicBranchLengthForText,
  computeBoxDimensions,
  computeCentralDimensions,
  computeTextEditDimensions,
  computeDisplayBranchCurve,
  computeMapBoundingBox,
  computeSpeedPillMetrics,
  estimateTextWidth,
} from '../geometry/textLayout';
import {
  getEligibleBoundaryTargetIds,
  getNumberableRankGroups,
} from '../layout/actionApplicability';
import {
  type SiblingReorderMode,
  alignSubtreeToExitDirection,
  applySmartLayoutInPlace,
  computeNewChildPlacement,
  computeNodeWorldBounds2D,
  measureVisibleSubtreeBoundsY,
  measureVisibleSubtreeLateralBounds,
  mirrorSubtreeAcrossX,
  rebalanceSimpleLeafSiblingsFan,
  reorderMovedSiblingByLeafNeighborInPlace,
  reorderSiblingNodesInPlace,
  resolveCartesianQuadrant,
  resolveTreeOverlapsFromNode,
} from '../layout/smartLayout';
import { appSettingsStore } from './appSettingsStore';
import {
  type NodeVisualDefaults,
  type NodeVisualKind,
  classifyNodeVisualKind,
  getNodeVisualDefaults,
  getRelationshipVisualDefaults,
  rememberNodeVisualDefaults,
  rememberRelationshipVisualDefaults,
} from './entityVisualDefaultsStore';
import {
  isNonTextContent,
  resolveFallbackRepresentation,
  resolveTextMirror,
} from '../model/content';
import {
  type EntityIdHint,
  FREE_NOTE_TONE_PALETTE,
  type FreeNoteTone,
  createCentralNode,
  createChildNode,
  createEmptyMapDocument,
  createFreeNode,
  createId,
  getFirstCentralNodeTitle,
  getFreeRootIds,
  getNextPaletteColor,
  getSubtreeIds,
  getTreeVisibleNodeIds,
  getVisibleNodeIds,
  inferFreeNodePresentation,
  isCentralRootNode,
  isFramelessPresentationNode,
  isFreeRootNode,
  isInFreeSubtree,
  migrateLegacyStickyLeafletsInDocument,
  nextMonotonicNodeTimestamp,
  normalizeSingleLineTitle,
} from '../model/document';
import {
  CLEAN_V4_PALETTE,
  MAP_THEME_PRESETS,
  isDarkBackgroundColor,
  isDarkThemeId,
  lightenHex,
  tintForTheme,
} from '../model/palettes';
import {
  type GraftedProposalOutcome,
  graftBubbleConstellationsIntoDocument,
  graftGhostProposalIntoDocument,
  removeHorizonParticipantFacet,
  seedAtomicBubblesIntoDocument,
  toggleHorizonPossibilityOrbitResonance,
  upsertHorizonParticipantFacet,
} from '../model/horizon';
import {
  type GraftStreamSedimentOutcome,
  getNodeStreamOriginMeta,
  graftStreamSedimentIntoDocument,
} from '../model/streamSedimentation';
import { resolveEffectiveNodeGrounding } from '../model/cognitiveGrounding';
import {
  getNodeForkMeta,
  normalizeForkMetadataAfterChildRemoval,
} from '../model/decisionForks';
import {
  buildChronologicalNarrativeThread,
  buildHorizonGoalNarrativeThread,
  rebindNarrativeThreadsForSubmapPortal,
  sanitizeNarrativeThread,
} from '../model/narrativeThreads';
import {
  TENSION_POLES_NAMESPACE,
  createPolesFromTensionRelationship,
  estimateTensionVectorsDeterministic,
  getTensionPolesDocMeta,
} from '../model/tensionPoles';
import type {
  AssetMeta,
  AtomicVoiceSeedDraft,
  AttachedFile,
  BoxShape,
  BranchImage,
  BubbleConstellationDraft,
  CentralShape,
  ContentPayload,
  FallbackRepresentation,
  FieldGhostProposal,
  FieldParticipantKind,
  MapDocument,
  MindNode,
  NarrativeThread,
  NodeForkGroupMeta,
  NodeGroundingMeta,
  NodeKind,
  NodeLink,
  NodePresentation,
  NodeThesisDriftDraft,
  PersonalGladeState,
  Point,
  QuadrantSlot,
  Relationship,
  RelationshipAttachments,
  RelationshipStyle,
  StreamSedimentationDraft,
  TensionPoleAxis,
  TensionPolesDocMeta,
  TensionPoleVector,
  WorkspaceViewMode,
  HorizonPossibility,
  HorizonPossibilityState,
  MapRootOriginLink,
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
        Math.abs((a.geometry.growthAngle ?? 0) - (b.geometry.growthAngle ?? 0)) > 0.01 ||
        (a.geometry.growthAngle !== undefined) !== (b.geometry.growthAngle !== undefined) ||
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

export type CanvasToolMode = 'select' | 'pan';

export type ZoomOpticsMode = 'staged' | 'gentle' | 'classic';

export interface EditorState {
  doc: MapDocument;
  canvasTool: CanvasToolMode;
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  selectionAnchorId: string | null;
  selectedRelIds: string[];
  editingNodeId: string | null;
  editingSeedText: string | null;
  editingRelId: string | null;
  /** ID только что созданной интерактивной ветки до её первого подтверждения текстом (для удаления пустой ветки по Esc) */
  freshlyCreatedNodeId: string | null;
  hoveredNodeId: string | null;
  /** Строго локальный ID активной проекционной оптики зрителя (например, 'tension-poles'), НЕ синхронизируется по Yjs */
  activeProjectionOpticId: string | null;
  /** Строго локальный флаг активности оптики «Проверка опор» на экране зрителя */
  groundingOpticActive: boolean;
  /** Строго локальный ID узла-допущения, находящегося под стресс-тестом «А если нет?» (0 Undo, 0 Yjs) */
  assumptionStressTestNodeId: string | null;
  /** Строго локальный просмотр граней развилок `parentNodeId -> variantId | '__compare__'` (0 Undo, 0 Yjs) */
  localPreviewVariantByNodeId: Record<string, string>;
  /** Строго локальный флаг оптики тепловизора «Пульс сада» (0 Undo, 0 Yjs) */
  gardenPulseOpticActive: boolean;
  /** Локальный режим оптики масштабирования: 'staged' (поэтапный LOD + адаптация), 'gentle' (аккуратный без схлопывания), 'classic' (1:1) */
  zoomOpticsMode: ZoomOpticsMode;
  /** Локальный флаг оптического Semantic LOD камеры (по умолчанию true, ≠ node.collapsed) */
  semanticLodEnabled: boolean;
  /** Локальный флаг динамической перекладки ветвей под текущий слой Semantic LOD (0 Undo, 0 Yjs) */
  adaptiveZoomLayoutEnabled: boolean;
  /** Локальный кэш 1-фразовых сводок крон от System 1 (`trunkNodeId -> summary`) */
  canopySummariesByNodeId: Record<string, string>;
  /** Локальный кэш обнаруженных «Трещин тезиса» от System 1 (`nodeId -> draft`) */
  thesisDriftsByNodeId: Record<string, NodeThesisDriftDraft>;
  /** Открыта ли правая двусторонняя панель `Маршрута рассказа` (`Split-Screen`) */
  narrativeSplitOpen: boolean;
  /** Активен ли режим росчерка по узлам (`1 → 2 → 3`) для набора станций маршрута */
  narrativeStrokePicking: boolean;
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

export interface VisibleCanvasLocalRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export function getVisibleMapPaneSize(): { width: number; height: number } {
  if (typeof document !== 'undefined') {
    const candidates = [
      document.querySelector<SVGSVGElement>('svg.canvas-stage'),
      document.querySelector<HTMLElement>('.editor-map-pane'),
    ];
    for (const el of candidates) {
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return { width: rect.width, height: rect.height };
      }
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        return { width: el.clientWidth, height: el.clientHeight };
      }
    }
  }
  if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
    return { width: window.innerWidth, height: window.innerHeight };
  }
  return { width: 1280, height: 800 };
}

export function resolveVisibleCanvasLocalRect(): VisibleCanvasLocalRect {
  let fullW = 1280;
  let fullH = 800;
  let visLeft = 0;
  let visRight = fullW;
  let visTop = 0;
  let visBottom = fullH;
  let measuredTopChrome = false;
  let measuredBottomChrome = false;

  if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
    fullW = window.innerWidth;
    fullH = window.innerHeight;
    visRight = fullW;
    visBottom = fullH;
  }

  if (typeof document !== 'undefined') {
    const stage =
      document.querySelector<SVGSVGElement>('svg.canvas-stage') ??
      document.querySelector<HTMLElement>('.editor-map-pane');
    if (stage) {
      const rect = stage.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        fullW = rect.width;
        fullH = rect.height;
        let absLeft = rect.left;
        let absRight = rect.right;
        let absTop = rect.top;
        let absBottom = rect.bottom;

        const leftDrawers = document.querySelectorAll<HTMLElement>(
          '.outline-drawer, .history-drawer, .fast-toolbar-anchor.dock-left',
        );
        for (const el of leftDrawers) {
          const r = el.getBoundingClientRect();
          if (
            r.width > 0 &&
            r.height > 0 &&
            r.left <= rect.left + 40 &&
            r.right > absLeft &&
            absRight - r.right >= 200
          ) {
            absLeft = r.right;
          }
        }

        const rightDrawers = document.querySelectorAll<HTMLElement>('.inspector-drawer');
        for (const el of rightDrawers) {
          const r = el.getBoundingClientRect();
          if (
            r.width > 0 &&
            r.height > 0 &&
            r.right >= rect.right - 40 &&
            r.left < absRight &&
            r.left - absLeft >= 200
          ) {
            absRight = r.left;
          }
        }

        const topToolbars = document.querySelectorAll<HTMLElement>(
          '.editor-topbar, .main-toolbar',
        );
        for (const el of topToolbars) {
          const r = el.getBoundingClientRect();
          if (
            r.width > 0 &&
            r.height > 0 &&
            r.top <= rect.top + 36 &&
            r.bottom > absTop &&
            r.bottom - rect.top <= 130 &&
            absBottom - r.bottom >= 180
          ) {
            absTop = r.bottom;
            measuredTopChrome = true;
          }
        }

        const bottomDocks = document.querySelectorAll<HTMLElement>(
          '.fast-toolbar-anchor.dock-bottom .fast-toolbar-bar',
        );
        for (const el of bottomDocks) {
          const r = el.getBoundingClientRect();
          if (
            r.width > 0 &&
            r.height > 0 &&
            r.bottom >= rect.bottom - 48 &&
            r.top < absBottom &&
            rect.bottom - r.top <= 140 &&
            r.top - absTop >= 180
          ) {
            absBottom = r.top;
            measuredBottomChrome = true;
          }
        }

        visLeft = absLeft - rect.left;
        visRight = absRight - rect.left;
        visTop = absTop - rect.top;
        visBottom = absBottom - rect.top;
      } else if (stage.clientWidth > 0 && stage.clientHeight > 0) {
        fullW = stage.clientWidth;
        fullH = stage.clientHeight;
        visRight = fullW;
        visBottom = fullH;
      }
    }
  }

  const padX = Math.min(28, Math.max(12, Math.round((visRight - visLeft) * 0.03)));
  const topInset = measuredTopChrome ? 18 : Math.min(64, Math.max(20, Math.round(fullH * 0.08)));
  const bottomInset = measuredBottomChrome
    ? 18
    : Math.min(72, Math.max(20, Math.round(fullH * 0.09)));

  const safeLeft = visLeft + padX;
  const safeRight = Math.max(safeLeft + 120, visRight - padX);
  const safeTop = visTop + topInset;
  const safeBottom = Math.max(safeTop + 96, visBottom - bottomInset);

  return {
    left: safeLeft,
    top: safeTop,
    right: safeRight,
    bottom: safeBottom,
    width: safeRight - safeLeft,
    height: safeBottom - safeTop,
    centerX: (visLeft + visRight) * 0.5,
    centerY: fullH * 0.5,
  };
}

export function resolveVisibleCanvasLocalCenter(): Point {
  const r = resolveVisibleCanvasLocalRect();
  return { x: r.centerX, y: r.centerY };
}

function computeNodeScreenEnvelope(
  doc: MapDocument,
  node: MindNode,
  includeInlineEditor: boolean,
): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  const zoom = doc.viewport.zoom > 0 ? doc.viewport.zoom : 1;
  const vpX = doc.viewport.x;
  const vpY = doc.viewport.y;

  const wb = computeNodeWorldBounds2D(doc, node);
  const isFree = isFreeRootNode(doc, node.id);
  const exitDir = node.parentId ? getNodeExitDirection(doc, node.id) : 1;
  // Запас на кончике под 4-кнопочный пульт управления узлом дерева (BranchTargetGizmo)
  const gizmoPadLeft = !isFree && exitDir === -1 ? 26 : 4;
  const gizmoPadRight = !isFree && exitDir === 1 ? 26 : 4;
  let left = wb.minX * zoom + vpX - gizmoPadLeft;
  let right = wb.maxX * zoom + vpX + gizmoPadRight;
  let top = wb.minY * zoom + vpY - 6;
  let bottom = wb.maxY * zoom + vpY + 6;

  if (includeInlineEditor) {
    const isFrameless = isFramelessPresentationNode(node);
    const isSpeedPill = node.kind === 'organic' && doc.settings.viewMode === 'speed';

    if (isFrameless) {
      const dims = computeBoxDimensions(node, doc);
      const edCenterX = node.geometry.x * zoom + vpX;
      const edCenterY = (node.geometry.y + dims.height * 0.5 + 12) * zoom + vpY;
      left = Math.min(left, edCenterX - 98);
      right = Math.max(right, edCenterX + 98);
      top = Math.min(top, edCenterY - 24);
      bottom = Math.max(bottom, edCenterY + 24);
    } else if (node.kind === 'organic' && !isSpeedPill) {
      let edWorldX = node.geometry.x;
      let edWorldY = node.geometry.y;
      if (node.parentId && doc.nodes[node.parentId]) {
        const curve = computeDisplayBranchCurve(doc, node, doc.nodes[node.parentId]!);
        const mid = evalCubic(curve, 0.58);
        edWorldX = mid.x;
        edWorldY = mid.y - 18;
      }
      const fontSizePx = Math.max(13, Math.min(28, Math.round(node.style.fontSize * zoom)));
      const sampleText = node.text || 'Новая ветка';
      const maxParaW = sampleText
        .split('\n')
        .reduce(
          (acc, ln) =>
            Math.max(
              acc,
              estimateTextWidth(
                ln || ' ',
                fontSizePx,
                node.style.fontFamily,
                node.style.bold,
                node.style.italic,
              ),
            ),
          0,
        );
      const edW = Math.max(184, Math.min(480, Math.ceil(maxParaW + 42)));
      const edH = Math.max(46, Math.ceil(fontSizePx * 1.65 + 20));
      const edScreenX = edWorldX * zoom + vpX;
      const edScreenY = edWorldY * zoom + vpY;
      left = Math.min(left, edScreenX - edW * 0.5);
      right = Math.max(right, edScreenX + edW * 0.5);
      top = Math.min(top, edScreenY - edH * 0.5);
      bottom = Math.max(bottom, edScreenY + edH * 0.5);
    }
  }

  return {
    left,
    top,
    right,
    bottom,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
}

export function resolveNodeVisualCenter(doc: MapDocument, node: MindNode): Point {
  if (node.kind === 'organic') {
    if (doc.settings.viewMode === 'speed') {
      const pill = computeSpeedPillMetrics(doc, node);
      return { x: pill.centerX, y: node.geometry.y };
    }
    if (node.parentId && doc.nodes[node.parentId]) {
      const curve = computeDisplayBranchCurve(doc, node, doc.nodes[node.parentId]!);
      const mid = evalCubic(curve, 0.58);
      return { x: mid.x, y: node.geometry.y };
    }
  }
  return { x: node.geometry.x, y: node.geometry.y };
}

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

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function clonePlainValue<T>(value: T): T {
  if (value === undefined || value === null || typeof value !== 'object') {
    return value;
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Перепривязывает свободные корни (`isFreeRootNode`) к ближайшему видимому узлу дерева,
 * не изменяя их мировых координат `(x, y)`:
 * - если `onlyOrphaned === true`, обновляются только свободные узлы с отсутствующим/удалённым `anchorNodeId`;
 * - если `onlyOrphaned === false`, пересчитываются проекции всех свободных корней (например, при рождении новой Центральной идеи).
 */
function reanchorFreeNodesInDraft(
  draft: MapDocument,
  options?: { onlyOrphaned?: boolean; targetIds?: ReadonlySet<string> },
): void {
  const onlyOrphaned = options?.onlyOrphaned ?? false;
  const targetIds = options?.targetIds;
  const visibleTreeIds = getTreeVisibleNodeIds(draft);

  for (const freeId of getFreeRootIds(draft)) {
    if (targetIds && !targetIds.has(freeId)) continue;
    const freeNode = draft.nodes[freeId];
    if (!freeNode) continue;

    const curAnchorId = freeNode.projection?.anchorNodeId;
    const hasValidTreeAnchor = Boolean(
      curAnchorId && draft.nodes[curAnchorId] && !isInFreeSubtree(draft, curAnchorId),
    );
    if (onlyOrphaned && hasValidTreeAnchor) {
      continue;
    }

    const nextAnchorId = findNearestTreeNodeId(
      draft,
      [{ x: freeNode.geometry.x, y: freeNode.geometry.y }],
      visibleTreeIds,
    );
    const anchor = nextAnchorId ? draft.nodes[nextAnchorId] : undefined;
    if (anchor) {
      freeNode.projection = {
        anchorNodeId: nextAnchorId,
        offsetX: round1(freeNode.geometry.x - anchor.geometry.x),
        offsetY: round1(freeNode.geometry.y - anchor.geometry.y),
      };
    } else {
      freeNode.projection = undefined;
    }
  }
}

function cloneSubtreeInDraft(params: {
  draft: MapDocument;
  sourceRootId: string;
  newParentId: string | null;
  deltaX?: number;
  deltaY?: number;
  pluginId?: string;
}): string | null {
  const { draft, sourceRootId, newParentId, deltaX = 0, deltaY = 0, pluginId } = params;
  const srcRoot = draft.nodes[sourceRootId];
  if (!srcRoot) return null;

  const idMap = new Map<string, string>();
  const subtreeIds = getSubtreeIds(draft, sourceRootId, true);
  for (const sid of subtreeIds) {
    const sn = draft.nodes[sid];
    if (!sn) continue;
    const isFree = sid === sourceRootId && newParentId === null;
    idMap.set(
      sid,
      createId({
        entity: 'node',
        ...(pluginId ? { pluginId } : {}),
        origin: 'clone',
        contentType: sn.content?.type ?? 'text',
        traits: isFree ? ['free', sn.kind] : [sn.kind],
      }),
    );
  }

  for (const sid of subtreeIds) {
    const sn = draft.nodes[sid];
    const clonedId = idMap.get(sid);
    if (!sn || !clonedId) continue;

    const clonedParentId =
      sid === sourceRootId ? newParentId : (sn.parentId ? (idMap.get(sn.parentId) ?? null) : null);

    const clonedNode: MindNode = {
      id: clonedId,
      parentId: clonedParentId,
      childrenIds: sn.childrenIds.map((cid) => idMap.get(cid)).filter((x): x is string => Boolean(x)),
      kind: sn.kind,
      ...(sn.presentation ? { presentation: sn.presentation } : {}),
      ...(sid === sourceRootId && newParentId === null && sn.projection
        ? { projection: clonePlainValue(sn.projection) }
        : {}),
      text: sn.text,
      ...(sn.content ? { content: clonePlainValue(sn.content) } : {}),
      ...(sn.fallbackRepresentation
        ? { fallbackRepresentation: clonePlainValue(sn.fallbackRepresentation) }
        : {}),
      collapsed: sn.collapsed,
      pinned: sn.pinned,
      createdAt: nextMonotonicNodeTimestamp(),
      geometry: {
        ...clonePlainValue(sn.geometry),
        x: round1(sn.geometry.x + deltaX),
        y: round1(sn.geometry.y + deltaY),
      },
      style: clonePlainValue(sn.style),
      attachments: {
        ...clonePlainValue(sn.attachments),
        links: (sn.attachments.links ?? []).map((l) => ({
          ...clonePlainValue(l),
          id: createId({ entity: 'link', origin: 'clone' }),
        })),
        attachedFiles: sn.attachments.attachedFiles?.map((f) => ({
          ...clonePlainValue(f),
          id: createId({ entity: 'attachment', origin: 'clone' }),
        })),
        branchImages: (sn.attachments.branchImages ?? []).map((img) => ({
          ...clonePlainValue(img),
          id: createId({ entity: 'attachment', origin: 'clone' }),
        })),
      },
      ...(sn.pluginData ? { pluginData: clonePlainValue(sn.pluginData) } : {}),
    };

    draft.nodes[clonedId] = clonedNode;
  }

  remapClonedProjections(draft, idMap);
  return idMap.get(sourceRootId) ?? null;
}

function applyRememberedTypographyDefaults(
  node: MindNode,
  defaults: Pick<
    NodeVisualDefaults,
    'fontFamily' | 'fontSize' | 'bold' | 'italic' | 'textColor'
  >,
): void {
  if (defaults.fontFamily !== undefined) node.style.fontFamily = defaults.fontFamily;
  if (defaults.fontSize !== undefined) node.style.fontSize = defaults.fontSize;
  if (defaults.bold !== undefined) node.style.bold = defaults.bold;
  if (defaults.italic !== undefined) node.style.italic = defaults.italic;
  if (defaults.textColor !== undefined) node.style.textColor = defaults.textColor;
}

/**
 * Определяет формат (блок или ветка) для нового узла, создаваемого по Tab / Enter от исходного узла.
 */
export function resolveInheritedChildKind(
  node?: MindNode | null,
): Exclude<NodeKind, 'central'> {
  if (node && node.kind === 'box' && !isFramelessPresentationNode(node)) {
    return 'box';
  }
  return 'organic';
}

function copyInheritedNodeStyle(
  target: MindNode,
  source: MindNode,
  options: { inheritBranchColor: boolean; inheritFillColor: boolean },
): void {
  if (source.kind === 'central' || isFramelessPresentationNode(source)) return;
  if (options.inheritBranchColor) {
    target.style.branchColor = source.style.branchColor;
  }
  target.style.fontFamily = source.style.fontFamily;
  target.style.fontSize = source.style.fontSize;
  target.style.bold = source.style.bold;
  target.style.italic = source.style.italic;
  target.style.textColor = source.style.textColor;
  if (target.kind === 'box' && source.kind === 'box') {
    target.style.boxShape = source.style.boxShape;
    if (options.inheritFillColor && source.style.fillColor !== undefined) {
      target.style.fillColor = source.style.fillColor;
    }
  }
}

export function createEditorStore(
  initialDoc?: MapDocument,
  confirmSourceRemoval?: (count: number) => boolean,
) {
  function allowRemoval(doc: MapDocument, ids: string[]) {
    if (!confirmSourceRemoval) return true;
    const space = readSpace(doc);
    if (!space) return true;
    const removed = new Set(ids.flatMap((id) => getSubtreeIds(doc, id, true)));
    const affected = Object.values(space.revisions).filter((r) =>
      !r.detached && !r.sourceMapId && r.members.some((m) => m.kind === 'node' && removed.has(m.id)),
    );
    return !affected.length || confirmSourceRemoval(affected.length);
  }

  const doc = migrateLegacyStickyLeafletsInDocument(initialDoc ?? createEmptyMapDocument());
  const initialSelected = doc.rootIds[0] ?? null;
  let externalUndoAdapter: ExternalUndoAdapter | null = null;

  const store = new Store<EditorState>({
    doc,
    canvasTool: 'pan',
    selectedNodeId: initialSelected,
    selectedNodeIds: initialSelected ? [initialSelected] : [],
    selectionAnchorId: initialSelected,
    selectedRelIds: [],
    editingNodeId: null,
    editingSeedText: null,
    editingRelId: null,
    freshlyCreatedNodeId: null,
    hoveredNodeId: null,
    activeProjectionOpticId: null,
    groundingOpticActive: false,
    assumptionStressTestNodeId: null,
    localPreviewVariantByNodeId: {},
    gardenPulseOpticActive: false,
    zoomOpticsMode: 'staged',
    semanticLodEnabled: true,
    adaptiveZoomLayoutEnabled: true,
    canopySummariesByNodeId: {},
    thesisDriftsByNodeId: {},
    narrativeSplitOpen: false,
    narrativeStrokePicking: false,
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

      // A repeated import (or another no-op) must not consume an undo step.
      if (
        patches.every(
          ({ path }) => path.length === 2 && path[0] === 'meta' && path[1] === 'updatedAt',
        )
      ) {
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

  let txMovedNodeStarts: Map<string, Point> | null = null;

  const applyLeafNeighborReorderingForStarts = (
    draft: MapDocument,
    starts: Map<string, Point>,
  ) => {
    if (starts.size === 0) return;
    const byParent = new Map<string, Array<{ id: string; startPos: Point }>>();
    for (const [id, startPos] of starts.entries()) {
      const node = draft.nodes[id];
      if (!node || !node.parentId || node.locked) continue;
      const list = byParent.get(node.parentId);
      if (list) list.push({ id, startPos });
      else byParent.set(node.parentId, [{ id, startPos }]);
    }
    for (const items of byParent.values()) {
      // Перестраиваем по соседству листа только когда двигалась отдельная ветвь родителя
      // (групповой сдвиг нескольких сиблингов вместе сохраняет их взаимный порядок)
      if (items.length !== 1) continue;
      const item = items[0]!;
      reorderMovedSiblingByLeafNeighborInPlace(draft, item.id, item.startPos);
    }
  };

  let viewportAnimFrameId: number | null = null;
  const cancelViewportAnim = () => {
    if (
      viewportAnimFrameId !== null &&
      typeof window !== 'undefined' &&
      typeof window.cancelAnimationFrame === 'function'
    ) {
      window.cancelAnimationFrame(viewportAnimFrameId);
      viewportAnimFrameId = null;
    }
  };

  const applyViewportImmediate = (viewport: { x: number; y: number; zoom: number }) => {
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
  };

  const animateViewportTo = (
    endX: number,
    endY: number,
    zoom: number,
    animate?: boolean,
  ) => {
    cancelViewportAnim();
    const startVp = { ...store.state.doc.viewport };
    const shouldAnimate =
      (animate ?? true) &&
      typeof window !== 'undefined' &&
      typeof window.requestAnimationFrame === 'function' &&
      !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent));

    if (!shouldAnimate) {
      applyViewportImmediate({ x: endX, y: endY, zoom });
      return;
    }

    const durationMs = 220;
    const t0 = performance.now();
    const step = (now: number) => {
      const elapsed = Math.min(1, (now - t0) / durationMs);
      const ease = 1 - Math.pow(1 - elapsed, 3);
      applyViewportImmediate({
        x: startVp.x + (endX - startVp.x) * ease,
        y: startVp.y + (endY - startVp.y) * ease,
        zoom,
      });
      if (elapsed < 1) {
        viewportAnimFrameId = window.requestAnimationFrame(step);
      } else {
        viewportAnimFrameId = null;
      }
    };
    viewportAnimFrameId = window.requestAnimationFrame(step);
  };

  let activeNodeDraft: {
    nodeId: string;
    initialText: string;
    text: string;
    dirty: boolean;
  } | null = null;
  let activeRelDraft: {
    relId: string;
    initialText: string;
    text: string;
    dirty: boolean;
  } | null = null;
  let flushingInlineDraft = false;

  const clearActiveInlineDrafts = () => {
    activeNodeDraft = null;
    activeRelDraft = null;
  };

  const clearEditingStateOnly = () => {
    store.setState((prev) =>
      prev.editingNodeId === null &&
      prev.editingSeedText === null &&
      prev.editingRelId === null &&
      prev.freshlyCreatedNodeId === null
        ? prev
        : {
            ...prev,
            editingNodeId: null,
            editingSeedText: null,
            editingRelId: null,
            freshlyCreatedNodeId: null,
          },
    );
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
      const cleanRemote = migrateLegacyStickyLeafletsInDocument(remoteDoc);
      store.setState((prev) => {
        // Изолируем персональный тактический фокус внимания (attentionFocus) каждого участника от перезаписи по сети
        const nextPluginData: Record<string, unknown> = cleanRemote.pluginData
          ? { ...cleanRemote.pluginData }
          : {};
        delete nextPluginData.attentionFocus;

        const localAttentionRaw = prev.doc.pluginData?.attentionFocus;
        if (localAttentionRaw && typeof localAttentionRaw === 'object') {
          const rec = localAttentionRaw as Record<string, unknown>;
          const validAnchors = Array.isArray(rec.anchorNodeIds)
            ? rec.anchorNodeIds.filter(
                (id): id is string => typeof id === 'string' && Boolean(cleanRemote.nodes[id]),
              )
            : [];
          const note =
            typeof rec.intentionNote === 'string' && rec.intentionNote.trim().length > 0
              ? rec.intentionNote
              : undefined;
          if (validAnchors.length > 0 || note) {
            nextPluginData.attentionFocus = {
              ...(validAnchors.length > 0 ? { anchorNodeIds: validAnchors } : {}),
              ...(note ? { intentionNote: note } : {}),
            };
          }
        }

        // Строго сохраняем локальные viewport, viewMode, workspaceId и личный фокус текущего участника
        const preserveLocalWorkspace =
          prev.doc.id === cleanRemote.id && prev.doc.meta.workspaceId !== undefined;
        const mergedDoc: MapDocument = {
          ...cleanRemote,
          meta: preserveLocalWorkspace
            ? { ...cleanRemote.meta, workspaceId: prev.doc.meta.workspaceId }
            : cleanRemote.meta,
          viewport: prev.doc.viewport,
          settings: {
            ...cleanRemote.settings,
            viewMode: prev.doc.settings.viewMode,
          },
          pluginData: Object.keys(nextPluginData).length > 0 ? nextPluginData : undefined,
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
      clearActiveInlineDrafts();
      const migrated = migrateLegacyStickyLeafletsInDocument(nextDoc);
      const firstRoot = migrated.rootIds[0] ?? null;
      store.setState((prev) => ({
        doc: migrated,
        canvasTool: prev.canvasTool,
        selectedNodeId: firstRoot,
        selectedNodeIds: firstRoot ? [firstRoot] : [],
        selectionAnchorId: firstRoot,
        selectedRelIds: [],
        editingNodeId: null,
        editingSeedText: null,
        editingRelId: null,
        freshlyCreatedNodeId: null,
        hoveredNodeId: null,
        activeProjectionOpticId: null,
        groundingOpticActive: false,
        assumptionStressTestNodeId: null,
        localPreviewVariantByNodeId: {},
        gardenPulseOpticActive: false,
        zoomOpticsMode: prev.zoomOpticsMode,
        semanticLodEnabled: prev.semanticLodEnabled,
        adaptiveZoomLayoutEnabled: prev.adaptiveZoomLayoutEnabled,
        canopySummariesByNodeId: {},
        thesisDriftsByNodeId: {},
        narrativeSplitOpen: false,
        narrativeStrokePicking: false,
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

    setCanvasTool(tool: CanvasToolMode) {
      store.setState((prev) => (prev.canvasTool === tool ? prev : { ...prev, canvasTool: tool }));
    },

    selectNode(nodeId: string | null) {
      const cur = store.state;
      if ((cur.editingNodeId && cur.editingNodeId !== nodeId) || cur.editingRelId) {
        this.dismissActiveEditing();
      }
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
      if (store.state.editingNodeId || store.state.editingRelId) {
        this.dismissActiveEditing();
      }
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
      if (store.state.editingNodeId || store.state.editingRelId) {
        this.dismissActiveEditing();
      }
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
      if (store.state.editingNodeId || store.state.editingRelId) {
        this.dismissActiveEditing();
      }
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

    setSelectedObjects(params: {
      nodeIds: string[];
      relIds: string[];
      primaryNodeId?: string | null;
    }) {
      if (store.state.editingNodeId || store.state.editingRelId) {
        this.dismissActiveEditing();
      }
      store.setState((prev) => {
        const validNodes = Array.from(
          new Set(params.nodeIds.filter((id) => Boolean(prev.doc.nodes[id]))),
        );
        const relSet = new Set((prev.doc.relationships ?? []).map((r) => r.id));
        const validRels = Array.from(new Set(params.relIds.filter((id) => relSet.has(id))));
        const primary =
          params.primaryNodeId && validNodes.includes(params.primaryNodeId)
            ? params.primaryNodeId
            : (validNodes[validNodes.length - 1] ?? null);
        if (
          prev.selectedNodeId === primary &&
          prev.selectedNodeIds.length === validNodes.length &&
          prev.selectedRelIds.length === validRels.length &&
          prev.selectedNodeIds.every((id, i) => id === validNodes[i]) &&
          prev.selectedRelIds.every((id, i) => id === validRels[i]) &&
          prev.editingNodeId === null &&
          prev.editingRelId === null
        ) {
          return prev;
        }
        return {
          ...prev,
          selectedNodeId: primary,
          selectedNodeIds: validNodes,
          selectionAnchorId: validNodes[0] ?? null,
          selectedRelIds: validRels,
          editingNodeId: null,
          editingRelId: null,
        };
      });
    },

    selectAllVisible() {
      if (store.state.editingNodeId || store.state.editingRelId) {
        this.dismissActiveEditing();
      }
      store.setState((prev) => {
        const visibleNodes = getVisibleNodeIds(prev.doc);
        const visibleSet = new Set(visibleNodes);
        const visibleRels = (prev.doc.relationships ?? [])
          .filter((r) => visibleSet.has(r.sourceNodeId) && visibleSet.has(r.targetNodeId))
          .map((r) => r.id);
        const primary =
          prev.selectedNodeId && visibleSet.has(prev.selectedNodeId)
            ? prev.selectedNodeId
            : (visibleNodes[0] ?? null);
        return {
          ...prev,
          selectedNodeId: primary,
          selectedNodeIds: visibleNodes,
          selectionAnchorId: visibleNodes[0] ?? null,
          selectedRelIds: visibleRels,
          editingNodeId: null,
          editingRelId: null,
        };
      });
    },

    selectRelationship(relId: string | null, additive = false) {
      const cur = store.state;
      if (cur.editingNodeId || (cur.editingRelId && (additive || cur.editingRelId !== relId))) {
        this.dismissActiveEditing();
      }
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

    startEditing(nodeId: string, isFreshlyCreated = false, seedText?: string) {
      const cur = store.state;
      if ((cur.editingNodeId && cur.editingNodeId !== nodeId) || cur.editingRelId) {
        this.commitActiveEditing();
      }
      const target = store.state.doc.nodes[nodeId];
      if (!target || target.locked) return;
      const canDeleteIfUntouched =
        isFreshlyCreated &&
        (target.kind !== 'central' || store.state.doc.rootIds.length > 1);
      const initialEditValue = seedText !== undefined ? seedText : target.text;
      activeNodeDraft = {
        nodeId,
        initialText: target.text,
        text: initialEditValue,
        dirty: seedText !== undefined && seedText !== target.text,
      };
      activeRelDraft = null;
      store.setState((prev) => ({
        ...prev,
        selectedNodeId: nodeId,
        selectedNodeIds: [nodeId],
        selectionAnchorId: nodeId,
        selectedRelIds: [],
        editingNodeId: nodeId,
        editingSeedText: seedText ?? null,
        editingRelId: null,
        freshlyCreatedNodeId: canDeleteIfUntouched ? nodeId : null,
      }));
      this.ensureNodeVisible(nodeId, {
        includeInlineEditor: true,
        requireMountedCanvas: true,
      });
    },

    startEditingRelationship(relId: string) {
      const cur = store.state;
      if (cur.editingNodeId || (cur.editingRelId && cur.editingRelId !== relId)) {
        this.dismissActiveEditing();
      }
      const rel = store.state.doc.relationships?.find((r) => r.id === relId);
      if (!rel) return;
      const baseLabel = rel.label ?? '';
      activeNodeDraft = null;
      activeRelDraft = {
        relId,
        initialText: baseLabel,
        text: baseLabel,
        dirty: false,
      };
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

    setEditingNodeDraft(nodeId: string, text: string) {
      if (store.state.editingNodeId !== nodeId) return;
      if (!activeNodeDraft || activeNodeDraft.nodeId !== nodeId) {
        const baseText = store.state.doc.nodes[nodeId]?.text ?? '';
        activeNodeDraft = {
          nodeId,
          initialText: baseText,
          text,
          dirty: text !== baseText,
        };
      } else {
        activeNodeDraft.text = text;
        activeNodeDraft.dirty = text !== activeNodeDraft.initialText;
      }
    },

    setEditingRelationshipDraft(relId: string, text: string) {
      if (store.state.editingRelId !== relId) return;
      if (!activeRelDraft || activeRelDraft.relId !== relId) {
        const baseLabel =
          store.state.doc.relationships?.find((r) => r.id === relId)?.label ?? '';
        activeRelDraft = {
          relId,
          initialText: baseLabel,
          text,
          dirty: text !== baseLabel,
        };
      } else {
        activeRelDraft.text = text;
        activeRelDraft.dirty = text !== activeRelDraft.initialText;
      }
    },

    /**
     * Завершает активное инлайн-редактирование при уходе фокуса (клик на пустом месте холста,
     * выбор другого объекта, панорамирование, смена режима):
     * - если редактировался только что созданный узел/ветка/блок/идея/заметка и его контент НЕ был изменён
     *   (остался текст-заглушка или пустая строка) — такой элемент удаляется без засорения Undo (`cancelEditing()`);
     * - во всех остальных случаях изменённый текст синхронно применяется (равносильно `Enter`).
     */
    dismissActiveEditing() {
      if (flushingInlineDraft) return;
      const st = store.state;
      if (
        st.editingNodeId &&
        st.freshlyCreatedNodeId === st.editingNodeId &&
        st.doc.nodes[st.editingNodeId]
      ) {
        const currentNode = st.doc.nodes[st.editingNodeId]!;
        if (!isNonTextContent(currentNode.content)) {
          const matchingDraft =
            activeNodeDraft && activeNodeDraft.nodeId === st.editingNodeId
              ? activeNodeDraft
              : null;
          const initialTrimmed = (
            matchingDraft ? matchingDraft.initialText : currentNode.text
          ).trim();
          const currentTrimmed = (matchingDraft ? matchingDraft.text : currentNode.text).trim();
          const hasMeaningfulEdit =
            Boolean(matchingDraft?.dirty) &&
            currentTrimmed.length > 0 &&
            currentTrimmed !== initialTrimmed;
          if (!hasMeaningfulEdit) {
            this.cancelEditing();
            return;
          }
        }
      }
      this.commitActiveEditing();
    },

    /**
     * Синхронно применяет любой активный черновик текста узла или связи (равносильно нажатию Enter)
     * и завершает режим инлайн-редактирования. Отмена без применения выполняется только через `cancelEditing()` (Esc).
     */
    commitActiveEditing() {
      if (flushingInlineDraft) return;
      const nodeDraft = activeNodeDraft;
      const relDraft = activeRelDraft;
      activeNodeDraft = null;
      activeRelDraft = null;

      if (nodeDraft || relDraft) {
        flushingInlineDraft = true;
        try {
          const st = store.state;
          if (nodeDraft && st.editingNodeId === nodeDraft.nodeId && st.doc.nodes[nodeDraft.nodeId]) {
            const currentNode = st.doc.nodes[nodeDraft.nodeId]!;
            if (nodeDraft.dirty && nodeDraft.text !== currentNode.text) {
              this.updateNodeText(nodeDraft.nodeId, nodeDraft.text);
            }
          }
          if (relDraft && st.editingRelId === relDraft.relId) {
            const currentRel = st.doc.relationships?.find((r) => r.id === relDraft.relId);
            if (currentRel && relDraft.dirty && relDraft.text.trim() !== (currentRel.label ?? '')) {
              this.updateRelationshipLabel(relDraft.relId, relDraft.text);
            }
          }
        } finally {
          flushingInlineDraft = false;
        }
      }

      clearEditingStateOnly();
    },

    stopEditing() {
      this.commitActiveEditing();
    },

    cancelEditing() {
      clearActiveInlineDrafts();
      const { editingNodeId, freshlyCreatedNodeId, collabActive, past, doc } = store.state;
      if (editingNodeId && freshlyCreatedNodeId === editingNodeId && doc.nodes[editingNodeId]) {
        const targetNode = doc.nodes[editingNodeId]!;
        const wasFreeRoot = isFreeRootNode(doc, editingNodeId);
        const fallbackParentId =
          targetNode.parentId ?? (wasFreeRoot ? null : (doc.rootIds[0] ?? null));

        // В локальном режиме бесшовно откатываем последний шаг создания пустой ветки без засорения истории Undo
        if (!collabActive && past.length > 0 && targetNode.childrenIds.length === 0) {
          const lastEntry = past[past.length - 1]!;
          const revertedDoc = applyPatches(doc, lastEntry.inversePatches);
          if (!revertedDoc.nodes[editingNodeId]) {
            const safeSelect = wasFreeRoot
              ? null
              : fallbackParentId && revertedDoc.nodes[fallbackParentId]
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
        clearEditingStateOnly();
        this.deleteNode(editingNodeId);
        return;
      }

      clearEditingStateOnly();
    },

    beginTransaction(label: string) {
      if ((activeNodeDraft?.dirty || activeRelDraft?.dirty) && !store.state.activeTransaction) {
        this.commitActiveEditing();
      }
      if (!store.state.activeTransaction) {
        txMovedNodeStarts = new Map();
      }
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
      if (txMovedNodeStarts && txMovedNodeStarts.size > 0 && store.state.activeTransaction) {
        const starts = txMovedNodeStarts;
        txMovedNodeStarts = null;
        applyDocRecipe(
          store.state.activeTransaction.label,
          (draft) => {
            applyLeafNeighborReorderingForStarts(draft, starts);
          },
          { inTransaction: true },
        );
      } else {
        txMovedNodeStarts = null;
      }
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
      txMovedNodeStarts = null;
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
      clearActiveInlineDrafts();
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
      clearActiveInlineDrafts();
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
      clearActiveInlineDrafts();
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
      clearActiveInlineDrafts();
      const cloned = migrateLegacyStickyLeafletsInDocument(structuredClone(snapshotDoc));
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
        editingSeedText: null,
        editingRelId: null,
        freshlyCreatedNodeId: null,
      }));
    },

    setViewport(viewport: { x: number; y: number; zoom: number }) {
      cancelViewportAnim();
      applyViewportImmediate(viewport);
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

    fitToViewport(canvasWidth: number, canvasHeight: number, padding = 90) {
      const bbox = computeMapBoundingBox(store.state.doc, padding);
      const scaleX = canvasWidth / bbox.width;
      const scaleY = canvasHeight / bbox.height;
      const zoom = Math.max(0.18, Math.min(1.5, Math.min(scaleX, scaleY)));
      const x = canvasWidth / 2 - bbox.centerX * zoom;
      const y = canvasHeight / 2 - bbox.centerY * zoom;
      this.setViewport({ x, y, zoom });
    },

    // Saved pan is in canvas pixels and can belong to a much larger window.
    restoreOpeningViewport() {
      const doc = store.state.doc;
      const id = doc.rootIds[0];
      const root = id && doc.nodes[id];
      if (!root) return;
      const safe = resolveVisibleCanvasLocalRect();
      const bounds = computeNodeScreenEnvelope(doc, root, false);
      if (
        bounds.left >= safe.left && bounds.right <= safe.right &&
        bounds.top >= safe.top && bounds.bottom <= safe.bottom
      ) return;
      this.centerOnNode(root.id, { animate: false, localCenter: { x: safe.centerX, y: safe.centerY } });
    },

    centerOnWorldPoint(
      worldPoint: Point,
      options?: { animate?: boolean; localCenter?: Point },
    ) {
      const center = options?.localCenter ?? resolveVisibleCanvasLocalCenter();
      const startVp = { ...store.state.doc.viewport };
      const zoom = startVp.zoom > 0 ? startVp.zoom : 1;
      const endX = center.x - worldPoint.x * zoom;
      const endY = center.y - worldPoint.y * zoom;
      animateViewportTo(endX, endY, zoom, options?.animate);
    },

    centerOnNode(
      nodeId: string,
      options?: { animate?: boolean; localCenter?: Point },
    ) {
      const curDoc = store.state.doc;
      const node = curDoc.nodes[nodeId];
      if (!node) return;
      const visualCenter = resolveNodeVisualCenter(curDoc, node);
      this.centerOnWorldPoint(visualCenter, options);
    },

    /**
     * Сдвигает камеру на минимально необходимое расстояние ТОЛЬКО если объект (вместе с полем ввода текста,
     * когда он редактируется) выходит за границы безопасной видимой зоны холста или перекрыт панелями.
     */
    ensureNodeVisible(
      nodeId: string,
      options?: {
        animate?: boolean;
        includeInlineEditor?: boolean;
        localRect?: VisibleCanvasLocalRect;
        requireMountedCanvas?: boolean;
      },
    ): boolean {
      if (
        options?.requireMountedCanvas &&
        !options?.localRect &&
        (typeof document === 'undefined' || document.querySelector('svg.canvas-stage') === null)
      ) {
        return false;
      }

      const curDoc = store.state.doc;
      const node = curDoc.nodes[nodeId];
      if (!node) return false;

      const safe = options?.localRect ?? resolveVisibleCanvasLocalRect();
      const includeEditor =
        options?.includeInlineEditor ?? store.state.editingNodeId === nodeId;
      const env = computeNodeScreenEnvelope(curDoc, node, includeEditor);

      let panDx = 0;
      let panDy = 0;

      if (env.width <= safe.width) {
        if (env.left < safe.left) {
          panDx = safe.left - env.left;
        } else if (env.right > safe.right) {
          panDx = safe.right - env.right;
        }
      } else if (env.left > safe.left || env.right < safe.right) {
        panDx = safe.centerX - (env.left + env.right) * 0.5;
      }

      if (env.height <= safe.height) {
        if (env.top < safe.top) {
          panDy = safe.top - env.top;
        } else if (env.bottom > safe.bottom) {
          panDy = safe.bottom - env.bottom;
        }
      } else if (env.top > safe.top || env.bottom < safe.bottom) {
        panDy = safe.centerY - (env.top + env.bottom) * 0.5;
      }

      if (Math.abs(panDx) < 0.5 && Math.abs(panDy) < 0.5) {
        return false;
      }

      const startVp = curDoc.viewport;
      const zoom = startVp.zoom > 0 ? startVp.zoom : 1;
      animateViewportTo(
        Math.round((startVp.x + panDx) * 10) / 10,
        Math.round((startVp.y + panDy) * 10) / 10,
        zoom,
        options?.animate,
      );
      return true;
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

    addCentralIdea(position?: Point, text?: string): string {
      const isDefaultPlaceholder = text === undefined;
      const resolvedText = text ?? 'Новая идея';
      const centralDefaults = getNodeVisualDefaults('central');
      let createdId = '';
      applyDocRecipe('Добавление центральной идеи', (draft) => {
        const bbox = computeMapBoundingBox(draft, 40);
        const pos = position ?? {
          x: bbox.maxX + 340,
          y: bbox.centerY,
        };
        const palette = draft.settings.palette;
        const color =
          centralDefaults.branchColor ??
          palette[draft.rootIds.length % Math.max(1, palette.length)] ??
          '#0088ce';
        const node = createCentralNode({
          text: resolvedText,
          x: pos.x,
          y: pos.y,
          branchColor: color,
        });
        if (centralDefaults.centralShape !== undefined) {
          node.style.centralShape = centralDefaults.centralShape;
          if (centralDefaults.centralShape === 'diamond') {
            node.geometry.width = 252;
            node.geometry.height = 148;
          } else if (centralDefaults.centralShape === 'cloud') {
            node.geometry.width = 246;
            node.geometry.height = 138;
          }
        }
        if (centralDefaults.fillColor !== undefined) {
          node.style.fillColor = centralDefaults.fillColor;
        }
        applyRememberedTypographyDefaults(node, centralDefaults);
        createdId = node.id;
        draft.nodes[node.id] = node;
        draft.rootIds.push(node.id);
        reanchorFreeNodesInDraft(draft, { onlyOrphaned: false });
      });
      if (createdId) {
        this.startEditing(
          createdId,
          isDefaultPlaceholder && store.state.doc.rootIds.length > 1,
        );
      }
      return createdId;
    },

    addFreeNode(options: {
      position: Point;
      id?: string;
      text?: string;
      content?: ContentPayload;
      fallbackRepresentation?: FallbackRepresentation;
      presentation?: NodePresentation;
      assetMetas?: AssetMeta[];
      attachedFiles?: AttachedFile[];
      colorTone?: FreeNoteTone;
      branchColor?: string;
      boxShape?: BoxShape;
      rotation?: number;
      width?: number;
      height?: number;
      userSized?: boolean;
      anchorNodeId?: string;
      idHint?: EntityIdHint;
      pluginData?: Record<string, unknown>;
      link?: string;
      inheritStyleFromNodeId?: string;
      startEdit?: boolean;
      select?: boolean;
      inTransaction?: boolean;
    }): string {
      let createdId = '';
      let isRich = false;

      const previewContent: ContentPayload =
        options.content ??
        (options.text !== undefined
          ? { type: 'text', text: options.text }
          : { type: 'text', text: '' });
      const basePresentation =
        options.presentation ??
        inferFreeNodePresentation(previewContent, options.fallbackRepresentation);
      const isFramelessTarget =
        basePresentation === 'frameless-media' || basePresentation === 'glyph';
      const visualKind: NodeVisualKind = isFramelessTarget ? 'free-node' : 'free-note';
      const visualDefaults = getNodeVisualDefaults(visualKind);

      let resolvedPresentation = options.presentation;
      let resolvedBoxShape = options.boxShape;
      let resolvedColorTone = options.colorTone;
      let resolvedBranchColor = options.branchColor;

      if (!isFramelessTarget) {
        resolvedBoxShape = options.boxShape ?? visualDefaults.boxShape ?? 'note';
        resolvedPresentation = resolvedBoxShape === 'note' ? 'sticky-note' : 'box';
        if (resolvedColorTone === undefined && resolvedBranchColor === undefined) {
          if (visualDefaults.colorTone !== undefined) {
            resolvedColorTone = visualDefaults.colorTone;
          } else if (visualDefaults.branchColor !== undefined) {
            resolvedBranchColor = visualDefaults.branchColor;
          }
        }
      }

      applyDocRecipe(
        'Добавление свободного узла',
        (draft) => {
        for (const meta of options.assetMetas ?? []) {
          draft.assets[meta.id] = clonePlainValue(meta);
        }
        const wx = round1(options.position.x);
        const wy = round1(options.position.y);
        const preferredAnchor =
          options.anchorNodeId &&
          draft.nodes[options.anchorNodeId] &&
          !isInFreeSubtree(draft, options.anchorNodeId)
            ? options.anchorNodeId
            : findNearestTreeNodeId(draft, [{ x: wx, y: wy }]);
        const anchor = preferredAnchor ? draft.nodes[preferredAnchor] : undefined;

        const freeNode = createFreeNode({
          doc: draft,
          id: options.id,
          text: options.text,
          content: options.content ? clonePlainValue(options.content) : undefined,
          fallbackRepresentation: options.fallbackRepresentation
            ? clonePlainValue(options.fallbackRepresentation)
            : undefined,
          presentation: resolvedPresentation,
          projection: anchor
            ? {
                anchorNodeId: anchor.id,
                offsetX: round1(wx - anchor.geometry.x),
                offsetY: round1(wy - anchor.geometry.y),
              }
            : undefined,
          idHint: options.idHint,
          x: wx,
          y: wy,
          width: options.width,
          height: options.height,
          rotation: options.rotation,
          userSized: options.userSized,
          colorTone: resolvedColorTone,
          branchColor: resolvedBranchColor,
          boxShape: resolvedBoxShape,
          attachedFiles: options.attachedFiles ? clonePlainValue(options.attachedFiles) : undefined,
          pluginData: options.pluginData ? clonePlainValue(options.pluginData) : undefined,
        });

        if (
          !isFramelessTarget &&
          options.colorTone === undefined &&
          options.branchColor === undefined &&
          visualDefaults.fillColor !== undefined
        ) {
          freeNode.style.fillColor = visualDefaults.fillColor;
        }
        applyRememberedTypographyDefaults(freeNode, visualDefaults);
        if (!isFramelessTarget && options.inheritStyleFromNodeId) {
          const sourceNode = draft.nodes[options.inheritStyleFromNodeId];
          if (sourceNode) {
            copyInheritedNodeStyle(freeNode, sourceNode, {
              inheritBranchColor: options.colorTone === undefined && options.branchColor === undefined,
              inheritFillColor: options.colorTone === undefined,
            });
            if (options.boxShape !== undefined) {
              freeNode.style.boxShape = options.boxShape;
            }
          }
        }

        if (!freeNode.geometry.userSized) {
          const dims = computeBoxDimensions(freeNode, draft);
          freeNode.geometry.width = dims.width;
          freeNode.geometry.height = dims.height;
        }

        if (options.link?.trim()) {
          freeNode.attachments.links.push({
            id: createId(),
            url: options.link.trim(),
            kind: 'WEB',
          });
        }
        createdId = freeNode.id;
        isRich = isNonTextContent(freeNode.content);
        draft.nodes[freeNode.id] = freeNode;
      },
      { inTransaction: options.inTransaction });

      if (createdId) {
        const shouldEdit = options.startEdit ?? !isRich;
        if (shouldEdit && !isRich) {
          const initialText = options.text ?? (options.content?.type === 'text' ? options.content.text : '');
          this.startEditing(createdId, initialText.trim().length === 0);
        } else if (options.select !== false) {
          this.selectNode(createdId);
          if (!options.inTransaction) {
            this.ensureNodeVisible(createdId, {
              includeInlineEditor: false,
              requireMountedCanvas: true,
            });
          }
        }
      }
      return createdId;
    },

    attachFreeNodesToParent(
      nodeIds: string[],
      targetParentId: string,
      options?: {
        keepWorldPosition?: boolean;
        strictInPlace?: boolean;
        clone?: boolean;
        groupTitle?: string;
        branchKind?: Exclude<NodeKind, 'central'>;
        pluginId?: string;
        inTransaction?: boolean;
      },
    ): string[] {
      const currentDoc = store.state.doc;
      const targetParentCheck = currentDoc.nodes[targetParentId];
      if (!targetParentCheck || targetParentCheck.locked) return [];

      const topIds = getMinimalTopLevelNodeIds(currentDoc, nodeIds).filter((id) => {
        if (id === targetParentId) return false;
        const n = currentDoc.nodes[id];
        if (!n || n.locked || !isFreeRootNode(currentDoc, id)) return false;
        const ownSubtree = new Set(getSubtreeIds(currentDoc, id, true));
        return !ownSubtree.has(targetParentId);
      });
      if (topIds.length === 0) return [];

      const orderedIds = [...topIds].sort((a, b) => {
        const na = currentDoc.nodes[a];
        const nb = currentDoc.nodes[b];
        if (!na || !nb) return 0;
        const dy = na.geometry.y - nb.geometry.y;
        return Math.abs(dy) > 6 ? dy : na.geometry.x - nb.geometry.x;
      });

      const clone = Boolean(options?.clone);
      const keepWorld = options?.keepWorldPosition ?? !clone;
      const createdOrAttachedIds: string[] = [];

      applyDocRecipe(
        orderedIds.length > 1
          ? clone
            ? 'Клонирование свободных узлов в ветку'
            : 'Привязка кластера свободных узлов к ветке'
          : clone
            ? 'Клонирование свободного узла в ветку'
            : 'Привязка свободного узла к ветке',
        (draft) => {
          const targetParent = draft.nodes[targetParentId];
          if (!targetParent || targetParent.locked) return;
          targetParent.collapsed = false;

          let attachParentId = targetParentId;
          const cleanGroupTitle = options?.groupTitle?.trim();

          if (orderedIds.length > 1 && cleanGroupTitle) {
            const groupPos = computeNewChildPlacement(draft, targetParentId, 'organic');
            const groupNode = createChildNode({
              doc: draft,
              parentId: targetParentId,
              kind: 'organic',
              text: cleanGroupTitle,
              idHint: {
                entity: 'node',
                ...(options?.pluginId ? { pluginId: options.pluginId } : {}),
                origin: clone ? 'clone' : 'crystallized',
                contentType: 'text',
                traits: ['organic'],
              },
              x: groupPos.x,
              y: groupPos.y,
            });
            draft.nodes[groupNode.id] = groupNode;
            targetParent.childrenIds.push(groupNode.id);
            adjustOrganicBranchLengthForText(draft, groupNode.id);
            resolveTreeOverlapsFromNode(draft, targetParentId, { anchorChildId: groupNode.id });
            createdOrAttachedIds.push(groupNode.id);
            attachParentId = groupNode.id;
          }

          const attachParent = draft.nodes[attachParentId]!;
          const visibleSet = new Set(getVisibleNodeIds(draft));

          for (const freeId of orderedIds) {
            const srcNode = draft.nodes[freeId];
            if (!srcNode || srcNode.locked || !isFreeRootNode(draft, freeId)) continue;

            const nextBranchColor =
              attachParent.kind === 'central'
                ? getNextPaletteColor(draft, attachParent.id)
                : attachParent.style.branchColor;

            let workingId = freeId;
            if (clone) {
              const clonedRootId = cloneSubtreeInDraft({
                draft,
                sourceRootId: freeId,
                newParentId: attachParentId,
                pluginId: options?.pluginId,
              });
              if (!clonedRootId) continue;
              workingId = clonedRootId;
            }

            const node = draft.nodes[workingId]!;
            node.parentId = attachParentId;
            node.projection = undefined;
            node.geometry.capturePos = undefined;
            node.geometry.controlPoints = undefined;

            if (!node.text.trim() && !isNonTextContent(node.content)) {
              node.text = 'Заметка';
              if (node.content?.type === 'text') {
                node.content = { type: 'text', text: 'Заметка' };
              }
            }

            if (
              node.content?.type === 'file' &&
              (!node.attachments.attachedFiles || node.attachments.attachedFiles.length === 0)
            ) {
              const fileMeta = draft.assets[node.content.assetId];
              const fileName =
                node.content.fileName || fileMeta?.originalName || node.text || 'file';
              node.attachments.attachedFiles = [
                {
                  id: createId({ entity: 'attachment', origin: clone ? 'clone' : 'crystallized' }),
                  assetId: node.content.assetId,
                  name: fileName,
                  mimeType:
                    node.content.mimeType || fileMeta?.mimeType || 'application/octet-stream',
                  byteSize: node.content.byteSize ?? fileMeta?.byteSize ?? 0,
                },
              ];
            }

            const distToParent = distancePointToCanvasNode(
              draft,
              attachParent,
              node.geometry,
              visibleSet,
            );
            const overlapsParentBody =
              !options?.strictInPlace && distToParent <= DEFAULT_NODE_DROP_CAPTURE_RADIUS + 4;

            if (!keepWorld || clone || overlapsParentBody) {
              const placementKind: Exclude<NodeKind, 'central'> =
                node.kind === 'central' ? 'box' : node.kind;
              const desiredPos = computeNewChildPlacement(draft, attachParentId, placementKind);
              const shiftX = round1(desiredPos.x - node.geometry.x);
              const shiftY = round1(desiredPos.y - node.geometry.y);
              for (const sid of getSubtreeIds(draft, workingId, true)) {
                const sub = draft.nodes[sid];
                if (!sub || sub.locked) continue;
                sub.geometry.x = round1(sub.geometry.x + shiftX);
                sub.geometry.y = round1(sub.geometry.y + shiftY);
              }
            }

            attachParent.childrenIds.push(workingId);
            node.geometry.quadrantSlot =
              attachParent.kind === 'central'
                ? resolveCartesianQuadrant(node.geometry, attachParent.geometry)
                : undefined;
            if (
              attachParent.kind !== 'central' &&
              hasExplicitGrowthAngle(attachParent.geometry.growthAngle)
            ) {
              node.geometry.growthAngle = attachParent.geometry.growthAngle;
            }

            // Ветка, ведущая к узлу, наследует цвет родительской ветки, сохраняя вид и размер самого узла
            node.style.branchColor = nextBranchColor;
            if (!keepWorld || clone || overlapsParentBody) {
              resolveTreeOverlapsFromNode(draft, attachParentId, { anchorChildId: workingId });
            }

            createdOrAttachedIds.push(workingId);
          }
        },
        { inTransaction: options?.inTransaction },
      );

      if (createdOrAttachedIds.length > 0) {
        this.selectNode(createdOrAttachedIds[0]!);
      }
      return createdOrAttachedIds;
    },

    detachNodesToFreeSpace(
      nodeIds: string[],
      options?: {
        targetWorldPoints?: Map<string, Point>;
        preferStickyNoteForPlainText?: boolean;
        inTransaction?: boolean;
      },
    ): string[] {
      const currentDoc = store.state.doc;
      const topIds = getMinimalTopLevelNodeIds(currentDoc, nodeIds).filter((id) => {
        const node = currentDoc.nodes[id];
        return Boolean(node && !node.locked && node.kind !== 'central' && node.parentId !== null);
      });
      if (topIds.length === 0) return [];

      const detachedIds: string[] = [];

      applyDocRecipe(
        topIds.length > 1
          ? 'Отсоединение веток в свободные узлы'
          : 'Отсоединение ветки в свободный узел',
        (draft) => {
          for (const id of topIds) {
            const node = draft.nodes[id];
            if (!node || node.locked || node.kind === 'central' || node.parentId === null) {
              continue;
            }
            const oldParent = draft.nodes[node.parentId];
            if (oldParent) {
              oldParent.childrenIds = oldParent.childrenIds.filter((cid) => cid !== id);
            }

            const desiredPt = options?.targetWorldPoints?.get(id);
            if (desiredPt) {
              const dx = round1(desiredPt.x - node.geometry.x);
              const dy = round1(desiredPt.y - node.geometry.y);
              if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) {
                for (const sid of getSubtreeIds(draft, id, true)) {
                  const sub = draft.nodes[sid];
                  if (!sub || sub.locked) continue;
                  sub.geometry.x = round1(sub.geometry.x + dx);
                  sub.geometry.y = round1(sub.geometry.y + dy);
                }
              }
            }

            node.parentId = null;
            node.geometry.controlPoints = undefined;
            node.geometry.quadrantSlot = undefined;
            node.geometry.capturePos = undefined;
            node.geometry.growthAngle = undefined;

            const wasOrganic = node.kind === 'organic';
            const isRich = isNonTextContent(node.content);

            if (wasOrganic) {
              node.kind = 'box';
              if (isRich) {
                node.presentation =
                  node.presentation ??
                  inferFreeNodePresentation(node.content, node.fallbackRepresentation);
              } else {
                node.presentation = 'sticky-note';
                node.style.boxShape = 'note';
                node.style.fontFamily = 'Inter';
                node.style.fontSize = 13;
                node.style.fillColor = lightenHex(node.style.branchColor, 0.88);
                if (!node.content) {
                  node.content = { type: 'text', text: node.text };
                }
              }
              node.geometry.userSized = false;
              const dims = computeBoxDimensions(node, draft);
              node.geometry.width = dims.width;
              node.geometry.height = dims.height;
            } else if (
              !isRich &&
              options?.preferStickyNoteForPlainText &&
              !node.presentation &&
              !node.style.boxShape &&
              !node.geometry.userSized
            ) {
              node.presentation = 'sticky-note';
              node.style.boxShape = 'note';
              node.style.fontFamily = 'Inter';
              node.style.fontSize = 13;
              node.style.fillColor = lightenHex(node.style.branchColor, 0.88);
              if (!node.content) {
                node.content = { type: 'text', text: node.text };
              }
              const dims = computeBoxDimensions(node, draft);
              node.geometry.width = dims.width;
              node.geometry.height = dims.height;
            }

            detachedIds.push(id);
          }

          if (detachedIds.length > 0) {
            reanchorFreeNodesInDraft(draft, { targetIds: new Set(detachedIds) });
          }
        },
        { inTransaction: options?.inTransaction },
      );

      if (detachedIds.length > 0) {
        this.setSelectedNodes(detachedIds, detachedIds[0]!);
      }
      return detachedIds;
    },

    cloneFreeNodesByOffset(
      nodeIds: string[],
      dx: number,
      dy: number,
      options?: { pluginId?: string; inTransaction?: boolean },
    ): string[] {
      const currentDoc = store.state.doc;
      const topIds = getMinimalTopLevelNodeIds(currentDoc, nodeIds).filter((id) =>
        isFreeRootNode(currentDoc, id),
      );
      if (topIds.length === 0) return [];

      const clonedRootIds: string[] = [];
      applyDocRecipe(
        topIds.length > 1 ? 'Клонирование кластера свободных узлов' : 'Клонирование свободного узла',
        (draft) => {
          for (const srcId of topIds) {
            const newRootId = cloneSubtreeInDraft({
              draft,
              sourceRootId: srcId,
              newParentId: null,
              deltaX: dx,
              deltaY: dy,
              pluginId: options?.pluginId,
            });
            if (newRootId) {
              clonedRootIds.push(newRootId);
            }
          }
          if (clonedRootIds.length > 0) {
            reanchorFreeNodesInDraft(draft, { targetIds: new Set(clonedRootIds) });
          }
        },
        { inTransaction: options?.inTransaction },
      );

      if (clonedRootIds.length > 0) {
        this.setSelectedNodes(clonedRootIds, clonedRootIds[0]!);
      }
      return clonedRootIds;
    },

    promoteFreeNodeToCentralIdea(nodeId: string): boolean {
      const curDoc = store.state.doc;
      const targetCheck = curDoc.nodes[nodeId];
      if (!targetCheck || targetCheck.locked || !isFreeRootNode(curDoc, nodeId)) {
        return false;
      }

      let promoted = false;
      applyDocRecipe('Превращение свободного узла в центральную идею', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked || !isFreeRootNode(draft, nodeId)) return;

        const isDark =
          isDarkThemeId(draft.settings.themeId) ||
          isDarkBackgroundColor(draft.settings.backgroundColor);
        const palette =
          draft.settings.palette.length > 0 ? draft.settings.palette : CLEAN_V4_PALETTE;
        const nextPaletteColor =
          palette[draft.rootIds.length % Math.max(1, palette.length)] ?? CLEAN_V4_PALETTE[0]!;

        draft.rootIds.push(nodeId);
        node.parentId = null;
        node.kind = 'central';
        node.presentation = undefined;
        node.projection = undefined;
        node.geometry.rotation = undefined;

        if (!isNonTextContent(node.content)) {
          if (!node.text.trim()) {
            node.text = 'Центральная идея';
            if (node.content?.type === 'text') {
              node.content = { type: 'text', text: node.text };
            }
          }
          node.style.branchColor = nextPaletteColor;
          node.style.fillColor = isDark ? '#1e293b' : '#ffffff';
          node.style.textColor = isDark ? '#f8fafc' : '#1e293b';
          node.style.fontFamily = 'Helvetica Neue';
          node.style.fontSize = 24;
          node.style.bold = true;
          node.style.boxShape = undefined;
          if (!node.geometry.userSized) {
            node.geometry.width = 220;
            node.geometry.height = 124;
            const cDims = computeCentralDimensions(node);
            node.geometry.width = cDims.width;
            node.geometry.height = cDims.height;
          }
        } else {
          node.style.branchColor = nextPaletteColor;
          node.style.fillColor = isDark ? '#1e293b' : '#ffffff';
          node.style.boxShape = undefined;
          if (!node.geometry.userSized) {
            node.geometry.width = Math.max(node.geometry.width ?? 220, 220);
            node.geometry.height = Math.max(node.geometry.height ?? 132, 132);
          }
        }

        // Пересчитываем проекционную гравитацию всех свободных узлов: соседние листки и медиа-узлы
        // мгновенно привязываются к новоиспечённой Центральной идее, образуя кластер вокруг неё!
        reanchorFreeNodesInDraft(draft, { onlyOrphaned: false });
        promoted = true;
      });

      if (promoted) {
        this.selectNode(nodeId);
      }
      return promoted;
    },

    demoteCentralIdeaToFreeNode(nodeId: string): boolean {
      const curDoc = store.state.doc;
      const targetCheck = curDoc.nodes[nodeId];
      if (
        !targetCheck ||
        targetCheck.locked ||
        !isCentralRootNode(curDoc, nodeId) ||
        curDoc.rootIds.length <= 1
      ) {
        return false;
      }

      let demoted = false;
      applyDocRecipe('Превращение центральной идеи в свободный узел', (draft) => {
        const node = draft.nodes[nodeId];
        if (
          !node ||
          node.locked ||
          !isCentralRootNode(draft, nodeId) ||
          draft.rootIds.length <= 1
        ) {
          return;
        }

        draft.rootIds = draft.rootIds.filter((rid) => rid !== nodeId);
        node.parentId = null;
        node.kind = 'box';
        const isRich = isNonTextContent(node.content);
        node.presentation = inferFreeNodePresentation(
          node.content,
          node.fallbackRepresentation,
          !isRich,
        );
        if (node.presentation === 'sticky-note') {
          const sw = FREE_NOTE_TONE_PALETTE.amber;
          node.style.boxShape = 'note';
          node.style.branchColor = sw.stroke;
          node.style.fillColor = sw.fill;
          node.style.textColor = sw.text;
          node.style.fontFamily = 'Inter';
          node.style.fontSize = 13;
          node.style.bold = false;
        }
        if (!node.geometry.userSized) {
          const dims = computeBoxDimensions(node, draft);
          node.geometry.width = dims.width;
          node.geometry.height = dims.height;
        }

        reanchorFreeNodesInDraft(draft, { onlyOrphaned: false });
        demoted = true;
      });

      if (demoted) {
        this.selectNode(nodeId);
      }
      return demoted;
    },

    /**
     * Присоединяет самостоятельную центральную идею (вместе со всем её поддеревом)
     * как дочернюю ветвь-блок к другому узлу/центральной идее на этой же карте.
     */
    attachCentralIdeaToParent(sourceCentralId: string, targetParentId: string): boolean {
      const curDoc = store.state.doc;
      const srcCheck = curDoc.nodes[sourceCentralId];
      const targetCheck = curDoc.nodes[targetParentId];
      if (
        !srcCheck ||
        !targetCheck ||
        srcCheck.locked ||
        targetCheck.locked ||
        sourceCentralId === targetParentId ||
        !isCentralRootNode(curDoc, sourceCentralId) ||
        curDoc.rootIds.length <= 1
      ) {
        return false;
      }
      const ownSubtreeCheck = new Set(getSubtreeIds(curDoc, sourceCentralId, true));
      if (ownSubtreeCheck.has(targetParentId)) {
        return false;
      }

      let attached = false;
      applyDocRecipe('Присоединение центральной идеи как ветки', (draft) => {
        const src = draft.nodes[sourceCentralId];
        const target = draft.nodes[targetParentId];
        if (
          !src ||
          !target ||
          src.locked ||
          target.locked ||
          !isCentralRootNode(draft, sourceCentralId) ||
          draft.rootIds.length <= 1
        ) {
          return;
        }
        const ownSubtree = new Set(getSubtreeIds(draft, sourceCentralId, true));
        if (ownSubtree.has(targetParentId)) return;

        target.collapsed = false;
        draft.rootIds = draft.rootIds.filter((rid) => rid !== sourceCentralId);

        const isDark =
          isDarkThemeId(draft.settings.themeId) ||
          isDarkBackgroundColor(draft.settings.backgroundColor);
        const branchColor =
          target.kind === 'central'
            ? src.style.branchColor || getNextPaletteColor(draft, target.id)
            : target.style.branchColor;

        src.kind = 'box';
        src.parentId = targetParentId;
        src.presentation = undefined;
        src.projection = undefined;
        src.geometry.controlPoints = undefined;
        src.style.branchColor = branchColor;
        src.style.fillColor = tintForTheme(branchColor, isDark);
        if (!isNonTextContent(src.content) && src.style.fontSize > 18) {
          src.style.fontSize = 16;
        }
        if (!src.geometry.userSized) {
          const dims = computeBoxDimensions(src, draft);
          src.geometry.width = dims.width;
          src.geometry.height = dims.height;
        }

        const desiredPos = computeNewChildPlacement(draft, targetParentId, 'box');
        const shiftX = round1(desiredPos.x - src.geometry.x);
        const shiftY = round1(desiredPos.y - src.geometry.y);
        for (const sid of ownSubtree) {
          const sub = draft.nodes[sid];
          if (!sub || sub.locked) continue;
          sub.geometry.x = round1(sub.geometry.x + shiftX);
          sub.geometry.y = round1(sub.geometry.y + shiftY);
          if (sid !== sourceCentralId && target.kind !== 'central') {
            sub.style.branchColor = branchColor;
            if (sub.kind === 'box') {
              sub.style.fillColor = tintForTheme(branchColor, isDark);
            }
          }
        }

        target.childrenIds.push(sourceCentralId);
        src.geometry.quadrantSlot =
          target.kind === 'central'
            ? resolveCartesianQuadrant(src.geometry, target.geometry)
            : undefined;
        if (
          target.kind !== 'central' &&
          hasExplicitGrowthAngle(target.geometry.growthAngle)
        ) {
          src.geometry.growthAngle = target.geometry.growthAngle;
        }

        alignSubtreeToExitDirection(draft, sourceCentralId);
        resolveTreeOverlapsFromNode(draft, targetParentId, { anchorChildId: sourceCentralId });
        reanchorFreeNodesInDraft(draft, { onlyOrphaned: true });
        attached = true;
      });

      if (attached) {
        this.selectNode(sourceCentralId);
      }
      return attached;
    },

    /**
     * Заменяет перенесённую центральную идею (и её поддерево, уже вынесенное в отдельную подкарту)
     * дочерним узлом-порталом под целевым узлом/центральной идеей.
     */
    replaceCentralIdeaWithSubmapPortal(
      sourceCentralId: string,
      targetParentId: string,
      linkedMapId: string,
      linkedMapTitle: string,
      options?: { portalNodeId?: string },
    ): string | null {
      const curDoc = store.state.doc;
      const srcCheck = curDoc.nodes[sourceCentralId];
      const targetCheck = curDoc.nodes[targetParentId];
      if (
        !srcCheck ||
        !targetCheck ||
        srcCheck.locked ||
        targetCheck.locked ||
        sourceCentralId === targetParentId ||
        !isCentralRootNode(curDoc, sourceCentralId) ||
        curDoc.rootIds.length <= 1
      ) {
        return null;
      }
      const ownSubtreeCheck = new Set(getSubtreeIds(curDoc, sourceCentralId, true));
      if (ownSubtreeCheck.has(targetParentId)) {
        return null;
      }

      let createdPortalId: string | null = null;
      applyDocRecipe('Вложение центральной идеи как подкарты', (draft) => {
        const src = draft.nodes[sourceCentralId];
        const target = draft.nodes[targetParentId];
        if (
          !src ||
          !target ||
          src.locked ||
          target.locked ||
          !isCentralRootNode(draft, sourceCentralId) ||
          draft.rootIds.length <= 1
        ) {
          return;
        }
        const toDelete = new Set(getSubtreeIds(draft, sourceCentralId, true));
        if (toDelete.has(targetParentId)) return;

        target.collapsed = false;
        const pos = computeNewChildPlacement(draft, targetParentId, 'box');
        const portalColor =
          target.kind === 'central'
            ? src.style.branchColor || getNextPaletteColor(draft, target.id)
            : target.style.branchColor;
        const portalText = src.text.trim() || linkedMapTitle || 'Вложенная карта';

        const portalNode = createChildNode({
          doc: draft,
          parentId: targetParentId,
          kind: 'box',
          text: portalText,
          idHint: { entity: 'node', origin: 'submap', traits: ['box'] },
          x: pos.x,
          y: pos.y,
          branchColor: portalColor,
        });
        if (options?.portalNodeId && !draft.nodes[options.portalNodeId]) {
          portalNode.id = options.portalNodeId;
        }
        portalNode.style.fontFamily = src.style.fontFamily;
        portalNode.style.bold = src.style.bold;
        portalNode.attachments.linkedMapId = linkedMapId;
        portalNode.attachments.linkedMapTitle = linkedMapTitle;
        const dims = computeBoxDimensions(portalNode, draft);
        portalNode.geometry.width = dims.width;
        portalNode.geometry.height = dims.height;

        draft.nodes[portalNode.id] = portalNode;
        target.childrenIds.push(portalNode.id);
        portalNode.geometry.quadrantSlot =
          target.kind === 'central'
            ? resolveCartesianQuadrant(portalNode.geometry, target.geometry)
            : undefined;

        rebindNarrativeThreadsForSubmapPortal(draft, portalNode.id, toDelete);

        // Внешние связи, ведущие к исходной центральной идее из других деревьев, бережно перепривязываем на портал
        if (draft.relationships) {
          const nextRels: Relationship[] = [];
          for (const rel of draft.relationships) {
            const srcInDel = toDelete.has(rel.sourceNodeId);
            const dstInDel = toDelete.has(rel.targetNodeId);
            if (srcInDel && dstInDel) continue;
            if (srcInDel && rel.sourceNodeId === sourceCentralId && rel.targetNodeId !== targetParentId) {
              nextRels.push({ ...rel, sourceNodeId: portalNode.id });
            } else if (
              dstInDel &&
              rel.targetNodeId === sourceCentralId &&
              rel.sourceNodeId !== targetParentId
            ) {
              nextRels.push({ ...rel, targetNodeId: portalNode.id });
            } else if (!srcInDel && !dstInDel) {
              nextRels.push(rel);
            }
          }
          draft.relationships = nextRels;
        }

        if (draft.boundaries) {
          draft.boundaries = draft.boundaries.filter((b) => !toDelete.has(b.nodeId));
        }

        draft.rootIds = draft.rootIds.filter((rid) => rid !== sourceCentralId);
        for (const id of toDelete) {
          delete draft.nodes[id];
        }
        removeOrigins(draft, toDelete);
        resolveTreeOverlapsFromNode(draft, targetParentId, { anchorChildId: portalNode.id });
        reanchorFreeNodesInDraft(draft, { onlyOrphaned: true });
        createdPortalId = portalNode.id;
      });

      if (createdPortalId) {
        this.selectNode(createdPortalId);
      }
      return createdPortalId;
    },

    setFreeNodesTone(nodeIds: string[], tone: FreeNoteTone) {
      if (nodeIds.length === 0) return;
      const touchedKinds = new Set<NodeVisualKind>();
      applyDocRecipe('Оттенок заметки-листка', (draft) => {
        for (const id of nodeIds) {
          const node = draft.nodes[id];
          if (!node || node.locked) continue;
          touchedKinds.add(classifyNodeVisualKind(draft, node));
          const anchorColor =
            (node.projection?.anchorNodeId
              ? draft.nodes[node.projection.anchorNodeId]?.style.branchColor
              : undefined) ??
            draft.nodes[draft.rootIds[0] ?? '']?.style.branchColor ??
            CLEAN_V4_PALETTE[0]!;
          if (tone === 'auto') {
            node.style.branchColor = anchorColor;
            if (node.kind === 'box' && !isFramelessPresentationNode(node)) {
              node.style.fillColor = lightenHex(anchorColor, 0.89);
              node.style.textColor = '#0f172a';
            }
          } else {
            const sw = FREE_NOTE_TONE_PALETTE[tone] ?? FREE_NOTE_TONE_PALETTE.amber;
            node.style.branchColor = sw.stroke;
            if (node.kind === 'box' && !isFramelessPresentationNode(node)) {
              node.style.fillColor = sw.fill;
              node.style.textColor = sw.text;
            }
          }
          const prevStickyMeta =
            (node.pluginData?.['sticky-clusters'] as Record<string, unknown> | undefined) ?? {};
          node.pluginData = {
            ...(node.pluginData ?? {}),
            'sticky-clusters': {
              ...prevStickyMeta,
              colorTone: tone,
            },
          };
        }
      });
      for (const kind of touchedKinds) {
        rememberNodeVisualDefaults(kind, {
          colorTone: tone,
          branchColor: undefined,
          fillColor: undefined,
          textColor: undefined,
        });
      }
    },

    addChildNode(
      parentId: string,
      kind: Exclude<NodeKind, 'central'> = 'organic',
      options?: {
        /** An embedded view can handle focus itself and leave the canvas untouched. */
        keepCanvasFocus?: boolean;
        position?: Point;
        text?: string;
        content?: ContentPayload;
        fallbackRepresentation?: FallbackRepresentation;
        presentation?: NodePresentation;
        assetMetas?: AssetMeta[];
        idHint?: EntityIdHint;
        startEdit?: boolean;
        boxShape?: BoxShape;
        quadrantSlot?: QuadrantSlot;
        branchColor?: string;
        notesHtml?: string;
        link?: string;
        attachedFiles?: AttachedFile[];
        icons?: string[];
        pluginData?: Record<string, unknown>;
        /** Унаследовать визуальный стиль (цвет, заливку, форму блока, шрифт, B/I) от родительского узла */
        inheritParentStyle?: boolean;
      },
    ): string | null {
      if (!store.state.doc.nodes[parentId]) return null;
      let createdId = '';

      applyDocRecipe('Добавление дочерней ветки', (draft) => {
        const parent = draft.nodes[parentId];
        if (!parent) return;
        for (const meta of options?.assetMetas ?? []) {
          draft.assets[meta.id] = clonePlainValue(meta);
        }
        parent.collapsed = false;
        const pos =
          options?.position ??
          computeNewChildPlacement(draft, parentId, kind, options?.quadrantSlot);
        const isFramelessChild =
          options?.presentation === 'frameless-media' || options?.presentation === 'glyph';
        const childVisualDefaults = isFramelessChild
          ? undefined
          : getNodeVisualDefaults(kind === 'box' ? 'box' : 'organic');
        const child = createChildNode({
          doc: draft,
          parentId,
          kind,
          text: options?.text,
          content: options?.content ? clonePlainValue(options.content) : undefined,
          fallbackRepresentation: options?.fallbackRepresentation
            ? clonePlainValue(options.fallbackRepresentation)
            : undefined,
          idHint: options?.idHint,
          x: pos.x,
          y: pos.y,
          branchColor: options?.branchColor,
          boxShape: options?.boxShape ?? (kind === 'box' ? childVisualDefaults?.boxShape : undefined),
        });
        if (options?.presentation) {
          child.presentation = options.presentation;
          if (isFramelessPresentationNode(child)) {
            child.style.fillColor = undefined;
            child.style.boxShape = undefined;
          }
        }
        if (childVisualDefaults) {
          if (kind === 'box' && !options?.branchColor && childVisualDefaults.fillColor !== undefined) {
            child.style.fillColor = childVisualDefaults.fillColor;
          }
          applyRememberedTypographyDefaults(child, childVisualDefaults);
        }
        if (options?.inheritParentStyle && !isFramelessChild) {
          copyInheritedNodeStyle(child, parent, {
            inheritBranchColor: !options?.branchColor,
            inheritFillColor: !options?.branchColor,
          });
          if (options?.boxShape !== undefined && kind === 'box') {
            child.style.boxShape = options.boxShape;
          }
        }
        if (options?.quadrantSlot && parent.kind === 'central') {
          child.geometry.quadrantSlot = options.quadrantSlot;
        }
        if (parent.kind !== 'central' && hasExplicitGrowthAngle(parent.geometry.growthAngle)) {
          child.geometry.growthAngle = parent.geometry.growthAngle;
        }
        if (options?.notesHtml) {
          child.attachments.notesHtml = options.notesHtml;
        }
        if (options?.link) {
          child.attachments.links.push({
            id: createId({ entity: 'attachment', origin: 'manual' }),
            url: options.link,
            kind: 'WEB',
          });
        }
        if (options?.attachedFiles && options.attachedFiles.length > 0) {
          child.attachments.attachedFiles = options.attachedFiles.map((f) => ({ ...f }));
        }
        if (options?.icons && options.icons.length > 0) {
          child.attachments.icons = [...options.icons];
        }
        if (options?.pluginData) {
          child.pluginData = clonePlainValue(options.pluginData);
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

      if (createdId && !options?.keepCanvasFocus) {
        const defaultStartEdit = !isNonTextContent(options?.content);
        if (options?.startEdit ?? defaultStartEdit) {
          this.startEditing(createdId, !options?.text && !options?.content);
        } else {
          this.selectNode(createdId);
          this.ensureNodeVisible(createdId, {
            includeInlineEditor: false,
            requireMountedCanvas: true,
          });
        }
      }
      return createdId || null;
    },

    addSiblingNode(
      referenceNodeId: string,
      placeAbove = false,
      kindOverride?: Exclude<NodeKind, 'central'>,
    ): string | null {
      const curDoc = store.state.doc;
      const refNode = curDoc.nodes[referenceNodeId];
      if (!refNode) return null;
      if (!refNode.parentId) {
        if (isFreeRootNode(curDoc, referenceNodeId)) {
          const refDims = computeBoxDimensions(refNode, curDoc);
          const stepY = (refDims.height + 54) * 0.5 + 16;
          const rawTone = (
            refNode.pluginData?.['sticky-clusters'] as { colorTone?: FreeNoteTone } | undefined
          )?.colorTone;
          const inheritFreeStyle = !isFramelessPresentationNode(refNode);
          return this.addFreeNode({
            position: {
              x: refNode.geometry.x,
              y: placeAbove ? refNode.geometry.y - stepY : refNode.geometry.y + stepY,
            },
            presentation: inheritFreeStyle ? refNode.presentation : undefined,
            boxShape: inheritFreeStyle ? refNode.style.boxShape : undefined,
            colorTone: rawTone,
            branchColor: inheritFreeStyle && !rawTone ? refNode.style.branchColor : undefined,
            inheritStyleFromNodeId: inheritFreeStyle ? referenceNodeId : undefined,
            anchorNodeId: refNode.projection?.anchorNodeId,
            startEdit: true,
          });
        }
        return this.addChildNode(referenceNodeId, kindOverride ?? 'organic');
      }

      let createdId = '';
      applyDocRecipe('Добавление соседней ветки', (draft) => {
        const ref = draft.nodes[referenceNodeId];
        if (!ref || !ref.parentId) return;
        const parent = draft.nodes[ref.parentId];
        if (!parent) return;

        const kind = kindOverride ?? resolveInheritedChildKind(ref);
        const gap = parent.kind === 'central' ? 22 : 14;
        const newTopPad = kind === 'box' ? 32 : 34;
        const newBottomPad = kind === 'box' ? 32 : 20;

        let nextX = ref.geometry.x;
        let nextY: number;

        if (parent.kind !== 'central' && isNonHorizontalGrowthAngle(parent.geometry.growthAngle)) {
          const angle = parent.geometry.growthAngle!;
          const ux = Math.cos(angle);
          const uy = Math.sin(angle);
          const latAxis: Point = { x: -uy, y: ux };
          const grandParent = parent.parentId ? draft.nodes[parent.parentId] : undefined;
          const origin = getOutwardGizmoAnchor(parent, grandParent);
          const refAlong = Math.max(
            kind === 'box' ? 160 : 120,
            (ref.geometry.x - origin.x) * ux + (ref.geometry.y - origin.y) * uy,
          );
          const refLatBounds = measureVisibleSubtreeLateralBounds(draft, ref.id, origin, latAxis);
          const nextLat = placeAbove
            ? refLatBounds.minLat - gap - newBottomPad
            : refLatBounds.maxLat + gap + newTopPad;
          nextX = Math.round(origin.x + ux * refAlong + latAxis.x * nextLat);
          nextY = Math.round(origin.y + uy * refAlong + latAxis.y * nextLat);
        } else {
          const refBounds = measureVisibleSubtreeBoundsY(draft, ref.id);
          nextY = placeAbove
            ? Math.round(refBounds.minY - gap - newBottomPad)
            : Math.round(refBounds.maxY + gap + newTopPad);
        }

        const siblingVisualDefaults = getNodeVisualDefaults(kind === 'box' ? 'box' : 'organic');
        const child = createChildNode({
          doc: draft,
          parentId: parent.id,
          kind,
          x: nextX,
          y: nextY,
          branchColor: parent.kind === 'central' ? undefined : ref.style.branchColor,
          boxShape:
            kind === 'box'
              ? ref.kind === 'box' && ref.style.boxShape
                ? ref.style.boxShape
                : siblingVisualDefaults.boxShape
              : undefined,
        });
        if (kind === 'box' && siblingVisualDefaults.fillColor !== undefined) {
          child.style.fillColor = siblingVisualDefaults.fillColor;
        }
        applyRememberedTypographyDefaults(child, siblingVisualDefaults);
        const defaultRefFill = lightenHex(ref.style.branchColor, 0.85);
        const refHasCustomFill =
          ref.style.fillColor !== undefined && ref.style.fillColor !== defaultRefFill;
        copyInheritedNodeStyle(child, ref, {
          inheritBranchColor: parent.kind !== 'central',
          inheritFillColor: parent.kind !== 'central' || refHasCustomFill,
        });
        if (parent.kind === 'central' && ref.geometry.quadrantSlot !== undefined) {
          child.geometry.quadrantSlot = ref.geometry.quadrantSlot;
        }
        if (
          parent.kind !== 'central' &&
          (hasExplicitGrowthAngle(ref.geometry.growthAngle) ||
            hasExplicitGrowthAngle(parent.geometry.growthAngle))
        ) {
          child.geometry.growthAngle = ref.geometry.growthAngle ?? parent.geometry.growthAngle;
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
      if (activeNodeDraft?.nodeId === nodeId) {
        activeNodeDraft = null;
      }
      if (store.state.freshlyCreatedNodeId === nodeId && text.trim().length === 0) {
        this.cancelEditing();
        return;
      }
      if (store.state.freshlyCreatedNodeId === nodeId) {
        // После подтверждения показываем пульт у созданного узла, даже если мышь осталась над родителем.
        store.setState((prev) => ({ ...prev, freshlyCreatedNodeId: null, hoveredNodeId: null }));
      }
      applyDocRecipe('Изменение текста узла', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        const prevText = node.text;
        const dims = node.kind !== 'organic' && !isNonTextContent(node.content) && text !== node.text
          ? computeTextEditDimensions(node, text, draft)
          : null;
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
        if (node.text !== prevText) {
          node.updatedAt = Date.now();
        }
        if (!draft.meta.titleCustomized && !draft.meta.sourceImxVersion && draft.rootIds[0] === nodeId) {
          const derivedTitle = getFirstCentralNodeTitle(draft);
          if (derivedTitle) {
            draft.meta.title = derivedTitle;
          }
        }
        if (node.kind === 'organic') {
          adjustOrganicBranchLengthForText(draft, nodeId, { shrinkToFit: true });
        } else if (dims) {
          const prevH = node.geometry.height ?? 48;
          const prevW = node.geometry.width ?? 180;
          node.geometry.width = dims.width;
          node.geometry.height = dims.height;
          if (node.parentId && (dims.height > prevH + 2 || dims.width > prevW + 2)) {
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
        kind?: Exclude<NodeKind, 'central'>;
        presentation?: NodePresentation;
        attachedFiles?: AttachedFile[];
      },
    ) {
      applyDocRecipe('Обновление контента узла', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        for (const meta of options?.assetMetas ?? []) {
          draft.assets[meta.id] = clonePlainValue(meta);
        }
        // A pasted URL can also have a matching WEB attachment. Keep this mirror in the same undo step.
        if (content.type === 'link' && node.content?.type === 'link') {
          const previous = node.content.url;
          const mirror = node.attachments.links.find(link => link.kind === 'WEB' && link.url === previous);
          if (mirror) mirror.url = content.url;
        }
        const wasOrganic = node.kind === 'organic';
        const wasStickyNote = node.presentation === 'sticky-note';
        if (options?.kind && node.kind !== 'central') {
          node.kind = options.kind;
        }
        if (options?.presentation !== undefined && node.kind !== 'central') {
          node.presentation = options.presentation;
          if (
            options.presentation === 'frameless-media' ||
            options.presentation === 'glyph'
          ) {
            node.kind = 'box';
            node.style.fillColor = undefined;
            node.style.boxShape = undefined;
            if (wasStickyNote) {
              node.geometry.rotation = undefined;
            }
          } else if (options.presentation === 'box' && node.kind === 'box') {
            node.style.fillColor =
              node.style.fillColor ?? lightenHex(node.style.branchColor, 0.85);
          }
        }
        if (options?.attachedFiles && options.attachedFiles.length > 0) {
          const existing = node.attachments.attachedFiles ?? [];
          const existingAssetIds = new Set(existing.map((f) => f.assetId));
          const merged = [...existing];
          for (const f of options.attachedFiles) {
            if (!existingAssetIds.has(f.assetId)) {
              merged.push({ ...f });
            }
          }
          node.attachments.attachedFiles = merged;
        }
        node.content = clonePlainValue(content);
        node.fallbackRepresentation = options?.fallbackRepresentation
          ? clonePlainValue(options.fallbackRepresentation)
          : undefined;
        node.text = resolveTextMirror(content, options?.fallbackRepresentation);
        node.updatedAt = Date.now();

        if (!draft.meta.titleCustomized && !draft.meta.sourceImxVersion && draft.rootIds[0] === nodeId) {
          const derivedTitle = getFirstCentralNodeTitle(draft);
          if (derivedTitle) {
            draft.meta.title = derivedTitle;
          }
        }

        if (node.kind === 'organic') {
          adjustOrganicBranchLengthForText(draft, nodeId, { shrinkToFit: true });
        } else if (node.kind === 'box' && (!node.geometry.userSized || wasOrganic)) {
          node.geometry.width = undefined;
          node.geometry.height = undefined;
          node.geometry.userSized = false;
          const dims = computeBoxDimensions(node, draft);
          node.geometry.width = dims.width;
          node.geometry.height = dims.height;

          const parent = node.parentId ? draft.nodes[node.parentId] : undefined;
          if (wasOrganic && parent && !node.pinned) {
            const parentW =
              parent.kind === 'central'
                ? computeCentralDimensions(parent).width
                : parent.kind === 'box'
                  ? computeBoxDimensions(parent, draft).width
                  : 0;
            const dir = node.geometry.x >= parent.geometry.x ? 1 : -1;
            const minCenterDist = parentW / 2 + dims.width / 2 + 52;
            if (Math.abs(node.geometry.x - parent.geometry.x) < minCenterDist) {
              node.geometry.x = round1(parent.geometry.x + dir * minCenterDist);
            }
          }
          if (parent && !node.pinned) {
            resolveTreeOverlapsFromNode(draft, parent.id, { anchorChildId: node.id });
          }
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
      if (uniqueIds.length < 2) return;

      const startAt = options?.startAt ?? 1;
      const sep = options?.format === 'paren' ? ') ' : '. ';
      const orderBy = options?.orderBy ?? 'visual';

      applyDocRecipe('Нумерация выбранных узлов', (draft) => {
        const rankGroups =
          orderBy === 'selection' ? [uniqueIds] : getNumberableRankGroups(draft, uniqueIds);
        if (rankGroups.length === 0) return;

        for (const groupIds of rankGroups) {
          const editable = groupIds
            .map((id) => draft.nodes[id])
            .filter((n): n is MindNode => Boolean(n && !n.locked));
          if (editable.length < 2) continue;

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
            if (node.content?.type === 'text') {
              node.content = { type: 'text', text: node.text };
            }
            if (node.kind === 'organic') {
              adjustOrganicBranchLengthForText(draft, node.id);
            } else if (node.kind === 'box' && !node.geometry.userSized) {
              const dims = computeBoxDimensions(node);
              node.geometry.width = dims.width;
              node.geometry.height = dims.height;
            }
          });
        }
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
          if (node.content?.type === 'text') {
            node.content = { type: 'text', text: node.text };
          }
          if (node.kind === 'organic') {
            adjustOrganicBranchLengthForText(draft, node.id);
          } else if (node.kind === 'box' && !node.geometry.userSized) {
            const dims = computeBoxDimensions(node, draft);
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
              : mode === 'sort-ccw'
                ? 'Сортировка одноранговых ветвей против часовой стрелки'
                : mode === 'sort-created-cw'
                  ? 'Сортировка ветвей по очерёдности создания по часовой стрелке'
                  : 'Сортировка ветвей по очерёдности создания против часовой стрелки';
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
          rebindNarrativeThreadsForSubmapPortal(draft, nodeId, toDelete);
          node.childrenIds = [];
          node.collapsed = false;
          for (const id of toDelete) {
            delete draft.nodes[id];
          }
          removeOrigins(draft, toDelete);
          if (draft.relationships) {
            draft.relationships = draft.relationships.filter(
              (r) => !toDelete.has(r.sourceNodeId) && !toDelete.has(r.targetNodeId),
            );
          }
          if (draft.boundaries) {
            draft.boundaries = draft.boundaries.filter((b) => !toDelete.has(b.nodeId));
          }
          reanchorFreeNodesInDraft(draft, { onlyOrphaned: true });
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
      if (isCentralRootNode(state.doc, nodeId) && state.doc.rootIds.length <= 1) {
        return;
      }

      if (!allowRemoval(state.doc, [nodeId])) return;
      const wasFreeRoot = isFreeRootNode(state.doc, nodeId);
      if (activeNodeDraft && getSubtreeIds(state.doc, nodeId, true).includes(activeNodeDraft.nodeId)) {
        activeNodeDraft = null;
      }
      let nextSelected: string | null = target.parentId;

      applyDocRecipe(wasFreeRoot ? 'Удаление свободного узла' : 'Удаление ветки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node) return;

        const parentIdBeforeDelete = node.parentId;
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
        } else if (wasFreeRoot) {
          nextSelected = null;
        } else {
          draft.rootIds = draft.rootIds.filter((id) => id !== nodeId);
          nextSelected = draft.rootIds[0] ?? null;
        }

        const subtreeIds = getSubtreeIds(draft, nodeId, true);
        const deletedSet = new Set(subtreeIds);
        for (const id of subtreeIds) {
          delete draft.nodes[id];
        }
        removeOrigins(draft, subtreeIds);
        if (parentIdBeforeDelete && draft.nodes[parentIdBeforeDelete]) {
          normalizeForkMetadataAfterChildRemoval(draft, parentIdBeforeDelete);
        }
        if (draft.meta.narrativeThreads) {
          draft.meta.narrativeThreads = draft.meta.narrativeThreads.map((t) =>
            sanitizeNarrativeThread(draft, t),
          );
        }
        if (draft.boundaries) {
          draft.boundaries = draft.boundaries.filter((b) => !deletedSet.has(b.nodeId));
        }
        if (draft.relationships) {
          draft.relationships = draft.relationships.filter(
            (r) => !deletedSet.has(r.sourceNodeId) && !deletedSet.has(r.targetNodeId),
          );
        }
        reanchorFreeNodesInDraft(draft, { onlyOrphaned: true });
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
      if (!allowRemoval(currentDoc, topIds)) return;

      if (activeNodeDraft) {
        const allSubtreeIds = new Set(topIds.flatMap((id) => getSubtreeIds(currentDoc, id, true)));
        if (allSubtreeIds.has(activeNodeDraft.nodeId)) {
          activeNodeDraft = null;
        }
      }
      const allFreeRoots = topIds.every((id) => isFreeRootNode(currentDoc, id));
      let nextSelected: string | null = null;
      applyDocRecipe(
        allFreeRoots ? 'Удаление свободных узлов' : 'Удаление выделенных веток',
        (draft) => {
          const deletedSet = new Set<string>();
          let remainingRoots = draft.rootIds.length;

          const affectedParentIds = new Set<string>();
          for (const nodeId of topIds) {
            const node = draft.nodes[nodeId];
            if (!node) continue;
            const subtreeIds = getSubtreeIds(draft, nodeId, true);
            if (subtreeIds.some((sid) => draft.nodes[sid]?.locked)) continue;
            if (isCentralRootNode(draft, nodeId)) {
              if (remainingRoots <= 1) continue;
              remainingRoots -= 1;
              draft.rootIds = draft.rootIds.filter((id) => id !== nodeId);
            } else if (node.parentId) {
              const parent = draft.nodes[node.parentId];
              if (parent) {
                parent.childrenIds = parent.childrenIds.filter((id) => id !== nodeId);
                affectedParentIds.add(parent.id);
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
          removeOrigins(draft, deletedSet);
          for (const pid of affectedParentIds) {
            if (draft.nodes[pid]) {
              normalizeForkMetadataAfterChildRemoval(draft, pid);
            }
          }
          if (draft.meta.narrativeThreads) {
            draft.meta.narrativeThreads = draft.meta.narrativeThreads.map((t) =>
              sanitizeNarrativeThread(draft, t),
            );
          }
          if (draft.boundaries) {
            draft.boundaries = draft.boundaries.filter((b) => !deletedSet.has(b.nodeId));
          }
          if (draft.relationships) {
            draft.relationships = draft.relationships.filter(
              (r) => !deletedSet.has(r.sourceNodeId) && !deletedSet.has(r.targetNodeId),
            );
          }
          reanchorFreeNodesInDraft(draft, { onlyOrphaned: true });

          if (!allFreeRoots && (!nextSelected || !draft.nodes[nextSelected])) {
            nextSelected = draft.rootIds[0] ?? null;
          }
        },
      );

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

    toggleBoundaries(nodeIds: string[]) {
      const targetIds = getEligibleBoundaryTargetIds(store.state.doc, nodeIds);
      if (targetIds.length === 0) return;
      if (targetIds.length === 1) {
        this.toggleBoundary(targetIds[0]!);
        return;
      }
      applyDocRecipe('Облачные границы поддеревьев', (draft) => {
        if (!draft.boundaries) draft.boundaries = [];
        const existingNodeSet = new Set(draft.boundaries.map((b) => b.nodeId));
        const allHave = targetIds.every((id) => existingNodeSet.has(id));
        if (allHave) {
          const removeSet = new Set(targetIds);
          draft.boundaries = draft.boundaries.filter((b) => !removeSet.has(b.nodeId));
          return;
        }
        for (const id of targetIds) {
          if (existingNodeSet.has(id)) continue;
          const node = draft.nodes[id];
          if (!node || node.kind === 'central' || node.locked) continue;
          draft.boundaries.push({
            id: createId({ entity: 'boundary', origin: 'manual' }),
            nodeId: id,
            color: node.style.branchColor,
            fillColor: lightenHex(node.style.branchColor, 0.88),
            style: 'cloud',
          });
        }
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

      const relDefaults = getRelationshipVisualDefaults();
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
        const rememberedStyle: RelationshipStyle = {};
        if (relDefaults.lineStyle !== undefined) rememberedStyle.lineStyle = relDefaults.lineStyle;
        if (relDefaults.strokeWidth !== undefined) {
          rememberedStyle.strokeWidth = relDefaults.strokeWidth;
        }
        if (relDefaults.arrowEnds !== undefined) rememberedStyle.arrowEnds = relDefaults.arrowEnds;
        if (relDefaults.fillColor !== undefined) rememberedStyle.fillColor = relDefaults.fillColor;
        if (relDefaults.fontFamily !== undefined) rememberedStyle.fontFamily = relDefaults.fontFamily;
        if (relDefaults.fontSize !== undefined) rememberedStyle.fontSize = relDefaults.fontSize;
        if (relDefaults.bold !== undefined) rememberedStyle.bold = relDefaults.bold;
        if (relDefaults.italic !== undefined) rememberedStyle.italic = relDefaults.italic;
        if (relDefaults.textColor !== undefined) rememberedStyle.textColor = relDefaults.textColor;
        draft.relationships.push({
          id: relId,
          sourceNodeId,
          targetNodeId,
          label: label?.trim() || undefined,
          color: relDefaults.color ?? '#65a30d',
          curvatureOffset: -60,
          ...(Object.keys(rememberedStyle).length > 0 ? { style: rememberedStyle } : {}),
        });
      });
      return relId || null;
    },

    updateRelationshipLabel(relId: string, label: string) {
      if (activeRelDraft?.relId === relId) {
        activeRelDraft = null;
      }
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
      let touchedAny = false;
      applyDocRecipe('Цвет соединительной линии', (draft) => {
        if (!draft.relationships) return;
        for (const rel of draft.relationships) {
          if (targetSet.has(rel.id)) {
            rel.color = color;
            touchedAny = true;
          }
        }
      });
      if (touchedAny) {
        rememberRelationshipVisualDefaults({ color });
      }
    },

    updateRelationshipsStyle(relIds: string[], patch: Partial<RelationshipStyle>) {
      if (relIds.length === 0) return;
      const targetSet = new Set(relIds);
      let touchedAny = false;
      applyDocRecipe('Стиль соединительной линии', (draft) => {
        if (!draft.relationships) return;
        for (const rel of draft.relationships) {
          if (!targetSet.has(rel.id)) continue;
          touchedAny = true;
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
      if (touchedAny) {
        rememberRelationshipVisualDefaults(patch);
      }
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

    reverseRelationshipDirection(relId: string, options?: { makeOneWay: boolean }) {
      if (!store.state.doc.relationships?.some((rel) => rel.id === relId)) return;
      applyDocRecipe('Разворот направления связи', (draft) => {
        const rel = draft.relationships?.find((r) => r.id === relId);
        if (!rel) return;
        const prevSource = rel.sourceNodeId;
        rel.sourceNodeId = rel.targetNodeId;
        rel.targetNodeId = prevSource;
        // Инвертируем знак смещения нормали, чтобы дуга осталась на том же месте визуально
        rel.curvatureOffset = -(rel.curvatureOffset ?? -60);
        if (options?.makeOneWay) ensureRelationshipStyle(rel).arrowEnds = 'end';
      });
      if (options?.makeOneWay) rememberRelationshipVisualDefaults({ arrowEnds: 'end' });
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

            const dropPos: Point = { x: targetNode.geometry.x, y: targetNode.geometry.y };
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
            txMovedNodeStarts?.delete(nodeId);
            targetNode.geometry.capturePos = undefined;
            targetNode.geometry.controlPoints = undefined;
            targetNode.geometry.quadrantSlot =
              targetParent.kind === 'central'
                ? resolveCartesianQuadrant(targetNode.geometry, targetParent.geometry)
                : undefined;
            if (orderedIds.length === 1 && targetParent.childrenIds.length >= 2) {
              reorderMovedSiblingByLeafNeighborInPlace(draft, nodeId, dropPos, {
                force: true,
                referencePos: dropPos,
              });
            }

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
          const movedTreeNodeIds = new Set<string>();
          const directlyMovedFreeRoots = new Set<string>();
          const localMovedStarts = new Map<string, Point>();

          for (const rootId of topIds) {
            const target = draft.nodes[rootId];
            if (!target || target.locked) continue;

            const isFreeRoot = isFreeRootNode(draft, rootId);
            const inFreeSub = isFreeRoot || isInFreeSubtree(draft, rootId);
            if (isFreeRoot) {
              directlyMovedFreeRoots.add(rootId);
            } else if (target.parentId) {
              if (inTransaction && store.state.activeTransaction) {
                if (!txMovedNodeStarts) txMovedNodeStarts = new Map();
                if (!txMovedNodeStarts.has(rootId)) {
                  txMovedNodeStarts.set(rootId, { x: target.geometry.x, y: target.geometry.y });
                }
              } else {
                localMovedStarts.set(rootId, { x: target.geometry.x, y: target.geometry.y });
              }
            }

            const parent = target.parentId ? draft.nodes[target.parentId] : undefined;
            const prevSide: 1 | -1 =
              parent && target.geometry.x < parent.geometry.x ? -1 : 1;

            const subtreeIds = getSubtreeIds(draft, rootId, true);
            for (const id of subtreeIds) {
              const n = draft.nodes[id];
              if (!n || n.locked) continue;
              n.geometry.x += dx;
              n.geometry.y += dy;
              if (!inFreeSub) {
                movedTreeNodeIds.add(id);
              }
            }

            if (
              parent &&
              appSettingsStore.state.autoFlipSubtreeOnDrag &&
              !(parent.kind !== 'central' && isNonHorizontalGrowthAngle(parent.geometry.growthAngle))
            ) {
              const nextSide: 1 | -1 = target.geometry.x < parent.geometry.x ? -1 : 1;
              if (prevSide !== nextSide) {
                mirrorNodeOwnAttachmentsAndCurve(target);
                if (hasExplicitGrowthAngle(target.geometry.growthAngle)) {
                  mirrorSubtreeAcrossX(draft, rootId, target.geometry.x, false);
                }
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

          // Свободные узлы и кластеры, проекционно привязанные к перемещённым веткам дерева, двигаются синхронно с ними
          if (movedTreeNodeIds.size > 0) {
            for (const freeRootId of getFreeRootIds(draft)) {
              if (directlyMovedFreeRoots.has(freeRootId)) continue;
              const freeRoot = draft.nodes[freeRootId];
              if (!freeRoot || freeRoot.locked) continue;
              const anchorId = freeRoot.projection?.anchorNodeId;
              if (!anchorId || !movedTreeNodeIds.has(anchorId)) continue;
              for (const sid of getSubtreeIds(draft, freeRootId, true)) {
                const sub = draft.nodes[sid];
                if (!sub || sub.locked) continue;
                sub.geometry.x += dx;
                sub.geometry.y += dy;
              }
            }
          }

          if (directlyMovedFreeRoots.size > 0) {
            reanchorFreeNodesInDraft(draft, { targetIds: directlyMovedFreeRoots });
          }

          if (localMovedStarts.size > 0) {
            applyLeafNeighborReorderingForStarts(draft, localMovedStarts);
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

          const effectiveSteep =
            draft.settings.branchSteepness ?? appSettingsStore.state.branchSteepness;
          const currentCurve = computeDisplayBranchCurve(draft, node, parent, effectiveSteep);
          const targetC1 = pointIndex === 0 ? absPos : currentCurve.c1;
          const targetC2 = pointIndex === 1 ? absPos : currentCurve.c2;

          node.geometry.controlPoints = [
            absControlPointToRel(currentCurve.p0, currentCurve.p3, targetC1),
            absControlPointToRel(currentCurve.p0, currentCurve.p3, targetC2),
          ];

          if (draft.settings.viewMode === 'speed' && node.kind === 'organic') {
            const afterCurve = computeDisplayBranchCurve(draft, node, parent, effectiveSteep);
            if (Math.abs(afterCurve.p3.x - currentCurve.p3.x) > 0.5) {
              node.geometry.controlPoints = [
                absControlPointToRel(afterCurve.p0, afterCurve.p3, targetC1),
                absControlPointToRel(afterCurve.p0, afterCurve.p3, targetC2),
              ];
            }
          }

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
        'Изменение размера узла',
        (draft) => {
          const node = draft.nodes[nodeId];
          if (!node || node.locked || (node.kind !== 'box' && node.kind !== 'central')) return;
          const minW = isFramelessPresentationNode(node) ? 36 : 72;
          const minH = 36;
          node.geometry.width = Math.max(minW, Math.min(1800, Math.round(width)));
          node.geometry.height = Math.max(minH, Math.min(1800, Math.round(height)));
          node.geometry.userSized = true;
        },
        { inTransaction },
      );
    },

    resizeNode(nodeId: string, width: number, height: number, inTransaction = false) {
      this.resizeBoxNode(nodeId, width, height, inTransaction);
    },

    setNodeRotation(nodeId: string, rotationDeg: number, inTransaction = false) {
      this.setNodesRotation([nodeId], rotationDeg, inTransaction);
    },

    setNodesRotation(nodeIds: string[], rotationDeg: number, inTransaction = false) {
      if (nodeIds.length === 0) return;
      applyDocRecipe(
        'Поворот узла',
        (draft) => {
          const norm = ((((rotationDeg + 180) % 360) + 360) % 360) - 180;
          const nextRot = Math.abs(norm) < 0.05 ? undefined : round1(norm);
          for (const nodeId of nodeIds) {
            const node = draft.nodes[nodeId];
            if (!node || node.locked || (node.kind !== 'box' && node.kind !== 'central')) continue;
            node.geometry.rotation = nextRot;
          }
        },
        { inTransaction },
      );
    },

    resetNodeSizeAndRotation(nodeIdOrIds: string | string[]) {
      const targetIds = Array.isArray(nodeIdOrIds) ? nodeIdOrIds : [nodeIdOrIds];
      if (targetIds.length === 0) return;
      applyDocRecipe('Сброс размера и поворота узла', (draft) => {
        for (const nodeId of targetIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked) continue;
          node.geometry.rotation = undefined;
          node.geometry.userSized = false;
          if (node.kind === 'box') {
            node.geometry.width = undefined;
            node.geometry.height = undefined;
            const dims = computeBoxDimensions(node, draft);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
          } else if (node.kind === 'central') {
            node.geometry.width = 220;
            node.geometry.height = 124;
            const cDims = computeCentralDimensions(node);
            node.geometry.width = cDims.width;
            node.geometry.height = cDims.height;
          }
        }
      });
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
          while (cur && !seen.has(cur.id)) {
            seen.add(cur.id);
            const nextId = cur.parentId ?? cur.projection?.anchorNodeId ?? null;
            if (!nextId) break;
            const p = prev.doc.nodes[nextId];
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
      if (store.state.editingNodeId && nodeIds.includes(store.state.editingNodeId)) {
        this.commitActiveEditing();
      }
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
      const touchedTargetKinds = new Set<NodeVisualKind>();
      applyDocRecipe('Изменение цвета веток', (draft) => {
        const touched = new Set<string>();
        for (const nodeId of nodeIds) {
          const rootTarget = draft.nodes[nodeId];
          if (!rootTarget || rootTarget.locked) continue;
          touchedTargetKinds.add(classifyNodeVisualKind(draft, rootTarget));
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
      if (touchedTargetKinds.has('free-note')) {
        rememberNodeVisualDefaults('free-note', {
          branchColor: color,
          fillColor: lightenHex(color, 0.85),
          colorTone: undefined,
        });
      }
      if (touchedTargetKinds.has('central')) {
        rememberNodeVisualDefaults('central', { branchColor: color });
      }
    },

    setFillColor(nodeId: string, fillColor: string) {
      this.setFillColors([nodeId], fillColor);
    },

    setFillColors(nodeIds: string[], fillColor: string) {
      if (nodeIds.length === 0) return;
      const touchedKinds = new Set<NodeVisualKind>();
      applyDocRecipe('Изменение цвета заливки', (draft) => {
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked) continue;
          touchedKinds.add(classifyNodeVisualKind(draft, node));
          node.style.fillColor = fillColor;
        }
      });
      for (const kind of touchedKinds) {
        rememberNodeVisualDefaults(kind, { fillColor });
      }
    },

    setNodesPresentation(nodeIds: string[], presentation: NodePresentation | undefined) {
      if (nodeIds.length === 0) return;
      applyDocRecipe('Смена способа отображения узла', (draft) => {
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked || node.kind === 'central') continue;
          node.presentation = presentation;
          if (presentation === 'frameless-media' || presentation === 'glyph') {
            node.kind = 'box';
            node.style.fillColor = undefined;
            node.style.boxShape = undefined;
          } else if (presentation === 'sticky-note') {
            node.kind = 'box';
            node.style.boxShape = 'note';
            node.style.fillColor = node.style.fillColor ?? FREE_NOTE_TONE_PALETTE.amber.fill;
          } else if (presentation === 'box') {
            node.kind = 'box';
            node.style.fillColor =
              node.style.fillColor ?? lightenHex(node.style.branchColor, 0.85);
          }
          if (!node.geometry.userSized && node.kind === 'box') {
            node.geometry.width = undefined;
            node.geometry.height = undefined;
            const dims = computeBoxDimensions(node, draft);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
          }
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
          if (!node || node.locked || node.kind === 'central') continue;
          // Свободный узел без родителя не может быть органической веткой на кривой
          if (kind === 'organic' && isFreeRootNode(draft, nodeId)) continue;
          const wasFrameless = isFramelessPresentationNode(node);
          if (node.kind === kind && !wasFrameless) continue;

          node.kind = kind;
          node.presentation = kind === 'box' ? 'box' : 'organic';
          if (kind === 'box') {
            const boxDefaults = getNodeVisualDefaults(
              isFreeRootNode(draft, nodeId) ? 'free-note' : 'box',
            );
            if (!node.style.boxShape && boxDefaults.boxShape) {
              node.style.boxShape = boxDefaults.boxShape;
            }
            node.style.fillColor =
              node.style.fillColor ?? boxDefaults.fillColor ?? lightenHex(node.style.branchColor, 0.85);
            const dims = computeBoxDimensions(node, draft);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
            node.geometry.userSized = false;
          } else {
            node.geometry.width = undefined;
            node.geometry.height = undefined;
            node.geometry.rotation = undefined;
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
      const touchedKinds = new Set<NodeVisualKind>();
      applyDocRecipe('Смена формы блока', (draft) => {
        const isDark =
          isDarkThemeId(draft.settings.themeId) ||
          isDarkBackgroundColor(draft.settings.backgroundColor);
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked || node.kind === 'central') continue;

          const wasOrganicOrFrameless = node.kind !== 'box' || isFramelessPresentationNode(node);
          if (wasOrganicOrFrameless) {
            node.kind = 'box';
            node.style.fillColor = node.style.fillColor ?? tintForTheme(node.style.branchColor, isDark);
            node.geometry.userSized = false;
          }
          const isFree = isFreeRootNode(draft, nodeId);
          node.presentation = boxShape === 'note' && isFree ? 'sticky-note' : 'box';
          node.style.boxShape = boxShape;
          touchedKinds.add(isFree ? 'free-note' : 'box');
          if (wasOrganicOrFrameless || !node.geometry.userSized) {
            node.geometry.width = undefined;
            node.geometry.height = undefined;
            const dims = computeBoxDimensions(node, draft);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
          }
        }
      });
      for (const kind of touchedKinds) {
        rememberNodeVisualDefaults(kind, { boxShape });
      }
    },

    applyBoxRolePreset(nodeIds: string[], presetId: BoxRolePresetId) {
      if (nodeIds.length === 0) return;
      const preset = getBoxRolePreset(presetId);
      if (!preset) return;
      const touchedKinds = new Set<NodeVisualKind>();
      let resolvedPresetFill: string | undefined;
      applyDocRecipe(`Пресет роли: ${preset.label}`, (draft) => {
        const isDark =
          isDarkThemeId(draft.settings.themeId) ||
          isDarkBackgroundColor(draft.settings.backgroundColor);
        resolvedPresetFill = tintForTheme(preset.color, isDark);
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked || node.kind === 'central') continue;

          const wasOrganicOrFrameless = node.kind !== 'box' || isFramelessPresentationNode(node);
          const isFree = isFreeRootNode(draft, nodeId);
          node.kind = 'box';
          node.presentation = preset.boxShape === 'note' && isFree ? 'sticky-note' : 'box';
          node.style.boxShape = preset.boxShape;
          node.style.branchColor = preset.color;
          node.style.fillColor = resolvedPresetFill;
          node.style.bold = preset.bold;
          touchedKinds.add(isFree ? 'free-note' : 'box');

          if (wasOrganicOrFrameless || !node.geometry.userSized) {
            node.geometry.userSized = false;
            node.geometry.width = undefined;
            node.geometry.height = undefined;
            const dims = computeBoxDimensions(node, draft);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
          }
        }
      });
      for (const kind of touchedKinds) {
        rememberNodeVisualDefaults(kind, {
          boxShape: preset.boxShape,
          bold: preset.bold,
          ...(kind === 'free-note'
            ? {
                branchColor: preset.color,
                fillColor: resolvedPresetFill,
                colorTone: undefined,
              }
            : {}),
        });
      }
    },

    setCentralShape(nodeId: string, centralShape: CentralShape) {
      this.setCentralsShape([nodeId], centralShape);
    },

    setCentralsShape(nodeIds: string[], centralShape: CentralShape) {
      if (nodeIds.length === 0) return;
      let touchedCentral = false;
      applyDocRecipe('Смена формы центральной идеи', (draft) => {
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked || node.kind !== 'central') continue;

          touchedCentral = true;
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
      if (touchedCentral) {
        rememberNodeVisualDefaults('central', { centralShape });
      }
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
      const touchedKinds = new Set<NodeVisualKind>();
      const rememberedPatch: Partial<NodeVisualDefaults> = {};
      if (patch.fontFamily !== undefined) rememberedPatch.fontFamily = patch.fontFamily;
      if (patch.fontSize !== undefined) {
        rememberedPatch.fontSize = Math.max(10, Math.min(64, patch.fontSize));
      }
      if (patch.bold !== undefined) rememberedPatch.bold = patch.bold;
      if (patch.italic !== undefined) rememberedPatch.italic = patch.italic;
      if (patch.textColor !== undefined) rememberedPatch.textColor = patch.textColor;

      applyDocRecipe('Изменение стиля текста', (draft) => {
        for (const nodeId of nodeIds) {
          const node = draft.nodes[nodeId];
          if (!node || node.locked) continue;
          touchedKinds.add(classifyNodeVisualKind(draft, node));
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
            const dims = computeBoxDimensions(node, draft);
            node.geometry.width = dims.width;
            node.geometry.height = dims.height;
          }
        }
      });
      if (Object.keys(rememberedPatch).length > 0) {
        for (const kind of touchedKinds) {
          rememberNodeVisualDefaults(kind, rememberedPatch);
        }
      }
    },

    toggleMarkdownNote(nodeId: string) {
      applyDocRecipe('Формат заметки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        if (node.attachments.notesFormat === 'markdown') delete node.attachments.notesFormat;
        else node.attachments.notesFormat = 'markdown';
      });
    },

    toggleHtmlNote(nodeId: string) {
      applyDocRecipe('Формат заметки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        if (node.attachments.notesFormat === 'html') delete node.attachments.notesFormat;
        else node.attachments.notesFormat = 'html';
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

    setMarkdownNote(nodeId: string, source: string) {
      applyDocRecipe('Обновление заметки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        const html = markdownNoteHtml(source);
        const trimmed = html.trim();
        if (trimmed.length > 0) {
          node.attachments.notesFormat = 'markdown';
          node.attachments.notesHtml = html;
        } else {
          node.attachments.notesHtml = undefined;
        }
      });
    },

    setHtmlNote(nodeId: string, source: string) {
      applyDocRecipe('Обновление заметки', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        const html = markdownNoteHtml(source);
        const trimmed = html.trim();
        if (trimmed.length > 0) {
          node.attachments.notesFormat = 'html';
          node.attachments.notesHtml = html;
        } else {
          node.attachments.notesHtml = undefined;
        }
      });
    },

    appendMarkdownNote(nodeId: string, text: string) {
      const chunk = text.replace(/\r\n/g, '\n').trimEnd();
      if (!chunk.trim()) return;
      applyDocRecipe('Добавление текста в заметку', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        const existing = markdownSource(node.attachments.notesHtml ?? '').trimEnd();
        const next = existing ? `${existing}\n\n${chunk}` : chunk;
        const nextFormat =
          node.attachments.notesFormat === 'html' || (!existing && isLikelyHtmlDocument(chunk))
            ? 'html'
            : 'markdown';
        node.attachments.notesFormat = nextFormat;
        node.attachments.notesHtml = markdownNoteHtml(next);
      });
    },

    sproutBranchesFromMarkdown(
      parentId: string,
      items: MarkdownBranchDraft[],
      options?: { replaceNoteSource?: string },
    ): string[] {
      const currentParent = store.state.doc.nodes[parentId];
      if (!currentParent || currentParent.locked || items.length === 0) return [];
      const createdIds: string[] = [];

      applyDocRecipe('Вынос заметки в ветки', (draft) => {
        const rootParent = draft.nodes[parentId];
        if (!rootParent || rootParent.locked) return;
        rootParent.collapsed = false;

        const touchedParents: string[] = [];
        const attachRecursive = (curParentId: string, drafts: MarkdownBranchDraft[]) => {
          const curParent = draft.nodes[curParentId];
          if (!curParent || drafts.length === 0) return;
          curParent.collapsed = false;
          touchedParents.push(curParentId);
          const childKind: NodeKind = curParent.kind === 'box' ? 'box' : 'organic';
          const childDefaults = getNodeVisualDefaults(childKind === 'box' ? 'box' : 'organic');

          for (const item of drafts) {
            const title = item.text.trim();
            if (!title) continue;
            const pos = computeNewChildPlacement(draft, curParentId, childKind);
            const child = createChildNode({
              doc: draft,
              parentId: curParentId,
              kind: childKind,
              text: title,
              x: pos.x,
              y: pos.y,
              boxShape: childKind === 'box' ? childDefaults?.boxShape : undefined,
            });
            if (childDefaults) {
              if (childKind === 'box' && childDefaults.fillColor !== undefined) {
                child.style.fillColor = childDefaults.fillColor;
              }
              applyRememberedTypographyDefaults(child, childDefaults);
            }
            if (curParent.kind !== 'central' && hasExplicitGrowthAngle(curParent.geometry.growthAngle)) {
              child.geometry.growthAngle = curParent.geometry.growthAngle;
            }
            if (item.notesMarkdown?.trim()) {
              child.attachments.notesFormat = 'markdown';
              child.attachments.notesHtml = markdownNoteHtml(item.notesMarkdown.trim());
            }
            draft.nodes[child.id] = child;
            curParent.childrenIds.push(child.id);
            createdIds.push(child.id);
            if (child.kind === 'organic') {
              adjustOrganicBranchLengthForText(draft, child.id);
            } else if (child.kind === 'box') {
              child.geometry.width = undefined;
              child.geometry.height = undefined;
              const dims = computeBoxDimensions(child, draft);
              child.geometry.width = dims.width;
              child.geometry.height = dims.height;
            }
            if (item.children.length > 0) {
              attachRecursive(child.id, item.children);
            }
          }
        };

        attachRecursive(parentId, items);

        for (const pid of touchedParents) {
          rebalanceSimpleLeafSiblingsFan(draft, pid);
        }
        resolveTreeOverlapsFromNode(draft, parentId);

        if (options?.replaceNoteSource !== undefined) {
          const nextHtml = markdownNoteHtml(options.replaceNoteSource);
          if (nextHtml.trim().length > 0) {
            rootParent.attachments.notesFormat = 'markdown';
            rootParent.attachments.notesHtml = nextHtml;
          } else {
            rootParent.attachments.notesHtml = undefined;
          }
        }
      });

      return createdIds;
    },

    foldChildrenIntoNote(parentId: string): { foldedCount: number; skippedCount: number } {
      const currentDoc = store.state.doc;
      const currentParent = currentDoc.nodes[parentId];
      if (!currentParent || currentParent.locked || currentParent.childrenIds.length === 0) {
        return { foldedCount: 0, skippedCount: 0 };
      }
      const plan = serializeChildrenToMarkdown(currentDoc, parentId);
      if (plan.foldableChildIds.length === 0 || !plan.markdown.trim()) {
        return { foldedCount: 0, skippedCount: plan.skippedCount };
      }

      let foldedCount = 0;
      applyDocRecipe('Сворачивание подветок в заметку', (draft) => {
        const parent = draft.nodes[parentId];
        if (!parent || parent.locked) return;

        const deletedSet = new Set<string>();
        for (const cid of plan.foldableChildIds) {
          if (!draft.nodes[cid]) continue;
          const subtreeIds = getSubtreeIds(draft, cid, true);
          for (const sid of subtreeIds) {
            deletedSet.add(sid);
          }
        }
        if (deletedSet.size === 0) return;

        // Переносим вложения и ссылки свёрнутых узлов на родителя, чтобы не потерять артефакты
        const existingAssetIds = new Set(
          (parent.attachments.attachedFiles ?? []).map((f) => f.assetId),
        );
        const existingLinkUrls = new Set(parent.attachments.links.map((l) => l.url));

        for (const sid of deletedSet) {
          const child = draft.nodes[sid];
          if (!child) continue;
          for (const file of child.attachments.attachedFiles ?? []) {
            if (!existingAssetIds.has(file.assetId)) {
              existingAssetIds.add(file.assetId);
              if (!parent.attachments.attachedFiles) parent.attachments.attachedFiles = [];
              parent.attachments.attachedFiles.push({ ...file });
            }
          }
          if (child.content?.type === 'link' && !existingLinkUrls.has(child.content.url)) {
            existingLinkUrls.add(child.content.url);
            parent.attachments.links.push({
              id: createId({ entity: 'link', origin: 'manual' }),
              url: child.content.url,
              kind: 'WEB',
            });
          }
          for (const link of child.attachments.links) {
            if (!existingLinkUrls.has(link.url)) {
              existingLinkUrls.add(link.url);
              parent.attachments.links.push({ ...link });
            }
          }
        }

        const existingNote = markdownSource(parent.attachments.notesHtml ?? '').trimEnd();
        const nextNote = existingNote ? `${existingNote}\n\n${plan.markdown}` : plan.markdown;
        parent.attachments.notesFormat = 'markdown';
        parent.attachments.notesHtml = markdownNoteHtml(nextNote);

        const removedTop = new Set(plan.foldableChildIds);
        parent.childrenIds = parent.childrenIds.filter((cid) => !removedTop.has(cid));

        for (const sid of deletedSet) {
          delete draft.nodes[sid];
        }
        removeOrigins(draft, deletedSet);
        normalizeForkMetadataAfterChildRemoval(draft, parentId);
        if (draft.meta.narrativeThreads) {
          draft.meta.narrativeThreads = draft.meta.narrativeThreads.map((t) =>
            sanitizeNarrativeThread(draft, t),
          );
        }
        if (draft.boundaries) {
          draft.boundaries = draft.boundaries.filter((b) => !deletedSet.has(b.nodeId));
        }
        if (draft.relationships) {
          draft.relationships = draft.relationships.filter(
            (r) => !deletedSet.has(r.sourceNodeId) && !deletedSet.has(r.targetNodeId),
          );
        }
        reanchorFreeNodesInDraft(draft, { onlyOrphaned: true });
        foldedCount = deletedSet.size;
      });

      if (foldedCount > 0) {
        this.selectNode(parentId);
      }
      return { foldedCount, skippedCount: plan.skippedCount };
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
      if (store.state.editingNodeId || store.state.editingRelId) {
        this.dismissActiveEditing();
      }
      applyDocRecipe('Авто-выравнивание карты', (draft) => {
        applySmartLayoutInPlace(draft);
      });
    },

    setViewMode(viewMode: WorkspaceViewMode) {
      if (store.state.editingNodeId || store.state.editingRelId) {
        this.dismissActiveEditing();
      }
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
      canvasWidth?: number,
      canvasHeight?: number,
      targetZoom?: number,
      options?: {
        focusPoint?: Point;
        durationMs?: number;
      },
    ) {
      const node = store.state.doc.nodes[nodeId];
      if (!node) return;
      this.selectNode(nodeId);

      const pane = getVisibleMapPaneSize();
      const effWidth = typeof canvasWidth === 'number' && canvasWidth > 0 ? canvasWidth : pane.width;
      const effHeight =
        typeof canvasHeight === 'number' && canvasHeight > 0 ? canvasHeight : pane.height;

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

      cancelViewportAnim();
      const startVp = { ...store.state.doc.viewport };
      const startZoom = Math.max(0.05, startVp.zoom || 1);
      const endZoom = Math.max(0.05, targetZoom ?? Math.max(0.95, Math.min(1.4, startZoom)));
      const endCenterX = options?.focusPoint?.x ?? node.geometry.x;
      const endCenterY = options?.focusPoint?.y ?? node.geometry.y;
      const endX = effWidth / 2 - endCenterX * endZoom;
      const endY = effHeight / 2 - endCenterY * endZoom;

      if (
        typeof window === 'undefined' ||
        typeof window.requestAnimationFrame !== 'function' ||
        (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
      ) {
        applyViewportImmediate({ x: endX, y: endY, zoom: endZoom });
        return;
      }

      const startCenterX = (effWidth / 2 - startVp.x) / startZoom;
      const startCenterY = (effHeight / 2 - startVp.y) / startZoom;
      const zoomRatio = Math.abs(Math.log(endZoom / startZoom));
      const durationMs =
        options?.durationMs ??
        Math.round(Math.min(680, Math.max(380, 360 + zoomRatio * 260)));
      const t0 = performance.now();
      const step = (now: number) => {
        const elapsed = Math.min(1, (now - t0) / durationMs);
        // Плавный ease-in-out cubic + логарифмический зум и линейный полёт мирового центра (без «дуги»)
        const ease =
          elapsed < 0.5
            ? 4 * elapsed * elapsed * elapsed
            : 1 - Math.pow(-2 * elapsed + 2, 3) / 2;
        const curZoom = startZoom * Math.pow(endZoom / startZoom, ease);
        const curCenterX = startCenterX + (endCenterX - startCenterX) * ease;
        const curCenterY = startCenterY + (endCenterY - startCenterY) * ease;
        applyViewportImmediate({
          x: effWidth / 2 - curCenterX * curZoom,
          y: effHeight / 2 - curCenterY * curZoom,
          zoom: curZoom,
        });
        if (elapsed < 1) {
          viewportAnimFrameId = window.requestAnimationFrame(step);
        } else {
          viewportAnimFrameId = null;
        }
      };
      viewportAnimFrameId = window.requestAnimationFrame(step);
    },

    focusRelationshipInViewport(
      relId: string,
      canvasWidth?: number,
      canvasHeight?: number,
      targetZoom?: number,
    ) {
      const rel = store.state.doc.relationships?.find((r) => r.id === relId);
      if (!rel) return;
      const src = store.state.doc.nodes[rel.sourceNodeId];
      const tgt = store.state.doc.nodes[rel.targetNodeId];
      if (!src || !tgt) return;

      const pane = getVisibleMapPaneSize();
      const effWidth = typeof canvasWidth === 'number' && canvasWidth > 0 ? canvasWidth : pane.width;
      const effHeight =
        typeof canvasHeight === 'number' && canvasHeight > 0 ? canvasHeight : pane.height;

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
      const endX = effWidth / 2 - midPoint.x * endZoom;
      const endY = effHeight / 2 - midPoint.y * endZoom;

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

    /**
     * Поворачивает всю дочернюю крону ветки `nodeId` вокруг её внешнего кончика (anchor),
     * оставляя саму ветку `nodeId` на месте, синхронно ориентируя направления роста потомков (`growthAngle`),
     * прикреплённые изображения и пересчитывая проекционные смещения свободных узлов.
     */
    rotateSubtreeCanopy(
      nodeId: string,
      targetAngleRad: number,
      options?: { inTransaction?: boolean; label?: string },
    ): boolean {
      const checkDoc = store.state.doc;
      const checkNode = checkDoc.nodes[nodeId];
      if (
        !checkNode ||
        checkNode.locked ||
        checkNode.kind === 'central' ||
        isFreeRootNode(checkDoc, nodeId) ||
        checkNode.childrenIds.length === 0
      ) {
        return false;
      }

      const round2 = (v: number) => Math.round(v * 100) / 100;
      let changed = false;

      applyDocRecipe(
        options?.label ?? 'Поворот кроны ветки',
        (draft) => {
          const node = draft.nodes[nodeId];
          if (
            !node ||
            node.locked ||
            node.kind === 'central' ||
            isFreeRootNode(draft, nodeId) ||
            node.childrenIds.length === 0
          ) {
            return;
          }

          const parent = node.parentId ? draft.nodes[node.parentId] : undefined;
          const naturalDir = getNodeExitDirection(draft, nodeId);
          const naturalAngle = naturalDir === 1 ? 0 : Math.PI;
          const prevAngle = getEffectiveNodeGrowthAngle(draft, nodeId);
          const nextAngle = normalizeAngleRad(targetAngleRad);
          const delta = normalizeAngleRad(nextAngle - prevAngle);
          if (Math.abs(delta) < 1e-4) {
            return;
          }

          const prevPivot = getOutwardGizmoAnchor(node, parent, naturalDir);
          const descendantIds = getSubtreeIds(draft, nodeId, false);
          const prevDescAngles = new Map<string, number>();
          for (const descId of descendantIds) {
            prevDescAngles.set(descId, getEffectiveNodeGrowthAngle(draft, descId));
          }

          const parentEffectiveAngle = parent
            ? getEffectiveNodeGrowthAngle(draft, parent.id)
            : naturalAngle;
          const parentHasRotatedAngle = Boolean(
            parent &&
              parent.kind !== 'central' &&
              isNonHorizontalGrowthAngle(parentEffectiveAngle),
          );
          const isBackToNatural =
            !parentHasRotatedAngle &&
            Math.abs(normalizeAngleRad(nextAngle - naturalAngle)) <= 0.012;
          node.geometry.growthAngle = isBackToNatural
            ? undefined
            : quantizeGrowthAngleRad(nextAngle);
          node.geometry.controlPoints = undefined;

          const nextPivot = getOutwardGizmoAnchor(node, parent, naturalDir);
          const cosD = Math.cos(delta);
          const sinD = Math.sin(delta);
          const deltaDeg = (delta * 180) / Math.PI;
          const movedDescSet = new Set<string>();

          for (const descId of descendantIds) {
            const desc = draft.nodes[descId];
            if (!desc || desc.locked) continue;
            movedDescSet.add(descId);

            const rx = desc.geometry.x - prevPivot.x;
            const ry = desc.geometry.y - prevPivot.y;
            desc.geometry.x = round2(nextPivot.x + rx * cosD - ry * sinD);
            desc.geometry.y = round2(nextPivot.y + rx * sinD + ry * cosD);

            const prevDescAngle = prevDescAngles.get(descId) ?? prevAngle;
            const nextDescAngle = normalizeAngleRad(prevDescAngle + delta);
            if (
              isBackToNatural &&
              Math.abs(normalizeAngleRad(nextDescAngle - naturalAngle)) <= 0.015
            ) {
              desc.geometry.growthAngle = undefined;
            } else {
              desc.geometry.growthAngle = quantizeGrowthAngleRad(nextDescAngle);
            }

            for (const img of desc.attachments.branchImages) {
              const ox = img.offsetX;
              const oy = img.offsetY;
              img.offsetX = round2(ox * cosD - oy * sinD);
              img.offsetY = round2(ox * sinD + oy * cosD);
              if (img.rotation !== undefined || Math.abs(deltaDeg) >= 0.4) {
                const nextRot = ((img.rotation ?? 0) + deltaDeg + 540) % 360 - 180;
                img.rotation = Math.abs(nextRot) < 0.15 ? 0 : round1(nextRot);
              }
            }
          }

          // Обновляем проекционные смещения свободных заметок на холсте, чтобы они оставались на своих мировых местах
          if (movedDescSet.size > 0) {
            for (const freeId of getFreeRootIds(draft)) {
              const freeNode = draft.nodes[freeId];
              const anchorId = freeNode?.projection?.anchorNodeId;
              if (!freeNode || !anchorId || !movedDescSet.has(anchorId)) continue;
              const anchorNode = draft.nodes[anchorId];
              if (!anchorNode) continue;
              freeNode.projection = {
                anchorNodeId: anchorId,
                offsetX: round1(freeNode.geometry.x - anchorNode.geometry.x),
                offsetY: round1(freeNode.geometry.y - anchorNode.geometry.y),
              };
            }
          }

          changed = true;
        },
        { inTransaction: options?.inTransaction },
      );

      return changed;
    },

    resetSubtreeCanopyRotation(
      nodeId: string,
      options?: { inTransaction?: boolean },
    ): boolean {
      const checkDoc = store.state.doc;
      const checkNode = checkDoc.nodes[nodeId];
      if (
        !checkNode ||
        checkNode.locked ||
        checkNode.kind === 'central' ||
        isFreeRootNode(checkDoc, nodeId) ||
        checkNode.childrenIds.length === 0
      ) {
        return false;
      }
      const naturalAngle = getNaturalNodeGrowthAngle(checkDoc, nodeId);
      return this.rotateSubtreeCanopy(nodeId, naturalAngle, {
        inTransaction: options?.inTransaction,
        label: 'Сброс поворота кроны ветки',
      });
    },

    applyDocMutation(
      label: string,
      mutator: (draft: MapDocument) => void,
      options?: { recordHistory?: boolean; inTransaction?: boolean },
    ) {
      applyDocRecipe(label, mutator, options);
    },

    // --- Намерение, Горизонт возможностей и Корневое наследование пространств ---

    setMapIntention(intention: string) {
      applyDocRecipe('Обновление намерения пространства', (draft) => {
        const trimmed = intention.trim();
        if (!draft.meta.horizon) {
          if (!trimmed) return;
          draft.meta.horizon = { intention: trimmed, possibilities: [] };
          return;
        }
        draft.meta.horizon.intention = trimmed || undefined;
      });
    },

    setMapCustomGoal(customGoal: string) {
      applyDocRecipe('Обновление цели пространства', (draft) => {
        const trimmed = customGoal.trim();
        if (!draft.meta.horizon) {
          if (!trimmed) return;
          draft.meta.horizon = { customGoal: trimmed, possibilities: [] };
          return;
        }
        draft.meta.horizon.customGoal = trimmed || undefined;
        if (trimmed) {
          draft.meta.horizon.focusedPossibilityId = undefined;
          for (const p of draft.meta.horizon.possibilities) {
            if (p.state === 'focused') p.state = 'latent';
          }
          draft.meta.horizon.focusStripCollapsed = false;
        }
      });
    },

    setHorizonFocusStripCollapsed(collapsed: boolean) {
      applyDocRecipe(
        'Сворачивание строки ориентира',
        (draft) => {
          if (!draft.meta.horizon) {
            draft.meta.horizon = { possibilities: [], focusStripCollapsed: collapsed };
            return;
          }
          draft.meta.horizon.focusStripCollapsed = collapsed || undefined;
        },
        { recordHistory: false },
      );
    },

    addHorizonPossibility(input: {
      contextSurface: string;
      title: string;
      summary?: string;
      sourceNodeIds?: string[];
      suggestedSeeds?: string[];
      state?: HorizonPossibilityState;
      idHint?: EntityIdHint;
    }): string | null {
      const cleanTitle = input.title.trim();
      if (!cleanTitle) return null;
      const cleanContext = input.contextSurface.trim() || 'Общий контекст';
      let createdId = '';

      applyDocRecipe('Добавление возможности на Горизонт', (draft) => {
        if (!draft.meta.horizon) {
          draft.meta.horizon = { possibilities: [] };
        }
        const now = new Date().toISOString();
        const validNodeIds = Array.from(
          new Set((input.sourceNodeIds ?? []).filter((id) => Boolean(draft.nodes[id]))),
        );
        const state: HorizonPossibilityState = input.state ?? 'latent';
        const id = createId({
          entity: 'node',
          origin: 'manual',
          ...input.idHint,
        });
        createdId = id;

        if (state === 'focused') {
          draft.meta.horizon.focusedPossibilityId = id;
          draft.meta.horizon.customGoal = undefined;
          draft.meta.horizon.focusStripCollapsed = false;
          for (const p of draft.meta.horizon.possibilities) {
            if (p.state === 'focused') p.state = 'latent';
          }
        }

        const entry: HorizonPossibility = {
          id,
          contextSurface: cleanContext,
          title: cleanTitle,
          ...(input.summary?.trim() ? { summary: input.summary.trim() } : {}),
          sourceNodeIds: validNodeIds,
          ...(input.suggestedSeeds && input.suggestedSeeds.length > 0
            ? {
                suggestedSeeds: input.suggestedSeeds
                  .map((s) => s.trim())
                  .filter((s) => s.length > 0),
              }
            : {}),
          state,
          createdAt: now,
          updatedAt: now,
        };
        draft.meta.horizon.possibilities.push(entry);
      });

      return createdId || null;
    },

    updateHorizonPossibility(
      possibilityId: string,
      patch: Partial<
        Pick<
          HorizonPossibility,
          'contextSurface' | 'title' | 'summary' | 'sourceNodeIds' | 'suggestedSeeds' | 'state'
        >
      >,
    ) {
      applyDocRecipe('Обновление возможности Горизонта', (draft) => {
        const h = draft.meta.horizon;
        if (!h) return;
        const target = h.possibilities.find((p) => p.id === possibilityId);
        if (!target) return;

        if (patch.contextSurface !== undefined) {
          target.contextSurface = patch.contextSurface.trim() || 'Общий контекст';
        }
        if (patch.title !== undefined && patch.title.trim()) {
          target.title = patch.title.trim();
        }
        if (patch.summary !== undefined) {
          target.summary = patch.summary.trim() || undefined;
        }
        if (patch.sourceNodeIds !== undefined) {
          target.sourceNodeIds = Array.from(
            new Set(patch.sourceNodeIds.filter((id) => Boolean(draft.nodes[id]))),
          );
        }
        if (patch.suggestedSeeds !== undefined) {
          const seeds = patch.suggestedSeeds.map((s) => s.trim()).filter((s) => s.length > 0);
          target.suggestedSeeds = seeds.length > 0 ? seeds : undefined;
        }
        if (patch.state !== undefined) {
          if (patch.state === 'focused') {
            h.focusedPossibilityId = target.id;
            h.customGoal = undefined;
            h.focusStripCollapsed = false;
            for (const p of h.possibilities) {
              if (p.id !== target.id && p.state === 'focused') p.state = 'latent';
            }
          } else if (h.focusedPossibilityId === target.id) {
            h.focusedPossibilityId = undefined;
          }
          target.state = patch.state;
        }
        target.updatedAt = new Date().toISOString();
      });
    },

    setFocusedHorizonPossibility(possibilityId: string | null) {
      applyDocRecipe('Выбор ориентира на Горизонте', (draft) => {
        if (!draft.meta.horizon) return;
        const h = draft.meta.horizon;
        if (!possibilityId) {
          h.focusedPossibilityId = undefined;
          for (const p of h.possibilities) {
            if (p.state === 'focused') p.state = 'latent';
          }
          return;
        }
        const target = h.possibilities.find((p) => p.id === possibilityId);
        if (!target) return;
        h.focusedPossibilityId = target.id;
        h.customGoal = undefined;
        h.focusStripCollapsed = false;
        for (const p of h.possibilities) {
          if (p.id === target.id) {
            if (p.state !== 'sprouted') p.state = 'focused';
          } else if (p.state === 'focused') {
            p.state = 'latent';
          }
        }
        target.updatedAt = new Date().toISOString();
      });
    },

    markHorizonPossibilitySprouted(
      possibilityId: string,
      spawnedMapId: string,
      spawnedMapTitle: string,
    ) {
      applyDocRecipe('Проращивание возможности в карту', (draft) => {
        const h = draft.meta.horizon;
        if (!h) return;
        const target = h.possibilities.find((p) => p.id === possibilityId);
        if (!target) return;
        target.state = 'sprouted';
        target.spawnedMapId = spawnedMapId;
        target.spawnedMapTitle = spawnedMapTitle;
        target.updatedAt = new Date().toISOString();
      });
    },

    removeHorizonPossibility(possibilityId: string) {
      applyDocRecipe('Удаление возможности с Горизонта', (draft) => {
        const h = draft.meta.horizon;
        if (!h) return;
        h.possibilities = h.possibilities.filter((p) => p.id !== possibilityId);
        if (h.focusedPossibilityId === possibilityId) {
          h.focusedPossibilityId = undefined;
        }
      });
    },

    upsertHorizonFacet(input: {
      participantId: string;
      participantName: string;
      participantKind?: FieldParticipantKind;
      color?: string;
      lensNote?: string;
      opticId?: string;
    }) {
      applyDocRecipe('Обновление личной грани Призмы намерения', (draft) => {
        draft.meta.horizon = upsertHorizonParticipantFacet(draft.meta.horizon, input);
      });
    },

    removeHorizonFacet(participantId: string) {
      applyDocRecipe('Удаление личной грани Призмы намерения', (draft) => {
        if (!draft.meta.horizon?.facets?.length) return;
        draft.meta.horizon = removeHorizonParticipantFacet(draft.meta.horizon, participantId);
      });
    },

    toggleHorizonPossibilityResonance(possibilityId: string, participantId: string) {
      applyDocRecipe('Созвучие орбиты на Горизонте', (draft) => {
        if (!draft.meta.horizon) return;
        draft.meta.horizon = toggleHorizonPossibilityOrbitResonance(
          draft.meta.horizon,
          possibilityId,
          participantId,
        );
      });
    },

    graftFieldProposal(
      proposal: FieldGhostProposal,
      options?: { mode?: 'default' | 'plant-as-seed' },
    ): GraftedProposalOutcome | null {
      let outcome: GraftedProposalOutcome | null = null;
      applyDocRecipe('Прививка эфирного побега в поле', (draft) => {
        outcome = graftGhostProposalIntoDocument(draft, proposal, options);
      });
      return outcome;
    },

    graftBubbleConstellations(
      constellations: readonly BubbleConstellationDraft[],
    ): string[] {
      if (constellations.length === 0) return [];
      let createdClusterIds: string[] = [];
      applyDocRecipe('Прививка эфирных созвездий потока', (draft) => {
        createdClusterIds = graftBubbleConstellationsIntoDocument(draft, constellations);
      });
      return createdClusterIds;
    },

    seedAtomicCaptureBubbles(params: {
      targetParentId: string;
      seeds: readonly AtomicVoiceSeedDraft[];
    }): string[] {
      if (params.seeds.length === 0) return [];
      let createdSeedIds: string[] = [];
      applyDocRecipe('Голосовой посев пузырей идей', (draft) => {
        createdSeedIds = seedAtomicBubblesIntoDocument(draft, params);
      });
      return createdSeedIds;
    },

    graftStreamSediment(params: {
      draft: StreamSedimentationDraft;
      targetParentId?: string;
      activeGlade?: PersonalGladeState | null;
    }): GraftStreamSedimentOutcome {
      let outcome: GraftStreamSedimentOutcome = {
        createdCoreNodeIds: [],
        createdAmbientNodeIds: [],
        reinforcedNodeIds: [],
        createdRelationshipIds: [],
        gladeMemberIds: [],
      };
      if (params.draft.seeds.length === 0) return outcome;
      applyDocRecipe('Укоренение осадка потока мысли', (draft) => {
        outcome = graftStreamSedimentIntoDocument(draft, params.draft, {
          targetParentId: params.targetParentId,
          activeGlade: params.activeGlade,
        });
      });
      return outcome;
    },

    promoteStreamOriginFacet(nodeId: string, facetText: string) {
      const clean = facetText.trim();
      if (!clean) return;
      applyDocRecipe('Выбор грани формулировки ядра', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        node.text = clean;
        if (node.content?.type === 'text') {
          node.content.text = clean;
        }
      });
    },

    copyStreamOriginToNotes(nodeId: string) {
      applyDocRecipe('Перенос истока фразы в заметку узла', (draft) => {
        const node = draft.nodes[nodeId];
        if (!node || node.locked) return;
        const origin = getNodeStreamOriginMeta(node);
        if (!origin?.excerpt) return;
        const escaped = origin.excerpt
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        const quoteBlock = `<blockquote><p>Исток фразы (#${origin.seq}): «${escaped}»</p></blockquote>`;
        const prev = node.attachments.notesHtml?.trim() ?? '';
        if (prev.includes(escaped)) return;
        node.attachments.notesHtml = prev ? `${prev}\n${quoteBlock}` : quoteBlock;
      });
    },

    upsertRootOriginLink(link: MapRootOriginLink) {
      applyDocRecipe('Прививка корней пространства', (draft) => {
        if (!draft.meta.rootOrigins) {
          draft.meta.rootOrigins = [];
        }
        const idx = draft.meta.rootOrigins.findIndex(
          (item) => item.id === link.id || item.sourceMapId === link.sourceMapId,
        );
        if (idx >= 0) {
          const existing = draft.meta.rootOrigins[idx]!;
          const mergedByNode = new Map(existing.rootNodes.map((n) => [n.sourceNodeId, n]));
          for (const n of link.rootNodes) {
            mergedByNode.set(n.sourceNodeId, n);
          }
          draft.meta.rootOrigins[idx] = {
            ...existing,
            sourceMapTitle: link.sourceMapTitle || existing.sourceMapTitle,
            contextSurface: link.contextSurface ?? existing.contextSurface,
            rootNodes: Array.from(mergedByNode.values()),
          };
        } else {
          draft.meta.rootOrigins.push(structuredClone(link));
        }
      });
    },

    removeRootOriginLink(linkId: string) {
      applyDocRecipe('Отсоединение корня пространства', (draft) => {
        if (!draft.meta.rootOrigins) return;
        draft.meta.rootOrigins = draft.meta.rootOrigins.filter((item) => item.id !== linkId);
        if (draft.meta.rootOrigins.length === 0) {
          draft.meta.rootOrigins = undefined;
        }
      });
    },

    plantExternalSeedNode(params: {
      text: string;
      notesHtml?: string;
      notesFormat?: 'markdown' | 'html';
      colorTone?: FreeNoteTone;
      worldPoint?: Point;
    }): string {
      const cleanText = params.text.trim() || 'Семя идеи';
      let plantedPosition: Point = params.worldPoint ?? { x: 280, y: -60 };
      if (!params.worldPoint) {
        const doc = store.state.doc;
        const freeCount = getFreeRootIds(doc).length;
        const angle = (freeCount * 0.68) % (Math.PI * 2);
        const root = doc.nodes[doc.rootIds[0] ?? ''];
        const cx = root?.geometry.x ?? 0;
        const cy = root?.geometry.y ?? 0;
        plantedPosition = {
          x: Math.round(cx + Math.cos(angle) * 290),
          y: Math.round(cy + Math.sin(angle) * 195),
        };
      }
      const createdId = this.addFreeNode({
        position: plantedPosition,
        text: cleanText,
        presentation: 'sticky-note',
        colorTone: params.colorTone ?? 'mint',
        startEdit: false,
        idHint: { entity: 'note', origin: 'crystallized', traits: ['free', 'note'] },
      });
      if ((params.notesHtml || params.notesFormat) && createdId) {
        applyDocRecipe(
          'Перенос заметки семени',
          (draft) => {
            const n = draft.nodes[createdId];
            if (n) {
              if (params.notesHtml) n.attachments.notesHtml = params.notesHtml;
              if (params.notesFormat) n.attachments.notesFormat = params.notesFormat;
            }
          },
          { recordHistory: false },
        );
      }
      return createdId;
    },

    graftSubtreePacket(
      packet: SubtreeTransferPacket,
      placement: SubtreeGraftPlacement,
      options?: { recordLineage?: boolean; selectCreated?: boolean },
    ): { createdRootIds: string[]; allCreatedIds: string[] } {
      let result: { createdRootIds: string[]; allCreatedIds: string[] } = {
        createdRootIds: [],
        allCreatedIds: [],
      };
      applyDocRecipe('Вставка узлов из буфера', (draft) => {
        result = graftPacketIntoDocumentInPlace(draft, packet, placement, {
          recordLineage: options?.recordLineage,
        });
        reanchorFreeNodesInDraft(draft, { onlyOrphaned: true });
      });
      if (options?.selectCreated !== false && result.createdRootIds.length > 0) {
        if (result.createdRootIds.length === 1) {
          this.selectNode(result.createdRootIds[0]!);
        } else {
          store.setState((prev) => ({
            ...prev,
            selectedNodeId: result.createdRootIds[0] ?? null,
            selectedNodeIds: [...result.createdRootIds],
            selectedRelIds: [],
          }));
        }
      }
      return result;
    },

    removeTransferredNodes(
      rootOriginalIds: string[],
      options?: { includeSubtree?: boolean },
    ): { removedCount: number; skippedCount: number } {
      let outcome = { removedCount: 0, skippedCount: 0 };
      applyDocRecipe('Перемещение узлов в другую карту', (draft) => {
        outcome = removeMovedNodesFromDocumentInPlace(draft, rootOriginalIds, options);
        if (outcome.removedCount > 0) {
          reanchorFreeNodesInDraft(draft, { onlyOrphaned: true });
        }
      });
      if (outcome.removedCount > 0) {
        const curSel = store.state.selectedNodeId;
        if (curSel && !store.state.doc.nodes[curSel]) {
          this.selectNode(store.state.doc.rootIds[0] ?? null);
        }
      }
      return outcome;
    },

    // =========================================================================
    // Волна II Когнитивной физики: Опоры/Допущения, Развилки ⑂ и ⚖ Полюса
    // =========================================================================

    setActiveProjectionOptic(opticId: string | null) {
      store.setState((prev) =>
        prev.activeProjectionOpticId === opticId
          ? prev
          : { ...prev, activeProjectionOpticId: opticId },
      );
    },

    setGroundingOpticActive(active: boolean) {
      store.setState((prev) => {
        if (prev.groundingOpticActive === active && (active || prev.assumptionStressTestNodeId === null)) {
          return prev;
        }
        return {
          ...prev,
          groundingOpticActive: active,
          assumptionStressTestNodeId: active ? prev.assumptionStressTestNodeId : null,
        };
      });
    },

    setAssumptionStressTestNodeId(nodeId: string | null) {
      store.setState((prev) => {
        const nextId = nodeId && prev.doc.nodes[nodeId] ? nodeId : null;
        if (prev.assumptionStressTestNodeId === nextId) return prev;
        return {
          ...prev,
          groundingOpticActive: nextId ? true : prev.groundingOpticActive,
          assumptionStressTestNodeId: nextId,
        };
      });
    },

    setLocalForkPreviewVariant(parentNodeId: string, variantId: string | null) {
      store.setState((prev) => {
        const cur = prev.localPreviewVariantByNodeId;
        if (variantId === null) {
          if (!(parentNodeId in cur)) return prev;
          const next = { ...cur };
          delete next[parentNodeId];
          return { ...prev, localPreviewVariantByNodeId: next };
        }
        if (cur[parentNodeId] === variantId) return prev;
        return {
          ...prev,
          localPreviewVariantByNodeId: {
            ...cur,
            [parentNodeId]: variantId,
          },
        };
      });
    },

    setNodeGrounding(nodeId: string, grounding: NodeGroundingMeta | null) {
      if (!store.state.doc.nodes[nodeId]) return;
      applyDocRecipe(
        grounding
          ? grounding.status === 'pillar'
            ? 'Маркировка узла как Опоры'
            : 'Маркировка узла как Допущения'
          : 'Снятие статуса опоры / допущения',
        (draft) => {
          const node = draft.nodes[nodeId];
          if (!node) return;
          if (!grounding) {
            if (node.pluginData) {
              delete node.pluginData.grounding;
              if (Object.keys(node.pluginData).length === 0) {
                node.pluginData = undefined;
              }
            }
            return;
          }
          node.pluginData = {
            ...(node.pluginData ?? {}),
            grounding: {
              ...grounding,
              updatedAt: grounding.updatedAt ?? new Date().toISOString(),
            },
          };
        },
      );
    },

    applySystemOneAssumptionCandidates(
      candidates: Array<{ nodeId: string; rationale?: string }>,
    ): number {
      if (candidates.length === 0) return 0;
      let applied = 0;
      applyDocRecipe('Пред-подсветка допущений (System 1)', (draft) => {
        const now = new Date().toISOString();
        for (const item of candidates) {
          const node = draft.nodes[item.nodeId];
          if (!node || node.kind === 'central') continue;
          const eff = resolveEffectiveNodeGrounding(node);
          if (eff?.status === 'pillar' || eff?.status === 'assumption') continue;
          node.pluginData = {
            ...(node.pluginData ?? {}),
            grounding: {
              status: 'assumption',
              sourceKind: 'system1-candidate',
              ...(item.rationale?.trim() ? { rationale: item.rationale.trim() } : {}),
              updatedAt: now,
            } satisfies NodeGroundingMeta,
          };
          applied += 1;
        }
      });
      return applied;
    },

    createDecisionFork(
      parentNodeId: string,
      options?: {
        labelA?: string;
        labelB?: string;
        seedTextA?: string;
        seedTextB?: string;
      },
    ): NodeForkGroupMeta | null {
      const parentSnapshot = store.state.doc.nodes[parentNodeId];
      if (!parentSnapshot) return null;
      const existing = getNodeForkMeta(parentSnapshot);
      if (existing) return existing;

      let createdFork: NodeForkGroupMeta | null = null;
      applyDocRecipe('Создание развилки ⑂ [ А | Б ]', (draft) => {
        const parent = draft.nodes[parentNodeId];
        if (!parent) return;
        const now = new Date().toISOString();

        const variantAId = `var-${createId({ entity: 'node', origin: 'manual' }).slice(0, 8)}`;
        const variantBId = `var-${createId({ entity: 'node', origin: 'manual' }).slice(0, 8)}`;
        const labelA = options?.labelA?.trim() || 'Вариант А';
        const labelB = options?.labelB?.trim() || 'Вариант Б';

        const variantAChildren: string[] = [...parent.childrenIds];
        if (variantAChildren.length === 0) {
          const posA = computeNewChildPlacement(draft, parentNodeId, 'organic');
          const nodeA = createChildNode({
            doc: draft,
            parentId: parentNodeId,
            kind: 'organic',
            text: options?.seedTextA?.trim() || `${labelA}: шаг 1`,
            x: posA.x,
            y: posA.y,
          });
          draft.nodes[nodeA.id] = nodeA;
          parent.childrenIds.push(nodeA.id);
          variantAChildren.push(nodeA.id);
        }

        const posB = computeNewChildPlacement(draft, parentNodeId, 'organic');
        const nodeB = createChildNode({
          doc: draft,
          parentId: parentNodeId,
          kind: 'organic',
          text: options?.seedTextB?.trim() || `${labelB}: альтернатива`,
          x: posB.x,
          y: posB.y + 42,
        });
        draft.nodes[nodeB.id] = nodeB;
        parent.childrenIds.push(nodeB.id);

        const forkMeta: NodeForkGroupMeta = {
          committedVariantId: variantAId,
          variants: [
            { id: variantAId, label: labelA, rootChildIds: variantAChildren, createdAt: now },
            { id: variantBId, label: labelB, rootChildIds: [nodeB.id], createdAt: now },
          ],
          createdAt: now,
        };
        parent.pluginData = {
          ...(parent.pluginData ?? {}),
          fork: forkMeta,
        };
        createdFork = forkMeta;
      });
      return createdFork;
    },

    addForkVariant(parentNodeId: string, label?: string, seedText?: string): string | null {
      const parentSnapshot = store.state.doc.nodes[parentNodeId];
      const existing = getNodeForkMeta(parentSnapshot);
      if (!parentSnapshot || !existing) return null;

      let newVariantId: string | null = null;
      applyDocRecipe('Добавление варианта в развилку', (draft) => {
        const parent = draft.nodes[parentNodeId];
        const fork = getNodeForkMeta(parent);
        if (!parent || !fork) return;
        const idx = fork.variants.length;
        const letters = ['А', 'Б', 'В', 'Г', 'Д'];
        const cleanLabel = label?.trim() || `Вариант ${letters[idx] ?? idx + 1}`;
        const varId = `var-${createId({ entity: 'node', origin: 'manual' }).slice(0, 8)}`;
        const pos = computeNewChildPlacement(draft, parentNodeId, 'organic');
        const seedNode = createChildNode({
          doc: draft,
          parentId: parentNodeId,
          kind: 'organic',
          text: seedText?.trim() || `${cleanLabel}: гипотеза`,
          x: pos.x,
          y: pos.y + 38,
        });
        draft.nodes[seedNode.id] = seedNode;
        parent.childrenIds.push(seedNode.id);

        parent.pluginData = {
          ...(parent.pluginData ?? {}),
          fork: {
            ...fork,
            variants: [
              ...fork.variants,
              {
                id: varId,
                label: cleanLabel,
                rootChildIds: [seedNode.id],
                createdAt: new Date().toISOString(),
              },
            ],
          } satisfies NodeForkGroupMeta,
        };
        newVariantId = varId;
      });
      return newVariantId;
    },

    renameForkVariant(parentNodeId: string, variantId: string, label: string) {
      const clean = label.trim();
      if (!clean) return;
      applyDocRecipe('Переименование варианта развилки', (draft) => {
        const parent = draft.nodes[parentNodeId];
        const fork = getNodeForkMeta(parent);
        if (!parent || !fork) return;
        parent.pluginData = {
          ...(parent.pluginData ?? {}),
          fork: {
            ...fork,
            variants: fork.variants.map((v) => (v.id === variantId ? { ...v, label: clean } : v)),
          },
        };
      });
    },

    commitForkVariant(parentNodeId: string, variantId: string) {
      const parentSnapshot = store.state.doc.nodes[parentNodeId];
      const forkSnapshot = getNodeForkMeta(parentSnapshot);
      if (!parentSnapshot || !forkSnapshot) return;
      if (!forkSnapshot.variants.some((v) => v.id === variantId)) return;

      applyDocRecipe('Закрепление выбранной грани развилки', (draft) => {
        const parent = draft.nodes[parentNodeId];
        const fork = getNodeForkMeta(parent);
        if (!parent || !fork) return;
        parent.pluginData = {
          ...(parent.pluginData ?? {}),
          fork: {
            ...fork,
            committedVariantId: variantId,
          },
        };
        resolveTreeOverlapsFromNode(draft, parentNodeId);
      });
      this.setLocalForkPreviewVariant(parentNodeId, null);
    },

    dissolveDecisionFork(parentNodeId: string) {
      const parentSnapshot = store.state.doc.nodes[parentNodeId];
      if (!parentSnapshot || !getNodeForkMeta(parentSnapshot)) return;
      applyDocRecipe('Роспуск развилки (все ветви видны)', (draft) => {
        const parent = draft.nodes[parentNodeId];
        if (!parent?.pluginData) return;
        delete parent.pluginData.fork;
        if (Object.keys(parent.pluginData).length === 0) {
          parent.pluginData = undefined;
        }
      });
      this.setLocalForkPreviewVariant(parentNodeId, null);
    },

    setTensionPolesDocMeta(meta: TensionPolesDocMeta | null) {
      applyDocRecipe(
        meta ? 'Обновление конфигурации арены ⚖ Полюса' : 'Очистка арены ⚖ Полюса',
        (draft) => {
          if (!meta) {
            if (draft.pluginData) {
              delete draft.pluginData[TENSION_POLES_NAMESPACE];
              if (Object.keys(draft.pluginData).length === 0) {
                draft.pluginData = undefined;
              }
            }
            return;
          }
          draft.pluginData = {
            ...(draft.pluginData ?? {}),
            [TENSION_POLES_NAMESPACE]: {
              ...clonePlainValue(meta),
              updatedAt: new Date().toISOString(),
            },
          };
        },
      );
    },

    initializeTensionPolesFromRelationship(relId: string): boolean {
      const curDoc = store.state.doc;
      const poles = createPolesFromTensionRelationship(curDoc, relId);
      if (!poles || poles.length < 2) return false;
      const seededVectors = estimateTensionVectorsDeterministic(curDoc, poles);
      this.setTensionPolesDocMeta({
        poles,
        nodeVectors: seededVectors,
        updatedAt: new Date().toISOString(),
      });
      this.setActiveProjectionOptic('tension-poles');
      return true;
    },

    upsertTensionPole(pole: TensionPoleAxis) {
      applyDocRecipe('Изменение полюса на арене ⚖ Полюса', (draft) => {
        const cur = getTensionPolesDocMeta(draft) ?? { poles: [], nodeVectors: {} };
        const idx = cur.poles.findIndex((p) => p.id === pole.id);
        const nextPoles =
          idx >= 0
            ? cur.poles.map((p, i) => (i === idx ? { ...pole } : p))
            : [...cur.poles, { ...pole }].slice(0, 5);
        draft.pluginData = {
          ...(draft.pluginData ?? {}),
          [TENSION_POLES_NAMESPACE]: {
            ...cur,
            poles: nextPoles,
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },

    removeTensionPole(poleId: string) {
      applyDocRecipe('Удаление полюса с арены ⚖ Полюса', (draft) => {
        const cur = getTensionPolesDocMeta(draft);
        if (!cur) return;
        const nextPoles = cur.poles.filter((p) => p.id !== poleId);
        const nextVectors: Record<string, TensionPoleVector[]> = {};
        for (const [nid, list] of Object.entries(cur.nodeVectors)) {
          const filtered = list.filter((v) => v.poleId !== poleId);
          if (filtered.length > 0) nextVectors[nid] = filtered;
        }
        draft.pluginData = {
          ...(draft.pluginData ?? {}),
          [TENSION_POLES_NAMESPACE]: {
            poles: nextPoles,
            nodeVectors: nextVectors,
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },

    setTensionPoleWeight(poleId: string, weight: number) {
      const clamped = Math.round(Math.max(0.35, Math.min(2.5, weight)) * 100) / 100;
      applyDocRecipe('Изменение массы полюса', (draft) => {
        const cur = getTensionPolesDocMeta(draft);
        if (!cur) return;
        draft.pluginData = {
          ...(draft.pluginData ?? {}),
          [TENSION_POLES_NAMESPACE]: {
            ...cur,
            poles: cur.poles.map((p) => (p.id === poleId ? { ...p, weight: clamped } : p)),
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },

    setNodeTensionVector(
      nodeId: string,
      poleId: string,
      vector: Omit<TensionPoleVector, 'poleId'> | null,
    ) {
      applyDocRecipe('Настройка вектора натяжения узла', (draft) => {
        const cur = getTensionPolesDocMeta(draft);
        if (!cur) return;
        const existing = cur.nodeVectors[nodeId] ?? [];
        const without = existing.filter((v) => v.poleId !== poleId);
        const nextList = vector ? [...without, { poleId, ...vector }] : without;
        const nextVectors = { ...cur.nodeVectors };
        if (nextList.length > 0) nextVectors[nodeId] = nextList;
        else delete nextVectors[nodeId];
        draft.pluginData = {
          ...(draft.pluginData ?? {}),
          [TENSION_POLES_NAMESPACE]: {
            ...cur,
            nodeVectors: nextVectors,
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },

    applyTensionVectorsBatch(
      vectorsByNodeId: Record<string, TensionPoleVector[]>,
      options?: { onlyUnset?: boolean },
    ) {
      applyDocRecipe('Пред-разметка векторов арены ⚖ Полюса', (draft) => {
        const cur = getTensionPolesDocMeta(draft);
        if (!cur) return;
        const nextVectors: Record<string, TensionPoleVector[]> = { ...cur.nodeVectors };
        for (const [nid, list] of Object.entries(vectorsByNodeId)) {
          if (!draft.nodes[nid] || list.length === 0) continue;
          if (options?.onlyUnset && (nextVectors[nid]?.length ?? 0) > 0) continue;
          nextVectors[nid] = list.map((v) => ({ ...v }));
        }
        draft.pluginData = {
          ...(draft.pluginData ?? {}),
          [TENSION_POLES_NAMESPACE]: {
            ...cur,
            nodeVectors: nextVectors,
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },

    splitOverstretchedNodeManually(
      nodeId: string,
      poleAId: string,
      poleBId: string,
    ): [string, string] | null {
      const curDoc = store.state.doc;
      const target = curDoc.nodes[nodeId];
      const polesMeta = getTensionPolesDocMeta(curDoc);
      if (!target || !polesMeta) return null;
      const poleA = polesMeta.poles.find((p) => p.id === poleAId);
      const poleB = polesMeta.poles.find((p) => p.id === poleBId);
      if (!poleA || !poleB) return null;

      let createdPair: [string, string] | null = null;
      applyDocRecipe('⚡ Расщепление противоречия (ТРИЗ)', (draft) => {
        const node = draft.nodes[nodeId];
        const meta = getTensionPolesDocMeta(draft);
        if (!node || !meta) return;

        const baseTitle = (node.text ?? '').trim() || 'Узел';
        const posA = computeNewChildPlacement(draft, nodeId, 'organic');
        const childA = createChildNode({
          doc: draft,
          parentId: nodeId,
          kind: 'organic',
          text: `${baseTitle} — в режиме «${poleA.label}»`,
          x: posA.x,
          y: posA.y - 24,
        });
        const childB = createChildNode({
          doc: draft,
          parentId: nodeId,
          kind: 'organic',
          text: `${baseTitle} — в режиме «${poleB.label}»`,
          x: posA.x,
          y: posA.y + 34,
        });
        draft.nodes[childA.id] = childA;
        draft.nodes[childB.id] = childB;
        node.childrenIds.push(childA.id, childB.id);

        // Разводим векторы: каждый новый узел служит своему полюсу, снимая перетяжение с родителя
        const nextVectors: Record<string, TensionPoleVector[]> = { ...meta.nodeVectors };
        nextVectors[childA.id] = [
          { poleId: poleA.id, polarity: 'attract', strength: 0.9, source: 'manual' },
        ];
        nextVectors[childB.id] = [
          { poleId: poleB.id, polarity: 'attract', strength: 0.9, source: 'manual' },
        ];
        // Снимаем конфликтную пару с исходного узла, чтобы он перестал гореть как перетянутый
        const remaining = (nextVectors[nodeId] ?? []).filter(
          (v) => v.poleId !== poleA.id && v.poleId !== poleB.id,
        );
        if (remaining.length > 0) nextVectors[nodeId] = remaining;
        else delete nextVectors[nodeId];

        draft.pluginData = {
          ...(draft.pluginData ?? {}),
          [TENSION_POLES_NAMESPACE]: {
            ...meta,
            nodeVectors: nextVectors,
            updatedAt: new Date().toISOString(),
          },
        };
        createdPair = [childA.id, childB.id];
      });
      return createdPair;
    },

    // =========================================================================
    // Волна III Когнитивной физики: Semantic LOD, Пульс сада и Маршрут рассказа
    // =========================================================================

    setGardenPulseOpticActive(active: boolean) {
      store.setState((prev) =>
        prev.gardenPulseOpticActive === active ? prev : { ...prev, gardenPulseOpticActive: active },
      );
    },

    setZoomOpticsMode(mode: ZoomOpticsMode) {
      store.setState((prev) => {
        const nextLod = mode === 'staged';
        const nextAdaptive = mode === 'staged';
        if (
          prev.zoomOpticsMode === mode &&
          prev.semanticLodEnabled === nextLod &&
          prev.adaptiveZoomLayoutEnabled === nextAdaptive
        ) {
          return prev;
        }
        return {
          ...prev,
          zoomOpticsMode: mode,
          semanticLodEnabled: nextLod,
          adaptiveZoomLayoutEnabled: nextAdaptive,
        };
      });
    },

    setSemanticLodEnabled(enabled: boolean) {
      store.setState((prev) => {
        const nextMode: ZoomOpticsMode = enabled
          ? 'staged'
          : prev.zoomOpticsMode === 'gentle'
            ? 'gentle'
            : 'classic';
        if (prev.semanticLodEnabled === enabled && prev.zoomOpticsMode === nextMode) {
          return prev;
        }
        return {
          ...prev,
          semanticLodEnabled: enabled,
          zoomOpticsMode: nextMode,
        };
      });
    },

    setAdaptiveZoomLayoutEnabled(enabled: boolean) {
      store.setState((prev) =>
        prev.adaptiveZoomLayoutEnabled === enabled
          ? prev
          : { ...prev, adaptiveZoomLayoutEnabled: enabled },
      );
    },

    cacheCanopySummariesAndDrifts(params: {
      summaries?: Record<string, string>;
      drifts?: Record<string, NodeThesisDriftDraft | null>;
    }) {
      store.setState((prev) => {
        const nextSummaries = { ...prev.canopySummariesByNodeId, ...(params.summaries ?? {}) };
        const nextDrifts = { ...prev.thesisDriftsByNodeId };
        if (params.drifts) {
          for (const [nid, d] of Object.entries(params.drifts)) {
            if (d) nextDrifts[nid] = d;
            else delete nextDrifts[nid];
          }
        }
        return {
          ...prev,
          canopySummariesByNodeId: nextSummaries,
          thesisDriftsByNodeId: nextDrifts,
        };
      });
    },

    applyThesisDriftTitle(nodeId: string, newTitle: string) {
      const clean = newTitle.trim();
      if (!clean || !store.state.doc.nodes[nodeId]) return;
      this.updateNodeText(nodeId, clean);
      store.setState((prev) => {
        if (!(nodeId in prev.thesisDriftsByNodeId)) return prev;
        const nextDrifts = { ...prev.thesisDriftsByNodeId };
        delete nextDrifts[nodeId];
        return { ...prev, thesisDriftsByNodeId: nextDrifts };
      });
    },

    setNarrativeSplitOpen(open: boolean) {
      store.setState((prev) =>
        prev.narrativeSplitOpen === open && (open || !prev.narrativeStrokePicking)
          ? prev
          : {
              ...prev,
              narrativeSplitOpen: open,
              narrativeStrokePicking: open ? prev.narrativeStrokePicking : false,
            },
      );
    },

    setNarrativeStrokePicking(picking: boolean) {
      store.setState((prev) =>
        prev.narrativeStrokePicking === picking
          ? prev
          : {
              ...prev,
              narrativeSplitOpen: picking ? true : prev.narrativeSplitOpen,
              narrativeStrokePicking: picking,
            },
      );
    },

    createNarrativeThread(params?: {
      title?: string;
      stationNodeIds?: string[];
      sourceKind?: NarrativeThread['sourceKind'];
    }): NarrativeThread {
      const now = new Date().toISOString();
      const curDoc = store.state.doc;
      const count = (curDoc.meta.narrativeThreads?.length ?? 0) + 1;
      const initialStations = (params?.stationNodeIds ?? []).filter((id) => Boolean(curDoc.nodes[id]));
      const thread: NarrativeThread = {
        id: createId({ entity: 'generic', origin: 'manual' }),
        title: params?.title?.trim() || `Маршрут рассказа ${count}`,
        stationNodeIds: Array.from(new Set(initialStations)),
        sourceKind: params?.sourceKind ?? 'manual',
        createdAt: now,
        updatedAt: now,
      };
      applyDocRecipe('Создание маршрута рассказа', (draft) => {
        draft.meta.narrativeThreads = [...(draft.meta.narrativeThreads ?? []), thread];
        draft.meta.activeNarrativeThreadId = thread.id;
      });
      return thread;
    },

    createChronologicalNarrativeThread(title?: string): NarrativeThread {
      const thread = buildChronologicalNarrativeThread(store.state.doc, title);
      applyDocRecipe('Авто-сборка маршрута по хронологии мысли', (draft) => {
        draft.meta.narrativeThreads = [...(draft.meta.narrativeThreads ?? []), thread];
        draft.meta.activeNarrativeThreadId = thread.id;
      });
      return thread;
    },

    createHorizonGoalNarrativeThread(possibilityId?: string): NarrativeThread {
      const thread = buildHorizonGoalNarrativeThread(store.state.doc, possibilityId);
      applyDocRecipe('Сборка маршрута рассказа от Цели Горизонта', (draft) => {
        draft.meta.narrativeThreads = [...(draft.meta.narrativeThreads ?? []), thread];
        draft.meta.activeNarrativeThreadId = thread.id;
      });
      return thread;
    },

    setActiveNarrativeThread(threadId: string | null) {
      applyDocRecipe('Выбор активного маршрута рассказа', (draft) => {
        draft.meta.activeNarrativeThreadId = threadId ?? undefined;
      });
    },

    renameNarrativeThread(threadId: string, title: string) {
      const clean = title.trim();
      if (!clean) return;
      applyDocRecipe('Переименование маршрута рассказа', (draft) => {
        const list = draft.meta.narrativeThreads;
        if (!list) return;
        const now = new Date().toISOString();
        draft.meta.narrativeThreads = list.map((t) =>
          t.id === threadId ? { ...t, title: clean, updatedAt: now } : t,
        );
      });
    },

    deleteNarrativeThread(threadId: string) {
      applyDocRecipe('Удаление маршрута рассказа', (draft) => {
        const list = (draft.meta.narrativeThreads ?? []).filter((t) => t.id !== threadId);
        draft.meta.narrativeThreads = list.length > 0 ? list : undefined;
        if (draft.meta.activeNarrativeThreadId === threadId) {
          draft.meta.activeNarrativeThreadId = list[0]?.id ?? undefined;
        }
      });
    },

    toggleNarrativeStation(threadId: string, nodeId: string) {
      if (!store.state.doc.nodes[nodeId]) return;
      applyDocRecipe('Обновление станций маршрута рассказа', (draft) => {
        const list = draft.meta.narrativeThreads;
        if (!list) return;
        const now = new Date().toISOString();
        draft.meta.narrativeThreads = list.map((t) => {
          if (t.id !== threadId) return t;
          const exists = t.stationNodeIds.includes(nodeId);
          const nextStations = exists
            ? t.stationNodeIds.filter((id) => id !== nodeId)
            : [...t.stationNodeIds, nodeId];
          return sanitizeNarrativeThread(draft, {
            ...t,
            stationNodeIds: nextStations,
            updatedAt: now,
          });
        });
      });
    },

    reorderNarrativeStations(threadId: string, fromIndex: number, toIndex: number) {
      applyDocRecipe('Перестановка станций маршрута рассказа', (draft) => {
        const list = draft.meta.narrativeThreads;
        if (!list) return;
        const now = new Date().toISOString();
        draft.meta.narrativeThreads = list.map((t) => {
          if (t.id !== threadId) return t;
          const clean = sanitizeNarrativeThread(draft, t);
          if (
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= clean.stationNodeIds.length ||
            toIndex >= clean.stationNodeIds.length ||
            fromIndex === toIndex
          ) {
            return clean;
          }
          const copy = [...clean.stationNodeIds];
          const [moved] = copy.splice(fromIndex, 1);
          copy.splice(toIndex, 0, moved!);
          return {
            ...clean,
            stationNodeIds: copy,
            updatedAt: now,
          };
        });
      });
    },

    setNarrativeTransitions(threadId: string, transitionsByNodeId: Record<string, string>) {
      applyDocRecipe('Обновление языковых связок маршрута рассказа', (draft) => {
        const list = draft.meta.narrativeThreads;
        if (!list) return;
        const now = new Date().toISOString();
        draft.meta.narrativeThreads = list.map((t) =>
          t.id === threadId
            ? sanitizeNarrativeThread(draft, {
                ...t,
                transitionsByNodeId: { ...(t.transitionsByNodeId ?? {}), ...transitionsByNodeId },
                updatedAt: now,
              })
            : t,
        );
      });
    },
  };
}

export type EditorController = ReturnType<typeof createEditorStore>;

export { relControlPointToAbs };
