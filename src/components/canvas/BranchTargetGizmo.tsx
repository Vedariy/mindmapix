import React, { useEffect, useRef, useState } from 'react';
import {
  type GizmoIntentDescriptor,
  type GizmoVisualTone,
  type NodeGizmoOrbContext,
  type NodeGizmoRendererProps,
  type PositionedGizmoOrb,
  computeGizmoLocalBasis,
} from '../../core/gizmo';
import { useRegisteredNodeGizmoRenderers } from '../../core/plugins/registry';

export { computeGizmoLocalBasis };

interface ToneVisualSpec {
  fill: string;
  stroke: string;
  activeStroke?: string;
  halo: string;
}

const TONE_SPECS: Record<GizmoVisualTone, ToneVisualSpec> = {
  blue: {
    fill: 'url(#bt-blue-grad)',
    stroke: '#e0f2fe',
    activeStroke: '#7dd3fc',
    halo: 'rgba(56, 189, 248, 0.36)',
  },
  grey: {
    fill: 'url(#bt-grey-grad)',
    stroke: '#e2e8f0',
    activeStroke: '#fde047',
    halo: 'rgba(250, 204, 21, 0.48)',
  },
  red: {
    fill: 'url(#bt-red-grad)',
    stroke: '#ffe4e6',
    halo: 'rgba(251, 113, 133, 0.36)',
  },
  yellow: {
    fill: 'url(#bt-yellow-grad)',
    stroke: '#fef9c3',
    halo: 'rgba(250, 204, 21, 0.4)',
  },
  teal: {
    fill: 'url(#bt-teal-grad)',
    stroke: '#ccfbf1',
    activeStroke: '#5eead4',
    halo: 'rgba(20, 184, 166, 0.38)',
  },
  amber: {
    fill: 'url(#bt-amber-grad)',
    stroke: '#fef3c7',
    activeStroke: '#fde047',
    halo: 'rgba(245, 158, 11, 0.38)',
  },
  violet: {
    fill: 'url(#bt-violet-grad)',
    stroke: '#ede9fe',
    activeStroke: '#c4b5fd',
    halo: 'rgba(139, 92, 246, 0.36)',
  },
  emerald: {
    fill: 'url(#bt-emerald-grad)',
    stroke: '#d1fae5',
    activeStroke: '#6ee7b7',
    halo: 'rgba(16, 185, 129, 0.36)',
  },
  slate: {
    fill: '#64748b',
    stroke: '#e2e8f0',
    halo: 'rgba(148, 163, 184, 0.28)',
  },
};

function renderBuiltinCoreGlyph(
  intent: GizmoIntentDescriptor,
  ctx: NodeGizmoOrbContext,
): React.ReactNode {
  switch (intent.id) {
    case 'core:menu':
      return (
        <g pointerEvents="none">
          <circle cx={-4.4} cy={0} r={1.5} fill="#ffffff" />
          <circle cx={0} cy={0} r={1.5} fill="#ffffff" />
          <circle cx={4.4} cy={0} r={1.5} fill="#ffffff" />
        </g>
      );

    case 'core:move':
      if (intent.disabled) {
        return (
          <g pointerEvents="none">
            <rect x={-4.5} y={-0.5} width={9} height={6.5} rx={1.6} fill="#ffffff" />
            <path
              d="M -2.8 -0.5 V -3 A 2.8 2.8 0 0 1 2.8 -3 V -0.5"
              fill="none"
              stroke="#ffffff"
              strokeWidth={1.7}
              strokeLinecap="round"
            />
          </g>
        );
      }
      return (
        <path
          d="M -6.5 0 L 6.5 0 M 0 -6.5 L 0 6.5 M -4.2 -2.3 L -6.8 0 L -4.2 2.3 M 4.2 -2.3 L 6.8 0 L 4.2 2.3 M -2.3 -4.2 L 0 -6.8 L 2.3 -4.2 M -2.3 4.2 L 0 6.8 L 2.3 4.2"
          stroke="#ffffff"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          pointerEvents="none"
        />
      );

    case 'core:add-organic':
      return (
        <g pointerEvents="none">
          <path
            d="M -7 7 C -3 6, -1 1, 6 -2 C 1 -1, -2 1, -8 3 Z"
            fill="#ffffff"
          />
          <path
            d="M 0 -6.8 L 0 -2.2 M -2.3 -4.5 L 2.3 -4.5"
            stroke="#7f1d1d"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </g>
      );

    case 'core:add-box':
      return (
        <g pointerEvents="none">
          <rect
            x={-6.5}
            y={-6}
            width={11}
            height={7}
            rx={1.8}
            fill="none"
            stroke="#ffffff"
            strokeWidth={1.7}
          />
          <path
            d="M 4.5 1 C 5.5 4, 7 5.5, 8.5 6"
            stroke="#ffffff"
            strokeWidth={1.7}
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M -2 3.2 L -2 7.4 M -4.1 5.3 L 0.1 5.3"
            stroke="#92400e"
            strokeWidth={1.5}
            strokeLinecap="round"
          />
        </g>
      );

    case 'core:fold':
      return (
        <path
          d="M -4.2 0 L 4.2 0"
          stroke="#0f172a"
          strokeWidth={2.1}
          strokeLinecap="round"
          pointerEvents="none"
        />
      );

    default:
      return intent.renderGlyph?.(ctx) ?? null;
  }
}

