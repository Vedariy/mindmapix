import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { computeBranchCurve, evalCubic } from '../../core/geometry/bezier';
import { getBoxTextLayoutSpec, getCentralTextInnerWidth } from '../../core/geometry/boxShapes';
import {
  computeBoxDimensions,
  computeCentralDimensions,
  computeSpeedPillMetrics,
  estimateTextWidth,
  wrapTextToLines,
} from '../../core/geometry/textLayout';
import { isFramelessPresentationNode, isFreeRootNode } from '../../core/model/document';
import { adaptBranchColorForDark, adaptTextColorForDark } from '../../core/model/palettes';
import type { MapDocument, MindNode } from '../../core/model/types';

interface InlineEditorProps {
  doc: MapDocument;
  node: MindNode;
  initialSeedText?: string | null;
  isDarkTheme?: boolean;
  onDraftChange?: (nodeId: string, draftText: string) => void;
  onCommit: (nodeId: string, nextText: string) => void;
  onDismiss?: (nodeId: string, currentText: string) => void;
  onCancel: () => void;
  onCommitAndAddChild: (nodeId: string, nextText: string) => void;
}

export const InlineEditor: React.FC<InlineEditorProps> = ({
  doc,
  node,
  initialSeedText = null,
  isDarkTheme = false,
  onDraftChange,
  onCommit,
  onDismiss,
  onCancel,
  onCommitAndAddChild,
}) => {
  const effectiveInitialText = initialSeedText ?? node.text;
  const [draft, setDraft] = useState(effectiveInitialText);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const handledRef = useRef(false);
  const prevNodeIdRef = useRef(node.id);
  const pendingSelectNodeIdRef = useRef<string | null>(node.id);

  // Если компонент переиспользован для другого узла без размонтирования — синхронно сбрасываем draft до коммита DOM
  if (prevNodeIdRef.current !== node.id) {
    prevNodeIdRef.current = node.id;
    handledRef.current = false;
    pendingSelectNodeIdRef.current = node.id;
    setDraft(effectiveInitialText);
  }

  useEffect(() => {
    handledRef.current = false;
    setDraft(initialSeedText ?? node.text);
  }, [node.id, node.text, initialSeedText]);

  useEffect(() => {
    onDraftChange?.(node.id, draft);
  }, [node.id, draft, onDraftChange]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el || pendingSelectNodeIdRef.current !== node.id) return;
    if (el.value !== effectiveInitialText) return;
    pendingSelectNodeIdRef.current = null;
    el.focus({ preventScroll: true });
    if (initialSeedText !== null) {
      const end = el.value.length;
      try {
        el.setSelectionRange(end, end);
      } catch {
        // Безопасно игнорируем ограничения старых/тестовых окружений
      }
    } else {
      el.select();
      try {
        el.setSelectionRange(0, el.value.length);
      } catch {
        // Безопасно игнорируем ограничения старых/тестовых окружений
      }
    }
  }, [node.id, effectiveInitialText, initialSeedText, draft]);

  const zoom = doc.viewport.zoom;
  const isFrameless = isFramelessPresentationNode(node);
  const isFreeStickyNote =
    isFreeRootNode(doc, node.id) && node.presentation === 'sticky-note';
  const isSpeedPill = node.kind === 'organic' && doc.settings.viewMode === 'speed';
  const isInShape =
    !isFrameless && (node.kind === 'box' || node.kind === 'central' || isSpeedPill);

  const draftNode = useMemo(
    () => (draft === node.text ? node : { ...node, text: draft }),
    [node, draft],
  );

  // Вычисляем мировые координаты, точные габариты и типографику поля ввода
  const layout = useMemo(() => {
    if (node.kind === 'box' && !isFrameless) {
      const dims = computeBoxDimensions(draftNode, doc);
      const textSpec = getBoxTextLayoutSpec(node.style.boxShape, dims.width, dims.height);
      const padX = Math.max(8, ((dims.width - textSpec.innerWidth) / 2) * zoom);
      const padY = Math.max(4, 6 * zoom);
      const containerW = Math.max(64, (dims.width - 6) * zoom);
      const containerH = Math.max(28, (dims.height - 6) * zoom);
      const fontSizePx = Math.max(10, Math.min(48, node.style.fontSize * zoom));
      const wrapped = wrapTextToLines(
        draft || ' ',
        Math.max(48, textSpec.innerWidth),
        node.style.fontSize,
        node.style.fontFamily,
        node.style.bold,
      );
      return {
        worldX: node.geometry.x + textSpec.offsetX,
        worldY: node.geometry.y + textSpec.offsetY,
        containerW,
        containerH,
        padX,
        padY,
        fontSizePx,
        fontWeight: node.style.bold ? 700 : 500,
        textAlign: textSpec.align as 'left' | 'center',
        rows: Math.max(1, Math.min(12, wrapped.length)),
        maxScrollH: Math.max(containerH - padY * 2, fontSizePx * 1.4),
      };
    }

    if (node.kind === 'central') {
      const dims = computeCentralDimensions(draftNode);
      const innerW = node.attachments.centralImageAssetId
        ? Math.max(96, dims.width - 32)
        : getCentralTextInnerWidth(node.style.centralShape, dims.width);
      const containerW = Math.max(90, innerW * zoom);
      const containerH = Math.max(40, (dims.height - 16) * zoom);
      const fontSizePx = Math.max(11, Math.min(54, node.style.fontSize * zoom));
      const wrapped = wrapTextToLines(
        draft || ' ',
        Math.max(64, innerW),
        node.style.fontSize,
        node.style.fontFamily,
        node.style.bold,
      );
      return {
        worldX: node.geometry.x,
        worldY: node.geometry.y,
        containerW,
        containerH,
        padX: Math.max(4, 6 * zoom),
        padY: Math.max(4, 6 * zoom),
        fontSizePx,
        fontWeight: node.style.bold ? 700 : 600,
        textAlign: 'center' as const,
        rows: Math.max(1, Math.min(10, wrapped.length)),
        maxScrollH: Math.max(containerH - 8, fontSizePx * 1.4),
      };
    }

    if (isSpeedPill) {
      const pill = computeSpeedPillMetrics(doc, draftNode);
      const containerW = Math.max(64, (pill.pillW - 8) * zoom);
      const containerH = Math.max(26, (pill.pillH - 4) * zoom);
      const fontSizePx = Math.max(10, Math.min(36, pill.fontSize * zoom));
      return {
        worldX: pill.centerX,
        worldY: node.geometry.y,
        containerW,
        containerH,
        padX: Math.max(6, 10 * zoom),
        padY: Math.max(2, 4 * zoom),
        fontSizePx,
        fontWeight: node.style.bold ? 700 : 550,
        textAlign: 'center' as const,
        rows: 1,
        maxScrollH: Math.max(containerH, fontSizePx * 1.4),
      };
    }

    // Свободная органическая ветка или безрамочный медиа/глиф-узел — компактная плавающая карточка ввода
    let worldX = node.geometry.x;
    let worldY = node.geometry.y;
    if (isFrameless) {
      const dims = computeBoxDimensions(node, doc);
      worldY = node.geometry.y + dims.height / 2 + 12;
    } else if (node.parentId && doc.nodes[node.parentId]) {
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

    const fontSizePx = Math.max(13, Math.min(28, Math.round(node.style.fontSize * zoom)));
    const paragraphs = (draft || ' ').split('\n');
    const maxParaW = paragraphs.reduce(
      (acc, line) =>
        Math.max(
          acc,
          estimateTextWidth(
            line || ' ',
            fontSizePx,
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
      fontSizePx,
      node.style.fontFamily,
      node.style.bold,
    );
    return {
      worldX,
      worldY,
      containerW: width,
      containerH: 0,
      padX: 0,
      padY: 0,
      fontSizePx,
      fontWeight: node.style.bold ? 700 : 500,
      textAlign: 'left' as const,
      rows: Math.max(1, Math.min(10, wrapped.length)),
      maxScrollH: 360,
    };
  }, [doc, draft, draftNode, isFrameless, isSpeedPill, node, zoom]);

  const screenX = layout.worldX * zoom + doc.viewport.x;
  const screenY = layout.worldY * zoom + doc.viewport.y;
  const inShapeTextColor = adaptTextColorForDark(node.style.textColor, isDarkTheme);
  const inShapeCaretColor = adaptBranchColorForDark(node.style.branchColor, isDarkTheme);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      const nextH = isInShape
        ? Math.min(layout.maxScrollH, el.scrollHeight)
        : Math.min(360, el.scrollHeight + 4);
      el.style.height = `${nextH}px`;
    }
  }, [draft, layout.fontSizePx, layout.containerW, layout.maxScrollH, isInShape]);

  return (
    <div
      className={`inline-editor-overlay ${isInShape ? 'is-in-shape' : ''}`}
      data-inline-editor-mode={isInShape ? 'in-shape' : 'floating'}
      style={{
        left: `${screenX}px`,
        top: `${screenY}px`,
        ...(isInShape
          ? {
              width: `${layout.containerW}px`,
              height: `${layout.containerH}px`,
              padding: `${layout.padY}px ${layout.padX}px`,
            }
          : {}),
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        if (isInShape && e.target !== textareaRef.current) {
          e.preventDefault();
          textareaRef.current?.focus({ preventScroll: true });
        }
      }}
    >
      <textarea
        ref={textareaRef}
        className={`inline-editor-textarea ${isInShape ? 'is-in-shape' : ''}`}
        placeholder={isFrameless ? 'Подпись узла…' : isFreeStickyNote ? 'Короткая мысль…' : undefined}
        value={draft}
        rows={layout.rows}
        style={{
          width: isInShape ? '100%' : `${layout.containerW}px`,
          fontFamily: `${node.style.fontFamily}, sans-serif`,
          fontSize: `${layout.fontSizePx}px`,
          fontWeight: layout.fontWeight,
          fontStyle: node.style.italic ? 'italic' : 'normal',
          textAlign: layout.textAlign,
          overflowY: isInShape
            ? 'auto'
            : layout.rows >= 10
              ? 'auto'
              : 'hidden',
          ...(isInShape
            ? {
                color: inShapeTextColor,
                caretColor: inShapeCaretColor,
                maxHeight: `${layout.maxScrollH}px`,
              }
            : {}),
        }}
        onChange={(e) => {
          const nextValue = e.target.value;
          setDraft(nextValue);
          onDraftChange?.(node.id, nextValue);
        }}
        onBlur={(e) => {
          if (handledRef.current) return;
          const relatedEl = e.relatedTarget as Element | null;
          if (relatedEl?.closest?.('.sticky-dock-add-btn')) {
            return;
          }
          handledRef.current = true;
          if (onDismiss) {
            onDismiss(node.id, draft);
          } else {
            onCommit(node.id, draft);
          }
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
      {isFreeStickyNote && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '100%',
            transform: 'translate(-50%, 6px)',
            fontSize: 10.5,
            fontWeight: 600,
            color: isDarkTheme ? '#cbd5e1' : '#475569',
            background: isDarkTheme ? 'rgba(15,23,42,0.85)' : 'rgba(255,255,255,0.9)',
            padding: '2px 8px',
            borderRadius: 8,
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
          }}
        >
          Enter — готово · Tab — ещё листок рядом
        </div>
      )}
    </div>
  );
};
