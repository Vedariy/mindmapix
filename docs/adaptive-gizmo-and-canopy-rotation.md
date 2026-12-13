# Архитектура Контекстно-Адаптивного Пульта Узла и 2D-Вращения Кроны Веток

Связанные модули:
- `src/core/gizmo/` (`MIT`) — безголовая (headless) модель сценариев, движок жестов и солвер семантических слотов пульта.
- `src/components/canvas/BranchTargetGizmo.tsx` (`MIT`) — диспетчер рендереров и фирменный рендерер сфер `ClassicMindMapixGizmoRenderer`.
- `src/core/geometry/bezier.ts`, `src/core/geometry/textLayout.ts`, `src/core/layout/smartLayout.ts` (`MIT`) — 2D-инвариантная математика кривых Безье, якорных граней, текстовых полок `<textPath>` и раскладки повёрнутых крон.
- `src/plugins/branch-rotation/` (`Apache-2.0`) — встроенный плагин интерактивного 2D-вращения кроны под-веток с живым компасом-транспортиром.

---

## 1. Зачем разделены сценарии, компоновка и UI/UX пульта

В классических редакторах интеллект-карт наэкранный пульт узла (`Branch Target Gizmo`) жёстко зашит в один SVG-компонент. При развитии модульной экосистемы плагинов такой подход создаёт две проблемы:
1. **Визуальный шум («эффект новогодней ёлки»)**: если сразу несколько плагинов добавляют свои кнопки вокруг одного узла по ручным координатам, кнопки перекрывают друг друга или загромождают холст.
2. **Смешение бизнес-сценариев и визуального скина**: невозможно изменить подачу пульта (например, заменить созвездие кружков на радиальное кольцо или минималистичную капсулу через отдельный плагин), не переписывая заново логику перемещения, фолдинга, создания веток и плагинных жестов.

В `mindmapix` пульт разделён на **три строго изолированных слоя** с сохранением правила зависимостей Clean Architecture (`MIT Core` не зависит от `Apache-2.0 Plugins`).

```mermaid
flowchart LR
    subgraph L1["1. Слой сценариев (Headless Intents · MIT)"]
        Profile["resolveNodeInteractionProfile\nclassic-central · classic-branch\nfree-note · free-media · free-box"]
        CoreIntents["buildCoreGizmoIntents\n5 защищённых сценариев ядра\n(reservedCore: true)"]
        PluginIntents["NodeGizmoContribution\nДекларативные сценарии плагинов\n(resolveIntent + renderGlyph)"]
        Gesture["startGizmoPointerGesture\nЕдиный цикл click / drag / Esc / Undo"]
    end

    subgraph L2["2. Солвер и бюджет внимания (MIT)"]
        Solver["resolveAdaptiveNodeGizmoModel\n• Защита reservedCore\n• Семантические слоты без коллизий\n• Бюджет <= 2 плагинных сфер\n• Авто-расчёт hoverBridgeRect"]
        Overflow["overflowIntents (+k на •••)\nАвто-перетекание в NodeContextPopup"]
    end

    subgraph L3["3. Сменный UI/UX-рендерер (MIT / Plugin)"]
        Classic["ClassicMindMapixGizmoRenderer\nФирменное созвездие сфер (по умолчанию)"]
        CustomSkin["NodeGizmoRendererContribution\nКастомный скин пульта из плагина"]
    end

    Profile & CoreIntents & PluginIntents --> Solver
    Gesture -.-> PluginIntents
    Solver --> Classic & CustomSkin
    Solver --> Overflow
```

---

## 2. Три слоя Контекстно-Адаптивного Пульта (`src/core/gizmo/`)

### 2.1. Слой 1 — Контекстные профили и Headless-дескрипторы (`types.ts`)

Для каждого активного узла функция `resolveNodeInteractionProfile(doc, node)` определяет его доменную роль (`NodeInteractionProfile`):

| Профиль | Условие | Поведение ядра и доступность для плагинов |
| :--- | :--- | :--- |
| `'classic-central'` | Центральная идея дерева (`kind === 'central'`) | Защищённый классический режим: 4 базовые сферы (`Move`, `•••`, `+ Ветка`, `+ Блок`) + `− / +N` при наличии детей |
| `'classic-branch'` | Ветка или блок дерева (`!isFreeRootNode`) | Защищённый классический режим: 4–5 базовых сфер (`reservedCore: true`) + адаптивные слоты плагинов (например, `↺` у развёрнутых родительских веток) |
| `'free-note'` | Свободная заметка-листок (`isFreeRootNode && presentation === 'sticky-note'`) | Адаптивный профиль свободного холста: базовые манипуляции + контекстные действия кластеров (`+🗒 Заметка рядом`) |
| `'free-media'` | Свободный безрамочный медиа/глиф-узел | Адаптивный профиль медиа-объекта на холсте |
| `'free-box'` | Свободный блок на холсте вне дерева | Адаптивный профиль автономного блока |

