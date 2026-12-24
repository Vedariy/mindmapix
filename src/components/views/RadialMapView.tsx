import { useStore } from '@tanstack/react-store';
import { requestWebResource } from '../../core/plugins/webResource';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Crosshair,
  Edit3,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  type CanvasMultiFingerCallbacks,
  type CanvasMultiFingerController,
  attachCanvasMultiFingerGestures,
  computeWheelZoomFactor,
  zoomPanAroundLocalPoint,
} from '../../core/geometry/canvasGesturePhysics';
import { shouldAllowBrowserPinchZoomOut } from '../../core/geometry/viewportZoomGuard';
import { blurActiveExternalTextControl } from '../common/blurActiveTextControl';
import { canReorderSiblingNodes } from '../../core/layout/smartLayout';
import { getDescendantCount, getEffectiveVisibleChildrenIds } from '../../core/model/document';
import { computeGardenPulseTree } from '../../core/model/gardenPulseAndLod';
import {
  adaptBranchColorForDark,
  isDarkBackgroundColor,
  isDarkThemeId,
  lightenHex,
  resolveCanvasBackground,
  tintForTheme,
} from '../../core/model/palettes';
import type { MapSummary, MindNode } from '../../core/model/types';
import { useResolvedCanvasAttentionMask } from '../../core/plugins/registry';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { appSettingsStore, useResolvedUiDark } from '../../core/store/appSettingsStore';
import type { EditorController } from '../../core/store/editorStore';

interface RadialSector {
  node: MindNode;
  depth: number;
  startAngle: number;
  endAngle: number;
  innerRadius: number;
  outerRadius: number;
}

function computeSubtreeLeafWeight(
  doc: Parameters<typeof getEffectiveVisibleChildrenIds>[0],
  nodeId: string,
  localPreviewByNodeId?: Record<string, string>,
  visited = new Set<string>(),
): number {
  if (visited.has(nodeId)) return 1;
  visited.add(nodeId);
  const node = doc.nodes[nodeId];
  const children = getEffectiveVisibleChildrenIds(doc, nodeId, { localPreviewByNodeId });
  if (!node || node.collapsed || children.length === 0) {
    return 1;
  }
  let sum = 0;
  for (const cid of children) {
    sum += computeSubtreeLeafWeight(doc, cid, localPreviewByNodeId, visited);
  }
  return Math.max(1, sum);
}

function annularSectorPath(
  rInner: number,
  rOuter: number,
  startAngle: number,
  endAngle: number,
): string {
  const span = Math.min(Math.PI * 2 - 0.002, Math.max(0.008, endAngle - startAngle));
  const a0 = startAngle + 0.003;
  const a1 = startAngle + span;
  const largeArc = span > Math.PI ? 1 : 0;

  const x0 = Math.cos(a0) * rOuter;
  const y0 = Math.sin(a0) * rOuter;
  const x1 = Math.cos(a1) * rOuter;
  const y1 = Math.sin(a1) * rOuter;
  const x2 = Math.cos(a1) * rInner;
  const y2 = Math.sin(a1) * rInner;
  const x3 = Math.cos(a0) * rInner;
  const y3 = Math.sin(a0) * rInner;

  const f = (n: number) => n.toFixed(2);
  return [
    `M ${f(x0)} ${f(y0)}`,
    `A ${f(rOuter)} ${f(rOuter)} 0 ${largeArc} 1 ${f(x1)} ${f(y1)}`,
    `L ${f(x2)} ${f(y2)}`,
    `A ${f(rInner)} ${f(rInner)} 0 ${largeArc} 0 ${f(x3)} ${f(y3)}`,
    'Z',
  ].join(' ');
}

interface RadialMapViewProps {
  editor: EditorController;
  availableMaps?: MapSummary[];
  spacePressed?: boolean;
}

