// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import {
  AlertTriangle,
  Check,
  GitFork,
  Plus,
  ShieldCheck,
  Sparkles,
  Sprout,
  Unlink2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeAssumptionStressTestImpact,
  countGroundingSummary,
  detectAssumptionsDeterministic,
  resolveEffectiveNodeGrounding,
} from '../../../core/model/cognitiveGrounding';
import {
  FORK_COMPARE_PREVIEW_ID,
  FORK_VARIANT_COLORS,
  getChildForkVariantMeta,
  getNodeForkMeta,
  resolveActiveForkVariantId,
} from '../../../core/model/decisionForks';
import { getVisibleNodeIds } from '../../../core/model/document';
import type { MindNode } from '../../../core/model/types';
import { useAllowedSystemOneProviders } from '../../../core/plugins/registry';
import type { PluginEditorContext } from '../../../core/plugins/types';
import { useAppSettings } from '../../../core/store/appSettingsStore';

/**
 * Локальный реактивный канал для линзы внимания `assumption-stress-test`,
 * синхронизируемый из `editor.store` без мутации документа и Yjs.
 */
interface StressLensSnapshot {
  docId: string | null;
  testedNodeId: string | null;
  localPreviewVariantByNodeId: Record<string, string>;
}

let stressLensState: StressLensSnapshot = {
  docId: null,
  testedNodeId: null,
  localPreviewVariantByNodeId: {},
};
let stressLensRev = 0;
const stressLensListeners = new Set<() => void>();

export function publishStressLensSnapshot(next: StressLensSnapshot): void {
  if (
    stressLensState.docId === next.docId &&
    stressLensState.testedNodeId === next.testedNodeId &&
    stressLensState.localPreviewVariantByNodeId === next.localPreviewVariantByNodeId
  ) {
    return;
  }
  stressLensState = next;
  stressLensRev += 1;
  for (const listener of stressLensListeners) {
    listener();
  }
}

export function subscribeStressLens(listener: () => void): () => void {
  stressLensListeners.add(listener);
  return () => {
    stressLensListeners.delete(listener);
  };
}

export function getStressLensRevision(): number {
  return stressLensRev;
}

export function getStressLensSnapshot(): StressLensSnapshot {
  return stressLensState;
}

export const CognitivePhysicsWorldOverlay: React.FC<
  PluginEditorContext & { zoom: number }