Каждый сценарий описывается структурой `GizmoIntentDescriptor`, не привязанной к конкретному скину:
- семантика: `id`, `label`, `tooltip`, `shortcut`, `interactionKind` (`'click' | 'drag' | 'click-and-drag' | 'toggle'`), `reservedCore`;
- визуально-нейтральные признаки: `tone` (`'blue' | 'grey' | 'red' | 'yellow' | 'teal' | 'amber' | 'violet' | 'emerald' | 'slate'`), `active`, `highlighted`, `disabled`, `badgeText`, `renderGlyph`;
- обработчики: `onExecute` (для клика и вызова из меню переполнения `•••`), `onPointerDown`, `onDoubleClick`.

### 2.2. Слой 2 — Инвариант защиты ядра, семантические слоты и бюджет внимания (`layoutSolver.ts`)

Солвер `resolveAdaptiveNodeGizmoModel` гарантирует три инварианта:

1. **Неприкосновенность классических сценариев MindMapix (`reservedCore: true`)**:
   - В профилях `'classic-central'` и `'classic-branch'` идентификаторы `core:move`, `core:menu`, `core:add-organic`, `core:add-box`, `core:fold` и их базовые слоты (`'hub'`, `'flank-menu'`, `'flank-fold'`, `'outward-primary'`, `'outward-secondary'`) зарезервированы за ядром.
   - Если сторонний плагин попытается зарегистрировать интент с ID `core:*` или занять базовый слот ядра, солвер автоматически изолирует его ID префиксом `plugin:` и перенаправит в свободный адаптивный слот.
   - При блокировке узла (`node.locked === true`) ядро автоматически скрывает сферы роста `+ Ветка` и `+ Блок`, оставляя только индикатор замка `🔒`, меню `•••` и переключатель сворачивания `− / +N`.
2. **Семантические слоты в повёрнутом 2D-базисе `(along, perp)` вместо ручных пикселей**:
   - Вектор роста кроны $\hat{\mathbf{u}} = (\cos\theta, \sin\theta)$ и экранно-согласованная нормаль $\hat{\mathbf{p}} = (\text{dir}\cdot\sin\theta, -\text{dir}\cdot\cos\theta)$ непрерывно вращают созвездие кнопок вместе с кроной ветки без скачков на вертикали $\pm 90^\circ$, сохраняя все пиктограммы и текст `+N` строго вертикальными.
   - Плагины запрашивают один из непересекающихся адаптивных слотов: `'inner-upper'`, `'inner-lower'` или `'outward-aux'`. Если желаемый слот уже занят более приоритетным плагином, солвер автоматически выделяет следующий свободный слот без наложения сфер.
3. **Бюджет внимания (`DEFAULT_MAX_VISIBLE_PLUGIN_ORBS = 2`) и авто-перетекание в `•••`**:
   - Непосредственно вокруг узла отображается не более **2** дополнительных плагинных сфер с наивысшим `priority`.
   - Все остальные применимые сценарии плагинов попадают в `model.overflowIntents`: на сфере `•••` загорается компактный бейдж `+k`, а в верхней части `NodeContextPopup` автоматически рендерится полоса быстрых чипов **«Дополнительные действия пульта»**.

### 2.3. Слой 3 — Сменный UI/UX-рендерер (`NodeGizmoRendererContribution`)

Компонент `BranchTargetGizmo` проверяет зарегистрированные плагинами рендереры `useRegisteredNodeGizmoRenderers()`:
- По умолчанию используется `ClassicMindMapixGizmoRenderer` (фирменные цветные сферы с прозрачной подушкой наведения `data-gizmo-hover-bridge="true"`).
- Любой плагин может зарегистрировать собственный `NodeGizmoRendererContribution`, чтобы полностью заменить визуальный облик пульта (для всех узлов или только для выбранных профилей через `canRender(model)`), опираясь на готовую модель `ResolvedNodeGizmoModel`.

---

## 3. Геометрия 2D-вращения кроны веток (`growthAngle` и плагин `branch-rotation`)

