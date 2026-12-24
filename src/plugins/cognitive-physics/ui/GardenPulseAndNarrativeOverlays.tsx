// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { Activity, Check, Eye, Maximize2, Sparkles, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getEffectiveNodeGrowthAngle,
  getNodeExitDirection,
  getOutwardGizmoAnchor,
} from '../../../core/geometry/bezier';
import { resolveProgressiveLodFocusWithAdaptiveLayout } from '../../../core/layout/adaptiveZoomLayout';
import { getEffectiveVisibleChildrenIds } from '../../../core/model/decisionForks';
import {
  computeGardenPulseTree,
  computeSubtreeDigest,
  resolveSemanticLodState,
} from '../../../core/model/gardenPulseAndLod';
import { getValidNarrativeThreads } from '../../../core/model/narrativeThreads';
import { isTensionRelationship } from '../../../core/model/tensionPoles';
import type { MapSummary, NodeThesisDriftDraft } from '../../../core/model/types';
import { useAllowedSystemOneProviders } from '../../../core/plugins/registry';
import type { PluginEditorContext } from '../../../core/plugins/types';
import { useAppSettings } from '../../../core/store/appSettingsStore';
import { getVisibleMapPaneSize } from '../../../core/store/editorStore';

export const GardenPulseAndNarrativeWorldOverlay: React.FC<
  PluginEditorContext & { zoom: number }