> = ({ doc, editor, isDark, zoom }) => {
  const groundingOpticActive = useStore(editor.store, (s) => s.groundingOpticActive);
  const assumptionStressTestNodeId = useStore(editor.store, (s) => s.assumptionStressTestNodeId);
  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );

  useEffect(() => {
    publishStressLensSnapshot({
      docId: doc.id,
      testedNodeId: assumptionStressTestNodeId,
      localPreviewVariantByNodeId,
    });
  }, [doc.id, assumptionStressTestNodeId, localPreviewVariantByNodeId]);

  useEffect(() => {
    return () => {
      publishStressLensSnapshot({
        docId: null,
        testedNodeId: null,
        localPreviewVariantByNodeId: {},
      });
    };
  }, []);

  const invZoom = Math.min(1.8, Math.max(0.55, 1 / Math.max(0.35, zoom)));
  const visibleIds = useMemo(
    () => getVisibleNodeIds(doc, localPreviewVariantByNodeId),
    [doc, localPreviewVariantByNodeId],
  );

  const stressImpact = useMemo(
    () =>
      computeAssumptionStressTestImpact(
        doc,
        assumptionStressTestNodeId,
        localPreviewVariantByNodeId,
      ),
    [doc, assumptionStressTestNodeId, localPreviewVariantByNodeId],
  );
  const affectedNodeSet = useMemo(
    () => new Set(stressImpact?.affectedNodeIds ?? []),
    [stressImpact],
  );

  const forkParents = useMemo(() => {
    const out: Array<{ node: MindNode; activeId: string }> = [];
    for (const nid of visibleIds) {
      const node = doc.nodes[nid];
      if (!node) continue;
      const fork = getNodeForkMeta(node);
      if (!fork) continue;
      const activeId =
        resolveActiveForkVariantId(doc, nid, localPreviewVariantByNodeId) ??
        fork.committedVariantId;
      out.push({ node, activeId });
    }
    return out;
  }, [doc, visibleIds, localPreviewVariantByNodeId]);

  const compareTags = useMemo(() => {
    const out: Array<{ child: MindNode; label: string; color: string; isCommitted: boolean }> = [];
    for (const { node, activeId } of forkParents) {
      if (activeId !== FORK_COMPARE_PREVIEW_ID) continue;
      for (const cid of node.childrenIds) {
        const child = doc.nodes[cid];
        if (!child) continue;
        const info = getChildForkVariantMeta(doc, cid);
        if (!info) continue;
        out.push({
          child,
          label: info.variant.label,
          color: info.color,
          isCommitted: info.isCommitted,
        });
      }
    }
    return out;
  }, [doc, forkParents]);

  return (
    <g className="cognitive-physics-world-overlay">
      {/* 1. Оптический слой «Проверка опор» и стресс-тест «А если нет?» */}
      {groundingOpticActive &&
        visibleIds.map((nid) => {
          const node = doc.nodes[nid];
          if (!node) return null;
          const grounding = resolveEffectiveNodeGrounding(node);
          const isTested = stressImpact?.testedNodeId === nid;
          const isCascading = affectedNodeSet.has(nid) && !isTested;
          if (!grounding && !isTested && !isCascading) return null;

          const x = node.geometry.x;
          const y = node.geometry.y;
          const isPillar = grounding?.status === 'pillar';
          const badgeY = y - 26 * invZoom;

          return (
            <g
              key={`grounding-badge-${nid}`}
              data-grounding-node-id={nid}
              data-grounding-status={grounding?.status ?? 'cascade'}
            >
              {(isTested || isCascading) && (
                <ellipse
                  cx={x}
                  cy={y}
                  rx={(node.kind === 'central' ? 118 : 78) * invZoom}
                  ry={(node.kind === 'central' ? 66 : 26) * invZoom}
                  fill={isTested ? 'rgba(239, 68, 68, 0.14)' : 'rgba(245, 158, 11, 0.12)'}
                  stroke={isTested ? '#ef4444' : '#f59e0b'}
                  strokeWidth={2 * invZoom}
                  strokeDasharray={`${6 * invZoom} ${4 * invZoom}`}
                  pointerEvents="none"
                />
              )}

              {isPillar && (
                <g transform={`translate(${x}, ${badgeY})`} pointerEvents="none">
                  <rect
                    x={-40 * invZoom}
                    y={-10 * invZoom}
                    width={80 * invZoom}
                    height={19 * invZoom}
                    rx={9.5 * invZoom}
                    fill={isDark ? '#064e3b' : '#ecfdf5'}
                    stroke="#10b981"
                    strokeWidth={1.2 * invZoom}
                  />
                  <text
                    x={0}
                    y={3.2 * invZoom}
                    textAnchor="middle"
                    fontSize={10 * invZoom}
                    fontWeight={700}
                    fill={isDark ? '#6ee7b7' : '#047857'}
                  >
                    🛡 Опора
                  </text>
                  <title>
                    {grounding.authorGroundingNote
                      ? `Гарантия владельца: ${grounding.authorGroundingNote}`
                      : grounding.sourceAnchor
                        ? `Цитата: ${grounding.sourceAnchor.fileName}`
                        : 'Твёрдая опора'}
                  </title>
                </g>
              )}

              {grounding?.status === 'assumption' && (
                <g
                  transform={`translate(${x}, ${badgeY})`}
                  style={{ cursor: 'pointer' }}
                  data-testid={`stress-test-pill-${nid}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    editor.setAssumptionStressTestNodeId(isTested ? null : nid);
                  }}
                >
                  <rect
                    x={-54 * invZoom}
                    y={-10.5 * invZoom}
                    width={108 * invZoom}
                    height={20 * invZoom}
                    rx={10 * invZoom}
                    fill={
                      isTested
                        ? '#dc2626'
                        : isDark
                          ? '#451a03'
                          : '#fffbeb'
                    }
                    stroke={isTested ? '#fca5a5' : '#d97706'}
                    strokeWidth={1.3 * invZoom}
                    strokeDasharray={isTested ? undefined : `${4 * invZoom} ${3 * invZoom}`}
                  />
                  <text
                    x={0}
                    y={3.4 * invZoom}
                    textAnchor="middle"
                    fontSize={9.8 * invZoom}
                    fontWeight={700}
                    fill={isTested ? '#ffffff' : isDark ? '#fcd34d' : '#b45309'}
                  >
                    {isTested ? '✕ Снять тест' : '⚠️ А если нет?'}
                  </text>
                  <title>
                    {grounding.rationale
                      ? `${grounding.rationale} · Нажмите для стресс-теста «А если нет?»`
                      : 'Нажмите для стресс-теста «А если нет?» (read-only, 0 Undo)'}
                  </title>
                </g>
              )}
            </g>
          );
        })}

      {/* 2. Капсула развилки `⑂ [ А | Б | Сравнить ]` на узлах-развилках */}
      {forkParents.map(({ node, activeId }) => {
        const fork = getNodeForkMeta(node);
        if (!fork) return null;
        const itemW = 52 * invZoom;
        const compareW = 62 * invZoom;
        const pad = 6 * invZoom;
        const totalW = pad * 2 + fork.variants.length * itemW + compareW + 22 * invZoom;
        const h = 24 * invZoom;
        const gx = node.geometry.x;
        const gy = node.geometry.y + (node.kind === 'central' ? 76 : 32) * invZoom;

        return (
          <g
            key={`fork-pill-${node.id}`}
            transform={`translate(${gx}, ${gy})`}
            data-testid={`fork-canvas-pill-${node.id}`}
          >
            <rect
              x={-totalW / 2}
              y={-h / 2}
              width={totalW}
              height={h}
              rx={12 * invZoom}
              fill={isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)'}
              stroke={isDark ? '#475569' : '#cbd5e1'}
              strokeWidth={1.2 * invZoom}
            />
            <text
              x={-totalW / 2 + 12 * invZoom}
              y={3.8 * invZoom}
              fontSize={11 * invZoom}
              fontWeight={700}
              fill={isDark ? '#cbd5e1' : '#475569'}
            >
              ⑂
            </text>
            {fork.variants.map((variant, idx) => {
              const bx = -totalW / 2 + 22 * invZoom + idx * itemW;
              const isSelected = activeId === variant.id;
              const isCommitted = fork.committedVariantId === variant.id;
              const color = FORK_VARIANT_COLORS[idx % FORK_VARIANT_COLORS.length]!;
              const shortText =
                variant.label.length > 7 ? `${variant.label.slice(0, 6)}…` : variant.label;
              return (
                <g
                  key={variant.id}
                  transform={`translate(${bx}, 0)`}
                  style={{ cursor: 'pointer' }}
                  data-fork-variant-pill={`${node.id}:${variant.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    editor.setLocalForkPreviewVariant(
                      node.id,
                      variant.id === fork.committedVariantId ? null : variant.id,
                    );
                  }}
                >
                  <rect
                    x={1 * invZoom}
                    y={-9 * invZoom}
                    width={itemW - 3 * invZoom}
                    height={18 * invZoom}
                    rx={9 * invZoom}
                    fill={isSelected ? color : 'transparent'}
                    fillOpacity={isSelected ? 0.92 : 0}
                  />
                  <text
                    x={itemW / 2}
                    y={3.4 * invZoom}
                    textAnchor="middle"
                    fontSize={9.5 * invZoom}
                    fontWeight={isSelected || isCommitted ? 700 : 500}
                    fill={isSelected ? '#ffffff' : isDark ? '#e2e8f0' : '#334155'}
                  >
                    {isCommitted ? `● ${shortText}` : shortText}
                  </text>
                  <title>
                    {`Локальный просмотр «${variant.label}»${isCommitted ? ' (закреплена)' : ''} — 0 Undo`}
                  </title>
                </g>
              );
            })}

            {/* Кнопка локального сравнения всех граней */}
            {(() => {
              const cx = -totalW / 2 + 22 * invZoom + fork.variants.length * itemW;
              const isCompare = activeId === FORK_COMPARE_PREVIEW_ID;
              return (
                <g
                  transform={`translate(${cx}, 0)`}
                  style={{ cursor: 'pointer' }}
                  data-fork-compare-pill={node.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    editor.setLocalForkPreviewVariant(
                      node.id,
                      isCompare ? null : FORK_COMPARE_PREVIEW_ID,
                    );
                  }}
                >
                  <rect
                    x={1 * invZoom}
                    y={-9 * invZoom}
                    width={compareW - 3 * invZoom}
                    height={18 * invZoom}
                    rx={9 * invZoom}
                    fill={isCompare ? '#7c3aed' : 'transparent'}
                  />
                  <text
                    x={compareW / 2}
                    y={3.4 * invZoom}
                    textAnchor="middle"
                    fontSize={9.2 * invZoom}
                    fontWeight={isCompare ? 700 : 600}
                    fill={isCompare ? '#ffffff' : isDark ? '#c4b5fd' : '#6d28d9'}
                  >
                    Сравнить
                  </text>
                </g>
              );
            })()}
          </g>
        );
      })}

      {/* 3. Бейджи граней `А / Б` в режиме локального сравнения */}
      {compareTags.map(({ child, label, color, isCommitted }) => (
        <g
          key={`fork-compare-tag-${child.id}`}
          transform={`translate(${child.geometry.x}, ${child.geometry.y - 22 * invZoom})`}
          pointerEvents="none"
        >
          <rect
            x={-34 * invZoom}
            y={-8.5 * invZoom}
            width={68 * invZoom}
            height={16 * invZoom}
            rx={8 * invZoom}
            fill={color}
            fillOpacity={isCommitted ? 0.92 : 0.72}
          />
          <text
            x={0}
            y={2.8 * invZoom}
            textAnchor="middle"
            fontSize={9 * invZoom}
            fontWeight={700}
            fill="#ffffff"
          >
            {label.slice(0, 10)}
          </text>
        </g>
      ))}
    </g>
  );
};