const ClassicOrbItem: React.FC<{
  orb: PositionedGizmoOrb;
  ctx: NodeGizmoOrbContext;
}> = ({ orb, ctx }) => {
  const [hovered, setHovered] = useState(false);
  const { intent } = orb;

  const dataAttrProps: Record<string, string> = {
    'data-gizmo-slot': orb.resolvedSlot,
    ...(intent.dataAttributes ?? {}),
  };
  if (!dataAttrProps['data-gizmo-orb']) {
    dataAttrProps['data-gizmo-orb'] = intent.id;
  }

  // Обратная совместимость для плагинов с полным кастомным SVG-виджетом сферы
  if (intent.renderCustomOrb) {
    return (
      <g
        className={`bt-orb ${intent.className ?? ''}`.trim()}
        {...dataAttrProps}
        transform={`translate(${orb.x.toFixed(2)}, ${orb.y.toFixed(2)})`}
      >
        {intent.renderCustomOrb(ctx)}
      </g>
    );
  }

  const toneSpec = TONE_SPECS[intent.tone] ?? TONE_SPECS.teal;
  const isCollapsedFoldPill =
    intent.id === 'core:fold' && Boolean(intent.active && intent.badgeText);
  const showHalo = Boolean(hovered || intent.highlighted);
  const haloColor =
    intent.id === 'core:fold' ? 'rgba(56, 189, 248, 0.34)' : toneSpec.halo;

  return (
    <g
      className={`bt-orb ${intent.className ?? ''}`.trim()}
      {...dataAttrProps}
      transform={`translate(${orb.x.toFixed(2)}, ${orb.y.toFixed(2)})`}
      style={{
        cursor: intent.cursor ?? (intent.disabled ? 'not-allowed' : 'pointer'),
        opacity: intent.disabled ? 0.65 : 1,
      }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (intent.onPointerDown) {
          intent.onPointerDown(ctx, e);
        }
      }}
      onClick={(e) => {
        e.stopPropagation();
        // Для чисто кликовых/переключаемых сфер вызываем onExecute на click
        if (!intent.onPointerDown && intent.onExecute && !intent.disabled) {
          intent.onExecute(ctx, {
            shiftKey: e.shiftKey,
            altKey: e.altKey,
            metaKey: e.metaKey,
            ctrlKey: e.ctrlKey,
          });
        }
      }}
      onDoubleClick={(e) => {
        if (!intent.onDoubleClick) return;
        e.stopPropagation();
        intent.onDoubleClick(ctx, e);
      }}
    >
      {showHalo && (
        <circle cx={0} cy={0} r={orb.radius + 5.2} fill={haloColor} />
      )}

      {isCollapsedFoldPill ? (
        <>
          <rect
            x={(intent.badgeText?.length ?? 2) >= 3 ? -15 : -12.5}
            y={-9.5}
            width={(intent.badgeText?.length ?? 2) >= 3 ? 30 : 25}
            height={19}
            rx={9.5}
            fill="#0284c7"
            stroke="#e0f2fe"
            strokeWidth={1.6}
          />
          <text
            x={0}
            y={3.6}
            textAnchor="middle"
            fontFamily="Inter, sans-serif"
            fontSize={9.5}
            fontWeight={800}
            fill="#ffffff"
            pointerEvents="none"
          >
            {intent.badgeText}
          </text>
        </>
      ) : (
        <>
          <circle
            cx={0}
            cy={0}
            r={orb.radius}
            fill={toneSpec.fill}
            stroke={
              intent.active && toneSpec.activeStroke
                ? toneSpec.activeStroke
                : toneSpec.stroke
            }
            strokeWidth={intent.id === 'core:move' ? 1.8 : 1.65}
          />
          {renderBuiltinCoreGlyph(intent, ctx)}
        </>
      )}

      {/* Компактный бейдж переполнения (+k) на кнопке меню «•••» при >2 плагинных сценариях */}
      {intent.id === 'core:menu' && intent.badgeText && (
        <g transform="translate(8.8, -8.2)" pointerEvents="none">
          <rect
            x={-7.5}
            y={-5.8}
            width={15}
            height={11.6}
            rx={5.8}
            fill="#0891b2"
            stroke="#e0f2fe"
            strokeWidth={1.1}
          />
          <text
            x={0}
            y={2.8}
            textAnchor="middle"
            fontFamily="Inter, sans-serif"
            fontSize={7.6}
            fontWeight={800}
            fill="#ffffff"
          >
            {intent.badgeText}
          </text>
        </g>
      )}

      {/* Индикаторная точка активного состояния на декларативных плагинных сферах */}
      {!intent.reservedCore &&
        intent.id !== 'core:add-organic' &&
        intent.id !== 'core:add-box' &&
        intent.active && (
          <circle
            cx={7.8}
            cy={-7.8}
            r={2.5}
            fill="#22d3ee"
            stroke="#0f172a"
            strokeWidth={0.9}
            pointerEvents="none"
          />
        )}

      <title>{intent.tooltip}</title>
    </g>
  );
};

