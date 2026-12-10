import { useStore } from '@tanstack/react-store';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeRelationshipCurve,
  computeSubtreeCloudPath,
  projectPointToRelationshipCurvature,
} from '../../core/geometry/annotations';
import {
  type CubicBezier,
  computeBranchCurve,
  cubicToSvgPath,
  getNodeExitDirection,
  getOutwardGizmoAnchor,
  getSourceAnchorPoint,
} from '../../core/geometry/bezier';
import {
  buildBoxShapeGeometry,
  buildCentralShapeGeometry,
  getBoxTextLayoutSpec,
  getCentralTextInnerWidth,
} from '../../core/geometry/boxShapes';
import { measureNonTextContentUnit } from '../../core/geometry/fallbackVisuals';
import { findCanvasDropTargetNodeId } from '../../core/geometry/hitTest';
import { computeTaperedBranchPath, getBranchWidths } from '../../core/geometry/taperedPolygon';
import {
  type OrganicTextGuide,
  computeBoxDimensions,
  computeCentralDimensions,
  computeOrganicTextGuide,
  estimateTextWidth,
  isLeftHemisphere,
  wrapTextToLines,
} from '../../core/geometry/textLayout';
import { canReorderSiblingNodes } from '../../core/layout/smartLayout';
import {
  getNodeContent,
  isNonTextContent,
  resolveContentDisplaySummary,
} from '../../core/model/content';
import {
  getDescendantCount,
  getNextPaletteColor,
  getSubtreeIds,
  getVisibleNodeIds,
} from '../../core/model/document';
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
import type { AttachedFile, MapDocument, MindNode, Point } from '../../core/model/types';
import {
  isSupportedImportFileName,
  useRegisteredCanvasOverlays,
} from '../../core/plugins/registry';
import type { CanvasOverlayContribution, CollabSessionPort } from '../../core/plugins/types';
import {
  appSettingsStore,
  useAppSettings,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import {
  type EditorController,
  getMinimalTopLevelNodeIds,
} from '../../core/store/editorStore';
import { getCachedAssetObjectUrl } from '../../io/storage/mapRepository';
import { BranchTargetGizmo } from './BranchTargetGizmo';
import { ControlPointsOverlay } from './ControlPointsOverlay';
import { ContentUnitWorldSvg } from './FallbackRepresentationSvg';
import { InlineEditor } from './InlineEditor';
import { NodeContextPopup } from './NodeContextPopup';

type DragState =
  | {
      type: 'pan';
      lastClientX: number;
      lastClientY: number;
    }
  | {
      type: 'moveNode';
      nodeId: string;
      dragNodeIds: string[];
      collapseToSingleOnUp: boolean;
      startClientX: number;
      startClientY: number;
      lastWorld: Point;
      moved: boolean;
      altPressed: boolean;
      hitNodeId: string | null;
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
    }
  | {
      type: 'resizeBox';
      nodeId: string;
      startWorld: Point;
      initialWidth: number;
      initialHeight: number;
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
  onOpenInspectorTab: (tab: 'style' | 'content') => void;
  onOpenAttachedFiles?: (files: AttachedFile[], activeIndex: number, sourceLabel?: string) => void;
  onOpenLinkedMap?: (linkedMapId: string) => void;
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

function areAllDetachableLeafNodes(doc: MapDocument, dragNodeIds: string[]): boolean {
  if (dragNodeIds.length === 0) return false;
  return dragNodeIds.every((id) => {
    const node = doc.nodes[id];
    return Boolean(
      node &&
        !node.locked &&
        node.kind !== 'central' &&
        node.parentId !== null &&
        node.childrenIds.length === 0,
    );
  });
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

export const MindMapCanvas: React.FC<MindMapCanvasProps> = ({
  editor,
  collabSession,
  spacePressed,
  onOpenInspectorTab,
  onOpenAttachedFiles,
  onOpenLinkedMap,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasOverlays = useRegisteredCanvasOverlays();
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [popupNodeId, setPopupNodeId] = useState<string | null>(null);
  const [connectingSourceId, setConnectingSourceId] = useState<string | null>(null);
  const [cursorWorld, setCursorWorld] = useState<Point>({ x: 0, y: 0 });
  const [selectedImageRef, setSelectedImageRef] = useState<{
    nodeId: string;
    imageId: string;
  } | null>(null);

  const doc = useStore(editor.store, (s) => s.doc);
  const appSettings = useAppSettings();
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const selectedRelIds = useStore(editor.store, (s) => s.selectedRelIds);
  const hoveredNodeId = useStore(editor.store, (s) => s.hoveredNodeId);
  const editingNodeId = useStore(editor.store, (s) => s.editingNodeId);
  const editingRelId = useStore(editor.store, (s) => s.editingRelId);
  const [relEditText, setRelEditText] = useState('');
  const relInputRef = useRef<HTMLTextAreaElement | null>(null);

  const selectedSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);
  const selectedRelSet = useMemo(() => new Set(selectedRelIds), [selectedRelIds]);
  const isMultiNodeSelection = selectedNodeIds.length > 1;
  const totalSelectedObjects = selectedNodeIds.length + selectedRelIds.length;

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
    const rel = editor.store.state.doc.relationships?.find((r) => r.id === editingRelId);
    setRelEditText(rel?.label ?? '');
    const timer = window.setTimeout(() => {
      relInputRef.current?.focus();
      relInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editingRelId, editor]);

  // Отмена режима проведения связи по Escape
  useEffect(() => {
    if (!connectingSourceId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConnectingSourceId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [connectingSourceId]);

  const clientToWorld = (clientX: number, clientY: number): Point => {
    const rect = svgRef.current?.getBoundingClientRect();
    const localX = clientX - (rect?.left ?? 0);
    const localY = clientY - (rect?.top ?? 0);
    const vp = editor.store.state.doc.viewport;
    return {
      x: (localX - vp.x) / vp.zoom,
      y: (localY - vp.y) / vp.zoom,
    };
  };

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;

      // Ручной скролл/зум отключает режим следования за чужой камерой
      collabSession?.onManualViewportInteraction();

      if (e.ctrlKey || e.metaKey) {
        const sens = appSettingsStore.state.zoomSensitivity;
        const zoomFactor = Math.exp(-e.deltaY * 0.0045 * sens);
        editor.zoomAtScreenPoint(zoomFactor, localX, localY);
      } else {
        editor.panBy(-e.deltaX, -e.deltaY);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [editor, collabSession]);

  useEffect(() => {
    if (!dragState) return;

    const onPointerMove = (e: PointerEvent) => {
      if (dragState.type === 'pan') {
        const dx = e.clientX - dragState.lastClientX;
        const dy = e.clientY - dragState.lastClientY;
        editor.panBy(dx, dy);
        setDragState({
          ...dragState,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
        });
        return;
      }

      const world = clientToWorld(e.clientX, e.clientY);

      if (dragState.type === 'moveNode') {
        const screenDist = Math.hypot(
          e.clientX - dragState.startClientX,
          e.clientY - dragState.startClientY,
        );
        if (!dragState.moved && screenDist < 4) {
          if (e.altKey !== dragState.altPressed) {
            setDragState({ ...dragState, altPressed: e.altKey });
          }
          return;
        }
        if (!dragState.moved) {
          setPopupNodeId(null);
          editor.beginTransaction(
            dragState.dragNodeIds.length > 1 ? 'Перемещение выделенных веток' : 'Перемещение ветки',
          );
        }
        const dx = world.x - dragState.lastWorld.x;
        const dy = world.y - dragState.lastWorld.y;
        editor.moveNodesBy(dragState.dragNodeIds, dx, dy, true);

        const curDoc = editor.store.state.doc;
        const hitNodeId = e.altKey
          ? findCanvasDropTargetNodeId(curDoc, world, {
              excludedIds: computeMoveNodeForbiddenIds(curDoc, dragState.dragNodeIds),
            })
          : null;

        setDragState({
          ...dragState,
          lastWorld: world,
          moved: true,
          altPressed: e.altKey,
          hitNodeId,
        });
        return;
      }

      if (dragState.type === 'controlPoint') {
        editor.updateControlPoint(dragState.nodeId, dragState.pointIndex, world, true);
        return;
      }

      if (dragState.type === 'createBranch') {
        setDragState({
          ...dragState,
          currentWorld: world,
        });
        return;
      }

      if (dragState.type === 'resizeBox') {
        const dx = (world.x - dragState.startWorld.x) * 2;
        const dy = (world.y - dragState.startWorld.y) * 2;
        editor.resizeBoxNode(
          dragState.nodeId,
          dragState.initialWidth + dx,
          dragState.initialHeight + dy,
          true,
        );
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
          setDragState({ ...dragState, moved: true });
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
          setDragState({ ...dragState, moved: true });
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
      if (dragState.type === 'moveNode') {
        if (dragState.moved) {
          let committedLabel: string | undefined;
          if (e.altKey) {
            const curDoc = editor.store.state.doc;
            const endWorld = clientToWorld(e.clientX, e.clientY);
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
              } else if (
                finalHitId === null &&
                areAllDetachableLeafNodes(curDoc, dragState.dragNodeIds)
              ) {
                const converter = canvasOverlays.find((ov) =>
                  ov.canConvertDetachedLeafToNote?.({
                    doc: curDoc,
                    nodeIds: detachableTopIds,
                  }),
                );
                if (converter?.onConvertDetachedLeafToNote) {
                  const primaryNode =
                    curDoc.nodes[dragState.nodeId] ?? curDoc.nodes[detachableTopIds[0]!];
                  const items = detachableTopIds.map((id) => {
                    const n = curDoc.nodes[id];
                    if (!n || !primaryNode || detachableTopIds.length === 1) {
                      return { nodeId: id, worldPoint: endWorld };
                    }
                    return {
                      nodeId: id,
                      worldPoint: {
                        x: endWorld.x + (n.geometry.x - primaryNode.geometry.x),
                        y: endWorld.y + (n.geometry.y - primaryNode.geometry.y),
                      },
                    };
                  });
                  const converted = converter.onConvertDetachedLeafToNote({
                    doc: curDoc,
                    editor,
                    items,
                    inTransaction: true,
                  });
                  if (converted) {
                    committedLabel =
                      detachableTopIds.length > 1
                        ? 'Превращение веток в заметки-листки'
                        : 'Превращение ветки в заметку-листок';
                  }
                }
              }
            }
          }
          editor.commitTransaction(committedLabel);
        } else if (dragState.collapseToSingleOnUp) {
          editor.selectNode(dragState.nodeId);
        }
      } else if (dragState.type === 'moveBranchImage' || dragState.type === 'moveRelImage') {
        if (dragState.moved) {
          editor.commitTransaction();
        }
      } else if (
        dragState.type === 'controlPoint' ||
        dragState.type === 'resizeBox' ||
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
          editor.addChildNode(dragState.parentId, dragState.kind, {
            position: world,
            startEdit: true,
          });
        }
      }
      setDragState(null);
    };

    const onKeyChange = (e: KeyboardEvent) => {
      if (dragState.type !== 'moveNode') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (dragState.moved) {
          editor.cancelTransaction();
        }
        setDragState(null);
        return;
      }
      if (e.key === 'Alt' && e.type === 'keydown') {
        e.preventDefault();
      }
      if (e.altKey !== dragState.altPressed) {
        const curDoc = editor.store.state.doc;
        const hitNodeId =
          e.altKey && dragState.moved
            ? findCanvasDropTargetNodeId(curDoc, dragState.lastWorld, {
                excludedIds: computeMoveNodeForbiddenIds(curDoc, dragState.dragNodeIds),
              })
            : null;
        setDragState({
          ...dragState,
          altPressed: e.altKey,
          hitNodeId,
        });
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyChange);
    window.addEventListener('keyup', onKeyChange);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyChange);
      window.removeEventListener('keyup', onKeyChange);
    };
  }, [dragState, editor, canvasOverlays]);

  const visibleIds = useMemo(() => getVisibleNodeIds(doc), [doc]);
  const visibleSet = useMemo(() => new Set(visibleIds), [visibleIds]);

  const effectiveSteepness = doc.settings.branchSteepness ?? appSettings.branchSteepness;

  const branchCurves = useMemo(() => {
    const map = new Map<string, CubicBezier>();
    for (const id of visibleIds) {
      const node = doc.nodes[id];
      if (!node || !node.parentId || !visibleSet.has(node.parentId)) continue;
      const parent = doc.nodes[node.parentId];
      if (!parent) continue;
      map.set(
        id,
        computeBranchCurve(node, parent, doc.settings.organicness, effectiveSteepness),
      );
    }
    return map;
  }, [doc, visibleIds, visibleSet, effectiveSteepness]);

  const organicTextGuides = useMemo(() => {
    const map = new Map<string, OrganicTextGuide>();
    for (const id of visibleIds) {
      const node = doc.nodes[id];
      const curve = branchCurves.get(id);
      if (!node || node.kind !== 'organic' || !node.parentId || !curve) continue;
      const parent = doc.nodes[node.parentId];
      if (!parent) continue;
      const iconPrefix = node.attachments.icons?.length
        ? node.attachments.icons.join('') + ' '
        : '';
      map.set(
        id,
        computeOrganicTextGuide(
          node,
          parent,
          curve,
          doc.settings.branchThickness,
          `${iconPrefix}${node.text}`,
          doc.nodes,
        ),
      );
    }
    return map;
  }, [doc.nodes, doc.settings.branchThickness, visibleIds, branchCurves]);

  const startNodeMove = (nodeId: string, e: React.PointerEvent) => {
    if (e.button === 1 || spacePressed) {
      setDragState({ type: 'pan', lastClientX: e.clientX, lastClientY: e.clientY });
      return;
    }
    if (e.button !== 0) return;
    e.stopPropagation();

    // Если активен режим проведения связи — завершаем соединение на целевом узле
    if (connectingSourceId) {
      if (connectingSourceId !== nodeId) {
        editor.addRelationship(connectingSourceId, nodeId);
      }
      setConnectingSourceId(null);
      editor.selectNode(nodeId);
      return;
    }

    const isMod = e.metaKey || e.ctrlKey;
    if (e.shiftKey) {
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

    const curSelected = editor.store.state.selectedNodeIds;
    const keepGroupForDrag = curSelected.length > 1 && curSelected.includes(nodeId);
    if (!keepGroupForDrag) {
      editor.selectNode(nodeId);
    }

    const dragIds = keepGroupForDrag ? [...curSelected] : [nodeId];
    const movableIds = dragIds.filter((id) => !editor.store.state.doc.nodes[id]?.locked);
    if (movableIds.length === 0) {
      return;
    }

    const world = clientToWorld(e.clientX, e.clientY);
    setDragState({
      type: 'moveNode',
      nodeId,
      dragNodeIds: movableIds,
      collapseToSingleOnUp: keepGroupForDrag,
      startClientX: e.clientX,
      startClientY: e.clientY,
      lastWorld: world,
      moved: false,
      altPressed: Boolean(e.altKey),
      hitNodeId: null,
    });
  };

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
        converter: CanvasOverlayContribution;
      }
    | {
        mode: 'seeking-parent';
        branchIds: string[];
        cursorWorld: Point;
      }
    | null => {
    if (!dragState || dragState.type !== 'moveNode' || !dragState.moved || !dragState.altPressed) {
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

    if (dragState.hitNodeId === null && areAllDetachableLeafNodes(doc, dragState.dragNodeIds)) {
      const converter = canvasOverlays.find((ov) =>
        ov.canConvertDetachedLeafToNote?.({
          doc,
          nodeIds: detachableTopIds,
        }),
      );
      if (converter) {
        return {
          mode: 'convert-to-note',
          branchIds: detachableTopIds,
          cursorWorld: dragState.lastWorld,
          converter,
        };
      }
    }

    return {
      mode: 'seeking-parent',
      branchIds: detachableTopIds,
      cursorWorld: dragState.lastWorld,
    };
  }, [dragState, doc, canvasOverlays]);

  const detachingBranchSet = useMemo(
    () => new Set(altDetachIntent?.branchIds ?? []),
    [altDetachIntent],
  );

  // Контекстный пульт остаётся зафиксированным на выбранном узле (как в iMindMap при клике),
  // а при групповом выделении скрывается, чтобы не мешать перетаскиванию и стилизации группы
  const activeGizmoNodeId = isMultiNodeSelection ? null : (selectedNodeId ?? hoveredNodeId);
  const activeGizmoNode = activeGizmoNodeId ? doc.nodes[activeGizmoNodeId] : undefined;
  const editingNode = editingNodeId ? doc.nodes[editingNodeId] : undefined;

  const zoom = doc.viewport.zoom;
  const invZoom = 1 / Math.max(0.2, zoom);
  const controlScale = appSettings.canvasControlScale;
  const ctrlInvZoom = invZoom * controlScale;
  const isSpeedMode = doc.settings.viewMode === 'speed';
  const uiIsDark = useResolvedUiDark();
  const effectiveCanvasBg = useMemo(
    () =>
      resolveCanvasBackground(
        doc.settings.backgroundColor,
        doc.settings.themeId,
        uiIsDark,
      ),
    [doc.settings.backgroundColor, doc.settings.themeId, uiIsDark],
  );
  const isDarkCanvas = useMemo(
    () => isDarkThemeId(doc.settings.themeId) || isDarkBackgroundColor(effectiveCanvasBg),
    [doc.settings.themeId, effectiveCanvasBg],
  );
  const isDarkTheme = isDarkCanvas;
  const effectiveGridVisible = doc.settings.gridVisible && appSettings.gridStyle !== 'none';
  const gridStep = appSettings.gridStep * zoom;
  const gridOffsetX = ((doc.viewport.x % gridStep) + gridStep) % gridStep;
  const gridOffsetY = ((doc.viewport.y % gridStep) + gridStep) % gridStep;
  const gridColor = isDarkCanvas ? '#475569' : '#cbd5e1';
  const gridOpacity = isDarkCanvas ? appSettings.gridOpacityDark : appSettings.gridOpacityLight;

  const gizmoDirection: 1 | -1 = useMemo(() => {
    if (!activeGizmoNode || !activeGizmoNode.parentId) return 1;
    return getNodeExitDirection(doc, activeGizmoNode.id);
  }, [activeGizmoNode, doc]);

  const gizmoAnchor = useMemo(() => {
    if (!activeGizmoNode) return null;
    const parent = activeGizmoNode.parentId ? doc.nodes[activeGizmoNode.parentId] : undefined;
    return getOutwardGizmoAnchor(activeGizmoNode, parent, gizmoDirection);
  }, [activeGizmoNode, doc.nodes, gizmoDirection]);

  const popupNode = popupNodeId ? doc.nodes[popupNodeId] : undefined;
  const dotsScreenPos = useMemo(() => {
    if (!gizmoAnchor) return { x: 0, y: 0 };
    const hubWorldX = gizmoAnchor.x + gizmoDirection * 6 * ctrlInvZoom;
    const hubWorldY = gizmoAnchor.y;
    const hubScreenX = hubWorldX * zoom + doc.viewport.x;
    const hubScreenY = hubWorldY * zoom + doc.viewport.y;
    return {
      x: hubScreenX,
      y: hubScreenY - 24.5 * controlScale,
    };
  }, [gizmoAnchor, gizmoDirection, ctrlInvZoom, controlScale, zoom, doc.viewport.x, doc.viewport.y]);

  const rubberBandPreview = useMemo(() => {
    if (!dragState || dragState.type !== 'createBranch') return null;
    const parent = doc.nodes[dragState.parentId];
    if (!parent) return null;

    const previewColor =
      parent.kind === 'central'
        ? getNextPaletteColor(doc, parent.id)
        : parent.style.branchColor;
    const p0 = getSourceAnchorPoint(parent, dragState.currentWorld);
    const p3 = dragState.currentWorld;
    const dx = p3.x - p0.x;
    const dy = p3.y - p0.y;

    const c1FactorX = 0.36 - 0.19 * effectiveSteepness;
    const c1FactorY = 0.58 + 0.29 * effectiveSteepness;
    const c2FactorX = 0.64 - 0.20 * effectiveSteepness;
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
        : {
            p0,
            c1: { x: p0.x + c1FactorX * dx, y: p0.y + c1FactorY * dy },
            c2: { x: p0.x + c2FactorX * dx, y: p3.y },
            p3,
          };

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
    };
  }, [dragState, doc, effectiveSteepness]);

  const tryStartInlineEdit = (nodeId: string) => {
    if (collabSession?.isNodeBusyByRemotePeer(nodeId)) {
      return;
    }
    editor.startEditing(nodeId);
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.isContentEditable)
      ) {
        return;
      }
      const files = Array.from(e.clipboardData?.files ?? []).filter(
        (f) => !isSupportedImportFileName(f.name),
      );
      if (files.length === 0) return;

      const curDoc = editor.store.state.doc;
      const rect = svgRef.current?.getBoundingClientRect();
      const centerWorld: Point = rect
        ? {
            x: (rect.width * 0.5 - curDoc.viewport.x) / curDoc.viewport.zoom,
            y: (rect.height * 0.5 - curDoc.viewport.y) / curDoc.viewport.zoom,
          }
        : { x: 160, y: -80 };
      const targetNodeId = editor.store.state.selectedNodeId;

      for (const ov of canvasOverlays) {
        if (ov.onCanvasExternalFiles) {
          e.preventDefault();
          void ov.onCanvasExternalFiles({
            doc: curDoc,
            editor,
            isDark: isDarkTheme,
            files,
            worldPoint: centerWorld,
            targetNodeId,
            source: 'paste',
            onOpenAttachedFiles,
            onOpenInspectorTab,
          });
          break;
        }
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [canvasOverlays, editor, isDarkTheme, onOpenAttachedFiles, onOpenInspectorTab]);

  return (
    <div ref={containerRef} style={{ width: '100%', height: '100%', position: 'relative' }}>
      <svg
        ref={svgRef}
        className={`canvas-stage ${dragState?.type === 'pan' || spacePressed ? 'panning' : ''} ${
          dragState?.type === 'createBranch' || connectingSourceId ? 'creating-branch' : ''
        }`}
        style={{ backgroundColor: effectiveCanvasBg }}
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
          }
        }}
        onDrop={(e) => {
          const rawFiles = Array.from(e.dataTransfer?.files ?? []);
          if (rawFiles.length === 0) return;
          if (rawFiles.some((f) => isSupportedImportFileName(f.name))) {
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
          const w = clientToWorld(e.clientX, e.clientY);
          if (connectingSourceId) {
            setCursorWorld(w);
          }
          collabSession?.publishAwareness({ cursorWorld: w });
        }}
        onPointerLeave={() => {
          collabSession?.publishAwareness({ cursorWorld: null });
        }}
        onDoubleClick={(e) => {
          if (e.target === svgRef.current || (e.target as Element).id === 'canvas-bg-rect') {
            const worldPoint = clientToWorld(e.clientX, e.clientY);
            for (const ov of canvasOverlays) {
              const handled = ov.onCanvasBackgroundDoubleClick?.({
                doc,
                editor,
                isDark: isDarkTheme,
                worldPoint,
                event: e,
                onOpenAttachedFiles,
                onOpenInspectorTab,
              });
              if (handled) {
                e.stopPropagation();
                break;
              }
            }
          }
        }}
        onPointerDown={(e) => {
          if (e.button === 0 || e.button === 1) {
            if (e.target === svgRef.current || (e.target as Element).id === 'canvas-bg-rect') {
              editor.stopEditing();
              setPopupNodeId(null);
              if (connectingSourceId) {
                setConnectingSourceId(null);
                return;
              }
              if (!spacePressed && e.button === 0) {
                editor.selectNode(null);
              }
              setDragState({
                type: 'pan',
                lastClientX: e.clientX,
                lastClientY: e.clientY,
              });
            }
          }
        }}
      >
        <defs>
          {effectiveGridVisible && (
            <pattern
              id="mindmap-dot-grid"
              x={gridOffsetX}
              y={gridOffsetY}
              width={gridStep}
              height={gridStep}
              patternUnits="userSpaceOnUse"
            >
              {appSettings.gridStyle === 'lines' ? (
                <path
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
            refX="7"
            refY="4.5"
            orient="auto"
          >
            <path d="M 1 1 L 8 4.5 L 1 8 Z" fill="#65a30d" />
          </marker>

          {(doc.relationships ?? []).map((rel) => {
            const relColor = rel.color || '#65a30d';
            return (
              <React.Fragment key={`rel-markers-${rel.id}`}>
                <marker
                  id={`rel-arrow-end-${rel.id}`}
                  markerWidth="9"
                  markerHeight="9"
                  refX="7"
                  refY="4.5"
                  orient="auto"
                >
                  <path d="M 1 1 L 8 4.5 L 1 8 Z" fill={relColor} />
                </marker>
                <marker
                  id={`rel-arrow-start-${rel.id}`}
                  markerWidth="9"
                  markerHeight="9"
                  refX="7"
                  refY="4.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 1 1 L 8 4.5 L 1 8 Z" fill={relColor} />
                </marker>
              </React.Fragment>
            );
          })}

          {visibleIds.map((id) => {
            const guide = organicTextGuides.get(id);
            if (!guide) return null;
            return <path key={`tp-${id}`} id={`live-tp-${id}`} d={guide.pathD} />;
          })}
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

        <g transform={`translate(${doc.viewport.x}, ${doc.viewport.y}) scale(${zoom})`}>
          {/* Подложки плагинов в мировых координатах (например, AQAL-компас и контуры кластеров) */}
          {canvasOverlays.map((ov) =>
            ov.renderWorldUnderlay ? (
              <React.Fragment key={`world-underlay-${ov.id}`}>
                {ov.renderWorldUnderlay({
                  doc,
                  editor,
                  isDark: isDarkTheme,
                  zoom,
                  spacePressed,
                  onOpenAttachedFiles,
                  onOpenInspectorTab,
                })}
              </React.Fragment>
            ) : null,
          )}

          {/* Слой 0: Облачные границы (Cloud Boundaries) вокруг поддеревьев */}
          {(doc.boundaries ?? []).map((b) => {
            const cloud = computeSubtreeCloudPath(doc, b.nodeId);
            if (!cloud) return null;
            return (
              <path
                key={`boundary-${b.id}`}
                className="cloud-boundary-path"
                d={cloud.pathD}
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
                <title>Облачная граница (двойной клик — убрать)</title>
              </path>
            );
          })}

          {/* Слой 1: Ветки (органические сужающиеся в Organic-режиме, чистые линии в Speed-режиме) */}
          {visibleIds.map((id) => {
            const node = doc.nodes[id];
            const curve = branchCurves.get(id);
            if (!node || !node.parentId || !curve) return null;
            const parent = doc.nodes[node.parentId];
            if (!parent) return null;

            const { startWidth, endWidth } = getBranchWidths(
              parent,
              doc.settings.branchThickness,
              doc.nodes,
            );
            const polyD = computeTaperedBranchPath(curve, startWidth, endWidth, 28);
            const strokePathD = cubicToSvgPath(curve);
            const isSelected = selectedSet.has(id);
            const isDetaching = detachingBranchSet.has(id);

            return (
              <g
                key={`branch-${id}`}
                opacity={isDetaching ? 0.24 : 1}
                onPointerEnter={() => editor.setHoveredNode(id)}
                onPointerLeave={() => {
                  if (hoveredNodeId === id) editor.setHoveredNode(null);
                }}
              >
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
                    stroke={adaptBranchColorForDark(node.style.branchColor, isDarkTheme)}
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
                    stroke={adaptBranchColorForDark(node.style.branchColor, isDarkTheme)}
                    strokeWidth={parent.kind === 'central' ? 3.4 : 2.2}
                    strokeLinecap="round"
                    pointerEvents="none"
                  />
                ) : (
                  <path
                    d={polyD}
                    fill={adaptBranchColorForDark(node.style.branchColor, isDarkTheme)}
                    pointerEvents="none"
                  />
                )}
                <path
                  d={strokePathD}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={Math.max(18 * invZoom, isSpeedMode ? 14 : startWidth)}
                  strokeLinecap="round"
                  style={{ cursor: 'pointer' }}
                  onPointerDown={(e) => startNodeMove(id, e)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    tryStartInlineEdit(id);
                  }}
                />
              </g>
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
            const { curve } = computeRelationshipCurve(src, tgt, rel.curvatureOffset ?? -60);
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
              <g key={`rel-${rel.id}`} className="relationship-edge">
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
                    Соединительная линия (клик — инспектор стиля и контента, двойной клик — текст)
                  </title>
                </path>
              </g>
            );
          })}

          {/* Живой предпросмотр проводимой связи */}
          {connectingSourceId && doc.nodes[connectingSourceId] && (
            <path
              d={cubicToSvgPath(
                computeRelationshipCurve(doc.nodes[connectingSourceId]!, cursorWorld, -55).curve,
              )}
              fill="none"
              stroke="#65a30d"
              strokeWidth={2.5}
              strokeDasharray="6 5"
              markerEnd="url(#rel-arrowhead)"
              pointerEvents="none"
            />
          )}

          {/* Предпросмотр вытягиваемой новой ветки */}
          {rubberBandPreview && (
            <g opacity={0.78} pointerEvents="none">
              <path d={rubberBandPreview.pathD} fill={rubberBandPreview.color} />
              {rubberBandPreview.kind === 'box' && (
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
            const iconPrefix = node.attachments.icons?.length
              ? node.attachments.icons.join('') + ' '
              : '';

            if (node.kind === 'box') {
              const dims = computeBoxDimensions(node, doc);
              const x = node.geometry.x - dims.width / 2;
              const y = node.geometry.y - dims.height / 2;
              const strokeColor = adaptBranchColorForDark(node.style.branchColor, isDarkTheme);
              const fill = adaptFillColorForDark(
                node.style.fillColor,
                node.style.branchColor,
                isDarkTheme,
                false,
              );
              const shapeGeom = buildBoxShapeGeometry(
                node.style.boxShape,
                x,
                y,
                dims.width,
                dims.height,
                0,
              );
              const selectionGeom = isSelected
                ? buildBoxShapeGeometry(node.style.boxShape, x, y, dims.width, dims.height, 4)
                : null;
              const textSpec = getBoxTextLayoutSpec(node.style.boxShape, dims.width, dims.height);

              return (
                <g
                  key={`box-${id}`}
                  onPointerEnter={() => editor.setHoveredNode(id)}
                  onPointerLeave={() => {
                    if (hoveredNodeId === id) editor.setHoveredNode(null);
                  }}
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
                    strokeWidth={3}
                    strokeLinejoin={shapeGeom.strokeLinejoin}
                  />
                  {shapeGeom.detailPathD && (
                    <path
                      d={shapeGeom.detailPathD}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={2}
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
                          isDark={isDarkTheme}
                          surface="node-box"
                        />
                      </g>
                    ) : (
                      renderSvgMultilineText(
                        node,
                        dims.width,
                        textSpec.align,
                        iconPrefix,
                        textSpec.innerWidth,
                        textSpec.offsetX,
                        textSpec.offsetY,
                        isDarkTheme,
                      )
                    ))}

                  {isPrimarySingle && !node.locked && (
                    <rect
                      x={x + dims.width - 6 * ctrlInvZoom}
                      y={y + dims.height - 6 * ctrlInvZoom}
                      width={11 * ctrlInvZoom}
                      height={11 * ctrlInvZoom}
                      rx={2.5 * ctrlInvZoom}
                      fill="#ffffff"
                      stroke="#0284c7"
                      strokeWidth={2 * ctrlInvZoom}
                      style={{ cursor: 'nwse-resize' }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        editor.beginTransaction('Изменение размера блока');
                        setDragState({
                          type: 'resizeBox',
                          nodeId: id,
                          startWorld: clientToWorld(e.clientX, e.clientY),
                          initialWidth: dims.width,
                          initialHeight: dims.height,
                        });
                      }}
                    />
                  )}
                </g>
              );
            }

            if (node.kind === 'central') {
              const { width: w, height: h } = computeCentralDimensions(node);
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
              const centralSelectGeom = isSelected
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
                  onPointerEnter={() => editor.setHoveredNode(id)}
                  onPointerLeave={() => {
                    if (hoveredNodeId === id) editor.setHoveredNode(null);
                  }}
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
                          strokeWidth={8}
                          strokeLinejoin={centralGeom.strokeLinejoin}
                        />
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
                          isDark={isDarkTheme}
                          surface="node-central"
                        />
                      </g>
                    ) : (
                      renderSvgMultilineText(
                        node,
                        w - 16,
                        'center',
                        iconPrefix,
                        centralTextInnerW,
                        0,
                        0,
                        isDarkTheme,
                      )
                    ))}

                  {isPrimarySingle && !node.locked && (
                    <rect
                      x={x + w - 5 * ctrlInvZoom}
                      y={y + h - 5 * ctrlInvZoom}
                      width={11 * ctrlInvZoom}
                      height={11 * ctrlInvZoom}
                      rx={2.5 * ctrlInvZoom}
                      fill="#ffffff"
                      stroke="#0284c7"
                      strokeWidth={2 * ctrlInvZoom}
                      style={{ cursor: 'nwse-resize' }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        editor.beginTransaction('Изменение размера центральной идеи');
                        setDragState({
                          type: 'resizeBox',
                          nodeId: id,
                          startWorld: clientToWorld(e.clientX, e.clientY),
                          initialWidth: w,
                          initialHeight: h,
                        });
                      }}
                    >
                      <title>Потяните для изменения размера центральной идеи</title>
                    </rect>
                  )}
                </g>
              );
            }

            return null;
          })}

          {/* Слой 4: Текст вдоль органических веток + бейджи */}
          {visibleIds.map((id) => {
            const node = doc.nodes[id];
            if (!node) return null;
            const curve = branchCurves.get(id);
            const isEditing = editingNodeId === id;
            const hasNotes = Boolean(node.attachments.notesHtml);
            const hasFiles = (node.attachments.attachedFiles?.length ?? 0) > 0;
            const hasLinks = node.attachments.links.length > 0;
            const hasSubmap = Boolean(node.attachments.linkedMapId);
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
              <g key={`labels-${id}`}>
                {node.kind === 'organic' && curve && !isEditing && !isSpeedMode && hasRichContent && (
                  (() => {
                    const unitDims = measureNonTextContentUnit({
                      doc,
                      content: node.content!,
                      explicitFallback: node.fallbackRepresentation,
                      surface: 'node-organic',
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
                        onPointerEnter={() => editor.setHoveredNode(id)}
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
                          isDark={isDarkTheme}
                          surface="node-organic"
                        />
                      </g>
                    );
                  })()
                )}

                {node.kind === 'organic' && curve && !isEditing && isSpeedMode && (
                  (() => {
                    const speedFontSize = Math.min(18, Math.max(13, node.style.fontSize - 2));
                    const textW = estimateTextWidth(
                      displayLabel || '…',
                      speedFontSize,
                      node.style.fontFamily,
                      node.style.bold,
                    );
                    const pillW = Math.max(76, Math.min(280, textW + 28));
                    const pillH = Math.max(32, speedFontSize + 16);
                    const leftSide = isLeftHemisphere(curve);
                    const pillX = leftSide ? node.geometry.x : node.geometry.x - pillW;
                    const pillY = node.geometry.y - pillH / 2;
                    const pillFill = tintForTheme(node.style.branchColor, isDarkTheme);

                    return (
                      <g
                        className="speed-pill-node"
                        style={{ cursor: 'pointer' }}
                        onPointerEnter={() => editor.setHoveredNode(id)}
                        onPointerDown={(e) => startNodeMove(id, e)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          editor.startEditing(id);
                        }}
                      >
                        <rect
                          x={pillX}
                          y={pillY}
                          width={pillW}
                          height={pillH}
                          rx={pillH / 2}
                          fill={pillFill}
                          stroke={
                            selectedSet.has(id)
                              ? '#38bdf8'
                              : adaptBranchColorForDark(node.style.branchColor, isDarkTheme)
                          }
                          strokeWidth={selectedSet.has(id) ? 3 : 1.8}
                        />
                        <text
                          x={pillX + pillW / 2}
                          y={node.geometry.y}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontFamily={`${node.style.fontFamily}, sans-serif`}
                          fontSize={speedFontSize}
                          fontWeight={node.style.bold ? 700 : 550}
                          fontStyle={node.style.italic ? 'italic' : 'normal'}
                          fill={adaptTextColorForDark(node.style.textColor, isDarkTheme)}
                          pointerEvents="none"
                        >
                          {displayLabel.length > 34
                            ? displayLabel.slice(0, 33) + '…'
                            : displayLabel}
                        </text>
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
                    return (
                      <text
                        fontFamily={`${node.style.fontFamily}, sans-serif`}
                        fontSize={node.style.fontSize}
                        fontWeight={node.style.bold ? 700 : 400}
                        fontStyle={node.style.italic ? 'italic' : 'normal'}
                        fill={adaptTextColorForDark(node.style.textColor, isDarkTheme)}
                        textAnchor="middle"
                        style={{ cursor: 'pointer', userSelect: 'none' }}
                        onPointerEnter={() => editor.setHoveredNode(id)}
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

                {(hasSubmap || hasNotes || hasFiles || hasLinks || node.pinned || node.locked) &&
                  (() => {
                    let badgeX = node.geometry.x;
                    let badgeY = node.geometry.y - 16;
                    let stackDir = 1;

                    if (node.kind === 'central') {
                      const { width: cw, height: ch } = computeCentralDimensions(node);
                      badgeX = node.geometry.x + cw * 0.3;
                      badgeY = node.geometry.y - ch * 0.5 - 6 * controlScale;
                    } else if (node.kind === 'box') {
                      const dims = computeBoxDimensions(node);
                      badgeX = node.geometry.x + dims.width / 2 - 12;
                      badgeY = node.geometry.y - dims.height / 2 - 11 * controlScale;
                    } else {
                      const dir = curve && isLeftHemisphere(curve) ? -1 : 1;
                      const isLeaf = node.childrenIds.length === 0;
                      const gizmoHere = activeGizmoNodeId === id;

                      if (isLeaf && !gizmoHere) {
                        // Выносим бейджи наружу за кончик листовой ветки — никогда не перекрывают текст
                        badgeX = node.geometry.x + dir * (16 * controlScale);
                        badgeY = node.geometry.y - 5 * controlScale;
                        stackDir = dir;
                      } else {
                        // Для родительских веток или активного 4-кнопочного пульта поднимаем бейджи строго над верхней границей текста
                        const textClearance = Math.max(15, node.style.fontSize) + 18;
                        const inwardShift = gizmoHere ? 32 * controlScale : 16 * controlScale;
                        badgeX = node.geometry.x - dir * inwardShift;
                        badgeY = node.geometry.y - textClearance * controlScale;
                        stackDir = -dir;
                      }
                    }

                    const badgeOffset = (indexStep: number) => stackDir * indexStep;
                    const notesShift = hasSubmap ? 23 : 0;
                    const filesShift = notesShift + (hasNotes ? 23 : 0);
                    const linksShift = filesShift + (hasFiles ? 23 : 0);
                    const pinnedShift = linksShift + (hasLinks ? 23 : 0);
                    const lockedShift = pinnedShift + (node.pinned ? 18 : 0);

                    return (
                      <g
                        data-node-badges={id}
                        data-badge-stack-dir={stackDir}
                        transform={`translate(${badgeX.toFixed(1)}, ${badgeY.toFixed(1)}) scale(${controlScale.toFixed(2)})`}
                      >
                        {hasSubmap && (
                          <g
                            data-submap-portal={node.attachments.linkedMapId}
                            style={{ cursor: 'pointer' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (node.attachments.linkedMapId && onOpenLinkedMap) {
                                onOpenLinkedMap(node.attachments.linkedMapId);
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
                              fill={isDarkTheme ? '#0e2c26' : '#d1fae5'}
                              stroke="#10b981"
                              strokeWidth={1.3}
                            />
                            <text x={0} y={3} textAnchor="middle" fontSize={11}>
                              🗺️
                            </text>
                            <title>
                              Открыть вложенную карту:{' '}
                              {node.attachments.linkedMapTitle || 'Подкарта'}
                            </title>
                          </g>
                        )}

                        {hasNotes && (
                          <g
                            transform={`translate(${badgeOffset(notesShift)}, 0)`}
                            style={{ cursor: 'pointer' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              editor.selectNode(id);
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
                            <title>Открыть заметку узла</title>
                          </g>
                        )}

                        {hasFiles && (
                          <g
                            transform={`translate(${badgeOffset(filesShift)}, 0)`}
                            style={{ cursor: 'pointer' }}
                            onClick={(e) => {
                              e.stopPropagation();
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
                              Открыть прикреплённый файл ({node.attachments.attachedFiles?.length ?? 0})
                            </title>
                          </g>
                        )}

                        {hasLinks && (
                          <g
                            transform={`translate(${badgeOffset(linksShift)}, 0)`}
                            style={{ cursor: 'pointer' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              const firstWeb = node.attachments.links.find((l) => l.kind === 'WEB');
                              if (firstWeb && /^https?:\/\//i.test(firstWeb.url)) {
                                window.open(firstWeb.url, '_blank', 'noopener,noreferrer');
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
                            <title>{node.attachments.links[0]?.url}</title>
                          </g>
                        )}

                        {node.pinned && (
                          <g transform={`translate(${badgeOffset(pinnedShift)}, 0)`}>
                            <text x={0} y={3} textAnchor="middle" fontSize={11}>
                              📌
                            </text>
                            <title>Закреплена от авто-раскладки Clean Up (Pin)</title>
                          </g>
                        )}

                        {node.locked && (
                          <g transform={`translate(${badgeOffset(lockedShift)}, 0)`}>
                            <text x={0} y={3} textAnchor="middle" fontSize={11}>
                              🔒
                            </text>
                            <title>Заблокирована от ручных изменений (Alt+L)</title>
                          </g>
                        )}
                      </g>
                    );
                  })()}

                {node.childrenIds.length > 0 &&
                  (() => {
                    const isGizmoHost =
                      activeGizmoNodeId === id &&
                      !editingNodeId &&
                      !dragState &&
                      !connectingSourceId;
                    const strokeColor = adaptBranchColorForDark(node.style.branchColor, isDarkTheme);
                    const parentNode = node.parentId ? doc.nodes[node.parentId] : undefined;
                    const exitDir: 1 | -1 =
                      node.kind === 'central' ? 1 : getNodeExitDirection(doc, id);

                    if (hiddenCount > 0) {
                      // Если пульт узла активен прямо сейчас — кнопка +N уже встроена в нижний слот BranchTargetGizmo
                      if (isGizmoHost) return null;

                      let badgeX: number;
                      let badgeY: number;
                      let stubFromX: number | null = null;
                      let stubToX: number | null = null;
                      const pillW = hiddenCount >= 100 ? 40 : hiddenCount >= 10 ? 34 : 30;

                      if (node.kind === 'central') {
                        const cDims = computeCentralDimensions(node);
                        badgeX = node.geometry.x;
                        badgeY = node.geometry.y + cDims.height / 2 + 6 * controlScale;
                      } else {
                        const outAnchor = getOutwardGizmoAnchor(node, parentNode, exitDir);
                        const gap = 8 * controlScale;
                        badgeX = outAnchor.x + exitDir * (gap + (pillW * controlScale) / 2);
                        badgeY = outAnchor.y;
                        stubFromX = outAnchor.x;
                        stubToX = outAnchor.x + exitDir * gap;
                      }

                      return (
                        <g className="branch-fold-indicator is-collapsed">
                          {stubFromX !== null && stubToX !== null && (
                            <line
                              x1={stubFromX}
                              y1={badgeY}
                              x2={stubToX}
                              y2={badgeY}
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
                              Развернуть поддерево (+{hiddenCount}) · ⌘/ (Alt+Клик — развернуть все вложенные ветви)
                            </title>
                          </g>
                        </g>
                      );
                    }

                    // Узел развёрнут и имеет дочерние ветки: на развилке веток рисуем компактную кнопку сворачивания «−»
                    if (node.kind === 'central' || isGizmoHost) {
                      return null;
                    }

                    const outAnchor = getOutwardGizmoAnchor(node, parentNode, exitDir);
                    return (
                      <g
                        className="branch-fold-indicator is-expanded"
                        data-fold-toggle={id}
                        data-fold-state="expanded"
                        transform={`translate(${outAnchor.x.toFixed(1)}, ${outAnchor.y.toFixed(1)}) scale(${controlScale.toFixed(2)})`}
                        style={{ cursor: 'pointer' }}
                        opacity={0.86}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          editor.toggleCollapse(id, { recursive: e.altKey });
                        }}
                      >
                        <circle
                          cx={0}
                          cy={0}
                          r={8}
                          fill={isDarkTheme ? '#182132' : '#ffffff'}
                          stroke={strokeColor}
                          strokeWidth={1.8}
                        />
                        <line
                          x1={-3.4}
                          y1={0}
                          x2={3.4}
                          y2={0}
                          stroke={isDarkTheme ? '#e6edf7' : '#334155'}
                          strokeWidth={1.9}
                          strokeLinecap="round"
                          pointerEvents="none"
                        />
                        <title>
                          Свернуть поддерево (⌘/) · Alt+Клик — рекурсивно свернуть все вложенные ветви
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
              <g key={`rel-overlay-${rel.id}`} className="relationship-overlay">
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
                        <title>Открыть заметку связи</title>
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
                            onOpenAttachedFiles(files, 0, rel.label || 'Соединительная линия');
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
                          Прикреплённые файлы ({rel.attachments?.attachedFiles?.length ?? 0})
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
                      <title>Потяните для изменения дуги (двойной клик — сбросить изгиб)</title>
                    </g>

                    {/* Компактная панель быстрых действий со связью */}
                    <g
                      className="relationship-quick-bar"
                      transform={`translate(${midPoint.x}, ${
                        midPoint.y - (hasRelLabel ? pillH / 2 + 22 * ctrlInvZoom : 26 * ctrlInvZoom)
                      })`}
                    >
                      <rect
                        x={-58 * ctrlInvZoom}
                        y={-13 * ctrlInvZoom}
                        width={116 * ctrlInvZoom}
                        height={26 * ctrlInvZoom}
                        rx={13 * ctrlInvZoom}
                        fill={isDarkTheme ? '#171e2c' : '#ffffff'}
                        stroke={isDarkTheme ? '#334155' : '#cbd5e1'}
                        strokeWidth={1.3 * ctrlInvZoom}
                      />
                      {/* Подписать текст */}
                      <g
                        transform={`translate(${-41 * ctrlInvZoom}, 0)`}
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
                        <title>Подписать связь (F2)</title>
                      </g>

                      {/* Развернуть направление */}
                      <g
                        transform={`translate(${-14 * ctrlInvZoom}, 0)`}
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          editor.reverseRelationshipDirection(rel.id);
                        }}
                      >
                        <circle
                          cx={0}
                          cy={0}
                          r={10 * ctrlInvZoom}
                          fill={isDarkTheme ? '#232d40' : '#f1f5f9'}
                        />
                        <text
                          x={0}
                          y={3.8 * ctrlInvZoom}
                          textAnchor="middle"
                          fontSize={11.5 * ctrlInvZoom}
                          fill={isDarkTheme ? '#e2e8f0' : '#334155'}
                          fontWeight={700}
                        >
                          ⇄
                        </text>
                        <title>Развернуть направление стрелки</title>
                      </g>

                      {/* Открыть вкладку контента (заметки, файлы, ссылки, картинки) */}
                      <g
                        transform={`translate(${14 * ctrlInvZoom}, 0)`}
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
                        <title>Заметки, файлы и вложения связи</title>
                      </g>

                      {/* Удалить связь */}
                      <g
                        transform={`translate(${41 * ctrlInvZoom}, 0)`}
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
                        <title>Удалить связь (Delete)</title>
                      </g>
                    </g>
                  </>
                )}
              </g>
            );
          })}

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
                    Потяните для вращения (Shift — шаг 15°, двойной клик — сбросить в 0°)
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
                      Потяните для масштабирования (удерживайте Shift для свободных пропорций)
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
                  doc,
                  editor,
                  isDark: isDarkTheme,
                  zoom,
                  spacePressed,
                  onOpenAttachedFiles,
                  onOpenInspectorTab,
                })}
              </React.Fragment>
            ) : null,
          )}

          {/* Слой 5.8: Живой предпросмотр Alt-отсоединения (перепривязка к новому родителю / превращение крайнего листа в заметку) */}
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
                      : target.text.trim() || 'узел';
                  const label =
                    altDetachIntent.branchIds.length > 1
                      ? `🔗 Привязать (${altDetachIntent.branchIds.length}) к «${shortTargetName}»`
                      : `🔗 Привязать к «${shortTargetName}»`;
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
                    `${iconPrefix}${primaryLeaf?.text ?? ''}`.trim() || 'Заметка';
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
                  const badgeText =
                    altDetachIntent.branchIds.length > 1
                      ? `🗒 Отпустите → в заметки (${altDetachIntent.branchIds.length})`
                      : '🗒 Отпустите → в заметку-листок';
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

                // Режим seeking-parent (ветка с дочерним поддеревом над пустым пространством)
                const hintLabel = '🔗 Наведите на другой узел для смены родителя';
                const hintW = Math.max(
                  210,
                  estimateTextWidth(hintLabel, 11, 'Inter', true) + 24,
                );
                return (
                  <g
                    data-alt-detach-mode="seeking-parent"
                    transform={`translate(${altDetachIntent.cursorWorld.x.toFixed(1)}, ${(altDetachIntent.cursorWorld.y - 26).toFixed(1)})`}
                  >
                    <rect
                      x={-hintW / 2}
                      y={-11}
                      width={hintW}
                      height={22}
                      rx={11}
                      fill={isDarkTheme ? '#1e293b' : '#0f172a'}
                      fillOpacity={0.9}
                      stroke="#38bdf8"
                      strokeWidth={1.4}
                    />
                    <text
                      x={0}
                      y={3.8}
                      textAnchor="middle"
                      fontFamily="Inter, sans-serif"
                      fontSize={11}
                      fontWeight={650}
                      fill="#f8fafc"
                    >
                      {hintLabel}
                    </text>
                  </g>
                );
              })()}
            </g>
          )}

          {/* Слой 6: Контекстный 4-кнопочный пульт узла (iMindMap Branch Action Target) */}
          {activeGizmoNode && gizmoAnchor && !editingNodeId && !dragState && !connectingSourceId && (
            <BranchTargetGizmo
              anchor={gizmoAnchor}
              zoom={zoom}
              controlScale={controlScale}
              direction={gizmoDirection}
              popupOpen={popupNodeId === activeGizmoNode.id}
              locked={Boolean(activeGizmoNode.locked)}
              hasChildren={activeGizmoNode.childrenIds.length > 0}
              collapsed={activeGizmoNode.collapsed}
              hiddenCount={
                activeGizmoNode.collapsed && activeGizmoNode.childrenIds.length > 0
                  ? getDescendantCount(doc, activeGizmoNode.id)
                  : 0
              }
              onStartMoveNode={(e) => startNodeMove(activeGizmoNode.id, e)}
              onStartCreateDrag={(kind, e) => {
                setPopupNodeId(null);
                editor.selectNode(activeGizmoNode.id);
                const startWorld = clientToWorld(e.clientX, e.clientY);
                setDragState({
                  type: 'createBranch',
                  parentId: activeGizmoNode.id,
                  kind,
                  startWorld,
                  currentWorld: startWorld,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                });
              }}
              onTogglePopup={() => {
                editor.selectNode(activeGizmoNode.id);
                setPopupNodeId((prev) =>
                  prev === activeGizmoNode.id ? null : activeGizmoNode.id,
                );
              }}
              onToggleFold={(recursive) => {
                setPopupNodeId(null);
                editor.toggleCollapse(activeGizmoNode.id, { recursive });
              }}
            />
          )}
        </g>
      </svg>

      {/* Всплывающее меню «•••» с 9 дополнительными инструментами */}
      {popupNode && !editingNode && !dragState && (
        <NodeContextPopup
          doc={doc}
          node={popupNode}
          editor={editor}
          dotsScreenPos={dotsScreenPos}
          onClose={() => setPopupNodeId(null)}
          onStartConnectRelationship={(sourceId) => setConnectingSourceId(sourceId)}
          onOpenInspectorTab={onOpenInspectorTab}
          onOpenAttachedFiles={onOpenAttachedFiles}
        />
      )}

      {/* Плашка мультивыделения */}
      {appSettings.showSelectionHints &&
        totalSelectedObjects > 1 &&
        !connectingSourceId &&
        !editingNode && (
        <div className="floating-panel multi-select-banner">
          <span>
            Выделено объектов: <strong>{totalSelectedObjects}</strong>
          </span>
          <span className="multi-select-hint">Shift — ряд веток · ⌘ — добавить/убрать</span>
          <button
            type="button"
            className="btn"
            style={{ height: 26, padding: '0 10px', fontSize: 12 }}
            onClick={() => editor.selectNode(null)}
          >
            Сбросить (Esc)
          </button>
        </div>
      )}

      {/* Подсказка режима проведения стрелки связи */}
      {connectingSourceId && (
        <div className="connecting-banner">
          <span>Кликните по целевому узлу для создания связи</span>
          <button
            type="button"
            className="btn"
            style={{ height: 26, padding: '0 10px', fontSize: 12 }}
            onClick={() => setConnectingSourceId(null)}
          >
            Отмена (Esc)
          </button>
        </div>
      )}

      {/* Быстрая плашка действий для группового выделения узлов */}
      {isMultiNodeSelection && !connectingSourceId && (
        <div className="floating-panel multi-select-floating-bar">
          <span style={{ fontSize: 12.5, fontWeight: 650 }}>
            Выбрано узлов: {selectedNodeIds.length}
          </span>

          {canReorderSiblingNodes(doc, selectedNodeIds) && (
            <>
              <div className="toolbar-divider" />
              <button
                type="button"
                className="btn"
                style={{ height: 28, padding: '0 9px', fontSize: 12 }}
                onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'rotate-ccw')}
                title="Сдвинуть одноранговые ветки на шаг против часовой стрелки (Alt + [)"
              >
                <span>↺ Против час.</span>
              </button>
              <button
                type="button"
                className="btn"
                style={{ height: 28, padding: '0 9px', fontSize: 12 }}
                onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'rotate-cw')}
                title="Сдвинуть одноранговые ветки на шаг по часовой стрелке (Alt + ])"
              >
                <span>↻ По часовой</span>
              </button>
              <button
                type="button"
                className="btn"
                style={{ height: 28, padding: '0 9px', fontSize: 12 }}
                onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'sort-cw')}
                title="Отсортировать одноранговые ветки (А→Я / 1→9) по часовой стрелке (Alt + Shift + ])"
              >
                <span>А→Я ↻</span>
              </button>
              <button
                type="button"
                className="btn"
                style={{ height: 28, padding: '0 9px', fontSize: 12 }}
                onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'sort-ccw')}
                title="Отсортировать одноранговые ветки (А→Я / 1→9) против часовой стрелки (Alt + Shift + [)"
              >
                <span>А→Я ↺</span>
              </button>
            </>
          )}

          <div className="toolbar-divider" />
          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 28, padding: '0 10px', fontSize: 12 }}
            onClick={() => editor.numberNodes(selectedNodeIds)}
            title="Пронумеровать выбранные узлы сверху вниз (1. 2. 3.)"
          >
            <span>1. 2. 3. Пронумеровать</span>
          </button>
          {selectedNodeIds.some((nid) => /^\s*\d+[.)]\s+/.test(doc.nodes[nid]?.text ?? '')) && (
            <button
              type="button"
              className="btn"
              style={{ height: 28, padding: '0 10px', fontSize: 12 }}
              onClick={() => editor.unnumberNodes(selectedNodeIds)}
              title="Убрать нумерацию с выбранных узлов"
            >
              <span>Снять нумерацию</span>
            </button>
          )}
        </div>
      )}

      {collabSession?.renderCanvasOverlay(doc)}

      {editingNode && (
        <InlineEditor
          key={editingNode.id}
          doc={doc}
          node={editingNode}
          onCommit={(nodeId, text) => {
            editor.updateNodeText(nodeId, text);
            editor.stopEditing();
          }}
          onCancel={() => editor.cancelEditing()}
          onCommitAndAddChild={(nodeId, text) => {
            editor.updateNodeText(nodeId, text);
            editor.stopEditing();
            editor.addChildNode(nodeId, 'organic');
          }}
        />
      )}

      {editingRelId &&
        (() => {
          const rel = doc.relationships?.find((r) => r.id === editingRelId);
          if (!rel) return null;
          const src = doc.nodes[rel.sourceNodeId];
          const tgt = doc.nodes[rel.targetNodeId];
          if (!src || !tgt) return null;
          const { midPoint } = computeRelationshipCurve(src, tgt, rel.curvatureOffset ?? -60);
          const screenX = midPoint.x * zoom + doc.viewport.x;
          const screenY = midPoint.y * zoom + doc.viewport.y;
          const relColor = adaptBranchColorForDark(rel.color || '#65a30d', isDarkTheme);
          const relFontSizePx = Math.max(
            12.5,
            (rel.style?.fontSize ?? 12.5) * Math.min(1.3, Math.max(0.88, zoom)),
          );
          const relFontFamily = rel.style?.fontFamily ?? 'Inter';
          const relBold = rel.style?.bold ?? true;
          const relItalic = rel.style?.italic ?? false;
          const maxParaW = (relEditText || 'Подпись связи…')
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
            >
              <textarea
                ref={relInputRef}
                aria-label="Текст соединительной линии"
                value={relEditText}
                placeholder="Подпись связи…"
                rows={relWrappedRows}
                onChange={(e) => {
                  setRelEditText(e.target.value);
                  const el = e.currentTarget;
                  el.style.height = 'auto';
                  if (el.scrollHeight > 0) {
                    el.style.height = `${Math.min(280, el.scrollHeight + 4)}px`;
                  }
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    editor.updateRelationshipLabel(rel.id, relEditText);
                    editor.stopEditing();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    editor.stopEditing();
                  }
                }}
                onBlur={() => {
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
              doc,
              editor,
              isDark: isDarkTheme,
              onOpenAttachedFiles,
              onOpenInspectorTab,
            })}
          </React.Fragment>
        ) : null,
      )}
    </div>
  );
};

