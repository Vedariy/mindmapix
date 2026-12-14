// SPDX-License-Identifier: Apache-2.0

import { Compass, Flame, Sparkles } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type {
  AttachedFile,
  MapDocument,
  MindNode,
  Relationship,
} from '../../../core/model/types';
import type { EditorController } from '../../../core/store/editorStore';
import {
  AQAL_NAMESPACE,
  AQAL_QUADRANTS_ORDER,
  AQAL_QUADRANT_META,
  CYNEFIN_DOMAINS_ORDER,
  CYNEFIN_DOMAIN_META,
  SEMANTIC_REL_PRESETS,
  type AqalDocMeta,
  type AqalNodeMeta,
  type AqalQuadrantId,
  type AqalRelMeta,
  type CynefinDomainId,
  getAqalDocMeta,
  getAqalNodeMeta,
  getAqalRelMeta,
  isNodeHotSpot,
  isRelHotSpot,
  quadrantToSlot,
  resolveNodeEffectiveQuadrant,
  toggleAqalWorkspaceMode,
} from '../aqalModel';
import { getPracticeById, spawnPolaritySynthesisNode } from '../practiceRegistry';
import { AqalPracticeModal } from './AqalPracticeModal';

export const AqalToolbarControl: React.FC<{
  doc: MapDocument;
  editor: EditorController;
}> = ({ doc, editor }) => {
  const meta = getAqalDocMeta(doc);
  const active = Boolean(meta.enabled);

  return (
    <button
      type="button"
      className={`icon-btn ${active ? 'active' : ''}`}
      onClick={() => toggleAqalWorkspaceMode(editor)}
      title={
        active
          ? 'Режим AQAL-компаса активен (нажмите, чтобы скрыть компас и радар)'
          : 'Включить интегральный режим AQAL 2.0 (4-квадрантный компас, радар слепых пятен и практики)'
      }
      aria-pressed={active}
    >
      <Compass size={16} color={active ? '#7c3aed' : undefined} />
      <span className="toolbar-plugin-label">AQAL</span>
    </button>
  );
};