/**
 * Базовый фирменный UI/UX-рендерер пульта MindMapix («созвездие цветных сфер»).
 * Работает исключительно от готовой модели `ResolvedNodeGizmoModel`, не содержа захардкоженной бизнес-логики.
 */
export const ClassicMindMapixGizmoRenderer: React.FC<NodeGizmoRendererProps> = ({
  model,
  onHoverChange,
}) => {
  const isPointerInsideRef = useRef(false);
  const onHoverChangeRef = useRef(onHoverChange);
  onHoverChangeRef.current = onHoverChange;

  useEffect(() => {
    return () => {
      if (isPointerInsideRef.current) {
        isPointerInsideRef.current = false;
        onHoverChangeRef.current?.(false);
      }
    };
  }, []);

  const { hoverBridgeRect } = model;

  return (
    <g
      className="branch-target-gizmo"
      data-gizmo-node-id={model.nodeId}
      data-gizmo-profile={model.profile}
      data-gizmo-renderer="classic-mindmapix"
      transform={`translate(${model.hubWorld.x}, ${model.hubWorld.y}) scale(${model.invScale})`}
      onPointerEnter={() => {
        isPointerInsideRef.current = true;
        onHoverChange?.(true);
      }}
      onPointerLeave={() => {
        isPointerInsideRef.current = false;
        onHoverChange?.(false);
      }}
    >
      {/* Прозрачная подушка-мостик между узлом и всеми видимыми сферами пульта */}
      <rect
        data-gizmo-hover-bridge="true"
        x={hoverBridgeRect.x}
        y={hoverBridgeRect.y}
        width={hoverBridgeRect.width}
        height={hoverBridgeRect.height}
        rx={hoverBridgeRect.rx}
        fill="transparent"
      />

      <defs>
        <linearGradient id="bt-blue-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
        <linearGradient id="bt-grey-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#cbd5e1" />
          <stop offset="100%" stopColor="#94a3b8" />
        </linearGradient>
        <linearGradient id="bt-red-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fb7185" />
          <stop offset="35%" stopColor="#f97316" />
          <stop offset="100%" stopColor="#dc2626" />
        </linearGradient>
        <linearGradient id="bt-yellow-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <linearGradient id="bt-teal-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#14b8a6" />
          <stop offset="48%" stopColor="#0e7490" />
          <stop offset="100%" stopColor="#155e75" />
        </linearGradient>
        <linearGradient id="bt-amber-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
        <linearGradient id="bt-violet-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a78bfa" />
          <stop offset="100%" stopColor="#6d28d9" />
        </linearGradient>
        <linearGradient id="bt-emerald-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>

      {model.visibleOrbs.map((orb) => (
        <ClassicOrbItem key={orb.intent.id} orb={orb} ctx={model.context} />
      ))}
    </g>
  );
};

/**
 * Контекстно-адаптивный пульт узла: делегирует отрисовку активному плагину-рендереру (`NodeGizmoRendererContribution`),
 * а при его отсутствии использует фирменный рендерер ядра `ClassicMindMapixGizmoRenderer`.
 */
export const BranchTargetGizmo: React.FC<NodeGizmoRendererProps> = ({
  model,
  onHoverChange,
}) => {
  const customRenderers = useRegisteredNodeGizmoRenderers();
  const activeCustomRenderer = customRenderers.find(
    (renderer) => !renderer.canRender || renderer.canRender(model),
  );

  if (activeCustomRenderer) {
    return <>{activeCustomRenderer.renderGizmo({ model, onHoverChange })}</>;
  }

  return <ClassicMindMapixGizmoRenderer model={model} onHoverChange={onHoverChange} />;
};