Когда ветка дерева имеет разветвлённую дочернюю крону, а рядом с ней по горизонтали мало места (тогда как сверху или снизу холст свободен), крону можно повернуть в любом 2D-направлении:

1. **Модель хранения**:
   - В `MindNode['geometry']` хранится опциональный угол `growthAngle?: number` в радианах $(-\pi, \pi]$.
   - Значение `undefined` соответствует естественной горизонтали полушария (`0` вправо, `π` влево). При возврате кроны в пределах `0.012 рад` от естественной горизонтали поле автоматически очищается в `undefined`.
2. **Касательный базис S-кривых Безье (`computeSubBranchBezierFromAnchors`) и перпендикулярный обход родительской ветви (`applyTargetCanopyArrivalBend`)**:
   - Для родителя с ненулевым наклоном $\theta = \text{parent.geometry.growthAngle}$ вектор хорды $\Delta\mathbf{p} = \mathbf{p}_3 - \mathbf{p}_0$ раскладывается по продольной оси $\hat{\mathbf{u}} = (\cos\theta, \sin\theta)$ и поперечной оси $\hat{\mathbf{v}} = (-\sin\theta, \cos\theta)$:
     $$d_{\parallel} = \Delta x \cos\theta + \Delta y \sin\theta, \qquad d_{\perp} = -\Delta x \sin\theta + \Delta y \cos\theta$$
   - Контрольные точки $C_1, C_2$ дочерних веток строятся в базисе $(\hat{\mathbf{u}}, \hat{\mathbf{v}})$, благодаря чему конечная касательная $C_2 \to P_3$ входит в кончик дочерней ветки строго под углом $\theta$ ($G^1$-непрерывность на любой глубине дерева), а при $\theta \in \{0, \pi\}$ формула побитово совпадает с классической горизонтальной S-кривой.
   - Сама **подводящая родительская ветвь** узла с повёрнутой кроной (`node.childrenIds.length > 0 && hasExplicitGrowthAngle(node.geometry.growthAngle)`) автоматически перестраивает контрольные точки $C_1, C_2$: точка $C_2 = P_3 - L_2 \hat{\mathbf{u}}_{\text{node}}$ отводится строго с тыльной стороны кроны ($-\hat{\mathbf{u}}_{\text{node}}$), обеспечивая вход в точку ветвления $P_3$ коллинеарно оси роста кроны (и **строго перпендикулярно** поперечному раскрытию веера дочерних веток), а $C_1$ подавляет выпирание в сторону кроны и при разворотах вплоть до $180^\circ$ плавно обходит крону дугой сбоку без самопересечений. При этом базовое естественное направление ветки (`getNodeExitDirection` / `getNaturalNodeGrowthAngle`) вычисляется инвариантно к довороту $C_2$, поэтому сброс (`Alt + Клик` / `Reset`) всегда возвращает точную исходную горизонталь.
3. **Согласованность всех операций редактора**:
   - **Сама ветка и свободные заметки остаются на месте**: `editor.rotateSubtreeCanopy(nodeId, targetAngleRad)` вращает только потомков вокруг внешнего кончика ветки (`getOutwardGizmoAnchor`), сбрасывает устаревшие ручные точки Безье ствола для автоматического перпендикулярного подвода, синхронно поворачивает прикреплённые изображения и пересчитывая проекционные смещения свободных заметок на холсте.
   - **Якорные грани блоков (`Box`)**: у блока с повёрнутой кроной исходящие под-ветки подключаются к грани по вектору $(\cos\theta, \sin\theta)$, а входящая родительская ветка — к противоположной грани $(-\cos\theta, -\sin\theta)$, не пересекая ни блок, ни крону.
   - **Клавиши `Tab`, `Enter` и 2D-распутывание `MagicWand` (`Clean Up / SmartLayout`)**: новые дочерние ветки по `Tab` продолжают рост вдоль $\hat{\mathbf{u}}$, сиблинги по `Enter` разводятся веером вдоль поперечной оси $\hat{\mathbf{v}}$, а авто-выравнивание `Clean Up` (`applySmartLayoutInPlace` в `src/core/layout/smartLayout.ts`) рекурсивно форматирует каждый уровень в его собственном 2D-базисе $(\hat{\mathbf{u}}, \hat{\mathbf{v}})$, раскрывает экстремальные самопересекающиеся обратные U-петли (`> 110°` в родительский ствол) до чистых `±90°` и в два прохода упаковывает реальные 2D-контуры поддеревьев и кривых Безье (`measureSubtreeSkyline2D` + `packChildrenAlongLateralAxis2D`), полностью распутывая наехавшие друг на друга вложенные кроны без потери намеренных углов поворота.

