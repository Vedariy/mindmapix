// SPDX-License-Identifier: Apache-2.0

import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Compass,
  Flame,
  Plus,
  Sparkles,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { AttachedFile, MapDocument } from '../../../core/model/types';
import type { EditorController } from '../../../core/store/editorStore';
import {
  AQAL_NAMESPACE,
  AQAL_QUADRANTS_ORDER,
  AQAL_QUADRANT_META,
  CYNEFIN_DOMAIN_META,
  type AqalNodeMeta,
  type AqalQuadrantId,
  computeAqalBalanceMetrics,
  getAqalDocMeta,
} from '../aqalModel';
import { ensurePracticeFileAttached, getPracticeById } from '../practiceRegistry';
import { AqalPracticeModal } from './AqalPracticeModal';

interface AqalBalanceRadarHudProps {
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  onOpenAttachedFiles?: (
    files: AttachedFile[],
    activeIndex: number,
    sourceLabel?: string,
  ) => void;
}

export const AqalBalanceRadarHud: React.FC<AqalBalanceRadarHudProps> = ({
  doc,
  editor,
  isDark,
  onOpenAttachedFiles,
}) => {
  const docMeta = getAqalDocMeta(doc);
  const [minimized, setMinimized] = useState(false);
  const [focusedQuadrant, setFocusedQuadrant] = useState<AqalQuadrantId | null>(null);
  const [modalState, setModalState] = useState<{
    nodeId: string;
    quadrant: AqalQuadrantId;
    practiceId?: string;
  } | null>(null);

  const report = useMemo(() => computeAqalBalanceMetrics(doc), [doc]);

  if (!docMeta.enabled || docMeta.showRadar === false) return null;

  const rootId = doc.rootIds[0];
  const cynefin = docMeta.cynefinDomain ? CYNEFIN_DOMAIN_META[docMeta.cynefinDomain] : undefined;
  const maxNodes = Math.max(
    1,
    report.byQuadrant.ul.nodeCount,
    report.byQuadrant.ur.nodeCount,
    report.byQuadrant.lr.nodeCount,
    report.byQuadrant.ll.nodeCount,
  );

  const activeDetailQ = focusedQuadrant ? AQAL_QUADRANT_META[focusedQuadrant] : null;
  const activeDetailMetric = focusedQuadrant ? report.byQuadrant[focusedQuadrant] : null;

  const findOrCreateQuadrantTargetNode = (q: AqalQuadrantId): string | null => {
    if (!rootId) return null;
    const root = doc.nodes[rootId];
    if (!root) return null;
    const meta = AQAL_QUADRANT_META[q];

    const existing = root.childrenIds
      .map((cid) => doc.nodes[cid])
      .find(
        (c) =>
          c &&
          (c.geometry.quadrantSlot === meta.cartesianSlot ||
            (c.pluginData?.[AQAL_NAMESPACE] as AqalNodeMeta | undefined)?.quadrant === q),
      );
    if (existing) return existing.id;

    return editor.addChildNode(rootId, 'organic', {
      text: `${meta.code} · ${meta.shortTitle}`,
      quadrantSlot: meta.cartesianSlot,
      branchColor: meta.color,
      startEdit: false,
      pluginData: {
        [AQAL_NAMESPACE]: { quadrant: q } satisfies AqalNodeMeta,
      },
    });
  };

  const handleAddBranchToQuadrant = (q: AqalQuadrantId) => {
    if (!rootId) return;
    const meta = AQAL_QUADRANT_META[q];
    const root = doc.nodes[rootId];
    const existingAnchor = root?.childrenIds
      .map((cid) => doc.nodes[cid])
      .find(
        (c) =>
          c &&
          (c.geometry.quadrantSlot === meta.cartesianSlot ||
            (c.pluginData?.[AQAL_NAMESPACE] as AqalNodeMeta | undefined)?.quadrant === q),
      );

    if (existingAnchor && existingAnchor.childrenIds.length < 10) {
      editor.addChildNode(existingAnchor.id, 'organic', {
        branchColor: meta.color,
        startEdit: true,
      });
    } else {
      editor.addChildNode(rootId, 'organic', {
        quadrantSlot: meta.cartesianSlot,
        branchColor: meta.color,
        startEdit: true,
        pluginData: {
          [AQAL_NAMESPACE]: { quadrant: q } satisfies AqalNodeMeta,
        },
      });
    }
  };

  // Рисуем 4 сектора мини-розы квадрантов (радиус пропорционален доле проработки)
  const buildQuadrantWedgePath = (q: AqalQuadrantId, radius: number): string => {
    const r = Math.max(8, Math.min(34, radius));
    const angles: Record<AqalQuadrantId, [number, number]> = {
      ur: [-Math.PI / 2 + 0.04, -0.04],
      lr: [0.04, Math.PI / 2 - 0.04],
      ll: [Math.PI / 2 + 0.04, Math.PI - 0.04],
      ul: [Math.PI + 0.04, (3 * Math.PI) / 2 - 0.04],
    };
    const [a0, a1] = angles[q];
    const x0 = 38 + Math.cos(a0) * r;
    const y0 = 38 + Math.sin(a0) * r;
    const x1 = 38 + Math.cos(a1) * r;
    const y1 = 38 + Math.sin(a1) * r;
    return `M 38 38 L ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z`;
  };

  return (
    <>
      <div
        className="floating-panel aqal-balance-radar-hud"
        style={{
          position: 'absolute',
          left: 'var(--editor-left-hud-offset, 16px)',
          bottom: 16,
          zIndex: 16,
          width: minimized ? 'auto' : 292,
          padding: minimized ? '7px 12px' : '11px 13px',
          display: 'flex',
          flexDirection: 'column',
          gap: 9,
          pointerEvents: 'auto',
          transition: 'left 0.16s ease',
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Заголовок виджета */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Compass size={15} color="#7c3aed" />
            <span style={{ fontSize: 12.5, fontWeight: 750 }}>Радар AQAL</span>
            {cynefin && (
              <span
                className="badge"
                style={{
                  fontSize: 10.5,
                  color: cynefin.color,
                  borderColor: `${cynefin.color}44`,
                }}
                title={`Домен Cynefin: ${cynefin.label}`}
              >
                {cynefin.shortBadge}
              </span>
            )}
            {report.totalHotSpots > 0 && (
              <span
                className="badge"
                style={{ fontSize: 10.5, color: '#dc2626' }}
                title="Горячие точки (Hot Spots) на карте"
              >
                <Flame size={10} style={{ verticalAlign: 'middle', marginRight: 2 }} />
                {report.totalHotSpots}
              </span>
            )}
          </div>

          <button
            type="button"
            className="icon-btn"
            style={{ width: 24, height: 24, minWidth: 24, padding: 0 }}
            onClick={() => setMinimized((v) => !v)}
            title={minimized ? 'Развернуть радар баланса' : 'Свернуть радар'}
          >
            {minimized ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        {!minimized && (
          <>
            {/* Интерактивная роза 4 квадрантов + счётчики */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <svg
                width={76}
                height={76}
                viewBox="0 0 76 76"
                style={{ flexShrink: 0, cursor: 'pointer' }}
                aria-label="Диаграмма баланса 4 квадрантов"
              >
                <circle
                  cx={38}
                  cy={38}
                  r={34}
                  fill="none"
                  stroke={isDark ? 'rgba(148,163,184,0.22)' : 'rgba(100,116,139,0.2)'}
                  strokeWidth={1}
                />
                <line
                  x1={4}
                  y1={38}
                  x2={72}
                  y2={38}
                  stroke={isDark ? 'rgba(148,163,184,0.22)' : 'rgba(100,116,139,0.2)'}
                  strokeWidth={1}
                />
                <line
                  x1={38}
                  y1={4}
                  x2={38}
                  y2={72}
                  stroke={isDark ? 'rgba(148,163,184,0.22)' : 'rgba(100,116,139,0.2)'}
                  strokeWidth={1}
                />
                {AQAL_QUADRANTS_ORDER.map((q) => {
                  const m = report.byQuadrant[q];
                  const meta = AQAL_QUADRANT_META[q];
                  const r = m.nodeCount === 0 ? 8 : 11 + (m.nodeCount / maxNodes) * 23;
                  const isFocused = focusedQuadrant === q;
                  return (
                    <path
                      key={q}
                      d={buildQuadrantWedgePath(q, r)}
                      fill={meta.color}
                      fillOpacity={m.nodeCount === 0 ? 0.16 : isFocused ? 0.88 : 0.65}
                      stroke={m.isBlindSpot ? '#ef4444' : meta.color}
                      strokeWidth={isFocused ? 2 : m.isBlindSpot ? 1.5 : 0.9}
                      strokeDasharray={m.isBlindSpot ? '2.5 2' : undefined}
                      onClick={() => setFocusedQuadrant((prev) => (prev === q ? null : q))}
                    >
                      <title>
                        {meta.fullTitle}: {m.nodeCount} узлов
                        {m.isBlindSpot ? ' (слепое пятно!)' : ''}
                      </title>
                    </path>
                  );
                })}
              </svg>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 5,
                  flex: 1,
                }}
              >
                {(['ul', 'ur', 'll', 'lr'] as const).map((q) => {
                  const m = report.byQuadrant[q];
                  const meta = AQAL_QUADRANT_META[q];
                  const isFocused = focusedQuadrant === q;
                  return (
                    <button
                      key={q}
                      type="button"
                      className={`popup-chip ${isFocused ? 'active' : ''}`}
                      style={{
                        justifyContent: 'space-between',
                        padding: '4px 7px',
                        fontSize: 11.5,
                        borderColor: isFocused
                          ? meta.color
                          : m.isBlindSpot
                            ? 'rgba(239, 68, 68, 0.55)'
                            : undefined,
                      }}
                      onClick={() => setFocusedQuadrant((prev) => (prev === q ? null : q))}
                      title={`${meta.fullTitle} — нажмите для вопросов и практик`}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: meta.color,
                          }}
                        />
                        <strong>{q.toUpperCase()}</strong>
                      </span>
                      <span style={{ opacity: 0.85 }}>{m.nodeCount}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Предупреждение о квадрантном перекосе (слепом пятне) */}
            {report.blindSpots.length > 0 && (
              <div
                className="aqal-blindspot-alert"
                style={{
                  fontSize: 11.5,
                  lineHeight: 1.38,
                  padding: '6px 8px',
                  borderRadius: 8,
                  background: isDark ? 'rgba(239, 68, 68, 0.14)' : 'rgba(254, 226, 226, 0.72)',
                  color: isDark ? '#fca5a5' : '#b91c1c',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 6,
                  cursor: 'pointer',
                }}
                onClick={() => setFocusedQuadrant(report.blindSpots[0]!)}
              >
                <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  Слепое пятно:{' '}
                  <strong>
                    {report.blindSpots.map((q) => AQAL_QUADRANT_META[q].code).join(', ')}
                  </strong>
                  . Нажмите, чтобы достроить перспективу.
                </span>
              </div>
            )}

            {/* Карточка детализации выбранного квадранта */}
            {activeDetailQ && activeDetailMetric && (
              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 700, color: activeDetailQ.color }}>
                    {activeDetailQ.code} · {activeDetailQ.shortTitle}
                  </span>
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                    onClick={() => handleAddBranchToQuadrant(activeDetailQ.id)}
                  >
                    <Plus size={12} />
                    <span>Ветка</span>
                  </button>
                </div>

                <ul
                  style={{
                    margin: 0,
                    paddingLeft: 15,
                    fontSize: 11.2,
                    lineHeight: 1.4,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {activeDetailQ.guidingQuestions.map((question, idx) => (
                    <li key={idx} style={{ marginBottom: 3 }}>
                      {question}
                    </li>
                  ))}
                </ul>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 700,
                      color: 'var(--text-secondary)',
                      textTransform: 'uppercase',
                    }}
                  >
                    Рекомендуемые практики
                  </span>
                  {activeDetailQ.featuredPracticeIds.slice(0, 3).map((pid) => {
                    const pr = getPracticeById(pid);
                    if (!pr) return null;
                    return (
                      <div
                        key={pid}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          fontSize: 11.5,
                        }}
                      >
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            flex: 1,
                          }}
                          title={pr.title}
                        >
                          {pr.title}
                        </span>
                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          {onOpenAttachedFiles && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 23, height: 23, minWidth: 23, padding: 0 }}
                              title="Читать практикум сбоку"
                              onClick={() => {
                                const targetId = findOrCreateQuadrantTargetNode(activeDetailQ.id);
                                if (!targetId) return;
                                const attached = ensurePracticeFileAttached({
                                  editor,
                                  nodeId: targetId,
                                  practiceId: pr.id,
                                });
                                if (attached) {
                                  const latest = editor.store.state.doc.nodes[targetId];
                                  const list = latest?.attachments.attachedFiles ?? [attached];
                                  const idx = Math.max(
                                    0,
                                    list.findIndex((f) => f.id === attached.id),
                                  );
                                  onOpenAttachedFiles(list, idx, latest?.text);
                                }
                              }}
                            >
                              <BookOpen size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 23, height: 23, minWidth: 23, padding: 0 }}
                            title="Применить практику и Кентавр-промпт…"
                            onClick={() => {
                              const targetId =
                                editor.store.state.selectedNodeId ??
                                findOrCreateQuadrantTargetNode(activeDetailQ.id);
                              if (!targetId) return;
                              setModalState({
                                nodeId: targetId,
                                quadrant: activeDetailQ.id,
                                practiceId: pr.id,
                              });
                            }}
                          >
                            <Sparkles size={12} color={activeDetailQ.color} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {modalState && (
        <AqalPracticeModal
          open={true}
          doc={doc}
          editor={editor}
          targetNodeId={modalState.nodeId}
          initialQuadrantFilter={modalState.quadrant}
          initialPracticeId={modalState.practiceId}
          isDark={isDark}
          onClose={() => setModalState(null)}
          onOpenAttachedFiles={onOpenAttachedFiles}
        />
      )}
    </>
  );
};