export const AqalNodeInspectorSection: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  node: MindNode;
  selectedNodeIds: string[];
  onOpenAttachedFiles?: (
    files: AttachedFile[],
    activeIndex: number,
    sourceLabel?: string,
  ) => void;
}> = ({ doc, editor, isDark, node, selectedNodeIds, onOpenAttachedFiles }) => {
  const docMeta = getAqalDocMeta(doc);
  const [practiceModal, setPracticeModal] = useState<{
    practiceId?: string;
    quadrant?: AqalQuadrantId | 'center' | 'all';
  } | null>(null);

  if (!docMeta.enabled) return null;

  const isCentral = node.kind === 'central';
  const hot = isNodeHotSpot(node);
  const effectiveQ = resolveNodeEffectiveQuadrant(doc, node.id);
  const cynefinId: CynefinDomainId = docMeta.cynefinDomain ?? 'complex';
  const cynefin = CYNEFIN_DOMAIN_META[cynefinId] ?? CYNEFIN_DOMAIN_META.complex;

  const handleToggleNodeHotSpot = () => {
    const nextHot = !hot;
    editor.applyDocMutation('Маркер Hot Spot (🔥)', (draft) => {
      for (const id of selectedNodeIds) {
        const n = draft.nodes[id];
        if (!n || n.locked) continue;
        const prev = getAqalNodeMeta(n);
        n.pluginData = {
          ...(n.pluginData ?? {}),
          [AQAL_NAMESPACE]: { ...prev, hotSpot: nextHot } satisfies AqalNodeMeta,
        };
        const icons = new Set(n.attachments.icons ?? []);
        if (nextHot) icons.add('🔥');
        else icons.delete('🔥');
        n.attachments.icons = icons.size > 0 ? Array.from(icons) : undefined;
      }
    });
  };

  const handleAssignQuadrant = (q: AqalQuadrantId) => {
    const meta = AQAL_QUADRANT_META[q];
    editor.applyDocMutation(`Перенос ветки в ${meta.code}`, (draft) => {
      for (const id of selectedNodeIds) {
        const n = draft.nodes[id];
        if (!n || n.locked || n.kind === 'central') continue;
        const prev = getAqalNodeMeta(n);
        n.pluginData = {
          ...(n.pluginData ?? {}),
          [AQAL_NAMESPACE]: { ...prev, quadrant: q } satisfies AqalNodeMeta,
        };
        const parent = n.parentId ? draft.nodes[n.parentId] : undefined;
        if (parent?.kind === 'central') {
          n.geometry.quadrantSlot = quadrantToSlot(q);
          n.style.branchColor = meta.color;
        }
      }
    });
    if (node.parentId && doc.nodes[node.parentId]?.kind === 'central') {
      editor.cleanUpLayout();
    }
  };

  return (
    <div
      className="field-group aqal-inspector-section"
      style={{
        padding: '10px 11px',
        borderRadius: 10,
        border: '1px solid var(--border-subtle)',
        background: isDark ? 'rgba(124, 58, 237, 0.08)' : 'rgba(124, 58, 237, 0.04)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          marginBottom: 6,
        }}
      >
        <span
          className="field-label"
          style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 5 }}
        >
          <Compass size={13} color="#7c3aed" />
          <span>{isCentral ? 'Маршрутизатор Cynefin × AQAL' : 'Интегральная оптика AQAL'}</span>
        </span>

        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className={`popup-chip ${docMeta.showCompass !== false ? 'active' : ''}`}
            style={{ fontSize: 10.5, padding: '2px 6px' }}
            title="Показать / скрыть фоновую сетку компаса на холсте"
            onClick={() =>
              editor.setDocPluginData(AQAL_NAMESPACE, {
                showCompass: docMeta.showCompass === false,
              } satisfies AqalDocMeta)
            }
          >
            Сетка
          </button>
          <button
            type="button"
            className={`popup-chip ${docMeta.showRadar !== false ? 'active' : ''}`}
            style={{ fontSize: 10.5, padding: '2px 6px' }}
            title="Показать / скрыть плавающий радар баланса"
            onClick={() =>
              editor.setDocPluginData(AQAL_NAMESPACE, {
                showRadar: docMeta.showRadar === false,
              } satisfies AqalDocMeta)
            }
          >
            Радар
          </button>
        </div>
      </div>

      {isCentral ? (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 6 }}>
            {CYNEFIN_DOMAINS_ORDER.map((cid) => {
              const c = CYNEFIN_DOMAIN_META[cid];
              const act = cynefinId === cid;
              return (
                <button
                  key={cid}
                  type="button"
                  className={`popup-chip ${act ? 'active' : ''}`}
                  style={{
                    fontSize: 11,
                    padding: '3px 8px',
                    borderColor: act ? c.color : undefined,
                  }}
                  onClick={() =>
                    editor.setDocPluginData(AQAL_NAMESPACE, {
                      cynefinDomain: cid,
                    } satisfies AqalDocMeta)
                  }
                >
                  {c.shortBadge}
                </button>
              );
            })}
          </div>

          <div style={{ fontSize: 11.5, lineHeight: 1.4, color: 'var(--text-secondary)' }}>
            <div>
              <strong>Риск:</strong> {cynefin.primaryRisk}
            </div>
            <div style={{ marginTop: 2 }}>
              <strong>Ход:</strong> {cynefin.actionProtocol}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 7 }}>
            {cynefin.recommendedPracticeIds.slice(0, 4).map((pid) => {
              const pr = getPracticeById(pid);
              if (!pr) return null;
              return (
                <button
                  key={pid}
                  type="button"
                  className="popup-chip"
                  style={{ fontSize: 11, padding: '2px 7px' }}
                  onClick={() => setPracticeModal({ practiceId: pid, quadrant: 'all' })}
                  title="Открыть практику и Кентавр-промпт"
                >
                  ⚡ {pr.title.split('(')[0]!.trim()}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
            {AQAL_QUADRANTS_ORDER.map((q) => {
              const qm = AQAL_QUADRANT_META[q];
              const act = effectiveQ === q;
              return (
                <button
                  key={q}
                  type="button"
                  className={`popup-chip ${act ? 'active' : ''}`}
                  style={{
                    fontSize: 11,
                    padding: '3px 7px',
                    borderColor: act ? qm.color : undefined,
                  }}
                  onClick={() => handleAssignQuadrant(q)}
                  title={qm.fullTitle}
                >
                  <span
                    style={{
                      display: 'inline-block',
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      background: qm.color,
                      marginRight: 4,
                    }}
                  />
                  {qm.code}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ height: 30, fontSize: 12, flex: 1 }}
              disabled={Boolean(node.locked)}
              onClick={() =>
                setPracticeModal({
                  quadrant: effectiveQ ?? 'all',
                })
              }
            >
              <Sparkles size={13} />
              <span>Практика / Кентавр…</span>
            </button>

            <button
              type="button"
              className={`btn ${hot ? 'btn-primary' : ''}`}
              style={{
                height: 30,
                fontSize: 12,
                padding: '0 9px',
                borderColor: hot ? '#dc2626' : undefined,
                background: hot ? '#dc2626' : undefined,
              }}
              disabled={Boolean(node.locked)}
              onClick={handleToggleNodeHotSpot}
              title="Пометить как горячую точку / конфликт картин мира (Hot Spot)"
            >
              <Flame size={13} color={hot ? '#ffffff' : '#dc2626'} />
              <span>Hot Spot</span>
            </button>
          </div>
        </>
      )}

      {practiceModal && (
        <AqalPracticeModal
          open={true}
          doc={doc}
          editor={editor}
          targetNodeId={node.id}
          initialQuadrantFilter={practiceModal.quadrant}
          initialPracticeId={practiceModal.practiceId}
          isDark={isDark}
          onClose={() => setPracticeModal(null)}
          onOpenAttachedFiles={onOpenAttachedFiles}
        />
      )}
    </div>
  );
};

export const AqalRelationshipInspectorSection: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  relationship: Relationship;
  selectedRelIds: string[];
}> = ({ editor, isDark, relationship, selectedRelIds }) => {
  const relMeta = getAqalRelMeta(relationship);
  const isPolarity = relMeta.semanticKind === 'polarity';
  const isHot = isRelHotSpot(relationship);

  const applyPreset = (presetKind: (typeof SEMANTIC_REL_PRESETS)[number]['kind']) => {
    const preset = SEMANTIC_REL_PRESETS.find((p) => p.kind === presetKind);
    if (!preset) return;

    editor.applyDocMutation(`Семантический тип связи: ${preset.buttonLabel}`, (draft) => {
      const targetSet = new Set(selectedRelIds);
      for (const rel of draft.relationships ?? []) {
        if (!targetSet.has(rel.id)) continue;
        rel.color = preset.color;
        if (!rel.label || SEMANTIC_REL_PRESETS.some((p) => p.defaultEdgeLabel === rel.label)) {
          rel.label = preset.defaultEdgeLabel;
        }
        rel.style = {
          ...(rel.style ?? {}),
          lineStyle: preset.lineStyle,
          arrowEnds: preset.arrowEnds,
          strokeWidth: preset.strokeWidth,
          bold: true,
        };
        rel.pluginData = {
          ...(rel.pluginData ?? {}),
          [AQAL_NAMESPACE]: {
            semanticKind: preset.kind,
            hotSpot: preset.kind === 'hotspot' ? true : isHot || undefined,
          } satisfies AqalRelMeta,
        };
      }
    });
  };

  return (
    <div
      className="field-group aqal-rel-inspector-section"
      style={{
        padding: '10px 11px',
        borderRadius: 10,
        border: '1px solid var(--border-subtle)',
        background: isDark ? 'rgba(197, 0, 132, 0.08)' : 'rgba(197, 0, 132, 0.04)',
      }}
    >
      <span className="field-label">Семантика связи (AQAL · Системы и Полярности)</span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        {SEMANTIC_REL_PRESETS.map((preset) => {
          const active = relMeta.semanticKind === preset.kind;
          return (
            <button
              key={preset.kind}
              type="button"
              className={`popup-chip ${active ? 'active' : ''}`}
              style={{
                fontSize: 11.5,
                padding: '3px 8px',
                borderColor: active ? preset.color : undefined,
              }}
              title={preset.description}
              onClick={() => applyPreset(preset.kind)}
            >
              {preset.buttonLabel}
            </button>
          );
        })}
      </div>

      {(isPolarity || selectedRelIds.length === 1) && (
        <button
          type="button"
          className="btn"
          style={{
            marginTop: 8,
            width: '100%',
            height: 31,
            fontSize: 12,
            borderColor: 'rgba(197, 0, 132, 0.45)',
            color: isDark ? '#f472b6' : '#be185d',
          }}
          onClick={() =>
            spawnPolaritySynthesisNode({
              editor,
              relId: relationship.id,
            })
          }
          title="Создать гексагональный узел синтеза между двумя полюсами по Диалектике / ТРИЗ"
        >
          <Sparkles size={14} />
          <span>Родить узел синтеза (Диалектика / ТРИЗ)</span>
        </button>
      )}
    </div>
  );
};

export const AqalPopupStrip: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  node: MindNode;
  onClosePopup: () => void;
  onOpenAttachedFiles?: (
    files: AttachedFile[],
    activeIndex: number,
    sourceLabel?: string,
  ) => void;
}> = ({ doc, editor, isDark, node, onClosePopup, onOpenAttachedFiles }) => {
  const docMeta = getAqalDocMeta(doc);
  const [openModal, setOpenModal] = useState(false);

  if (!docMeta.enabled) return null;

  const hot = isNodeHotSpot(node);

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="popup-chip active"
          style={{ fontSize: 11.5 }}
          disabled={Boolean(node.locked)}
          onClick={() => setOpenModal(true)}
        >
          ⚡ Практика AQAL (63)…
        </button>
        <button
          type="button"
          className={`popup-chip ${hot ? 'active' : ''}`}
          style={{ fontSize: 11.5 }}
          disabled={Boolean(node.locked)}
          onClick={() => {
            const nextHot = !hot;
            editor.setNodesPluginData([node.id], AQAL_NAMESPACE, {
              hotSpot: nextHot,
            } satisfies AqalNodeMeta);
            editor.toggleNodeIcon(node.id, '🔥');
            onClosePopup();
          }}
        >
          🔥 Hot Spot
        </button>
      </div>

      {openModal && (
        <AqalPracticeModal
          open={true}
          doc={doc}
          editor={editor}
          targetNodeId={node.id}
          isDark={isDark}
          onClose={() => {
            setOpenModal(false);
            onClosePopup();
          }}
          onOpenAttachedFiles={onOpenAttachedFiles}
        />
      )}
    </>
  );
};

