// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { Crosshair, Eye, EyeOff, Sparkles, Target, X } from 'lucide-react';
import React from 'react';
import {
  computeBoxDimensions,
  computeCentralDimensions,
} from '../../../core/geometry/textLayout';
import { getNodeContent, resolveContentDisplaySummary } from '../../../core/model/content';
import type { MapDocument, MindNode } from '../../../core/model/types';
import type { EditorController } from '../../../core/store/editorStore';
import {
  COGNITIVE_VISUAL_OPTICS,
  clearIntentionAnchors,
  getAttentionFocusDocData,
  getValidIntentionAnchorIds,
  isNodeIntentionAnchor,
  resolveFocusRootIds,
  setIntentionAnchorNodes,
  setMapIntentionNote,
  toggleIntentionAnchorNodes,
} from '../attentionOptics';
import { COGNITIVE_ATTENTION_MODES } from '../soundscapePresets';
import {
  setAttentionSpotlightEnabled,
  setSpotlightTargetMode,
  toggleAttentionSpotlight,
  useAttentionSoundscapeState,
} from '../soundscapeStore';
import type { SpotlightTargetMode } from '../soundscapeTypes';

export const SpotlightLensGlyph: React.FC<{
  size?: number;
  active?: boolean;
  accentColor?: string;
}> = ({ size = 16, active = false, accentColor }) => {
  const stroke = active && accentColor ? accentColor : 'currentColor';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      {/* Фокальное ядро внимания */}
      <circle
        cx="10"
        cy="10"
        r={active ? 2.6 : 2.1}
        fill={active ? stroke : 'none'}
        stroke={stroke}
        strokeWidth="1.65"
      />
      {/* Верхняя и нижняя биоморфные дуги линзы фокусировки */}
      <path
        d="M 2.4 10 C 4.8 4.8 15.2 4.8 17.6 10"
        stroke={stroke}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M 2.4 10 C 4.8 15.2 15.2 15.2 17.6 10"
        stroke={stroke}
        strokeWidth="1.7"
        strokeLinecap="round"
        opacity={active ? 0.95 : 0.72}
      />
    </svg>
  );
};

function resolveNodeReadableTitle(node: MindNode | undefined): string {
  if (!node) return 'Ветвь';
  const trimmed = node.text.trim();
  if (trimmed) return trimmed;
  const summary = resolveContentDisplaySummary(
    getNodeContent(node),
    node.fallbackRepresentation,
  ).trim();
  return summary || 'Узел';
}

function resolveNodeHalfExtents(
  doc: MapDocument,
  node: MindNode,
): { rx: number; ry: number } {
  if (node.kind === 'central') {
    const dims = computeCentralDimensions(node);
    return { rx: dims.width / 2 + 13, ry: dims.height / 2 + 13 };
  }
  if (node.kind === 'box') {
    const dims = computeBoxDimensions(node, doc);
    return { rx: dims.width / 2 + 11, ry: dims.height / 2 + 11 };
  }
  return { rx: 46, ry: 26 };
}

/**
 * Мировая SVG-подложка:
 * 1) Мягкий радиальный ореол внимания под активными корнями фокуса (Spotlight Halo).
 * 2) Деликатное орбитальное кольцо вокруг узлов — Якорей намерения карты.
 */