> = ({ doc, editor, isDark, zoom, availableMaps = [] }) => {
  const gardenPulseOpticActive = useStore(editor.store, (s) => s.gardenPulseOpticActive);
  const semanticLodEnabled = useStore(editor.store, (s) => s.semanticLodEnabled);
  const adaptiveZoomLayoutEnabled = useStore(editor.store, (s) => s.adaptiveZoomLayoutEnabled);
  const canopySummariesByNodeId = useStore(editor.store, (s) => s.canopySummariesByNodeId);
  const thesisDriftsByNodeId = useStore(editor.store, (s) => s.thesisDriftsByNodeId);
  const narrativeSplitOpen = useStore(editor.store, (s) => s.narrativeSplitOpen);
  const narrativeStrokePicking = useStore(editor.store, (s) => s.narrativeStrokePicking);
  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const editingNodeId = useStore(editor.store, (s) => s.editingNodeId);
  const appSettings = useAppSettings();

  const summariesById = useMemo(() => {
    const m = new Map<string, MapSummary>();
    for (const s of availableMaps) m.set(s.id, s);
    return m;
  }, [availableMaps]);

  const pulseByNodeId = useMemo(
    () =>
      computeGardenPulseTree(doc, {
        summariesById,
        localPreviewByNodeId: localPreviewVariantByNodeId,
        thesisDriftsByNodeId,
      }),
    [doc, summariesById, localPreviewVariantByNodeId, thesisDriftsByNodeId],
  );

  const semanticLod = useMemo(
    () =>
      resolveSemanticLodState(doc, {
        zoom,
        uiControlScale: appSettings.uiControlScale,
        enabled: semanticLodEnabled,
        editingNodeId,
        selectedNodeIds,
        localPreviewByNodeId: localPreviewVariantByNodeId,
        canopySummariesByNodeId,
        pulseByNodeId,
      }),
    [
      doc,
      zoom,
      appSettings.uiControlScale,
      semanticLodEnabled,
      editingNodeId,
      selectedNodeIds,
      localPreviewVariantByNodeId,
      canopySummariesByNodeId,
      pulseByNodeId,
    ],
  );

  // Закон тишины InStream: тепловизор включается по запросу либо автоматически на панорамном зуме (< 0.40 * scale)
  const showThermalPulse = gardenPulseOpticActive || semanticLod.isSatelliteCanopyZoom;
  const invZoom = Math.max(0.55, 1 / Math.max(0.14, zoom));
  const uiScale = appSettings.uiControlScale ?? 1;

  const activeThread = useMemo(() => {
    if (!narrativeSplitOpen && !narrativeStrokePicking) return null;
    const threads = getValidNarrativeThreads(doc);
    const activeId = doc.meta.activeNarrativeThreadId;
    return threads.find((t) => t.id === activeId) ?? threads[0] ?? null;
  }, [doc, narrativeSplitOpen, narrativeStrokePicking]);

  const visibleSet = useMemo(
    () => new Set(semanticLod.lodVisibleNodeIds),
    [semanticLod.lodVisibleNodeIds],
  );

  return (
    <g className="garden-pulse-and-narrative-overlay">
      {/* 1. Золотая нить Маршрута рассказа (1 -> 2 -> 3) при открытом Split-Screen или росчерке */}
      {activeThread && activeThread.stationNodeIds.length > 0 && (
        <g data-testid="narrative-canvas-thread-overlay">
          {activeThread.stationNodeIds.map((nid, idx) => {
            if (idx === 0) return null;
            const prevId = activeThread.stationNodeIds[idx - 1]!;
            const a = doc.nodes[prevId];
            const b = doc.nodes[nid];
            if (!a || !b) return null;
            return (
              <line
                key={`thread-seg-${prevId}-${nid}`}
                x1={a.geometry.x}
                y1={a.geometry.y}
                x2={b.geometry.x}
                y2={b.geometry.y}
                stroke="#0284c7"
                strokeWidth={2.2 * Math.min(2.2, invZoom)}
                strokeOpacity={0.55}
                strokeDasharray={`${7 * Math.min(2, invZoom)} ${5 * Math.min(2, invZoom)}`}
                pointerEvents="none"
              />
            );
          })}

          {activeThread.stationNodeIds.map((nid, idx) => {
            const node = doc.nodes[nid];
            if (!node) return null;
            const r = 10.5 * Math.min(2.2, invZoom);
            return (
              <g
                key={`thread-station-badge-${nid}`}
                transform={`translate(${node.geometry.x - 46 * Math.min(1.8, invZoom)}, ${
                  node.geometry.y - 22 * Math.min(1.8, invZoom)
                })`}
                pointerEvents="none"
              >
                <circle cx={0} cy={0} r={r} fill="#0284c7" />
                <text
                  x={0}
                  y={3.6 * Math.min(2.2, invZoom)}
                  textAnchor="middle"
                  fontSize={10 * Math.min(2.2, invZoom)}
                  fontWeight={700}
                  fill="#ffffff"
                >
                  {idx + 1}
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* 2. Мембранные счётчики оптически втянутой листвы Semantic LOD (`·N` без мутации node.collapsed) */}
      {semanticLod.isLodActive &&
        Object.entries(semanticLod.retractedCountByHostId).map(([hostId, count]) => {
          if (count <= 0 || !visibleSet.has(hostId)) return null;
          const host = doc.nodes[hostId];
          if (!host) return null;
          const parentNode = host.parentId ? doc.nodes[host.parentId] : undefined;
          const exitDir: 1 | -1 = host.kind === 'central' ? 1 : getNodeExitDirection(doc, hostId);
          const outAnchor = getOutwardGizmoAnchor(host, parentNode, exitDir);
          const effAngle = getEffectiveNodeGrowthAngle(doc, hostId);
          const ux = Math.cos(effAngle);
          const uy = Math.sin(effAngle);
          const s = Math.min(2.8, invZoom) * uiScale;
          const pillW = count >= 100 ? 40 : count >= 10 ? 36 : 32;
          const pillH = 18;
          const gap = 7 * s;
          const pillRadiusAlong = ((Math.abs(ux) * pillW + Math.abs(uy) * pillH) * s) / 2;
          const badgeX = outAnchor.x + ux * (gap + pillRadiusAlong);
          const badgeY = outAnchor.y + uy * (gap + pillRadiusAlong);
          const stubToX = outAnchor.x + ux * gap;
          const stubToY = outAnchor.y + uy * gap;
          const previewStep = resolveProgressiveLodFocusWithAdaptiveLayout(doc, hostId, {
            currentZoom: zoom,
            uiControlScale: uiScale,
            paneWidth: 1000,
            paneHeight: 700,
            localPreviewByNodeId: localPreviewVariantByNodeId,
            semanticLodEnabled,
            adaptiveZoomLayoutEnabled: false,
          });
          return (
            <g key={`lod-membrane-wrap-${hostId}`} className="semantic-lod-reveal">
              {host.kind !== 'central' && (
                <line
                  x1={outAnchor.x}
                  y1={outAnchor.y}
                  x2={stubToX}
                  y2={stubToY}
                  stroke={host.style.branchColor}
                  strokeWidth={1.5 * s}
                  strokeLinecap="round"
                  pointerEvents="none"
                />
              )}
              <g
                data-testid={`semantic-lod-membrane-${hostId}`}
                transform={`translate(${badgeX.toFixed(1)}, ${badgeY.toFixed(1)})`}
                style={{ cursor: 'pointer' }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  const pane = getVisibleMapPaneSize();
                  const rawDoc = editor.store.state.doc;
                  const step = resolveProgressiveLodFocusWithAdaptiveLayout(rawDoc, hostId, {
                    currentZoom: rawDoc.viewport.zoom,
                    uiControlScale: uiScale,
                    paneWidth: pane.width,
                    paneHeight: pane.height,
                    localPreviewByNodeId: localPreviewVariantByNodeId,
                    semanticLodEnabled,
                    adaptiveZoomLayoutEnabled,
                  });
                  if (step) {
                    editor.focusNodeInViewport(hostId, pane.width, pane.height, step.targetZoom, {
                      focusPoint: step.focusPoint,
                      durationMs: step.durationMs,
                    });
                  } else {
                    editor.focusNodeInViewport(hostId, pane.width, pane.height, 0.78);
                  }
                }}
              >
                <rect
                  x={(-pillW / 2) * s}
                  y={(-pillH / 2) * s}
                  width={pillW * s}
                  height={pillH * s}
                  rx={(pillH / 2) * s}
                  fill={isDark ? 'rgba(30, 41, 59, 0.94)' : 'rgba(241, 245, 249, 0.96)'}
                  stroke={host.style.branchColor}
                  strokeWidth={1.25 * s}
                />
                <text
                  x={0}
                  y={3.4 * s}
                  textAnchor="middle"
                  fontSize={9.8 * s}
                  fontWeight={700}
                  fill={isDark ? '#e2e8f0' : '#334155'}
                  pointerEvents="none"
                >
                  ·{count}
                </text>
                <title>
                  {previewStep?.hasMoreStages
                    ? `Оптически скрыто веток: ${count} (нажмите, чтобы плавно раскрыть следующий уровень)`
                    : `Оптически скрыто веток: ${count} (нажмите, чтобы плавно приблизить и раскрыть)`}
                </title>
              </g>
            </g>
          );
        })}

      {/* 3. Спутниковые капсулы 1-фразовой выжимки кроны (< 0.40x, с единой геометрией и экранным declutter) */}
      {semanticLod.canopyCapsules.map((cap) => {
        const s = invZoom * uiScale;
        const boxW = cap.screenWidth * invZoom;
        const boxH = cap.screenHeight * invZoom;
        const worldPosX = cap.worldX + cap.screenOffsetX * invZoom;
        const worldPosY = cap.worldY + cap.screenOffsetY * invZoom;
        const clipId = `canopy-cap-clip-${cap.trunkNodeId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        const padClip = 6 * invZoom;
        return (
          <g
            key={`canopy-cap-${cap.trunkNodeId}`}
            className="semantic-lod-reveal"
            data-testid={`semantic-canopy-capsule-${cap.trunkNodeId}`}
            transform={`translate(${worldPosX.toFixed(1)}, ${worldPosY.toFixed(1)})`}
            style={{ cursor: 'pointer' }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              const pane = getVisibleMapPaneSize();
              const rawDoc = editor.store.state.doc;
              const step = resolveProgressiveLodFocusWithAdaptiveLayout(
                rawDoc,
                cap.trunkNodeId,
                {
                  currentZoom: rawDoc.viewport.zoom,
                  uiControlScale: uiScale,
                  paneWidth: pane.width,
                  paneHeight: pane.height,
                  localPreviewByNodeId: localPreviewVariantByNodeId,
                  semanticLodEnabled,
                  adaptiveZoomLayoutEnabled,
                },
              );
              if (step) {
                editor.focusNodeInViewport(
                  cap.trunkNodeId,
                  pane.width,
                  pane.height,
                  step.targetZoom,
                  {
                    focusPoint: step.focusPoint,
                    durationMs: step.durationMs,
                  },
                );
              } else {
                editor.focusNodeInViewport(cap.trunkNodeId, pane.width, pane.height, 0.78);
              }
            }}
          >
            <defs>
              <clipPath id={clipId}>
                <rect
                  x={-boxW / 2 + padClip}
                  y={-boxH / 2}
                  width={Math.max(1, boxW - padClip * 2)}
                  height={boxH}
                />
              </clipPath>
            </defs>
            <rect
              x={-boxW / 2}
              y={-boxH / 2}
              width={boxW}
              height={boxH}
              rx={boxH / 2}
              fill={isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.97)'}
              stroke={cap.color}
              strokeWidth={1.5 * s}
            />
            <text
              x={0}
              y={3.8 * s}
              textAnchor="middle"
              fontSize={11.5 * s}
              fontWeight={650}
              fill={isDark ? '#f8fafc' : '#0f172a'}
              clipPath={`url(#${clipId})`}
              pointerEvents="none"
            >
              {cap.displayText}
            </text>
            <title>{`Крона «${cap.trunkTitle}»: ${cap.summaryText} (клик — приблизить)`}</title>
          </g>
        );
      })}

      {/* 4. Восходящий тепловизор «Пульс сада» и сигнал «Трещина тезиса» (Edit-before-Graft) */}
      {showThermalPulse &&
        semanticLod.lodVisibleNodeIds.map((nid) => {
          const node = doc.nodes[nid];
          const sig = pulseByNodeId[nid];
          if (!node || !sig || node.kind === 'central') return null;
          if (sig.heatScore < 1.5 && !sig.thesisDrift) return null;

          const s = Math.min(2.6, invZoom) * uiScale;
          const chips: string[] = [];
          if (sig.subtreeTensions > 0) chips.push(`⚡${sig.subtreeTensions}`);
          if (sig.subtreeQuestions > 0) chips.push(`?${sig.subtreeQuestions}`);
          if (sig.subtreeAssumptions > 0) chips.push(`⚠${sig.subtreeAssumptions}`);
          const chipLabel = chips.join(' ');
          const haloColor = sig.thesisDrift
            ? '#e11d48'
            : sig.subtreeTensions > 0
              ? '#f59e0b'
              : '#0ea5e9';

          return (
            <g
              key={`garden-pulse-${nid}`}
              data-testid={`garden-pulse-node-${nid}`}
              data-pulse-heat={sig.heatScore}
            >
              <ellipse
                cx={node.geometry.x}
                cy={node.geometry.y}
                rx={70 * Math.min(1.6, invZoom)}
                ry={24 * Math.min(1.6, invZoom)}
                fill={haloColor}
                fillOpacity={0.09}
                stroke={haloColor}
                strokeOpacity={0.45}
                strokeWidth={1.3 * Math.min(1.8, invZoom)}
                pointerEvents="none"
              />

              {chipLabel && !semanticLod.isSatelliteCanopyZoom && (
                <g
                  transform={`translate(${node.geometry.x + 54 * Math.min(1.6, invZoom)}, ${
                    node.geometry.y - 22 * Math.min(1.6, invZoom)
                  })`}
                  pointerEvents="none"
                >
                  <rect
                    x={-28 * s}
                    y={-8.5 * s}
                    width={56 * s}
                    height={17 * s}
                    rx={8.5 * s}
                    fill={isDark ? '#1e293b' : '#ffffff'}
                    stroke={haloColor}
                    strokeWidth={1.1 * s}
                  />
                  <text
                    x={0}
                    y={3.2 * s}
                    textAnchor="middle"
                    fontSize={9.2 * s}
                    fontWeight={700}
                    fill={haloColor}
                  >
                    {chipLabel}
                  </text>
                </g>
              )}

              {/* Трещина тезиса: 1-клик обновление заголовка родителя через Edit-before-Graft */}
              {sig.thesisDrift && (
                <g
                  transform={`translate(${node.geometry.x}, ${
                    node.geometry.y + 28 * Math.min(1.7, invZoom)
                  })`}
                  style={{ cursor: 'pointer' }}
                  data-testid={`thesis-drift-badge-${nid}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    editor.applyThesisDriftTitle(nid, sig.thesisDrift!.suggestedTitle);
                  }}
                >
                  <rect
                    x={-88 * s}
                    y={-10 * s}
                    width={176 * s}
                    height={20 * s}
                    rx={10 * s}
                    fill={isDark ? '#4c0519' : '#fff1f2'}
                    stroke="#e11d48"
                    strokeWidth={1.2 * s}
                    strokeDasharray={`${4 * s} ${3 * s}`}
                  />
                  <text
                    x={0}
                    y={3.3 * s}
                    textAnchor="middle"
                    fontSize={9.2 * s}
                    fontWeight={700}
                    fill={isDark ? '#fda4af' : '#be123c'}
                  >
                    △ Дрейф → «{sig.thesisDrift.suggestedTitle.slice(0, 20)}…»
                  </text>
                  <title>
                    {`${sig.thesisDrift.rationale}. Нажмите, чтобы обновить заголовок на «${sig.thesisDrift.suggestedTitle}» (1 Undo)`}
                  </title>
                </g>
              )}
            </g>
          );
        })}
    </g>
  );
};

export const GardenPulseHudOverlay: React.FC<PluginEditorContext> = ({
  doc,
  editor,
  availableMaps = [],
}) => {
  const gardenPulseOpticActive = useStore(editor.store, (s) => s.gardenPulseOpticActive);
  const semanticLodEnabled = useStore(editor.store, (s) => s.semanticLodEnabled);
  const zoomOpticsMode = useStore(editor.store, (s) => s.zoomOpticsMode);
  const adaptiveZoomLayoutEnabled = useStore(editor.store, (s) => s.adaptiveZoomLayoutEnabled);
  const thesisDriftsByNodeId = useStore(editor.store, (s) => s.thesisDriftsByNodeId);
  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );
  const appSettings = useAppSettings();
  const systemOneProviders = useAllowedSystemOneProviders(doc);

  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const summariesById = useMemo(() => {
    const m = new Map<string, MapSummary>();
    for (const s of availableMaps) m.set(s.id, s);
    return m;
  }, [availableMaps]);

  const pulseByNodeId = useMemo(
    () =>
      computeGardenPulseTree(doc, {
        summariesById,
        localPreviewByNodeId: localPreviewVariantByNodeId,
        thesisDriftsByNodeId,
      }),
    [doc, summariesById, localPreviewVariantByNodeId, thesisDriftsByNodeId],
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!gardenPulseOpticActive) return null;

  const rootPulse = doc.rootIds[0] ? pulseByNodeId[doc.rootIds[0]] : undefined;
  const driftEntries = Object.values(pulseByNodeId).filter((s) => Boolean(s.thesisDrift));

  const handleRefreshCanopiesWithSystemOne = async () => {
    const provider = systemOneProviders.find((p) => Boolean(p.summarizeCanopiesAndDrift));
    const rootId = doc.rootIds[0];
    if (!rootId) return;
    const trunks = getEffectiveVisibleChildrenIds(doc, rootId, {
      localPreviewByNodeId: localPreviewVariantByNodeId,
    })
      .map((tid) => {
        const trunk = doc.nodes[tid];
        if (!trunk) return null;
        const kids = getEffectiveVisibleChildrenIds(doc, tid, {
          localPreviewByNodeId: localPreviewVariantByNodeId,
        })
          .map((cid) => doc.nodes[cid]?.text.trim())
          .filter((t): t is string => Boolean(t));
        if (kids.length === 0) return null;
        const hasTension = (doc.relationships ?? []).some(
          (r) =>
            isTensionRelationship(r) &&
            (r.sourceNodeId === tid || r.targetNodeId === tid),
        );
        return {
          trunkNodeId: tid,
          trunkTitle: trunk.text.trim(),
          digest: computeSubtreeDigest(doc, tid, localPreviewVariantByNodeId),
          childTexts: kids.slice(0, 12),
          hasTensionWithParent: hasTension,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (trunks.length === 0) {
      setNote('Добавьте ветви 2-го уровня для анализа крон');
      return;
    }

    if (!provider?.summarizeCanopiesAndDrift) {
      setNote('Активен локальный детерминированный радар крон');
      return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setScanning(true);
    setNote(null);
    try {
      const items = await provider.summarizeCanopiesAndDrift({
        doc,
        trunks,
        language: appSettings.aiResponseLanguage,
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      const summaries: Record<string, string> = {};
      const drifts: Record<string, NodeThesisDriftDraft | null> = {};
      for (const item of items) {
        if (item.canopySummary?.trim()) {
          summaries[item.trunkNodeId] = item.canopySummary.trim();
        }
        if (item.driftedSuggestedTitle?.trim()) {
          drifts[item.trunkNodeId] = {
            suggestedTitle: item.driftedSuggestedTitle.trim(),
            rationale: item.driftRationale?.trim() || 'Дочерние ветви переросли старый заголовок',
            digest: item.digest,
          };
        }
      }
      editor.cacheCanopySummariesAndDrifts({ summaries, drifts });
      setNote(
        `Обновлено крон: ${Object.keys(summaries).length}, дрейфов: ${Object.keys(drifts).length}`,
      );
    } catch {
      if (!ctrl.signal.aborted) {
        setNote('Использован офлайн-пульс крон');
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setScanning(false);
      }
    }
  };

  return (
    <div
      className="floating-panel"
      data-testid="garden-pulse-hud"
      style={{
        position: 'absolute',
        left: 16,
        bottom: 78,
        zIndex: 27,
        padding: '10px 12px',
        minWidth: 262,
        maxWidth: 334,
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5 }}>
          <Activity size={15} color="#f59e0b" />
          <span>Пульс сада и оптика высоты</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          style={{ height: 22, minWidth: 22, padding: 0 }}
          onClick={() => editor.setGardenPulseOpticActive(false)}
        >
          <X size={13} />
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--text-secondary)' }}>
        <span>
          ⚡ Трений: <strong>{rootPulse?.subtreeTensions ?? 0}</strong>
        </span>
        <span>
          ? Вопросов: <strong>{rootPulse?.subtreeQuestions ?? 0}</strong>
        </span>
        <span>
          △ Дрейфов: <strong>{driftEntries.length}</strong>
        </span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button
          type="button"
          className={`popup-chip ${semanticLodEnabled ? 'active' : ''}`}
          style={{ fontSize: 11 }}
          data-testid="toggle-semantic-lod-btn"
          onClick={() => editor.setSemanticLodEnabled(!semanticLodEnabled)}
        >
          <Eye size={11} />
          <span>Semantic LOD {semanticLodEnabled ? 'ВКЛ' : 'ВЫКЛ'}</span>
        </button>

        <button
          type="button"
          className={`popup-chip ${zoomOpticsMode === 'gentle' ? 'active' : ''}`}
          style={{ fontSize: 11 }}
          data-testid="hud-toggle-gentle-zoom-btn"
          onClick={() =>
            editor.setZoomOpticsMode(zoomOpticsMode === 'gentle' ? 'staged' : 'gentle')
          }
        >
          <Eye size={11} />
          <span>Аккуратный зум {zoomOpticsMode === 'gentle' ? 'ВКЛ' : 'ВЫКЛ'}</span>
        </button>

        {semanticLodEnabled && (
          <button
            type="button"
            className={`popup-chip ${adaptiveZoomLayoutEnabled ? 'active' : ''}`}
            style={{ fontSize: 11 }}
            data-testid="hud-toggle-adaptive-zoom-layout-btn"
            onClick={() => editor.setAdaptiveZoomLayoutEnabled(!adaptiveZoomLayoutEnabled)}
          >
            <Maximize2 size={11} />
            <span>Адаптация ветвей {adaptiveZoomLayoutEnabled ? 'ВКЛ' : 'ВЫКЛ'}</span>
          </button>
        )}

        <button
          type="button"
          className="popup-chip"
          style={{ fontSize: 11 }}
          disabled={scanning}
          data-testid="pulse-scan-canopies-btn"
          onClick={() => void handleRefreshCanopiesWithSystemOne()}
        >
          <Sparkles size={11} />
          <span>{scanning ? 'Сжатие…' : 'Сводки крон (System 1)'}</span>
        </button>
      </div>

      {driftEntries.slice(0, 2).map((entry) => (
        <div
          key={`hud-drift-${entry.nodeId}`}
          style={{
            fontSize: 11,
            padding: '5px 7px',
            borderRadius: 7,
            background: 'rgba(225, 29, 72, 0.09)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
          }}
        >
          <span>
            △ «{doc.nodes[entry.nodeId]?.text.slice(0, 18)}» →{' '}
            <strong>«{entry.thesisDrift!.suggestedTitle.slice(0, 24)}»</strong>
          </span>
          <button
            type="button"
            className="popup-chip"
            style={{ fontSize: 10.5, padding: '1px 6px' }}
            onClick={() =>
              editor.applyThesisDriftTitle(entry.nodeId, entry.thesisDrift!.suggestedTitle)
            }
          >
            <Check size={11} />
          </button>
        </div>
      ))}

      {note && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{note}</div>}
    </div>
  );
};