export const AqalFastCaptureDockAddon: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  captureTargetId: string;
  setCaptureTargetId: (nodeId: string) => void;
  focusInput: () => void;
}> = ({ doc, editor, captureTargetId, setCaptureTargetId, focusInput }) => {
  const docMeta = getAqalDocMeta(doc);
  const enabled = Boolean(docMeta.enabled);

  const selectOrCreateQuadrantAnchor = (q: AqalQuadrantId) => {
    const rootId = doc.rootIds[0];
    if (!rootId) return;
    const root = doc.nodes[rootId];
    if (!root) return;
    const qm = AQAL_QUADRANT_META[q];

    const existing = root.childrenIds
      .map((cid) => doc.nodes[cid])
      .find(
        (c) =>
          c &&
          (c.geometry.quadrantSlot === qm.cartesianSlot ||
            getAqalNodeMeta(c).quadrant === q),
      );

    if (existing) {
      setCaptureTargetId(existing.id);
      editor.selectNode(existing.id);
      focusInput();
      return;
    }

    const createdId = editor.addChildNode(rootId, 'organic', {
      text: `${qm.code} · ${qm.shortTitle}`,
      quadrantSlot: qm.cartesianSlot,
      branchColor: qm.color,
      startEdit: false,
      pluginData: {
        [AQAL_NAMESPACE]: { quadrant: q } satisfies AqalNodeMeta,
      },
    });
    if (createdId) {
      setCaptureTargetId(createdId);
      editor.selectNode(createdId);
      focusInput();
    }
  };

  const selectOrCreateQuadrantAnchorRef = useRef(selectOrCreateQuadrantAnchor);
  selectOrCreateQuadrantAnchorRef.current = selectOrCreateQuadrantAnchor;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.code === 'Digit1') {
        e.preventDefault();
        selectOrCreateQuadrantAnchorRef.current('ul');
      } else if (e.code === 'Digit2') {
        e.preventDefault();
        selectOrCreateQuadrantAnchorRef.current('ur');
      } else if (e.code === 'Digit3') {
        e.preventDefault();
        selectOrCreateQuadrantAnchorRef.current('lr');
      } else if (e.code === 'Digit4') {
        e.preventDefault();
        selectOrCreateQuadrantAnchorRef.current('ll');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);

  if (!enabled) return null;

  const activeQ = resolveNodeEffectiveQuadrant(doc, captureTargetId);

  return (
    <div
      className="aqal-fast-capture-quadrants"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
      title="Быстрый выбор целевого квадранта AQAL (Alt+1..4)"
    >
      {(['ul', 'ur', 'lr', 'll'] as const).map((q, idx) => {
        const qm = AQAL_QUADRANT_META[q];
        const act = activeQ === q;
        return (
          <button
            key={q}
            type="button"
            className={`popup-chip ${act ? 'active' : ''}`}
            style={{
              fontSize: 11,
              padding: '2px 7px',
              borderColor: act ? qm.color : undefined,
            }}
            onClick={() => selectOrCreateQuadrantAnchor(q)}
            title={`Направить поток пузырей в ${qm.fullTitle} (Alt+${idx + 1})`}
          >
            <span
              style={{
                display: 'inline-block',
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: qm.color,
                marginRight: 4,
              }}
            />
            {q.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
};
