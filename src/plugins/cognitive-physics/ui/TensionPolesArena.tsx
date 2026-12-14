// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import {
  ArrowLeft,
  Compass,
  Plus,
  Scale,
  Sparkles,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getNodeContent, resolveContentDisplaySummary } from '../../../core/model/content';
import { getVisibleNodeIds } from '../../../core/model/document';
import {
  TENSION_POLE_PALETTE,
  type TensionBodyState,
  analyzeTensionFieldState,
  computePoleAnchorPositions,
  estimateTensionVectorsDeterministic,
  getTensionPolesDocMeta,
  initializeTensionBodies,
  stepTensionForceSimulation,
  suggestInitialPolesFromDocument,
} from '../../../core/model/tensionPoles';
import type { TensionPoleAxis, TensionPoleVector } from '../../../core/model/types';
import {
  useAllowedCoThinkingProviders,
  useAllowedSystemOneProviders,
} from '../../../core/plugins/registry';
import type { EpistemicOpticProjectionContext } from '../../../core/plugins/types';
import { useAppSettings } from '../../../core/store/appSettingsStore';

const ARENA_RADIUS = 230;
const SVG_SIZE = 680;
const HALF_SVG = SVG_SIZE / 2;

export const TensionPolesArena: React.FC<EpistemicOpticProjectionContext> = ({
  editor,
  isDark,
  collabSession,
  onSendNodesToHorizon,
  onExitProjection,
}) => {
  const doc = useStore(editor.store, (s) => s.doc);
  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );
  const appSettings = useAppSettings();
  const systemOneProviders = useAllowedSystemOneProviders(doc);
  const coThinkers = useAllowedCoThinkingProviders(doc, appSettings.preferredAiProviderId);

  const polesMeta = useMemo(() => getTensionPolesDocMeta(doc), [doc]);
  const poles = polesMeta?.poles ?? [];
  const vectorsByNodeId = polesMeta?.nodeVectors ?? {};
  const circleFacets = useMemo(
    () => (doc.meta.horizon?.facets ?? []).filter((f) => Boolean(f.lensNote?.trim())),
    [doc.meta.horizon?.facets],
  );

  // Автоинициализация стартовых полюсов при первом открытии на пустой конфигурации
  const autoInitRef = useRef<string | null>(null);
  useEffect(() => {
    if (poles.length >= 2) return;
    if (autoInitRef.current === doc.id) return;
    autoInitRef.current = doc.id;
    const suggested = suggestInitialPolesFromDocument(doc);
    const seededVectors = estimateTensionVectorsDeterministic(doc, suggested);
    editor.setTensionPolesDocMeta({
      poles: suggested,
      nodeVectors: seededVectors,
      updatedAt: new Date().toISOString(),
    });
  }, [doc, editor, poles.length]);

  const poleSourceNodeSet = useMemo(
    () => new Set(poles.map((p) => p.sourceNodeId).filter((id): id is string => Boolean(id))),
    [poles],
  );

  const arenaNodeIds = useMemo(() => {
    const visible = getVisibleNodeIds(doc, localPreviewVariantByNodeId);
    return visible.filter((nid) => {
      const n = doc.nodes[nid];
      if (!n || n.kind === 'central') return false;
      if (poleSourceNodeSet.has(nid)) return false;
      return true;
    });
  }, [doc, localPreviewVariantByNodeId, poleSourceNodeSet]);

  const anchors = useMemo(
    () => computePoleAnchorPositions(poles, ARENA_RADIUS),
    [poles],
  );

  const bodiesRef = useRef<Record<string, TensionBodyState>>({});
  const [frameTick, setFrameTick] = useState(0);
  const [selectedArenaNodeId, setSelectedArenaNodeId] = useState<string | null>(null);
  const [newPoleLabel, setNewPoleLabel] = useState('');
  const [systemOneBusy, setSystemOneBusy] = useState(false);
  const [trizBusy, setTrizBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Синхронизация тел солвера при изменении набора узлов (без мутации node.geometry)
  useEffect(() => {
    const cur = bodiesRef.current;
    const seeded = initializeTensionBodies(arenaNodeIds, ARENA_RADIUS);
    const next: Record<string, TensionBodyState> = {};
    for (const nid of arenaNodeIds) {
      next[nid] = cur[nid] ?? seeded[nid]!;
    }
    bodiesRef.current = next;
    // Выполняем несколько быстрых стартовых шагов, чтобы первый рендер был сразу в равновесии
    for (let i = 0; i < 18; i++) {
      stepTensionForceSimulation({
        nodeIds: arenaNodeIds,
        anchors,
        vectorsByNodeId,
        bodies: bodiesRef.current,
        arenaRadius: ARENA_RADIUS,
      });
    }
    setFrameTick((t) => t + 1);
  }, [arenaNodeIds, anchors, vectorsByNodeId]);

  // 60 FPS локальный цикл пружинного равновесия (авто-засыпает при стабилизации энергии)
  useEffect(() => {
    let rafId = 0;
    let active = true;
    let frames = 0;

    const loop = () => {
      if (!active) return;
      const avgSpeed = stepTensionForceSimulation({
        nodeIds: arenaNodeIds,
        anchors,
        vectorsByNodeId,
        bodies: bodiesRef.current,
        arenaRadius: ARENA_RADIUS,
      });
      frames += 1;
      setFrameTick((t) => t + 1);
      if (avgSpeed > 0.12 && frames < 90) {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    rafId = window.requestAnimationFrame(loop);
    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
    };
  }, [arenaNodeIds, anchors, vectorsByNodeId]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const analysis = useMemo(
    () => {
      void frameTick;
      return analyzeTensionFieldState({
        nodeIds: arenaNodeIds,
        anchors,
        vectorsByNodeId,
        bodies: bodiesRef.current,
        arenaRadius: ARENA_RADIUS,
      });
    },
    [arenaNodeIds, anchors, vectorsByNodeId, frameTick],
  );

  const selectedNode = selectedArenaNodeId ? doc.nodes[selectedArenaNodeId] : undefined;
  const selectedMetric = selectedArenaNodeId ? analysis.nodes[selectedArenaNodeId] : undefined;

  const handleRunSystemOnePreScore = async () => {
    if (poles.length < 2) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setSystemOneBusy(true);
    setStatusNote(null);
    try {
      const provider = systemOneProviders.find((p) => Boolean(p.estimateTensionVectors));
      let nextVectors: Record<string, TensionPoleVector[]> = estimateTensionVectorsDeterministic(
        doc,
        poles,
        arenaNodeIds,
      );
      if (provider?.estimateTensionVectors) {
        try {
          const aiVecs = await provider.estimateTensionVectors({
            doc,
            poles,
            nodeIds: arenaNodeIds,
            language: appSettings.aiResponseLanguage,
            signal: ctrl.signal,
          });
          if (Object.keys(aiVecs).length > 0) {
            nextVectors = aiVecs;
          }
        } catch {
          // тихий фолбэк на детерминированный расчёт
        }
      }
      if (ctrl.signal.aborted) return;
      editor.applyTensionVectorsBatch(nextVectors);
      setStatusNote(`Размечено связок узлов: ${Object.keys(nextVectors).length}`);
    } finally {
      if (!ctrl.signal.aborted) {
        setSystemOneBusy(false);
      }
    }
  };

  const handleTakeCircleFacetsAsPoles = () => {
    const facetPoles = suggestInitialPolesFromDocument(doc, { fromCircleFacets: true });
    const seededVectors = estimateTensionVectorsDeterministic(doc, facetPoles, arenaNodeIds);
    editor.setTensionPolesDocMeta({
      poles: facetPoles,
      nodeVectors: seededVectors,
      updatedAt: new Date().toISOString(),
    });
    setStatusNote('Полюса зажжены из граней Круга со-мышления');
  };

  const handleAddPole = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newPoleLabel.trim();
    if (!label || poles.length >= 5) return;
    const pole: TensionPoleAxis = {
      id: `pole-custom-${Date.now().toString(36)}`,
      label,
      color: TENSION_POLE_PALETTE[poles.length % TENSION_POLE_PALETTE.length]!,
      weight: 1,
    };
    editor.upsertTensionPole(pole);
    setNewPoleLabel('');
  };

  const handleTrizSplitWithSystem2 = async (nodeId: string, poleAId: string, poleBId: string) => {
    const primaryCoThinker = coThinkers[0];
    if (!primaryCoThinker || !collabSession?.upsertFieldProposal) {
      editor.splitOverstretchedNodeManually(nodeId, poleAId, poleBId);
      setStatusNote('Противоречие расщеплено на две комплементарные ветви');
      return;
    }
    setTrizBusy(true);
    setStatusNote(null);
    try {
      const poleA = poles.find((p) => p.id === poleAId)?.label ?? 'Полюс А';
      const poleB = poles.find((p) => p.id === poleBId)?.label ?? 'Полюс Б';
      const proposals = await primaryCoThinker.invokeOnField({
        doc,
        archetype: 'optic-holder',
        focusNodeIds: [nodeId],
        facets: doc.meta.horizon?.facets,
        fieldPhase: 'divergence',
        intent: 'triz-split',
        promptNote: `Разреши системное противоречие ТРИЗ на узле «${doc.nodes[nodeId]?.text ?? ''}» между полюсами «${poleA}» и «${poleB}» (разнесение во времени, пространстве или условии).`,
        stylePolicy: {
          language: appSettings.aiResponseLanguage,
          density: appSettings.aiNodeDensity,
        },
      });
      for (const p of proposals) {
        collabSession.upsertFieldProposal(p);
      }
      setStatusNote(
        proposals.length > 0
          ? `Держатель Оптики (ТРИЗ) предложил ${proposals.length} эфирных решения — вернитесь в Органику для прививки`
          : 'Противоречие расщеплено вручную',
      );
      if (proposals.length === 0) {
        editor.splitOverstretchedNodeManually(nodeId, poleAId, poleBId);
      }
    } catch {
      editor.splitOverstretchedNodeManually(nodeId, poleAId, poleBId);
      setStatusNote('Противоречие расщеплено локально на 2 ветви');
    } finally {
      setTrizBusy(false);
    }
  };

  const handleInventBridgeInLacuna = (poleAId: string, poleBId: string, labelA: string, labelB: string) => {
    const rootId = doc.rootIds[0];
    if (!rootId) return;
    const createdId = editor.addChildNode(rootId, 'organic', {
      text: `Мост: ${labelA.slice(0, 14)} × ${labelB.slice(0, 14)}`,
      startEdit: false,
    });
    if (createdId) {
      editor.setNodeTensionVector(createdId, poleAId, {
        polarity: 'attract',
        strength: 0.85,
        source: 'manual',
      });
      editor.setNodeTensionVector(createdId, poleBId, {
        polarity: 'attract',
        strength: 0.85,
        source: 'manual',
      });
      setSelectedArenaNodeId(createdId);
    }
  };

  const survivingNodeIds = useMemo(
    () => arenaNodeIds.filter((nid) => !analysis.ballastNodeIds.includes(nid)),
    [arenaNodeIds, analysis.ballastNodeIds],
  );

  return (
    <div
      data-testid="tension-poles-arena"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: '64px 16px 16px',
        boxSizing: 'border-box',
        background: isDark
          ? 'radial-gradient(circle at 50% 45%, #141d2f 0%, #0b1120 75%)'
          : 'radial-gradient(circle at 50% 45%, #f8fafc 0%, #eef2f7 80%)',
        overflow: 'hidden',
      }}
    >
      {/* Верхняя строка управления ареной */}
      <div
        className="floating-panel"
        style={{
          position: 'relative',
          zIndex: 20,
          flexShrink: 0,
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          className="btn"
          style={{ height: 28, fontSize: 12 }}
          data-testid="tension-poles-exit-btn"
          onClick={onExitProjection}
        >
          <ArrowLeft size={13} />
          <span>В Органику</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
          <Scale size={15} color="#d97706" />
          <span>Силовое поле · ⚖ Полюса</span>
        </div>

        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          Перетянуто: <strong>{analysis.overstretchedNodeIds.length}</strong> · Лакун:{' '}
          <strong>{analysis.lacunas.length}</strong> · Балласт:{' '}
          <strong>{analysis.ballastNodeIds.length}</strong>
        </span>

        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn"
            style={{ height: 28, fontSize: 11.5 }}
            disabled={systemOneBusy}
            data-testid="tension-poles-system1-btn"
            onClick={() => void handleRunSystemOnePreScore()}
          >
            <Sparkles size={12} />
            <span>{systemOneBusy ? 'Разметка…' : 'Разметить векторы (System 1)'}</span>
          </button>

          {circleFacets.length >= 2 && (
            <button
              type="button"
              className="btn"
              style={{ height: 28, fontSize: 11.5 }}
              data-testid="tension-poles-from-facets-btn"
              onClick={handleTakeCircleFacetsAsPoles}
            >
              <Users size={12} />
              <span>Взять грани круга как полюса</span>
            </button>
          )}

          {onSendNodesToHorizon && (
            <button
              type="button"
              className="btn btn-primary"
              style={{ height: 28, fontSize: 11.5 }}
              data-testid="tension-poles-to-horizon-btn"
              onClick={() => {
                onExitProjection();
                onSendNodesToHorizon(
                  survivingNodeIds.length > 0 ? survivingNodeIds : doc.rootIds.slice(0, 1),
                );
              }}
            >
              <Compass size={12} />
              <span>Ансамбль на ✧ Горизонт</span>
            </button>
          )}
        </div>
      </div>

      {/* Центральная круговая SVG-арена равновесия (60 FPS) + правая панель без перекрытия с шапкой */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'stretch',
          gap: 14,
        }}
      >
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg
          viewBox={`${-HALF_SVG} ${-HALF_SVG} ${SVG_SIZE} ${SVG_SIZE}`}
          style={{ width: 'min(92%, 680px)', height: 'min(92%, 680px)', overflow: 'visible' }}
          onClick={() => setSelectedArenaNodeId(null)}
        >
          {/* Обод арены и зона периферийного балласта */}
          <circle
            cx={0}
            cy={0}
            r={ARENA_RADIUS}
            fill="none"
            stroke={isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(100, 116, 139, 0.25)'}
            strokeWidth={1.6}
          />
          <circle
            cx={0}
            cy={0}
            r={ARENA_RADIUS * 0.62}
            fill="none"
            stroke={isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.14)'}
            strokeDasharray="4 4"
          />

          {/* Пустые лакуны между соседними полюсами */}
          {analysis.lacunas.map((lacuna) => (
            <g
              key={`lacuna-${lacuna.poleAId}-${lacuna.poleBId}`}
              transform={`translate(${lacuna.x}, ${lacuna.y})`}
              style={{ cursor: 'pointer' }}
              data-testid="tension-lacuna-marker"
              onClick={(e) => {
                e.stopPropagation();
                handleInventBridgeInLacuna(
                  lacuna.poleAId,
                  lacuna.poleBId,
                  lacuna.poleALabel,
                  lacuna.poleBLabel,
                );
              }}
            >
              <circle
                cx={0}
                cy={0}
                r={26}
                fill={isDark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(2, 132, 199, 0.07)'}
                stroke={isDark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(2, 132, 199, 0.4)'}
                strokeDasharray="4 4"
              />
              <text
                x={0}
                y={3}
                textAnchor="middle"
                fontSize={10}
                fontWeight={600}
                fill={isDark ? '#7dd3fc' : '#0369a1'}
              >
                + Мост
              </text>
              <title>
                Пустая лакуна между «{lacuna.poleALabel}» и «{lacuna.poleBLabel}» — нажмите, чтобы изобрести мост
              </title>
            </g>
          ))}

          {/* Эфирные пружины-векторы от узлов к полюсам */}
          {arenaNodeIds.map((nid) => {
            const metric = analysis.nodes[nid];
            if (!metric) return null;
            const vecs = vectorsByNodeId[nid] ?? [];
            const isSelected = selectedArenaNodeId === nid;
            return vecs.map((vec) => {
              const anchor = anchors.find((a) => a.id === vec.poleId);
              if (!anchor) return null;
              const isDraft = vec.source !== 'manual';
              return (
                <line
                  key={`vec-${nid}-${vec.poleId}`}
                  x1={metric.x}
                  y1={metric.y}
                  x2={anchor.x}
                  y2={anchor.y}
                  stroke={vec.polarity === 'attract' ? anchor.color : '#ef4444'}
                  strokeWidth={isSelected ? 2.2 : 1.15}
                  strokeOpacity={isSelected ? 0.85 : isDraft ? 0.32 : 0.48}
                  strokeDasharray={isDraft || vec.polarity === 'repel' ? '5 4' : undefined}
                />
              );
            });
          })}

          {/* Узлы карты на арене равновесия */}
          {arenaNodeIds.map((nid) => {
            const node = doc.nodes[nid];
            const metric = analysis.nodes[nid];
            if (!node || !metric) return null;
            const isSelected = selectedArenaNodeId === nid;
            const label = resolveContentDisplaySummary(
              getNodeContent(node),
              node.fallbackRepresentation,
            )
              .replace(/\s+/g, ' ')
              .trim();
            const shortLabel = label.length > 22 ? `${label.slice(0, 21)}…` : label || 'Узел';

            return (
              <g
                key={`arena-node-${nid}`}
                transform={`translate(${metric.x}, ${metric.y})`}
                style={{ cursor: 'pointer' }}
                data-arena-node-id={nid}
                data-overstretched={metric.isOverstretched ? 'true' : 'false'}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedArenaNodeId(nid);
                }}
              >
                {/* Янтарное веретено системного противоречия ТРИЗ для перетянутых узлов */}
                {metric.isOverstretched && (
                  <ellipse
                    cx={0}
                    cy={0}
                    rx={56}
                    ry={22}
                    fill="rgba(245, 158, 11, 0.18)"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                  />
                )}
                <rect
                  x={-48}
                  y={-14}
                  width={96}
                  height={28}
                  rx={14}
                  fill={
                    metric.isOverstretched
                      ? isDark
                        ? '#451a03'
                        : '#fffbeb'
                      : isDark
                        ? '#1e293b'
                        : '#ffffff'
                  }
                  stroke={
                    isSelected
                      ? '#38bdf8'
                      : metric.isOverstretched
                        ? '#d97706'
                        : metric.isBallast
                          ? '#94a3b8'
                          : node.style.branchColor
                  }
                  strokeWidth={isSelected ? 2.4 : 1.4}
                  opacity={metric.isBallast ? 0.62 : 1}
                />
                <text
                  x={0}
                  y={4}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={metric.isOverstretched || isSelected ? 700 : 500}
                  fill={isDark ? '#f1f5f9' : '#0f172a'}
                >
                  {metric.isOverstretched ? `⚡ ${shortLabel.slice(0, 18)}` : shortLabel}
                </text>
              </g>
            );
          })}

          {/* Полюса-императивы на ободе с кольцом массы */}
          {anchors.map((pole) => {
            const ringR = 16 + pole.weight * 14;
            return (
              <g key={pole.id} transform={`translate(${pole.x}, ${pole.y})`}>
                <circle
                  cx={0}
                  cy={0}
                  r={ringR}
                  fill={pole.color}
                  fillOpacity={0.14}
                  stroke={pole.color}
                  strokeWidth={2}
                />
                <circle cx={0} cy={0} r={9} fill={pole.color} />
                <text
                  x={0}
                  y={ringR + 15}
                  textAnchor="middle"
                  fontSize={11.5}
                  fontWeight={700}
                  fill={isDark ? '#f8fafc' : '#0f172a'}
                >
                  {pole.label} ({pole.weight.toFixed(1)}×)
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Правая боковая панель управления полюсами и перетянутым узлом */}
      <aside
        className="floating-panel"
        style={{
          position: 'relative',
          width: 280,
          flexShrink: 0,
          padding: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          overflowY: 'auto',
          zIndex: 18,
        }}
      >
        <div style={{ fontWeight: 700, fontSize: 12.5 }}>Полюса и кольца массы ({poles.length}/5)</div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {poles.map((pole) => (
            <div
              key={pole.id}
              style={{
                padding: '7px 8px',
                borderRadius: 8,
                border: `1px solid ${pole.color}55`,
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 650, color: pole.color }}>
                  ● {pole.label}
                </span>
                {poles.length > 2 && (
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ height: 20, minWidth: 20, padding: 0 }}
                    title="Удалить полюс"
                    onClick={() => editor.removeTensionPole(pole.id)}
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                <span style={{ color: 'var(--text-muted)' }}>Масса</span>
                <input
                  type="range"
                  min={0.4}
                  max={2.4}
                  step={0.1}
                  value={pole.weight}
                  style={{ flex: 1 }}
                  onChange={(e) => editor.setTensionPoleWeight(pole.id, Number(e.target.value))}
                />
                <span style={{ minWidth: 28, textAlign: 'right' }}>{pole.weight.toFixed(1)}×</span>
              </label>
            </div>
          ))}
        </div>

        {poles.length < 5 && (
          <form onSubmit={handleAddPole} style={{ display: 'flex', gap: 5 }}>
            <input
              type="text"
              className="text-input"
              style={{ flex: 1, height: 28, fontSize: 11.5 }}
              placeholder="Новый полюс-императив…"
              value={newPoleLabel}
              onChange={(e) => setNewPoleLabel(e.target.value)}
            />
            <button type="submit" className="btn" style={{ height: 28, padding: '0 8px' }}>
              <Plus size={13} />
            </button>
          </form>
        )}

        {statusNote && (
          <div style={{ fontSize: 11, color: '#059669' }}>{statusNote}</div>
        )}

        <hr style={{ border: 'none', borderTop: '1px solid var(--border-subtle)', margin: '2px 0' }} />

        {selectedNode && selectedMetric ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ fontWeight: 700, fontSize: 12 }}>
              Узел: «{selectedNode.text}»
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Энергия растяжения: <strong>{selectedMetric.tensionEnergy}</strong>
              {selectedMetric.isOverstretched && ' · ⚡ Перетянутый узел (ТРИЗ)'}
            </div>

            {selectedMetric.isOverstretched && selectedMetric.competingPoleIds && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <button
                  type="button"
                  data-testid="tension-split-contradiction-btn"
                  className="btn btn-primary"
                  style={{ height: 30, fontSize: 11.5 }}
                  disabled={trizBusy}
                  onClick={() =>
                    void handleTrizSplitWithSystem2(
                      selectedNode.id,
                      selectedMetric.competingPoleIds![0],
                      selectedMetric.competingPoleIds![1],
                    )
                  }
                >
                  <Zap size={12} />
                  <span>
                    {trizBusy ? 'Расщепление…' : '⚡ Расщепить противоречие'}
                  </span>
                </button>
              </div>
            )}

            <div style={{ fontSize: 11.5, fontWeight: 600 }}>Векторы к полюсам (+ / 0 / −):</div>
            {poles.map((pole) => {
              const curVec = (vectorsByNodeId[selectedNode.id] ?? []).find(
                (v) => v.poleId === pole.id,
              );
              return (
                <div
                  key={`edit-vec-${pole.id}`}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}
                >
                  <span style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {pole.label}
                  </span>
                  <div style={{ display: 'flex', gap: 3 }}>
                    <button
                      type="button"
                      className={`popup-chip ${curVec?.polarity === 'attract' ? 'active' : ''}`}
                      style={{ padding: '1px 7px', fontSize: 11 }}
                      onClick={() =>
                        editor.setNodeTensionVector(selectedNode.id, pole.id, {
                          polarity: 'attract',
                          strength: 0.85,
                          source: 'manual',
                        })
                      }
                    >
                      +
                    </button>
                    <button
                      type="button"
                      className={`popup-chip ${!curVec ? 'active' : ''}`}
                      style={{ padding: '1px 6px', fontSize: 11 }}
                      onClick={() => editor.setNodeTensionVector(selectedNode.id, pole.id, null)}
                    >
                      0
                    </button>
                    <button
                      type="button"
                      className={`popup-chip ${curVec?.polarity === 'repel' ? 'active' : ''}`}
                      style={{ padding: '1px 7px', fontSize: 11 }}
                      onClick={() =>
                        editor.setNodeTensionVector(selectedNode.id, pole.id, {
                          polarity: 'repel',
                          strength: 0.85,
                          source: 'manual',
                        })
                      }
                    >
                      −
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.4 }}>
            Кликните по любому узлу на арене, чтобы настроить его векторы <strong>+ / −</strong> или
            расщепить перетянутое противоречие. Авторские координаты Безье в Органике остаются
            нетронутыми.
          </div>
        )}
      </aside>
      </div>
    </div>
  );
};
