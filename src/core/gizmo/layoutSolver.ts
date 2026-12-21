// SPDX-License-Identifier: MIT

import {
  isCentralRootNode,
  isFramelessPresentationNode,
  isFreeRootNode,
} from '../model/document';
import type { MapDocument, MindNode, Point } from '../model/types';
import type { NodeGizmoContribution } from '../plugins/types';
import type { EditorController } from '../store/editorStore';
import type {
  CoreGizmoActionHandlers,
  CoreGizmoIntentId,
  GizmoAdaptivePluginSlot,
  GizmoIntentDescriptor,
  GizmoSemanticSlot,
  NodeGizmoOrbContext,
  NodeGizmoOrbLocalOffset,
  NodeInteractionProfile,
  PositionedGizmoOrb,
  ResolvedNodeGizmoModel,
} from './types';

/**
 * Максимальное число дополнительных плагинных сфер, отображаемых непосредственно на пульте узла
 * вокруг базовых кнопок ядра. Все остальные применимые действия плагинов автоматически попадают
 * в `overflowIntents` (верхняя быстрая полоса контекстного меню «•••») без визуального зашумления холста.
 */
export const DEFAULT_MAX_VISIBLE_PLUGIN_ORBS = 2;

/** Границы пульта с учётом масштаба кнопок в локальных пикселях холста. */
export function getGizmoScreenBounds(model: ResolvedNodeGizmoModel) {
  const { doc, hubWorld, hoverBridgeRect: bridge, invScale, zoom } = model;
  const scale = invScale * zoom;
  const left = hubWorld.x * zoom + doc.viewport.x + bridge.x * scale;
  const top = hubWorld.y * zoom + doc.viewport.y + bridge.y * scale;
  return { left, top, right: left + bridge.width * scale, bottom: top + bridge.height * scale };
}

const RESERVED_CORE_INTENT_IDS = new Set<string>([
  'core:menu',
  'core:move',
  'core:add-organic',
  'core:add-box',
  'core:fold',
]);

const RESERVED_CORE_SLOTS = new Set<GizmoSemanticSlot>([
  'hub',
  'flank-menu',
  'flank-fold',
  'outward-primary',
  'outward-secondary',
]);

const ADAPTIVE_PLUGIN_SLOTS_ORDER: readonly GizmoAdaptivePluginSlot[] = [
  'inner-upper',
  'inner-lower',
  'outward-aux',
];

const CANONICAL_SLOT_OFFSETS: Record<GizmoSemanticSlot, NodeGizmoOrbLocalOffset> = {
  hub: { along: 0, perp: 0 },
  'flank-menu': { along: 0, perp: 24.5 },
  'flank-fold': { along: 0, perp: -24.5 },
  'outward-primary': { along: 22, perp: 10.5 },
  'outward-secondary': { along: 22, perp: -13.5 },
  'inner-upper': { along: -20.5, perp: 14.5 },
  'inner-lower': { along: -20.5, perp: -14.5 },
  'outward-aux': { along: 41.5, perp: -1.5 },
};

export function computeGizmoLocalBasis(
  direction: 1 | -1,
  growthAngleRad?: number,
): {
  ux: number;
  uy: number;
  px: number;
  py: number;
} {
  const angle =
    typeof growthAngleRad === 'number' && Number.isFinite(growthAngleRad)
      ? growthAngleRad
      : direction === 1
        ? 0
        : Math.PI;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const px = direction * Math.sin(angle);
  const py = -direction * Math.cos(angle);
  return { ux, uy, px, py };
}

export function resolveNodeInteractionProfile(
  doc: MapDocument,
  node: MindNode,
): NodeInteractionProfile {
  if (node.kind === 'central' || isCentralRootNode(doc, node.id)) {
    return 'classic-central';
  }
  if (!isFreeRootNode(doc, node.id)) {
    return 'classic-branch';
  }
  if (node.presentation === 'sticky-note') {
    return 'free-note';
  }
  if (isFramelessPresentationNode(node)) {
    return 'free-media';
  }
  return 'free-box';
}

