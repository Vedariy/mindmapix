import { PasteFormatDialog, type PasteFormatChoice, markdownFileName } from './PasteFormatDialog';
import { extractHtmlTitle, markdownSource } from '../../core/model/markdownNote';
import { extractSubtreePacket } from '../../core/model/subtreeTransfer';
import {
  SUBTREE_TRANSFER_MIME,
  consumeCutPacketSource,
  readPacketByIdFromCrossMapClipboard,
  readSubtreeFromCrossMapClipboard,
  writeSubtreeToCrossMapClipboard,
} from '../../io/storage/crossMapClipboard';
import { isEphemeralMap } from '../../io/storage/ephemeralVaultSession';
import { ensurePacketAssetsInTargetMap } from '../../io/storage/transferAssetSync';
import { useStore } from '@tanstack/react-store';
import { requestWebResource, resourceAddress } from '../../core/plugins/webResource';
import { resolveCanvasFolds } from '../../core/model/canvasFolds';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  computeRelationshipCurve,
  computeVisibleRelationshipCurve,
  computeSubtreeCloudPath,
  projectPointToRelationshipCurvature,
} from '../../core/geometry/annotations';
import {
  type CubicBezier,
  computeSubBranchBezierFromAnchors,
  cubicToSvgPath,
  getEffectiveNodeGrowthAngle,
  getNodeExitDirection,
  getOutwardGizmoAnchor,
  getSourceAnchorPoint,
  getTargetAnchorPoint,
} from '../../core/geometry/bezier';
import {
  buildBoxShapeGeometry,
  buildCentralShapeGeometry,
  getBoxTextLayoutSpec,
  getCentralTextInnerWidth,
} from '../../core/geometry/boxShapes';
import {
  getNodeContentTextStyle,
  measureNonTextContentUnit,
} from '../../core/geometry/fallbackVisuals';
import {
  findCanvasDropTargetNodeId,
  findCanvasObjectsInRect,
  normalizeWorldRect,
} from '../../core/geometry/hitTest';
import {
  type CanvasMultiFingerCallbacks,
  type CanvasMultiFingerController,
  attachCanvasMultiFingerGestures,
  computeWheelZoomFactor,
} from '../../core/geometry/canvasGesturePhysics';
import { branchBadgePositions } from '../../core/geometry/branchBadges';
import {
  computeGentleTextOpacity,
  computeGentleZoomLandmarks,
  computeOpticalStrokeWidth,
  shouldHideGentleMicroDetails,
} from '../../core/geometry/gentleZoomOptics';
import {
  BranchRenderGeometryCache,
  type CachedBranchRenderPath,
  emitLiveCameraPreview,
} from '../../core/geometry/canvasRenderCache';
import { computeTaperedBranchPath, getBranchWidths } from '../../core/geometry/taperedPolygon';
import { shouldAllowBrowserPinchZoomOut } from '../../core/geometry/viewportZoomGuard';
import {
  computeBoxDimensions,
  computeShapeTextLayout,
  computeTextEditDimensions,
  computeCentralDimensions,
  computeSpeedPillMetrics,
  estimateTextWidth,
  isLeftHemisphere,
  wrapTextToLines,
} from '../../core/geometry/textLayout';
import {
  type AdaptiveNodeGeometryOverride,
  applyAdaptiveCoordsToNodes,
  computeAdaptiveZoomLayoutCoords,
  interpolateAdaptiveCoords,
} from '../../core/layout/adaptiveZoomLayout';
import {
  getNodeContent,
  isNonTextContent,
  resolveContentDisplaySummary,
} from '../../core/model/content';
import {
  getCollapsedHiddenFreeNodesByHost,
  getDescendantCount,
  getNextPaletteColor,
  getSubtreeIds,
  isCentralRootNode,
  isFramelessPresentationNode,
  isFreeRootNode,
} from '../../core/model/document';
import { resolveSemanticLodState } from '../../core/model/gardenPulseAndLod';
import { getValidNarrativeThreads } from '../../core/model/narrativeThreads';
import { isTensionRelationship } from '../../core/model/tensionPoles';
import {
  adaptBranchColorForDark,
  adaptFillColorForDark,
  adaptTextColorForDark,
  isDarkBackgroundColor,
  isDarkThemeId,
  lightenHex,
  resolveCanvasBackground,
  tintForTheme,
} from '../../core/model/palettes';
import type {
  AttachedFile,
  ContentPayload,
  MapDocument,
  MindNode,
  Point,
} from '../../core/model/types';
import {
  isDedicatedMapArchiveFileName,
  useRegisteredCanvasCreateItems,
  useRegisteredCanvasOverlays,
  useRegisteredNodeGizmos,
  useResolvedCanvasAttentionMask,
} from '../../core/plugins/registry';
import type { CollabSessionPort } from '../../core/plugins/types';
import {
  appSettingsStore,
  useAppSettings,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import { useLanguage } from '../../core/model/interfaceLanguage';
import {
  type EditorController,
  getMinimalTopLevelNodeIds,
  resolveInheritedChildKind,
  resolveVisibleCanvasLocalCenter,
} from '../../core/store/editorStore';
import {
  resolveAdaptiveNodeGizmoModel,
} from '../../core/gizmo';
import { getCachedAssetObjectUrl } from '../../io/storage/mapRepository';
import { blurActiveExternalTextControl } from '../common/blurActiveTextControl';
import { MindMapixSubmapPortalIcon } from '../common/MindMapixBrandMark';
import { BranchTargetGizmo } from './BranchTargetGizmo';
import { CanvasCreatePad, CanvasHoldProgressRing } from './CanvasCreatePad';
import { ControlPointsOverlay } from './ControlPointsOverlay';
import { ContentUnitWorldSvg } from './FallbackRepresentationSvg';
import { InlineEditor } from './InlineEditor';
import { NodeCreationToolbar } from './NodeCreationToolbar';
import { NodeContextPopup } from './NodeContextPopup';
import { RelationshipDirectionControl } from './RelationshipDirectionControl';

type DragState =
  | {
      type: 'pan';
      lastClientX: number;
      lastClientY: number;
    }
  | {
      type: 'bgPan';
      startClientX: number;
      startClientY: number;
      lastClientX: number;
      lastClientY: number;
      moved: boolean;
    }
  | {
      type: 'threeFingerPan';
      lastCentroidX: number;
      lastCentroidY: number;
    }
  | {
      type: 'marquee';
      startClientX: number;
      startClientY: number;
      currentClientX: number;
      currentClientY: number;
      startWorld: Point;
      currentWorld: Point;
      mode: 'replace' | 'add' | 'toggle';
      baseNodeIds: string[];
      baseRelIds: string[];
      moved: boolean;
    }
  | {
      type: 'moveNode';
      nodeId: string;
      dragNodeIds: string[];
      freeRootDragIds: string[];
      isPureFreeRootDrag: boolean;
      collapseToSingleOnUp: boolean;
      startClientX: number;
      startClientY: number;
      startWorld: Point;
      lastWorld: Point;
      moved: boolean;
      altPressed: boolean;
      shiftCloneFree: boolean;
      hitNodeId: string | null;
      freeDropTargetId: string | null;
      centralRootDragId: string | null;
      centralDropTargetId: string | null;
    }
  | {
      type: 'controlPoint';
      nodeId: string;
      pointIndex: 0 | 1;
    }
  | {
      type: 'createBranch';
      parentId: string;
      kind: 'organic' | 'box';
      startWorld: Point;
      currentWorld: Point;
      startClientX: number;
      startClientY: number;
      hitFreeNodeId: string | null;
    }
  | {
      type: 'resizeNode';
      nodeId: string;
      centerWorld: Point;
      rotationRad: number;
      initialWidth: number;
      initialHeight: number;
      cornerSignX: 1 | -1;
      cornerSignY: 1 | -1;
      startDiagProj: number;
      proportionalByDefault: boolean;
    }
  | {
      type: 'rotateNode';
      nodeId: string;
      centerWorld: Point;
      startPointerDeg: number;
      initialRotation: number;
    }
  | {
      type: 'moveBranchImage';
      nodeId: string;
      imageId: string;
      startClientX: number;
      startClientY: number;
      startWorld: Point;
      initialOffsetX: number;
      initialOffsetY: number;
      moved: boolean;
    }
  | {
      type: 'resizeBranchImage';
      nodeId: string;
      imageId: string;
      centerWorld: Point;
      rotationRad: number;
      initialWidth: number;
      initialHeight: number;
      cornerSignX: 1 | -1;
      cornerSignY: 1 | -1;
      startDiagProj: number;
    }
  | {
      type: 'rotateBranchImage';
      nodeId: string;
      imageId: string;
      centerWorld: Point;
      startPointerDeg: number;
      initialRotation: number;
    }
  | {
      type: 'bendRelationship';
      relId: string;
    }
  | {
      type: 'moveRelImage';
      relId: string;
      imageId: string;
      startClientX: number;
      startClientY: number;
      startWorld: Point;
      initialOffsetX: number;
      initialOffsetY: number;
      moved: boolean;
    };

interface MindMapCanvasProps {
  editor: EditorController;
  collabSession?: CollabSessionPort | null;
  spacePressed: boolean;
  onboardingNodeId?: string | null;
  onOpenInspectorTab: (tab: 'style' | 'content') => void;
  onOpenMarkdownNote?: (id: string) => void;
  onOpenAttachedFiles?: (files: AttachedFile[], activeIndex: number, sourceLabel?: string) => void;
  onOpenLinkedMap?: (linkedMapId: string, focusNodeId?: string) => void | Promise<void>;
  onOpenLinkedMapInSplit?: (params: {
    linkedMapId: string;
    linkedMapTitle?: string;
    portalNodeId: string;
  }) => void;
  onNestCentralAsSubmap?: (sourceCentralId: string, targetParentId: string) => Promise<void> | void;
  onPickHorizonRootNode?: (nodeId: string) => boolean;
  onSproutForkVariant?: (parentNodeId: string, variantId: string) => Promise<void> | void;
  onSendNodesToHorizon?: (nodeIds: string[]) => void;
  onOpenSendToMap?: (nodeIds: string[]) => void;
  onTransferFeedback?: (message: string) => void;
  referenceSplitActive?: boolean;
  availableMaps?: import('../../core/model/types').MapSummary[];
}

function computeMoveNodeForbiddenIds(doc: MapDocument, dragNodeIds: string[]): Set<string> {
  const forbidden = new Set<string>();
  for (const id of dragNodeIds) {
    for (const sid of getSubtreeIds(doc, id, true)) {
      forbidden.add(sid);
    }
  }
  return forbidden;
}

function getDetachableTopBranchIds(doc: MapDocument, dragNodeIds: string[]): string[] {
  return getMinimalTopLevelNodeIds(doc, dragNodeIds).filter((id) => {
    const node = doc.nodes[id];
    return Boolean(node && !node.locked && node.kind !== 'central' && node.parentId !== null);
  });
}

function resolveNodeFullImageAssetId(node: MindNode | undefined): string | null {
  if (!node) return null;
  if (node.content?.type === 'image' && node.content.assetId) {
    return node.content.assetId;
  }
  if (node.kind === 'central' && node.attachments.centralImageAssetId) {
    return node.attachments.centralImageAssetId;
  }
  if (node.fallbackRepresentation?.visual.kind === 'asset') {
    return node.fallbackRepresentation.visual.assetId;
  }
  return null;
}

function buildPreviewDogEarPaths(
  w: number,
  h: number,
  fold = 13,
  r = 10,
): { bodyPath: string; foldPath: string } {
  const x0 = -w / 2;
  const y0 = -h / 2;
  const x1 = w / 2;
  const y1 = h / 2;
  const fx = x1 - fold;
  const fy = y0 + fold;
  const f = (v: number) => v.toFixed(1);
  return {
    bodyPath: [
      `M ${f(x0 + r)} ${f(y0)}`,
      `L ${f(fx)} ${f(y0)}`,
      `L ${f(x1)} ${f(fy)}`,
      `L ${f(x1)} ${f(y1 - r)}`,
      `A ${r} ${r} 0 0 1 ${f(x1 - r)} ${f(y1)}`,
      `L ${f(x0 + r)} ${f(y1)}`,
      `A ${r} ${r} 0 0 1 ${f(x0)} ${f(y1 - r)}`,
      `L ${f(x0)} ${f(y0 + r)}`,
      `A ${r} ${r} 0 0 1 ${f(x0 + r)} ${f(y0)}`,
      'Z',
    ].join(' '),
    foldPath: `M ${f(fx)} ${f(y0)} L ${f(fx)} ${f(fy)} L ${f(x1)} ${f(fy)} Z`,
  };
}

function combineMarqueeIds(
  baseIds: string[],
  hitIds: string[],
  mode: 'replace' | 'add' | 'toggle',
): string[] {
  if (mode === 'replace') return hitIds;
  if (mode === 'add') return Array.from(new Set([...baseIds, ...hitIds]));
  const baseSet = new Set(baseIds);
  const hitSet = new Set(hitIds);
  const out: string[] = [];
  for (const id of baseIds) {
    if (!hitSet.has(id)) out.push(id);
  }
  for (const id of hitIds) {
    if (!baseSet.has(id)) out.push(id);
  }
  return out;
}

function nodeBadgeRow(node: MindNode) {
  const hasNotes = Boolean(node.attachments.notesHtml);
  const primaryContentAssetId =
    isFramelessPresentationNode(node) && node.content && 'assetId' in node.content
      ? node.content.assetId
      : undefined;
  const badgeAttachedFiles = primaryContentAssetId
    ? (node.attachments.attachedFiles ?? []).filter(
        (f) => f.assetId !== primaryContentAssetId,
      )
    : (node.attachments.attachedFiles ?? []);
  const hasFiles = badgeAttachedFiles.length > 0;
  const hasLinks = node.content?.type === 'link' || node.attachments.links.length > 0;
  const hasSubmap = Boolean(node.attachments.linkedMapId);
  if (!(hasSubmap || hasNotes || hasFiles || hasLinks || node.pinned || node.locked)) return null;
  const notesShift = hasSubmap ? 23 : 0;
  const filesShift = notesShift + (hasNotes ? 23 : 0);
  const linksShift = filesShift + (hasFiles ? 23 : 0);
  const pinnedShift = linksShift + (hasLinks ? 23 : 0);
  const lockedShift = pinnedShift + (node.pinned ? 18 : 0);

  const shifts = [hasSubmap && 0, hasNotes && notesShift, hasFiles && filesShift,
    hasLinks && linksShift, node.pinned && pinnedShift, node.locked && lockedShift]
    .filter((shift): shift is number => typeof shift === 'number');
  return { hasSubmap, hasNotes, hasFiles, hasLinks, notesShift, filesShift, linksShift, pinnedShift, lockedShift, shifts };
}

const EMPTY_SPACE_HOLD_DELAY_MS = 380;
const EMPTY_SPACE_HOLD_RING_DELAY_MS = 130;
const EMPTY_SPACE_HOLD_DRIFT_PX = 6;
const TOUCH_DOUBLE_TAP_MAX_DELAY_MS = 300;
const TOUCH_DOUBLE_TAP_MAX_DIST_PX = 20;

interface TextPathDefRowProps {
  id: string;
  d: string;
}

const TextPathDefRow = React.memo<TextPathDefRowProps>(({ id, d }) => (
  <path id={`live-tp-${id}`} d={d} />
));

interface BranchSvgRowProps {
  id: string;
  renderPath: CachedBranchRenderPath;
  branchColor: string;
  isDarkTheme: boolean;
  isSpeedMode: boolean;
  isParentCentral: boolean;
  rootTopicIndex: number | undefined;
  branchOpacity: number;
  isOnboarding: boolean;
  isSelected: boolean;
  isDetaching: boolean;
  invZoom: number;
  onHoverEnter: (id: string) => void;
  onHoverLeave: (id: string) => void;
  onPointerDownNode: (id: string, e: React.PointerEvent) => void;
  onDoubleClickNode: (id: string) => void;
}

/**
 * Мемоизированная ветвь слоя 1: при перетаскивании одного узла на карте из сотен веток
 * 99% остальных ветвей пропускают рендер и Fiber-дифф в O(1).
 */
const BranchSvgRow = React.memo<BranchSvgRowProps>(
  ({
    id,
    renderPath,
    branchColor,
    isDarkTheme,
    isSpeedMode,
    isParentCentral,
    rootTopicIndex,
    branchOpacity,
    isOnboarding,
    isSelected,
    isDetaching,
    invZoom,
    onHoverEnter,
    onHoverLeave,
    onPointerDownNode,
    onDoubleClickNode,
  }) => {
    const { startWidth, polyD, strokePathD } = renderPath;
    const adaptedColor = adaptBranchColorForDark(branchColor, isDarkTheme);
    return (
      <g
        data-branch-node-id={id}
        data-root-topic={rootTopicIndex}
        opacity={branchOpacity}
        onPointerEnter={() => onHoverEnter(id)}
        onPointerLeave={() => onHoverLeave(id)}
      >
        {isOnboarding && (
          <path
            data-onboarding-branch={id}
            d={strokePathD}
            fill="none"
            stroke="#0284c7"
            strokeWidth={startWidth + 12 * invZoom}
            strokeLinecap="round"
            opacity={0.32}
            pointerEvents="none"
          />
        )}
        {isSelected && !isDetaching && (
          <path
            d={strokePathD}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={isSpeedMode ? 9 : Math.max(startWidth + 6, 12)}
            strokeLinecap="round"
            opacity={0.28}
            pointerEvents="none"
          />
        )}
        {isDetaching && (
          <path
            d={strokePathD}
            fill="none"
            stroke={adaptedColor}
            strokeWidth={2.2 * invZoom}
            strokeDasharray={`${6 * invZoom} ${5 * invZoom}`}
            strokeLinecap="round"
            pointerEvents="none"
          />
        )}
        {isSpeedMode ? (
          <path
            d={strokePathD}
            fill="none"
            stroke={adaptedColor}
            strokeWidth={isParentCentral ? 3.4 : 2.2}
            strokeLinecap="round"
            pointerEvents="none"
          />
        ) : (
          <path d={polyD} fill={adaptedColor} pointerEvents="none" />
        )}
        <path
          d={strokePathD}
          fill="none"
          stroke="transparent"
          strokeWidth={Math.max(18 * invZoom, isSpeedMode ? 14 : startWidth)}
          strokeLinecap="round"
          style={{ cursor: 'pointer' }}
          onPointerDown={(e) => onPointerDownNode(id, e)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onDoubleClickNode(id);
          }}
        />
      </g>
    );
  },
);

interface WorldLayersMemoGateProps {
  deps: readonly unknown[];
  render: () => React.ReactNode;
}

/**
 * Барьер мемоизации тяжёлых мировых SVG-слоёв (ветки, блоки, подписи, облака, связи):
 * при панорамировании (`viewport.x/y`) и во время активного пинч/колесного зума
 * React полностью пропускает обход тысяч SVG-элементов в O(1) и обновляет лишь `transform` у `<g>`.
 */
const WorldLayersMemoGate = React.memo<WorldLayersMemoGateProps>(
  ({ render }) => <>{render()}</>,
  (prev, next) => {
    if (prev.deps.length !== next.deps.length) return false;
    for (let i = 0; i < prev.deps.length; i += 1) {
      if (!Object.is(prev.deps[i], next.deps[i])) return false;
    }
    return true;
  },
);

