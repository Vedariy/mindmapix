// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import { ChevronLeft, ChevronRight, FileText, GitBranch, Pause, Play, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getVisibleNodeIds } from '../../core/model/document';
import {
  compileNarrativeThreadBlocks,
  getValidNarrativeThreads,
} from '../../core/model/narrativeThreads';
import { setHorizonSpotlightNodeIds } from '../../core/plugins/registry';
import { useLanguage } from '../../core/model/interfaceLanguage';
import type { EditorController } from '../../core/store/editorStore';

interface PresentationOverlayProps {
  editor: EditorController;
  onExit: () => void;
}

export const PresentationOverlay: React.FC<PresentationOverlayProps> = ({ editor, onExit }) => {
  const { t, format } = useLanguage();
  const doc = useStore(editor.store, (s) => s.doc);
  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );
  const allVisibleIds = useMemo(
    () => getVisibleNodeIds(doc, localPreviewVariantByNodeId),
    [doc, localPreviewVariantByNodeId],
  );

  const threads = useMemo(() => getValidNarrativeThreads(doc), [doc]);
  const activeThread = useMemo(() => {
    const activeId = doc.meta.activeNarrativeThreadId;
    const found = threads.find((t) => t.id === activeId) ?? threads[0] ?? null;
    return found && found.stationNodeIds.length > 0 ? found : null;
  }, [threads, doc.meta.activeNarrativeThreadId]);

  // При наличии активного маршрута F5 по умолчанию ведёт камеру строго по станциям нити!
  const [walkMode, setWalkMode] = useState<'narrative' | 'all-branches'>(() =>
    activeThread ? 'narrative' : 'all-branches',
  );

  const effectiveMode =
    walkMode === 'narrative' && activeThread ? 'narrative' : 'all-branches';

  const narrativeBlocks = useMemo(
    () => (activeThread ? compileNarrativeThreadBlocks(doc, activeThread) : []),
    [doc, activeThread],
  );

  const slideIds = useMemo(
    () =>
      effectiveMode === 'narrative' && activeThread
        ? activeThread.stationNodeIds
        : allVisibleIds,
    [effectiveMode, activeThread, allVisibleIds],
  );

  const savedViewportRef = useRef({ ...editor.store.state.doc.viewport });
  const initialIndex = useMemo(() => {
    if (effectiveMode === 'narrative') return 0;
    return Math.max(
      0,
      slideIds.indexOf(editor.store.state.selectedNodeId ?? slideIds[0] ?? ''),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [slideIdx, setSlideIdx] = useState(initialIndex);
  const [autoPlay, setAutoPlay] = useState(false);

  const safeIdx = Math.min(Math.max(0, slideIdx), Math.max(0, slideIds.length - 1));
  const currentNodeId = slideIds[safeIdx] ?? slideIds[0];
  const currentNode = currentNodeId ? doc.nodes[currentNodeId] : undefined;
  const currentNarrativeBlock =
    effectiveMode === 'narrative' ? narrativeBlocks[safeIdx] : undefined;

  // Ведём камеру и автоматически зажигаем луч `👁 Spotlight` на каждой остановке!
  useEffect(() => {
    if (!currentNodeId) return;
    const targetZoom = doc.nodes[currentNodeId]?.kind === 'central' ? 1.05 : 1.32;
    editor.focusNodeInViewport(
      currentNodeId,
      window.innerWidth,
      window.innerHeight,
      targetZoom,
    );
    setHorizonSpotlightNodeIds([currentNodeId]);
  }, [currentNodeId, editor, doc.nodes]);

  useEffect(() => {
    window.dispatchEvent(new Event('mindmapix:present'));
    return () => {
      setHorizonSpotlightNodeIds(null);
    };
  }, []);

  useEffect(() => {
    if (!autoPlay || slideIds.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slideIds.length);
    }, 3400);
    return () => window.clearInterval(timer);
  }, [autoPlay, slideIds.length]);

  const handleExit = () => {
    setHorizonSpotlightNodeIds(null);
    editor.setViewport(savedViewportRef.current);
    onExit();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setHorizonSpotlightNodeIds(null);
        editor.setViewport(savedViewportRef.current);
        onExit();
      } else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        setSlideIdx((prev) => Math.min(slideIds.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setSlideIdx((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [editor, onExit, slideIds.length]);

  return (
    <div
      className="presentation-hud floating-panel"
      data-testid="presentation-overlay-hud"
      data-presentation-mode={effectiveMode}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="presentation-slide-info" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="badge">
            {effectiveMode === 'narrative' ? t('Станция') : t('Слайд')} {safeIdx + 1} / {slideIds.length}
          </span>
          {activeThread && (
            <div style={{ display: 'inline-flex', gap: 4 }}>
              <button
                type="button"
                data-testid="presentation-mode-narrative-btn"
                className={`popup-chip ${effectiveMode === 'narrative' ? 'active' : ''}`}
                style={{ fontSize: 11 }}
                onClick={() => {
                  setWalkMode('narrative');
                  setSlideIdx(0);
                }}
              >
                <FileText size={11} />
                <span>{activeThread.title} ({activeThread.stationNodeIds.length})</span>
              </button>
              <button
                type="button"
                data-testid="presentation-mode-all-btn"
                className={`popup-chip ${effectiveMode === 'all-branches' ? 'active' : ''}`}
                style={{ fontSize: 11 }}
                onClick={() => {
                  setWalkMode('all-branches');
                  setSlideIdx(0);
                }}
              >
                <GitBranch size={11} />
                <span>{format('Все ветви ({count})', { count: allVisibleIds.length })}</span>
              </button>
            </div>
          )}
        </div>

        {currentNarrativeBlock?.incomingConnector && (
          <span style={{ fontSize: 11, fontStyle: 'italic', color: 'var(--text-muted)' }}>
            {currentNarrativeBlock.incomingConnector}
          </span>
        )}

        <strong className="presentation-node-title">
          {currentNode?.attachments.icons?.join('')} {currentNode?.text || t('(без текста)')}
        </strong>
      </div>

      <div className="presentation-controls">
        <button
          type="button"
          className="icon-btn"
          disabled={safeIdx <= 0}
          onClick={() => setSlideIdx((p) => Math.max(0, p - 1))}
          title={t('Предыдущий узел (←)')}
        >
          <ChevronLeft size={18} />
        </button>

        <button
          type="button"
          className={`icon-btn ${autoPlay ? 'active' : ''}`}
          onClick={() => setAutoPlay((v) => !v)}
          title={t('Автопроигрывание слайдов')}
        >
          {autoPlay ? <Pause size={16} /> : <Play size={16} />}
          <span>{autoPlay ? t('Пауза') : t('Авто')}</span>
        </button>

        <button
          type="button"
          className="icon-btn"
          disabled={safeIdx >= slideIds.length - 1}
          onClick={() => setSlideIdx((p) => Math.min(slideIds.length - 1, p + 1))}
          title={t('Следующий узел (→ / Пробел)')}
        >
          <ChevronRight size={18} />
        </button>

        <div className="toolbar-divider" />

        <button
          type="button"
          className="icon-btn"
          onClick={handleExit}
          title={t('Выйти из режима презентации (Esc)')}
        >
          <X size={16} />
          <span>{t('Выход')}</span>
        </button>
      </div>
    </div>
  );
};