export function isClassicMindMapProfile(profile: NodeInteractionProfile): boolean {
  return profile === 'classic-central' || profile === 'classic-branch';
}

export function isReservedCoreGizmoIntentId(id: string): id is CoreGizmoIntentId {
  return RESERVED_CORE_INTENT_IDS.has(id);
}

/**
 * Формирует защищённый набор базовых сценариев ядра MindMapix для данного узла и профиля.
 * При `node.locked === true` скрывает сферы создания дочерних веток (`+`), оставляя индикатор замка, меню `•••` и сворачивание.
 */
export function buildCoreGizmoIntents(params: {
  node: MindNode;
  profile: NodeInteractionProfile;
  handlers: CoreGizmoActionHandlers;
}): GizmoIntentDescriptor[] {
  const { node, profile, handlers } = params;
  const locked = Boolean(node.locked);
  const hasChildren = node.childrenIds.length > 0;
  const intents: GizmoIntentDescriptor[] = [];

  // 1. Меню дополнительных инструментов узла «•••»
  intents.push({
    id: 'core:menu',
    reservedCore: true,
    label: 'Инструменты узла (•••)',
    tooltip: 'Дополнительные инструменты узла (•••)',
    interactionKind: 'toggle',
    preferredSlot: 'flank-menu',
    priority: 1000,
    tone: 'grey',
    cursor: 'pointer',
    radius: 10.5,
    hitRadius: 14.5,
    className: 'bt-orb-menu',
    highlighted: handlers.popupOpen,
    active: handlers.popupOpen,
    onExecute: () => handlers.onTogglePopup(),
  });

  // 2. Главный хаб перемещения / перелинковки (или индикатор блокировки Lock)
  intents.push({
    id: 'core:move',
    reservedCore: true,
    label: locked ? 'Узел заблокирован' : 'Переместить узел',
    tooltip: locked
      ? 'Узел заблокирован от изменений (Alt+L для разблокировки)'
      : profile === 'free-note'
        ? 'Потяните для перемещения заметки (наведите на ветку — прикрепить, с Shift — клонировать)'
        : 'Потяните для перемещения ветки (с Alt — сменить родителя или вынести крайний лист в заметку)',
    interactionKind: 'drag',
    preferredSlot: 'hub',
    priority: 1000,
    tone: locked ? 'slate' : 'blue',
    cursor: locked ? 'not-allowed' : 'move',
    radius: 12,
    hitRadius: 16,
    className: 'bt-orb-move',
    disabled: locked,
    onPointerDown: (_ctx, e) => {
      if (!locked) {
        handlers.onStartMoveNode(e);
      }
    },
  });

  // 3 & 4. Создание / вытягивание органической ветки и ветки-блока (скрываются на заблокированном узле)
  if (!locked) {
    const reserveGrowth = isClassicMindMapProfile(profile);
    intents.push({
      id: 'core:add-organic',
      reservedCore: reserveGrowth,
      label: 'Добавить органическую ветку',
      tooltip: 'Кликните или потяните, чтобы добавить органическую ветку',
      shortcut: 'Tab',
      interactionKind: 'click-and-drag',
      preferredSlot: 'outward-primary',
      priority: 950,
      tone: 'red',
      cursor: 'crosshair',
      radius: 11.5,
      hitRadius: 16,
      className: 'bt-orb-organic',
      onPointerDown: (_ctx, e) => handlers.onStartCreateDrag('organic', e),
    });

    intents.push({
      id: 'core:add-box',
      reservedCore: reserveGrowth,
      label: 'Добавить ветку-блок (Box)',
      tooltip: 'Кликните или потяните, чтобы добавить ветку-блок (Box)',
      interactionKind: 'click-and-drag',
      preferredSlot: 'outward-secondary',
      priority: 940,
      tone: 'yellow',
      cursor: 'crosshair',
      radius: 11.5,
      hitRadius: 16,
      className: 'bt-orb-box',
      onPointerDown: (_ctx, e) => handlers.onStartCreateDrag('box', e),
    });
  }

  // 5. Сворачивание и разворачивание поддерева «− / +N»
  if (hasChildren && handlers.onToggleFold) {
    intents.push({
      id: 'core:fold',
      reservedCore: true,
      label: node.collapsed
        ? `Развернуть (+${handlers.hiddenCount})`
        : 'Свернуть поддерево',
      tooltip: node.collapsed
        ? `Развернуть поддерево (+${handlers.hiddenCount}) · ⌘/ (Alt+Клик — развернуть все вложенные ветви)`
        : 'Свернуть поддерево (⌘/) · Alt+Клик — рекурсивно свернуть все вложенные ветви',
      shortcut: '⌘/',
      interactionKind: 'toggle',
      preferredSlot: 'flank-fold',
      priority: 980,
      tone: node.collapsed ? 'blue' : 'grey',
      cursor: 'pointer',
      radius: 10.5,
      hitRadius: 14.5,
      className: 'bt-orb-fold',
      dataAttributes: { 'data-gizmo-fold-orb': 'true' },
      active: node.collapsed,
      badgeText: node.collapsed ? `+${handlers.hiddenCount}` : undefined,
      onExecute: (_ctx, mods) => handlers.onToggleFold?.(mods.altKey),
    });
  }

  return intents;
}