export const GroundingHudOverlay: React.FC<PluginEditorContext> = ({ doc, editor }) => {
  const groundingOpticActive = useStore(editor.store, (s) => s.groundingOpticActive);
  const assumptionStressTestNodeId = useStore(editor.store, (s) => s.assumptionStressTestNodeId);
  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );
  const appSettings = useAppSettings();
  const systemOneProviders = useAllowedSystemOneProviders(doc);
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const summary = useMemo(() => countGroundingSummary(doc), [doc]);
  const stressImpact = useMemo(
    () =>
      computeAssumptionStressTestImpact(
        doc,
        assumptionStressTestNodeId,
        localPreviewVariantByNodeId,
      ),
    [doc, assumptionStressTestNodeId, localPreviewVariantByNodeId],
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!groundingOpticActive) return null;

  const handleScanAssumptions = async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setScanning(true);
    setScanMessage(null);
    try {
      const provider = systemOneProviders.find((p) => Boolean(p.detectAssumptions));
      let candidates = detectAssumptionsDeterministic(doc);
      if (provider?.detectAssumptions) {
        try {
          const aiCandidates = await provider.detectAssumptions({
            doc,
            language: appSettings.aiResponseLanguage,
            signal: ctrl.signal,
          });
          if (aiCandidates.length > 0) {
            candidates = aiCandidates.map((c) => ({
              nodeId: c.nodeId,
              rationale: c.rationale,
              confidence: c.confidence ?? 0.8,
            }));
          }
        } catch {
          // тихий фолбэк к детерминированному разбору
        }
      }
      if (ctrl.signal.aborted) return;
      const applied = editor.applySystemOneAssumptionCandidates(candidates);
      setScanMessage(
        applied > 0
          ? `Подсвечено допущений: ${applied}`
          : 'Новых неподтверждённых допущений не найдено',
      );
    } finally {
      if (!ctrl.signal.aborted) {
        setScanning(false);
      }
    }
  };

  return (
    <div
      className="floating-panel"
      data-testid="grounding-optic-hud"
      style={{
        position: 'absolute',
        left: 16,
        bottom: 78,
        zIndex: 28,
        padding: '10px 12px',
        minWidth: 256,
        maxWidth: 330,
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5 }}>
          <ShieldCheck size={15} color="#10b981" />
          <span>Проверка опор</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          style={{ height: 22, minWidth: 22, padding: 0 }}
          title="Выключить оптику проверки опор"
          onClick={() => editor.setGroundingOpticActive(false)}
        >
          <X size={13} />
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, fontSize: 11.5, color: 'var(--text-secondary)' }}>
        <span>
          🛡 Опор: <strong>{summary.pillars}</strong>
        </span>
        <span>
          ⚠️ Допущений: <strong>{summary.assumptions}</strong>
        </span>
      </div>

      <button
        type="button"
        className="btn"
        style={{ height: 28, fontSize: 11.5 }}
        disabled={scanning}
        data-testid="grounding-scan-assumptions-btn"
        onClick={() => void handleScanAssumptions()}
      >
        <Sparkles size={12} />
        <span>{scanning ? 'Анализ допущений…' : 'Найти допущения (System 1)'}</span>
      </button>

      {scanMessage && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{scanMessage}</div>
      )}

      {stressImpact && (
        <div
          data-testid="grounding-stress-hud-banner"
          style={{
            padding: '7px 8px',
            borderRadius: 8,
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px dashed rgba(239, 68, 68, 0.55)',
            fontSize: 11.5,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div style={{ fontWeight: 700, color: '#dc2626', display: 'flex', alignItems: 'center', gap: 5 }}>
            <AlertTriangle size={13} />
            <span>
              «А если нет?»: «{doc.nodes[stressImpact.testedNodeId]?.text ?? 'узел'}»
            </span>
          </div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 11 }}>
            Затронуто узлов: <strong>{stressImpact.affectedNodeIds.length}</strong>
            {stressImpact.affectedPossibilityIds.length > 0 && (
              <>
                {' · '}Горизонт: <strong>{stressImpact.affectedPossibilityIds.length}</strong>
              </>
            )}
            {stressImpact.isKeystoneAssumption && ' · Keystone Assumption'}
          </div>
          <button
            type="button"
            className="popup-chip"
            style={{ alignSelf: 'flex-start', fontSize: 11 }}
            onClick={() => editor.setAssumptionStressTestNodeId(null)}
          >
            Завершить стресс-тест
          </button>
        </div>
      )}
    </div>
  );
};

