// SPDX-License-Identifier: MIT

import type React from 'react';
import type { MapDocument, MindNode, Point } from '../model/types';
import type { EditorController } from '../store/editorStore';
import type { PluginEditorContext } from '../plugins/types';

/**
 * Контекстный профиль узла на холсте:
 * - `'classic-central'` и `'classic-branch'` — классические узлы дерева интеллект-карты (защищены контрактом базовых сценариев MindMapix);
 * - `'free-note'`, `'free-media'`, `'free-box'` — свободные объекты на холсте вне дерева.
 */
export type NodeInteractionProfile =
  | 'classic-central'
  | 'classic-branch'
  | 'free-note'
  | 'free-media'
  | 'free-box';

/**
 * Зарезервированные идентификаторы базовых сценариев ядра MindMapix.
 */
export type CoreGizmoIntentId =
  | 'core:menu'
  | 'core:move'
  | 'core:add-organic'
  | 'core:add-box'
  | 'core:fold';

/**
 * Семантические слоты размещения сфер вокруг узла в локальном 2D-базисе (along, perp):
 * - Базовые слоты ядра: `'hub'`, `'flank-menu'`, `'flank-fold'`, `'outward-primary'`, `'outward-secondary'`
 * - Адаптивные слоты расширений: `'inner-upper'`, `'inner-lower'`, `'outward-aux'`
 */
export type GizmoSemanticSlot =
  | 'hub'
  | 'flank-menu'
  | 'flank-fold'
  | 'outward-primary'
  | 'outward-secondary'
  | 'inner-upper'
  | 'inner-lower'
  | 'outward-aux';

export type GizmoAdaptivePluginSlot = 'inner-upper' | 'inner-lower' | 'outward-aux';

export type GizmoVisualTone =
  | 'blue'
  | 'grey'
  | 'red'
  | 'yellow'
  | 'teal'
  | 'amber'
  | 'violet'
  | 'emerald'
  | 'slate';

export type GizmoInteractionKind = 'click' | 'drag' | 'click-and-drag' | 'toggle';