function normalizePluginSlot(requested?: GizmoSemanticSlot): GizmoAdaptivePluginSlot {
  if (
    requested === 'inner-upper' ||
    requested === 'inner-lower' ||
    requested === 'outward-aux'
  ) {
    return requested;
  }
  return 'inner-upper';
}

export interface ResolveAdaptiveNodeGizmoParams {
  doc: MapDocument;
  node: MindNode;
  editor: EditorController;
  isDark: boolean;
  anchor: Point;
  direction: 1 | -1;
  growthAngleRad: number;
  zoom: number;
  controlScale: number;
  handlers: CoreGizmoActionHandlers;
  pluginContributions: readonly NodeGizmoContribution[];
  maxVisiblePluginOrbs?: number;
  clientToWorld: (clientX: number, clientY: number) => Point;
  closePopup: () => void;
  onOpenAttachedFiles?: NodeGizmoOrbContext['onOpenAttachedFiles'];
  onOpenInspectorTab?: NodeGizmoOrbContext['onOpenInspectorTab'];
}

/**
 * Центральный контекстно-адаптивный солвер пульта узла:
 * 1. Определяет `NodeInteractionProfile` узла и гарантирует неприкосновенность базовых сценариев ядра (`reservedCore`).
 * 2. Собирает применимые декларативные сценарии плагинов (`NodeGizmoContribution`).
 * 3. Распределяет плагинные сценарии по семантическим слотам в рамках бюджета внимания (`maxVisiblePluginOrbs`),
 *    исключая наложение сфер друг на друга, а избыточные действия направляет в `overflowIntents` меню «•••».
 * 4. Вычисляет координаты в повёрнутом 2D-базисе `(u, p)` и единый прямоугольник `hoverBridgeRect`.
 */