export const MindMapCanvas: React.FC<MindMapCanvasProps> = ({
  editor,
  collabSession,
  spacePressed,
  onboardingNodeId,
  onOpenInspectorTab,
  onOpenMarkdownNote,
  onOpenAttachedFiles,
  onOpenLinkedMap,
  onOpenLinkedMapInSplit,
  onNestCentralAsSubmap,
  onPickHorizonRootNode,
  onSproutForkVariant,
  onSendNodesToHorizon,
  onOpenSendToMap,
  onTransferFeedback,
  referenceSplitActive = false,
  availableMaps,
}) => {
  const { t, format } = useLanguage();
  const [transferDropTargetId, setTransferDropTargetId] = useState<string | null>(null);
  const [pasteChoice, setPasteChoice] = useState<{
    name: string;
    targetNoteLabel?: string;
    insert: (format: PasteFormatChoice) => void;
  } | null>(null);
  const [badgePreview, setBadgePreview] = useState<{
    kind: 'note' | 'files';
    nodeId: string;
    x: number;
    y: number;
  } | null>(null);
  const badgeHoverTimerRef = useRef<number | null>(null);
  const clearBadgePreview = useCallback(() => {
    if (badgeHoverTimerRef.current !== null) {
      window.clearTimeout(badgeHoverTimerRef.current);
      badgeHoverTimerRef.current = null;
    }
    setBadgePreview(null);
  }, []);
  const scheduleBadgePreview = useCallback(
    (kind: 'note' | 'files', nodeId: string, clientX: number, clientY: number) => {
      if (badgeHoverTimerRef.current !== null) {
        window.clearTimeout(badgeHoverTimerRef.current);
      }
      const rect = containerRef.current?.getBoundingClientRect();
      const x = rect ? clientX - rect.left : clientX;
      const y = rect ? clientY - rect.top : clientY;
      badgeHoverTimerRef.current = window.setTimeout(() => {
        badgeHoverTimerRef.current = null;
        setBadgePreview({ kind, nodeId, x, y });
      }, 220);
    },
    [],
  );
  useEffect(
    () => () => {
      if (badgeHoverTimerRef.current !== null) {
        window.clearTimeout(badgeHoverTimerRef.current);
      }
    },
    [],
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasOverlays = useRegisteredCanvasOverlays();
  const canvasCreateItems = useRegisteredCanvasCreateItems();
  const nodeGizmos = useRegisteredNodeGizmos();
  const subscribePinnedGizmo = useCallback(
    (listener: () => void) => {
      const unsubs: Array<() => void> = [];
      for (const g of nodeGizmos) {
        if (g.subscribePinnedNodeId) {
          unsubs.push(g.subscribePinnedNodeId(listener));
        }
      }
      return () => {
        for (const fn of unsubs) fn();
      };
    },
    [nodeGizmos],
  );
  const getPinnedGizmoSnapshot = useCallback(() => {
    for (const g of nodeGizmos) {
      const pid = g.getPinnedNodeId?.();
      if (pid) return pid;
    }
    return null;
  }, [nodeGizmos]);
  const pinnedPluginGizmoNodeId = useSyncExternalStore(
    subscribePinnedGizmo,
    getPinnedGizmoSnapshot,
    getPinnedGizmoSnapshot,
  );
  const [dragState, setDragStateRaw] = useState<DragState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const setDragState = useCallback(
    (next: DragState | null | ((prev: DragState | null) => DragState | null)) => {
      if (typeof next === 'function') {
        const resolved = next(dragStateRef.current);
        dragStateRef.current = resolved;
        setDragStateRaw(resolved);
      } else {
        dragStateRef.current = next;
        setDragStateRaw(next);
      }
    },
    [],
  );
  const branchGeomCacheRef = useRef<BranchRenderGeometryCache | null>(null);
  if (!branchGeomCacheRef.current) {
    branchGeomCacheRef.current = new BranchRenderGeometryCache();
  }
  const worldGroupRef = useRef<SVGGElement | null>(null);
  const gridPatternRef = useRef<SVGPatternElement | null>(null);
  const gridLinesPathRef = useRef<SVGPathElement | null>(null);
  const liveCameraRef = useRef<{
    active: boolean;
    x: number;
    y: number;
    zoom: number;
    rafId: number | null;
    settleTimerId: number | null;
    lastWheelTs: number;
  }>({
    active: false,
    x: 0,
    y: 0,
    zoom: 1,
    rafId: null,
    settleTimerId: null,
    lastWheelTs: -Infinity,
  });
  const pendingNodeMoveRef = useRef<{
    nodeIds: string[] | null;
    dx: number;
    dy: number;
    rafId: number | null;
  }>({ nodeIds: null, dx: 0, dy: 0, rafId: null });
  const multiFingerControllerRef = useRef<CanvasMultiFingerController | null>(null);
  const multiFingerCallbacksRef = useRef<CanvasMultiFingerCallbacks>({
    onZoomAtLocalPoint: () => {},
    onPanBy: () => {},
  });
  const [popupNodeId, setPopupNodeId] = useState<string | null>(null);
  const [connectingSourceId, setConnectingSourceId] = useState<string | null>(null);
  const [cursorWorld, setCursorWorld] = useState<Point>({ x: 0, y: 0 });
  const [directFrameHoverId, setDirectFrameHoverId] = useState<string | null>(null);
  const [quickLookNodeId, setQuickLookNodeId] = useState<string | null>(null);
  const [createPadState, setCreatePadState] = useState<{
    worldPoint: Point;
    clientPoint: Point;
    localPoint: Point;
    containerWidth: number;
    containerHeight: number;
  } | null>(null);
  const [holdProgressPoint, setHoldProgressPoint] = useState<Point | null>(null);
  const emptySpaceHoldRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    localPoint: Point;
    worldPoint: Point;
    ringTimerId: number | null;
    openTimerId: number | null;
  } | null>(null);
  const suppressContextMenuUntilRef = useRef<number>(0);
  const lastEmptyDoubleCreateTsRef = useRef<number>(0);
  const lastTouchBgTapRef = useRef<{ ts: number; clientX: number; clientY: number } | null>(null);

  const cancelEmptySpaceHold = useCallback(() => {
    const cur = emptySpaceHoldRef.current;
    if (cur) {
      if (cur.ringTimerId !== null) window.clearTimeout(cur.ringTimerId);
      if (cur.openTimerId !== null) window.clearTimeout(cur.openTimerId);
      emptySpaceHoldRef.current = null;
    }
    setHoldProgressPoint(null);
  }, []);

  useEffect(() => {
    return () => {
      cancelEmptySpaceHold();
    };
  }, [cancelEmptySpaceHold]);
  const [selectedImageRef, setSelectedImageRef] = useState<{
    nodeId: string;
    imageId: string;
  } | null>(null);
  const [pendingCentralDrop, setPendingCentralDrop] = useState<{
    sourceCentralId: string;
    targetNodeId: string;
  } | null>(null);
  const [nestingCentralSubmap, setNestingCentralSubmap] = useState(false);

  useEffect(() => {
    if (!pendingCentralDrop) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setPendingCentralDrop(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingCentralDrop]);

  const rawDoc = useStore(editor.store, (s) => s.doc);
  const canvasTool = useStore(editor.store, (s) => s.canvasTool);
  const forceCapturePanMode = spacePressed;
  const appSettings = useAppSettings();
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const selectedRelIds = useStore(editor.store, (s) => s.selectedRelIds);
  const hoveredNodeId = useStore(editor.store, (s) => s.hoveredNodeId);
  const editingNodeId = useStore(editor.store, (s) => s.editingNodeId);
  const freshlyCreatedNodeId = useStore(editor.store, (s) => s.freshlyCreatedNodeId);
  const editingSeedText = useStore(editor.store, (s) => s.editingSeedText);
  const editingRelId = useStore(editor.store, (s) => s.editingRelId);
  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );
  const zoomOpticsMode = useStore(editor.store, (s) => s.zoomOpticsMode);
  const semanticLodEnabled = useStore(editor.store, (s) => s.semanticLodEnabled);
  const adaptiveZoomLayoutEnabled = useStore(editor.store, (s) => s.adaptiveZoomLayoutEnabled);
  const isGentleZoom = zoomOpticsMode === 'gentle' && !semanticLodEnabled;
  const canopySummariesByNodeId = useStore(editor.store, (s) => s.canopySummariesByNodeId);
  const lodVisibleIdsRef = useRef<string[]>([]);

  useEffect(() => {
    branchGeomCacheRef.current?.clear();
  }, [rawDoc.id]);

  const liveZoom = rawDoc.viewport.zoom;
  const renderZoom = liveZoom;

  const semanticLod = useMemo(
    () =>
      resolveSemanticLodState(rawDoc, {
        zoom: renderZoom,
        uiControlScale: appSettings.uiControlScale,
        enabled: semanticLodEnabled,
        editingNodeId,
        selectedNodeIds,
        localPreviewByNodeId: localPreviewVariantByNodeId,
        canopySummariesByNodeId,
      }),
    [
      rawDoc.nodes,
      rawDoc.rootIds,
      rawDoc.settings,
      renderZoom,
      appSettings.uiControlScale,
      semanticLodEnabled,
      editingNodeId,
      selectedNodeIds,
      localPreviewVariantByNodeId,
      canopySummariesByNodeId,
    ],
  );

  const isGeometryDragging =
    dragState?.type === 'moveNode' ||
    dragState?.type === 'resizeNode' ||
    dragState?.type === 'rotateNode' ||
    dragState?.type === 'controlPoint';

  const lodStructureKey =
    !adaptiveZoomLayoutEnabled || !semanticLod.isLodActive
      ? 'full'
      : semanticLod.lodVisibleNodeIds.join('|');

  const semanticLodForLayoutRef = useRef(semanticLod);
  semanticLodForLayoutRef.current = semanticLod;

  const targetAdaptiveOverrides = useMemo(() => {
    if (!adaptiveZoomLayoutEnabled || lodStructureKey === 'full') return null;
    return computeAdaptiveZoomLayoutCoords(rawDoc, semanticLodForLayoutRef.current);
  }, [
    adaptiveZoomLayoutEnabled,
    lodStructureKey,
    rawDoc.nodes,
    rawDoc.rootIds,
    rawDoc.settings.branchThickness,
    rawDoc.settings.viewMode,
    rawDoc.settings.organicness,
    rawDoc.settings.branchSteepness,
  ]);

  const targetAdaptiveOverridesRef = useRef(targetAdaptiveOverrides);
  targetAdaptiveOverridesRef.current = targetAdaptiveOverrides;
  const isGeometryDraggingRef = useRef(isGeometryDragging);
  isGeometryDraggingRef.current = isGeometryDragging;

  const displayedCoordsRef = useRef<Map<string, Point>>(new Map());
  const adaptiveAnimRafRef = useRef<number | null>(null);
  const prevAdaptiveKeyRef = useRef<string>(`${rawDoc.id}:${lodStructureKey}`);
  const [animatedAdaptiveOverrides, setAnimatedAdaptiveOverrides] = useState<
    Map<string, AdaptiveNodeGeometryOverride> | null
  >(null);

  const dragFreezeRef = useRef<{
    baseOverrides: Map<string, AdaptiveNodeGeometryOverride> | null;
    rawStartCoords: Map<string, Point>;
  } | null>(null);

  if (isGeometryDragging) {
    if (!dragFreezeRef.current) {
      const rawStartCoords = new Map<string, Point>();
      for (const [nid, n] of Object.entries(rawDoc.nodes)) {
        if (n) rawStartCoords.set(nid, { x: n.geometry.x, y: n.geometry.y });
      }
      dragFreezeRef.current = {
        baseOverrides: animatedAdaptiveOverrides ?? targetAdaptiveOverrides,
        rawStartCoords,
      };
    }
  } else if (dragFreezeRef.current) {
    dragFreezeRef.current = null;
  }

  useEffect(() => {
    const nextKey = `${rawDoc.id}:${lodStructureKey}`;
    if (prevAdaptiveKeyRef.current === nextKey) {
      return;
    }
    const prevDocId = prevAdaptiveKeyRef.current.split(':')[0];
    prevAdaptiveKeyRef.current = nextKey;

    if (adaptiveAnimRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(adaptiveAnimRafRef.current);
      adaptiveAnimRafRef.current = null;
    }

    const canAnimate =
      prevDocId === rawDoc.id &&
      !isGeometryDraggingRef.current &&
      displayedCoordsRef.current.size > 0 &&
      typeof window !== 'undefined' &&
      typeof window.requestAnimationFrame === 'function' &&
      !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) &&
      !(
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      );

    if (!canAnimate) {
      setAnimatedAdaptiveOverrides(null);
      return;
    }

    const startPositions = new Map(displayedCoordsRef.current);
    const visibleForAnim = semanticLodForLayoutRef.current.lodVisibleNodeIds;
    const durationMs = 360;
    const t0 = performance.now();

    const step = (now: number) => {
      const elapsed = Math.min(1, (now - t0) / durationMs);
      const ease = 1 - Math.pow(1 - elapsed, 3);
      if (elapsed >= 1) {
        adaptiveAnimRafRef.current = null;
        setAnimatedAdaptiveOverrides(null);
        return;
      }
      setAnimatedAdaptiveOverrides(
        interpolateAdaptiveCoords(
          editor.store.state.doc,
          visibleForAnim,
          startPositions,
          targetAdaptiveOverridesRef.current,
          ease,
        ),
      );
      adaptiveAnimRafRef.current = window.requestAnimationFrame(step);
    };

    setAnimatedAdaptiveOverrides(
      interpolateAdaptiveCoords(
        editor.store.state.doc,
        visibleForAnim,
        startPositions,
        targetAdaptiveOverridesRef.current,
        0,
      ),
    );
    adaptiveAnimRafRef.current = window.requestAnimationFrame(step);

    return () => {
      if (adaptiveAnimRafRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(adaptiveAnimRafRef.current);
        adaptiveAnimRafRef.current = null;
      }
    };
  }, [rawDoc.id, lodStructureKey, editor]);

  const effectiveAdaptiveOverrides = useMemo(() => {
    if (isGeometryDragging && dragFreezeRef.current) {
      const { baseOverrides, rawStartCoords } = dragFreezeRef.current;
      if (!baseOverrides) return null;
      const adjusted = new Map<string, AdaptiveNodeGeometryOverride>();
      for (const [nid, ov] of baseOverrides) {
        const startRaw = rawStartCoords.get(nid);
        const nowRaw = rawDoc.nodes[nid];
        if (startRaw && nowRaw) {
          const dx = nowRaw.geometry.x - startRaw.x;
          const dy = nowRaw.geometry.y - startRaw.y;
          adjusted.set(nid, {
            x: ov.x + dx,
            y: ov.y + dy,
            clearControlPoints: ov.clearControlPoints,
          });
        } else {
          adjusted.set(nid, ov);
        }
      }
      return adjusted;
    }
    return animatedAdaptiveOverrides ?? targetAdaptiveOverrides;
  }, [isGeometryDragging, animatedAdaptiveOverrides, targetAdaptiveOverrides, rawDoc.nodes]);

  // Сохраняем ссылочную идентичность `adaptiveNodes` и `worldDoc` при любом паннинге/зуме
  const adaptiveNodes = useMemo(
    () => applyAdaptiveCoordsToNodes(rawDoc.nodes, effectiveAdaptiveOverrides),
    [rawDoc.nodes, effectiveAdaptiveOverrides],
  );

  const worldDoc = useMemo<MapDocument>(
    () => ({
      ...rawDoc,
      nodes: adaptiveNodes,
    }),
    [
      rawDoc.id,
      rawDoc.schemaVersion,
      rawDoc.meta,
      rawDoc.rootIds,
      adaptiveNodes,
      rawDoc.relationships,
      rawDoc.boundaries,
      rawDoc.settings,
      rawDoc.assets,
      rawDoc.pluginData,
    ],
  );

  const doc = useMemo(
    () => (adaptiveNodes === rawDoc.nodes ? rawDoc : { ...rawDoc, nodes: adaptiveNodes }),
    [rawDoc, adaptiveNodes],
  );

  const displayDocRef = useRef<MapDocument>(doc);
  displayDocRef.current = doc;

  {
    const nextMap = new Map<string, Point>();
    for (const nid of semanticLod.lodVisibleNodeIds) {
      const n = doc.nodes[nid];
      if (n) nextMap.set(nid, { x: n.geometry.x, y: n.geometry.y });
    }
    displayedCoordsRef.current = nextMap;
  }
  const [editingDraft, setEditingDraft] = useState<{ nodeId: string; text: string } | null>(null);
  const [relEditText, setRelEditText] = useState('');
  const relInputRef = useRef<HTMLTextAreaElement | null>(null);
  const relEditHandledRef = useRef(false);
  const hoverClearTimerRef = useRef<number | null>(null);
  const gizmoHoveredNodeRef = useRef<string | null>(null);
  const [altKeyHeld, setAltKeyHeld] = useState(false);
  const altKeyHeldRef = useRef(false);
  const [altHoveredJunctionId, setAltHoveredJunctionId] = useState<string | null>(null);

  useEffect(() => {
    const syncAlt = (e: KeyboardEvent) => {
      const next = e.type === 'keydown' ? e.altKey || e.key === 'Alt' : e.altKey && e.key !== 'Alt';
      altKeyHeldRef.current = next;
      setAltKeyHeld((prev) => (prev === next ? prev : next));
      if (!next) {
        setAltHoveredJunctionId(null);
      }
    };
    const clearAlt = () => {
      if (altKeyHeldRef.current) {
        altKeyHeldRef.current = false;
        setAltKeyHeld(false);
        setAltHoveredJunctionId(null);
      }
    };
    window.addEventListener('keydown', syncAlt);
    window.addEventListener('keyup', syncAlt);
    window.addEventListener('blur', clearAlt);
    return () => {
      window.removeEventListener('keydown', syncAlt);
      window.removeEventListener('keyup', syncAlt);
      window.removeEventListener('blur', clearAlt);
    };
  }, []);

  const clearPendingHoverTimer = useCallback(() => {
    if (hoverClearTimerRef.current !== null) {
      window.clearTimeout(hoverClearTimerRef.current);
      hoverClearTimerRef.current = null;
    }
  }, []);

  const enterNodeHover = useCallback(
    (nodeId: string) => {
      if (altKeyHeldRef.current) {
        return;
      }
      clearPendingHoverTimer();
      if (editor.store.state.hoveredNodeId !== nodeId) {
        editor.setHoveredNode(nodeId);
      }
    },
    [clearPendingHoverTimer, editor],
  );

  const scheduleLeaveNodeHover = useCallback(
    (nodeId: string, delayMs = 220) => {
      clearPendingHoverTimer();
      hoverClearTimerRef.current = window.setTimeout(() => {
        hoverClearTimerRef.current = null;
        if (gizmoHoveredNodeRef.current === nodeId) {
          return;
        }
        if (editor.store.state.hoveredNodeId === nodeId) {
          editor.setHoveredNode(null);
        }
      }, delayMs);
    },
    [clearPendingHoverTimer, editor],
  );

  const handleGizmoHoverChange = useCallback(
    (nodeId: string, hovered: boolean) => {
      if (hovered) {
        gizmoHoveredNodeRef.current = nodeId;
        clearPendingHoverTimer();
        if (editor.store.state.hoveredNodeId !== nodeId) {
          editor.setHoveredNode(nodeId);
        }
      } else {
        if (gizmoHoveredNodeRef.current === nodeId) {
          gizmoHoveredNodeRef.current = null;
        }
        scheduleLeaveNodeHover(nodeId, 160);
      }
    },
    [clearPendingHoverTimer, editor, scheduleLeaveNodeHover],
  );

  useEffect(() => {
    return () => {
      clearPendingHoverTimer();
      gizmoHoveredNodeRef.current = null;
    };
  }, [clearPendingHoverTimer]);

  useEffect(() => {
    if (!editingNodeId) {
      setEditingDraft(null);
    }
  }, [editingNodeId]);

  const handleInlineDraftChange = useCallback(
    (nodeId: string, text: string) => {
      editor.setEditingNodeDraft(nodeId, text);
      setEditingDraft((prev) =>
        prev && prev.nodeId === nodeId && prev.text === text ? prev : { nodeId, text },
      );
    },
    [editor],
  );

  const selectedSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);
  const selectedRelSet = useMemo(() => new Set(selectedRelIds), [selectedRelIds]);
  const isMultiNodeSelection = selectedNodeIds.length > 1;
  // Запоминаем создание на время ввода. После подтверждения показываем пульт до смены выделения.
  const [createdSelectionId, setCreatedSelectionId] = useState<string | null>(null);
  const freshTreeId =
    freshlyCreatedNodeId &&
    freshlyCreatedNodeId === editingNodeId &&
    !isFreeRootNode(doc, freshlyCreatedNodeId)
      ? freshlyCreatedNodeId
      : null;
  useEffect(() => {
    if (editingNodeId || isMultiNodeSelection || selectedNodeId !== createdSelectionId) {
      setCreatedSelectionId(freshTreeId);
    }
  }, [freshTreeId, editingNodeId, selectedNodeId, createdSelectionId, isMultiNodeSelection]);

  // Закрываем попап «•••» и снимаем выбор с чужой картинки при смене активного узла
  useEffect(() => {
    if (popupNodeId && (popupNodeId !== selectedNodeId || isMultiNodeSelection)) {
      setPopupNodeId(null);
    }
    if (selectedImageRef && (selectedImageRef.nodeId !== selectedNodeId || isMultiNodeSelection)) {
      setSelectedImageRef(null);
    }
  }, [selectedNodeId, isMultiNodeSelection, popupNodeId, selectedImageRef]);

  useEffect(() => {
    if (editingNodeId || editingRelId) {
      setPopupNodeId(null);
    }
  }, [editingNodeId, editingRelId]);

  useEffect(() => {
    if (!editingRelId) return;
    relEditHandledRef.current = false;
    const rel = editor.store.state.doc.relationships?.find((r) => r.id === editingRelId);
    setRelEditText(rel?.label ?? '');
    const timer = window.setTimeout(() => {
      relInputRef.current?.focus();
      relInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editingRelId, editor]);

  // Отмена режима проведения связи, Quick Look или меню «•••» по Escape
  useEffect(() => {
    if (!connectingSourceId && !quickLookNodeId && !popupNodeId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (quickLookNodeId) {
          e.preventDefault();
          e.stopPropagation();
          setQuickLookNodeId(null);
        } else if (popupNodeId) {
          e.preventDefault();
          e.stopPropagation();
          setPopupNodeId(null);
        } else if (connectingSourceId) {
          setConnectingSourceId(null);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [connectingSourceId, quickLookNodeId, popupNodeId]);

  useEffect(() => {
    if (forceCapturePanMode) {
      cancelEmptySpaceHold();
    }
  }, [forceCapturePanMode, cancelEmptySpaceHold]);

  const clientToWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = svgRef.current?.getBoundingClientRect();
      const localX = clientX - (rect?.left ?? 0);
      const localY = clientY - (rect?.top ?? 0);
      const vp = liveCameraRef.current.active
        ? liveCameraRef.current
        : editor.store.state.doc.viewport;
      return {
        x: (localX - vp.x) / vp.zoom,
        y: (localY - vp.y) / vp.zoom,
      };
    },
    [editor],
  );

  const applyLiveCameraToDom = useCallback(
    (x: number, y: number, zoomVal: number) => {
      const gEl = worldGroupRef.current;
      if (gEl) {
        gEl.setAttribute('transform', `translate(${x}, ${y}) scale(${zoomVal})`);
        if (gEl.style.willChange !== 'transform') {
          gEl.style.willChange = 'transform';
        }
      }
      const patEl = gridPatternRef.current;
      if (patEl) {
        const step = appSettingsStore.state.gridStep * zoomVal;
        if (step > 0.5) {
          const ox = ((x % step) + step) % step;
          const oy = ((y % step) + step) % step;
          patEl.setAttribute('width', String(step));
          patEl.setAttribute('height', String(step));
          patEl.setAttribute('x', String(ox));
          patEl.setAttribute('y', String(oy));
          if (gridLinesPathRef.current) {
            gridLinesPathRef.current.setAttribute('d', `M ${step} 0 L 0 0 0 ${step}`);
          }
        }
      }
      emitLiveCameraPreview(editor, { x, y, zoom: zoomVal });
    },
    [editor],
  );

  const scheduleLiveCameraRaf = useCallback(() => {
    const cam = liveCameraRef.current;
    if (cam.rafId !== null) return;
    if (typeof window.requestAnimationFrame === 'function') {
      cam.rafId = window.requestAnimationFrame(() => {
        cam.rafId = null;
        if (cam.active) {
          applyLiveCameraToDom(cam.x, cam.y, cam.zoom);
        }
      });
    } else if (cam.active) {
      applyLiveCameraToDom(cam.x, cam.y, cam.zoom);
    }
  }, [applyLiveCameraToDom]);

  const flushLiveCameraToStore = useCallback(() => {
    const cam = liveCameraRef.current;
    if (cam.rafId !== null) {
      window.cancelAnimationFrame(cam.rafId);
      cam.rafId = null;
    }
    if (cam.settleTimerId !== null) {
      window.clearTimeout(cam.settleTimerId);
      cam.settleTimerId = null;
    }
    if (worldGroupRef.current && worldGroupRef.current.style.willChange === 'transform') {
      worldGroupRef.current.style.willChange = '';
    }
    if (!cam.active) return;
    const finalVp = { x: cam.x, y: cam.y, zoom: cam.zoom };
    cam.active = false;
    editor.setViewport(finalVp);
  }, [editor]);

  const scheduleCoalescedWheelZoom = useCallback(
    (zoomFactor: number, localX: number, localY: number) => {
      if (zoomFactor === 1) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const cam = liveCameraRef.current;
      const isBurst = cam.active || now - cam.lastWheelTs <= 170;
      cam.lastWheelTs = now;

      // Одиночный тик колеса (или юнит-тест): синхронный коммит сразу
      if (!isBurst) {
        editor.zoomAtScreenPoint(zoomFactor, localX, localY);
        return;
      }

      // Непрерывная серия зума/пинча: 60–120 FPS прямой DOM-глайд без ререндеров React
      if (!cam.active) {
        const cur = editor.store.state.doc.viewport;
        cam.x = cur.x;
        cam.y = cur.y;
        cam.zoom = cur.zoom;
        cam.active = true;
      }
      const nextZoom = Math.max(0.12, Math.min(4, cam.zoom * zoomFactor));
      const worldX = (localX - cam.x) / cam.zoom;
      const worldY = (localY - cam.y) / cam.zoom;
      cam.x = localX - worldX * nextZoom;
      cam.y = localY - worldY * nextZoom;
      cam.zoom = nextZoom;

      scheduleLiveCameraRaf();

      if (cam.settleTimerId !== null) {
        window.clearTimeout(cam.settleTimerId);
      }
      cam.settleTimerId = window.setTimeout(() => {
        cam.settleTimerId = null;
        flushLiveCameraToStore();
      }, 150);
    },
    [editor, scheduleLiveCameraRaf, flushLiveCameraToStore],
  );

  const flushCoalescedPan = flushLiveCameraToStore;

  const scheduleCoalescedPan = useCallback(
    (dx: number, dy: number, immediateFirst = false) => {
      if (dx === 0 && dy === 0) return;
      const cam = liveCameraRef.current;
      if (immediateFirst && !cam.active) {
        editor.panBy(dx, dy);
        return;
      }
      if (!cam.active) {
        const cur = editor.store.state.doc.viewport;
        cam.x = cur.x;
        cam.y = cur.y;
        cam.zoom = cur.zoom;
        cam.active = true;
      }
      cam.x += dx;
      cam.y += dy;
      scheduleLiveCameraRaf();
    },
    [editor, scheduleLiveCameraRaf],
  );

  const flushCoalescedNodeMove = useCallback(() => {
    const pending = pendingNodeMoveRef.current;
    if (pending.rafId !== null) {
      window.cancelAnimationFrame(pending.rafId);
      pending.rafId = null;
    }
    if (pending.nodeIds && (Math.abs(pending.dx) > 1e-6 || Math.abs(pending.dy) > 1e-6)) {
      const nodeIds = pending.nodeIds;
      const dx = pending.dx;
      const dy = pending.dy;
      pending.nodeIds = null;
      pending.dx = 0;
      pending.dy = 0;
      editor.moveNodesBy(nodeIds, dx, dy, true);
    } else {
      pending.nodeIds = null;
      pending.dx = 0;
      pending.dy = 0;
    }
  }, [editor]);

  const scheduleCoalescedNodeMove = useCallback(
    (nodeIds: string[], dx: number, dy: number, isFirstMove = false) => {
      if (Math.abs(dx) <= 1e-6 && Math.abs(dy) <= 1e-6) return;
      if (isFirstMove || typeof window.requestAnimationFrame !== 'function') {
        editor.moveNodesBy(nodeIds, dx, dy, true);
        return;
      }
      // Строго vsync-выровненное накопление: ровно 1 апдейт стора на кадр дисплея (без beat aliasing)
      const pending = pendingNodeMoveRef.current;
      pending.nodeIds = nodeIds;
      pending.dx += dx;
      pending.dy += dy;
      if (pending.rafId === null) {
        pending.rafId = window.requestAnimationFrame(() => {
          pending.rafId = null;
          if (pending.nodeIds && (Math.abs(pending.dx) > 1e-6 || Math.abs(pending.dy) > 1e-6)) {
            const ids = pending.nodeIds;
            const accDx = pending.dx;
            const accDy = pending.dy;
            pending.nodeIds = null;
            pending.dx = 0;
            pending.dy = 0;
            editor.moveNodesBy(ids, accDx, accDy, true);
          } else {
            pending.nodeIds = null;
            pending.dx = 0;
            pending.dy = 0;
          }
        });
      }
    },
    [editor],
  );

  useEffect(() => {
    return () => {
      const cam = liveCameraRef.current;
      if (cam.settleTimerId !== null) window.clearTimeout(cam.settleTimerId);
      if (cam.rafId !== null) window.cancelAnimationFrame(cam.rafId);
      if (pendingNodeMoveRef.current.rafId !== null) {
        window.cancelAnimationFrame(pendingNodeMoveRef.current.rafId);
      }
    };
  }, []);

  const createStickyNoteAtWorldPoint = useCallback(
    (
      worldPoint: Point,
      mouseEvent?: React.MouseEvent<SVGSVGElement>,
      bypassDedup = false,
    ) => {
      const now = Date.now();
      if (!bypassDedup && now - lastEmptyDoubleCreateTsRef.current < 80) {
        return;
      }
      lastEmptyDoubleCreateTsRef.current = now;
      cancelEmptySpaceHold();
      setCreatePadState(null);

      const curDoc = editor.store.state.doc;
      const curIsDark =
        isDarkThemeId(curDoc.settings.themeId) ||
        isDarkBackgroundColor(curDoc.settings.backgroundColor);

      const syntheticEvent =
        mouseEvent ??
        ({
          altKey: false,
          shiftKey: false,
          ctrlKey: false,
          metaKey: false,
          stopPropagation: () => {},
          preventDefault: () => {},
        } as unknown as React.MouseEvent<SVGSVGElement>);

      for (const ov of canvasOverlays) {
        const handled = ov.onCanvasBackgroundDoubleClick?.({
          doc: curDoc,
          editor,
          isDark: curIsDark,
          worldPoint,
          event: syntheticEvent,
          onOpenAttachedFiles,
          onOpenInspectorTab,
        });
        if (handled) {
          return;
        }
      }

      editor.addFreeNode({
        position: worldPoint,
        presentation: 'sticky-note',
        startEdit: true,
      });
    },
    [cancelEmptySpaceHold, canvasOverlays, editor, onOpenAttachedFiles, onOpenInspectorTab],
  );

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (shouldAllowBrowserPinchZoomOut(e)) {
        return;
      }
      cancelEmptySpaceHold();
      setCreatePadState(null);
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;

      // Ручной зум отключает режим следования за чужой камерой
      collabSession?.onManualViewportInteraction();

      const zoomFactor = computeWheelZoomFactor(e, appSettingsStore.state.zoomSensitivity);
      if (zoomFactor !== 1) {
        scheduleCoalescedWheelZoom(zoomFactor, localX, localY);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [cancelEmptySpaceHold, scheduleCoalescedWheelZoom, collabSession]);

  multiFingerCallbacksRef.current = {
    onGestureInterrupt: () => {
      cancelEmptySpaceHold();
      setCreatePadState(null);
      setPopupNodeId(null);
      flushLiveCameraToStore();
      flushCoalescedNodeMove();
      if (editor.store.state.activeTransaction) {
        editor.cancelTransaction();
      }
      setDragState((prev) => (prev && prev.type !== 'threeFingerPan' ? null : prev));
    },
    onGestureEnd: () => {
      flushLiveCameraToStore();
    },
    onZoomAtLocalPoint: (zoomFactor, localX, localY) => {
      collabSession?.onManualViewportInteraction();
      scheduleCoalescedWheelZoom(zoomFactor, localX, localY);
    },
    onPanBy: (dx, dy) => {
      collabSession?.onManualViewportInteraction();
      scheduleCoalescedPan(dx, dy);
    },
    onThreeFingerPanStateChange: (active, centroid) => {
      if (active) {
        setDragState({
          type: 'threeFingerPan',
          lastCentroidX: centroid?.x ?? 0,
          lastCentroidY: centroid?.y ?? 0,
        });
      } else {
        setDragState((prev) => (prev?.type === 'threeFingerPan' ? null : prev));
      }
    },
  };

  // Масштабирование двумя пальцами (Touch / Pointer / Safari Gesture) и панорамирование тремя пальцами
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ctrl = attachCanvasMultiFingerGestures(el, multiFingerCallbacksRef);
    multiFingerControllerRef.current = ctrl;
    return () => {
      ctrl.detach();
      if (multiFingerControllerRef.current === ctrl) {
        multiFingerControllerRef.current = null;
      }
    };
  }, []);

  const isDraggingActive = dragState !== null;

  useEffect(() => {
    if (!isDraggingActive) return;

    const commitDragState = (next: DragState | null) => {
      setDragState(next);
    };

    const onPointerMove = (e: PointerEvent) => {
      const dragState = dragStateRef.current;
      if (!dragState) return;
      if (
        dragState.type === 'threeFingerPan' ||
        multiFingerControllerRef.current?.isMultiFingerActive()
      ) {
        return;
      }

      if (dragState.type === 'pan') {
        const dx = e.clientX - dragState.lastClientX;
        const dy = e.clientY - dragState.lastClientY;
        dragStateRef.current = {
          ...dragState,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
        };
        scheduleCoalescedPan(dx, dy);
        return;
      }

      if (dragState.type === 'bgPan') {
        const screenDist = Math.hypot(
          e.clientX - dragState.startClientX,
          e.clientY - dragState.startClientY,
        );
        if (emptySpaceHoldRef.current && screenDist > EMPTY_SPACE_HOLD_DRIFT_PX) {
          cancelEmptySpaceHold();
        }
        if (!dragState.moved && screenDist < 3) {
          return;
        }
        if (screenDist > EMPTY_SPACE_HOLD_DRIFT_PX) {
          cancelEmptySpaceHold();
        }
        const refX = dragState.moved ? dragState.lastClientX : dragState.startClientX;
        const refY = dragState.moved ? dragState.lastClientY : dragState.startClientY;
        const dx = e.clientX - refX;
        const dy = e.clientY - refY;
        const nextBgPan: DragState = {
          ...dragState,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          moved: true,
        };
        if (!dragState.moved) {
          commitDragState(nextBgPan);
        } else {
          dragStateRef.current = nextBgPan;
        }
        if (dx !== 0 || dy !== 0) {
          collabSession?.onManualViewportInteraction();
          scheduleCoalescedPan(dx, dy, !dragState.moved);
        }
        return;
      }

      const world = clientToWorld(e.clientX, e.clientY);

      if (dragState.type === 'marquee') {
        const screenDist = Math.hypot(
          e.clientX - dragState.startClientX,
          e.clientY - dragState.startClientY,
        );
        if (emptySpaceHoldRef.current && screenDist > EMPTY_SPACE_HOLD_DRIFT_PX) {
          cancelEmptySpaceHold();
        }
        if (!dragState.moved && screenDist < 3) {
          return;
        }
        if (screenDist > EMPTY_SPACE_HOLD_DRIFT_PX) {
          cancelEmptySpaceHold();
        }
        const worldRect = normalizeWorldRect(dragState.startWorld, world);
        const curDoc = displayDocRef.current;
        const hits = findCanvasObjectsInRect(curDoc, worldRect, lodVisibleIdsRef.current);
        const nextNodeIds = combineMarqueeIds(dragState.baseNodeIds, hits.nodeIds, dragState.mode);
        const nextRelIds = combineMarqueeIds(dragState.baseRelIds, hits.relIds, dragState.mode);
        editor.setSelectedObjects({ nodeIds: nextNodeIds, relIds: nextRelIds });
        for (const ov of canvasOverlays) {
          ov.onCanvasMarqueeSelect?.({
            doc: curDoc,
            editor,
            worldRect,
            mode: dragState.mode,
            phase: 'move',
          });
        }
        commitDragState({
          ...dragState,
          currentClientX: e.clientX,
          currentClientY: e.clientY,
          currentWorld: world,
          moved: true,
        });
        return;
      }

      if (dragState.type === 'moveNode') {
        const screenDist = Math.hypot(
          e.clientX - dragState.startClientX,
          e.clientY - dragState.startClientY,
        );
        if (!dragState.moved && screenDist < 4) {
          if (e.altKey !== dragState.altPressed) {
            commitDragState({ ...dragState, altPressed: e.altKey });
          }
          return;
        }
        if (!dragState.moved) {
          setPopupNodeId(null);
          if (!dragState.shiftCloneFree) {
            editor.beginTransaction(
              dragState.isPureFreeRootDrag
                ? dragState.dragNodeIds.length > 1
                  ? 'Перемещение свободных узлов'
                  : 'Перемещение свободного узла'
                : dragState.dragNodeIds.length > 1
                  ? 'Перемещение выделенных веток'
                  : 'Перемещение ветки',
            );
          }
        }
        if (!dragState.shiftCloneFree) {
          const dx = world.x - dragState.lastWorld.x;
          const dy = world.y - dragState.lastWorld.y;
          scheduleCoalescedNodeMove(dragState.dragNodeIds, dx, dy, !dragState.moved);
        }

        const needAltDrop = e.altKey && !dragState.isPureFreeRootDrag;
        const needFreeDrop = dragState.isPureFreeRootDrag;
        const needCentralDrop = Boolean(dragState.centralRootDragId && !e.altKey);
        let hitNodeId: string | null = null;
        let freeDropTargetId: string | null = null;
        let centralDropTargetId: string | null = null;

        if (needAltDrop || needFreeDrop || needCentralDrop) {
          const curDoc = editor.store.state.doc;
          const forbidden = computeMoveNodeForbiddenIds(curDoc, dragState.dragNodeIds);
          if (needAltDrop) {
            hitNodeId = findCanvasDropTargetNodeId(curDoc, world, {
              excludedIds: forbidden,
            });
          }
          if (needFreeDrop) {
            freeDropTargetId = findCanvasDropTargetNodeId(curDoc, world, {
              excludedIds: forbidden,
              onlyTreeNodes: true,
              captureRadius: 34,
            });
          }
          if (needCentralDrop) {
            const rawCentralDropTargetId = findCanvasDropTargetNodeId(curDoc, world, {
              excludedIds: forbidden,
              onlyTreeNodes: true,
              captureRadius: 34,
            });
            centralDropTargetId =
              rawCentralDropTargetId && !curDoc.nodes[rawCentralDropTargetId]?.locked
                ? rawCentralDropTargetId
                : null;
          }
        }

        const nextMoveDrag: DragState = {
          ...dragState,
          lastWorld: world,
          moved: true,
          altPressed: e.altKey,
          hitNodeId,
          freeDropTargetId,
          centralDropTargetId,
        };
        const visualDragStateChanged =
          !dragState.moved ||
          dragState.shiftCloneFree ||
          needAltDrop ||
          dragState.altPressed !== e.altKey ||
          dragState.hitNodeId !== hitNodeId ||
          dragState.freeDropTargetId !== freeDropTargetId ||
          dragState.centralDropTargetId !== centralDropTargetId;

        if (visualDragStateChanged) {
          commitDragState(nextMoveDrag);
        } else {
          dragStateRef.current = nextMoveDrag;
        }
        return;
      }

      if (dragState.type === 'controlPoint') {
        editor.updateControlPoint(dragState.nodeId, dragState.pointIndex, world, true);
        return;
      }

      if (dragState.type === 'createBranch') {
        const curDoc = editor.store.state.doc;
        const screenDist = Math.hypot(
          e.clientX - dragState.startClientX,
          e.clientY - dragState.startClientY,
        );
        const hitFreeNodeId =
          screenDist >= 10
            ? findCanvasDropTargetNodeId(curDoc, world, {
                excludedIds: computeMoveNodeForbiddenIds(curDoc, [dragState.parentId]),
                onlyFreeRootNodes: true,
                captureRadius: 38,
              })
            : null;
        commitDragState({
          ...dragState,
          currentWorld: world,
          hitFreeNodeId,
        });
        return;
      }

      if (dragState.type === 'resizeNode') {
        const vx = world.x - dragState.centerWorld.x;
        const vy = world.y - dragState.centerWorld.y;
        const cos = Math.cos(dragState.rotationRad);
        const sin = Math.sin(dragState.rotationRad);
        const lx = vx * cos + vy * sin;
        const ly = -vx * sin + vy * cos;
        const proportional = dragState.proportionalByDefault ? !e.shiftKey : e.shiftKey;

        if (proportional) {
          const d0x = dragState.cornerSignX * (dragState.initialWidth / 2);
          const d0y = dragState.cornerSignY * (dragState.initialHeight / 2);
          const rawScale = (lx * d0x + ly * d0y) / Math.max(1, dragState.startDiagProj);
          const minScale = 44 / Math.max(1, Math.min(dragState.initialWidth, dragState.initialHeight));
          const maxScale =
            1400 / Math.max(1, Math.max(dragState.initialWidth, dragState.initialHeight));
          const clampedScale = Math.max(minScale, Math.min(maxScale, rawScale));
          editor.resizeNode(
            dragState.nodeId,
            dragState.initialWidth * clampedScale,
            dragState.initialHeight * clampedScale,
            true,
          );
        } else {
          editor.resizeNode(dragState.nodeId, Math.abs(lx) * 2, Math.abs(ly) * 2, true);
        }
        return;
      }

      if (dragState.type === 'rotateNode') {
        const curDeg =
          (Math.atan2(world.y - dragState.centerWorld.y, world.x - dragState.centerWorld.x) *
            180) /
          Math.PI;
        let nextRot = dragState.initialRotation + (curDeg - dragState.startPointerDeg);
        nextRot = ((((nextRot + 180) % 360) + 360) % 360) - 180;
        if (e.shiftKey) {
          nextRot = Math.round(nextRot / 15) * 15;
        } else if (Math.abs(nextRot) < 1.8) {
          nextRot = 0;
        }
        editor.setNodeRotation(dragState.nodeId, nextRot, true);
        return;
      }

      if (dragState.type === 'moveBranchImage') {
        const screenDist = Math.hypot(
          e.clientX - dragState.startClientX,
          e.clientY - dragState.startClientY,
        );
        if (!dragState.moved && screenDist < 3) {
          return;
        }
        if (!dragState.moved) {
          setPopupNodeId(null);
          editor.beginTransaction('Перемещение изображения');
          commitDragState({ ...dragState, moved: true });
        }
        editor.updateBranchImage(
          dragState.nodeId,
          dragState.imageId,
          {
            offsetX: dragState.initialOffsetX + (world.x - dragState.startWorld.x),
            offsetY: dragState.initialOffsetY + (world.y - dragState.startWorld.y),
          },
          true,
        );
        return;
      }

      if (dragState.type === 'resizeBranchImage') {
        const vx = world.x - dragState.centerWorld.x;
        const vy = world.y - dragState.centerWorld.y;
        const cos = Math.cos(dragState.rotationRad);
        const sin = Math.sin(dragState.rotationRad);
        const lx = vx * cos + vy * sin;
        const ly = -vx * sin + vy * cos;

        if (e.shiftKey) {
          editor.updateBranchImage(
            dragState.nodeId,
            dragState.imageId,
            {
              width: Math.max(36, Math.min(1200, Math.abs(lx) * 2)),
              height: Math.max(36, Math.min(1200, Math.abs(ly) * 2)),
            },
            true,
          );
        } else {
          const d0x = dragState.cornerSignX * (dragState.initialWidth / 2);
          const d0y = dragState.cornerSignY * (dragState.initialHeight / 2);
          const rawScale = (lx * d0x + ly * d0y) / Math.max(1, dragState.startDiagProj);
          const minScale = 36 / Math.max(1, Math.min(dragState.initialWidth, dragState.initialHeight));
          const maxScale =
            1200 / Math.max(1, Math.max(dragState.initialWidth, dragState.initialHeight));
          const clampedScale = Math.max(minScale, Math.min(maxScale, rawScale));
          editor.updateBranchImage(
            dragState.nodeId,
            dragState.imageId,
            {
              width: dragState.initialWidth * clampedScale,
              height: dragState.initialHeight * clampedScale,
            },
            true,
          );
        }
        return;
      }

      if (dragState.type === 'rotateBranchImage') {
        const curDeg =
          (Math.atan2(world.y - dragState.centerWorld.y, world.x - dragState.centerWorld.x) *
            180) /
          Math.PI;
        let nextRot = dragState.initialRotation + (curDeg - dragState.startPointerDeg);
        nextRot = ((((nextRot + 180) % 360) + 360) % 360) - 180;
        if (e.shiftKey) {
          nextRot = Math.round(nextRot / 15) * 15;
        } else if (Math.abs(nextRot) < 1.8) {
          nextRot = 0;
        }
        editor.updateBranchImage(
          dragState.nodeId,
          dragState.imageId,
          { rotation: nextRot },
          true,
        );
        return;
      }

      if (dragState.type === 'bendRelationship') {
        const curDoc = editor.store.state.doc;
        const rel = curDoc.relationships?.find((r) => r.id === dragState.relId);
        if (!rel) return;
        const src = curDoc.nodes[rel.sourceNodeId];
        const tgt = curDoc.nodes[rel.targetNodeId];
        if (!src || !tgt) return;
        const nextCurvature = projectPointToRelationshipCurvature(src, tgt, world);
        editor.updateRelationshipCurvature(dragState.relId, nextCurvature, true);
        return;
      }

      if (dragState.type === 'moveRelImage') {
        const screenDist = Math.hypot(
          e.clientX - dragState.startClientX,
          e.clientY - dragState.startClientY,
        );
        if (!dragState.moved && screenDist < 3) {
          return;
        }
        if (!dragState.moved) {
          setPopupNodeId(null);
          editor.beginTransaction('Перемещение изображения связи');
          commitDragState({ ...dragState, moved: true });
        }
        editor.updateRelationshipImage(
          dragState.relId,
          dragState.imageId,
          {
            offsetX: dragState.initialOffsetX + (world.x - dragState.startWorld.x),
            offsetY: dragState.initialOffsetY + (world.y - dragState.startWorld.y),
          },
          true,
        );
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      flushCoalescedPan();
      flushCoalescedNodeMove();
      const dragState = dragStateRef.current;
      if (!dragState) return;
      if (dragState.type === 'threeFingerPan') {
        if (!multiFingerControllerRef.current?.isMultiFingerActive()) {
          commitDragState(null);
        }
        return;
      }

      if (dragState.type === 'bgPan') {
        const wasStationaryTouchHoldCandidate =
          e.pointerType === 'touch' && emptySpaceHoldRef.current !== null && !dragState.moved;
        cancelEmptySpaceHold();

        if (!dragState.moved) {
          editor.selectNode(null);
          for (const ov of canvasOverlays) {
            ov.onCanvasBackgroundClearSelection?.();
          }
          if (wasStationaryTouchHoldCandidate) {
            const now = Date.now();
            const prevTap = lastTouchBgTapRef.current;
            if (
              prevTap &&
              now - prevTap.ts <= TOUCH_DOUBLE_TAP_MAX_DELAY_MS &&
              Math.hypot(e.clientX - prevTap.clientX, e.clientY - prevTap.clientY) <=
                TOUCH_DOUBLE_TAP_MAX_DIST_PX
            ) {
              lastTouchBgTapRef.current = null;
              setDragState(null);
              createStickyNoteAtWorldPoint(clientToWorld(e.clientX, e.clientY));
              return;
            }
            lastTouchBgTapRef.current = { ts: now, clientX: e.clientX, clientY: e.clientY };
          }
        }
        setDragState(null);
        return;
      }

      if (dragState.type === 'marquee') {
        const wasStationaryTouchHoldCandidate =
          e.pointerType === 'touch' && emptySpaceHoldRef.current !== null && !dragState.moved;
        cancelEmptySpaceHold();

        if (dragState.moved) {
          const endWorld = clientToWorld(e.clientX, e.clientY);
          const worldRect = normalizeWorldRect(dragState.startWorld, endWorld);
          const curDoc = editor.store.state.doc;
          const hits = findCanvasObjectsInRect(curDoc, worldRect, lodVisibleIdsRef.current);
          const nextNodeIds = combineMarqueeIds(
            dragState.baseNodeIds,
            hits.nodeIds,
            dragState.mode,
          );
          const nextRelIds = combineMarqueeIds(dragState.baseRelIds, hits.relIds, dragState.mode);
          editor.setSelectedObjects({ nodeIds: nextNodeIds, relIds: nextRelIds });
          for (const ov of canvasOverlays) {
            ov.onCanvasMarqueeSelect?.({
              doc: curDoc,
              editor,
              worldRect,
              mode: dragState.mode,
              phase: 'end',
            });
          }
        } else if (dragState.mode === 'replace') {
          editor.selectNode(null);
          for (const ov of canvasOverlays) {
            ov.onCanvasBackgroundClearSelection?.();
          }
          if (wasStationaryTouchHoldCandidate) {
            const now = Date.now();
            const prevTap = lastTouchBgTapRef.current;
            if (
              prevTap &&
              now - prevTap.ts <= TOUCH_DOUBLE_TAP_MAX_DELAY_MS &&
              Math.hypot(e.clientX - prevTap.clientX, e.clientY - prevTap.clientY) <=
                TOUCH_DOUBLE_TAP_MAX_DIST_PX
            ) {
              lastTouchBgTapRef.current = null;
              setDragState(null);
              createStickyNoteAtWorldPoint(clientToWorld(e.clientX, e.clientY));
              return;
            }
            lastTouchBgTapRef.current = { ts: now, clientX: e.clientX, clientY: e.clientY };
          }
        }
        setDragState(null);
        return;
      }

      if (dragState.type === 'moveNode') {
        if (dragState.moved) {
          const curDoc = editor.store.state.doc;
          const endWorld = clientToWorld(e.clientX, e.clientY);

          if (dragState.isPureFreeRootDrag && dragState.freeRootDragIds.length > 0) {
            const finalClone = dragState.shiftCloneFree || e.shiftKey;
            const forbidden = computeMoveNodeForbiddenIds(curDoc, dragState.dragNodeIds);
            const finalFreeTargetId = findCanvasDropTargetNodeId(curDoc, endWorld, {
              excludedIds: forbidden,
              onlyTreeNodes: true,
              captureRadius: 34,
            });

            if (finalClone) {
              if (!dragState.shiftCloneFree) {
                editor.cancelTransaction();
              }
              if (finalFreeTargetId) {
                editor.attachFreeNodesToParent(dragState.freeRootDragIds, finalFreeTargetId, {
                  clone: true,
                  keepWorldPosition: false,
                });
              } else {
                editor.cloneFreeNodesByOffset(
                  dragState.freeRootDragIds,
                  endWorld.x - dragState.startWorld.x,
                  endWorld.y - dragState.startWorld.y,
                );
              }
            } else {
              let committedLabel: string | undefined;
              if (finalFreeTargetId) {
                const attachedIds = editor.attachFreeNodesToParent(
                  dragState.freeRootDragIds,
                  finalFreeTargetId,
                  {
                    clone: false,
                    keepWorldPosition: true,
                    inTransaction: true,
                  },
                );
                if (attachedIds.length > 0) {
                  committedLabel =
                    attachedIds.length > 1
                      ? 'Присоединение свободных узлов к ветке'
                      : 'Присоединение свободного узла к ветке';
                }
              }
              editor.commitTransaction(committedLabel);
            }
          } else if (dragState.centralRootDragId && !e.altKey) {
            const forbidden = computeMoveNodeForbiddenIds(curDoc, dragState.dragNodeIds);
            const rawCentralTargetId = findCanvasDropTargetNodeId(curDoc, endWorld, {
              excludedIds: forbidden,
              onlyTreeNodes: true,
              captureRadius: 34,
            });
            const finalCentralTargetId =
              rawCentralTargetId && !curDoc.nodes[rawCentralTargetId]?.locked
                ? rawCentralTargetId
                : null;
            if (finalCentralTargetId) {
              editor.cancelTransaction();
              setPendingCentralDrop({
                sourceCentralId: dragState.centralRootDragId,
                targetNodeId: finalCentralTargetId,
              });
              setDragState(null);
              return;
            }
            editor.commitTransaction();
          } else {
            let committedLabel: string | undefined;
            if (e.altKey) {
              const detachableTopIds = getDetachableTopBranchIds(curDoc, dragState.dragNodeIds);
              if (detachableTopIds.length > 0) {
                const finalHitId = findCanvasDropTargetNodeId(curDoc, endWorld, {
                  excludedIds: computeMoveNodeForbiddenIds(curDoc, dragState.dragNodeIds),
                });

                if (finalHitId && curDoc.nodes[finalHitId] && !curDoc.nodes[finalHitId]!.locked) {
                  const relinkIds = detachableTopIds.filter(
                    (id) => curDoc.nodes[id]?.parentId !== finalHitId,
                  );
                  if (relinkIds.length > 0) {
                    const movedCount = editor.reparentNodes(relinkIds, finalHitId, {
                      inTransaction: true,
                      arrangeOnCanvas: true,
                      dropWorld: endWorld,
                    });
                    if (movedCount > 0) {
                      committedLabel =
                        movedCount > 1
                          ? 'Перепривязка веток к новому родителю'
                          : 'Перепривязка ветки к новому родителю';
                    }
                  }
                } else if (finalHitId === null) {
                  const detachedIds = editor.detachNodesToFreeSpace(detachableTopIds, {
                    preferStickyNoteForPlainText: true,
                    inTransaction: true,
                  });
                  if (detachedIds.length > 0) {
                    committedLabel =
                      detachedIds.length > 1
                        ? 'Отделение веток в свободные узлы'
                        : 'Отделение ветки в свободный узел';
                  }
                }
              }
            }
            editor.commitTransaction(committedLabel);
          }
        } else if (dragState.shiftCloneFree) {
          editor.toggleNodeSelection(dragState.nodeId);
        } else if (dragState.collapseToSingleOnUp) {
          editor.selectNode(dragState.nodeId);
        }
      } else if (dragState.type === 'moveBranchImage' || dragState.type === 'moveRelImage') {
        if (dragState.moved) {
          editor.commitTransaction();
        }
      } else if (
        dragState.type === 'controlPoint' ||
        dragState.type === 'resizeNode' ||
        dragState.type === 'rotateNode' ||
        dragState.type === 'resizeBranchImage' ||
        dragState.type === 'rotateBranchImage' ||
        dragState.type === 'bendRelationship'
      ) {
        editor.commitTransaction();
      } else if (dragState.type === 'createBranch') {
        const screenDist = Math.hypot(
          e.clientX - dragState.startClientX,
          e.clientY - dragState.startClientY,
        );
        if (screenDist < 10) {
          editor.addChildNode(dragState.parentId, dragState.kind);
        } else {
          const world = clientToWorld(e.clientX, e.clientY);
          const curDoc = editor.store.state.doc;
          const hitFreeId = findCanvasDropTargetNodeId(curDoc, world, {
            excludedIds: computeMoveNodeForbiddenIds(curDoc, [dragState.parentId]),
            onlyFreeRootNodes: true,
            captureRadius: 38,
          });
          if (hitFreeId) {
            editor.attachFreeNodesToParent([hitFreeId], dragState.parentId, {
              keepWorldPosition: true,
              strictInPlace: true,
            });
          } else {
            editor.addChildNode(dragState.parentId, dragState.kind, {
              position: world,
              startEdit: true,
            });
          }
        }
      }
      setDragState(null);
    };

    const onKeyChange = (e: KeyboardEvent) => {
      const dragState = dragStateRef.current;
      if (!dragState) return;
      if (dragState.type === 'bgPan') {
        if (e.key === 'Escape') {
          flushCoalescedPan();
          cancelEmptySpaceHold();
          commitDragState(null);
        }
        return;
      }

      if (dragState.type === 'marquee') {
        if (e.key === 'Escape') {
          e.preventDefault();
          editor.setSelectedObjects({
            nodeIds: dragState.baseNodeIds,
            relIds: dragState.baseRelIds,
          });
          commitDragState(null);
        }
        return;
      }
      if (dragState.type !== 'moveNode') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        flushCoalescedNodeMove();
        if (dragState.moved && !dragState.shiftCloneFree) {
          editor.cancelTransaction();
        }
        commitDragState(null);
        return;
      }
      if (e.key === 'Alt' && e.type === 'keydown') {
        e.preventDefault();
      }
      if (e.altKey !== dragState.altPressed) {
        const curDoc = editor.store.state.doc;
        const hitNodeId =
          e.altKey && dragState.moved && !dragState.isPureFreeRootDrag
            ? findCanvasDropTargetNodeId(curDoc, dragState.lastWorld, {
                excludedIds: computeMoveNodeForbiddenIds(curDoc, dragState.dragNodeIds),
              })
            : null;
        commitDragState({
          ...dragState,
          altPressed: e.altKey,
          hitNodeId,
        });
      }
    };

    const onPointerCancel = () => {
      flushCoalescedPan();
      flushCoalescedNodeMove();
      cancelEmptySpaceHold();
      commitDragState(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyChange);
    window.addEventListener('keyup', onKeyChange);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyChange);
      window.removeEventListener('keyup', onKeyChange);
    };
  }, [
    isDraggingActive,
    editor,
    canvasOverlays,
    cancelEmptySpaceHold,
    createStickyNoteAtWorldPoint,
    clientToWorld,
    collabSession,
    scheduleCoalescedPan,
    flushCoalescedPan,
    scheduleCoalescedNodeMove,
    flushCoalescedNodeMove,
  ]);

  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const toggleGroup = useCallback((id: string) => {
    setExpandedGroups((before) => {
      const next = new Set(before);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const groups = useMemo(() => {
    const result = new Map<string, readonly string[]>();
    for (const layer of canvasOverlays) {
      layer.nodeCompositions?.(doc).forEach((members, id) => result.set(id, members));
    }
    return result;
  }, [canvasOverlays, doc.nodes, doc.pluginData]);
  const hiddenGroups = useMemo(() => {
    if (!groups.size) return new Map<string, string>();
    return resolveCanvasFolds(
      groups,
      semanticLod.lodVisibleNodeIds,
      expandedGroups,
      editingNodeId ? [...selectedNodeIds, editingNodeId] : selectedNodeIds,
    );
  }, [groups, semanticLod.lodVisibleNodeIds, expandedGroups, selectedNodeIds, editingNodeId]);
  const visibleIds = useMemo(
    () =>
      hiddenGroups.size
        ? semanticLod.lodVisibleNodeIds.filter((id) => !hiddenGroups.has(id))
        : semanticLod.lodVisibleNodeIds,
    [hiddenGroups, semanticLod.lodVisibleNodeIds],
  );
  lodVisibleIdsRef.current = visibleIds;
  const visibleSet = useMemo(() => new Set(visibleIds), [visibleIds]);
  const canvasFolds = useMemo(
    () => ({
      hidden: hiddenGroups,
      expanded: expandedGroups,
      toggle: toggleGroup,
      visible: visibleSet,
    }),
    [hiddenGroups, expandedGroups, toggleGroup, visibleSet],
  );
  const collapsedHiddenFreeByHost = useMemo(
    () =>
      new Map(
        getCollapsedHiddenFreeNodesByHost(worldDoc).map((b) => [b.hostNodeId, b.hiddenCount]),
      ),
    [worldDoc],
  );

  const effectiveSteepness = worldDoc.settings.branchSteepness ?? appSettings.branchSteepness;

  const branchCurves = useMemo(
    () =>
      branchGeomCacheRef.current!.resolveCurves(
        worldDoc,
        visibleIds,
        visibleSet,
        effectiveSteepness,
      ),
    [
      worldDoc.nodes,
      worldDoc.settings.organicness,
      worldDoc.settings.viewMode,
      effectiveSteepness,
      visibleIds,
      visibleSet,
    ],
  );

  const organicTextGuides = useMemo(
    () =>
      branchGeomCacheRef.current!.resolveOrganicTextGuides(
        worldDoc.nodes,
        worldDoc.settings.branchThickness,
        worldDoc.settings.viewMode,
        visibleIds,
        branchCurves,
      ),
    [
      worldDoc.nodes,
      worldDoc.settings.branchThickness,
      worldDoc.settings.viewMode,
      visibleIds,
      branchCurves,
    ],
  );

  const cloudBoundaryPaths = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeSubtreeCloudPath>>();
    const boundaries = worldDoc.boundaries ?? [];
    if (boundaries.length === 0) return map;
    for (const b of boundaries) {
      if (hiddenGroups.has(b.nodeId)) continue;
      const cloud = computeSubtreeCloudPath(worldDoc, b.nodeId);
      if (cloud) map.set(b.id, cloud);
    }
    return map;
  }, [worldDoc, hiddenGroups]);

  const startNodeMoveImplRef = useRef<(nodeId: string, e: React.PointerEvent) => void>(() => {});
  startNodeMoveImplRef.current = (nodeId: string, e: React.PointerEvent) => {
    if (liveCameraRef.current.active) {
      flushLiveCameraToStore();
    }
    editor.dismissActiveEditing();
    blurActiveExternalTextControl(e.target);
    if (e.button === 1 || forceCapturePanMode) {
      setDragState({ type: 'pan', lastClientX: e.clientX, lastClientY: e.clientY });
      return;
    }
    if (e.button !== 0) return;
    e.stopPropagation();
    for (const ov of canvasOverlays) {
      ov.onCanvasBackgroundClearSelection?.();
    }

    // Если активен режим добора питающих веток-корней на Горизонт — переключаем узел в списке корней
    if (onPickHorizonRootNode?.(nodeId)) {
      return;
    }

    // Если активен режим росчерка маршрута рассказа (`1 → 2 → 3`) — переключаем станцию
    if (editor.store.state.narrativeStrokePicking) {
      const stDoc = editor.store.state.doc;
      const validThreads = getValidNarrativeThreads(stDoc);
      const activeId =
        stDoc.meta.activeNarrativeThreadId &&
        validThreads.some((t) => t.id === stDoc.meta.activeNarrativeThreadId)
          ? stDoc.meta.activeNarrativeThreadId
          : validThreads[0]?.id;
      if (activeId) {
        editor.toggleNarrativeStation(activeId, nodeId);
      } else {
        editor.createNarrativeThread({
          title: 'Маршрут росчерком',
          stationNodeIds: [nodeId],
        });
      }
      return;
    }

    // Если активен режим проведения связи — завершаем соединение на целевом узле
    if (connectingSourceId) {
      if (connectingSourceId !== nodeId) {
        editor.addRelationship(connectingSourceId, nodeId);
      }
      setConnectingSourceId(null);
      editor.selectNode(nodeId);
      return;
    }

    const curDoc = editor.store.state.doc;
    const isTargetFreeRoot = isFreeRootNode(curDoc, nodeId);
    const isMod = e.metaKey || e.ctrlKey;
    if (e.shiftKey && !isTargetFreeRoot) {
      e.preventDefault();
      setPopupNodeId(null);
      editor.selectSiblingRange(nodeId, { orderMode: 'visual', additive: isMod });
      return;
    }

    if (isMod) {
      e.preventDefault();
      setPopupNodeId(null);
      editor.toggleNodeSelection(nodeId);
      return;
    }

    setSelectedImageRef(null);
    setPendingCentralDrop(null);
    const curSelected = editor.store.state.selectedNodeIds;
    const keepGroupForDrag = curSelected.length > 1 && curSelected.includes(nodeId);
    if (!keepGroupForDrag && !(e.shiftKey && isTargetFreeRoot && curSelected.length > 0)) {
      editor.selectNode(nodeId);
    }

    const dragIds = keepGroupForDrag ? [...curSelected] : [nodeId];
    const movableIds = dragIds.filter((id) => !curDoc.nodes[id]?.locked);
    if (movableIds.length === 0) {
      return;
    }

    const topMovableIds = getMinimalTopLevelNodeIds(curDoc, movableIds);
    const freeRootDragIds = topMovableIds.filter((id) => isFreeRootNode(curDoc, id));
    const isPureFreeRootDrag =
      freeRootDragIds.length > 0 && freeRootDragIds.length === topMovableIds.length;
    const centralRootDragId =
      topMovableIds.length === 1 &&
      curDoc.rootIds.length > 1 &&
      isCentralRootNode(curDoc, topMovableIds[0]!)
        ? topMovableIds[0]!
        : null;

    const world = clientToWorld(e.clientX, e.clientY);
    setDragState({
      type: 'moveNode',
      nodeId,
      dragNodeIds: movableIds,
      freeRootDragIds,
      isPureFreeRootDrag,
      collapseToSingleOnUp: keepGroupForDrag,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startWorld: world,
      lastWorld: world,
      moved: false,
      altPressed: Boolean(e.altKey),
      shiftCloneFree: Boolean(e.shiftKey && isPureFreeRootDrag),
      hitNodeId: null,
      freeDropTargetId: null,
      centralRootDragId,
      centralDropTargetId: null,
    });
  };
  const startNodeMove = useCallback((nodeId: string, e: React.PointerEvent) => {
    startNodeMoveImplRef.current(nodeId, e);
  }, []);

  const altDetachIntent = useMemo(():
    | {
        mode: 'relink';
        branchIds: string[];
        targetParent: MindNode;
        cursorWorld: Point;
      }
    | {
        mode: 'convert-to-note';
        branchIds: string[];
        cursorWorld: Point;
      }
    | null => {
    if (
      !dragState ||
      dragState.type !== 'moveNode' ||
      !dragState.moved ||
      !dragState.altPressed ||
      dragState.isPureFreeRootDrag
    ) {
      return null;
    }
    const detachableTopIds = getDetachableTopBranchIds(doc, dragState.dragNodeIds);
    if (detachableTopIds.length === 0) {
      return null;
    }

    const hitNode = dragState.hitNodeId ? doc.nodes[dragState.hitNodeId] : undefined;
    if (hitNode && !hitNode.locked) {
      const relinkIds = detachableTopIds.filter((id) => doc.nodes[id]?.parentId !== hitNode.id);
      if (relinkIds.length > 0) {
        return {
          mode: 'relink',
          branchIds: relinkIds,
          targetParent: hitNode,
          cursorWorld: dragState.lastWorld,
        };
      }
      return null;
    }

    if (dragState.hitNodeId === null) {
      return {
        mode: 'convert-to-note',
        branchIds: detachableTopIds,
        cursorWorld: dragState.lastWorld,
      };
    }

    return null;
  }, [dragState, doc]);

  const detachingBranchSet = useMemo(
    () => new Set(altDetachIntent?.branchIds ?? []),
    [altDetachIntent],
  );

  // Контекстный пульт следует за наведённым узлом (с удержанием на самом пульте и мостике ховера),
  // остаётся зафиксированным при активной drag-интеракции плагина пульта, открытом меню «•••» или на выбранном узле
  const validPinnedGizmoId =
    pinnedPluginGizmoNodeId && doc.nodes[pinnedPluginGizmoNodeId] ? pinnedPluginGizmoNodeId : null;
  const validPopupNodeId = popupNodeId && doc.nodes[popupNodeId] ? popupNodeId : null;
  const validHoveredNodeId = hoveredNodeId && doc.nodes[hoveredNodeId] ? hoveredNodeId : null;
  const activeGizmoNodeId = validPinnedGizmoId
    ? validPinnedGizmoId
    : isMultiNodeSelection
      ? null
      : (validPopupNodeId ?? validHoveredNodeId ?? selectedNodeId);
  const activeGizmoNode = activeGizmoNodeId ? doc.nodes[activeGizmoNodeId] : undefined;
  const editingNode = editingNodeId ? doc.nodes[editingNodeId] : undefined;
  const [directBadgeId, setDirectBadgeId] = useState<string | null>(null);
  const showGizmo = !(directBadgeId && directBadgeId === activeGizmoNodeId) && !editingNodeId && !dragState && !connectingSourceId;

  const zoom = renderZoom;
  const invZoom = 1 / Math.max(0.2, zoom);
  const controlScale = appSettings.canvasControlScale;
  const ctrlInvZoom = invZoom * controlScale;
  const isSpeedMode = worldDoc.settings.viewMode === 'speed';

  const branchRenderPaths = useMemo(
    () =>
      branchGeomCacheRef.current!.resolveBranchPaths(
        worldDoc.nodes,
        worldDoc.settings.branchThickness,
        visibleIds,
        branchCurves,
        {
          zoom: renderZoom,
          isGentleZoom,
          uiControlScale: appSettings.uiControlScale,
          isSpeedMode,
        },
      ),
    [
      worldDoc.nodes,
      worldDoc.settings.branchThickness,
      visibleIds,
      branchCurves,
      renderZoom,
      isGentleZoom,
      appSettings.uiControlScale,
      isSpeedMode,
    ],
  );

  const gentleLandmarks = useMemo(
    () =>
      isGentleZoom
        ? computeGentleZoomLandmarks(worldDoc, visibleIds, branchCurves, {
            zoom: renderZoom,
            uiControlScale: appSettings.uiControlScale,
            editingNodeId,
          })
        : [],
    [
      isGentleZoom,
      worldDoc,
      visibleIds,
      branchCurves,
      renderZoom,
      appSettings.uiControlScale,
      editingNodeId,
    ],
  );
  const gentleLandmarkIdSet = useMemo(
    () => new Set(gentleLandmarks.map((l) => l.nodeId)),
    [gentleLandmarks],
  );
  const resolveGentleContentTextStyle = useCallback(
    (node: MindNode, isProminent: boolean) => {
      const base = getNodeContentTextStyle(node);
      if (!isGentleZoom || !base) return base;
      const opacity = computeGentleTextOpacity(node.style.fontSize, renderZoom, {
        isGentleZoom,
        uiControlScale: appSettings.uiControlScale,
        isProminent,
        hasLandmark: gentleLandmarkIdSet.has(node.id),
      });
      return opacity < 0.999 ? { ...base, opacity } : base;
    },
    [isGentleZoom, renderZoom, appSettings.uiControlScale, gentleLandmarkIdSet],
  );
  const attentionMask = useResolvedCanvasAttentionMask({
    doc: worldDoc,
    selectedNodeIds,
    hoveredNodeId,
    editingNodeId,
    viewMode: isSpeedMode ? 'speed' : 'organic',
  });
  const uiIsDark = useResolvedUiDark();
  const effectiveCanvasBg = useMemo(
    () =>
      resolveCanvasBackground(
        worldDoc.settings.backgroundColor,
        worldDoc.settings.themeId,
        uiIsDark,
      ),
    [worldDoc.settings.backgroundColor, worldDoc.settings.themeId, uiIsDark],
  );
  const isDarkCanvas = useMemo(
    () => isDarkThemeId(worldDoc.settings.themeId) || isDarkBackgroundColor(effectiveCanvasBg),
    [worldDoc.settings.themeId, effectiveCanvasBg],
  );
  const isDarkTheme = isDarkCanvas;
  const renderedVpX = liveCameraRef.current.active ? liveCameraRef.current.x : doc.viewport.x;
  const renderedVpY = liveCameraRef.current.active ? liveCameraRef.current.y : doc.viewport.y;
  const renderedVpZoom = liveCameraRef.current.active ? liveCameraRef.current.zoom : liveZoom;
  const effectiveGridVisible = worldDoc.settings.gridVisible && appSettings.gridStyle !== 'none';
  const gridStep = appSettings.gridStep * renderedVpZoom;
  const gridOffsetX = ((renderedVpX % gridStep) + gridStep) % gridStep;
  const gridOffsetY = ((renderedVpY % gridStep) + gridStep) % gridStep;
  const gridColor = isDarkCanvas ? '#475569' : '#cbd5e1';
  const gridOpacity = isDarkCanvas ? appSettings.gridOpacityDark : appSettings.gridOpacityLight;

  const gizmoDirection: 1 | -1 = useMemo(() => {
    if (!activeGizmoNode || !activeGizmoNode.parentId) return 1;
    return getNodeExitDirection(worldDoc, activeGizmoNode.id);
  }, [activeGizmoNode, worldDoc]);

  const gizmoGrowthAngle = useMemo(() => {
    if (!activeGizmoNode || activeGizmoNode.kind === 'central') {
      return gizmoDirection === 1 ? 0 : Math.PI;
    }
    return getEffectiveNodeGrowthAngle(worldDoc, activeGizmoNode.id);
  }, [activeGizmoNode, worldDoc, gizmoDirection]);

  const gizmoAnchor = useMemo(() => {
    if (!activeGizmoNode) return null;
    const parent = activeGizmoNode.parentId ? doc.nodes[activeGizmoNode.parentId] : undefined;
    return getOutwardGizmoAnchor(activeGizmoNode, parent, gizmoDirection);
  }, [activeGizmoNode, doc.nodes, gizmoDirection]);

  const gizmoCallbacksRef = useRef({
    startMove: (nodeId: string, e: React.PointerEvent<SVGGElement>) => startNodeMove(nodeId, e),
    startCreate: (
      nodeId: string,
      kind: 'organic' | 'box',
      e: React.PointerEvent<SVGGElement>,
    ) => {
      setPopupNodeId(null);
      editor.selectNode(nodeId);
      const startWorld = clientToWorld(e.clientX, e.clientY);
      setDragState({
        type: 'createBranch',
        parentId: nodeId,
        kind,
        startWorld,
        currentWorld: startWorld,
        startClientX: e.clientX,
        startClientY: e.clientY,
        hitFreeNodeId: null,
      });
    },
    togglePopup: (nodeId: string) => {
      editor.selectNode(nodeId);
      setPopupNodeId((prev) => (prev === nodeId ? null : nodeId));
    },
    toggleFold: (nodeId: string, recursive: boolean) => {
      setPopupNodeId(null);
      editor.toggleCollapse(nodeId, { recursive });
    },
    clientToWorld: (cx: number, cy: number): Point => {
      const rect = svgRef.current?.getBoundingClientRect();
      const curVp = editor.store.state.doc.viewport;
      const lx = cx - (rect?.left ?? 0);
      const ly = cy - (rect?.top ?? 0);
      return {
        x: (lx - curVp.x) / curVp.zoom,
        y: (ly - curVp.y) / curVp.zoom,
      };
    },
    closePopup: () => setPopupNodeId(null),
  });
  gizmoCallbacksRef.current.startMove = (nodeId, e) => startNodeMove(nodeId, e);
  gizmoCallbacksRef.current.startCreate = (nodeId, kind, e) => {
    setPopupNodeId(null);
    editor.selectNode(nodeId);
    const startWorld = clientToWorld(e.clientX, e.clientY);
    setDragState({
      type: 'createBranch',
      parentId: nodeId,
      kind,
      startWorld,
      currentWorld: startWorld,
      startClientX: e.clientX,
      startClientY: e.clientY,
      hitFreeNodeId: null,
    });
  };
  gizmoCallbacksRef.current.togglePopup = (nodeId) => {
    editor.selectNode(nodeId);
    setPopupNodeId((prev) => (prev === nodeId ? null : nodeId));
  };
  gizmoCallbacksRef.current.toggleFold = (nodeId, recursive) => {
    setPopupNodeId(null);
    editor.toggleCollapse(nodeId, { recursive });
  };

  const resolvedGizmoModel = useMemo(() => {
    if (!activeGizmoNode || !gizmoAnchor) return null;
    const nodeId = activeGizmoNode.id;
    const hiddenCount =
      activeGizmoNode.collapsed && activeGizmoNode.childrenIds.length > 0
        ? getDescendantCount(doc, nodeId)
        : 0;
    return resolveAdaptiveNodeGizmoModel({
      doc,
      node: activeGizmoNode,
      editor,
      isDark: isDarkTheme,
      anchor: gizmoAnchor,
      direction: gizmoDirection,
      growthAngleRad: gizmoGrowthAngle,
      zoom,
      controlScale,
      handlers: {
        popupOpen: popupNodeId === nodeId,
        hiddenCount,
        onStartMoveNode: (e) => gizmoCallbacksRef.current.startMove(nodeId, e),
        onStartCreateDrag: (kind, e) => gizmoCallbacksRef.current.startCreate(nodeId, kind, e),
        onTogglePopup: () => gizmoCallbacksRef.current.togglePopup(nodeId),
        onToggleFold: (recursive) => gizmoCallbacksRef.current.toggleFold(nodeId, recursive),
      },
      pluginContributions: nodeGizmos,
      clientToWorld: (cx, cy) => gizmoCallbacksRef.current.clientToWorld(cx, cy),
      closePopup: () => gizmoCallbacksRef.current.closePopup(),
      onOpenAttachedFiles,
      onOpenInspectorTab,
    });
  }, [
    activeGizmoNode,
    gizmoAnchor,
    doc,
    editor,
    isDarkTheme,
    gizmoDirection,
    gizmoGrowthAngle,
    zoom,
    controlScale,
    popupNodeId,
    nodeGizmos,
    onOpenAttachedFiles,
    onOpenInspectorTab,
  ]);

  const popupNode = popupNodeId ? doc.nodes[popupNodeId] : undefined;
  const dotsScreenPos = useMemo(() => {
    if (!resolvedGizmoModel) return { x: 0, y: 0 };
    const { hubWorld, visibleOrbs, invScale } = resolvedGizmoModel;
    const menu = visibleOrbs.find((orb) => orb.intent.id === 'core:menu');
    return {
      x: (hubWorld.x + (menu?.x ?? 0) * invScale) * liveZoom + doc.viewport.x,
      y: (hubWorld.y + (menu?.y ?? 0) * invScale) * liveZoom + doc.viewport.y,
    };
  }, [resolvedGizmoModel, liveZoom, doc.viewport]);

  const rubberBandPreview = useMemo(() => {
    if (!dragState || dragState.type !== 'createBranch') return null;
    const parent = doc.nodes[dragState.parentId];
    if (!parent) return null;

    const targetFreeNode = dragState.hitFreeNodeId ? doc.nodes[dragState.hitFreeNodeId] : undefined;
    const previewColor =
      parent.kind === 'central'
        ? getNextPaletteColor(doc, parent.id)
        : parent.style.branchColor;
    const p0 = getSourceAnchorPoint(
      parent,
      targetFreeNode ? targetFreeNode.geometry : dragState.currentWorld,
    );
    const parentGrowthAngle = parent.kind !== 'central' ? parent.geometry.growthAngle : undefined;
    const p3 = targetFreeNode
      ? getTargetAnchorPoint(targetFreeNode, p0, parentGrowthAngle)
      : dragState.currentWorld;
    const dx = p3.x - p0.x;
    const dy = p3.y - p0.y;

    const curve: CubicBezier =
      parent.kind === 'central'
        ? {
            p0,
            c1: {
              x: p0.x + (0.4 - 0.09 * effectiveSteepness) * dx,
              y: p0.y + (0.46 + 0.18 * effectiveSteepness) * dy,
            },
            c2: { x: p0.x + (0.68 - 0.06 * effectiveSteepness) * dx, y: p3.y },
            p3,
          }
        : computeSubBranchBezierFromAnchors(p0, p3, parentGrowthAngle, 0, effectiveSteepness);

    const { startWidth, endWidth } = getBranchWidths(
      parent,
      doc.settings.branchThickness,
      doc.nodes,
    );
    const pathD = computeTaperedBranchPath(curve, startWidth, endWidth, 20);

    return {
      pathD,
      color: previewColor,
      kind: dragState.kind,
      end: p3,
      targetFreeNode,
    };
  }, [dragState, doc, effectiveSteepness]);

  const tryStartInlineEditImplRef = useRef<(nodeId: string) => void>(() => {});
  tryStartInlineEditImplRef.current = (nodeId: string) => {
    if (editor.store.state.doc.nodes[nodeId]?.content?.type === 'link') {
      requestWebResource(editor, nodeId);
      return;
    }
    if (collabSession?.isNodeBusyByRemotePeer(nodeId)) {
      return;
    }
    editor.startEditing(nodeId);
  };
  const tryStartInlineEdit = useCallback((nodeId: string) => {
    tryStartInlineEditImplRef.current(nodeId);
  }, []);

  const memoizedRelMarkersDefs = useMemo(
    () =>
      (worldDoc.relationships ?? []).map((rel) => {
        const relColor = adaptBranchColorForDark(rel.color || '#65a30d', isDarkTheme);
        return (
          <React.Fragment key={`rel-markers-${rel.id}`}>
            <marker
              id={`rel-arrow-end-${rel.id}`}
              markerWidth="9"
              markerHeight="9"
              refX="8"
              refY="4.5"
              orient="auto"
            >
              <path d="M 1 1 L 8 4.5 L 1 8 Z" fill={relColor} />
            </marker>
            <marker
              id={`rel-arrow-start-${rel.id}`}
              markerWidth="9"
              markerHeight="9"
              refX="8"
              refY="4.5"
              orient="auto-start-reverse"
            >
              <path d="M 1 1 L 8 4.5 L 1 8 Z" fill={relColor} />
            </marker>
          </React.Fragment>
        );
      }),
    [worldDoc.relationships, isDarkTheme],
  );

  const memoizedTextPathDefs = useMemo(
    () =>
      visibleIds.map((id) => {
        const guide = organicTextGuides.get(id);
        if (!guide) return null;
        return <TextPathDefRow key={`tp-${id}`} id={id} d={guide.pathD} />;
      }),
    [visibleIds, organicTextGuides],
  );

  const isViewportNonZero = doc.viewport.x !== 0 || doc.viewport.y !== 0;
  const freeAttachDragNodeIds =
    dragState?.type === 'moveNode' &&
    dragState.moved &&
    !dragState.shiftCloneFree &&
    dragState.freeDropTargetId
      ? dragState.dragNodeIds
      : null;
  const createBranchHitFreeNodeId =
    dragState?.type === 'createBranch' ? dragState.hitFreeNodeId : null;

  const lastPointerRef = useRef<{
    clientX: number;
    clientY: number;
    insideWindow: boolean;
    target: EventTarget | null;
  } | null>(null);

  useEffect(() => {
    const updatePointer = (e: PointerEvent | MouseEvent) => {
      lastPointerRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        insideWindow: true,
        target: e.target,
      };
    };
    const markPointerOutside = () => {
      if (lastPointerRef.current) {
        lastPointerRef.current = {
          ...lastPointerRef.current,
          insideWindow: false,
        };
      }
    };

    window.addEventListener('pointermove', updatePointer, { passive: true });
    window.addEventListener('pointerdown', updatePointer, { passive: true });
    window.addEventListener('mousemove', updatePointer, { passive: true });
    document.documentElement.addEventListener('mouseleave', markPointerOutside);
    window.addEventListener('blur', markPointerOutside);
    return () => {
      window.removeEventListener('pointermove', updatePointer);
      window.removeEventListener('pointerdown', updatePointer);
      window.removeEventListener('mousemove', updatePointer);
      document.documentElement.removeEventListener('mouseleave', markPointerOutside);
      window.removeEventListener('blur', markPointerOutside);
    };
  }, []);

  useEffect(() => {
    const isEditableElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      return (
        el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable
      );
    };

    const resolvePasteWorldPoint = (curDoc: MapDocument): Point => {
      const localCenter = resolveVisibleCanvasLocalCenter();
      const visibleCenterWorld: Point = {
        x: (localCenter.x - curDoc.viewport.x) / curDoc.viewport.zoom,
        y: (localCenter.y - curDoc.viewport.y) / curDoc.viewport.zoom,
      };

      const ptr = lastPointerRef.current;
      const svgEl = svgRef.current;
      if (!ptr || !ptr.insideWindow || !svgEl) {
        return visibleCenterWorld;
      }

      const rect = svgEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        if (
          ptr.clientX < rect.left ||
          ptr.clientX > rect.right ||
          ptr.clientY < rect.top ||
          ptr.clientY > rect.bottom
        ) {
          return visibleCenterWorld;
        }

        const uiBlockingEls = document.querySelectorAll<HTMLElement>(
          '[role="toolbar"], [role="dialog"], [role="menu"], .floating-panel, .fast-toolbar-bar, .dock-context-shelf, .outline-drawer, .history-drawer, .inspector-drawer, .node-context-popup',
        );
        for (const uiEl of uiBlockingEls) {
          const r = uiEl.getBoundingClientRect();
          if (
            r.width > 0 &&
            r.height > 0 &&
            ptr.clientX >= r.left &&
            ptr.clientX <= r.right &&
            ptr.clientY >= r.top &&
            ptr.clientY <= r.bottom
          ) {
            return visibleCenterWorld;
          }
        }
      } else if (
        ptr.clientX < 0 ||
        ptr.clientY < 0 ||
        (window.innerWidth > 0 && ptr.clientX > window.innerWidth) ||
        (window.innerHeight > 0 && ptr.clientY > window.innerHeight)
      ) {
        return visibleCenterWorld;
      }

      const hitFromPoint =
        rect.width > 0 && rect.height > 0 && typeof document.elementFromPoint === 'function'
          ? document.elementFromPoint(ptr.clientX, ptr.clientY)
          : null;
      const topEl = hitFromPoint ?? (ptr.target instanceof Element ? ptr.target : null);
      if (!topEl || !(svgEl === topEl || svgEl.contains(topEl))) {
        return visibleCenterWorld;
      }
      if (
        topEl.closest(
          '[role="toolbar"], [role="dialog"], [role="menu"], .floating-panel, .fast-toolbar-anchor, .dock-context-shelf',
        )
      ) {
        return visibleCenterWorld;
      }

      const localX = ptr.clientX - (rect?.left ?? 0);
      const localY = ptr.clientY - (rect?.top ?? 0);
      return {
        x: (localX - curDoc.viewport.x) / curDoc.viewport.zoom,
        y: (localY - curDoc.viewport.y) / curDoc.viewport.zoom,
      };
    };

    const collectClipboardFiles = (dt: DataTransfer | null): File[] => {
      if (!dt) return [];
      if (dt.files && dt.files.length > 0) {
        return Array.from(dt.files);
      }
      if (dt.items && dt.items.length > 0) {
        const out: File[] = [];
        for (const item of Array.from(dt.items)) {
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) out.push(f);
          }
        }
        return out;
      }
      return [];
    };

    const onPaste = (e: ClipboardEvent) => {
      if (
        document.activeElement?.closest('.paste-format') ||
        isEditableElement(document.activeElement) ||
        isEditableElement(e.target) ||
        editor.store.state.editingNodeId ||
        editor.store.state.editingRelId
      ) {
        return;
      }

      const curDoc = editor.store.state.doc;
      const rawSelectedId = editor.store.state.selectedNodeId;
      const targetNodeId =
        rawSelectedId && curDoc.nodes[rawSelectedId] && !curDoc.nodes[rawSelectedId]!.locked
          ? rawSelectedId
          : null;
      const pasteWorldPoint = resolvePasteWorldPoint(curDoc);

      // 0. Проверяем кросс-карточный пакет узлов (Cmd/Ctrl+C/X -> Cmd/Ctrl+V)
      const transferPacket = readSubtreeFromCrossMapClipboard(e.clipboardData);
      if (transferPacket) {
        e.preventDefault();
        const isSafeTarget = isEphemeralMap(curDoc.id);
        void (async () => {
          await ensurePacketAssetsInTargetMap({
            packet: transferPacket,
            targetMapId: curDoc.id,
            persistToStorage: !isSafeTarget,
          });
          const placement =
            targetNodeId && !isFreeRootNode(curDoc, targetNodeId)
              ? ({ kind: 'child', parentId: targetNodeId } as const)
              : ({ kind: 'free', worldPoint: pasteWorldPoint } as const);
          const grafted = editor.graftSubtreePacket(transferPacket, placement, {
            recordLineage: transferPacket.sourceMapId !== curDoc.id,
          });
          if (transferPacket.mode === 'move' && grafted.createdRootIds.length > 0) {
            await consumeCutPacketSource(transferPacket, { activeEditor: editor });
          }
          if (grafted.createdRootIds.length > 0) {
            onTransferFeedback?.(
              format('Вставлено узлов: {count}', { count: grafted.allCreatedIds.length }),
            );
          }
        })();
        return;
      }

      const fileHandler = canvasOverlays.find((overlay) => overlay.onCanvasExternalFiles)?.onCanvasExternalFiles;
      const insertFiles = async (files: File[]) => {
        try {
          await fileHandler?.({
            doc: curDoc, editor, isDark: isDarkTheme, files, worldPoint: pasteWorldPoint,
            targetNodeId, source: 'paste', onOpenAttachedFiles, onOpenInspectorTab,
          });
        } catch {
          window.alert(t('Не удалось сохранить вложение. Повторите вставку.'));
        }
      };
      const files = collectClipboardFiles(e.clipboardData).filter(
        (f) => !isDedicatedMapArchiveFileName(f.name),
      );
      if (files.length > 0) {
        if (fileHandler) {
          e.preventDefault();
          void insertFiles(files);
        }
        return;
      }

      const rawText = e.clipboardData?.getData('text/plain') ?? '';
      const trimmedText = rawText.trim();
      if (!trimmedText) return;
      e.preventDefault();

      const insertText = () => {
        const isSingleUrl = /^https?:\/\/[^\s<>]+$/i.test(trimmedText);
        const content: ContentPayload = isSingleUrl
          ? { type: 'link', url: trimmedText }
          : { type: 'text', text: trimmedText };

        // Если на карте выделена идея / узел / ветвь дерева (не свободный узел):
        // одиночный URL добавляется к гиперссылкам этого узла, а обычный текст становится блочной ветвью от него
        if (targetNodeId && !isFreeRootNode(curDoc, targetNodeId)) {
          if (isSingleUrl) {
            const targetNode = curDoc.nodes[targetNodeId];
            if (targetNode && !targetNode.attachments.links.some((l) => l.url === trimmedText)) {
              editor.addLink(targetNodeId, trimmedText);
            }
            return;
          }
          editor.addChildNode(targetNodeId, 'box', {
            text: trimmedText,
            startEdit: false,
          });
          return;
        }

        // Если выбран свободный узел или ни один узел не выбран — вставляем контент как свободный узел на холсте
        for (const ov of canvasOverlays) {
          if (ov.onCanvasPasteContent) {
            const handled = ov.onCanvasPasteContent({
              doc: curDoc,
              editor,
              isDark: isDarkTheme,
              content,
              worldPoint: pasteWorldPoint,
              onOpenAttachedFiles,
              onOpenInspectorTab,
            });
            if (handled) return;
          }
        }

        // Базовое поведение ядра: создаём свободный узел на холсте
        editor.addFreeNode({
          position: pasteWorldPoint,
          text: isSingleUrl ? undefined : trimmedText,
          content,
          presentation: isSingleUrl ? 'glyph' : 'sticky-note',
          link: isSingleUrl ? trimmedText : undefined,
          startEdit: false,
        });
      };

      const targetNode = targetNodeId ? curDoc.nodes[targetNodeId] : undefined;
      if ((fileHandler || targetNode) && /[\r\n]/.test(trimmedText)) {
        const name = markdownFileName(rawText);
        setPasteChoice({
          name,
          targetNoteLabel: targetNode ? (targetNode.text || t('Заметка')) : undefined,
          insert: (format) => {
            if (format === 'text') insertText();
            else if (format === 'note' && targetNodeId) {
              editor.appendMarkdownNote(targetNodeId, rawText);
              onOpenMarkdownNote?.(targetNodeId);
            } else if (fileHandler) {
              void insertFiles([new File([rawText], name, { type: 'text/markdown' })]);
            }
          },
        });
      } else {
        insertText();
      }
    };

    const hasNonEmptyDomSelection = (): boolean => {
      if (typeof window === 'undefined' || typeof window.getSelection !== 'function') return false;
      const sel = window.getSelection();
      return Boolean(sel && sel.toString().trim().length > 0);
    };

    const handleCopyOrCut = (e: ClipboardEvent, mode: 'copy' | 'move') => {
      if (
        document.activeElement?.closest('.paste-format') ||
        isEditableElement(document.activeElement) ||
        isEditableElement(e.target) ||
        editor.store.state.editingNodeId ||
        editor.store.state.editingRelId ||
        hasNonEmptyDomSelection()
      ) {
        return;
      }
      const curState = editor.store.state;
      const ids =
        curState.selectedNodeIds.length > 0
          ? curState.selectedNodeIds
          : curState.selectedNodeId
            ? [curState.selectedNodeId]
            : [];
      if (ids.length === 0) return;

      const packet = extractSubtreePacket(curState.doc, ids, {
        includeSubtree: true,
        mode,
        recordLineage: true,
      });
      if (!packet) return;
      e.preventDefault();
      writeSubtreeToCrossMapClipboard(packet, {
        safeMode: isEphemeralMap(curState.doc.id),
        clipboardData: e.clipboardData,
      });
      onTransferFeedback?.(
        mode === 'move'
          ? format('Вырезано для переноса: {count}', { count: Object.keys(packet.nodes).length })
          : format('Скопировано узлов: {count}', { count: Object.keys(packet.nodes).length }),
      );
    };

    const onCopy = (e: ClipboardEvent) => handleCopyOrCut(e, 'copy');
    const onCut = (e: ClipboardEvent) => handleCopyOrCut(e, 'move');

    window.addEventListener('copy', onCopy);
    window.addEventListener('cut', onCut);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('cut', onCut);
      window.removeEventListener('paste', onPaste);
    };
  }, [
    canvasOverlays,
    editor,
    format,
    isDarkTheme,
    onOpenAttachedFiles,
    onOpenInspectorTab,
    onOpenMarkdownNote,
    onTransferFeedback,
    t,
  ]);

  return (
    <div ref={containerRef} onWheel={clearBadgePreview} style={{ width: '100%', height: '100%', position: 'relative' }}>
      {pasteChoice && (
        <PasteFormatDialog
          name={pasteChoice.name}
          targetNoteLabel={pasteChoice.targetNoteLabel}
          onChoose={(choice) => {
            setPasteChoice(null);
            if (choice) pasteChoice.insert(choice);
          }}
        />
      )}
      <svg
        ref={svgRef}
        className={`canvas-stage ${
          dragState?.type === 'pan' ||
          dragState?.type === 'threeFingerPan' ||
          (dragState?.type === 'bgPan' && dragState.moved)
            ? 'panning'
            : forceCapturePanMode
              ? 'pan-ready'
              : dragState?.type === 'marquee' && dragState.moved
                ? 'marquee-selecting'
                : canvasTool === 'select'
                  ? 'select-mode'
                  : ''
        } ${dragState?.type === 'createBranch' || connectingSourceId ? 'creating-branch' : ''}`}
        data-spotlight-active={attentionMask ? 'true' : undefined}
        data-spotlight-profile={attentionMask?.profileId}
        style={{ backgroundColor: effectiveCanvasBg }}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault();
          }
        }}
        onPointerDownCapture={(e) => {
          if (multiFingerControllerRef.current?.isMultiFingerActive()) {
            return;
          }
          // Панорамирование зажатым колёсиком мыши (MMB) или Пробел + ЛКМ работает из любой точки холста (в т.ч. поверх узлов)
          if (e.button === 1 || (e.button === 0 && forceCapturePanMode)) {
            e.preventDefault();
            e.stopPropagation();
            editor.dismissActiveEditing();
            blurActiveExternalTextControl(e.target);
            setPopupNodeId(null);
            collabSession?.onManualViewportInteraction();
            setDragState({
              type: 'pan',
              lastClientX: e.clientX,
              lastClientY: e.clientY,
            });
          }
        }}
        onDragOver={(e) => {
          const types = Array.from(e.dataTransfer?.types ?? []);
          if (types.includes(SUBTREE_TRANSFER_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = e.altKey ? 'move' : 'copy';
            const worldPoint = clientToWorld(e.clientX, e.clientY);
            const hitId = findCanvasDropTargetNodeId(doc, worldPoint, { captureRadius: 42 });
            setTransferDropTargetId(
              hitId && doc.nodes[hitId] && !doc.nodes[hitId]!.locked ? hitId : null,
            );
            return;
          }
          if (types.includes('Files')) {
            e.preventDefault();
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setTransferDropTargetId(null);
          }
        }}
        onDrop={(e) => {
          const transferPacketId = e.dataTransfer?.getData(SUBTREE_TRANSFER_MIME)?.trim() || '';
          setTransferDropTargetId(null);
          if (transferPacketId) {
            const packet = readPacketByIdFromCrossMapClipboard(transferPacketId);
            if (packet) {
              e.preventDefault();
              e.stopPropagation();
              const worldPoint = clientToWorld(e.clientX, e.clientY);
              const hitId = findCanvasDropTargetNodeId(doc, worldPoint, { captureRadius: 42 });
              const validTargetId =
                hitId && doc.nodes[hitId] && !doc.nodes[hitId]!.locked && !isFreeRootNode(doc, hitId)
                  ? hitId
                  : null;
              const effectivePacket = e.altKey ? { ...packet, mode: 'move' as const } : packet;
              void (async () => {
                await ensurePacketAssetsInTargetMap({
                  packet: effectivePacket,
                  targetMapId: doc.id,
                  persistToStorage: !isEphemeralMap(doc.id),
                });
                const placement = validTargetId
                  ? ({ kind: 'child', parentId: validTargetId } as const)
                  : ({ kind: 'free', worldPoint } as const);
                const grafted = editor.graftSubtreePacket(effectivePacket, placement, {
                  recordLineage: effectivePacket.sourceMapId !== doc.id,
                });
                if (effectivePacket.mode === 'move' && grafted.createdRootIds.length > 0) {
                  await consumeCutPacketSource(effectivePacket, { activeEditor: editor });
                }
                if (grafted.createdRootIds.length > 0) {
                  onTransferFeedback?.(
                    format('Перенесено узлов: {count}', { count: grafted.allCreatedIds.length }),
                  );
                }
              })();
              return;
            }
          }

          const rawFiles = Array.from(e.dataTransfer?.files ?? []);
          if (rawFiles.length === 0) return;
          if (rawFiles.some((f) => isDedicatedMapArchiveFileName(f.name))) {
            return;
          }
          const worldPoint = clientToWorld(e.clientX, e.clientY);
          const targetNodeId = findCanvasDropTargetNodeId(doc, worldPoint, { captureRadius: 34 });
          for (const ov of canvasOverlays) {
            if (ov.onCanvasExternalFiles) {
              e.preventDefault();
              e.stopPropagation();
              void ov.onCanvasExternalFiles({
                doc,
                editor,
                isDark: isDarkTheme,
                files: rawFiles,
                worldPoint,
                targetNodeId,
                source: 'drop',
                onOpenAttachedFiles,
                onOpenInspectorTab,
              });
              break;
            }
          }
        }}
        onPointerMove={(e) => {
          if (e.altKey !== altKeyHeldRef.current) {
            altKeyHeldRef.current = e.altKey;
            setAltKeyHeld(e.altKey);
            if (!e.altKey) {
              setAltHoveredJunctionId(null);
            }
          }
          const w = clientToWorld(e.clientX, e.clientY);
          if (connectingSourceId) {
            setCursorWorld(w);
          }
          collabSession?.publishAwareness({ cursorWorld: w });
        }}
        onPointerLeave={() => {
          collabSession?.publishAwareness({ cursorWorld: null });
        }}
        onContextMenu={(e) => {
          if (Date.now() < suppressContextMenuUntilRef.current) {
            e.preventDefault();
          }
        }}
        onDoubleClick={(e) => {
          if (spacePressed) return;
          const targetEl = e.target as Element;
          const isBgTarget =
            e.target === svgRef.current ||
            targetEl.id === 'canvas-bg-rect' ||
            targetEl.getAttribute?.('data-gizmo-hover-bridge') === 'true';
          if (isBgTarget) {
            const worldPoint = clientToWorld(e.clientX, e.clientY);
            createStickyNoteAtWorldPoint(worldPoint, e);
            e.stopPropagation();
          }
        }}
        onPointerDown={(e) => {
          if (liveCameraRef.current.active) {
            flushLiveCameraToStore();
          }
          if (multiFingerControllerRef.current?.isMultiFingerActive()) {
            cancelEmptySpaceHold();
            return;
          }
          if (e.button === 0 && !forceCapturePanMode) {
            const targetEl = e.target as Element;
            const isBgTarget =
              e.target === svgRef.current ||
              targetEl.id === 'canvas-bg-rect' ||
              targetEl.getAttribute?.('data-gizmo-hover-bridge') === 'true';
            if (isBgTarget) {
              setCreatePadState(null);
              setPendingCentralDrop(null);
              editor.dismissActiveEditing();
              blurActiveExternalTextControl(e.target);
              setPopupNodeId(null);
              if (connectingSourceId) {
                setConnectingSourceId(null);
                return;
              }
              const isMod = e.metaKey || e.ctrlKey;
              const startWorld = clientToWorld(e.clientX, e.clientY);
              const wantMarquee = canvasTool === 'select' || e.shiftKey || isMod;

              if (wantMarquee) {
                const mode: 'replace' | 'add' | 'toggle' = isMod
                  ? 'toggle'
                  : e.shiftKey
                    ? 'add'
                    : 'replace';
                const st = editor.store.state;
                const initRect = normalizeWorldRect(startWorld, startWorld);
                for (const ov of canvasOverlays) {
                  ov.onCanvasMarqueeSelect?.({
                    doc: st.doc,
                    editor,
                    worldRect: initRect,
                    mode,
                    phase: 'start',
                  });
                }
                setDragState({
                  type: 'marquee',
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  currentClientX: e.clientX,
                  currentClientY: e.clientY,
                  startWorld,
                  currentWorld: startWorld,
                  mode,
                  baseNodeIds: [...st.selectedNodeIds],
                  baseRelIds: [...st.selectedRelIds],
                  moved: false,
                });
              } else {
                setDragState({
                  type: 'bgPan',
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  lastClientX: e.clientX,
                  lastClientY: e.clientY,
                  moved: false,
                });
              }

              cancelEmptySpaceHold();
              if (
                !isMod &&
                !e.shiftKey &&
                !e.altKey &&
                (multiFingerControllerRef.current?.getActiveTouchPointerCount() ?? 0) <= 1
              ) {
                const containerRect =
                  containerRef.current?.getBoundingClientRect() ??
                  svgRef.current?.getBoundingClientRect();
                const localPoint: Point = {
                  x: e.clientX - (containerRect?.left ?? 0),
                  y: e.clientY - (containerRect?.top ?? 0),
                };
                const containerWidth =
                  (containerRect?.width && containerRect.width > 0
                    ? containerRect.width
                    : containerRef.current?.clientWidth) || 1280;
                const containerHeight =
                  (containerRect?.height && containerRect.height > 0
                    ? containerRect.height
                    : containerRef.current?.clientHeight) || 800;
                const clientPoint: Point = { x: e.clientX, y: e.clientY };

                const ringTimerId = window.setTimeout(() => {
                  setHoldProgressPoint(localPoint);
                }, EMPTY_SPACE_HOLD_RING_DELAY_MS);

                const openTimerId = window.setTimeout(() => {
                  emptySpaceHoldRef.current = null;
                  setHoldProgressPoint(null);
                  setDragState((prev) =>
                    (prev?.type === 'marquee' || prev?.type === 'bgPan') && !prev.moved
                      ? null
                      : prev,
                  );
                  suppressContextMenuUntilRef.current = Date.now() + 700;
                  setCreatePadState({
                    worldPoint: startWorld,
                    clientPoint,
                    localPoint,
                    containerWidth,
                    containerHeight,
                  });
                }, EMPTY_SPACE_HOLD_DELAY_MS);

                emptySpaceHoldRef.current = {
                  pointerId: e.pointerId,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  localPoint,
                  worldPoint: startWorld,
                  ringTimerId,
                  openTimerId,
                };
              }
            }
          }
        }}
      >
        <defs>
          {effectiveGridVisible && (
            <pattern
              ref={gridPatternRef}
              id="mindmap-dot-grid"
              x={gridOffsetX}
              y={gridOffsetY}
              width={gridStep}
              height={gridStep}
              patternUnits="userSpaceOnUse"
            >
              {appSettings.gridStyle === 'lines' ? (
                <path
                  ref={gridLinesPathRef}
                  d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`}
                  fill="none"
                  stroke={gridColor}
                  strokeWidth={1}
                  opacity={gridOpacity * 0.65}
                />
              ) : (
                <circle
                  cx={1.5}
                  cy={1.5}
                  r={appSettings.gridDotRadius}
                  fill={gridColor}
                  opacity={gridOpacity}
                />
              )}
            </pattern>
          )}

          <marker
            id="rel-arrowhead"
            markerWidth="9"
            markerHeight="9"
            refX="8"
            refY="4.5"
            orient="auto"
          >
            <path d="M 1 1 L 8 4.5 L 1 8 Z" fill="#65a30d" />
          </marker>

          {memoizedRelMarkersDefs}

          {memoizedTextPathDefs}
        </defs>

        {effectiveGridVisible && (
          <rect
            id="canvas-bg-rect"
            x={0}
            y={0}
            width="100%"
            height="100%"
            fill="url(#mindmap-dot-grid)"
          />
        )}

        <g
          ref={worldGroupRef}
          transform={`translate(${renderedVpX}, ${renderedVpY}) scale(${renderedVpZoom})`}
        >
          {/* Подложки плагинов в мировых координатах (например, AQAL-компас и контуры кластеров) */}
          {canvasOverlays.map((ov) =>
            ov.renderWorldUnderlay ? (
              <React.Fragment key={`world-underlay-${ov.id}`}>
                {ov.renderWorldUnderlay({
                  canvasFolds,
                  doc,
                  editor,
                  isDark: isDarkTheme,
                  zoom: liveZoom,
                  spacePressed: forceCapturePanMode,
                  onOpenAttachedFiles,
                  onOpenInspectorTab,
                })}
              </React.Fragment>
            ) : null,
          )}

          <WorldLayersMemoGate
            deps={[
              worldDoc,
              visibleIds,
              visibleSet,
              hiddenGroups,
              branchCurves,
              organicTextGuides,
              branchRenderPaths,
              cloudBoundaryPaths,
              collapsedHiddenFreeByHost,
              semanticLod,
              renderZoom,
              invZoom,
              controlScale,
              ctrlInvZoom,
              isGentleZoom,
              gentleLandmarkIdSet,
              isSpeedMode,
              isDarkTheme,
              appSettings.uiControlScale,
              selectedSet,
              selectedRelSet,
              selectedNodeId,
              isMultiNodeSelection,
              detachingBranchSet,
              attentionMask,
              hoveredNodeId,
              directFrameHoverId,
              editingNodeId,
              editingDraft,
              editingRelId,
              onboardingNodeId,
              selectedImageRef,
              altKeyHeld,
              altHoveredJunctionId,
              freeAttachDragNodeIds,
              createBranchHitFreeNodeId,
              isViewportNonZero,
              t,
              format,
              onOpenAttachedFiles,
              onOpenInspectorTab,
              resolveGentleContentTextStyle,
            ]}
            render={() => (
              <>
          {/* Слой 0: Облачные границы (Cloud Boundaries) вокруг поддеревьев */}
          {(worldDoc.boundaries ?? []).map((b) => {
            if (hiddenGroups.has(b.nodeId)) return null;
            const cloud = cloudBoundaryPaths.get(b.id);
            if (!cloud) return null;
            return (
              <path
                key={`boundary-${b.id}`}
                className="cloud-boundary-path"
                d={cloud.pathD}
                opacity={attentionMask ? attentionMask.getBoundaryOpacity(b.nodeId) : undefined}
                fill={isDarkTheme ? tintForTheme(b.color, true) : b.fillColor}
                fillOpacity={isDarkTheme ? 0.42 : 0.46}
                stroke={adaptBranchColorForDark(b.color, isDarkTheme)}
                strokeWidth={2.5}
                strokeLinejoin="round"
                style={{ cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation();
                  const isMod = e.metaKey || e.ctrlKey;
                  if (e.shiftKey) {
                    editor.selectSiblingRange(b.nodeId, { orderMode: 'visual', additive: isMod });
                  } else if (isMod) {
                    editor.toggleNodeSelection(b.nodeId);
                  } else {
                    editor.selectNode(b.nodeId);
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  editor.toggleBoundary(b.nodeId);
                }}
              >
                <title>{t('Облачная граница (двойной клик — убрать)')}</title>
              </path>
            );
          })}

          {/* Слой 1: Ветки (органические сужающиеся в Organic-режиме, чистые линии в Speed-режиме) */}
          {visibleIds.map((id) => {
            const node = worldDoc.nodes[id];
            const renderPath = branchRenderPaths.get(id);
            if (!node || !node.parentId || !renderPath) return null;
            const parent = worldDoc.nodes[node.parentId];
            if (!parent) return null;

            const isSelected = selectedSet.has(id);
            const isDetaching = detachingBranchSet.has(id);
            const branchOpacity =
              (isDetaching ? 0.24 : 1) * (attentionMask ? attentionMask.getBranchOpacity(id) : 1);

            return (
              <BranchSvgRow
                key={`branch-${id}`}
                id={id}
                renderPath={renderPath}
                branchColor={node.style.branchColor}
                isDarkTheme={isDarkTheme}
                isSpeedMode={isSpeedMode}
                isParentCentral={parent.kind === 'central'}
                rootTopicIndex={
                  parent.id === worldDoc.rootIds[0] ? parent.childrenIds.indexOf(id) : undefined
                }
                branchOpacity={branchOpacity}
                isOnboarding={onboardingNodeId === id}
                isSelected={isSelected}
                isDetaching={isDetaching}
                invZoom={invZoom}
                onHoverEnter={enterNodeHover}
                onHoverLeave={scheduleLeaveNodeHover}
                onPointerDownNode={startNodeMove}
                onDoubleClickNode={tryStartInlineEdit}
              />
            );
          })}

          {/* Слой 1.5: Кривые стрелок связей (Relationships) — линии идут под блоками и центром, а подписи и пульты рисуются в Слое 4.5 поверх */}
          {(doc.relationships ?? []).map((rel) => {
            if (!visibleSet.has(rel.sourceNodeId) || !visibleSet.has(rel.targetNodeId)) {
              return null;
            }
            const src = doc.nodes[rel.sourceNodeId];
            const tgt = doc.nodes[rel.targetNodeId];
            if (!src || !tgt) return null;
            const { curve } = computeVisibleRelationshipCurve(doc, src, tgt, rel.curvatureOffset ?? -60);
            const pathD = cubicToSvgPath(curve);
            const isRelSelected = selectedRelSet.has(rel.id);

            const relColor = adaptBranchColorForDark(rel.color || '#65a30d', isDarkTheme);
            const lineStyle = rel.style?.lineStyle ?? 'dashed';
            const dashArray =
              lineStyle === 'solid' ? undefined : lineStyle === 'dotted' ? '2.5 5' : '8 5';
            const strokeW = rel.style?.strokeWidth ?? 2.5;
            const arrowEnds = rel.style?.arrowEnds ?? 'end';
            const markerEnd =
              arrowEnds === 'end' || arrowEnds === 'both'
                ? `url(#rel-arrow-end-${rel.id})`
                : undefined;
            const markerStart =
              arrowEnds === 'both' ? `url(#rel-arrow-start-${rel.id})` : undefined;

            return (
              <g
                key={`rel-${rel.id}`}
                className="relationship-edge"
                opacity={attentionMask ? attentionMask.getRelationshipOpacity(rel) : undefined}
              >
                {isRelSelected && (
                  <path
                    d={pathD}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={strokeW + 7}
                    strokeLinecap="round"
                    opacity={0.32}
                    pointerEvents="none"
                  />
                )}
                <path
                  d={pathD}
                  fill="none"
                  stroke={relColor}
                  strokeWidth={isRelSelected ? strokeW + 0.6 : strokeW}
                  strokeDasharray={dashArray}
                  strokeLinecap="round"
                  markerEnd={markerEnd}
                  markerStart={markerStart}
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={Math.max(16 * invZoom, strokeW + 8)}
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    editor.selectRelationship(rel.id, e.metaKey || e.ctrlKey);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    editor.startEditingRelationship(rel.id);
                  }}
                >
                  <title>
                    {t('Соединительная линия (клик — инспектор стиля и контента, двойной клик — текст)')}
                  </title>
                </path>
              </g>
            );
          })}

          {/* Живой предпросмотр проводимой связи */}
          {connectingSourceId && doc.nodes[connectingSourceId] && (
            <path
              d={cubicToSvgPath(
                computeVisibleRelationshipCurve(
                  doc,
                  doc.nodes[connectingSourceId]!,
                  validHoveredNodeId && validHoveredNodeId !== connectingSourceId
                    ? doc.nodes[validHoveredNodeId]!
                    : cursorWorld,
                  -60,
                ).curve,
              )}
              fill="none"
              stroke="#65a30d"
              strokeWidth={2.5}
              strokeDasharray="6 5"
              markerEnd="url(#rel-arrowhead)"
              pointerEvents="none"
            />
          )}

          {/* Предпросмотр вытягиваемой новой ветки (или примагничивания к свободному узлу) */}
          {rubberBandPreview && (
            <g opacity={0.86} pointerEvents="none">
              <path d={rubberBandPreview.pathD} fill={rubberBandPreview.color} />
              {rubberBandPreview.targetFreeNode ? (
                (() => {
                  const tgt = rubberBandPreview.targetFreeNode;
                  const dims = computeBoxDimensions(tgt, doc);
                  const rx = dims.width / 2 + 11;
                  const ry = dims.height / 2 + 11;
                  const shortTitle =
                    (tgt.text || resolveContentDisplaySummary(getNodeContent(tgt), tgt.fallbackRepresentation)).slice(0, 24) ||
                    t('свободный узел');
                  const label = format('🌿 Связать с «{title}»', { title: shortTitle });
                  const badgeW = Math.max(138, estimateTextWidth(label, 11.5, 'Inter', true) + 24);
                  return (
                    <g data-rubberband-free-target={tgt.id}>
                      <rect
                        x={tgt.geometry.x - rx}
                        y={tgt.geometry.y - ry}
                        width={rx * 2}
                        height={ry * 2}
                        rx={14}
                        fill="#10b981"
                        fillOpacity={0.14}
                        stroke="#10b981"
                        strokeWidth={2.6 * Math.min(1.4, invZoom)}
                        strokeDasharray="7 4"
                      />
                      <g transform={`translate(${tgt.geometry.x}, ${tgt.geometry.y - ry - 16})`}>
                        <rect x={-badgeW / 2} y={-11.5} width={badgeW} height={23} rx={11.5} fill="#10b981" />
                        <text
                          x={0}
                          y={4}
                          textAnchor="middle"
                          fontFamily="Inter, sans-serif"
                          fontSize={11.5}
                          fontWeight={700}
                          fill="#ffffff"
                        >
                          {label}
                        </text>
                      </g>
                    </g>
                  );
                })()
              ) : (
                rubberBandPreview.kind === 'box' && (
                  <rect
                    x={rubberBandPreview.end.x - 75}
                    y={rubberBandPreview.end.y - 22}
                    width={150}
                    height={44}
                    rx={9}
                    fill={lightenHex(rubberBandPreview.color, 0.85)}
                    stroke={rubberBandPreview.color}
                    strokeWidth={3}
                    strokeDasharray="6 4"
                  />
                )
              )}
            </g>
          )}

          {/* Слой 2: Прикреплённые к веткам изображения */}
          {visibleIds.map((id) => {
            const node = doc.nodes[id];
            if (!node || node.attachments.branchImages.length === 0) return null;
            return node.attachments.branchImages.map((img) => {
              const url = getCachedAssetObjectUrl(doc.id, img.assetId);
              const cx = node.geometry.x + img.offsetX;
              const cy = node.geometry.y + img.offsetY;
              const rot = img.rotation ?? 0;
              const isImgSelected =
                selectedSet.has(id) &&
                (isMultiNodeSelection ||
                  selectedImageRef?.imageId === img.id ||
                  (!selectedImageRef &&
                    node.attachments.branchImages[node.attachments.branchImages.length - 1]?.id ===
                      img.id));

              return (
                <g
                  key={`bimg-${img.id}`}
                  className="branch-image-item"
                  opacity={attentionMask ? attentionMask.getNodeOpacity(id) : undefined}
                  transform={`translate(${cx}, ${cy}) rotate(${rot})`}
                  onPointerDown={(e) => {
                    if (e.button === 1 || spacePressed) {
                      setDragState({
                        type: 'pan',
                        lastClientX: e.clientX,
                        lastClientY: e.clientY,
                      });
                      return;
                    }
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    const isMod = e.metaKey || e.ctrlKey;
                    if (e.shiftKey) {
                      e.preventDefault();
                      editor.selectSiblingRange(id, { orderMode: 'visual', additive: isMod });
                      return;
                    }
                    if (isMod) {
                      e.preventDefault();
                      editor.toggleNodeSelection(id);
                      return;
                    }
                    editor.selectNode(id);
                    if (node.locked) return;
                    setSelectedImageRef({ nodeId: id, imageId: img.id });
                    const startWorld = clientToWorld(e.clientX, e.clientY);
                    setDragState({
                      type: 'moveBranchImage',
                      nodeId: id,
                      imageId: img.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      startWorld,
                      initialOffsetX: img.offsetX,
                      initialOffsetY: img.offsetY,
                      moved: false,
                    });
                  }}
                  style={{ cursor: node.locked ? 'default' : 'move' }}
                >
                  <rect
                    x={-img.width / 2 - 3}
                    y={-img.height / 2 - 3}
                    width={img.width + 6}
                    height={img.height + 6}
                    rx={6}
                    fill={isDarkTheme ? '#182132' : '#ffffff'}
                    stroke={isImgSelected ? '#38bdf8' : isDarkTheme ? '#334155' : '#e2e8f0'}
                    strokeWidth={isImgSelected ? 2 : 1.5}
                  />
                  {url && (
                    <image
                      href={url}
                      x={-img.width / 2}
                      y={-img.height / 2}
                      width={img.width}
                      height={img.height}
                      preserveAspectRatio="xMidYMid meet"
                    />
                  )}
                </g>
              );
            });
          })}

          {/* Слой 3: Блоки (Box Branch) и Центральные идеи (Central Idea) */}
          {visibleIds.map((id) => {
            const node = doc.nodes[id];
            if (!node) return null;
            const isSelected = selectedSet.has(id);
            const isPrimarySingle = !isMultiNodeSelection && selectedNodeId === id;
            const isEditing = editingNodeId === id;
            const draftText = isEditing && editingDraft?.nodeId === id ? editingDraft.text : node.text;

            if (node.kind === 'box') {
              const dims = computeTextEditDimensions(node, draftText, doc);
              const rot = node.geometry.rotation ?? 0;
              const isFreeRoot = isFreeRootNode(doc, id);
              const isFrameless = isFramelessPresentationNode(node);
              const nodeContent = getNodeContent(node);
              const isConvertingPreview =
                Boolean(freeAttachDragNodeIds?.includes(id)) ||
                createBranchHitFreeNodeId === id;

              if (isFrameless) {
                const anchorId = isFreeRoot ? node.projection?.anchorNodeId : node.parentId;
                const anchorColor =
                  (anchorId ? doc.nodes[anchorId]?.style.branchColor : undefined) ??
                  node.style.branchColor ??
                  '#0284c7';
                const freeAccentColor = adaptBranchColorForDark(
                  node.style.branchColor || anchorColor,
                  isDarkTheme,
                );
                const freeTextColor = adaptTextColorForDark(node.style.textColor, isDarkTheme);
                const isDirectHovered = directFrameHoverId === id;

                return (
                  <g
                    key={`box-${id}`}
                    data-node-id={id}
                    data-sticky-id={isFreeRoot ? id : undefined}
                    data-sticky-content-type={nodeContent.type}
                    data-free-node="true"
                    className="frameless-mind-node sticky-leaflet-card free-canvas-node"
                    opacity={attentionMask ? attentionMask.getNodeOpacity(id) : undefined}
                    transform={`translate(${node.geometry.x.toFixed(1)}, ${node.geometry.y.toFixed(1)})${rot ? ` rotate(${rot.toFixed(1)})` : ''}`}
                    onPointerEnter={() => {
                      setDirectFrameHoverId(id);
                      enterNodeHover(id);
                    }}
                    onPointerLeave={() => {
                      setDirectFrameHoverId((prev) => (prev === id ? null : prev));
                      scheduleLeaveNodeHover(id);
                    }}
                    onMouseEnter={() => setDirectFrameHoverId(id)}
                    onMouseLeave={() => setDirectFrameHoverId((prev) => (prev === id ? null : prev))}
                    onPointerDown={(e) => startNodeMove(id, e)}
                    onDoubleClick={(e) => {
                      if (
                        nodeContent.type === 'audio' ||
                        nodeContent.type === 'video' ||
                        nodeContent.type === 'file'
                      ) {
                        return;
                      }
                      e.stopPropagation();
                      tryStartInlineEdit(id);
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <title>
                      {resolveContentDisplaySummary(nodeContent, node.fallbackRepresentation)}
                    </title>
                    <rect
                      x={-dims.width / 2 - 5}
                      y={-dims.height / 2 - 5}
                      width={dims.width + 10}
                      height={dims.height + 10}
                      rx={12}
                      fill={
                        isConvertingPreview
                          ? 'rgba(16, 185, 129, 0.1)'
                          : isSelected
                            ? isDarkTheme
                              ? 'rgba(56, 189, 248, 0.11)'
                              : 'rgba(2, 132, 199, 0.08)'
                            : isDirectHovered
                              ? isDarkTheme
                                ? 'rgba(148, 163, 184, 0.11)'
                                : 'rgba(15, 23, 42, 0.045)'
                              : 'transparent'
                      }
                    />
                    <ContentUnitWorldSvg
                      doc={doc}
                      editor={editor}
                      ownerId={node.id}
                      ownerKind="node"
                      content={nodeContent}
                      explicitFallback={node.fallbackRepresentation}
                      width={dims.width}
                      height={dims.height}
                      accentColor={freeAccentColor}
                      textColor={freeTextColor}
                      textStyle={resolveGentleContentTextStyle(node, isSelected || isDirectHovered || hoveredNodeId === id || isEditing)}
                      isDark={isDarkTheme}
                      surface="sticky-leaflet"
                      onOpenAttachedFiles={onOpenAttachedFiles}
                    />
                    {(isSelected || isDirectHovered || isConvertingPreview) && (
                      <rect
                        data-free-node-frame={
                          isConvertingPreview ? 'convert' : isSelected ? 'selected' : 'hover'
                        }
                        x={-dims.width / 2 - 5}
                        y={-dims.height / 2 - 5}
                        width={dims.width + 10}
                        height={dims.height + 10}
                        rx={12}
                        fill="none"
                        stroke={
                          isConvertingPreview
                            ? '#10b981'
                            : isSelected
                              ? '#38bdf8'
                              : isDarkTheme
                                ? 'rgba(125, 211, 252, 0.82)'
                                : 'rgba(2, 132, 199, 0.72)'
                        }
                        strokeWidth={isSelected || isConvertingPreview ? 2.2 : 1.7}
                        pointerEvents="none"
                      />
                    )}
                  </g>
                );
              }

              const x = node.geometry.x - dims.width / 2;
              const y = node.geometry.y - dims.height / 2;
              const strokeColor = isConvertingPreview
                ? '#10b981'
                : adaptBranchColorForDark(node.style.branchColor, isDarkTheme);
              const fill = adaptFillColorForDark(
                node.style.fillColor,
                node.style.branchColor,
                isDarkTheme,
                false,
              );
              const isStickyNote = node.presentation === 'sticky-note';
              const shapeGeom = buildBoxShapeGeometry(
                node.style.boxShape,
                x,
                y,
                dims.width,
                dims.height,
                0,
              );
              const selectionGeom =
                isSelected && !isEditing && !isPrimarySingle
                  ? buildBoxShapeGeometry(node.style.boxShape, x, y, dims.width, dims.height, 4)
                  : null;
              const textSpec = getBoxTextLayoutSpec(node.style.boxShape, dims.width, dims.height);

              return (
                <g
                  key={`box-${id}`}
                  data-node-id={id}
                  data-sticky-id={isFreeRoot ? id : undefined}
                  data-sticky-content-type={isFreeRoot ? nodeContent.type : undefined}
                  className={isStickyNote ? 'sticky-leaflet-card' : undefined}
                  opacity={attentionMask ? attentionMask.getNodeOpacity(id) : undefined}
                  transform={
                    rot
                      ? `rotate(${rot.toFixed(1)}, ${node.geometry.x.toFixed(1)}, ${node.geometry.y.toFixed(1)})`
                      : undefined
                  }
                  onPointerEnter={() => enterNodeHover(id)}
                  onPointerLeave={() => scheduleLeaveNodeHover(id)}
                  onPointerDown={(e) => startNodeMove(id, e)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    tryStartInlineEdit(id);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {selectionGeom && (
                    <path
                      d={selectionGeom.pathD}
                      fill="none"
                      stroke="#0284c7"
                      strokeWidth={2 * invZoom}
                      strokeLinejoin={selectionGeom.strokeLinejoin}
                      strokeDasharray={`${5 * invZoom} ${3 * invZoom}`}
                    />
                  )}
                  <path
                    d={shapeGeom.pathD}
                    fill={fill}
                    stroke={strokeColor}
                    strokeWidth={computeOpticalStrokeWidth(
                      isStickyNote ? (isSelected ? 2.3 : 1.7) : 3,
                      zoom,
                      isGentleZoom,
                      appSettings.uiControlScale,
                    )}
                    strokeLinejoin={shapeGeom.strokeLinejoin}
                  />
                  {shapeGeom.detailPathD &&
                    !shouldHideGentleMicroDetails(
                      zoom,
                      isGentleZoom,
                      isSelected || hoveredNodeId === id || isEditing,
                    ) && (
                    <path
                      d={shapeGeom.detailPathD}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isStickyNote ? 1.3 : 2}
                      strokeLinejoin="round"
                      opacity={0.78}
                      pointerEvents="none"
                    />
                  )}
                  {!isEditing &&
                    (isNonTextContent(node.content) ? (
                      <g
                        transform={`translate(${(node.geometry.x + textSpec.offsetX).toFixed(1)}, ${(node.geometry.y + textSpec.offsetY).toFixed(1)})`}
                      >
                        <ContentUnitWorldSvg
                          doc={doc}
                          editor={editor}
                          ownerId={node.id}
                          ownerKind="node"
                          content={node.content!}
                          explicitFallback={node.fallbackRepresentation}
                          width={Math.max(72, dims.width - 16)}
                          height={Math.max(36, dims.height - 12)}
                          accentColor={strokeColor}
                          textColor={adaptTextColorForDark(node.style.textColor, isDarkTheme)}
                          textStyle={resolveGentleContentTextStyle(node, isSelected || hoveredNodeId === id)}
                          isDark={isDarkTheme}
                          surface="node-box"
                          onOpenAttachedFiles={onOpenAttachedFiles}
                        />
                      </g>
                    ) : (
                      renderSvgMultilineText(
                        node,
                        dims,
                        isDarkTheme,
                        computeGentleTextOpacity(node.style.fontSize, zoom, {
                          isGentleZoom,
                          uiControlScale: appSettings.uiControlScale,
                          isProminent: isSelected || hoveredNodeId === id,
                          hasLandmark: gentleLandmarkIdSet.has(id),
                        }),
                      )
                    ))}
                </g>
              );
            }

            if (node.kind === 'central') {
              const dims = computeTextEditDimensions(node, draftText, doc);
              const { width: w, height: h } = dims;
              const rot = node.geometry.rotation ?? 0;
              const x = node.geometry.x - w / 2;
              const y = node.geometry.y - h / 2;
              const coverUrl = node.attachments.centralImageAssetId
                ? getCachedAssetObjectUrl(doc.id, node.attachments.centralImageAssetId)
                : undefined;
              const centralGeom = !coverUrl
                ? buildCentralShapeGeometry(node.style.centralShape, x, y, w, h, 0)
                : null;
              const centralInnerGeom = !coverUrl
                ? buildCentralShapeGeometry(node.style.centralShape, x, y, w, h, -3.2)
                : null;
              const centralSelectGeom =
                isSelected && !isEditing
                  ? buildCentralShapeGeometry(
                      coverUrl ? 'rounded' : node.style.centralShape,
                      x,
                      y,
                      w,
                      h,
                      8,
                    )
                  : null;
              const centralTextInnerW = coverUrl
                ? Math.max(96, w - 32)
                : getCentralTextInnerWidth(node.style.centralShape, w);

              return (
                <g
                  key={`central-${id}`}
                  data-map-center={id === worldDoc.rootIds[0] && isViewportNonZero ? true : undefined}
                  data-node-id={id}
                  opacity={attentionMask ? attentionMask.getNodeOpacity(id) : undefined}
                  transform={
                    Math.abs(rot) >= 0.05
                      ? `rotate(${rot.toFixed(1)}, ${node.geometry.x.toFixed(1)}, ${node.geometry.y.toFixed(1)})`
                      : undefined
                  }
                  onPointerEnter={() => enterNodeHover(id)}
                  onPointerLeave={() => scheduleLeaveNodeHover(id)}
                  onPointerDown={(e) => startNodeMove(id, e)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    tryStartInlineEdit(id);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {centralSelectGeom && (
                    <path
                      d={centralSelectGeom.pathD}
                      fill="none"
                      stroke="#0284c7"
                      strokeWidth={2 * invZoom}
                      strokeLinejoin={centralSelectGeom.strokeLinejoin}
                      strokeDasharray={`${6 * invZoom} ${4 * invZoom}`}
                    />
                  )}

                  {coverUrl ? (
                    <image
                      href={coverUrl}
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      preserveAspectRatio="xMidYMid meet"
                    />
                  ) : (
                    centralGeom &&
                    centralInnerGeom && (
                      <g>
                        <path
                          d={centralGeom.pathD}
                          fill={adaptFillColorForDark(
                            node.style.fillColor,
                            node.style.branchColor,
                            isDarkTheme,
                            true,
                          )}
                          stroke={adaptBranchColorForDark(node.style.branchColor, isDarkTheme)}
                          strokeWidth={computeOpticalStrokeWidth(
                            8,
                            zoom,
                            isGentleZoom,
                            appSettings.uiControlScale,
                          )}
                          strokeLinejoin={centralGeom.strokeLinejoin}
                        />
                        {!shouldHideGentleMicroDetails(
                          zoom,
                          isGentleZoom,
                          isSelected || hoveredNodeId === id || isEditing,
                        ) && (
                          <path
                            d={centralInnerGeom.pathD}
                            fill="none"
                            stroke={lightenHex(
                              adaptBranchColorForDark(node.style.branchColor, isDarkTheme),
                              isDarkTheme ? 0.36 : 0.55,
                            )}
                            strokeWidth={1.6}
                            strokeOpacity={isDarkTheme ? 0.55 : 0.72}
                            strokeLinejoin={centralInnerGeom.strokeLinejoin}
                            pointerEvents="none"
                          />
                        )}
                      </g>
                    )
                  )}

                  {!isEditing &&
                    (isNonTextContent(node.content) ? (
                      <g transform={`translate(${node.geometry.x.toFixed(1)}, ${node.geometry.y.toFixed(1)})`}>
                        <ContentUnitWorldSvg
                          doc={doc}
                          editor={editor}
                          ownerId={node.id}
                          ownerKind="node"
                          content={node.content!}
                          explicitFallback={node.fallbackRepresentation}
                          width={Math.max(88, centralTextInnerW)}
                          height={Math.max(48, h - 24)}
                          accentColor={adaptBranchColorForDark(node.style.branchColor, isDarkTheme)}
                          textColor={adaptTextColorForDark(node.style.textColor, isDarkTheme)}
                          textStyle={resolveGentleContentTextStyle(node, isSelected || hoveredNodeId === id)}
                          isDark={isDarkTheme}
                          surface="node-central"
                          onOpenAttachedFiles={onOpenAttachedFiles}
                        />
                      </g>
                    ) : (
                      renderSvgMultilineText(
                        node,
                        dims,
                        isDarkTheme,
                        computeGentleTextOpacity(node.style.fontSize, zoom, {
                          isGentleZoom,
                          uiControlScale: appSettings.uiControlScale,
                          isProminent: isSelected || hoveredNodeId === id,
                          hasLandmark: gentleLandmarkIdSet.has(id),
                        }),
                      )
                    ))}
                </g>
              );
            }

            return null;
          })}

          {/* Слой 4: Текст вдоль органических веток и развилки */}
          {visibleIds.map((id) => {
            const node = doc.nodes[id];
            if (!node) return null;
            const curve = branchCurves.get(id);
            const isEditing = editingNodeId === id;
            const hiddenFreeCount = collapsedHiddenFreeByHost.get(id) ?? 0;
            const hiddenCount =
              node.collapsed && node.childrenIds.length > 0
                ? getDescendantCount(doc, node.id)
                : 0;
            const iconPrefix = node.attachments.icons?.length
              ? node.attachments.icons.join('') + ' '
              : '';
            const hasRichContent = isNonTextContent(node.content);
            const displayLabel = hasRichContent
              ? `${iconPrefix}${resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation)}`
              : `${iconPrefix}${node.text}`;

            return (
              <g
                key={`labels-${id}`}
                opacity={attentionMask ? attentionMask.getNodeOpacity(id) : undefined}
              >
                {node.kind === 'organic' && curve && !isEditing && !isSpeedMode && hasRichContent && (
                  (() => {
                    const unitDims = measureNonTextContentUnit({
                      doc,
                      content: node.content!,
                      explicitFallback: node.fallbackRepresentation,
                      surface: 'node-organic',
                      textStyle: getNodeContentTextStyle(node),
                    });
                    const leftSide = isLeftHemisphere(curve);
                    const cx = leftSide
                      ? node.geometry.x + unitDims.width / 2 + 6
                      : node.geometry.x - unitDims.width / 2 - 6;
                    const cy = node.geometry.y - unitDims.height / 2 - 7;
                    const stroke = adaptBranchColorForDark(node.style.branchColor, isDarkTheme);
                    const bgFill = tintForTheme(node.style.branchColor, isDarkTheme);

                    return (
                      <g
                        className="organic-content-capsule"
                        data-node-content-capsule={id}
                        transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`}
                        style={{ cursor: 'pointer' }}
                        onPointerEnter={() => enterNodeHover(id)}
                        onPointerLeave={() => scheduleLeaveNodeHover(id)}
                        onPointerDown={(e) => startNodeMove(id, e)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          tryStartInlineEdit(id);
                        }}
                      >
                        <rect
                          x={-unitDims.width / 2}
                          y={-unitDims.height / 2}
                          width={unitDims.width}
                          height={unitDims.height}
                          rx={Math.min(18, unitDims.height / 2)}
                          fill={bgFill}
                          stroke={selectedSet.has(id) ? '#38bdf8' : stroke}
                          strokeWidth={selectedSet.has(id) ? 2.4 : 1.5}
                        />
                        <ContentUnitWorldSvg
                          doc={doc}
                          editor={editor}
                          ownerId={node.id}
                          ownerKind="node"
                          content={node.content!}
                          explicitFallback={node.fallbackRepresentation}
                          width={unitDims.width - 8}
                          height={unitDims.height - 6}
                          accentColor={stroke}
                          textColor={adaptTextColorForDark(node.style.textColor, isDarkTheme)}
                          textStyle={resolveGentleContentTextStyle(node, selectedSet.has(id) || hoveredNodeId === id)}
                          isDark={isDarkTheme}
                          surface="node-organic"
                        />
                      </g>
                    );
                  })()
                )}

                {node.kind === 'organic' && curve && isSpeedMode && (
                  (() => {
                    const measureNode =
                      isEditing && editingDraft?.nodeId === id
                        ? { ...node, text: editingDraft.text }
                        : node;
                    const pill = computeSpeedPillMetrics(doc, measureNode);
                    const pillFill = tintForTheme(node.style.branchColor, isDarkTheme);

                    return (
                      <g
                        className="speed-pill-node"
                        data-speed-pill-node={id}
                        data-onboarding-pill={onboardingNodeId === id || undefined}
                        style={{ cursor: 'pointer' }}
                        onPointerEnter={() => enterNodeHover(id)}
                        onPointerLeave={() => scheduleLeaveNodeHover(id)}
                        onPointerDown={(e) => startNodeMove(id, e)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          tryStartInlineEdit(id);
                        }}
                      >
                        <rect
                          x={pill.pillX}
                          y={pill.pillY}
                          width={pill.pillW}
                          height={pill.pillH}
                          rx={pill.pillH / 2}
                          fill={pillFill}
                          stroke={
                            selectedSet.has(id)
                              ? '#38bdf8'
                              : adaptBranchColorForDark(node.style.branchColor, isDarkTheme)
                          }
                          strokeWidth={computeOpticalStrokeWidth(
                            selectedSet.has(id) ? 3 : 1.8,
                            zoom,
                            isGentleZoom,
                            appSettings.uiControlScale,
                          )}
                        />
                        {!isEditing &&
                          (() => {
                            const pillTextOpacity = computeGentleTextOpacity(
                              pill.fontSize,
                              zoom,
                              {
                                isGentleZoom,
                                uiControlScale: appSettings.uiControlScale,
                                isProminent: selectedSet.has(id) || hoveredNodeId === id,
                                hasLandmark: gentleLandmarkIdSet.has(id),
                              },
                            );
                            return (
                              <text
                                x={pill.centerX}
                                y={node.geometry.y}
                                textAnchor="middle"
                                dominantBaseline="central"
                                fontFamily={`${node.style.fontFamily}, sans-serif`}
                                fontSize={pill.fontSize}
                                fontWeight={node.style.bold ? 700 : 550}
                                fontStyle={node.style.italic ? 'italic' : 'normal'}
                                fill={adaptTextColorForDark(node.style.textColor, isDarkTheme)}
                                fillOpacity={pillTextOpacity < 0.999 ? pillTextOpacity : undefined}
                                pointerEvents="none"
                              >
                                {pill.clippedLabel}
                              </text>
                            );
                          })()}
                      </g>
                    );
                  })()
                )}

                {node.kind === 'organic' &&
                  curve &&
                  !isEditing &&
                  !isSpeedMode &&
                  !hasRichContent &&
                  displayLabel.trim() &&
                  (() => {
                    const guide = organicTextGuides.get(id);
                    if (!guide) return null;
                    const organicTextOpacity = computeGentleTextOpacity(node.style.fontSize, zoom, {
                      isGentleZoom,
                      uiControlScale: appSettings.uiControlScale,
                      isProminent: selectedSet.has(id) || hoveredNodeId === id,
                      hasLandmark: gentleLandmarkIdSet.has(id),
                    });
                    return (
                      <text
                        data-selected-branch-label={id === selectedNodeId ? id : undefined}
                        fontFamily={`${node.style.fontFamily}, sans-serif`}
                        fontSize={node.style.fontSize}
                        fontWeight={node.style.bold ? 700 : 400}
                        fontStyle={node.style.italic ? 'italic' : 'normal'}
                        fill={adaptTextColorForDark(node.style.textColor, isDarkTheme)}
                        fillOpacity={organicTextOpacity < 0.999 ? organicTextOpacity : undefined}
                        textAnchor="middle"
                        style={{ cursor: 'pointer', userSelect: 'none' }}
                        onPointerEnter={() => enterNodeHover(id)}
                        onPointerLeave={() => scheduleLeaveNodeHover(id)}
                        onPointerDown={(e) => startNodeMove(id, e)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          tryStartInlineEdit(id);
                        }}
                      >
                        <textPath
                          href={`#live-tp-${id}`}
                          startOffset={guide.startOffsetPx.toFixed(1)}
                        >
                          {displayLabel}
                        </textPath>
                      </text>
                    );
                  })()}

                {node.childrenIds.length > 0 &&
                  (() => {
                    const isGizmoHost = activeGizmoNodeId === id && showGizmo;
                    const strokeColor = adaptBranchColorForDark(node.style.branchColor, isDarkTheme);
                    const parentNode = node.parentId ? doc.nodes[node.parentId] : undefined;
                    const exitDir: 1 | -1 =
                      node.kind === 'central' ? 1 : getNodeExitDirection(doc, id);

                    if (hiddenCount > 0) {
                      // Если пульт узла активен прямо сейчас — кнопка +N уже встроена в нижний слот BranchTargetGizmo
                      if (isGizmoHost) return null;

                      let badgeX: number;
                      let badgeY: number;
                      let stubFrom: Point | null = null;
                      let stubTo: Point | null = null;
                      const pillW = hiddenCount >= 100 ? 40 : hiddenCount >= 10 ? 34 : 30;

                      if (node.kind === 'central') {
                        const cDims = computeCentralDimensions(node);
                        badgeX = node.geometry.x;
                        badgeY = node.geometry.y + cDims.height / 2 + 6 * controlScale;
                      } else {
                        const outAnchor = getOutwardGizmoAnchor(node, parentNode, exitDir);
                        const effAngle = getEffectiveNodeGrowthAngle(doc, id);
                        const ux = Math.cos(effAngle);
                        const uy = Math.sin(effAngle);
                        const gap = 8 * controlScale;
                        const pillRadiusAlong =
                          ((Math.abs(ux) * pillW + Math.abs(uy) * 22) * controlScale) / 2;
                        badgeX = outAnchor.x + ux * (gap + pillRadiusAlong);
                        badgeY = outAnchor.y + uy * (gap + pillRadiusAlong);
                        stubFrom = outAnchor;
                        stubTo = { x: outAnchor.x + ux * gap, y: outAnchor.y + uy * gap };
                      }

                      return (
                        <g className="branch-fold-indicator is-collapsed">
                          {stubFrom !== null && stubTo !== null && (
                            <line
                              x1={stubFrom.x}
                              y1={stubFrom.y}
                              x2={stubTo.x}
                              y2={stubTo.y}
                              stroke={strokeColor}
                              strokeWidth={2.2}
                              strokeLinecap="round"
                              pointerEvents="none"
                            />
                          )}
                          <g
                            data-fold-toggle={id}
                            data-fold-state="collapsed"
                            transform={`translate(${badgeX.toFixed(1)}, ${badgeY.toFixed(1)}) scale(${controlScale.toFixed(2)})`}
                            style={{ cursor: 'pointer' }}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              editor.toggleCollapse(id, { recursive: e.altKey });
                            }}
                          >
                            <rect
                              x={-pillW / 2}
                              y={-11}
                              width={pillW}
                              height={22}
                              rx={11}
                              fill={isDarkTheme ? '#182132' : '#ffffff'}
                              stroke={strokeColor}
                              strokeWidth={2.2}
                            />
                            <text
                              x={0}
                              y={4}
                              textAnchor="middle"
                              fontSize={11}
                              fontWeight={700}
                              fill={isDarkTheme ? '#e6edf7' : '#0f172a'}
                              pointerEvents="none"
                            >
                              +{hiddenCount}
                            </text>
                            <title>
                              {format('Развернуть поддерево (+{count}) · ⌘/ (Alt+Клик — развернуть все вложенные ветви)', { count: hiddenCount })}
                            </title>
                          </g>
                        </g>
                      );
                    }

                    // Узел развёрнут и имеет дочерние ветки:
                    // по умолчанию на развилке отображается спокойный нейтральный символ пульта (микро-розетка из 4 точек),
                    // а при зажатом Alt он сменяется на инструмент сворачивания «−».
                    // Если Semantic LOD оптически втянул дочернюю листву, на этом же внешнем якоре уже стоит мембрана «·N».
                    if (
                      node.kind === 'central' ||
                      isGizmoHost ||
                      (semanticLod.retractedCountByHostId[id] ?? 0) > 0
                    ) {
                      return null;
                    }

                    const isFoldMode = altKeyHeld;
                    if (
                      !isFoldMode &&
                      shouldHideGentleMicroDetails(
                        zoom,
                        isGentleZoom,
                        selectedSet.has(id) || hoveredNodeId === id,
                      )
                    ) {
                      return null;
                    }
                    const outAnchor = getOutwardGizmoAnchor(node, parentNode, exitDir);
                    const isAltHovered = isFoldMode && altHoveredJunctionId === id;
                    const gizmoDotsColor = isDarkTheme ? '#cbd5e1' : '#475569';

                    return (
                      <g
                        className={`branch-fold-indicator is-expanded ${isFoldMode ? 'is-alt-fold' : 'is-gizmo-hub'}`}
                        data-fold-toggle={id}
                        data-fold-state="expanded"
                        data-junction-mode={isFoldMode ? 'fold' : 'gizmo'}
                        transform={`translate(${outAnchor.x.toFixed(1)}, ${outAnchor.y.toFixed(1)}) scale(${controlScale.toFixed(2)})`}
                        style={{ cursor: 'pointer' }}
                        opacity={isFoldMode ? 0.96 : 0.86}
                        onPointerEnter={(e) => {
                          if (e.altKey || altKeyHeldRef.current) {
                            setAltHoveredJunctionId(id);
                          } else {
                            enterNodeHover(id);
                          }
                        }}
                        onPointerLeave={() => {
                          if (altHoveredJunctionId === id) {
                            setAltHoveredJunctionId(null);
                          }
                          if (!altKeyHeldRef.current) {
                            scheduleLeaveNodeHover(id);
                          }
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (e.altKey || altKeyHeldRef.current) {
                            editor.toggleCollapse(id, { recursive: e.shiftKey });
                          } else {
                            editor.selectNode(id);
                            editor.setHoveredNode(id);
                          }
                        }}
                      >
                        {isAltHovered && (
                          <circle
                            cx={0}
                            cy={0}
                            r={11.2}
                            fill={strokeColor}
                            opacity={0.22}
                            pointerEvents="none"
                          />
                        )}
                        <circle
                          cx={0}
                          cy={0}
                          r={8}
                          fill={isDarkTheme ? '#151e2e' : '#ffffff'}
                          stroke={strokeColor}
                          strokeWidth={isFoldMode ? 1.85 : 1.65}
                        />
                        {isFoldMode ? (
                          <line
                            data-junction-icon="fold"
                            x1={-3.6}
                            y1={0}
                            x2={3.6}
                            y2={0}
                            stroke={isDarkTheme ? '#f8fafc' : '#0f172a'}
                            strokeWidth={2.05}
                            strokeLinecap="round"
                            pointerEvents="none"
                          />
                        ) : (
                          <g data-junction-icon="gizmo" pointerEvents="none" opacity={0.86}>
                            <circle cx={0} cy={0} r={0.75} fill={strokeColor} opacity={0.8} />
                            <circle cx={0} cy={-3.05} r={1.15} fill={gizmoDotsColor} />
                            <circle cx={3.05} cy={0} r={1.15} fill={gizmoDotsColor} />
                            <circle cx={0} cy={3.05} r={1.15} fill={gizmoDotsColor} />
                            <circle cx={-3.05} cy={0} r={1.15} fill={gizmoDotsColor} />
                          </g>
                        )}
                        <title>
                          {isFoldMode
                            ? t('Свернуть поддерево (Alt+Клик) · Alt+Shift+Клик — рекурсивно свернуть все вложенные ветви')
                            : t('Пульт ветки (наведите или кликните) · Зажмите Alt для инструмента сворачивания «−»')}
                        </title>
                      </g>
                    );
                  })()}

                {hiddenFreeCount > 0 &&
                  (() => {
                    const exitDir: 1 | -1 =
                      node.kind === 'central' ? 1 : getNodeExitDirection(doc, id);
                    const parentNode = node.parentId ? doc.nodes[node.parentId] : undefined;
                    const outAnchor = getOutwardGizmoAnchor(node, parentNode, exitDir);
                    const foldPillShift = hiddenCount > 0 ? 44 * controlScale : 8 * controlScale;
                    const bx = outAnchor.x + exitDir * (foldPillShift + 24 * controlScale);
                    const by = outAnchor.y;
                    const stroke = adaptBranchColorForDark(node.style.branchColor, isDarkTheme);
                    return (
                      <g
                        key={`collapsed-sticky-${id}`}
                        data-collapsed-sticky-host={id}
                        transform={`translate(${bx.toFixed(1)}, ${by.toFixed(1)}) scale(${controlScale.toFixed(2)})`}
                        style={{ cursor: 'pointer' }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          editor.toggleCollapse(id);
                        }}
                      >
                        <rect
                          x={-21}
                          y={-11}
                          width={42}
                          height={22}
                          rx={11}
                          fill={isDarkTheme ? '#3b2f13' : '#fef9c3'}
                          stroke={stroke}
                          strokeWidth={1.8}
                        />
                        <text
                          x={0}
                          y={4}
                          textAnchor="middle"
                          fontFamily="Inter, sans-serif"
                          fontSize={10.5}
                          fontWeight={700}
                          fill={isDarkTheme ? '#fef08a' : '#713f12'}
                        >
                          🗒 {hiddenFreeCount}
                        </text>
                        <title>
                          {format('Рядом со свёрнутой веткой скрыто свободных узлов: {count} (нажмите, чтобы развернуть)', { count: hiddenFreeCount })}
                        </title>
                      </g>
                    );
                  })()}
              </g>
            );
          })}

          {/* Слой 4.5: Подписи, изображения, бейджи и элементы управления связей (поверх Центральной идеи и блоков) */}
          {(doc.relationships ?? []).map((rel) => {
            if (!visibleSet.has(rel.sourceNodeId) || !visibleSet.has(rel.targetNodeId)) {
              return null;
            }
            const src = doc.nodes[rel.sourceNodeId];
            const tgt = doc.nodes[rel.targetNodeId];
            if (!src || !tgt) return null;
            const { midPoint } = computeRelationshipCurve(src, tgt, rel.curvatureOffset ?? -60);
            const isRelSelected = selectedRelSet.has(rel.id);
            const isSingleRelSelected =
              isRelSelected && selectedRelIds.length === 1 && selectedNodeIds.length === 0;
            const isEditingThisRel = editingRelId === rel.id;

            const relColor = adaptBranchColorForDark(rel.color || '#65a30d', isDarkTheme);
            const relIcons = rel.attachments?.icons ?? [];
            const iconPrefix =
              relIcons.length > 0 ? relIcons.join('') + (rel.label ? ' ' : '') : '';
            const fullRelText = `${iconPrefix}${rel.label ?? ''}`;
            const hasRelLabel = fullRelText.trim().length > 0;
            const relFontSize = rel.style?.fontSize ?? 12.5;
            const relFontFamily = rel.style?.fontFamily ?? 'Inter';
            const relBold = rel.style?.bold ?? true;
            const relItalic = rel.style?.italic ?? false;
            const relTextColor = adaptTextColorForDark(rel.style?.textColor, isDarkTheme);
            const relPillFill = adaptFillColorForDark(
              rel.style?.fillColor,
              relColor,
              isDarkTheme,
              false,
            );

            const relLines = hasRelLabel ? fullRelText.split(/\r?\n/) : [];
            const maxLineW = relLines.reduce(
              (acc, line) =>
                Math.max(
                  acc,
                  estimateTextWidth(line, relFontSize, relFontFamily, relBold, relItalic),
                ),
              0,
            );
            const pillW = hasRelLabel ? Math.max(58, maxLineW + 24) : 0;
            const lineH = relFontSize * 1.28;
            const pillH = hasRelLabel ? Math.max(24, relLines.length * lineH + 10) : 0;

            const hasRelNotes = Boolean(rel.attachments?.notesHtml);
            const hasRelFiles = (rel.attachments?.attachedFiles?.length ?? 0) > 0;
            const hasRelLinks = (rel.attachments?.links?.length ?? 0) > 0;
            const relImages = rel.attachments?.branchImages ?? [];
            const relBadgeCount =
              (hasRelNotes ? 1 : 0) + (hasRelFiles ? 1 : 0) + (hasRelLinks ? 1 : 0);

            if (
              !hasRelLabel &&
              relBadgeCount === 0 &&
              relImages.length === 0 &&
              !isSingleRelSelected
            ) {
              return null;
            }

            return (
              <g
                key={`rel-overlay-${rel.id}`}
                className="relationship-overlay"
                opacity={attentionMask ? attentionMask.getRelationshipOpacity(rel) : undefined}
              >
                {/* Прикреплённые к соединительной линии изображения */}
                {relImages.map((img) => {
                  const url = getCachedAssetObjectUrl(doc.id, img.assetId);
                  const cx = midPoint.x + img.offsetX;
                  const cy = midPoint.y + img.offsetY;
                  const rot = img.rotation ?? 0;
                  return (
                    <g
                      key={`rel-img-${img.id}`}
                      className="relationship-image-item"
                      transform={`translate(${cx}, ${cy}) rotate(${rot})`}
                      style={{ cursor: 'move' }}
                      onPointerDown={(e) => {
                        if (e.button === 1 || spacePressed) {
                          setDragState({
                            type: 'pan',
                            lastClientX: e.clientX,
                            lastClientY: e.clientY,
                          });
                          return;
                        }
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        editor.selectRelationship(rel.id, e.metaKey || e.ctrlKey);
                        if (e.metaKey || e.ctrlKey) return;
                        const startWorld = clientToWorld(e.clientX, e.clientY);
                        setDragState({
                          type: 'moveRelImage',
                          relId: rel.id,
                          imageId: img.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          startWorld,
                          initialOffsetX: img.offsetX,
                          initialOffsetY: img.offsetY,
                          moved: false,
                        });
                      }}
                    >
                      <rect
                        x={-img.width / 2 - 3}
                        y={-img.height / 2 - 3}
                        width={img.width + 6}
                        height={img.height + 6}
                        rx={6}
                        fill={isDarkTheme ? '#182132' : '#ffffff'}
                        stroke={isRelSelected ? '#38bdf8' : relColor}
                        strokeWidth={isRelSelected ? 2 : 1.5}
                      />
                      {url && (
                        <image
                          href={url}
                          x={-img.width / 2}
                          y={-img.height / 2}
                          width={img.width}
                          height={img.height}
                          preserveAspectRatio="xMidYMid meet"
                        />
                      )}
                    </g>
                  );
                })}

                {/* Пилюля текста и иконок связи */}
                {hasRelLabel && !isEditingThisRel && (
                  <g
                    className="relationship-label-pill"
                    transform={`translate(${midPoint.x}, ${midPoint.y})`}
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      editor.selectRelationship(rel.id, e.metaKey || e.ctrlKey);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      editor.startEditingRelationship(rel.id);
                    }}
                  >
                    <rect
                      x={-pillW / 2}
                      y={-pillH / 2}
                      width={pillW}
                      height={pillH}
                      rx={Math.min(13, pillH / 2)}
                      fill={relPillFill}
                      stroke={isRelSelected ? '#0284c7' : relColor}
                      strokeWidth={isRelSelected ? 2.2 : 1.5}
                    />
                    <text
                      textAnchor="middle"
                      fontFamily={`${relFontFamily}, sans-serif`}
                      fontSize={relFontSize}
                      fontWeight={relBold ? 700 : 500}
                      fontStyle={relItalic ? 'italic' : 'normal'}
                      fill={relTextColor}
                      pointerEvents="none"
                    >
                      {relLines.map((line, idx) => {
                        const startY =
                          -(relLines.length * lineH) / 2 + relFontSize * 0.86 + idx * lineH;
                        return (
                          <tspan key={idx} x={0} y={startY}>
                            {line || '\u00A0'}
                          </tspan>
                        );
                      })}
                    </text>
                  </g>
                )}

                {/* Бейджи вложений связи (📝 заметка, 📎 файлы, 🔗 ссылки) */}
                {relBadgeCount > 0 && !isEditingThisRel && (
                  <g
                    className="relationship-badges"
                    transform={`translate(${
                      hasRelLabel
                        ? midPoint.x + pillW / 2 + 13 * controlScale
                        : midPoint.x - ((relBadgeCount - 1) * 23 * controlScale) / 2
                    }, ${hasRelLabel ? midPoint.y : midPoint.y - 16 * controlScale}) scale(${controlScale.toFixed(2)})`}
                  >
                    {hasRelNotes && (
                      <g
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          editor.selectRelationship(rel.id);
                          onOpenInspectorTab('content');
                        }}
                      >
                        <rect
                          x={-10}
                          y={-10}
                          width={20}
                          height={18}
                          rx={5}
                          fill={isDarkTheme ? '#2c2512' : '#fef9c3'}
                          stroke="#eab308"
                          strokeWidth={1.2}
                        />
                        <text x={0} y={3} textAnchor="middle" fontSize={11}>
                          📝
                        </text>
                        <title>{t('Открыть заметку связи')}</title>
                      </g>
                    )}

                    {hasRelFiles && (
                      <g
                        transform={`translate(${hasRelNotes ? 23 : 0}, 0)`}
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          editor.selectRelationship(rel.id);
                          const files = rel.attachments?.attachedFiles ?? [];
                          if (onOpenAttachedFiles && files.length > 0) {
                            onOpenAttachedFiles(files, 0, rel.label || t('Соединительная линия'));
                          } else {
                            onOpenInspectorTab('content');
                          }
                        }}
                      >
                        <rect
                          x={-10}
                          y={-10}
                          width={20}
                          height={18}
                          rx={5}
                          fill={isDarkTheme ? '#291a3a' : '#f3e8ff'}
                          stroke="#a855f7"
                          strokeWidth={1.2}
                        />
                        <text x={0} y={3} textAnchor="middle" fontSize={11}>
                          📎
                        </text>
                        <title>
                          {format('Прикреплённые файлы ({count})', { count: rel.attachments?.attachedFiles?.length ?? 0 })}
                        </title>
                      </g>
                    )}

                    {hasRelLinks && (
                      <g
                        transform={`translate(${
                          (hasRelNotes ? 23 : 0) + (hasRelFiles ? 23 : 0)
                        }, 0)`}
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          const firstWeb = rel.attachments?.links.find((l) => l.kind === 'WEB');
                          if (firstWeb && /^https?:\/\//i.test(firstWeb.url)) {
                            window.open(firstWeb.url, '_blank', 'noopener,noreferrer');
                          } else {
                            editor.selectRelationship(rel.id);
                            onOpenInspectorTab('content');
                          }
                        }}
                      >
                        <rect
                          x={-10}
                          y={-10}
                          width={20}
                          height={18}
                          rx={5}
                          fill={isDarkTheme ? '#13283c' : '#e0f2fe'}
                          stroke="#38bdf8"
                          strokeWidth={1.2}
                        />
                        <text x={0} y={3} textAnchor="middle" fontSize={11}>
                          🔗
                        </text>
                        <title>{rel.attachments?.links[0]?.url}</title>
                      </g>
                    )}
                  </g>
                )}

                {/* Интерактивный пульт и ручка изгиба для выделенной связи */}
                {isSingleRelSelected && !isEditingThisRel && (
                  <>
                    {/* Ручка изменения кривизны дуги */}
                    <g
                      className="relationship-curvature-handle"
                      transform={`translate(${midPoint.x}, ${
                        hasRelLabel ? midPoint.y + pillH / 2 + 12 * ctrlInvZoom : midPoint.y
                      })`}
                      style={{ cursor: 'grab' }}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        editor.beginTransaction('Изгиб соединительной линии');
                        setDragState({ type: 'bendRelationship', relId: rel.id });
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        editor.updateRelationshipCurvature(rel.id, -60);
                      }}
                    >
                      <circle
                        cx={0}
                        cy={0}
                        r={6.5 * ctrlInvZoom}
                        fill="#ffffff"
                        stroke="#0284c7"
                        strokeWidth={2.2 * ctrlInvZoom}
                      />
                      <title>{t('Потяните для изменения дуги (двойной клик — сбросить изгиб)')}</title>
                    </g>

                    {/* Компактная панель быстрых действий со связью */}
                    {(() => {
                      const showPolesBtn = isTensionRelationship(rel);
                      const barW = (showPolesBtn ? 215 : 188) * ctrlInvZoom;
                      return (
                    <g
                      className="relationship-quick-bar"
                      transform={`translate(${midPoint.x - (showPolesBtn ? 13.5 * ctrlInvZoom : 0)}, ${
                        midPoint.y - (hasRelLabel ? pillH / 2 + 22 * ctrlInvZoom : 26 * ctrlInvZoom)
                      })`}
                    >
                      <rect
                        x={-94 * ctrlInvZoom}
                        y={-13 * ctrlInvZoom}
                        width={barW}
                        height={26 * ctrlInvZoom}
                        rx={13 * ctrlInvZoom}
                        fill={isDarkTheme ? '#171e2c' : '#ffffff'}
                        stroke={isDarkTheme ? '#334155' : '#cbd5e1'}
                        strokeWidth={1.3 * ctrlInvZoom}
                      />
                      {/* Подписать текст */}
                      <g
                        transform={`translate(${-77 * ctrlInvZoom}, 0)`}
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          editor.startEditingRelationship(rel.id);
                        }}
                      >
                        <circle
                          cx={0}
                          cy={0}
                          r={10 * ctrlInvZoom}
                          fill={isDarkTheme ? '#162c44' : '#eff6ff'}
                        />
                        <text
                          x={0}
                          y={3.8 * ctrlInvZoom}
                          textAnchor="middle"
                          fontSize={11.5 * ctrlInvZoom}
                          fill={isDarkTheme ? '#38bdf8' : '#0284c7'}
                          fontWeight={700}
                        >
                          ✎
                        </text>
                        <title>{t('Подписать связь (F2)')}</title>
                      </g>

                      <g transform={`translate(${-14 * ctrlInvZoom},0) scale(${ctrlInvZoom})`}>
                        <RelationshipDirectionControl
                          editor={editor}
                          rel={rel}
                          source={src}
                          target={tgt}
                          dark={isDarkTheme}
                        />
                      </g>

                      {/* Открыть вкладку контента (заметки, файлы, ссылки, картинки) */}
                      <g
                        transform={`translate(${50 * ctrlInvZoom}, 0)`}
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenInspectorTab('content');
                        }}
                      >
                        <circle
                          cx={0}
                          cy={0}
                          r={10 * ctrlInvZoom}
                          fill={isDarkTheme ? '#291a3a' : '#faf5ff'}
                        />
                        <text
                          x={0}
                          y={3.8 * ctrlInvZoom}
                          textAnchor="middle"
                          fontSize={11 * ctrlInvZoom}
                        >
                          📎
                        </text>
                        <title>{t('Заметки, файлы и вложения связи')}</title>
                      </g>

                      {/* Удалить связь */}
                      <g
                        transform={`translate(${77 * ctrlInvZoom}, 0)`}
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          editor.removeRelationships([rel.id]);
                        }}
                      >
                        <circle
                          cx={0}
                          cy={0}
                          r={10 * ctrlInvZoom}
                          fill={isDarkTheme ? '#3a1b22' : '#fee2e2'}
                        />
                        <text
                          x={0}
                          y={3.8 * ctrlInvZoom}
                          textAnchor="middle"
                          fontSize={12.5 * ctrlInvZoom}
                          fill={isDarkTheme ? '#f87171' : '#dc2626'}
                          fontWeight={700}
                        >
                          ×
                        </text>
                        <title>{t('Удалить связь (Delete)')}</title>
                      </g>

                      {showPolesBtn && (
                        <g
                          transform={`translate(${104 * ctrlInvZoom}, 0)`}
                          style={{ cursor: 'pointer' }}
                          data-testid="relationship-open-tension-poles"
                          onClick={(e) => {
                            e.stopPropagation();
                            editor.initializeTensionPolesFromRelationship(rel.id);
                          }}
                        >
                          <circle
                            cx={0}
                            cy={0}
                            r={10 * ctrlInvZoom}
                            fill={isDarkTheme ? '#3b2408' : '#fef3c7'}
                          />
                          <text
                            x={0}
                            y={3.8 * ctrlInvZoom}
                            textAnchor="middle"
                            fontSize={11 * ctrlInvZoom}
                            fill={isDarkTheme ? '#fbbf24' : '#b45309'}
                            fontWeight={700}
                          >
                            ⚖
                          </text>
                          <title>{t('Разобрать противоречие на арене ⚖ Полюса')}</title>
                        </g>
                      )}
                    </g>
                      );
                    })()}
                  </>
                )}
              </g>
            );
          })}
              </>
            )}
          />

          {/* Слой 5: Контрольные точки кривых Безье */}
          {visibleIds.map((id) => {
            const node = doc.nodes[id];
            if (!node || node.locked) return null;
            const showForNode =
              doc.settings.controlPointsVisible || (!isMultiNodeSelection && selectedNodeId === id);
            if (!showForNode) return null;
            const curve = branchCurves.get(id);
            if (!curve) return null;

            return (
              <ControlPointsOverlay
                key={`cp-${id}`}
                nodeId={id}
                curve={curve}
                zoom={zoom}
                controlScale={controlScale}
                onStartControlDrag={(nodeId, pointIndex) => {
                  editor.selectNode(nodeId);
                  editor.beginTransaction('Изменение изгиба ветки');
                  setDragState({ type: 'controlPoint', nodeId, pointIndex });
                }}
                onResetControlPoints={(nodeId) => editor.resetControlPoints(nodeId)}
              />
            );
          })}

          {/* Слой 5.4: Универсальная рамка трансформации блочного/свободного узла и центральной идеи (4 угла масштабирования + вращение + Quick Look) */}
          {(() => {
            const hostNodeId =
              dragState?.type === 'resizeNode' || dragState?.type === 'rotateNode'
                ? dragState.nodeId
                : isMultiNodeSelection
                  ? null
                  : selectedNodeId;
            if (!hostNodeId || !visibleSet.has(hostNodeId) || editingNodeId) return null;
            if (
              selectedImageRef?.nodeId === hostNodeId ||
              dragState?.type === 'resizeBranchImage' ||
              dragState?.type === 'rotateBranchImage' ||
              dragState?.type === 'moveBranchImage'
            ) {
              return null;
            }
            const hostNode = doc.nodes[hostNodeId];
            if (!hostNode || hostNode.locked || (hostNode.kind !== 'box' && hostNode.kind !== 'central')) {
              return null;
            }

            const dims =
              hostNode.kind === 'central'
                ? computeCentralDimensions(hostNode)
                : computeBoxDimensions(hostNode, doc);
            const cx = hostNode.geometry.x;
            const cy = hostNode.geometry.y;
            const rot = hostNode.geometry.rotation ?? 0;
            const rotRad = (rot * Math.PI) / 180;
            const halfW = dims.width / 2 + 4;
            const halfH = dims.height / 2 + 4;
            const handleSize = 10 * ctrlInvZoom;
            const rotStemTopY = -halfH - 24 * ctrlInvZoom;
            const rotKnobR = 7.5 * ctrlInvZoom;
            const canRotate = hostNode.kind === 'box' || hostNode.kind === 'central';
            const fullImageAssetId = resolveNodeFullImageAssetId(hostNode);
            const proportionalByDefault =
              hostNode.presentation === 'frameless-media' ||
              hostNode.content?.type === 'image' ||
              Boolean(hostNode.kind === 'central' && hostNode.attachments.centralImageAssetId);

            const corners: Array<{
              key: string;
              sx: 1 | -1;
              sy: 1 | -1;
              cursor: string;
            }> = [
              { key: 'nw', sx: -1, sy: -1, cursor: 'nwse-resize' },
              { key: 'ne', sx: 1, sy: -1, cursor: 'nesw-resize' },
              { key: 'se', sx: 1, sy: 1, cursor: 'nwse-resize' },
              { key: 'sw', sx: -1, sy: 1, cursor: 'nesw-resize' },
            ];

            const isTransforming =
              dragState?.type === 'resizeNode' || dragState?.type === 'rotateNode';

            return (
              <g
                className="node-transform-gizmo"
                data-node-transform-gizmo={hostNodeId}
                transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${rot.toFixed(1)})`}
              >
                <rect
                  x={-halfW}
                  y={-halfH}
                  width={halfW * 2}
                  height={halfH * 2}
                  rx={hostNode.kind === 'central' ? 14 : 8}
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth={1.6 * invZoom}
                  strokeDasharray={`${5 * invZoom} ${3 * invZoom}`}
                  pointerEvents="none"
                />

                {canRotate && (
                  <>
                    <line
                      x1={0}
                      y1={-halfH}
                      x2={0}
                      y2={rotStemTopY + rotKnobR}
                      stroke="#0284c7"
                      strokeWidth={1.6 * invZoom}
                      pointerEvents="none"
                    />
                    <g
                      className="node-rotate-handle"
                      data-node-rotate-handle={hostNodeId}
                      transform={`translate(0, ${rotStemTopY})`}
                      style={{ cursor: 'grab' }}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        editor.selectNode(hostNodeId);
                        editor.beginTransaction('Поворот узла');
                        const startWorld = clientToWorld(e.clientX, e.clientY);
                        const startPointerDeg =
                          (Math.atan2(startWorld.y - cy, startWorld.x - cx) * 180) / Math.PI;
                        setDragState({
                          type: 'rotateNode',
                          nodeId: hostNodeId,
                          centerWorld: { x: cx, y: cy },
                          startPointerDeg,
                          initialRotation: rot,
                        });
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        editor.setNodeRotation(hostNodeId, 0);
                      }}
                    >
                      <circle
                        cx={0}
                        cy={0}
                        r={rotKnobR}
                        fill="#ffffff"
                        stroke="#0284c7"
                        strokeWidth={2 * ctrlInvZoom}
                      />
                      <path
                        d={`M ${-3.2 * ctrlInvZoom} ${-0.8 * ctrlInvZoom} A ${3.4 * ctrlInvZoom} ${3.4 * ctrlInvZoom} 0 1 1 ${2.6 * ctrlInvZoom} ${2.2 * ctrlInvZoom}`}
                        fill="none"
                        stroke="#0284c7"
                        strokeWidth={1.5 * ctrlInvZoom}
                        strokeLinecap="round"
                        pointerEvents="none"
                      />
                      <path
                        d={`M ${1.1 * ctrlInvZoom} ${2.6 * ctrlInvZoom} L ${3.2 * ctrlInvZoom} ${2.5 * ctrlInvZoom} L ${2.9 * ctrlInvZoom} ${0.4 * ctrlInvZoom}`}
                        fill="none"
                        stroke="#0284c7"
                        strokeWidth={1.4 * ctrlInvZoom}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        pointerEvents="none"
                      />
                      <title>
                        {t('Потяните для вращения узла (Shift — шаг 15°, двойной клик — сбросить в 0°)')}
                      </title>
                    </g>
                  </>
                )}

                {fullImageAssetId && !isTransforming && (
                  <g
                    className="node-quick-look-trigger"
                    data-node-quick-look={hostNodeId}
                    transform={`translate(${halfW - 14 * ctrlInvZoom}, ${-halfH - 14 * ctrlInvZoom}) rotate(${-rot})`}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setQuickLookNodeId(hostNodeId);
                    }}
                  >
                    <circle
                      cx={0}
                      cy={0}
                      r={10.5 * ctrlInvZoom}
                      fill={isDarkTheme ? '#0f172a' : '#ffffff'}
                      stroke="#0284c7"
                      strokeWidth={1.7 * ctrlInvZoom}
                    />
                    <text
                      x={0}
                      y={3.6 * ctrlInvZoom}
                      textAnchor="middle"
                      fontSize={10.5 * ctrlInvZoom}
                      pointerEvents="none"
                    >
                      🔍
                    </text>
                    <title>{t('Открыть полноразмерное изображение (Quick Look)')}</title>
                  </g>
                )}

                {corners.map((c) => (
                  <rect
                    key={c.key}
                    className={`node-resize-handle handle-${c.key}`}
                    data-node-resize-handle={`${hostNodeId}:${c.key}`}
                    x={c.sx * halfW - handleSize / 2}
                    y={c.sy * halfH - handleSize / 2}
                    width={handleSize}
                    height={handleSize}
                    rx={2.2 * invZoom}
                    fill="#ffffff"
                    stroke="#0284c7"
                    strokeWidth={2 * invZoom}
                    style={{ cursor: c.cursor }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      editor.selectNode(hostNodeId);
                      editor.beginTransaction('Изменение размера узла');
                      const startWorld = clientToWorld(e.clientX, e.clientY);
                      const vx = startWorld.x - cx;
                      const vy = startWorld.y - cy;
                      const lx0 = vx * Math.cos(rotRad) + vy * Math.sin(rotRad);
                      const ly0 = -vx * Math.sin(rotRad) + vy * Math.cos(rotRad);
                      const d0x = c.sx * (dims.width / 2);
                      const d0y = c.sy * (dims.height / 2);
                      const startDiagProj = Math.max(1, lx0 * d0x + ly0 * d0y);
                      setDragState({
                        type: 'resizeNode',
                        nodeId: hostNodeId,
                        centerWorld: { x: cx, y: cy },
                        rotationRad: rotRad,
                        initialWidth: dims.width,
                        initialHeight: dims.height,
                        cornerSignX: c.sx,
                        cornerSignY: c.sy,
                        startDiagProj,
                        proportionalByDefault,
                      });
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      editor.resetNodeSizeAndRotation([hostNodeId]);
                    }}
                  >
                    <title>
                      {proportionalByDefault
                        ? t('Потяните для пропорционального масштабирования (Shift — свободные пропорции, двойной клик — сброс)')
                        : t('Потяните для изменения габаритов (Shift — сохранить пропорции, двойной клик — сброс)')}
                    </title>
                  </rect>
                ))}

                {isTransforming && (
                  <g
                    transform={`translate(0, ${halfH + 16 * invZoom}) rotate(${-rot})`}
                    pointerEvents="none"
                  >
                    <rect
                      x={-52 * invZoom}
                      y={-10 * invZoom}
                      width={104 * invZoom}
                      height={20 * invZoom}
                      rx={10 * invZoom}
                      fill="#0f172a"
                      fillOpacity={0.86}
                    />
                    <text
                      x={0}
                      y={3.5 * invZoom}
                      textAnchor="middle"
                      fontSize={11 * invZoom}
                      fontWeight={600}
                      fill="#ffffff"
                    >
                      {dragState.type === 'rotateNode'
                        ? `${Math.round(rot)}°`
                        : `${Math.round(dims.width)} × ${Math.round(dims.height)}`}
                    </text>
                  </g>
                )}
              </g>
            );
          })()}

          {/* Слой 5.5: Рамка трансформации изображения (4 угловых ресайз-хэндлера + ручка вращения) */}
          {(() => {
            const hostNodeId =
              dragState?.type === 'resizeBranchImage' ||
              dragState?.type === 'rotateBranchImage' ||
              dragState?.type === 'moveBranchImage'
                ? dragState.nodeId
                : isMultiNodeSelection
                  ? null
                  : selectedNodeId;
            if (!hostNodeId || !visibleSet.has(hostNodeId) || editingNodeId) return null;
            const hostNode = doc.nodes[hostNodeId];
            if (!hostNode || hostNode.locked || hostNode.attachments.branchImages.length === 0) {
              return null;
            }
            if (
              (hostNode.kind === 'box' || hostNode.kind === 'central') &&
              selectedImageRef?.nodeId !== hostNodeId &&
              dragState?.type !== 'resizeBranchImage' &&
              dragState?.type !== 'rotateBranchImage' &&
              dragState?.type !== 'moveBranchImage'
            ) {
              return null;
            }

            const activeImgId =
              dragState?.type === 'resizeBranchImage' ||
              dragState?.type === 'rotateBranchImage' ||
              dragState?.type === 'moveBranchImage'
                ? dragState.imageId
                : selectedImageRef?.nodeId === hostNodeId
                  ? selectedImageRef.imageId
                  : hostNode.attachments.branchImages[hostNode.attachments.branchImages.length - 1]
                      ?.id;
            const img = hostNode.attachments.branchImages.find((b) => b.id === activeImgId);
            if (!img) return null;

            const cx = hostNode.geometry.x + img.offsetX;
            const cy = hostNode.geometry.y + img.offsetY;
            const rot = img.rotation ?? 0;
            const rotRad = (rot * Math.PI) / 180;
            const halfW = img.width / 2 + 3;
            const halfH = img.height / 2 + 3;
            const handleSize = 10 * ctrlInvZoom;
            const rotStemTopY = -halfH - 24 * ctrlInvZoom;
            const rotKnobR = 7.5 * ctrlInvZoom;

            const corners: Array<{
              key: string;
              sx: 1 | -1;
              sy: 1 | -1;
              cursor: string;
            }> = [
              { key: 'nw', sx: -1, sy: -1, cursor: 'nwse-resize' },
              { key: 'ne', sx: 1, sy: -1, cursor: 'nesw-resize' },
              { key: 'se', sx: 1, sy: 1, cursor: 'nwse-resize' },
              { key: 'sw', sx: -1, sy: 1, cursor: 'nesw-resize' },
            ];

            const isTransforming =
              dragState?.type === 'resizeBranchImage' || dragState?.type === 'rotateBranchImage';

            return (
              <g
                className="branch-image-transform-gizmo"
                transform={`translate(${cx}, ${cy}) rotate(${rot})`}
              >
                <rect
                  x={-halfW}
                  y={-halfH}
                  width={halfW * 2}
                  height={halfH * 2}
                  rx={6}
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth={1.6 * invZoom}
                  strokeDasharray={`${5 * invZoom} ${3 * invZoom}`}
                  pointerEvents="none"
                />

                {/* Ножка и круглая ручка вращения над верхней гранью */}
                <line
                  x1={0}
                  y1={-halfH}
                  x2={0}
                  y2={rotStemTopY + rotKnobR}
                  stroke="#0284c7"
                  strokeWidth={1.6 * invZoom}
                  pointerEvents="none"
                />
                <g
                  className="branch-image-rotate-handle"
                  transform={`translate(0, ${rotStemTopY})`}
                  style={{ cursor: 'grab' }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    editor.selectNode(hostNodeId);
                    setSelectedImageRef({ nodeId: hostNodeId, imageId: img.id });
                    editor.beginTransaction('Поворот изображения');
                    const startWorld = clientToWorld(e.clientX, e.clientY);
                    const startPointerDeg =
                      (Math.atan2(startWorld.y - cy, startWorld.x - cx) * 180) / Math.PI;
                    setDragState({
                      type: 'rotateBranchImage',
                      nodeId: hostNodeId,
                      imageId: img.id,
                      centerWorld: { x: cx, y: cy },
                      startPointerDeg,
                      initialRotation: rot,
                    });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    editor.updateBranchImage(hostNodeId, img.id, { rotation: 0 });
                  }}
                >
                  <circle
                    cx={0}
                    cy={0}
                    r={rotKnobR}
                    fill="#ffffff"
                    stroke="#0284c7"
                    strokeWidth={2 * ctrlInvZoom}
                  />
                  <path
                    d={`M ${-3.2 * ctrlInvZoom} ${-0.8 * ctrlInvZoom} A ${3.4 * ctrlInvZoom} ${3.4 * ctrlInvZoom} 0 1 1 ${2.6 * ctrlInvZoom} ${2.2 * ctrlInvZoom}`}
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth={1.5 * ctrlInvZoom}
                    strokeLinecap="round"
                    pointerEvents="none"
                  />
                  <path
                    d={`M ${1.1 * ctrlInvZoom} ${2.6 * ctrlInvZoom} L ${3.2 * ctrlInvZoom} ${2.5 * ctrlInvZoom} L ${2.9 * ctrlInvZoom} ${0.4 * ctrlInvZoom}`}
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth={1.4 * ctrlInvZoom}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    pointerEvents="none"
                  />
                  <title>
                    {t('Потяните для вращения (Shift — шаг 15°, двойной клик — сбросить в 0°)')}
                  </title>
                </g>

                {/* 4 угловых квадратных маркера масштабирования */}
                {corners.map((c) => (
                  <rect
                    key={c.key}
                    className={`branch-image-resize-handle handle-${c.key}`}
                    x={c.sx * halfW - handleSize / 2}
                    y={c.sy * halfH - handleSize / 2}
                    width={handleSize}
                    height={handleSize}
                    rx={2.2 * invZoom}
                    fill="#ffffff"
                    stroke="#0284c7"
                    strokeWidth={2 * invZoom}
                    style={{ cursor: c.cursor }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      editor.selectNode(hostNodeId);
                      setSelectedImageRef({ nodeId: hostNodeId, imageId: img.id });
                      editor.beginTransaction('Изменение размера изображения');
                      const startWorld = clientToWorld(e.clientX, e.clientY);
                      const vx = startWorld.x - cx;
                      const vy = startWorld.y - cy;
                      const lx0 = vx * Math.cos(rotRad) + vy * Math.sin(rotRad);
                      const ly0 = -vx * Math.sin(rotRad) + vy * Math.cos(rotRad);
                      const d0x = c.sx * (img.width / 2);
                      const d0y = c.sy * (img.height / 2);
                      const startDiagProj = Math.max(1, lx0 * d0x + ly0 * d0y);
                      setDragState({
                        type: 'resizeBranchImage',
                        nodeId: hostNodeId,
                        imageId: img.id,
                        centerWorld: { x: cx, y: cy },
                        rotationRad: rotRad,
                        initialWidth: img.width,
                        initialHeight: img.height,
                        cornerSignX: c.sx,
                        cornerSignY: c.sy,
                        startDiagProj,
                      });
                    }}
                  >
                    <title>
                      {t('Потяните для масштабирования (удерживайте Shift для свободных пропорций)')}
                    </title>
                  </rect>
                ))}

                {/* Плашка текущих габаритов / угла во время трансформации */}
                {isTransforming && (
                  <g
                    transform={`translate(0, ${halfH + 16 * invZoom}) rotate(${-rot})`}
                    pointerEvents="none"
                  >
                    <rect
                      x={-48 * invZoom}
                      y={-10 * invZoom}
                      width={96 * invZoom}
                      height={20 * invZoom}
                      rx={10 * invZoom}
                      fill="#0f172a"
                      fillOpacity={0.86}
                    />
                    <text
                      x={0}
                      y={3.5 * invZoom}
                      textAnchor="middle"
                      fontSize={11 * invZoom}
                      fontWeight={600}
                      fill="#ffffff"
                    >
                      {dragState.type === 'rotateBranchImage'
                        ? `${Math.round(rot)}°`
                        : `${Math.round(img.width)} × ${Math.round(img.height)}`}
                    </text>
                  </g>
                )}
              </g>
            );
          })()}

          {/* Слой 5.5: Интерактивные мировые оверлеи плагинов поверх веток и блоков (например, заметки-листки) */}
          {canvasOverlays.map((ov) =>
            ov.renderWorldOverlay ? (
              <React.Fragment key={`world-overlay-${ov.id}`}>
                  {ov.renderWorldOverlay({
                    canvasFolds,
                    doc,
                    editor,
                    isDark: isDarkTheme,
                    zoom,
                    spacePressed: forceCapturePanMode,
                    onOpenAttachedFiles,
                    onOpenInspectorTab,
                    onSproutForkVariant,
                    onSendNodesToHorizon,
                    availableMaps,
                  })}
              </React.Fragment>
            ) : null,
          )}

          {/* Слой 5.6: Читаемые ориентиры-маяки верхних уровней в режиме «Аккуратный» (без схлопывания узлов) */}
          {isGentleZoom && gentleLandmarks.length > 0 && (
            <g className="gentle-zoom-landmarks" data-testid="gentle-zoom-landmarks" pointerEvents="none">
              {gentleLandmarks.map((lm) => {
                const lmInvZoom = 1 / Math.max(0.12, zoom);
                const boxW = lm.screenWidth * lmInvZoom;
                const boxH = lm.screenHeight * lmInvZoom;
                const accent = adaptBranchColorForDark(lm.color, isDarkTheme);
                const strokeW = (lm.depth === 0 ? 1.7 : 1.35) * lmInvZoom;
                return (
                  <g
                    key={`gentle-lm-${lm.nodeId}`}
                    data-testid={`gentle-zoom-landmark-${lm.nodeId}`}
                    transform={`translate(${lm.worldX.toFixed(1)}, ${lm.worldY.toFixed(1)})`}
                  >
                    <rect
                      x={-boxW / 2}
                      y={-boxH / 2}
                      width={boxW}
                      height={boxH}
                      rx={boxH / 2}
                      fill={isDarkTheme ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.94)'}
                      stroke={accent}
                      strokeWidth={strokeW}
                    />
                    <text
                      x={0}
                      y={lm.fontSizePx * 0.34 * lmInvZoom}
                      textAnchor="middle"
                      fontFamily="Inter, sans-serif"
                      fontSize={lm.fontSizePx * lmInvZoom}
                      fontWeight={lm.depth === 0 ? 700 : 650}
                      fill={isDarkTheme ? '#f8fafc' : '#0f172a'}
                    >
                      {lm.label}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Слой 5.7: Ореол присоединения свободного узла к ветке и призрак Shift-клонирования */}
          {dragState?.type === 'moveNode' && dragState.moved && dragState.isPureFreeRootDrag && (
            <g className="free-node-drag-feedback" pointerEvents="none">
              {dragState.freeDropTargetId &&
                doc.nodes[dragState.freeDropTargetId] &&
                (() => {
                  const targetNode = doc.nodes[dragState.freeDropTargetId!]!;
                  const isClone = dragState.shiftCloneFree;
                  const color = isClone ? '#8b5cf6' : '#10b981';
                  let rx = 74;
                  let ry = 32;
                  if (targetNode.kind === 'central') {
                    const d = computeCentralDimensions(targetNode);
                    rx = d.width / 2 + 14;
                    ry = d.height / 2 + 14;
                  } else if (targetNode.kind === 'box') {
                    const d = computeBoxDimensions(targetNode, doc);
                    rx = d.width / 2 + 12;
                    ry = d.height / 2 + 12;
                  }
                  const targetTitle = targetNode.text || t('узел');
                  const label = isClone
                    ? format('+ Клон → в ветку «{title}»', { title: targetTitle.slice(0, 22) })
                    : format('🌿 В ветку «{title}»', { title: targetTitle.slice(0, 24) });
                  const badgeW = Math.max(136, estimateTextWidth(label, 11.5, 'Inter', true) + 24);
                  return (
                    <g className="sticky-drop-target-halo" data-free-drop-target={targetNode.id}>
                      <rect
                        x={targetNode.geometry.x - rx}
                        y={targetNode.geometry.y - ry}
                        width={rx * 2}
                        height={ry * 2}
                        rx={Math.min(rx, ry, 28)}
                        fill={color}
                        fillOpacity={0.14}
                        stroke={color}
                        strokeWidth={2.8 * Math.min(1.4, invZoom)}
                        strokeDasharray="7 4"
                      />
                      <g
                        transform={`translate(${targetNode.geometry.x}, ${targetNode.geometry.y - ry - 18})`}
                      >
                        <rect x={-badgeW / 2} y={-12} width={badgeW} height={24} rx={12} fill={color} />
                        <text
                          x={0}
                          y={4}
                          textAnchor="middle"
                          fontFamily="Inter, sans-serif"
                          fontSize={11.5}
                          fontWeight={700}
                          fill="#ffffff"
                        >
                          {label}
                        </text>
                      </g>
                    </g>
                  );
                })()}

              {dragState.shiftCloneFree &&
                dragState.freeRootDragIds.map((fid) => {
                  const srcNode = doc.nodes[fid];
                  if (!srcNode) return null;
                  const dx = dragState.lastWorld.x - dragState.startWorld.x;
                  const dy = dragState.lastWorld.y - dragState.startWorld.y;
                  const gx = srcNode.geometry.x + dx;
                  const gy = srcNode.geometry.y + dy;
                  const dims = computeBoxDimensions(srcNode, doc);
                  const rot = srcNode.geometry.rotation ?? 0;
                  const content = getNodeContent(srcNode);
                  const isFrameless = isFramelessPresentationNode(srcNode);

                  return (
                    <g
                      key={`clone-ghost-${fid}`}
                      data-sticky-clone={fid}
                      transform={`translate(${gx.toFixed(1)}, ${gy.toFixed(1)}) rotate(${rot.toFixed(1)})`}
                      opacity={0.86}
                    >
                      {isFrameless ? (
                        <>
                          <rect
                            x={-dims.width / 2 - 5}
                            y={-dims.height / 2 - 5}
                            width={dims.width + 10}
                            height={dims.height + 10}
                            rx={12}
                            fill="rgba(124, 58, 237, 0.1)"
                            stroke="#8b5cf6"
                            strokeWidth={2}
                            strokeDasharray="6 3"
                          />
                          <ContentUnitWorldSvg
                            doc={doc}
                            editor={editor}
                            ownerId={srcNode.id}
                            ownerKind="node"
                            content={content}
                            explicitFallback={srcNode.fallbackRepresentation}
                            width={dims.width}
                            height={dims.height}
                            accentColor="#8b5cf6"
                            textColor={adaptTextColorForDark(srcNode.style.textColor, isDarkTheme)}
                            textStyle={getNodeContentTextStyle(srcNode)}
                            isDark={isDarkTheme}
                            surface="sticky-leaflet"
                          />
                        </>
                      ) : (
                        (() => {
                          const shape = buildBoxShapeGeometry(
                            srcNode.style.boxShape,
                            -dims.width / 2,
                            -dims.height / 2,
                            dims.width,
                            dims.height,
                            0,
                          );
                          return (
                            <path
                              d={shape.pathD}
                              fill={adaptFillColorForDark(
                                srcNode.style.fillColor,
                                srcNode.style.branchColor,
                                isDarkTheme,
                                false,
                              )}
                              stroke="#8b5cf6"
                              strokeWidth={2.2}
                              strokeDasharray="6 3"
                            />
                          );
                        })()
                      )}
                      <g
                        transform={`translate(${(dims.width / 2 - 26).toFixed(1)}, ${(-dims.height / 2 - 10).toFixed(1)})`}
                      >
                        <rect x={-28} y={-9} width={56} height={18} rx={9} fill="#7c3aed" />
                        <text
                          x={0}
                          y={3.5}
                          textAnchor="middle"
                          fontFamily="Inter, sans-serif"
                          fontSize={10}
                          fontWeight={700}
                          fill="#ffffff"
                        >
                          {t('+ КЛОН')}
                        </text>
                      </g>
                    </g>
                  );
                })}
            </g>
          )}

          {/* Слой 5.75: Портальный ореол переноса Центральной идеи в другую центральную идею / узел */}
          {(() => {
            const activeSourceId =
              dragState?.type === 'moveNode' &&
              dragState.moved &&
              dragState.centralRootDragId &&
              dragState.centralDropTargetId
                ? dragState.centralRootDragId
                : pendingCentralDrop?.sourceCentralId ?? null;
            const activeTargetId =
              dragState?.type === 'moveNode' &&
              dragState.moved &&
              dragState.centralRootDragId &&
              dragState.centralDropTargetId
                ? dragState.centralDropTargetId
                : pendingCentralDrop?.targetNodeId ?? null;
            if (!activeSourceId || !activeTargetId) return null;
            const srcNode = doc.nodes[activeSourceId];
            const targetNode = doc.nodes[activeTargetId];
            if (!srcNode || !targetNode) return null;
            const isPending = Boolean(pendingCentralDrop && !dragState);
            const color = '#0ea5e9';
            let rx = 74;
            let ry = 32;
            if (targetNode.kind === 'central') {
              const d = computeCentralDimensions(targetNode);
              rx = d.width / 2 + 16;
              ry = d.height / 2 + 16;
            } else if (targetNode.kind === 'box') {
              const d = computeBoxDimensions(targetNode, doc);
              rx = d.width / 2 + 12;
              ry = d.height / 2 + 12;
            }
            const srcTitle = (srcNode.text || t('Центральная идея')).replace(/\s+/g, ' ').trim();
            const targetTitle = (targetNode.text || t('узел')).replace(/\s+/g, ' ').trim();
            const label = format('🗺️ Вложить «{src}» → в «{target}»', {
              src: srcTitle.slice(0, 18),
              target: targetTitle.slice(0, 18),
            });
            const badgeW = Math.max(170, estimateTextWidth(label, 11.5, 'Inter', true) + 24);
            return (
              <g
                className="central-drop-target-halo"
                data-central-drop-target={targetNode.id}
                pointerEvents="none"
              >
                {isPending && (
                  <line
                    x1={srcNode.geometry.x}
                    y1={srcNode.geometry.y}
                    x2={targetNode.geometry.x}
                    y2={targetNode.geometry.y}
                    stroke={color}
                    strokeWidth={2.4 * Math.min(1.5, invZoom)}
                    strokeDasharray={`${7 * Math.min(1.5, invZoom)} ${5 * Math.min(1.5, invZoom)}`}
                    strokeOpacity={0.72}
                  />
                )}
                <rect
                  x={targetNode.geometry.x - rx}
                  y={targetNode.geometry.y - ry}
                  width={rx * 2}
                  height={ry * 2}
                  rx={Math.min(rx, ry, 28)}
                  fill={color}
                  fillOpacity={0.14}
                  stroke={color}
                  strokeWidth={2.8 * Math.min(1.4, invZoom)}
                  strokeDasharray="7 4"
                />
                {!isPending && (
                  <g
                    transform={`translate(${targetNode.geometry.x}, ${targetNode.geometry.y - ry - 18})`}
                  >
                    <rect x={-badgeW / 2} y={-12} width={badgeW} height={24} rx={12} fill={color} />
                    <text
                      x={0}
                      y={4}
                      textAnchor="middle"
                      fontFamily="Inter, sans-serif"
                      fontSize={11.5}
                      fontWeight={700}
                      fill="#ffffff"
                    >
                      {label}
                    </text>
                  </g>
                )}
              </g>
            );
          })()}

          {/* Слой 5.8: Живой предпросмотр Alt-отсоединения (перепривязка к новому родителю / отделение ветки в свободный узел) */}
          {altDetachIntent && (
            <g className="alt-detach-preview-layer" pointerEvents="none">
              {(() => {
                if (altDetachIntent.mode === 'relink') {
                  const target = altDetachIntent.targetParent;
                  const accent = '#10b981';
                  let rx = 74;
                  let ry = 32;
                  if (target.kind === 'central') {
                    const d = computeCentralDimensions(target);
                    rx = d.width / 2 + 14;
                    ry = d.height / 2 + 14;
                  } else if (target.kind === 'box') {
                    const d = computeBoxDimensions(target);
                    rx = d.width / 2 + 12;
                    ry = d.height / 2 + 12;
                  }

                  const primaryNode = doc.nodes[altDetachIntent.branchIds[0]!];
                  const p0 = primaryNode
                    ? getSourceAnchorPoint(target, primaryNode.geometry)
                    : target.geometry;
                  const p3 = primaryNode ? primaryNode.geometry : altDetachIntent.cursorWorld;
                  const midX = (p0.x + p3.x) * 0.5;
                  const tetherPath = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${midX.toFixed(1)} ${p0.y.toFixed(1)}, ${midX.toFixed(1)} ${p3.y.toFixed(1)}, ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`;

                  const shortTargetName =
                    target.text.trim().length > 26
                      ? `${target.text.trim().slice(0, 25)}…`
                      : target.text.trim() || t('узел');
                  const label =
                    altDetachIntent.branchIds.length > 1
                      ? format('🔗 Привязать ({count}) к «{target}»', {
                          count: altDetachIntent.branchIds.length,
                          target: shortTargetName,
                        })
                      : format('🔗 Привязать к «{target}»', { target: shortTargetName });
                  const badgeW = Math.max(
                    148,
                    estimateTextWidth(label, 11.5, 'Inter', true) + 26,
                  );

                  return (
                    <g data-alt-detach-mode="relink" data-alt-target-id={target.id}>
                      <path
                        d={tetherPath}
                        fill="none"
                        stroke={accent}
                        strokeWidth={2.4 * Math.min(1.4, invZoom)}
                        strokeDasharray={`${7 * invZoom} ${5 * invZoom}`}
                        strokeLinecap="round"
                        opacity={0.85}
                      />
                      <rect
                        x={target.geometry.x - rx}
                        y={target.geometry.y - ry}
                        width={rx * 2}
                        height={ry * 2}
                        rx={Math.min(rx, ry, 28)}
                        fill={accent}
                        fillOpacity={0.14}
                        stroke={accent}
                        strokeWidth={2.8 * Math.min(1.4, invZoom)}
                        strokeDasharray="7 4"
                      />
                      <g
                        transform={`translate(${target.geometry.x}, ${target.geometry.y - ry - 18})`}
                      >
                        <rect
                          x={-badgeW / 2}
                          y={-12}
                          width={badgeW}
                          height={24}
                          rx={12}
                          fill={accent}
                        />
                        <text
                          x={0}
                          y={4}
                          textAnchor="middle"
                          fontFamily="Inter, sans-serif"
                          fontSize={11.5}
                          fontWeight={700}
                          fill="#ffffff"
                        >
                          {label}
                        </text>
                      </g>
                    </g>
                  );
                }

                if (altDetachIntent.mode === 'convert-to-note') {
                  const primaryLeaf = doc.nodes[altDetachIntent.branchIds[0]!];
                  const iconPrefix = primaryLeaf?.attachments.icons?.length
                    ? `${primaryLeaf.attachments.icons.join('')} `
                    : '';
                  const rawLabel =
                    `${iconPrefix}${primaryLeaf?.text ?? ''}`.trim() || t('Заметка');
                  const lines = wrapTextToLines(rawLabel, 150, 13, 'Inter', false).slice(0, 3);
                  const maxLineW = lines.reduce(
                    (acc, ln) => Math.max(acc, estimateTextWidth(ln, 13, 'Inter', false)),
                    0,
                  );
                  const cardW = Math.max(120, Math.min(186, Math.ceil(maxLineW + 28)));
                  const cardH = Math.max(46, lines.length * 17.5 + 20);
                  const { bodyPath, foldPath } = buildPreviewDogEarPaths(cardW, cardH);
                  const branchStroke = adaptBranchColorForDark(
                    primaryLeaf?.style.branchColor ?? '#eab308',
                    isDarkTheme,
                  );
                  const cardFill = isDarkTheme ? '#3b2f13' : '#fef9c3';
                  const cardFold = isDarkTheme ? '#713f12' : '#fde047';
                  const cardText = isDarkTheme ? '#fef9c3' : '#422006';
                  const hasSubtreeChildren = altDetachIntent.branchIds.some(
                    (bid) => (doc.nodes[bid]?.childrenIds.length ?? 0) > 0,
                  );
                  const badgeText = hasSubtreeChildren
                    ? t('🗒 Отпустите → в свободный узел с подветками')
                    : altDetachIntent.branchIds.length > 1
                      ? format('🗒 Отпустите → в свободные узлы ({count})', {
                          count: altDetachIntent.branchIds.length,
                        })
                      : t('🗒 Отпустите → в заметку-листок');
                  const badgeW = Math.max(
                    168,
                    estimateTextWidth(badgeText, 11, 'Inter', true) + 24,
                  );
                  const cx = altDetachIntent.cursorWorld.x;
                  const cy = altDetachIntent.cursorWorld.y;
                  const startTextY = -(lines.length * 17.5) / 2 + 12.5;

                  return (
                    <g
                      data-alt-detach-mode="convert-to-note"
                      transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`}
                    >
                      <g transform="rotate(-1.5)" opacity={0.94}>
                        <path
                          d={bodyPath}
                          fill={cardFill}
                          stroke={branchStroke}
                          strokeWidth={2}
                          strokeDasharray="6 3"
                        />
                        <path
                          d={foldPath}
                          fill={cardFold}
                          stroke={branchStroke}
                          strokeWidth={1.2}
                          strokeLinejoin="round"
                        />
                        <text
                          textAnchor="start"
                          fontFamily="Inter, sans-serif"
                          fontSize={13}
                          fontWeight={500}
                          fill={cardText}
                        >
                          {lines.map((ln, idx) => (
                            <tspan key={idx} x={-cardW / 2 + 13} y={startTextY + idx * 17.5}>
                              {ln}
                            </tspan>
                          ))}
                        </text>
                      </g>
                      <g transform={`translate(0, ${(-cardH / 2 - 18).toFixed(1)})`}>
                        <rect
                          x={-badgeW / 2}
                          y={-11}
                          width={badgeW}
                          height={22}
                          rx={11}
                          fill="#d97706"
                        />
                        <text
                          x={0}
                          y={3.8}
                          textAnchor="middle"
                          fontFamily="Inter, sans-serif"
                          fontSize={11}
                          fontWeight={700}
                          fill="#ffffff"
                        >
                          {badgeText}
                        </text>
                      </g>
                    </g>
                  );
                }

                return null;
              })()}
            </g>
          )}

          {/* Слой 6: Контекстно-адаптивный пульт узла (3-слойная модель MindMapix) */}
          {resolvedGizmoModel && showGizmo && (
            <BranchTargetGizmo
              model={resolvedGizmoModel}
              onHoverChange={(hovered) =>
                handleGizmoHoverChange(resolvedGizmoModel.nodeId, hovered)
              }
            />
          )}

          {/* Значки поверх подписей и прозрачной области пульта остаются доступны для клика. */}
          <WorldLayersMemoGate
            deps={[
              worldDoc,
              visibleIds,
              branchCurves,
              organicTextGuides,
              renderZoom,
              controlScale,
              ctrlInvZoom,
              isGentleZoom,
              isSpeedMode,
              isDarkTheme,
              selectedSet,
              hoveredNodeId,
              editingNodeId,
              attentionMask,
              showGizmo,
              resolvedGizmoModel,
              isDraggingActive,
              directBadgeId,
              availableMaps,
              canvasOverlays,
              t,
              format,
              onOpenLinkedMap,
              onOpenLinkedMapInSplit,
              onOpenMarkdownNote,
              onOpenAttachedFiles,
              onOpenInspectorTab,
            ]}
            render={() => (
              <>
          {visibleIds.map((id) => {
            const node = worldDoc.nodes[id];
            if (!node) return null;
            if (
              shouldHideGentleMicroDetails(
                zoom,
                isGentleZoom,
                selectedSet.has(id) || hoveredNodeId === id || editingNodeId === id,
              )
            ) {
              return null;
            }
            const row = nodeBadgeRow(node);
            if (!row) return null;
            const {
              hasSubmap, hasNotes, hasFiles, hasLinks,
              notesShift, filesShift, linksShift, pinnedShift, lockedShift,
            } = row;
            const curve = branchCurves.get(id);
            let badgeX = node.geometry.x;
            let badgeY = node.geometry.y - 16;
            let stackDir = 1;

            const guide = organicTextGuides.get(id);
            const parent = node.parentId && doc.nodes[node.parentId];
            const gizmo = showGizmo && resolvedGizmoModel?.nodeId === id ? resolvedGizmoModel : null;
            const positions = curve && guide && parent ? branchBadgePositions(
              curve, getBranchWidths(parent, doc.settings.branchThickness, doc.nodes),
              guide.reversed, row.shifts.length, controlScale,
              gizmo ? 12 * controlScale + 12 * ctrlInvZoom
                : node.childrenIds.length ? 12 * controlScale + 10 * ctrlInvZoom : 11 * controlScale,
              gizmo ? gizmo.visibleOrbs.map(orb => ({
                x: gizmo.hubWorld.x + orb.x * gizmo.invScale,
                y: gizmo.hubWorld.y + orb.y * gizmo.invScale,
                radius: orb.hitRadius * gizmo.invScale,
              })) : [],
            ) : null;

            if (node.kind === 'central') {
              const { width: cw, height: ch } = computeCentralDimensions(node);
              badgeX = node.geometry.x + cw * 0.3;
              badgeY = node.geometry.y - ch * 0.5 - 6 * controlScale;
            } else if (node.kind === 'box') {
              const dims = computeBoxDimensions(node);
              badgeX = node.geometry.x + dims.width / 2 - 12;
              badgeY = node.geometry.y - dims.height / 2 - 11 * controlScale;
            } else if (isSpeedMode) {
              const pill = computeSpeedPillMetrics(doc, node);
              badgeX = pill.centerX + pill.exitDir * (pill.pillW / 2 - 12);
              badgeY = node.geometry.y - pill.pillH / 2 - 10 * controlScale;
              stackDir = -pill.exitDir;
            } else if (curve && positions) {
              badgeX = curve.p3.x;
              badgeY = curve.p3.y;
              stackDir = isLeftHemisphere(curve) ? 1 : -1;
            }

            const badgeTransform = (shift: number) => {
              const point = positions?.[row.shifts.indexOf(shift)];
              return point
                ? `translate(${(point.x - badgeX) / controlScale}, ${(point.y - badgeY) / controlScale})`
                : `translate(${stackDir * shift}, 0)`;
            };
            return (
              <g
                key={id}
                opacity={attentionMask?.getNodeOpacity(id)}
                className={positions && !dragState ? 'organic-branch-badges' : undefined}
                data-node-badges={id}
                data-badge-stack-dir={stackDir}
                transform={`translate(${badgeX.toFixed(1)}, ${badgeY.toFixed(1)}) scale(${controlScale.toFixed(2)})`}
                onPointerEnter={(event) => {
                  // Hold a sliding row if the pointer catches it during the transition.
                  if (positions) {
                    event.currentTarget.getAnimations?.({ subtree: true }).forEach(a => a.pause());
                  }
                  // Direct hits must not summon a button under the pointer.
                  if (positions && !gizmo) setDirectBadgeId(id);
                  enterNodeHover(id);
                }}
                onPointerLeave={(event) => {
                  if (positions) {
                    event.currentTarget.getAnimations?.({ subtree: true }).forEach(a => a.play());
                  }
                  if (directBadgeId === id) setDirectBadgeId(null);
                  scheduleLeaveNodeHover(id);
                }}
              >
                {hasSubmap && (
                  <g
                    transform={badgeTransform(0)}
                    data-submap-portal={node.attachments.linkedMapId}
                    style={{ cursor: 'pointer' }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      const linkedId = node.attachments.linkedMapId;
                      if (linkedId && onOpenLinkedMap) {
                        for (const ov of canvasOverlays) {
                          ov.onCanvasBackgroundClearSelection?.();
                        }
                        void onOpenLinkedMap(linkedId);
                      }
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      const linkedId = node.attachments.linkedMapId;
                      if (!linkedId) return;
                      if (e.detail > 1) return;
                      const linkedTitle =
                        availableMaps?.find((m) => m.id === linkedId)?.title ??
                        node.attachments.linkedMapTitle;
                      const navigateNow = () => {
                        if (onOpenLinkedMap) {
                          void onOpenLinkedMap(linkedId);
                        } else {
                          editor.selectNode(id);
                          onOpenInspectorTab('content');
                        }
                      };
                      const openSplitNow = onOpenLinkedMapInSplit
                        ? () =>
                            onOpenLinkedMapInSplit({
                              linkedMapId: linkedId,
                              linkedMapTitle: linkedTitle,
                              portalNodeId: id,
                            })
                        : undefined;
                      const rect = e.currentTarget.getBoundingClientRect?.();
                      const clientPoint =
                        rect && (rect.width > 0 || rect.height > 0)
                          ? { x: rect.left + rect.width / 2, y: rect.bottom }
                          : { x: e.clientX, y: e.clientY };

                      for (const ov of canvasOverlays) {
                        if (
                          ov.onSubmapPortalClick?.({
                            doc,
                            editor,
                            isDark: isDarkTheme,
                            collabSession,
                            onOpenAttachedFiles,
                            onOpenInspectorTab,
                            nodeId: id,
                            linkedMapId: linkedId,
                            linkedMapTitle: linkedTitle,
                            clientPoint,
                            modifiers: {
                              altKey: e.altKey,
                              metaKey: e.metaKey,
                              ctrlKey: e.ctrlKey,
                              shiftKey: e.shiftKey,
                            },
                            onNavigate: navigateNow,
                            onOpenInSplit: openSplitNow,
                          })
                        ) {
                          return;
                        }
                      }
                      navigateNow();
                    }}
                  >
                    <rect
                      x={-10}
                      y={-10}
                      width={20}
                      height={18}
                      rx={5}
                      fill={isDarkTheme ? '#0e2c26' : '#0f242c'}
                      stroke="#10b981"
                      strokeWidth={1.3}
                    />
                    <MindMapixSubmapPortalIcon />
                    <title>
                      {format('Открыть вложенную карту: {title}', {
                        title: node.attachments.linkedMapTitle || t('Подкарта'),
                      })}
                    </title>
                  </g>
                )}

                {hasNotes && (
                  <g
                    transform={badgeTransform(notesShift)}
                    style={{ cursor: 'pointer' }}
                    onPointerEnter={(e) => {
                      if (!dragState) scheduleBadgePreview('note', id, e.clientX, e.clientY);
                    }}
                    onPointerLeave={clearBadgePreview}
                    onClick={(e) => {
                      e.stopPropagation();
                      clearBadgePreview();
                      editor.selectNode(id);
                      if (onOpenMarkdownNote) {
                        onOpenMarkdownNote(id);
                      } else onOpenInspectorTab('content');
                    }}
                  >
                    <rect
                      x={-10}
                      y={-10}
                      width={20}
                      height={18}
                      rx={5}
                      fill={isDarkTheme ? '#2c2512' : '#fef9c3'}
                      stroke="#eab308"
                      strokeWidth={1.2}
                    />
                    <text x={0} y={3} textAnchor="middle" fontSize={11}>
                      📝
                    </text>
                    <title>{t('Открыть заметку узла')}</title>
                  </g>
                )}

                {hasFiles && (
                  <g
                    transform={badgeTransform(filesShift)}
                    style={{ cursor: 'pointer' }}
                    onPointerEnter={(e) => {
                      if (!dragState) scheduleBadgePreview('files', id, e.clientX, e.clientY);
                    }}
                    onPointerLeave={clearBadgePreview}
                    onClick={(e) => {
                      e.stopPropagation();
                      clearBadgePreview();
                      editor.selectNode(id);
                      const files = node.attachments.attachedFiles ?? [];
                      if (onOpenAttachedFiles && files.length > 0) {
                        onOpenAttachedFiles(files, 0, node.text);
                      } else {
                        onOpenInspectorTab('content');
                      }
                    }}
                  >
                    <rect
                      x={-10}
                      y={-10}
                      width={20}
                      height={18}
                      rx={5}
                      fill={isDarkTheme ? '#291a3a' : '#f3e8ff'}
                      stroke="#a855f7"
                      strokeWidth={1.2}
                    />
                    <text x={0} y={3} textAnchor="middle" fontSize={11}>
                      📎
                    </text>
                    <title>
                      {format('Открыть прикреплённый файл ({count})', {
                        count: node.attachments.attachedFiles?.length ?? 0,
                      })}
                    </title>
                  </g>
                )}

                {hasLinks && (
                  <g
                    data-web-resource-badge={id}
                    transform={badgeTransform(linksShift)}
                    style={{ cursor: 'pointer' }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (e.detail > 1) return;
                      if (resourceAddress(node)) {
                        requestWebResource(editor, id);
                      } else {
                        editor.selectNode(id);
                        onOpenInspectorTab('content');
                      }
                    }}
                  >
                    <rect
                      x={-10}
                      y={-10}
                      width={20}
                      height={18}
                      rx={5}
                      fill={isDarkTheme ? '#13283c' : '#e0f2fe'}
                      stroke="#38bdf8"
                      strokeWidth={1.2}
                    />
                    <text x={0} y={3} textAnchor="middle" fontSize={11}>
                      🔗
                    </text>
                    <title>{resourceAddress(node) ?? node.attachments.links[0]?.url}</title>
                  </g>
                )}

                {node.pinned && (
                  <g transform={badgeTransform(pinnedShift)}>
                    <text x={0} y={3} textAnchor="middle" fontSize={11}>
                      📌
                    </text>
                    <title>{t('Закреплена от авто-раскладки Clean Up (Pin)')}</title>
                  </g>
                )}

                {node.locked && (
                  <g transform={badgeTransform(lockedShift)}>
                    <text x={0} y={3} textAnchor="middle" fontSize={11}>
                      🔒
                    </text>
                    <title>{t('Заблокирована от ручных изменений (Alt+L)')}</title>
                  </g>
                )}
              </g>
            );
          })}
              </>
            )}
          />

          {/* Прямоугольник рамки выделения ЛКМ (Marquee Selection) */}
          {dragState?.type === 'marquee' &&
            dragState.moved &&
            (() => {
              const r = normalizeWorldRect(dragState.startWorld, dragState.currentWorld);
              return (
                <rect
                  className="canvas-marquee-rect"
                  data-testid="canvas-marquee-rect"
                  x={r.minX}
                  y={r.minY}
                  width={Math.max(0.5, r.maxX - r.minX)}
                  height={Math.max(0.5, r.maxY - r.minY)}
                  rx={3 * invZoom}
                  fill={isDarkTheme ? 'rgba(56, 189, 248, 0.16)' : 'rgba(14, 165, 233, 0.12)'}
                  stroke={isDarkTheme ? '#38bdf8' : '#0284c7'}
                  strokeWidth={1.5 * invZoom}
                  strokeDasharray={`${5 * invZoom} ${3.5 * invZoom}`}
                  pointerEvents="none"
                />
              );
            })()}
        </g>
      </svg>

      {/* Всплывающее меню «•••» с 9 дополнительными инструментами */}
      {popupNode && !editingNode && !dragState && (
        <NodeContextPopup
          doc={doc}
          node={popupNode}
          editor={editor}
          dotsScreenPos={dotsScreenPos}
          overflowGizmoIntents={
            resolvedGizmoModel?.nodeId === popupNode.id
              ? resolvedGizmoModel.overflowIntents
              : undefined
          }
          gizmoContext={
            resolvedGizmoModel?.nodeId === popupNode.id
              ? resolvedGizmoModel.context
              : null
          }
          onClose={() => setPopupNodeId(null)}
          onStartConnectRelationship={(sourceId) => setConnectingSourceId(sourceId)}
          onOpenInspectorTab={onOpenInspectorTab}
          onOpenAttachedFiles={onOpenAttachedFiles}
          onOpenSendToMap={onOpenSendToMap}
        />
      )}

      {/* Подсказка режима проведения стрелки связи */}
      {connectingSourceId && (
        <div className="connecting-banner">
          <span>{t('Кликните по целевому узлу для создания связи')}</span>
          <button
            type="button"
            className="btn"
            style={{ height: 26, padding: '0 10px', fontSize: 12 }}
            onClick={() => setConnectingSourceId(null)}
          >
            {t('Отмена (Esc)')}
          </button>
        </div>
      )}

      {collabSession?.renderCanvasOverlay(doc)}

      {editingNode && (
        <InlineEditor
          key={editingNode.id}
          doc={doc}
          node={editingNode}
          initialSeedText={editingSeedText}
          isDarkTheme={isDarkTheme}
          onDraftChange={handleInlineDraftChange}
          onCommit={(nodeId, text) => {
            setEditingDraft(null);
            editor.updateNodeText(nodeId, text);
            editor.stopEditing();
          }}
          onDismiss={(nodeId, text) => {
            editor.setEditingNodeDraft(nodeId, text);
            setEditingDraft(null);
            editor.dismissActiveEditing();
          }}
          onCancel={() => {
            setEditingDraft(null);
            editor.cancelEditing();
          }}
          onCommitAndAddChild={(nodeId, text) => {
            setEditingDraft(null);
            editor.updateNodeText(nodeId, text);
            editor.stopEditing();
            const curDoc = editor.store.state.doc;
            const sourceNode = curDoc.nodes[nodeId];
            if (isFreeRootNode(curDoc, nodeId) && sourceNode?.presentation === 'sticky-note') {
              editor.addSiblingNode(nodeId);
            } else {
              editor.addChildNode(nodeId, resolveInheritedChildKind(sourceNode), {
                inheritParentStyle: true,
              });
            }
          }}
          onUpdateStyle={(nodeId, patch) => editor.updateNodeStyle(nodeId, patch)}
          onSetBranchColor={(nodeId, color) => editor.setBranchColor(nodeId, color, false)}
          onPasteFiles={
            canvasOverlays.some((overlay) => overlay.onCanvasExternalFiles)
              ? (nodeId, files, draftText) => {
                  const fileHandler = canvasOverlays.find(
                    (overlay) => overlay.onCanvasExternalFiles,
                  )?.onCanvasExternalFiles;
                  if (!fileHandler) return;
                  const curDoc = editor.store.state.doc;
                  const target = curDoc.nodes[nodeId];
                  if (!target || target.locked) return;
                  setEditingDraft(null);
                  editor.stopEditing();
                  const trimmedDraft = draftText.trim();
                  const isPlaceholder =
                    !trimmedDraft ||
                    trimmedDraft === 'Новая ветка' ||
                    trimmedDraft === 'Новый блок' ||
                    trimmedDraft === 'Новая идея';
                  void Promise.resolve(
                    fileHandler({
                      doc: editor.store.state.doc,
                      editor,
                      isDark: isDarkTheme,
                      files,
                      worldPoint: { x: target.geometry.x, y: target.geometry.y },
                      targetNodeId: target.parentId,
                      replaceNodeId: nodeId,
                      captionOverride: isPlaceholder ? undefined : trimmedDraft,
                      source: 'paste',
                      onOpenAttachedFiles,
                      onOpenInspectorTab,
                    }),
                  ).catch(() => {
                    window.alert(t('Не удалось сохранить вложение. Повторите вставку.'));
                  });
                }
              : undefined
          }
        />
      )}

      {showGizmo && resolvedGizmoModel && !popupNode && !editingRelId &&
        resolvedGizmoModel.nodeId === selectedNodeId &&
        selectedNodeId === createdSelectionId && (
          <NodeCreationToolbar model={resolvedGizmoModel} />
        )}

      {editingRelId &&
        (() => {
          const rel = doc.relationships?.find((r) => r.id === editingRelId);
          if (!rel) return null;
          const src = doc.nodes[rel.sourceNodeId];
          const tgt = doc.nodes[rel.targetNodeId];
          if (!src || !tgt) return null;
          const { midPoint } = computeRelationshipCurve(src, tgt, rel.curvatureOffset ?? -60);
          const screenX = midPoint.x * liveZoom + doc.viewport.x;
          const screenY = midPoint.y * liveZoom + doc.viewport.y;
          const relColor = adaptBranchColorForDark(rel.color || '#65a30d', isDarkTheme);
          const relFontSizePx = Math.max(
            12.5,
            (rel.style?.fontSize ?? 12.5) * Math.min(1.3, Math.max(0.88, liveZoom)),
          );
          const relFontFamily = rel.style?.fontFamily ?? 'Inter';
          const relBold = rel.style?.bold ?? true;
          const relItalic = rel.style?.italic ?? false;
          const maxParaW = (relEditText || t('Подпись связи…'))
            .split('\n')
            .reduce(
              (acc, ln) =>
                Math.max(acc, estimateTextWidth(ln || ' ', relFontSizePx, relFontFamily, relBold, relItalic)),
              0,
            );
          const relBoxW = Math.max(180, Math.min(420, Math.ceil(maxParaW + 36)));
          const relWrappedRows = Math.max(
            1,
            Math.min(
              8,
              wrapTextToLines(relEditText || ' ', relBoxW - 28, relFontSizePx, relFontFamily, relBold)
                .length,
            ),
          );

          return (
            <div
              className="inline-editor-overlay relationship-inline-editor-overlay"
              style={{
                position: 'absolute',
                left: screenX,
                top: screenY,
                transform: 'translate(-50%, -50%)',
                zIndex: 40,
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <textarea
                ref={relInputRef}
                aria-label={t('Текст соединительной линии')}
                value={relEditText}
                placeholder={t('Подпись связи…')}
                rows={relWrappedRows}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setRelEditText(nextVal);
                  editor.setEditingRelationshipDraft(rel.id, nextVal);
                  const el = e.currentTarget;
                  el.style.height = 'auto';
                  if (el.scrollHeight > 0) {
                    el.style.height = `${Math.min(280, el.scrollHeight + 4)}px`;
                  }
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') {
                    relEditHandledRef.current = true;
                    editor.updateRelationshipLabel(rel.id, relEditText);
                    editor.stopEditing();
                    return;
                  }
                  e.stopPropagation();
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    relEditHandledRef.current = true;
                    editor.updateRelationshipLabel(rel.id, relEditText);
                    editor.stopEditing();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    relEditHandledRef.current = true;
                    editor.cancelEditing();
                  }
                }}
                onBlur={() => {
                  if (relEditHandledRef.current) return;
                  relEditHandledRef.current = true;
                  editor.updateRelationshipLabel(rel.id, relEditText);
                  editor.stopEditing();
                }}
                style={{
                  width: relBoxW,
                  padding: '7px 13px',
                  borderRadius: 12,
                  border: `2px solid ${relColor}`,
                  background: isDarkTheme ? '#171e2c' : '#ffffff',
                  color: isDarkTheme ? '#e6edf7' : '#0f172a',
                  fontFamily: `${relFontFamily}, sans-serif`,
                  fontSize: relFontSizePx,
                  fontWeight: relBold ? 700 : 500,
                  fontStyle: relItalic ? 'italic' : 'normal',
                  lineHeight: 1.35,
                  textAlign: 'center',
                  boxShadow: isDarkTheme
                    ? '0 12px 28px rgba(0, 0, 0, 0.48)'
                    : '0 8px 24px rgba(15, 23, 42, 0.16)',
                  outline: 'none',
                  resize: 'none',
                  overflowY: 'hidden',
                }}
              />
            </div>
          );
        })()}

      {/* Плавающие HUD-виджеты плагинов поверх холста (например, Радар баланса AQAL) */}
      {canvasOverlays.map((ov) =>
        ov.renderHudOverlay ? (
          <React.Fragment key={`hud-overlay-${ov.id}`}>
            {ov.renderHudOverlay({
              canvasFolds,
              collabSession,
              onOpenLinkedMap,
              doc,
              editor,
              isDark: isDarkTheme,
              onOpenAttachedFiles,
              onOpenInspectorTab,
              onSproutForkVariant,
              onSendNodesToHorizon,
              availableMaps,
            })}
          </React.Fragment>
        ) : null,
      )}

      {/* Индикатор заряда удержания и Пульт Создания на пустом пространстве холста */}
      {holdProgressPoint && (
        <CanvasHoldProgressRing
          localX={holdProgressPoint.x}
          localY={holdProgressPoint.y}
          durationMs={EMPTY_SPACE_HOLD_DELAY_MS - EMPTY_SPACE_HOLD_RING_DELAY_MS}
          isDark={isDarkTheme}
        />
      )}

      {pendingCentralDrop &&
        (() => {
          const srcNode = doc.nodes[pendingCentralDrop.sourceCentralId];
          const targetNode = doc.nodes[pendingCentralDrop.targetNodeId];
          if (
            !srcNode ||
            !targetNode ||
            !isCentralRootNode(doc, srcNode.id) ||
            doc.rootIds.length <= 1
          ) {
            return null;
          }
          const srcTitle = (srcNode.text || t('Центральная идея')).replace(/\s+/g, ' ').trim();
          const targetTitle = (targetNode.text || t('узел')).replace(/\s+/g, ' ').trim();
          const subtreeCount = getDescendantCount(doc, srcNode.id) + 1;
          const screenX = targetNode.geometry.x * liveZoom + doc.viewport.x;
          const screenY = targetNode.geometry.y * liveZoom + doc.viewport.y;
          const containerW = containerRef.current?.clientWidth || 1200;
          const containerH = containerRef.current?.clientHeight || 800;
          const cardW = 296;
          const cardH = 176;
          const left = Math.max(12, Math.min(containerW - cardW - 12, screenX - cardW / 2));
          const top = Math.max(16, Math.min(containerH - cardH - 16, screenY + 34));

          return (
            <div
              className="floating-panel central-drop-choice-popover"
              data-testid="central-drop-choice-popover"
              role="dialog"
              aria-label={t('Перенос центральной идеи')}
              style={{ left, top, width: cardW }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="central-drop-choice-header">
                <div className="central-drop-choice-title" title={`${srcTitle} → ${targetTitle}`}>
                  «{srcTitle}» → «{targetTitle}»
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  data-testid="central-drop-cancel-btn"
                  style={{ height: 24, minWidth: 24, padding: 0 }}
                  title={t('Отменить (Esc)')}
                  disabled={nestingCentralSubmap}
                  onClick={() => setPendingCentralDrop(null)}
                >
                  ×
                </button>
              </div>
              <div className="central-drop-choice-actions">
                <button
                  type="button"
                  className="central-drop-choice-btn is-primary"
                  data-testid="central-drop-as-submap-btn"
                  disabled={!onNestCentralAsSubmap || nestingCentralSubmap}
                  onClick={async () => {
                    if (!onNestCentralAsSubmap || nestingCentralSubmap) return;
                    setNestingCentralSubmap(true);
                    try {
                      await onNestCentralAsSubmap(srcNode.id, targetNode.id);
                      setPendingCentralDrop(null);
                    } finally {
                      setNestingCentralSubmap(false);
                    }
                  }}
                >
                  <span className="central-drop-choice-btn-main">
                    🗺️ {nestingCentralSubmap ? t('Создаём подкарту…') : t('Вложить как подкарту')}
                  </span>
                  <span className="central-drop-choice-btn-sub">
                    {onNestCentralAsSubmap
                      ? format('Вынесет дерево ({count} узл.) в отдельную карту и добавит портал', { count: subtreeCount })
                      : t('Недоступно в этом режиме')}
                  </span>
                </button>

                <button
                  type="button"
                  className="central-drop-choice-btn"
                  data-testid="central-drop-as-branch-btn"
                  disabled={nestingCentralSubmap}
                  onClick={() => {
                    editor.attachCentralIdeaToParent(srcNode.id, targetNode.id);
                    setPendingCentralDrop(null);
                  }}
                >
                  <span className="central-drop-choice-btn-main">{t('🌿 Присоединить как ветку')}</span>
                  <span className="central-drop-choice-btn-sub">
                    {t('Станет обычной ветвью внутри текущей карты')}
                  </span>
                </button>
              </div>
            </div>
          );
        })()}

      {createPadState && (
        <CanvasCreatePad
          doc={doc}
          editor={editor}
          isDark={isDarkTheme}
          worldPoint={createPadState.worldPoint}
          clientPoint={createPadState.clientPoint}
          localPoint={createPadState.localPoint}
          containerWidth={createPadState.containerWidth}
          containerHeight={createPadState.containerHeight}
          pluginItems={canvasCreateItems}
          onCreateCentralIdea={(pt) => {
            editor.addCentralIdea(pt);
          }}
          onCreateStickyNote={(pt) => {
            createStickyNoteAtWorldPoint(pt, undefined, true);
          }}
          onOpenAttachedFiles={onOpenAttachedFiles}
          onOpenInspectorTab={onOpenInspectorTab}
          onClose={() => setCreatePadState(null)}
        />
      )}

      {/* Подсветка целевой ветки при перетаскивании узла из соседней карты сплита */}
      {transferDropTargetId &&
        doc.nodes[transferDropTargetId] &&
        (() => {
          const tgt = doc.nodes[transferDropTargetId]!;
          const sx = tgt.geometry.x * liveZoom + doc.viewport.x;
          const sy = tgt.geometry.y * liveZoom + doc.viewport.y;
          return (
            <div
              className="canvas-transfer-drop-pill"
              data-testid="canvas-transfer-drop-pill"
              style={{ left: sx, top: sy - 34 }}
            >
              ↳ {format('Привить к «{name}»', { name: (tgt.text || t('Ветка')).slice(0, 28) })}
            </div>
          );
        })()}

      {/* Плавающий drag-чип для быстрого перетаскивания выделенной ветки в открытую справа карту */}
      {referenceSplitActive &&
        selectedNodeId &&
        doc.nodes[selectedNodeId] &&
        !editingNodeId &&
        !dragState && (
          <div
            className="canvas-split-drag-chip"
            data-testid="canvas-split-drag-chip"
            draggable
            title={t('Перетащите на правую карту (удерживайте Alt для перемещения)')}
            onDragStart={(e) => {
              const curState = editor.store.state;
              const ids =
                curState.selectedNodeIds.length > 0
                  ? curState.selectedNodeIds
                  : curState.selectedNodeId
                    ? [curState.selectedNodeId]
                    : [];
              const packet = extractSubtreePacket(curState.doc, ids, {
                includeSubtree: true,
                mode: e.altKey ? 'move' : 'copy',
                recordLineage: true,
              });
              if (!packet) {
                e.preventDefault();
                return;
              }
              writeSubtreeToCrossMapClipboard(packet, {
                safeMode: isEphemeralMap(curState.doc.id),
                clipboardData: e.dataTransfer,
              });
              e.dataTransfer.effectAllowed = 'copyMove';
            }}
          >
            ⇢ {t('Перетащить в карту справа')}
          </div>
        )}

      {/* Ховер-превью содержимого заметки или списка вложений узла */}
      {badgePreview && !dragState &&
        (() => {
          const hoveredNode = doc.nodes[badgePreview.nodeId];
          if (!hoveredNode) return null;
          const containerW = containerRef.current?.clientWidth ?? 800;
          const left = Math.min(Math.max(12, badgePreview.x + 14), Math.max(12, containerW - 310));
          const top = Math.max(12, badgePreview.y + 14);
          if (badgePreview.kind === 'note') {
            const raw = markdownSource(hoveredNode.attachments.notesHtml ?? '').trim();
            if (!raw) return null;
            const isHtml = hoveredNode.attachments.notesFormat === 'html';
            const htmlTitle = isHtml ? extractHtmlTitle(raw) : null;
            const displayRaw = htmlTitle ?? raw;
            const lines = displayRaw.split(/\r?\n/).slice(0, 5);
            const snippet = lines.join('\n').slice(0, 280);
            const truncated = displayRaw.length > snippet.length;
            return (
              <div
                className="canvas-badge-hover-card"
                data-testid="canvas-note-hover-preview"
                style={{ left, top }}
              >
                <div className="canvas-badge-hover-title">
                  {isHtml ? '🌐' : '📝'} {hoveredNode.text || t('Заметка')}
                  {isHtml ? ' · HTML' : ''}
                </div>
                <div className="canvas-badge-hover-body">
                  {snippet}
                  {truncated ? '…' : ''}
                </div>
              </div>
            );
          }
          const files = hoveredNode.attachments.attachedFiles ?? [];
          if (files.length === 0) return null;
          const visibleFiles = files.slice(0, 4);
          const extra = files.length - visibleFiles.length;
          return (
            <div
              className="canvas-badge-hover-card"
              data-testid="canvas-files-hover-preview"
              style={{ left, top }}
            >
              <div className="canvas-badge-hover-title">
                📎 {hoveredNode.text || t('Прикреплённые файлы')}
              </div>
              <ul className="canvas-badge-hover-list">
                {visibleFiles.map((f) => (
                  <li key={f.id}>{f.name}</li>
                ))}
                {extra > 0 && (
                  <li className="canvas-badge-hover-more">
                    {format('и ещё {count}', { count: extra })}
                  </li>
                )}
              </ul>
            </div>
          );
        })()}

      {/* Полноразмерный просмотр изображения узла (Quick Look) */}
      {quickLookNodeId &&
        (() => {
          const qlNode = doc.nodes[quickLookNodeId];
          const qlAssetId = resolveNodeFullImageAssetId(qlNode);
          const qlUrl = qlAssetId ? getCachedAssetObjectUrl(doc.id, qlAssetId) : undefined;
          if (!qlNode || !qlAssetId || !qlUrl) return null;
          const meta = doc.assets[qlAssetId];
          const title =
            qlNode.text ||
            meta?.originalName ||
            resolveContentDisplaySummary(getNodeContent(qlNode), qlNode.fallbackRepresentation) ||
            t('Изображение');
          const dimsInfo =
            meta?.width && meta?.height
              ? `${meta.width} × ${meta.height} px`
              : undefined;

          return (
            <div
              data-testid="node-quick-look-modal"
              role="dialog"
              aria-modal="true"
              aria-label={format('Полноразмерный просмотр: {title}', { title })}
              onClick={() => setQuickLookNodeId(null)}
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 95,
                background: 'rgba(15, 23, 42, 0.82)',
                backdropFilter: 'blur(6px)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 24,
              }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  marginBottom: 12,
                  padding: '7px 14px',
                  borderRadius: 12,
                  background: 'rgba(15, 23, 42, 0.92)',
                  border: '1px solid rgba(148, 163, 184, 0.28)',
                  color: '#f8fafc',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                <span>{title}</span>
                {dimsInfo && (
                  <span style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 500 }}>
                    {dimsInfo}
                  </span>
                )}
                <a
                  href={qlUrl}
                  download={meta?.originalName || `${title}.png`}
                  className="btn"
                  style={{
                    height: 26,
                    padding: '0 10px',
                    fontSize: 12,
                    textDecoration: 'none',
                  }}
                >
                  {t('Скачать оригинал')}
                </a>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, padding: '0 10px', fontSize: 12 }}
                  onClick={() => setQuickLookNodeId(null)}
                >
                  {t('Закрыть (Esc)')}
                </button>
              </div>
              <img
                src={qlUrl}
                alt={title}
                onClick={(e) => e.stopPropagation()}
                style={{
                  maxWidth: 'min(92vw, 1600px)',
                  maxHeight: 'calc(88vh - 54px)',
                  objectFit: 'contain',
                  borderRadius: 12,
                  boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)',
                }}
              />
            </div>
          );
        })()}
    </div>
  );
};

function renderSvgMultilineText(
  node: MindNode,
  dims: { width: number; height: number },
  isDarkTheme: boolean,
  opacity?: number,
): React.ReactNode {
  if (!node.text.trim() && !node.attachments.icons?.length) return null;
  const { lines, lineHeight, fontSize, x, startY, align } = computeShapeTextLayout(node, dims);

  return (
    <text
      textAnchor={align === 'center' ? 'middle' : 'start'}
      fontFamily={`${node.style.fontFamily}, sans-serif`}
      fontSize={fontSize}
      fontWeight={node.style.bold ? 700 : 500}
      fontStyle={node.style.italic ? 'italic' : 'normal'}
      fill={adaptTextColorForDark(node.style.textColor, isDarkTheme)}
      fillOpacity={opacity !== undefined && opacity < 0.999 ? opacity : undefined}
      pointerEvents="none"
    >
      {lines.map((line, idx) => (
        <tspan key={idx} x={x} y={startY + idx * lineHeight}>
          {line || '\u00A0'}
        </tspan>
      ))}
    </text>
  );
}
