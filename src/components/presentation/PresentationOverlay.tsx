import { useStore } from '@tanstack/react-store';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getVisibleNodeIds } from '../../core/model/document';
import type { EditorController } from '../../core/store/editorStore';

interface PresentationOverlayProps {
  editor: EditorController;
  onExit: () => void;
}

export const PresentationOverlay: React.FC<PresentationOverlayProps> = ({ editor, onExit }) => {
  const doc = useStore(editor.store, (s) => s.doc);
  const slideIds = useMemo(() => getVisibleNodeIds(doc), [doc]);

  const savedViewportRef = useRef({ ...editor.store.state.doc.viewport });
  const initialIndex = Math.max(
    0,
    slideIds.indexOf(editor.store.state.selectedNodeId ?? slideIds[0] ?? ''),
  );

  const [slideIdx, setSlideIdx] = useState(initialIndex);
  const [autoPlay, setAutoPlay] = useState(false);

  const currentNodeId = slideIds[slideIdx] ?? slideIds[0];
  const currentNode = currentNodeId ? doc.nodes[currentNodeId] : undefined;

  useEffect(() => {
    if (!currentNodeId) return;
    const targetZoom = doc.nodes[currentNodeId]?.kind === 'central' ? 1.05 : 1.32;
    editor.focusNodeInViewport(
      currentNodeId,
      window.innerWidth,
      window.innerHeight,
      targetZoom,
    );
  }, [currentNodeId, editor, doc.nodes]);

  useEffect(() => {
    if (!autoPlay || slideIds.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slideIds.length);
    }, 3400);
    return () => window.clearInterval(timer);
  }, [autoPlay, slideIds.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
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
    <div className="presentation-hud floating-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="presentation-slide-info">
        <span className="badge">
          Слайд {slideIdx + 1} / {slideIds.length}
        </span>
        <strong className="presentation-node-title">
          {currentNode?.attachments.icons?.join('')} {currentNode?.text || '(без текста)'}
        </strong>
      </div>

      <div className="presentation-controls">
        <button
          type="button"
          className="icon-btn"
          disabled={slideIdx <= 0}
          onClick={() => setSlideIdx((p) => Math.max(0, p - 1))}
          title="Предыдущий узел (←)"
        >
          <ChevronLeft size={18} />
        </button>

        <button
          type="button"
          className={`icon-btn ${autoPlay ? 'active' : ''}`}
          onClick={() => setAutoPlay((v) => !v)}
          title="Автопроигрывание слайдов"
        >
          {autoPlay ? <Pause size={16} /> : <Play size={16} />}
          <span>{autoPlay ? 'Пауза' : 'Авто'}</span>
        </button>

        <button
          type="button"
          className="icon-btn"
          disabled={slideIdx >= slideIds.length - 1}
          onClick={() => setSlideIdx((p) => Math.min(slideIds.length - 1, p + 1))}
          title="Следующий узел (→ / Пробел)"
        >
          <ChevronRight size={18} />
        </button>

        <div className="toolbar-divider" />

        <button
          type="button"
          className="icon-btn"
          onClick={() => {
            editor.setViewport(savedViewportRef.current);
            onExit();
          }}
          title="Выйти из режима презентации (Esc)"
        >
          <X size={16} />
          <span>Выход</span>
        </button>
      </div>
    </div>
  );
};