export function resolveAdaptiveNodeGizmoModel(
  params: ResolveAdaptiveNodeGizmoParams,
): ResolvedNodeGizmoModel {
  const {
    doc,
    node,
    editor,
    isDark,
    anchor,
    direction,
    growthAngleRad,
    zoom,
    controlScale,
    handlers,
    pluginContributions,
    maxVisiblePluginOrbs = DEFAULT_MAX_VISIBLE_PLUGIN_ORBS,
    clientToWorld,
    closePopup,
    onOpenAttachedFiles,
    onOpenInspectorTab,
  } = params;

  const profile = resolveNodeInteractionProfile(doc, node);
  const isClassicProfile = isClassicMindMapProfile(profile);
  const lowZoomDamp =
    zoom < 0.65 ? Math.max(0.72, 0.72 + ((Math.max(0.25, zoom) - 0.25) / 0.4) * 0.28) : 1;
  const invScale = (1 / Math.max(0.2, zoom)) * controlScale * lowZoomDamp;
  const basis = computeGizmoLocalBasis(direction, growthAngleRad);
  const hubWorld: Point = {
    x: anchor.x + basis.ux * 6 * invScale,
    y: anchor.y + basis.uy * 6 * invScale,
  };

  const context: NodeGizmoOrbContext = {
    doc,
    editor,
    isDark,
    node,
    profile,
    anchor,
    hubWorld,
    direction,
    growthAngleRad,
    zoom,
    controlScale,
    clientToWorld,
    closePopup,
    onOpenAttachedFiles,
    onOpenInspectorTab,
  };

  const coreIntents = buildCoreGizmoIntents({ node, profile, handlers });

  // Собираем применимые интенты плагинов с жёсткой защитой базовых сценариев ядра
  const rawPluginIntents: Array<{ intent: GizmoIntentDescriptor; order: number }> = [];
  pluginContributions.forEach((contribution, idx) => {
    if (!contribution.isApplicable({ doc, node, profile })) {
      return;
    }

    // Броня на идентификаторы ядра: плагин не может подменить 'core:*'
    const safeId = isReservedCoreGizmoIntentId(contribution.id)
      ? `plugin:${contribution.id}`
      : contribution.id;

    let resolved: GizmoIntentDescriptor | null = null;
    if (contribution.resolveIntent) {
      const decl = contribution.resolveIntent(context);
      if (!decl) return;
      const safeSlot = RESERVED_CORE_SLOTS.has(decl.preferredSlot)
        ? normalizePluginSlot(undefined)
        : decl.preferredSlot;
      resolved = {
        ...decl,
        id: safeId,
        reservedCore: false,
        preferredSlot: safeSlot,
        priority: decl.priority ?? contribution.priority ?? 0,
        hitRadius: decl.hitRadius ?? contribution.hitRadius ?? 14,
        className: decl.className ?? `bt-orb-plugin bt-orb-plugin-${safeId}`,
        dataAttributes: {
          'data-gizmo-orb': safeId,
          'data-gizmo-plugin-orb': safeId,
          ...(decl.dataAttributes ?? {}),
        },
      };
    } else if (contribution.renderOrb) {
      const customOff = contribution.resolveLocalOffset?.(context);
      resolved = {
        id: safeId,
        reservedCore: false,
        label: contribution.label ?? safeId,
        tooltip: contribution.label ?? safeId,
        interactionKind: 'click-and-drag',
        preferredSlot: normalizePluginSlot(contribution.preferredSlot),
        priority: contribution.priority ?? 0,
        tone: 'teal',
        radius: 10.8,
        hitRadius: contribution.hitRadius ?? 14,
        className: `bt-orb-plugin bt-orb-plugin-${safeId}`,
        dataAttributes: {
          'data-gizmo-plugin-orb': safeId,
        },
        explicitOffset: customOff,
        onExecute: contribution.onExecute,
        renderCustomOrb: contribution.renderOrb,
      };
    }

    if (resolved) {
      rawPluginIntents.push({ intent: resolved, order: idx });
    }
  });

  rawPluginIntents.sort((a, b) => {
    const dp = b.intent.priority - a.intent.priority;
    return dp !== 0 ? dp : a.order - b.order;
  });

  const budget = Math.max(0, Math.min(ADAPTIVE_PLUGIN_SLOTS_ORDER.length, maxVisiblePluginOrbs));
  const occupiedSlots = new Set<GizmoSemanticSlot>(coreIntents.map((ci) => ci.preferredSlot));
  const allocatedPluginIntents: Array<{
    intent: GizmoIntentDescriptor;
    slot: GizmoSemanticSlot;
  }> = [];
  const overflowIntents: GizmoIntentDescriptor[] = [];

  for (const entry of rawPluginIntents) {
    if (allocatedPluginIntents.length >= budget) {
      overflowIntents.push(entry.intent);
      continue;
    }

    const desired = normalizePluginSlot(entry.intent.preferredSlot);
    let chosenSlot: GizmoAdaptivePluginSlot | null = null;
    if (!occupiedSlots.has(desired)) {
      chosenSlot = desired;
    } else {
      for (const fallbackSlot of ADAPTIVE_PLUGIN_SLOTS_ORDER) {
        if (!occupiedSlots.has(fallbackSlot)) {
          chosenSlot = fallbackSlot;
          break;
        }
      }
    }

    if (chosenSlot) {
      occupiedSlots.add(chosenSlot);
      allocatedPluginIntents.push({ intent: entry.intent, slot: chosenSlot });
    } else {
      overflowIntents.push(entry.intent);
    }
  }

  // Если часть действий перетекла в меню «•••», помечаем кнопку меню компактным счётчиком +k
  if (overflowIntents.length > 0) {
    const menuIntent = coreIntents.find((ci) => ci.id === 'core:menu');
    if (menuIntent) {
      menuIntent.badgeText = `+${overflowIntents.length}`;
      menuIntent.tooltip = `Дополнительные инструменты узла (•••) · ещё +${overflowIntents.length} контекстных действий`;
    }
  }

  const toLocal = (along: number, perp: number): Point => ({
    x: along * basis.ux + perp * basis.px,
    y: along * basis.uy + perp * basis.py,
  });

  const positionOrb = (
    intent: GizmoIntentDescriptor,
    slot: GizmoSemanticSlot,
  ): PositionedGizmoOrb => {
    const off = intent.explicitOffset ?? CANONICAL_SLOT_OFFSETS[slot];
    const pt = toLocal(off.along, off.perp);
    const radius = intent.radius ?? 10.8;
    const hitRadius = intent.hitRadius ?? Math.max(14, radius + 3.5);
    return {
      intent,
      resolvedSlot: slot,
      along: off.along,
      perp: off.perp,
      x: pt.x,
      y: pt.y,
      radius,
      hitRadius,
    };
  };

  const visibleOrbs: PositionedGizmoOrb[] = [
    ...coreIntents.map((ci) => positionOrb(ci, ci.preferredSlot)),
    ...allocatedPluginIntents.map((pi) => positionOrb(pi.intent, pi.slot)),
  ];

  const inwardAnchorPad = toLocal(-14, 0);
  const bridgePoints: Array<{ x: number; y: number; r: number }> = [
    { x: inwardAnchorPad.x, y: inwardAnchorPad.y, r: 8 },
    ...visibleOrbs.map((orb) => ({
      x: orb.x,
      y: orb.y,
      r: orb.hitRadius + 2.5,
    })),
  ];

  const minBX = Math.min(...bridgePoints.map((p) => p.x - p.r));
  const maxBX = Math.max(...bridgePoints.map((p) => p.x + p.r));
  const minBY = Math.min(...bridgePoints.map((p) => p.y - p.r));
  const maxBY = Math.max(...bridgePoints.map((p) => p.y + p.r));

  return {
    nodeId: node.id,
    node,
    doc,
    editor,
    profile,
    isClassicProfile,
    anchor,
    hubWorld,
    invScale,
    zoom,
    controlScale,
    direction,
    growthAngleRad,
    basis,
    visibleOrbs,
    overflowIntents,
    hoverBridgeRect: {
      x: minBX,
      y: minBY,
      width: Math.max(40, maxBX - minBX),
      height: Math.max(40, maxBY - minBY),
      rx: 22,
    },
    context,
  };
}