---

## 4. Примеры для авторов плагинов

### 4.1. Добавление декларативного контекстного действия на пульт (`NodeGizmoContribution`)

```tsx
// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import { startGizmoPointerGesture } from '../../core/gizmo';
import type { MindMapixPlugin } from '../../core/plugins/types';

export const myGizmoToolPlugin: MindMapixPlugin = {
  id: 'my-gizmo-tool',
  name: 'My Context Gizmo Tool',
  version: '1.0.0',
  license: 'Apache-2.0',
  description: 'Пример декларативного инструмента на пульте узла',
  nodeGizmos: [
    {
      id: 'my-branch-action',
      priority: 35,
      preferredSlot: 'inner-lower',
      isApplicable: ({ node, profile }) =>
        profile === 'classic-branch' && !node.locked,
      resolveIntent: (ctx) => ({
        label: '⚡ Быстрый анализ',
        tooltip: 'Клик — быстрый шаг, перетаскивание — интерактивный режим',
        interactionKind: 'click-and-drag',
        preferredSlot: 'inner-lower',
        priority: 35,
        tone: 'violet',
        onExecute: ({ editor, node }) => {
          editor.toggleNodeIcon(node.id, '⚡');
        },
        onPointerDown: (orbCtx, e) => {
          startGizmoPointerGesture({
            event: e,
            editor: orbCtx.editor,
            clientToWorld: orbCtx.clientToWorld,
            transactionLabel: 'Интерактивное действие плагина',
            onClick: (mods) => orbCtx.editor.toggleNodeIcon(orbCtx.node.id, mods.shiftKey ? '🔥' : '⚡'),
            onDragMove: (_payload) => {
              // Плавная мутация с { inTransaction: true }
            },
          });
        },
        renderGlyph: () => (
          <path
            d="M 1 -6 L -4 1 H 0.5 L -1 6 L 4 -1 H -0.5 Z"
            fill="#ffffff"
            pointerEvents="none"
          />
        ),
      }),
    },
  ],
};
```

### 4.2. Замена визуального скина пульта отдельным плагином (`NodeGizmoRendererContribution`)

```tsx
// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import type { MindMapixPlugin } from '../../core/plugins/types';

export const minimalRingGizmoSkinPlugin: MindMapixPlugin = {
  id: 'minimal-ring-gizmo-skin',
  name: 'Minimal Ring Gizmo Skin',
  version: '1.0.0',
  license: 'Apache-2.0',
  description: 'Альтернативный UI/UX-скин контекстного пульта узла',
  enabledByDefault: false,
  nodeGizmoRenderers: [
    {
      id: 'minimal-ring-renderer',
      label: 'Минималистичное кольцо',
      priority: 50,
      renderGizmo: ({ model, onHoverChange }) => (
        <g
          className="branch-target-gizmo"
          data-gizmo-node-id={model.nodeId}
          data-gizmo-renderer="minimal-ring-renderer"
          transform={`translate(${model.hubWorld.x}, ${model.hubWorld.y}) scale(${model.invScale})`}
          onPointerEnter={() => onHoverChange?.(true)}
          onPointerLeave={() => onHoverChange?.(false)}
        >
          <rect
            data-gizmo-hover-bridge="true"
            {...model.hoverBridgeRect}
            fill="transparent"
          />
          {model.visibleOrbs.map((orb) => (
            <g
              key={orb.intent.id}
              data-gizmo-orb={orb.intent.id}
              transform={`translate(${orb.x.toFixed(2)}, ${orb.y.toFixed(2)})`}
              onPointerDown={(e) => {
                e.stopPropagation();
                orb.intent.onPointerDown?.(model.context, e);
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (!orb.intent.onPointerDown) {
                  orb.intent.onExecute?.(model.context, {
                    shiftKey: e.shiftKey,
                    altKey: e.altKey,
                    metaKey: e.metaKey,
                    ctrlKey: e.ctrlKey,
                  });
                }
              }}
            >
              <circle cx={0} cy={0} r={orb.radius} fill="#0f172a" stroke="#38bdf8" strokeWidth={1.6} />
              {orb.intent.renderGlyph?.(model.context)}
              <title>{orb.intent.tooltip}</title>
            </g>
          ))}
        </g>
      ),
    },
  ],
};
```