export const CognitivePhysicsInspectorSection: React.FC<
  PluginEditorContext & { node: MindNode }
> = ({ doc, editor, node, onSproutForkVariant }) => {
  const assumptionStressTestNodeId = useStore(editor.store, (s) => s.assumptionStressTestNodeId);
  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );
  const effectiveGrounding = useMemo(() => resolveEffectiveNodeGrounding(node), [node]);
  const fork = useMemo(() => getNodeForkMeta(node), [node]);
  const activeForkVariantId = useMemo(
    () => resolveActiveForkVariantId(doc, node.id, localPreviewVariantByNodeId),
    [doc, node.id, localPreviewVariantByNodeId],
  );

  const [guaranteeDraft, setGuaranteeDraft] = useState(
    effectiveGrounding?.authorGroundingNote ?? '',
  );
  useEffect(() => {
    setGuaranteeDraft(effectiveGrounding?.authorGroundingNote ?? '');
  }, [node.id, effectiveGrounding?.authorGroundingNote]);

  const isStressTested = assumptionStressTestNodeId === node.id;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 10 }}>
      {/* Секция 1: Опора / Допущение */}
      <div className="field-group" data-testid="node-grounding-section">
        <div className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={13} color="#10b981" />
          <span>Опора / Допущение</span>
        </div>

        {effectiveGrounding?.sourceAnchor && (
          <div
            style={{
              fontSize: 11,
              color: '#059669',
              background: 'rgba(16, 185, 129, 0.1)',
              padding: '5px 8px',
              borderRadius: 6,
              marginBottom: 6,
            }}
          >
            📄 Авто-опора из документа: <strong>{effectiveGrounding.sourceAnchor.fileName}</strong>
            {effectiveGrounding.sourceAnchor.quoteExcerpt
              ? ` — «${effectiveGrounding.sourceAnchor.quoteExcerpt.slice(0, 72)}»`
              : ''}
          </div>
        )}

        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <button
            type="button"
            data-testid="node-mark-pillar-btn"
            className={`popup-chip ${effectiveGrounding?.status === 'pillar' ? 'active' : ''}`}
            onClick={() =>
              editor.setNodeGrounding(node.id, {
                status: 'pillar',
                sourceKind: effectiveGrounding?.sourceAnchor && !guaranteeDraft.trim()
                  ? 'document-anchor'
                  : 'author-guarantee',
                ...(guaranteeDraft.trim() ? { authorGroundingNote: guaranteeDraft.trim() } : {}),
              })
            }
          >
            <ShieldCheck size={12} />
            <span>Надёжная опора</span>
          </button>

          <button
            type="button"
            data-testid="node-mark-assumption-btn"
            className={`popup-chip ${effectiveGrounding?.status === 'assumption' ? 'active' : ''}`}
            onClick={() =>
              editor.setNodeGrounding(node.id, {
                status: 'assumption',
                sourceKind: 'manual-assumption',
              })
            }
          >
            <AlertTriangle size={12} />
            <span>Допущение</span>
          </button>

          {effectiveGrounding && (
            <button
              type="button"
              className="popup-chip"
              onClick={() => editor.setNodeGrounding(node.id, null)}
            >
              Снять
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 5, marginTop: 6 }}>
          <input
            type="text"
            className="text-input"
            data-testid="author-grounding-note-input"
            style={{ flex: 1, fontSize: 11.5, height: 28 }}
            placeholder="Обоснование опоры (замер, договор, закон…)"
            value={guaranteeDraft}
            onChange={(e) => setGuaranteeDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && guaranteeDraft.trim()) {
                editor.setNodeGrounding(node.id, {
                  status: 'pillar',
                  sourceKind: 'author-guarantee',
                  authorGroundingNote: guaranteeDraft.trim(),
                });
              }
            }}
          />
          <button
            type="button"
            className="btn"
            style={{ height: 28, fontSize: 11, padding: '0 8px' }}
            disabled={!guaranteeDraft.trim()}
            onClick={() =>
              editor.setNodeGrounding(node.id, {
                status: 'pillar',
                sourceKind: 'author-guarantee',
                authorGroundingNote: guaranteeDraft.trim(),
              })
            }
          >
            <Check size={12} />
          </button>
        </div>

        <button
          type="button"
          data-testid="node-stress-test-btn"
          className={`btn ${isStressTested ? 'btn-primary' : ''}`}
          style={{ width: '100%', height: 28, fontSize: 11.5, marginTop: 6 }}
          onClick={() => editor.setAssumptionStressTestNodeId(isStressTested ? null : node.id)}
        >
          <AlertTriangle size={12} />
          <span>{isStressTested ? 'Снять тест «А если нет?»' : 'Проверить: а если нет?'}</span>
        </button>
      </div>

      {/* Секция 2: Развилка ⑂ [ А | Б ] */}
      <div className="field-group" data-testid="node-fork-section">
        <div className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <GitFork size={13} color="#7c3aed" />
          <span>Развилка ⑂ [ А | Б ]</span>
        </div>

        {!fork ? (
          <button
            type="button"
            data-testid="create-decision-fork-btn"
            className="btn"
            style={{ width: '100%', height: 29, fontSize: 11.5 }}
            onClick={() => editor.createDecisionFork(node.id)}
          >
            <GitFork size={12} />
            <span>Создать развилку [ Вариант А | Б ]</span>
          </button>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {fork.variants.map((variant, idx) => {
                const isActive = activeForkVariantId === variant.id;
                const isCommitted = fork.committedVariantId === variant.id;
                const color = FORK_VARIANT_COLORS[idx % FORK_VARIANT_COLORS.length]!;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    className={`popup-chip ${isActive ? 'active' : ''}`}
                    style={
                      isActive
                        ? { background: color, borderColor: color, color: '#ffffff' }
                        : undefined
                    }
                    onClick={() =>
                      editor.setLocalForkPreviewVariant(
                        node.id,
                        variant.id === fork.committedVariantId ? null : variant.id,
                      )
                    }
                  >
                    <span>
                      {isCommitted ? '● ' : ''}
                      {variant.label} ({variant.rootChildIds.length})
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                className={`popup-chip ${
                  activeForkVariantId === FORK_COMPARE_PREVIEW_ID ? 'active' : ''
                }`}
                onClick={() =>
                  editor.setLocalForkPreviewVariant(
                    node.id,
                    activeForkVariantId === FORK_COMPARE_PREVIEW_ID
                      ? null
                      : FORK_COMPARE_PREVIEW_ID,
                  )
                }
              >
                Сравнить
              </button>
            </div>

            {activeForkVariantId &&
              activeForkVariantId !== FORK_COMPARE_PREVIEW_ID &&
              activeForkVariantId !== fork.committedVariantId && (
                <button
                  type="button"
                  data-testid="commit-fork-variant-btn"
                  className="btn btn-primary"
                  style={{ height: 28, fontSize: 11.5 }}
                  onClick={() => editor.commitForkVariant(node.id, activeForkVariantId)}
                >
                  <Check size={12} />
                  <span>Закрепить этот вариант в карте</span>
                </button>
              )}

            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="popup-chip"
                onClick={() => editor.addForkVariant(node.id)}
              >
                <Plus size={11} />
                <span>Вариант</span>
              </button>

              {onSproutForkVariant &&
                fork.variants
                  .filter((v) => v.id !== fork.committedVariantId)
                  .slice(0, 1)
                  .map((alt) => (
                    <button
                      key={alt.id}
                      type="button"
                      data-testid="sprout-fork-variant-btn"
                      className="popup-chip"
                      title={`Высадить «${alt.label}» в самостоятельную дочернюю карту (Sprout Space ✧)`}
                      onClick={() => void onSproutForkVariant(node.id, alt.id)}
                    >
                      <Sprout size={11} />
                      <span>Высадить «{alt.label}» ✧</span>
                    </button>
                  ))}

              <button
                type="button"
                className="popup-chip"
                title="Распустить развилку, оставив все дочерние ветви видимыми"
                onClick={() => editor.dissolveDecisionFork(node.id)}
              >
                <Unlink2 size={11} />
                <span>Распустить</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