export const AttentionSpotlightWorldUnderlay: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
}> = ({ doc, editor, isDark }) => {
  const state = useAttentionSoundscapeState();
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const anchorIds = getValidIntentionAnchorIds(doc);

  const focusRootIds = state.spotlightEnabled
    ? resolveFocusRootIds({
        doc,
        selectedNodeIds,
        viewMode: doc.settings.viewMode ?? 'organic',
        targetMode: state.spotlightTargetMode,
        anchorNodeIds: anchorIds,
      })
    : [];

  if (focusRootIds.length === 0 && anchorIds.length === 0) {
    return null;
  }

  const modeMeta = COGNITIVE_ATTENTION_MODES[state.activeMode];
  const optics = COGNITIVE_VISUAL_OPTICS[state.activeMode];
  const gradId = `attention-spotlight-halo-${doc.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const haloPeakOpacity = isDark ? optics.haloOpacity * 1.15 : optics.haloOpacity * 0.85;

  return (
    <g className="attention-spotlight-world-underlay" pointerEvents="none">
      {focusRootIds.length > 0 && (
        <defs>
          <radialGradient id={gradId} cx="50%" cy="50%" r="50%">
            <stop
              offset="0%"
              stopColor={modeMeta.accentColor}
              stopOpacity={haloPeakOpacity.toFixed(3)}
            />
            <stop
              offset="55%"
              stopColor={modeMeta.accentColor}
              stopOpacity={(haloPeakOpacity * 0.36).toFixed(3)}
            />
            <stop offset="100%" stopColor={modeMeta.accentColor} stopOpacity="0" />
          </radialGradient>
        </defs>
      )}

      {/* Мягкий органический ореол под корнями активного луча фокуса */}
      {focusRootIds.map((rootId) => {
        const node = doc.nodes[rootId];
        if (!node) return null;
        const { rx, ry } = resolveNodeHalfExtents(doc, node);
        const haloRx = Math.max(155, rx * 2.8);
        const haloRy = Math.max(115, ry * 2.8);
        return (
          <ellipse
            key={`spotlight-halo-${rootId}`}
            data-spotlight-halo={rootId}
            cx={node.geometry.x}
            cy={node.geometry.y}
            rx={haloRx}
            ry={haloRy}
            fill={`url(#${gradId})`}
            pointerEvents="none"
          />
        );
      })}

      {/* Биоморфное орбитальное кольцо Якоря намерения */}
      {anchorIds.map((anchorId) => {
        const node = doc.nodes[anchorId];
        if (!node) return null;
        const { rx, ry } = resolveNodeHalfExtents(doc, node);
        const cx = node.geometry.x;
        const cy = node.geometry.y;

        return (
          <g
            key={`intention-anchor-ring-${anchorId}`}
            data-intention-anchor-ring={anchorId}
            className="intention-anchor-ring"
            pointerEvents="none"
          >
            <rect
              x={cx - rx}
              y={cy - ry}
              width={rx * 2}
              height={ry * 2}
              rx={Math.min(ry, 28)}
              fill={modeMeta.accentColor}
              fillOpacity={isDark ? 0.08 : 0.05}
              stroke={modeMeta.accentColor}
              strokeWidth={1.85}
              strokeDasharray="10 6"
            />
            <circle
              cx={cx}
              cy={cy - ry}
              r={4.2}
              fill={modeMeta.accentColor}
              stroke={isDark ? '#0f172a' : '#ffffff'}
              strokeWidth={1.4}
            />
          </g>
        );
      })}
    </g>
  );
};

const TARGET_MODE_PILLS: Array<{ id: SpotlightTargetMode; label: string; hint: string }> = [
  {
    id: 'selection',
    label: 'Выбор',
    hint: 'Луч следует только за выделенной ветвью',
  },
  {
    id: 'hybrid',
    label: 'Якорь + выбор',
    hint: 'Удерживает в фокусе и Якорь намерения, и текущую выделенную ветвь',
  },
  {
    id: 'anchor',
    label: 'Якорь',
    hint: 'Жёстко удерживает луч только на закреплённом Якоре намерения',
  },
];

/**
 * Ненавязчивая плавающая HUD-капсула фокуса и якоря намерения под верхней шапкой.
 */
