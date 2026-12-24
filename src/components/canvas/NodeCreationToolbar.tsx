import { Bold, Italic, Minus, Plus } from 'lucide-react';
import React, { useLayoutEffect, useRef } from 'react';
import { getGizmoScreenBounds, type ResolvedNodeGizmoModel } from '../../core/gizmo';
import { computeNodeVerticalBounds } from '../../core/layout/smartLayout';
import { adaptBranchColorForDark, CLEAN_V4_PALETTE } from '../../core/model/palettes';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { resolveVisibleCanvasLocalRect } from '../../core/store/editorStore';

export const NodeCreationToolbar: React.FC<{ model: ResolvedNodeGizmoModel }> = ({ model }) => {
  const { t, format } = useLanguage();
  const barRef = useRef<HTMLDivElement>(null);
  const { doc, node, editor, zoom } = model;
  const { fontSize, bold, italic, branchColor } = node.style;
  const palette = doc.settings.palette.length ? doc.settings.palette : CLEAN_V4_PALETTE;

  // После применения текста учитываем фактические границы подписи и кнопок.
  useLayoutEffect(() => {
    const bar = barRef.current;
    const canvas = bar?.parentElement;
    if (!bar || !canvas) return;
    const safe = resolveVisibleCanvasLocalRect();
    const label = canvas.querySelector('[data-selected-branch-label]');
    const labelRect = label?.getBoundingClientRect();
    const canvasTop = canvas.getBoundingClientRect().top;
    const x = node.geometry.x * zoom + doc.viewport.x;
    const bounds = computeNodeVerticalBounds(doc, node);
    const gizmo = getGizmoScreenBounds(model);
    const upperEdge = Math.min(
      bounds.minY * zoom + doc.viewport.y,
      gizmo.top,
      labelRect ? labelRect.top - canvasTop : Infinity,
    );
    const lowerEdge = Math.max(
      bounds.maxY * zoom + doc.viewport.y,
      gizmo.bottom,
      labelRect ? labelRect.bottom - canvasTop : -Infinity,
    );
    const above = upperEdge - bar.offsetHeight - 10;
    const below = lowerEdge + 10;
    bar.style.left = `${Math.max(safe.left, Math.min(safe.right - bar.offsetWidth, x - bar.offsetWidth / 2))}px`;
    bar.style.top = `${above >= safe.top || below + bar.offsetHeight > safe.bottom ? Math.max(0, above) : below}px`;
  });

  return (
    <div
      ref={barRef}
      className="floating-panel node-creation-toolbar"
      role="toolbar"
      aria-label={t('Оформление нового узла')}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <div className="node-creation-colors">
        {palette.map((color) => {
          const active = branchColor.toLowerCase() === color.toLowerCase();
          return (
            <button
              key={color}
              type="button"
              className={`color-swatch${active ? ' selected' : ''}`}
              style={{ background: adaptBranchColorForDark(color, model.context.isDark) }}
              title={color}
              aria-label={format('Цвет {color}', { color })}
              aria-pressed={active}
              onClick={() => editor.setBranchColor(node.id, color, false)}
            />
          );
        })}
      </div>
      <div className="node-creation-type">
        <button
          type="button"
          className="btn"
          aria-label={t('Уменьшить шрифт')}
          disabled={fontSize <= 10}
          onClick={() => editor.updateNodeStyle(node.id, { fontSize: fontSize - 2 })}
        >
          <Minus size={13} />
        </button>
        <span>{fontSize} px</span>
        <button
          type="button"
          className="btn"
          aria-label={t('Увеличить шрифт')}
          disabled={fontSize >= 64}
          onClick={() => editor.updateNodeStyle(node.id, { fontSize: fontSize + 2 })}
        >
          <Plus size={13} />
        </button>
        <button
          type="button"
          className={`icon-btn${bold ? ' active' : ''}`}
          aria-label={t('Жирный')}
          aria-pressed={!!bold}
          onClick={() => editor.updateNodeStyle(node.id, { bold: !bold })}
        >
          <Bold size={14} />
        </button>
        <button
          type="button"
          className={`icon-btn${italic ? ' active' : ''}`}
          aria-label={t('Курсив')}
          aria-pressed={!!italic}
          onClick={() => editor.updateNodeStyle(node.id, { italic: !italic })}
        >
          <Italic size={14} />
        </button>
      </div>
    </div>
  );
};
