import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { computeBranchCurve, evalCubic } from '../../core/geometry/bezier';
import { estimateTextWidth, wrapTextToLines } from '../../core/geometry/textLayout';
import type { MapDocument, MindNode } from '../../core/model/types';

interface InlineEditorProps {
  doc: MapDocument;
  node: MindNode;
  onCommit: (nodeId: string, nextText: string) => void;
  onCancel: () => void;
  onCommitAndAddChild: (nodeId: string, nextText: string) => void;
}

export const InlineEditor: React.FC<InlineEditorProps> = ({
  doc,
  node,
  onCommit,
  onCancel,
  onCommitAndAddChild,
}) => {
  const [draft, setDraft] = useState(node.text);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const handledRef = useRef(false);
  const prevNodeIdRef = useRef(node.id);
  const pendingSelectNodeIdRef = useRef<string | null>(node.id);

  // Если компонент переиспользован для другого узла без размонтирования — синхронно сбрасываем draft до коммита DOM
  if (prevNodeIdRef.current !== node.id) {
    prevNodeIdRef.current = node.id;
    handledRef.current = false;
    pendingSelectNodeIdRef.current = node.id;
    setDraft(node.text);
  }

  useEffect(() => {
    handledRef.current = false;
    setDraft(node.text);
  }, [node.id, node.text]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el || pendingSelectNodeIdRef.current !== node.id) return;
    if (el.value !== node.text) return;
    pendingSelectNodeIdRef.current = null;
    el.focus();
    el.select();
    try {
      el.setSelectionRange(0, el.value.length);
    } catch {
      // Безопасно игнорируем ограничения старых/тестовых окружений
    }
  }, [node.id, node.text, draft]);

  // Для органической ветки ставим поле редактирования над серединой кривой
  let worldX = node.geometry.x;
  let worldY = node.geometry.y;

  if (node.kind === 'organic' && node.parentId && doc.nodes[node.parentId]) {
    const curve = computeBranchCurve(
      node,
      doc.nodes[node.parentId]!,
      doc.settings.organicness,
      doc.settings.branchSteepness,
    );
    const mid = evalCubic(curve, 0.58);
    worldX = mid.x;
    worldY = mid.y - 18;
  }

  const screenX = worldX * doc.viewport.zoom + doc.viewport.x;
  const screenY = worldY * doc.viewport.zoom + doc.viewport.y;
  const effectiveFontSize = Math.max(
    13,
    Math.min(28, Math.round(node.style.fontSize * doc.viewport.zoom)),
  );

  const { boxWidth, estimatedRows } = useMemo(() => {
    const paragraphs = (draft || ' ').split('\n');
    const maxParaW = paragraphs.reduce(
      (acc, line) =>
        Math.max(
          acc,
          estimateTextWidth(
            line || ' ',
            effectiveFontSize,
            node.style.fontFamily,
            node.style.bold,
            node.style.italic,
          ),
        ),
      0,
    );
    const maxViewportW =
      typeof window !== 'undefined' ? Math.min(520, Math.max(260, window.innerWidth - 64)) : 480;
    const width = Math.max(180, Math.min(maxViewportW, Math.ceil(maxParaW + 38)));
    const wrapped = wrapTextToLines(
      draft || ' ',
      Math.max(120, width - 28),
      effectiveFontSize,
      node.style.fontFamily,
      node.style.bold,
    );
    return {
      boxWidth: width,
      estimatedRows: Math.max(1, Math.min(10, wrapped.length)),
    };
  }, [draft, effectiveFontSize, node.style.fontFamily, node.style.bold, node.style.italic]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      el.style.height = `${Math.min(360, el.scrollHeight + 4)}px`;
    }
  }, [draft, effectiveFontSize, boxWidth]);

  return (
    <div
      className="inline-editor-overlay"
      style={{
        left: `${screenX}px`,
        top: `${screenY}px`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <textarea
        ref={textareaRef}
        className="inline-editor-textarea"
        value={draft}
        rows={estimatedRows}
        style={{
          width: `${boxWidth}px`,
          fontFamily: node.style.fontFamily,
          fontSize: `${effectiveFontSize}px`,
          fontWeight: node.style.bold ? 700 : 500,
          fontStyle: node.style.italic ? 'italic' : 'normal',
          textAlign: node.kind === 'central' ? 'center' : 'left',
          overflowY: estimatedRows >= 10 ? 'auto' : 'hidden',
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (handledRef.current) return;
          handledRef.current = true;
          onCommit(node.id, draft);
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') {
            handledRef.current = true;
            onCommit(node.id, draft);
            return;
          }
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            handledRef.current = true;
            onCancel();
            return;
          }
          if (e.key === 'Tab') {
            e.preventDefault();
            handledRef.current = true;
            onCommitAndAddChild(node.id, draft);
            return;
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handledRef.current = true;
            onCommit(node.id, draft);
          }
        }}
      />
    </div>
  );
};