export const AttentionSpotlightHudOverlay: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
}> = ({ doc, editor, isDark }) => {
  const state = useAttentionSoundscapeState();
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const focusDoc = getAttentionFocusDocData(doc);
  const anchorIds = focusDoc.anchorNodeIds ?? [];

  if (!state.spotlightEnabled && anchorIds.length === 0 && !focusDoc.intentionNote) {
    return null;
  }

  const modeMeta = COGNITIVE_ATTENTION_MODES[state.activeMode];
  const optics = COGNITIVE_VISUAL_OPTICS[state.activeMode];
  const primaryAnchorNode = anchorIds[0] ? doc.nodes[anchorIds[0]] : undefined;
  const anchorSummary = focusDoc.intentionNote?.trim()
    ? focusDoc.intentionNote.trim()
    : primaryAnchorNode
      ? anchorIds.length > 1
        ? `${resolveNodeReadableTitle(primaryAnchorNode)} +${anchorIds.length - 1}`
        : resolveNodeReadableTitle(primaryAnchorNode)
      : null;

  const canPinSelection =
    selectedNodeIds.length > 0 &&
    !selectedNodeIds.every((id) => anchorIds.includes(id));

  return (
    <div
      className="floating-panel attention-spotlight-hud-pill"
      data-testid="attention-spotlight-hud"
      style={{
        position: 'absolute',
        top: 'var(--editor-hud-bottom, 64px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 19,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 8px',
        borderRadius: 999,
        maxWidth: 'calc(100% - 32px)',
        borderColor: state.spotlightEnabled ? `${modeMeta.accentColor}55` : undefined,
        background: isDark ? 'rgba(19, 26, 39, 0.9)' : 'rgba(255, 255, 255, 0.92)',
      }}
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          fontSize: 11.5,
          fontWeight: 650,
          color: state.spotlightEnabled ? modeMeta.accentColor : 'var(--text-secondary)',
          paddingLeft: 2,
          whiteSpace: 'nowrap',
        }}
        title={`${modeMeta.label} · ${optics.opticsSummary}`}
      >
        <SpotlightLensGlyph
          size={14}
          active={state.spotlightEnabled}
          accentColor={modeMeta.accentColor}
        />
        <span>{state.spotlightEnabled ? optics.opticsLabel : 'Намерение'}</span>
      </span>

      {anchorSummary && (
        <>
          <div className="toolbar-divider" style={{ height: 14 }} />
          <button
            type="button"
            className="popup-chip active"
            onClick={() => {
              if (primaryAnchorNode) {
                editor.selectNode(primaryAnchorNode.id);
                editor.centerOnWorldPoint({
                  x: primaryAnchorNode.geometry.x,
                  y: primaryAnchorNode.geometry.y,
                });
              }
            }}
            title="Перейти к Якорю намерения на холсте"
            style={{
              fontSize: 11,
              padding: '2px 8px',
              maxWidth: 210,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              borderColor: `${modeMeta.accentColor}66`,
            }}
          >
            <Target size={11} color={modeMeta.accentColor} />
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {anchorSummary}
            </span>
          </button>

          {anchorIds.length > 0 && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Снять якорь намерения"
              title="Снять закрепление Якоря намерения"
              onClick={() => clearIntentionAnchors(editor)}
              style={{ width: 20, height: 20, minWidth: 20, padding: 0 }}
            >
              <X size={11} />
            </button>
          )}
        </>
      )}

      {!anchorSummary && canPinSelection && (
        <button
          type="button"
          className="popup-chip"
          onClick={() => {
            setIntentionAnchorNodes(editor, selectedNodeIds);
            setAttentionSpotlightEnabled(true);
          }}
          title="Закрепить выбранную ветвь как Якорь намерения карты (⌥⇧F)"
          style={{ fontSize: 11, padding: '2px 8px' }}
        >
          <Target size={11} color={modeMeta.accentColor} />
          <span>Закрепить якорь</span>
        </button>
      )}

      {state.spotlightEnabled && anchorIds.length > 0 && (
        <>
          <div className="toolbar-divider" style={{ height: 14 }} />
          <div style={{ display: 'inline-flex', gap: 2 }}>
            {TARGET_MODE_PILLS.map((tm) => (
              <button
                key={tm.id}
                type="button"
                className={`popup-chip ${state.spotlightTargetMode === tm.id ? 'active' : ''}`}
                style={{ fontSize: 10.5, padding: '1px 6px' }}
                title={tm.hint}
                onClick={() => setSpotlightTargetMode(tm.id)}
              >
                {tm.label}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="toolbar-divider" style={{ height: 14 }} />

      <button
        type="button"
        className={`popup-chip ${state.spotlightEnabled ? 'active' : ''}`}
        aria-label={
          state.spotlightEnabled
            ? 'Выключить визуальный фокус Spotlight'
            : 'Включить визуальный фокус Spotlight'
        }
        title="Переключить визуальное приглушение периферии Spotlight (⌥F)"
        onClick={() => toggleAttentionSpotlight()}
        style={{ fontSize: 10.5, padding: '2px 7px' }}
      >
        {state.spotlightEnabled ? <EyeOff size={11} /> : <Eye size={11} />}
        <span>{state.spotlightEnabled ? 'Снять луч' : 'Луч'}</span>
      </button>
    </div>
  );
};

/**
 * Компактная полоса действий внимания внутри контекстного меню узла «•••» (`NodeContextPopup`).
 */
export const AttentionNodePopupStrip: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  node: MindNode;
  onClosePopup: () => void;
}> = ({ doc, editor, node, onClosePopup }) => {
  const state = useAttentionSoundscapeState();
  const isAnchored = isNodeIntentionAnchor(doc, node.id);
  const modeMeta = COGNITIVE_ATTENTION_MODES[state.activeMode];

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <button
        type="button"
        className={`popup-chip ${isAnchored ? 'active' : ''}`}
        style={{
          fontSize: 11.5,
          borderColor: isAnchored ? modeMeta.accentColor : undefined,
        }}
        onClick={() => {
          const added = toggleIntentionAnchorNodes(editor, [node.id]);
          if (added && !state.spotlightEnabled) {
            setAttentionSpotlightEnabled(true);
          }
          onClosePopup();
        }}
        title="Закрепить или снять эту ветвь как Якорь текущего намерения карты (⌥⇧F)"
      >
        <Target size={12} color={modeMeta.accentColor} />
        <span>{isAnchored ? 'Якорь намерения ✓' : 'Якорь намерения'}</span>
      </button>

      <button
        type="button"
        className={`popup-chip ${state.spotlightEnabled ? 'active' : ''}`}
        style={{ fontSize: 11.5 }}
        onClick={() => {
          editor.selectNode(node.id);
          setAttentionSpotlightEnabled(!state.spotlightEnabled);
          onClosePopup();
        }}
        title="Сфокусировать визуальный луч внимания на поддереве этого узла (⌥F)"
      >
        <SpotlightLensGlyph
          size={12}
          active={state.spotlightEnabled}
          accentColor={modeMeta.accentColor}
        />
        <span>{state.spotlightEnabled ? 'Снять луч' : 'В луч фокуса'}</span>
      </button>
    </div>
  );
};

/**
 * Секция инспектора свойств узла: управление Якорем намерения, формулировкой намерения карты и лучом Spotlight.
 */
export const AttentionNodeInspectorSection: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  node: MindNode;
  selectedNodeIds: string[];
}> = ({ doc, editor, isDark, node, selectedNodeIds }) => {
  const state = useAttentionSoundscapeState();
  const modeMeta = COGNITIVE_ATTENTION_MODES[state.activeMode];
  const optics = COGNITIVE_VISUAL_OPTICS[state.activeMode];
  const focusDoc = getAttentionFocusDocData(doc);
  const anchorIds = focusDoc.anchorNodeIds ?? [];

  const targetIds = selectedNodeIds.length > 0 ? selectedNodeIds : [node.id];
  const allAnchored = targetIds.every((id) => anchorIds.includes(id));

  return (
    <div
      className="field-group attention-inspector-section"
      style={{
        padding: '10px 11px',
        borderRadius: 10,
        border: '1px solid var(--border-subtle)',
        background: isDark
          ? `${modeMeta.accentColor}12`
          : `${modeMeta.accentColor}08`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          marginBottom: 7,
        }}
      >
        <span
          className="field-label"
          style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 5 }}
        >
          <SpotlightLensGlyph
            size={13}
            active={state.spotlightEnabled || anchorIds.length > 0}
            accentColor={modeMeta.accentColor}
          />
          <span>Фокус и намерение</span>
        </span>

        <span className="badge" style={{ fontSize: 10 }}>
          {modeMeta.shortLabel} · {optics.opticsLabel}
        </span>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 7 }}>
        <button
          type="button"
          className={`btn ${allAnchored ? 'btn-primary' : ''}`}
          style={{
            height: 29,
            fontSize: 11.5,
            flex: 1,
            padding: '0 8px',
          }}
          onClick={() => {
            const added = toggleIntentionAnchorNodes(editor, targetIds);
            if (added && !state.spotlightEnabled) {
              setAttentionSpotlightEnabled(true);
            }
          }}
          title="Закрепить узел как Якорь текущего намерения карты (⌥⇧F)"
        >
          <Target size={12} />
          <span>{allAnchored ? 'Якорь закреплён' : 'Сделать якорем'}</span>
        </button>

        <button
          type="button"
          className={`btn ${state.spotlightEnabled ? 'btn-primary' : ''}`}
          style={{
            height: 29,
            fontSize: 11.5,
            padding: '0 9px',
          }}
          onClick={() => toggleAttentionSpotlight()}
          title="Приглушить периферийные ветви холста (⌥F)"
        >
          <Crosshair size={12} />
          <span>{state.spotlightEnabled ? 'Луч: Вкл' : 'Луч (⌥F)'}</span>
        </button>
      </div>

      <input
        type="text"
        aria-label="Формулировка текущего намерения карты"
        placeholder="Намерение или фокус-вопрос карты…"
        value={focusDoc.intentionNote ?? ''}
        onChange={(e) => setMapIntentionNote(editor, e.target.value)}
        style={{
          width: '100%',
          height: 29,
          fontSize: 11.5,
          padding: '0 9px',
          borderRadius: 7,
          border: '1px solid var(--border-subtle)',
          background: 'var(--surface-input)',
          color: 'var(--text-primary)',
        }}
      />

      {anchorIds.length > 0 && (
        <div
          style={{
            marginTop: 5,
            fontSize: 10.5,
            color: 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Sparkles size={10} color={modeMeta.accentColor} />
            <span>Якорей на карте: {anchorIds.length}</span>
          </span>
          <button
            type="button"
            className="popup-chip"
            style={{ fontSize: 10, padding: '1px 6px' }}
            onClick={() => clearIntentionAnchors(editor)}
          >
            Очистить
          </button>
        </div>
      )}
    </div>
  );
};