export interface GizmoClickModifiers {
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

export interface NodeGizmoOrbLocalOffset {
  /** Смещение вдоль вектора роста кроны узла (+ наружу к новым веткам, − внутрь к входящему стеблю) */
  along: number;
  /** Перпендикулярное смещение (+ в сторону кнопки «•••» / вверх в покое, − в сторону кнопки «− / +N») */
  perp: number;
}

export interface NodeGizmoOrbContext extends PluginEditorContext {
  node: MindNode;
  profile: NodeInteractionProfile;
  /** Мировая точка привязки пульта на внешнем кончике ветки / грани блока */
  anchor: Point;
  /** Центр главного хаба пульта в мировых координатах */
  hubWorld: Point;
  /** Естественное полушарие выхода ветки (+1 вправо, -1 влево) */
  direction: 1 | -1;
  /** Эффективный угол роста дочерней кроны узла в радианах (-π..π] */
  growthAngleRad: number;
  zoom: number;
  controlScale: number;
  /** Перевод экранных координат указателя (clientX, clientY) в мировые координаты холста */
  clientToWorld: (clientX: number, clientY: number) => Point;
  /** Закрыть открытое всплывающее меню «•••», если действие начинает собственную интеракцию */
  closePopup: () => void;
}

/**
 * Декларативное описание сценария (интента) пульта узла, полностью отделённое от раскладки и от UI-скина.
 */
export interface GizmoIntentDescriptor {
  id: string;
  /** Зарезервированный базовый сценарий ядра MindMapix (не может быть удалён или вытеснен плагинами в классических профилях) */
  reservedCore?: boolean;
  /** Краткое название сценария (используется в overflow-чипах меню «•••» и альтернативных скинах пульта) */
  label: string;
  /** Полная многострочная подсказка при наведении */
  tooltip: string;
  shortcut?: string;
  interactionKind: GizmoInteractionKind;
  preferredSlot: GizmoSemanticSlot;
  /** Приоритет за попадание в бюджет видимых сфер пульта (выше — важнее) */
  priority: number;
  tone: GizmoVisualTone;
  /** CSS cursor сферы (например, 'pointer', 'move', 'crosshair', 'grab') */
  cursor?: string;
  /** Радиус сферы в локальных единицах пульта */
  radius?: number;
  /** Радиус зоны наведения для расчёта бесшовного hover hit-bridge */
  hitRadius?: number;
  /** Дополнительные CSS-классы сферы (например, 'bt-orb-move') */
  className?: string;
  /** Дополнительные data-атрибуты для селекторов и интеграции */
  dataAttributes?: Record<string, string>;
  /** Активно ли состояние переключателя/модификации (подсветка ореола или индикаторная точка) */
  active?: boolean;
  /** Подсвечивать ли янтарным/голубым ореолом даже без ховера (например, при открытом меню «•••») */
  highlighted?: boolean;
  /** Заблокирован ли сценарий (например, Move при node.locked === true) */
  disabled?: boolean;
  /** Текстовый бейдж на сфере или пилюле (например, '+3' на свёрнутом узле или '+2' overflow на «•••») */
  badgeText?: string;
  /** ID плагина-источника (undefined для сценариев ядра) */
  pluginId?: string;
  /** Явное переопределение локального смещения (опционально для низкоуровневой совместимости) */
  explicitOffset?: NodeGizmoOrbLocalOffset;
  /** Выполнение сценария одним кликом (в том числе из overflow-полосы меню «•••») */
  onExecute?: (ctx: NodeGizmoOrbContext, modifiers: GizmoClickModifiers) => void;
  /** Обработчик pointerDown на сфере пульта (для drag / click-and-drag жестов) */
  onPointerDown?: (ctx: NodeGizmoOrbContext, event: React.PointerEvent<SVGGElement>) => void;
  /** Обработчик двойного клика на сфере пульта */
  onDoubleClick?: (ctx: NodeGizmoOrbContext, event: React.MouseEvent<SVGGElement>) => void;
  /** Отрисовка векторной пиктограммы ВНУТРИ сферы (в локальных координатах центра 0,0) — совместима с любыми скинами пульта */
  renderGlyph?: (ctx: NodeGizmoOrbContext) => React.ReactNode;
  /** Полная кастомная SVG-отрисовка всей сферы (опционально для произвольных виджетов плагинов) */
  renderCustomOrb?: (ctx: NodeGizmoOrbContext) => React.ReactNode;
}

export interface PositionedGizmoOrb {
  intent: GizmoIntentDescriptor;
  resolvedSlot: GizmoSemanticSlot;
  along: number;
  perp: number;
  x: number;
  y: number;
  radius: number;
  hitRadius: number;
}

export interface ResolvedNodeGizmoModel {
  nodeId: string;
  node: MindNode;
  doc: MapDocument;
  editor: EditorController;
  profile: NodeInteractionProfile;
  isClassicProfile: boolean;
  anchor: Point;
  hubWorld: Point;
  invScale: number;
  zoom: number;
  controlScale: number;
  direction: 1 | -1;
  growthAngleRad: number;
  basis: { ux: number; uy: number; px: number; py: number };
  visibleOrbs: PositionedGizmoOrb[];
  overflowIntents: GizmoIntentDescriptor[];
  hoverBridgeRect: { x: number; y: number; width: number; height: number; rx: number };
  context: NodeGizmoOrbContext;
}

export interface CoreGizmoActionHandlers {
  popupOpen: boolean;
  hiddenCount: number;
  onStartMoveNode: (e: React.PointerEvent<SVGGElement>) => void;
  onStartCreateDrag: (
    kind: 'organic' | 'box',
    e: React.PointerEvent<SVGGElement>,
  ) => void;
  onTogglePopup: () => void;
  onToggleFold?: (recursive: boolean) => void;
}

export interface NodeGizmoRendererProps {
  model: ResolvedNodeGizmoModel;
  onHoverChange?: (hovered: boolean) => void;
}

/**
 * Порт расширения UI/UX-рендерера (скина/подачи) контекстного пульта узла.
 * Позволяет отдельному плагину заменить визуальный облик и компоновку пульта
 * (например, радиальное кольцо, стеклянная дуга, минималистичная капсула),
 * сохраняя все защищённые сценарии ядра и плагинов из `ResolvedNodeGizmoModel`.
 */
export interface NodeGizmoRendererContribution {
  id: string;
  label: string;
  priority?: number;
  canRender?: (model: ResolvedNodeGizmoModel) => boolean;
  renderGizmo: (props: NodeGizmoRendererProps) => React.ReactNode;
}