export const RadialMapView: React.FC<RadialMapViewProps> = ({
  editor,
  availableMaps = [],
  spacePressed = false,
}) => {
  const { t, format } = useLanguage();
  const doc = useStore(editor.store, (s) => s.doc);
  const forceCapturePanMode = spacePressed;
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const storeEditingNodeId = useStore(editor.store, (s) => s.editingNodeId);
  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );
  const thesisDriftsByNodeId = useStore(editor.store, (s) => s.thesisDriftsByNodeId);
  const summariesById = useMemo(() => {
    const m = new Map<string, MapSummary>();
    for (const s of availableMaps) m.set(s.id, s);
    return m;
  }, [availableMaps]);
  const gardenPulse = useMemo(
    () =>
      computeGardenPulseTree(doc, {
        summariesById,
        localPreviewByNodeId: localPreviewVariantByNodeId,
        thesisDriftsByNodeId,
      }),
    [doc, summariesById, localPreviewVariantByNodeId, thesisDriftsByNodeId],
  );
  const selectedSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);

  const [focusRootId, setFocusRootId] = useState<string>(doc.rootIds[0] ?? '');
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [radialZoom, setRadialZoom] = useState(1);
  const [panning, setPanning] = useState(false);
  const panningRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    clearOnStationaryClick: boolean;
  } | null>(null);
  const [threeFingerPanning, setThreeFingerPanning] = useState(false);
  const panZoomRef = useRef({ pan: panOffset, zoom: radialZoom });
  panZoomRef.current = { pan: panOffset, zoom: radialZoom };
  const multiFingerControllerRef = useRef<CanvasMultiFingerController | null>(null);
  const multiFingerCallbacksRef = useRef<CanvasMultiFingerCallbacks>({
    onZoomAtLocalPoint: () => {},
    onPanBy: () => {},
  });
  const [editingText, setEditingText] = useState<{ nodeId: string; value: string } | null>(null);
  const radialEditWrapRef = useRef<HTMLDivElement | null>(null);
  const radialInputRef = useRef<HTMLInputElement | null>(null);
  const pendingSelectRadialIdRef = useRef<string | null>(null);
  const editingTextRef = useRef<{ nodeId: string; value: string } | null>(null);
  const radialEditHandledRef = useRef(false);
  editingTextRef.current = editingText;

  const beginRadialNodeEdit = useCallback(
    (nodeId: string) => {
      const target = editor.store.state.doc.nodes[nodeId];
      if (!target || target.locked) return;
      editor.startEditing(nodeId);
      const next = { nodeId, value: target.text };
      radialEditHandledRef.current = false;
      pendingSelectRadialIdRef.current = nodeId;
      editingTextRef.current = next;
      setEditingText(next);
    },
    [editor],
  );

  useEffect(() => {
    if (!storeEditingNodeId) {
      editingTextRef.current = null;
      setEditingText(null);
      return;
    }
    const target = doc.nodes[storeEditingNodeId];
    if (!target) return;
    setEditingText((prev) => {
      if (prev?.nodeId === storeEditingNodeId) return prev;
      const next = { nodeId: storeEditingNodeId, value: target.text };
      radialEditHandledRef.current = false;
      pendingSelectRadialIdRef.current = storeEditingNodeId;
      editingTextRef.current = next;
      return next;
    });
  }, [storeEditingNodeId, doc.nodes]);

  useLayoutEffect(() => {
    const el = radialInputRef.current;
    if (!el || !editingText || pendingSelectRadialIdRef.current !== editingText.nodeId) return;
    pendingSelectRadialIdRef.current = null;
    el.focus({ preventScroll: true });
    el.select();
  }, [editingText]);

  const dismissRadialEditingText = useCallback(() => {
    if (radialEditHandledRef.current) return;
    const cur = editingTextRef.current;
    if (!cur) return;
    radialEditHandledRef.current = true;
    editingTextRef.current = null;
    editor.setEditingNodeDraft(cur.nodeId, cur.value);
    editor.dismissActiveEditing();
    setEditingText(null);
  }, [editor]);

  const confirmRadialEditingText = useCallback(() => {
    if (radialEditHandledRef.current) return;
    const cur = editingTextRef.current;
    if (!cur) return;
    radialEditHandledRef.current = true;
    editingTextRef.current = null;
    editor.updateNodeText(cur.nodeId, cur.value);
    editor.stopEditing();
    setEditingText(null);
  }, [editor]);

  useEffect(() => {
    if (!editingText) return;
    const onWindowPointerDownCapture = (ev: PointerEvent) => {
      if (ev.target instanceof Node && radialEditWrapRef.current?.contains(ev.target)) {
        return;
      }
      dismissRadialEditingText();
    };
    window.addEventListener('pointerdown', onWindowPointerDownCapture, true);
    return () => window.removeEventListener('pointerdown', onWindowPointerDownCapture, true);
  }, [editingText, dismissRadialEditingText]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const attentionMask = useResolvedCanvasAttentionMask({
    doc,
    selectedNodeIds,
    editingNodeId: editingText?.nodeId ?? null,
    viewMode: 'radial',
  });

  useEffect(() => {
    if (!doc.nodes[focusRootId] && doc.rootIds[0]) {
      setFocusRootId(doc.rootIds[0]);
    }
  }, [doc.nodes, doc.rootIds, focusRootId]);

  const applyRadialZoomAtLocalPoint = useCallback(
    (factor: number, localX: number, localY: number) => {
      if (factor === 1) return;
      const originX = (typeof window !== 'undefined' ? window.innerWidth : 1280) / 2;
      const originY = (typeof window !== 'undefined' ? window.innerHeight : 800) / 2;
      const cur = panZoomRef.current;
      const nextZoom = Math.max(0.3, Math.min(3, cur.zoom * factor));
      if (nextZoom === cur.zoom) return;
      const nextPan = zoomPanAroundLocalPoint({
        pan: cur.pan,
        zoom: cur.zoom,
        nextZoom,
        localX,
        localY,
        originX,
        originY,
      });
      panZoomRef.current = { pan: nextPan, zoom: nextZoom };
      setRadialZoom(nextZoom);
      setPanOffset(nextPan);
    },
    [],
  );

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (shouldAllowBrowserPinchZoomOut(e)) {
        return;
      }
      e.preventDefault();
      const factor = computeWheelZoomFactor(e, appSettingsStore.state.zoomSensitivity);
      if (factor !== 1) {
        const rect = el.getBoundingClientRect();
        applyRadialZoomAtLocalPoint(factor, e.clientX - rect.left, e.clientY - rect.top);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [applyRadialZoomAtLocalPoint]);

  multiFingerCallbacksRef.current = {
    onGestureInterrupt: () => {
      panningRef.current = null;
      setPanning(false);
    },
    onZoomAtLocalPoint: (factor, localX, localY) => {
      applyRadialZoomAtLocalPoint(factor, localX, localY);
    },
    onPanBy: (dx, dy) => {
      setPanOffset((p) => {
        const next = { x: p.x + dx, y: p.y + dy };
        panZoomRef.current = { ...panZoomRef.current, pan: next };
        return next;
      });
    },
    onThreeFingerPanStateChange: (active) => {
      setThreeFingerPanning(active);
    },
  };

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

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const cur = panningRef.current;
      if (!cur) return;
      if (!cur.moved && Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY) < 3) {
        return;
      }
      const refX = cur.moved ? cur.lastX : cur.startX;
      const refY = cur.moved ? cur.lastY : cur.startY;
      const dx = e.clientX - refX;
      const dy = e.clientY - refY;
      cur.lastX = e.clientX;
      cur.lastY = e.clientY;
      if (!cur.moved) {
        cur.moved = true;
        setPanning(true);
      }
      if (dx !== 0 || dy !== 0) {
        setPanOffset((p) => {
          const next = { x: p.x + dx, y: p.y + dy };
          panZoomRef.current = { ...panZoomRef.current, pan: next };
          return next;
        });
      }
    };
    const onUp = () => {
      const cur = panningRef.current;
      if (cur) {
        const shouldClear = cur.clearOnStationaryClick && !cur.moved;
        panningRef.current = null;
        setPanning(false);
        if (shouldClear) {
          editor.selectNode(null);
        }
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [editor]);

  const uiIsDark = useResolvedUiDark();
  const effectiveBg = resolveCanvasBackground(
    doc.settings.backgroundColor,
    doc.settings.themeId,
    uiIsDark,
  );
  const isDark = isDarkThemeId(doc.settings.themeId) || isDarkBackgroundColor(effectiveBg);
  const centerRadius = 78;
  const ringWidth = 96;

  const { centerNode, sectors } = useMemo(() => {
    const root = doc.nodes[focusRootId];
    if (!root) return { centerNode: undefined, sectors: [] as RadialSector[] };

    const out: RadialSector[] = [];
    const buildRing = (
      parentId: string,
      depth: number,
      startAngle: number,
      endAngle: number,
    ) => {
      const parent = doc.nodes[parentId];
      const effectiveChildren = getEffectiveVisibleChildrenIds(doc, parentId, {
        localPreviewByNodeId: localPreviewVariantByNodeId,
      });
      if (!parent || parent.collapsed || effectiveChildren.length === 0) return;

      const weights = effectiveChildren.map((cid) =>
        computeSubtreeLeafWeight(doc, cid, localPreviewVariantByNodeId),
      );
      const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
      let cursor = startAngle;

      effectiveChildren.forEach((cid, idx) => {
        const child = doc.nodes[cid];
        if (!child) return;
        const span = ((endAngle - startAngle) * weights[idx]!) / totalWeight;
        const nextCursor = cursor + span;
        const rIn = centerRadius + (depth - 1) * ringWidth;
        const rOut = rIn + ringWidth - 3;

        out.push({
          node: child,
          depth,
          startAngle: cursor,
          endAngle: nextCursor,
          innerRadius: rIn,
          outerRadius: rOut,
        });

        buildRing(cid, depth + 1, cursor, nextCursor);
        cursor = nextCursor;
      });
    };

    buildRing(root.id, 1, -Math.PI / 2, Math.PI * 1.5);
    return { centerNode: root, sectors: out };
  }, [doc, focusRootId, localPreviewVariantByNodeId]);

  const selectedNode = selectedNodeId ? doc.nodes[selectedNodeId] : undefined;
  const isFocusedSubtree = centerNode && centerNode.parentId !== null;

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      {/* Верхняя плашка выбора корня MultiMaps или возврата из Focus In */}
      {(doc.rootIds.length > 1 || isFocusedSubtree) && (
        <div
          className="floating-panel"
          style={{
            position: 'absolute',
            top: 66,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 18,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '5px 10px',
          }}
        >
          {isFocusedSubtree && centerNode?.parentId && (
            <button
              type="button"
              className="btn"
              style={{ height: 28, fontSize: 12 }}
              onClick={() => setFocusRootId(centerNode.parentId!)}
            >
              <RotateCcw size={13} /> {t('На уровень выше')}
            </button>
          )}
          {doc.rootIds.map((rid) => {
            const rNode = doc.nodes[rid];
            if (!rNode) return null;
            return (
              <button
                key={rid}
                type="button"
                className={`popup-chip ${focusRootId === rid ? 'active' : ''}`}
                onClick={() => setFocusRootId(rid)}
              >
                {rNode.text || t('Центр')}
              </button>
            );
          })}
        </div>
      )}

      <svg
        ref={svgRef}
        className={`canvas-stage ${
          panning || threeFingerPanning ? 'panning' : forceCapturePanMode ? 'pan-ready' : ''
        }`}
        style={{ backgroundColor: effectiveBg }}
        onAuxClick={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onPointerDownCapture={(e) => {
          if (multiFingerControllerRef.current?.isMultiFingerActive()) {
            return;
          }
          if (e.button === 1 || (e.button === 0 && forceCapturePanMode)) {
            e.preventDefault();
            e.stopPropagation();
            blurActiveExternalTextControl(e.target);
            panningRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              lastX: e.clientX,
              lastY: e.clientY,
              moved: true,
              clearOnStationaryClick: false,
            };
            setPanning(true);
          }
        }}
        onPointerDown={(e) => {
          if (multiFingerControllerRef.current?.isMultiFingerActive()) {
            return;
          }
          blurActiveExternalTextControl(e.target);
          if (e.button === 0 && e.target === svgRef.current) {
            panningRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              lastX: e.clientX,
              lastY: e.clientY,
              moved: false,
              clearOnStationaryClick: true,
            };
          }
        }}
      >
        <g
          transform={`translate(${window.innerWidth / 2 + panOffset.x}, ${
            window.innerHeight / 2 + panOffset.y
          }) scale(${radialZoom})`}
        >
          {sectors.map((sec) => {
            const isSelected = selectedSet.has(sec.node.id);
            const d = annularSectorPath(
              sec.innerRadius,
              sec.outerRadius,
              sec.startAngle,
              sec.endAngle,
            );

            const midAngle = (sec.startAngle + sec.endAngle) / 2;
            const midRadius = (sec.innerRadius + sec.outerRadius) / 2;
            const lx = Math.cos(midAngle) * midRadius;
            const ly = Math.sin(midAngle) * midRadius;

            const secColor = adaptBranchColorForDark(sec.node.style.branchColor, isDark);
            const arcLength = (sec.endAngle - sec.startAngle) * midRadius;
            const fill =
              sec.depth === 1
                ? isDark
                  ? tintForTheme(secColor, true)
                  : lightenHex(secColor, 0.72)
                : tintForTheme(secColor, isDark);

            // Поворачиваем текст вдоль радиуса так, чтобы он никогда не оказывался вверх ногами
            let deg = (midAngle * 180) / Math.PI;
            const normalizedDeg = ((deg % 360) + 360) % 360;
            if (normalizedDeg > 90 && normalizedDeg < 270) {
              deg += 180;
            }
            const showHorizontal = arcLength > 110 && sec.depth === 1;
            const maxChars = Math.max(4, Math.floor(Math.max(arcLength, ringWidth - 16) / 7.5));
            const hiddenCount =
              sec.node.collapsed && sec.node.childrenIds.length > 0
                ? getDescendantCount(doc, sec.node.id)
                : 0;
            const pulseSig = gardenPulse[sec.node.id];
            const pulseTags: string[] = [];
            if (pulseSig) {
              if (pulseSig.subtreeTensions > 0) pulseTags.push(`⚡${pulseSig.subtreeTensions}`);
              if (pulseSig.subtreeQuestions > 0) pulseTags.push(`?${pulseSig.subtreeQuestions}`);
              if (pulseSig.subtreeAssumptions > 0) pulseTags.push(`⚠${pulseSig.subtreeAssumptions}`);
              if (pulseSig.thesisDrift) pulseTags.push('△');
            }
            const pulseSuffix =
              sec.depth === 1 && pulseTags.length > 0 ? ` [${pulseTags.join(' ')}]` : '';
            const rawText =
              hiddenCount > 0
                ? `${sec.node.text} (+${hiddenCount})${pulseSuffix}`
                : `${sec.node.text}${pulseSuffix}`;
            const label =
              rawText.length > maxChars
                ? rawText.slice(0, maxChars - 1) + '…'
                : rawText;

            return (
              <g
                key={sec.node.id}
                className="radial-sector"
                data-radial-heat={pulseSig?.heatScore ?? 0}
                opacity={attentionMask ? attentionMask.getNodeOpacity(sec.node.id) : undefined}
                style={{ cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation();
                  const isMod = e.metaKey || e.ctrlKey;
                  if (e.shiftKey) {
                    editor.selectSiblingRange(sec.node.id, { orderMode: 'tree', additive: isMod });
                  } else if (isMod) {
                    editor.toggleNodeSelection(sec.node.id);
                  } else {
                    editor.selectNode(sec.node.id);
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (sec.node.content?.type === 'link') requestWebResource(editor, sec.node.id);
                  else beginRadialNodeEdit(sec.node.id);
                }}
              >
                <path
                  d={d}
                  fill={fill}
                  stroke={
                    isSelected
                      ? '#38bdf8'
                      : (pulseSig?.subtreeTensions ?? 0) > 0 || pulseSig?.thesisDrift
                        ? '#f59e0b'
                        : secColor
                  }
                  strokeWidth={
                    isSelected
                      ? 3.5
                      : (pulseSig?.heatScore ?? 0) >= 3
                        ? 2.8
                        : 1.8
                  }
                />
                {arcLength > 22 && label && (
                  <text
                    x={lx}
                    y={ly}
                    textAnchor="middle"
                    dominantBaseline="central"
                    transform={showHorizontal ? undefined : `rotate(${deg.toFixed(1)}, ${lx.toFixed(1)}, ${ly.toFixed(1)})`}
                    fontSize={Math.max(11, Math.min(15, 16 - sec.depth))}
                    fontWeight={sec.depth === 1 ? 650 : 500}
                    fill={isDark ? '#f8fafc' : '#0f172a'}
                    pointerEvents="none"
                  >
                    {label}
                  </text>
                )}
                <title>{sec.node.text}</title>
              </g>
            );
          })}

          {/* Центральный круг Radial Map */}
          {centerNode && (
            <g
              opacity={attentionMask ? attentionMask.getNodeOpacity(centerNode.id) : undefined}
              style={{ cursor: 'pointer' }}
              onClick={(e) => {
                e.stopPropagation();
                const isMod = e.metaKey || e.ctrlKey;
                if (e.shiftKey) {
                  editor.selectSiblingRange(centerNode.id, { orderMode: 'tree', additive: isMod });
                } else if (isMod) {
                  editor.toggleNodeSelection(centerNode.id);
                } else {
                  editor.selectNode(centerNode.id);
                }
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (centerNode.content?.type === 'link') requestWebResource(editor, centerNode.id);
                else beginRadialNodeEdit(centerNode.id);
              }}
            >
              <circle
                cx={0}
                cy={0}
                r={centerRadius - 4}
                fill={isDark ? '#1e293b' : '#ffffff'}
                stroke={centerNode.style.branchColor}
                strokeWidth={selectedSet.has(centerNode.id) ? 6 : 4.5}
              />
              <text
                x={0}
                y={0}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={16}
                fontWeight={700}
                fill={isDark ? '#f8fafc' : '#0f172a'}
                pointerEvents="none"
              >
                {centerNode.text.length > 18
                  ? centerNode.text.slice(0, 17) + '…'
                  : centerNode.text}
              </text>
            </g>
          )}
        </g>
      </svg>

      {/* Быстрые действия над группой одноранговых секторов или одиночным сектором в Radial View */}
      {selectedNodeIds.length > 1 && !editingText ? (
        <div
          className="floating-panel"
          style={{
            position: 'absolute',
            bottom: 18,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 20,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
          }}
        >
          <span style={{ fontSize: 12.5, fontWeight: 650, padding: '0 4px' }}>
            {format('Секторов: {count}', { count: selectedNodeIds.length })}
          </span>
          {canReorderSiblingNodes(doc, selectedNodeIds) && (
            <>
              <div className="toolbar-divider" />
              <button
                type="button"
                className="icon-btn"
                onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'rotate-ccw')}
                title={t('Сдвинуть сектора против часовой стрелки (Alt + [)')}
              >
                <RotateCcw size={15} /> {t('Против час.')}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'rotate-cw')}
                title={t('Сдвинуть сектора по часовой стрелке (Alt + ])')}
              >
                <RotateCw size={15} /> {t('По часовой')}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'sort-cw')}
                title={t('Отсортировать сектора (А→Я / 1→9) по часовой стрелке')}
              >
                {t('А→Я ↻')}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'sort-ccw')}
                title={t('Отсортировать сектора (А→Я / 1→9) против часовой стрелки')}
              >
                {t('А→Я ↺')}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'sort-created-cw')}
                title={t('Отсортировать сектора по очерёдности создания (по часовой стрелке)')}
              >
                {t('По созданию ↻')}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'sort-created-ccw')}
                title={t('Отсортировать сектора по очерёдности создания (против часовой стрелки)')}
              >
                {t('По созданию ↺')}
              </button>
            </>
          )}
        </div>
      ) : (
      selectedNode && !editingText && (
        <div
          className="floating-panel"
          style={{
            position: 'absolute',
            bottom: 18,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 20,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
          }}
        >
          <span
            style={{
              fontSize: 13,
              fontWeight: 650,
              maxWidth: 200,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              padding: '0 6px',
            }}
          >
            {selectedNode.text || t('(без текста)')}
          </span>
          <div className="toolbar-divider" />
          <button
            type="button"
            className="icon-btn"
            onClick={() => editor.addChildNode(selectedNode.id, 'organic')}
          >
            <Plus size={15} /> {t('Сектор')}
          </button>
          {selectedNode.childrenIds.length > 0 && (
            <button
              type="button"
              className={`icon-btn ${selectedNode.collapsed ? 'active' : ''}`}
              title={t('Свернуть / развернуть дочерние кольца (⌘/ · Alt+Клик — всё поддерево)')}
              onClick={(e) => editor.toggleCollapse(selectedNode.id, { recursive: e.altKey })}
            >
              {selectedNode.collapsed ? (
                <>
                  <ChevronsUpDown size={15} />{' '}
                  {format('Развернуть (+{count})', {
                    count: getDescendantCount(doc, selectedNode.id),
                  })}
                </>
              ) : (
                <>
                  <ChevronsDownUp size={15} /> {t('Свернуть')}
                </>
              )}
            </button>
          )}
          {selectedNode.childrenIds.length > 0 && selectedNode.id !== focusRootId && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setFocusRootId(selectedNode.id)}
            >
              <Crosshair size={15} /> {t('Фокус внутрь')}
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={() => beginRadialNodeEdit(selectedNode.id)}
          >
            <Edit3 size={15} /> {t('Текст')}
          </button>
          {(selectedNode.kind !== 'central' || doc.rootIds.length > 1) && (
            <button
              type="button"
              className="icon-btn"
              style={{ color: 'var(--danger)' }}
              onClick={() => editor.deleteNode(selectedNode.id)}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      )
      )}

      {editingText && (
        <div
          ref={radialEditWrapRef}
          className="inline-editor-overlay"
          style={{ left: '50%', top: '50%' }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <input
            ref={radialInputRef}
            type="text"
            className="inline-editor-textarea"
            autoFocus
            value={editingText.value}
            onChange={(e) => {
              const val = e.target.value;
              const next = { ...editingText, value: val };
              editingTextRef.current = next;
              setEditingText(next);
              editor.setEditingNodeDraft(editingText.nodeId, val);
            }}
            onBlur={() => {
              dismissRadialEditingText();
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                confirmRadialEditingText();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                radialEditHandledRef.current = true;
                editingTextRef.current = null;
                editor.cancelEditing();
                setEditingText(null);
              }
            }}
          />
        </div>
      )}
    </div>
  );
};
