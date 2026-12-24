import { Bold, Italic, Minus, Plus } from 'lucide-react';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { computeBranchCurve, evalCubic } from '../../core/geometry/bezier';
import {
  computeBoxDimensions,
  computeShapeTextLayout,
  computeTextEditDimensions,
  computeSpeedPillMetrics,
  estimateTextWidth,
  wrapTextToLines,
} from '../../core/geometry/textLayout';
import { isGenericClipboardAutoName } from '../../core/model/content';
import { isFramelessPresentationNode, isFreeRootNode } from '../../core/model/document';
import {
  AVAILABLE_FONT_FAMILIES,
  CLEAN_V4_PALETTE,
  adaptBranchColorForDark,
  adaptTextColorForDark,
} from '../../core/model/palettes';
import type { MapDocument, MindNode } from '../../core/model/types';
import { useLanguage } from '../../core/model/interfaceLanguage';

const INLINE_TEXT_COLOR_SWATCHES = [
  '#1e293b',
  '#ffffff',
  '#38bdf8',
  '#34d399',
  '#fbbf24',
  '#fb7185',
  '#a78bfa',
  '#f97316',
];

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
  onPasteFiles?: (nodeId: string, files: File[], draftText: string) => void;
  onUpdateStyle?: (
    nodeId: string,
    patch: Partial<
      Pick<MindNode['style'], 'fontFamily' | 'fontSize' | 'bold' | 'italic' | 'textColor'>
    >,
  ) => void;
  onSetBranchColor?: (nodeId: string, color: string) => void;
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
  onPasteFiles,
  onUpdateStyle,
  onSetBranchColor,
}) => {
  const { t, format } = useLanguage();
  const effectiveInitialText = initialSeedText ?? node.text;
  const [draft, setDraft] = useState(effectiveInitialText);
  const [textColorOpen, setTextColorOpen] = useState(false);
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
    if ((node.kind === 'box' && !isFrameless) || node.kind === 'central') {
      const dims = computeTextEditDimensions(node, draft, doc);
      const label = computeShapeTextLayout(draftNode, dims);
      return {
        worldX: node.geometry.x + label.offsetX,
        worldY: node.geometry.y + label.offsetY,
        containerW: (dims.width - 6) * zoom,
        containerH: (dims.height - 6) * zoom,
        padX: (dims.width - 6 - label.innerWidth) * zoom / 2,
        padY: (dims.height - 6 - label.innerHeight) * zoom / 2,
        fontSizePx: label.fontSize * zoom,
        fontWeight: node.style.bold ? 700 : 500,
        textAlign: label.align,
        rows: label.lines.length,
        maxScrollH: Math.ceil(label.innerHeight * zoom),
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
      worldY = node.geometry.y + dims.height / 2 + 26 / Math.max(0.5, zoom);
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
  const hasStyleBar = Boolean((onUpdateStyle || onSetBranchColor) && !node.locked);
  const palette = doc.settings.palette.length ? doc.settings.palette : CLEAN_V4_PALETTE;
  const showStyleBarAbove =
    typeof window !== 'undefined' &&
    screenY + (isInShape ? layout.containerH / 2 : 34) + 104 > window.innerHeight &&
    screenY > 120;
  const nodeRotation = isInShape ? (node.geometry.rotation ?? 0) : 0;
  const dismissOrCommit = () => {
    if (handledRef.current) return;
    handledRef.current = true;
    if (onDismiss) {
      onDismiss(node.id, draft);
    } else {
      onCommit(node.id, draft);
    }
  };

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
              transform: `translate(-50%, -50%) rotate(${node.geometry.rotation ?? 0}deg)`,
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
          color: inShapeTextColor,
          caretColor: inShapeCaretColor,
          ...(isInShape
            ? {
                lineHeight: isSpeedPill ? 1.32 : 1.28,
                maxHeight: `${layout.maxScrollH}px`,
              }
            : {}),
        }}
        onChange={(e) => {
          const nextValue = e.target.value;
          setDraft(nextValue);
          onDraftChange?.(node.id, nextValue);
        }}
        onPaste={(e) => {
          if (!onPasteFiles) return;
          const dt = e.clipboardData;
          if (!dt) return;
          const rawFiles: File[] =
            dt.files && dt.files.length > 0
              ? Array.from(dt.files)
              : dt.items && dt.items.length > 0
                ? Array.from(dt.items)
                    .filter((item) => item.kind === 'file')
                    .map((item) => item.getAsFile())
                    .filter((f): f is File => Boolean(f))
                : [];
          const files = rawFiles.filter(
            (f) => !/\.(imx|omx|mmx|mmap|xmind|mytx)$/i.test(f.name),
          );
          if (files.length === 0) return;
          const rawText = dt.getData('text/plain') ?? '';
          // Не перехватываем вставку текста из таблиц/офиса, где буфер дублирует текст техническим image.png
          if (rawText.trim() && files.every((f) => isGenericClipboardAutoName(f.name))) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          handledRef.current = true;
          onPasteFiles(node.id, files, draft);
        }}
        onBlur={(e) => {
          if (handledRef.current) return;
          const relatedEl = e.relatedTarget as Element | null;
          if (relatedEl?.closest?.('.sticky-dock-add-btn, .inline-style-toolbar')) {
            return;
          }
          dismissOrCommit();
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') {
            handledRef.current = true;
            onCommit(node.id, draft);
            return;
          }
          if ((e.metaKey || e.ctrlKey) && e.code === 'KeyB' && onUpdateStyle && !node.locked) {
            e.preventDefault();
            e.stopPropagation();
            onUpdateStyle(node.id, { bold: !node.style.bold });
            return;
          }
          if ((e.metaKey || e.ctrlKey) && e.code === 'KeyI' && onUpdateStyle && !node.locked) {
            e.preventDefault();
            e.stopPropagation();
            onUpdateStyle(node.id, { italic: !node.style.italic });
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
      {hasStyleBar && (
        <div
          className={`floating-panel inline-style-toolbar ${showStyleBarAbove ? 'is-above' : ''}`}
          role="toolbar"
          aria-label={t('Пульт стиля текста')}
          data-testid="inline-style-toolbar"
          style={
            Math.abs(nodeRotation) >= 0.05
              ? { transform: `translateX(-50%) rotate(${(-nodeRotation).toFixed(1)}deg)` }
              : undefined
          }
          onPointerDown={(e) => {
            e.stopPropagation();
            if (!(e.target instanceof HTMLSelectElement)) {
              e.preventDefault();
            }
          }}
          onMouseDown={(e) => {
            if (!(e.target instanceof HTMLSelectElement)) {
              e.preventDefault();
            }
          }}
        >
          {onUpdateStyle && (
            <div className="inline-style-row">
              <div className="inline-style-group">
                <button
                  type="button"
                  className="btn inline-style-step-btn"
                  aria-label={t('Уменьшить шрифт')}
                  title={t('Уменьшить шрифт')}
                  disabled={node.style.fontSize <= 10}
                  onClick={() =>
                    onUpdateStyle(node.id, { fontSize: node.style.fontSize - 2 })
                  }
                >
                  <Minus size={13} />
                </button>
                <span className="inline-style-font-size" data-testid="inline-style-font-size">
                  {node.style.fontSize} px
                </span>
                <button
                  type="button"
                  className="btn inline-style-step-btn"
                  aria-label={t('Увеличить шрифт')}
                  title={t('Увеличить шрифт')}
                  disabled={node.style.fontSize >= 64}
                  onClick={() =>
                    onUpdateStyle(node.id, { fontSize: node.style.fontSize + 2 })
                  }
                >
                  <Plus size={13} />
                </button>
              </div>
              <div className="inline-style-group">
                <button
                  type="button"
                  className={`icon-btn inline-style-icon-btn ${node.style.bold ? 'active' : ''}`}
                  aria-label={t('Жирный')}
                  aria-pressed={Boolean(node.style.bold)}
                  title={t('Жирный (Cmd/Ctrl + B)')}
                  onClick={() => onUpdateStyle(node.id, { bold: !node.style.bold })}
                >
                  <Bold size={14} />
                </button>
                <button
                  type="button"
                  className={`icon-btn inline-style-icon-btn ${node.style.italic ? 'active' : ''}`}
                  aria-label={t('Курсив')}
                  aria-pressed={Boolean(node.style.italic)}
                  title={t('Курсив (Cmd/Ctrl + I)')}
                  onClick={() => onUpdateStyle(node.id, { italic: !node.style.italic })}
                >
                  <Italic size={14} />
                </button>
                <button
                  type="button"
                  className={`icon-btn inline-style-icon-btn inline-style-text-color-btn ${textColorOpen ? 'active' : ''}`}
                  aria-label={t('Цвет текста')}
                  aria-expanded={textColorOpen}
                  title={t('Цвет текста')}
                  onClick={() => setTextColorOpen((prev) => !prev)}
                >
                  <span>A</span>
                  <i
                    className="inline-style-color-bar"
                    style={{ background: inShapeTextColor }}
                  />
                </button>
              </div>
              <select
                className="inline-style-font-select"
                aria-label={t('Шрифт')}
                title={t('Шрифт')}
                value={node.style.fontFamily}
                onChange={(e) => {
                  onUpdateStyle(node.id, { fontFamily: e.target.value });
                  textareaRef.current?.focus({ preventScroll: true });
                }}
                onBlur={(e) => {
                  const next = e.relatedTarget as Element | null;
                  if (
                    next === textareaRef.current ||
                    next?.closest?.('.inline-style-toolbar, .sticky-dock-add-btn')
                  ) {
                    return;
                  }
                  dismissOrCommit();
                }}
              >
                {AVAILABLE_FONT_FAMILIES.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
          )}

          {onUpdateStyle && textColorOpen && (
            <div className="inline-style-swatches-row" role="group" aria-label={t('Цвет текста')}>
              {INLINE_TEXT_COLOR_SWATCHES.map((hex) => {
                const active = node.style.textColor.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    className={`color-swatch${active ? ' selected' : ''}`}
                    style={{ background: hex }}
                    title={format('Цвет текста {hex}', { hex })}
                    aria-label={format('Цвет текста {hex}', { hex })}
                    aria-pressed={active}
                    onClick={() => {
                      onUpdateStyle(node.id, { textColor: hex });
                      setTextColorOpen(false);
                    }}
                  />
                );
              })}
            </div>
          )}

          {onSetBranchColor && (
            <div className="inline-style-swatches-row" role="group" aria-label={t('Цвет ветки')}>
              {palette.map((color) => {
                const active = node.style.branchColor.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={color}
                    type="button"
                    className={`color-swatch${active ? ' selected' : ''}`}
                    style={{ background: adaptBranchColorForDark(color, isDarkTheme) }}
                    title={format('Цвет ветки {color}', { color })}
                    aria-label={format('Цвет ветки {color}', { color })}
                    aria-pressed={active}
                    onClick={() => onSetBranchColor(node.id, color)}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}
      {isFreeStickyNote && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: '100%',
            transform: 'translate(-50%, -6px)',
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
          {t('Enter — готово · Tab — ещё листок рядом')}
        </div>
      )}
    </div>
  );
};