function renderSvgMultilineText(
  node: MindNode,
  maxWidth: number,
  align: 'left' | 'center',
  iconPrefix = '',
  customInnerWidth?: number,
  offsetX = 0,
  offsetY = 0,
  isDarkTheme = false,
): React.ReactNode {
  const fullText = `${iconPrefix}${node.text}`;
  if (!fullText.trim()) return null;
  const wrapWidth = customInnerWidth ?? Math.max(60, maxWidth - 24);
  const lines = wrapTextToLines(
    fullText,
    wrapWidth,
    node.style.fontSize,
    node.style.fontFamily,
    node.style.bold,
  );
  const lineHeight = node.style.fontSize * 1.28;
  const totalH = lines.length * lineHeight;
  const startY = node.geometry.y + offsetY - totalH / 2 + node.style.fontSize * 0.88;
  const x =
    align === 'center'
      ? node.geometry.x + offsetX
      : node.geometry.x - maxWidth / 2 + 13 + offsetX;

  return (
    <text
      textAnchor={align === 'center' ? 'middle' : 'start'}
      fontFamily={`${node.style.fontFamily}, sans-serif`}
      fontSize={node.style.fontSize}
      fontWeight={node.style.bold ? 700 : 500}
      fontStyle={node.style.italic ? 'italic' : 'normal'}
      fill={adaptTextColorForDark(node.style.textColor, isDarkTheme)}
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
