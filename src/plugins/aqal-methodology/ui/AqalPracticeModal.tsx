// SPDX-License-Identifier: Apache-2.0

import { BookOpen, Check, Copy, GitBranchPlus, Search, Sparkles, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AttachedFile, MapDocument } from '../../../core/model/types';
import type { EditorController } from '../../../core/store/editorStore';
import {
  AQAL_QUADRANT_META,
  type AqalQuadrantId,
  resolveNodeEffectiveQuadrant,
} from '../aqalModel';
import { buildContextualCentaurPrompt } from '../centaurPromptBuilder';
import {
  AQAL_PRACTICE_CATALOG,
  type PracticeDefinition,
  applyPracticeToNode,
  ensurePracticeFileAttached,
} from '../practiceRegistry';

interface AqalPracticeModalProps {
  open: boolean;
  doc: MapDocument;
  editor: EditorController;
  targetNodeId: string;
  initialQuadrantFilter?: AqalQuadrantId | 'center' | 'all';
  initialPracticeId?: string;
  isDark: boolean;
  onClose: () => void;
  onOpenAttachedFiles?: (
    files: AttachedFile[],
    activeIndex: number,
    sourceLabel?: string,
  ) => void;
}

export const AqalPracticeModal: React.FC<AqalPracticeModalProps> = ({
  open,
  doc,
  editor,
  targetNodeId,
  initialQuadrantFilter,
  initialPracticeId,
  isDark,
  onClose,
  onOpenAttachedFiles,
}) => {
  const targetNode = doc.nodes[targetNodeId];
  const nodeQuadrant = useMemo(
    () => resolveNodeEffectiveQuadrant(doc, targetNodeId),
    [doc, targetNodeId],
  );

  const [quadrantTab, setQuadrantTab] = useState<AqalQuadrantId | 'center' | 'all'>(
    initialQuadrantFilter ?? nodeQuadrant ?? 'all',
  );
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(
    initialPracticeId ?? AQAL_PRACTICE_CATALOG[0]?.id ?? '',
  );
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const filteredPractices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return AQAL_PRACTICE_CATALOG.filter((p) => {
      if (quadrantTab !== 'all' && p.quadrant !== quadrantTab) return false;
      if (!q) return true;
      const hay = `${p.title} ${p.summary} ${p.levelLabel} ${p.fileName}`.toLowerCase();
      return hay.includes(q);
    });
  }, [quadrantTab, query]);

  const activePractice: PracticeDefinition | undefined = useMemo(() => {
    const inFiltered = filteredPractices.find((p) => p.id === selectedId);
    if (inFiltered) return inFiltered;
    return filteredPractices[0] ?? AQAL_PRACTICE_CATALOG[0];
  }, [filteredPractices, selectedId]);

  const contextualPrompt = useMemo(() => {
    if (!activePractice) return '';
    return buildContextualCentaurPrompt(doc, targetNodeId, activePractice);
  }, [doc, targetNodeId, activePractice]);

  if (!open || !targetNode) return null;

  const surfaceBg = isDark ? '#141b27' : '#ffffff';
  const subtleBg = isDark ? '#1e293b' : '#f8fafc';
  const borderCol = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.12)';
  const textCol = isDark ? '#f1f5f9' : '#0f172a';
  const mutedCol = isDark ? '#94a3b8' : '#64748b';

  const handleCopyPrompt = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(contextualPrompt);
      }
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      setCopiedPrompt(false);
    }
  };

  const handleOpenSplitGuide = () => {
    if (!activePractice) return;
    const attached = ensurePracticeFileAttached({
      editor,
      nodeId: targetNode.id,
      practiceId: activePractice.id,
    });
    if (attached && onOpenAttachedFiles) {
      const latestNode = editor.store.state.doc.nodes[targetNode.id];
      const files = latestNode?.attachments.attachedFiles ?? [attached];
      const idx = Math.max(
        0,
        files.findIndex((f) => f.id === attached.id || f.name === attached.name),
      );
      onOpenAttachedFiles(files, idx, latestNode?.text || targetNode.text);
    }
    onClose();
  };

  const handleApplyScaffold = () => {
    if (!activePractice) return;
    applyPracticeToNode({
      editor,
      nodeId: targetNode.id,
      practiceId: activePractice.id,
      createScaffold: true,
    });
    onClose();
  };

  const modalContent = (
    <div
      className="aqal-practice-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(15, 23, 42, 0.48)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 18,
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Палитра практик AQAL 2.0"
        style={{
          width: 'min(920px, 96vw)',
          maxHeight: '86vh',
          background: surfaceBg,
          color: textCol,
          borderRadius: 16,
          border: `1px solid ${borderCol}`,
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Шапка */}
        <div
          style={{
            padding: '13px 18px',
            borderBottom: `1px solid ${borderCol}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 15, fontWeight: 750, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={16} color="#9333ea" />
              <span>Применить практику AQAL 2.0 к узлу</span>
            </div>
            <div style={{ fontSize: 12, color: mutedCol, marginTop: 2 }}>
              Целевая ветка: <strong style={{ color: textCol }}>«{targetNode.text.replace(/\s+/g, ' ').trim()}»</strong>
              {nodeQuadrant ? ` · ${AQAL_QUADRANT_META[nodeQuadrant].code}` : ''}
            </div>
          </div>

          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
            <X size={17} />
          </button>
        </div>

        {/* Фильтр по квадрантам + поиск */}
        <div
          style={{
            padding: '10px 18px',
            borderBottom: `1px solid ${borderCol}`,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            background: subtleBg,
          }}
        >
          {(
            [
              { id: 'all', label: 'Все (63)', color: undefined },
              { id: 'ul', label: 'UL «Я» (12)', color: AQAL_QUADRANT_META.ul.color },
              { id: 'ur', label: 'UR «ОНО» (16)', color: AQAL_QUADRANT_META.ur.color },
              { id: 'lr', label: 'LR «ОНИ» (16)', color: AQAL_QUADRANT_META.lr.color },
              { id: 'll', label: 'LL «МЫ» (15)', color: AQAL_QUADRANT_META.ll.color },
              { id: 'center', label: 'Центр (4)', color: '#2526a9' },
            ] as const
          ).map((tab) => {
            const active = quadrantTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                className={`popup-chip ${active ? 'active' : ''}`}
                style={{
                  fontSize: 12,
                  borderColor: active && tab.color ? tab.color : undefined,
                }}
                onClick={() => setQuadrantTab(tab.id)}
              >
                {tab.label}
              </button>
            );
          })}

          <div className="search-input-wrap" style={{ marginLeft: 'auto', minWidth: 210 }}>
            <Search size={14} />
            <input
              type="search"
              className="search-input"
              style={{ height: 32, fontSize: 12.5 }}
              placeholder="Поиск (Event Storming, ТРИЗ, Байес…)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        {/* Основное тело: список слева + карточка практики и Кентавр-промпт справа */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(250px, 315px) 1fr',
            flex: 1,
            minHeight: 0,
          }}
        >
          <div
            style={{
              borderRight: `1px solid ${borderCol}`,
              overflowY: 'auto',
              padding: 8,
            }}
          >
            {filteredPractices.length === 0 ? (
              <div style={{ padding: 20, fontSize: 12.5, color: mutedCol, textAlign: 'center' }}>
                Методики не найдены
              </div>
            ) : (
              filteredPractices.map((p) => {
                const isSel = activePractice?.id === p.id;
                const qCol =
                  p.quadrant === 'center' ? '#2526a9' : AQAL_QUADRANT_META[p.quadrant].color;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: 9,
                      border: isSel ? `1.5px solid ${qCol}` : '1.5px solid transparent',
                      background: isSel
                        ? isDark
                          ? 'rgba(148, 163, 184, 0.14)'
                          : 'rgba(99, 102, 241, 0.08)'
                        : 'transparent',
                      color: textCol,
                      cursor: 'pointer',
                      marginBottom: 4,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: qCol,
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ fontSize: 12.5, fontWeight: 650, lineHeight: 1.3 }}>
                        {p.title}
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: mutedCol, marginTop: 2, paddingLeft: 14 }}>
                      {p.quadrant === 'center'
                        ? 'Центр'
                        : AQAL_QUADRANT_META[p.quadrant].code}{' '}
                      · {p.levelLabel}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {activePractice && (
            <div
              style={{
                padding: '14px 18px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 16, fontWeight: 750 }}>{activePractice.title}</div>
                <div style={{ fontSize: 12.5, color: mutedCol, marginTop: 4, lineHeight: 1.45 }}>
                  {activePractice.summary}
                </div>
              </div>

              {/* Каркас подветок */}
              <div
                style={{
                  background: subtleBg,
                  border: `1px solid ${borderCol}`,
                  borderRadius: 10,
                  padding: '10px 12px',
                }}
              >
                <div style={{ fontSize: 11.5, fontWeight: 700, color: mutedCol, marginBottom: 6 }}>
                  КАРКАС ПОДВЕТОК ПРИ РАЗВЁРТЫВАНИИ ({activePractice.scaffoldSteps.length} шагов + 📎{' '}
                  {activePractice.fileName})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {activePractice.scaffoldSteps.map((st, idx) => (
                    <div
                      key={idx}
                      style={{
                        fontSize: 12.5,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <span style={{ color: mutedCol }}>├─</span>
                      <span>{st.text}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Контекстный Кентавр-промпт */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: mutedCol }}>
                    КОНТЕКСТНЫЙ КЕНТАВР-ПРОМПТ (ЧЕЛОВЕК + ИИ)
                  </span>
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 27, fontSize: 11.5, padding: '0 10px' }}
                    onClick={() => void handleCopyPrompt()}
                  >
                    {copiedPrompt ? <Check size={13} color="#16a34a" /> : <Copy size={13} />}
                    <span>{copiedPrompt ? 'Скопировано!' : 'Копировать промпт'}</span>
                  </button>
                </div>

                <textarea
                  readOnly
                  value={contextualPrompt}
                  style={{
                    width: '100%',
                    minHeight: 145,
                    flex: 1,
                    fontFamily: 'JetBrains Mono, monospace',
                    fontSize: 11.5,
                    lineHeight: 1.45,
                    padding: 10,
                    borderRadius: 8,
                    border: `1px solid ${borderCol}`,
                    background: subtleBg,
                    color: textCol,
                    resize: 'vertical',
                  }}
                />
              </div>

              {/* Главные действия */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'flex-end',
                  gap: 8,
                  paddingTop: 6,
                  borderTop: `1px solid ${borderCol}`,
                }}
              >
                <button
                  type="button"
                  className="btn"
                  disabled={Boolean(targetNode.locked)}
                  onClick={handleOpenSplitGuide}
                  title="Прикрепить .md-файл и сразу открыть его в панели чтения справа"
                >
                  <BookOpen size={15} />
                  <span>Открыть практикум сбоку</span>
                </button>

                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={Boolean(targetNode.locked)}
                  onClick={handleApplyScaffold}
                >
                  <GitBranchPlus size={15} />
                  <span>Развернуть шаги на ветке</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
