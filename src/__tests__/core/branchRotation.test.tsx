import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import {
  computeBranchCurve,
  evalCubic,
  evalCubicTangent,
  getEffectiveNodeGrowthAngle,
  getNaturalNodeGrowthAngle,
  getOutwardGizmoAnchor,
  getTargetCanopyArrivalTurnAngle,
  normalizeAngleRad,
} from '../../core/geometry/bezier';
import {
  computeOrganicTextGuide,
  estimateTextWidth,
  resolveOrganicTextLeftSide,
} from '../../core/geometry/textLayout';
import { createChildNode, createEmptyMapDocument, getSubtreeIds } from '../../core/model/document';
import { setPluginEnabled } from '../../core/plugins/registry';
import { createEditorStore } from '../../core/store/editorStore';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { registerBuiltinPlugins } from '../../plugins';

describe('2D Branch Canopy Rotation Plugin (branch-rotation) & Core Angle-Invariant Geometry', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    registerBuiltinPlugins();
    setPluginEnabled('branch-rotation', true);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    container.style.width = '1280px';
    container.style.height = '800px';
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    setPluginEnabled('branch-rotation', true);
  });

  function buildLeftDrawerScenarioMap() {
    const doc = createEmptyMapDocument('UI Architecture');
    doc.viewport = { x: 860, y: 460, zoom: 1 };
    const centralId = doc.rootIds[0]!;
    const central = doc.nodes[centralId]!;
    central.geometry.x = 0;
    central.geometry.y = 0;

    const leftBranch = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Hamburge Menu + LOGO',
      x: -240,
      y: -40,
    });
    doc.nodes[leftBranch.id] = leftBranch;
    central.childrenIds.push(leftBranch.id);

    const opensDrawer = createChildNode({
      doc,
      parentId: leftBranch.id,
      kind: 'organic',
      text: 'opens Left Drawer',
      x: -430,
      y: -40,
    });
    doc.nodes[opensDrawer.id] = opensDrawer;
    leftBranch.childrenIds.push(opensDrawer.id);

    const fanSpecs = [
      { text: 'Toppest', x: -600, y: -200, subs: ['Logo Improved'] },
      { text: 'Top', x: -600, y: -100, subs: ['Home', 'Folders'] },
      { text: 'Center', x: -600, y: -40, subs: ["What's new?", 'Integrations'] },
      { text: 'Bottom', x: -600, y: 80, subs: ['User', 'Language'] },
    ];

    const childIds: string[] = [];
    const grandChildIds: string[] = [];

    for (const spec of fanSpecs) {
      const child = createChildNode({
        doc,
        parentId: opensDrawer.id,
        kind: 'organic',
        text: spec.text,
        x: spec.x,
        y: spec.y,
      });
      doc.nodes[child.id] = child;
      opensDrawer.childrenIds.push(child.id);
      childIds.push(child.id);

      spec.subs.forEach((subTitle, idx) => {
        const sub = createChildNode({
          doc,
          parentId: child.id,
          kind: 'organic',
          text: subTitle,
          x: spec.x - 160,
          y: spec.y + (idx - (spec.subs.length - 1) / 2) * 38,
        });
        doc.nodes[sub.id] = sub;
        child.childrenIds.push(sub.id);
        grandChildIds.push(sub.id);
      });
    }

    return {
      doc,
      centralId,
      leftBranchId: leftBranch.id,
      opensDrawerId: opensDrawer.id,
      childIds,
      grandChildIds,
    };
  }

  it('показывает сферу вращения «↺» только у развёрнутых разблокированных веток с дочерними узлами', () => {
    const { doc, centralId, opensDrawerId, childIds } = buildLeftDrawerScenarioMap();
    const leafId = doc.nodes[childIds[0]!]!.childrenIds[0]!;
    const editor = createEditorStore(doc);

    act(() => {
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    // 1. Центральная идея — сферы вращения нет
    act(() => {
      editor.selectNode(centralId);
    });
    expect(container.querySelector('[data-gizmo-orb="branch-rotation-orb"]')).toBeNull();

    // 2. Крайний лист без дочерних веток — сферы вращения нет
    act(() => {
      editor.selectNode(leafId);
    });
    expect(container.querySelector('[data-gizmo-orb="branch-rotation-orb"]')).toBeNull();

    // 3. Развёрнутая ветка с под-ветками (opens Left Drawer) — сфера вращения отображается
    act(() => {
      editor.selectNode(opensDrawerId);
    });
    const orbEl = container.querySelector('[data-gizmo-orb="branch-rotation-orb"]');
    expect(orbEl).not.toBeNull();

    // 4. При сворачивании (+N) сфера вращения скрывается
    act(() => {
      editor.toggleCollapse(opensDrawerId);
    });
    expect(container.querySelector('[data-gizmo-orb="branch-rotation-orb"]')).toBeNull();

    // Разворачиваем обратно — снова видна
    act(() => {
      editor.toggleCollapse(opensDrawerId);
    });
    expect(container.querySelector('[data-gizmo-orb="branch-rotation-orb"]')).not.toBeNull();

    // 5. При блокировке узла (Lock) сфера вращения скрывается
    act(() => {
      editor.toggleLock(opensDrawerId);
    });
    expect(container.querySelector('[data-gizmo-orb="branch-rotation-orb"]')).toBeNull();
  });

  it('поворачивает всю дочернюю крону ветки вверх (−90°), сохраняет саму ветку и свободные заметки на месте, ориентирует касательные Безье и текстовые полки', () => {
    const { doc, opensDrawerId, childIds, grandChildIds } = buildLeftDrawerScenarioMap();
    const editor = createEditorStore(doc);

    const freeNoteId = editor.addFreeNode({
      position: { x: -760, y: 260 },
      text: 'Свободная заметка в углу',
      presentation: 'sticky-note',
      startEdit: false,
    });
    const noteBefore = { ...editor.store.state.doc.nodes[freeNoteId]!.geometry };
    const drawerBefore = { ...editor.store.state.doc.nodes[opensDrawerId]!.geometry };

    // Поворачиваем крону opens Left Drawer с 180° (влево) на -90° (строго вверх, 12 часов)
    const rotated = editor.rotateSubtreeCanopy(opensDrawerId, -Math.PI / 2);
    expect(rotated).toBe(true);

    const nextDoc = editor.store.state.doc;
    const drawerAfter = nextDoc.nodes[opensDrawerId]!;

    // Сама ветка opens Left Drawer остаётся строго на своём месте
    expect(drawerAfter.geometry.x).toBeCloseTo(drawerBefore.x, 3);
    expect(drawerAfter.geometry.y).toBeCloseTo(drawerBefore.y, 3);
    expect(drawerAfter.geometry.growthAngle).toBeCloseTo(-Math.PI / 2, 3);

    // Свободная заметка на холсте остаётся на своих мировых координатах
    expect(nextDoc.nodes[freeNoteId]!.geometry.x).toBeCloseTo(noteBefore.x, 3);
    expect(nextDoc.nodes[freeNoteId]!.geometry.y).toBeCloseTo(noteBefore.y, 3);

    // Все дочерние и внучатые ветви развернулись вверх (выше кончика opens Left Drawer)
    for (const cid of childIds) {
      const child = nextDoc.nodes[cid]!;
      expect(child.geometry.y).toBeLessThan(drawerAfter.geometry.y - 120);
      expect(getEffectiveNodeGrowthAngle(nextDoc, cid)).toBeCloseTo(-Math.PI / 2, 2);

      const curve = computeBranchCurve(
        child,
        drawerAfter,
        nextDoc.settings.organicness,
        nextDoc.settings.branchSteepness,
      );
      // Конечная касательная кривой Безье на кончике p3 направлена вертикально вверх (0, -1)
      const endTan = evalCubicTangent(curve, 0.999);
      expect(Math.abs(endTan.x)).toBeLessThan(0.05);
      expect(endTan.y).toBeLessThan(-0.98);

      const guide = computeOrganicTextGuide(
        child,
        drawerAfter,
        curve,
        nextDoc.settings.branchThickness,
      );
      expect(guide.shelfLength).toBeGreaterThan(40);
      expect(Number.isFinite(guide.startOffsetPx)).toBe(true);
    }

    for (const gid of grandChildIds) {
      const grand = nextDoc.nodes[gid]!;
      const parent = nextDoc.nodes[grand.parentId!]!;
      expect(grand.geometry.y).toBeLessThan(parent.geometry.y - 100);
    }

    // Tab на повёрнутой вверх ветке Center создаёт новую под-ветку дальше ВВЕРХ (-Y), а Enter — сбоку по X
    const centerId = childIds[2]!;
    const newSubId = editor.addChildNode(centerId, 'organic', {
      text: 'Upward Sub',
      startEdit: false,
    });
    expect(newSubId).toBeTruthy();
    const afterAddDoc = editor.store.state.doc;
    const centerNode = afterAddDoc.nodes[centerId]!;
    const newSubNode = afterAddDoc.nodes[newSubId!]!;
    expect(newSubNode.geometry.y).toBeLessThan(centerNode.geometry.y - 80);
    expect(newSubNode.geometry.growthAngle).toBeCloseTo(-Math.PI / 2, 2);

    const newSiblingId = editor.addSiblingNode(newSubId!);
    editor.stopEditing();
    const afterSibDoc = editor.store.state.doc;
    const sibNode = afterSibDoc.nodes[newSiblingId!]!;
    expect(sibNode.geometry.y).toBeLessThan(centerNode.geometry.y - 80);
    expect(Math.abs(sibNode.geometry.x - afterSibDoc.nodes[newSubId!]!.geometry.x)).toBeGreaterThan(25);

    // Авто-раскладка MagicWand сохраняет намеренно повёрнутую вверх крону, не схлопывая её обратно в горизонталь
    editor.cleanUpLayout();
    const afterLayoutDoc = editor.store.state.doc;
    const laidOutDrawer = afterLayoutDoc.nodes[opensDrawerId]!;
    expect(laidOutDrawer.geometry.growthAngle).toBeCloseTo(-Math.PI / 2, 2);
    for (const cid of childIds) {
      expect(afterLayoutDoc.nodes[cid]!.geometry.y).toBeLessThan(laidOutDrawer.geometry.y - 100);
    }
  });

  it('поддерживает интерактивное перетаскивание сферы «↺» с компасом-транспортиром за 1 шаг Undo, клик +45° и Alt+Клик сброса', () => {
    const { doc, opensDrawerId, childIds } = buildLeftDrawerScenarioMap();
    const origChildPositions = childIds.map((id) => ({
      id,
      x: doc.nodes[id]!.geometry.x,
      y: doc.nodes[id]!.geometry.y,
    }));
    const editor = createEditorStore(doc);

    act(() => {
      editor.selectNode(opensDrawerId);
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    const svgEl = container.querySelector('svg.canvas-stage')!;
    svgEl.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1280,
        bottom: 800,
        width: 1280,
        height: 800,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const getOrb = () =>
      container.querySelector<SVGGElement>('[data-gizmo-orb="branch-rotation-orb"]')!;

    // 1. Короткий клик по «↺» поворачивает крону на +45° по часовой стрелке (из 180° в -135°)
    const pastBeforeClick = editor.store.state.past.length;
    act(() => {
      const orb = getOrb();
      orb.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientX: 450,
          clientY: 402,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          button: 0,
          clientX: 450,
          clientY: 402,
        }),
      );
    });
    expect(editor.store.state.past.length).toBe(pastBeforeClick + 1);
    expect(
      normalizeAngleRad(editor.store.state.doc.nodes[opensDrawerId]!.geometry.growthAngle!),
    ).toBeCloseTo((-3 * Math.PI) / 4, 2);

    // 2. Alt + Клик мгновенно сбрасывает крону в исходные 180° (growthAngle === undefined)
    act(() => {
      const orb = getOrb();
      orb.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          altKey: true,
          clientX: 450,
          clientY: 402,
        }),
      );
    });
    expect(editor.store.state.doc.nodes[opensDrawerId]!.geometry.growthAngle).toBeUndefined();

    // 3. Перетаскивание «↺» на +90° по часовой стрелке вокруг кончика (-430, -40) -> экранный центр (430, 420):
    // старт в правом-верхнем квадранте от пивота (460, 390 -> -45°) -> поворот на +90° CW в правый-нижний (460, 450 -> +45°)
    const pastBeforeDrag = editor.store.state.past.length;
    act(() => {
      const orb = getOrb();
      orb.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientX: 460,
          clientY: 390,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          clientX: 472,
          clientY: 420,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          clientX: 460,
          clientY: 450,
        }),
      );
    });

    // Во время активного перетаскивания отображается живой SVG-компас/транспортир
    expect(
      container.querySelector('[data-testid="branch-rotation-compass-hud"]'),
    ).not.toBeNull();
    expect(editor.store.state.doc.nodes[opensDrawerId]!.geometry.growthAngle).toBeCloseTo(
      -Math.PI / 2,
      2,
    );

    act(() => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          button: 0,
          clientX: 460,
          clientY: 450,
        }),
      );
    });

    // После отпускания компас скрывается, а весь drag записан ровно в 1 шаг истории Undo
    expect(container.querySelector('[data-testid="branch-rotation-compass-hud"]')).toBeNull();
    expect(editor.store.state.past.length).toBe(pastBeforeDrag + 1);

    // 1 шаг Undo возвращает все дочерние ветви точно в исходное горизонтальное положение
    act(() => {
      editor.undo();
    });
    const undoneDoc = editor.store.state.doc;
    expect(undoneDoc.nodes[opensDrawerId]!.geometry.growthAngle).toBeUndefined();
    for (const orig of origChildPositions) {
      expect(undoneDoc.nodes[orig.id]!.geometry.x).toBeCloseTo(orig.x, 1);
      expect(undoneDoc.nodes[orig.id]!.geometry.y).toBeCloseTo(orig.y, 1);
    }
  });

  it('корректно деградирует при отключении плагина branch-rotation: скрывает кнопку «↺», но рендерит и экспортирует в SVG уже повёрнутые ветви', () => {
    const { doc, opensDrawerId } = buildLeftDrawerScenarioMap();
    const editor = createEditorStore(doc);
    editor.rotateSubtreeCanopy(opensDrawerId, -Math.PI / 2);

    setPluginEnabled('branch-rotation', false);

    act(() => {
      editor.selectNode(opensDrawerId);
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    expect(container.querySelector('[data-gizmo-orb="branch-rotation-orb"]')).toBeNull();

    const exportedSvg = renderStandaloneSvg(editor.store.state.doc, {});
    expect(exportedSvg).toContain('opens Left Drawer');
    expect(exportedSvg).toContain('Toppest');
    expect(exportedSvg).not.toContain('NaN');
  });

  it('автоматически изгибает родительскую ветвь перпендикулярно вращаемой кроне (сценарий Left Toolbar −140°) без пересечения дочерних веток и без сбивания естественного направления', () => {
    const doc = createEmptyMapDocument('Toolbar Canopy Bend');
    const centralId = doc.rootIds[0]!;
    const central = doc.nodes[centralId]!;
    central.geometry.x = -320;
    central.geometry.y = 0;

    const topSecondBar = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Top Second Bar',
      x: 0,
      y: 0,
    });
    doc.nodes[topSecondBar.id] = topSecondBar;
    central.childrenIds.push(topSecondBar.id);

    const leftToolbar = createChildNode({
      doc,
      parentId: topSecondBar.id,
      kind: 'organic',
      text: 'Left Toolbar',
      x: 210,
      y: -480,
    });
    doc.nodes[leftToolbar.id] = leftToolbar;
    topSecondBar.childrenIds.push(leftToolbar.id);

    const fanSpecs = [
      { text: 'Idea Bank', x: 410, y: -790, subs: [] as string[] },
      { text: 'Undo/Redo', x: 420, y: -740, subs: [] as string[] },
      { text: 'current tool Branch format', x: 520, y: -650, subs: ['Box', 'Branch'] },
      { text: 'Add', x: 340, y: -450, subs: ['Image', 'Text', 'Task'] },
      { text: 'Multiselect', x: 430, y: -270, subs: ['Context Menu'] },
      { text: 'Clean Up /Magic Wand', x: 510, y: -190, subs: [] as string[] },
    ];

    const fanChildIds: string[] = [];
    for (const spec of fanSpecs) {
      const child = createChildNode({
        doc,
        parentId: leftToolbar.id,
        kind: 'organic',
        text: spec.text,
        x: spec.x,
        y: spec.y,
      });
      doc.nodes[child.id] = child;
      leftToolbar.childrenIds.push(child.id);
      fanChildIds.push(child.id);

      spec.subs.forEach((subTitle, idx) => {
        const sub = createChildNode({
          doc,
          parentId: child.id,
          kind: 'organic',
          text: subTitle,
          x: spec.x + 150,
          y: spec.y + (idx - (spec.subs.length - 1) / 2) * 40,
        });
        doc.nodes[sub.id] = sub;
        child.childrenIds.push(sub.id);
      });
    }

    const editor = createEditorStore(doc);
    const targetAngle = (-140 * Math.PI) / 180;
    expect(editor.rotateSubtreeCanopy(leftToolbar.id, targetAngle)).toBe(true);

    const nextDoc = editor.store.state.doc;
    const rotatedToolbar = nextDoc.nodes[leftToolbar.id]!;
    const parentBar = nextDoc.nodes[topSecondBar.id]!;
    const curve = computeBranchCurve(
      rotatedToolbar,
      parentBar,
      nextDoc.settings.organicness,
      nextDoc.settings.branchSteepness,
    );

    const ux = Math.cos(targetAngle);
    const uy = Math.sin(targetAngle);
    const vx = -uy;
    const vy = ux;

    // 1. Вход родительской ветви в P3 строго коллинеарен оси роста кроны u и перпендикулярен поперечной оси веера v
    const arrivalTan = evalCubicTangent(curve, 0.999);
    const dotAlong = arrivalTan.x * ux + arrivalTan.y * uy;
    const dotLateral = arrivalTan.x * vx + arrivalTan.y * vy;
    expect(dotAlong).toBeGreaterThan(0.998);
    expect(Math.abs(dotLateral)).toBeLessThan(0.02);

    // 2. Контрольная точка C2 отведена с тыльной стороны кроны (вправо-вниз от P3), как на эталонной схеме
    expect(curve.c2.x).toBeGreaterThan(curve.p3.x + 80);
    expect(curve.c2.y).toBeGreaterThan(curve.p3.y + 65);

    // 3. Ствол родительской ветви ни в одной точке не заходит в переднее полупространство повёрнутой кроны
    for (let step = 1; step <= 19; step++) {
      const t = step / 20;
      const pt = evalCubic(curve, t);
      const forwardProj = (pt.x - curve.p3.x) * ux + (pt.y - curve.p3.y) * uy;
      expect(forwardProj).toBeLessThan(0);
    }

    // 4. Внутренние ветви самой кроны (Add, current tool Branch format) сохраняют чистые S-кривые без лишнего изгиба
    const addChild = nextDoc.nodes[fanChildIds[3]!]!;
    expect(getTargetCanopyArrivalTurnAngle(addChild, rotatedToolbar)).toBeCloseTo(0, 3);

    // 5. Подпись «Left Toolbar» размещается на плавном среднем участке ствола до финального крюка у P3
    const guide = computeOrganicTextGuide(
      rotatedToolbar,
      parentBar,
      curve,
      nextDoc.settings.branchThickness,
    );
    expect(guide.tEnd).toBeLessThanOrEqual(0.85);
    expect(guide.shelfLength).toBeGreaterThan(80);

    // 6. Естественное полушарие ветки (+1 -> 0°) не инвертируется из-за изгиба C2, и сброс возвращает 0°
    expect(getNaturalNodeGrowthAngle(nextDoc, leftToolbar.id)).toBe(0);
    expect(editor.resetSubtreeCanopyRotation(leftToolbar.id)).toBe(true);
    const resetDoc = editor.store.state.doc;
    expect(resetDoc.nodes[leftToolbar.id]!.geometry.growthAngle).toBeUndefined();
    const resetCurve = computeBranchCurve(
      resetDoc.nodes[leftToolbar.id]!,
      resetDoc.nodes[topSecondBar.id]!,
      resetDoc.settings.organicness,
      resetDoc.settings.branchSteepness,
    );
    const resetTan = evalCubicTangent(resetCurve, 0.999);
    expect(resetTan.x).toBeGreaterThan(0.99);
    expect(Math.abs(resetTan.y)).toBeLessThan(0.02);
  });

  it('обходит крону дугой сбоку при полном развороте на 180° назад к родителю и подключает блочный узел с противоположной грани кроны', () => {
    const doc = createEmptyMapDocument('U-Turn & Box Canopy');
    const centralId = doc.rootIds[0]!;
    const central = doc.nodes[centralId]!;
    central.geometry.x = 0;
    central.geometry.y = 0;

    // 1. Органическая ветка (0,0) -> (260,0), крона которой разворачивается на 180° назад влево к родителю
    const stem = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Horizontal Stem',
      x: 340,
      y: 0,
    });
    doc.nodes[stem.id] = stem;
    central.childrenIds.push(stem.id);

    const stemChild = createChildNode({
      doc,
      parentId: stem.id,
      kind: 'organic',
      text: 'Leaf',
      x: 500,
      y: 0,
    });
    doc.nodes[stemChild.id] = stemChild;
    stem.childrenIds.push(stemChild.id);

    // 2. Блочный узел (box) с дочерней кроной, поворачиваемой вверх (-90°)
    const boxBranch = createChildNode({
      doc,
      parentId: centralId,
      kind: 'box',
      text: 'Box Hub',
      x: 340,
      y: 220,
    });
    doc.nodes[boxBranch.id] = boxBranch;
    central.childrenIds.push(boxBranch.id);

    const boxLeaf = createChildNode({
      doc,
      parentId: boxBranch.id,
      kind: 'organic',
      text: 'Box Child',
      x: 520,
      y: 220,
    });
    doc.nodes[boxLeaf.id] = boxLeaf;
    boxBranch.childrenIds.push(boxLeaf.id);

    const editor = createEditorStore(doc);
    expect(editor.rotateSubtreeCanopy(stem.id, Math.PI)).toBe(true);
    expect(editor.rotateSubtreeCanopy(boxBranch.id, -Math.PI / 2)).toBe(true);

    const nextDoc = editor.store.state.doc;

    // Для разворота на 180° ствол обходит крону широкой боковой дугой (|mid.y| > 45px) и входит в P3 под углом 180° (-1, 0)
    const uTurnCurve = computeBranchCurve(
      nextDoc.nodes[stem.id]!,
      nextDoc.nodes[centralId]!,
      nextDoc.settings.organicness,
      nextDoc.settings.branchSteepness,
    );
    const uTurnTan = evalCubicTangent(uTurnCurve, 0.999);
    expect(uTurnTan.x).toBeLessThan(-0.998);
    expect(Math.abs(uTurnTan.y)).toBeLessThan(0.03);
    const uTurnMid = evalCubic(uTurnCurve, 0.5);
    expect(Math.abs(uTurnMid.y)).toBeGreaterThan(45);

    // Для блочного узла с кроной вверх (-90°) выход кроны сверху, а вход родительской ветви — снизу с вертикальной касательной вверх
    const rotatedBox = nextDoc.nodes[boxBranch.id]!;
    const outAnchor = getOutwardGizmoAnchor(rotatedBox, nextDoc.nodes[centralId]);
    const boxCurve = computeBranchCurve(
      rotatedBox,
      nextDoc.nodes[centralId]!,
      nextDoc.settings.organicness,
      nextDoc.settings.branchSteepness,
    );
    expect(outAnchor.y).toBeLessThan(rotatedBox.geometry.y);
    expect(boxCurve.p3.y).toBeGreaterThan(rotatedBox.geometry.y);
    const boxArrivalTan = evalCubicTangent(boxCurve, 0.999);
    expect(Math.abs(boxArrivalTan.x)).toBeLessThan(0.03);
    expect(boxArrivalTan.y).toBeLessThan(-0.998);
  });

  it('распутывает переплетённые многоуровневые повёрнутые кроны при клике на автовыравнивание (MagicWand / cleanUpLayout): сценарий Hamburge Menu vs Big Plus / Creation Dialog', () => {
    const { doc, leftBranchId, opensDrawerId, childIds } = buildLeftDrawerScenarioMap();

    // Добавляем родительский узел Left и второе дочернее поддерево Big Plus -> Creation Dialog -> Create New + Use template
    const centralId = doc.rootIds[0]!;
    const central = doc.nodes[centralId]!;
    const hamburgeMenu = doc.nodes[leftBranchId]!;

    const leftHub = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Left',
      x: -120,
      y: 120,
    });
    doc.nodes[leftHub.id] = leftHub;
    central.childrenIds = [leftHub.id];
    hamburgeMenu.parentId = leftHub.id;
    leftHub.childrenIds.push(hamburgeMenu.id);

    const bigPlus = createChildNode({
      doc,
      parentId: leftHub.id,
      kind: 'organic',
      text: 'Big Plus',
      x: -360,
      y: 140,
    });
    doc.nodes[bigPlus.id] = bigPlus;
    leftHub.childrenIds.push(bigPlus.id);

    const creationDialog = createChildNode({
      doc,
      parentId: bigPlus.id,
      kind: 'organic',
      text: 'Creation Dialog',
      x: -440,
      y: 40,
    });
    doc.nodes[creationDialog.id] = creationDialog;
    bigPlus.childrenIds.push(creationDialog.id);

    const createNew = createChildNode({
      doc,
      parentId: creationDialog.id,
      kind: 'organic',
      text: 'Create New',
      x: -430,
      y: -70,
    });
    doc.nodes[createNew.id] = createNew;
    creationDialog.childrenIds.push(createNew.id);

    for (const [idx, title] of ['WhiteBoard', 'TasksBoard', 'MindMap'].entries()) {
      const leaf = createChildNode({
        doc,
        parentId: createNew.id,
        kind: 'organic',
        text: title,
        x: -460 + idx * 35,
        y: -160,
      });
      doc.nodes[leaf.id] = leaf;
      createNew.childrenIds.push(leaf.id);
    }

    const useTemplate = createChildNode({
      doc,
      parentId: creationDialog.id,
      kind: 'organic',
      text: 'Use template',
      x: -510,
      y: -50,
    });
    doc.nodes[useTemplate.id] = useTemplate;
    creationDialog.childrenIds.push(useTemplate.id);

    const editor = createEditorStore(doc);

    // Воспроизводим запутанное состояние:
    // 1) Left повёрнут вверх-влево (-120°), 2) opens Left Drawer направлен влево (180°), Bottom задран вверх-влево (-115°),
    // 3) Creation Dialog развёрнут вверх (-75°) прямо сквозь крону opens Left Drawer, а ствол Big Plus заведён петлёй назад за Left
    editor.rotateSubtreeCanopy(leftHub.id, (-120 * Math.PI) / 180);
    editor.rotateSubtreeCanopy(opensDrawerId, Math.PI);
    editor.rotateSubtreeCanopy(childIds[3]!, (-115 * Math.PI) / 180);
    editor.rotateSubtreeCanopy(creationDialog.id, (-75 * Math.PI) / 180);

    // Дополнительно затягиваем Big Plus и Creation Dialog прямо поверх Center/Top кроны opens Left Drawer
    act(() => {
      const centerPos = editor.store.state.doc.nodes[childIds[2]!]!.geometry;
      const cdPos = editor.store.state.doc.nodes[creationDialog.id]!.geometry;
      editor.moveNodeBy(
        creationDialog.id,
        centerPos.x + 20 - cdPos.x,
        centerPos.y + 30 - cdPos.y,
      );
    });

    // Запускаем автовыравнивание (MagicWand)
    act(() => {
      editor.cleanUpLayout();
    });

    const cleanDoc = editor.store.state.doc;
    const cleanLeft = cleanDoc.nodes[leftHub.id]!;
    const cleanHamburge = cleanDoc.nodes[leftBranchId]!;
    const cleanBigPlus = cleanDoc.nodes[bigPlus.id]!;

    // 1. Оба дочерних ствола выходят строго вперёд вдоль оси роста Left без обратных петель
    const leftAngle = getEffectiveNodeGrowthAngle(cleanDoc, leftHub.id);
    const ux = Math.cos(leftAngle);
    const uy = Math.sin(leftAngle);
    const hamburgeForward =
      (cleanHamburge.geometry.x - cleanLeft.geometry.x) * ux +
      (cleanHamburge.geometry.y - cleanLeft.geometry.y) * uy;
    const bigPlusForward =
      (cleanBigPlus.geometry.x - cleanLeft.geometry.x) * ux +
      (cleanBigPlus.geometry.y - cleanLeft.geometry.y) * uy;
    expect(hamburgeForward).toBeGreaterThan(80);
    expect(bigPlusForward).toBeGreaterThan(80);

    // 2. Внешний поворот родителя Left (−120° вверх-влево) сохранён, а встречные «ножницы»
    // (Creation Dialog −75° вверх сквозь верхнего соседа Hamburge Menu и Bottom −115° вверх сквозь Center)
    // автоматически выправлены вдоль внешних потоков своих родителей без прострела в чужое полушарие
    expect(cleanLeft.geometry.growthAngle).toBeCloseTo((-120 * Math.PI) / 180, 2);
    expect(getEffectiveNodeGrowthAngle(cleanDoc, creationDialog.id)).toBeCloseTo(
      (-120 * Math.PI) / 180,
      2,
    );
    expect(getEffectiveNodeGrowthAngle(cleanDoc, childIds[3]!)).toBeCloseTo(
      getEffectiveNodeGrowthAngle(cleanDoc, opensDrawerId),
      2,
    );

    // 3. Полное отсутствие 2D-наложений и пересечений между всем поддеревом Hamburge Menu и всем поддеревом Big Plus
    const hamburgeTreeIds = getSubtreeIds(cleanDoc, leftBranchId, true);
    const bigPlusTreeIds = getSubtreeIds(cleanDoc, bigPlus.id, true);

    const sampleSubtreePoints = (ids: string[]) => {
      const pts: Array<{ x: number; y: number; id: string }> = [];
      for (const nid of ids) {
        const n = cleanDoc.nodes[nid]!;
        pts.push({ x: n.geometry.x, y: n.geometry.y, id: nid });
        if (nid !== ids[0] && n.parentId && cleanDoc.nodes[n.parentId]) {
          const c = computeBranchCurve(
            n,
            cleanDoc.nodes[n.parentId]!,
            cleanDoc.settings.organicness,
            cleanDoc.settings.branchSteepness,
          );
          for (const t of [0.3, 0.55, 0.8]) {
            const p = evalCubic(c, t);
            pts.push({ x: p.x, y: p.y, id: nid });
          }
        }
      }
      return pts;
    };

    const ptsA = sampleSubtreePoints(hamburgeTreeIds);
    const ptsB = sampleSubtreePoints(bigPlusTreeIds);
    let minPairDist = Number.POSITIVE_INFINITY;
    for (const a of ptsA) {
      for (const b of ptsB) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < minPairDist) minPairDist = d;
      }
    }
    expect(minPairDist).toBeGreaterThan(24);

    // 4. Крона левого полушария, развёрнутая вправо (+45° через ось карты в чужое полушарие),
    // при автовыравнивании удерживается во внешнем левом/вертикальном секторе (cos <= 0.14)
    editor.rotateSubtreeCanopy(opensDrawerId, (45 * Math.PI) / 180);
    editor.cleanUpLayout();
    const afterUnfoldDoc = editor.store.state.doc;
    const safeLeftAngle = getEffectiveNodeGrowthAngle(afterUnfoldDoc, opensDrawerId);
    expect(Math.cos(safeLeftAngle)).toBeLessThanOrEqual(0.15);
  });

  it('удерживает левое и правое полушария раздельными на полной 4-веточной карте (Top First bar / Footer / Top Second Bar / Canvas) и выталкивает заметку «Макет» со ствола', () => {
    const doc = createEmptyMapDocument('Новый интерфейс Ayoa');
    const centralId = doc.rootIds[0]!;
    const central = doc.nodes[centralId]!;
    central.geometry.x = 0;
    central.geometry.y = 0;

    // 1. Левое полушарие: Top First bar (с перевёрнутым правым хуком controlPoints) + Footer (с внешней кроной +135° вниз-влево)
    const topFirstBar = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Top First bar',
      x: -160,
      y: -180,
    });
    topFirstBar.geometry.controlPoints = [
      { t: 0.4, offset: -40 },
      { t: 1.35, offset: -95 },
    ];
    doc.nodes[topFirstBar.id] = topFirstBar;
    central.childrenIds.push(topFirstBar.id);

    const tfLeft = createChildNode({
      doc,
      parentId: topFirstBar.id,
      kind: 'organic',
      text: 'Left',
      x: -280,
      y: -360,
    });
    const tfCenter = createChildNode({
      doc,
      parentId: topFirstBar.id,
      kind: 'organic',
      text: 'Center',
      x: -320,
      y: -190,
    });
    const tfRight = createChildNode({
      doc,
      parentId: topFirstBar.id,
      kind: 'organic',
      text: 'Right',
      x: -280,
      y: -40,
    });
    doc.nodes[tfLeft.id] = tfLeft;
    doc.nodes[tfCenter.id] = tfCenter;
    doc.nodes[tfRight.id] = tfRight;
    topFirstBar.childrenIds.push(tfLeft.id, tfCenter.id, tfRight.id);

    for (const [parentNode, labels] of [
      [tfLeft, ['Hamburge Menu', 'Big Plus']],
      [tfCenter, ['Doc Title', 'Save Status', 'Share']],
      [tfRight, ['View Mode', 'AQAL', 'Live P2P']],
    ] as const) {
      labels.forEach((lbl, idx) => {
        const c = createChildNode({
          doc,
          parentId: parentNode.id,
          kind: 'organic',
          text: lbl,
          x: parentNode.geometry.x - 160,
          y: parentNode.geometry.y + (idx - 1) * 44,
        });
        doc.nodes[c.id] = c;
        parentNode.childrenIds.push(c.id);
      });
    }

    const footer = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Footer',
      x: -180,
      y: 120,
    });
    doc.nodes[footer.id] = footer;
    central.childrenIds.push(footer.id);
    ['Zoom', 'Fit', 'Fullscreen'].forEach((lbl, idx) => {
      const c = createChildNode({
        doc,
        parentId: footer.id,
        kind: 'organic',
        text: lbl,
        x: -340,
        y: 100 + idx * 45,
      });
      doc.nodes[c.id] = c;
      footer.childrenIds.push(c.id);
    });

    // 2. Правое полушарие: Top Second Bar (Left Toolbar −140° назад в левое полушарие + Right Toolbar −120° шпилькой вверх) + Canvas
    const topSecondBar = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Top Second Bar',
      x: 200,
      y: -40,
    });
    doc.nodes[topSecondBar.id] = topSecondBar;
    central.childrenIds.push(topSecondBar.id);

    const leftToolbar = createChildNode({
      doc,
      parentId: topSecondBar.id,
      kind: 'organic',
      text: 'Left Toolbar',
      x: 350,
      y: -220,
    });
    const rightToolbar = createChildNode({
      doc,
      parentId: topSecondBar.id,
      kind: 'organic',
      text: 'Right Toolbar',
      x: 360,
      y: 120,
    });
    doc.nodes[leftToolbar.id] = leftToolbar;
    doc.nodes[rightToolbar.id] = rightToolbar;
    topSecondBar.childrenIds.push(leftToolbar.id, rightToolbar.id);

    for (const [parentNode, labels] of [
      [leftToolbar, ['Idea Bank', 'Undo/Redo', 'Add', 'Clean Up']],
      [rightToolbar, ['Search', 'Comments', 'Filter', 'Settings']],
    ] as const) {
      labels.forEach((lbl, idx) => {
        const c = createChildNode({
          doc,
          parentId: parentNode.id,
          kind: 'organic',
          text: lbl,
          x: parentNode.geometry.x + 160,
          y: parentNode.geometry.y + (idx - 1.5) * 44,
        });
        doc.nodes[c.id] = c;
        parentNode.childrenIds.push(c.id);
      });
    }

    const canvasBranch = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Canvas',
      x: 190,
      y: 220,
    });
    doc.nodes[canvasBranch.id] = canvasBranch;
    central.childrenIds.push(canvasBranch.id);

    const editor = createEditorStore(doc);

    // Поворачиваем кроны в конфликтное состояние со скриншота:
    editor.rotateSubtreeCanopy(tfRight.id, (-110 * Math.PI) / 180); // нижний сиблинг стреляет вверх в Center
    editor.rotateSubtreeCanopy(footer.id, (135 * Math.PI) / 180); // внешний поворот вниз-влево (должен сохраниться!)
    editor.rotateSubtreeCanopy(leftToolbar.id, (-140 * Math.PI) / 180); // стреляет влево через ось карты в Top First bar
    editor.rotateSubtreeCanopy(rightToolbar.id, (-120 * Math.PI) / 180); // нижний сиблинг стреляет шпилькой вверх в Left Toolbar

    const maketNoteId = editor.addFreeNode({
      position: { x: -280, y: -190 }, // прямо на месте ветки Center
      text: 'Макет',
      presentation: 'sticky-note',
      startEdit: false,
    });

    editor.cleanUpLayout();
    const cleanDoc = editor.store.state.doc;

    // 1. Внешний поворот Footer (+135° вниз-влево) сохранён, а Left Toolbar выправлен в чистые −90° вверх без захода в левое полушарие
    expect(cleanDoc.nodes[footer.id]!.geometry.growthAngle).toBeCloseTo((135 * Math.PI) / 180, 2);
    expect(cleanDoc.nodes[leftToolbar.id]!.geometry.growthAngle).toBeCloseTo(-Math.PI / 2, 2);

    // 2. Встречные внутренние шпильки (tfRight и rightToolbar) раскрыты в естественный горизонтальный поток своих полушарий
    expect(getEffectiveNodeGrowthAngle(cleanDoc, tfRight.id)).toBeCloseTo(Math.PI, 2);
    expect(getEffectiveNodeGrowthAngle(cleanDoc, rightToolbar.id)).toBeCloseTo(0, 2);

    // 3. Ни один узел левого дерева Top First bar не перелетел в правое полушарие к синему дереву Top Second Bar
    for (const lid of getSubtreeIds(cleanDoc, topFirstBar.id, true)) {
      expect(cleanDoc.nodes[lid]!.geometry.x).toBeLessThan(0);
    }
    for (const rid of getSubtreeIds(cleanDoc, topSecondBar.id, true)) {
      expect(cleanDoc.nodes[rid]!.geometry.x).toBeGreaterThan(0);
    }

    // 4. Заметка «Макет» вытолкнута со стволов и кончиков веток
    const maketPos = cleanDoc.nodes[maketNoteId]!.geometry;
    const centerPos = cleanDoc.nodes[tfCenter.id]!.geometry;
    expect(Math.hypot(maketPos.x - centerPos.x, maketPos.y - centerPos.y)).toBeGreaterThan(36);
  });

  it('сохраняет компактный гармоничный шаг веера (~42–48px) без диагонального √2-раздувания и без вытягивания крайних коротких веток («AI», «Task») в длинные хлысты', () => {
    const buildNineLeafFan = (angleRad?: number) => {
      const doc = createEmptyMapDocument('Fan Harmony');
      const rootId = doc.rootIds[0]!;
      const root = doc.nodes[rootId]!;
      root.geometry.x = 0;
      root.geometry.y = 0;

      const hub = createChildNode({
        doc,
        parentId: rootId,
        kind: 'organic',
        text: 'Right Toolbar',
        x: 200,
        y: 0,
      });
      doc.nodes[hub.id] = hub;
      root.childrenIds.push(hub.id);

      const labels = [
        'AI',
        'Share',
        'Present',
        'Export',
        'Invite',
        'Theme / Appearance',
        'Comments',
        'Attachments',
        'Task',
      ];
      const leafIds: string[] = [];
      labels.forEach((lbl, idx) => {
        const leaf = createChildNode({
          doc,
          parentId: hub.id,
          kind: 'organic',
          text: lbl,
          x: 350,
          y: (idx - 4) * 55,
        });
        doc.nodes[leaf.id] = leaf;
        hub.childrenIds.push(leaf.id);
        leafIds.push(leaf.id);
      });

      const editor = createEditorStore(doc);
      if (angleRad !== undefined) {
        editor.rotateSubtreeCanopy(hub.id, angleRad);
      } else {
        // Включаем 2D-контурный путь через явный угол 0°
        editor.store.state.doc.nodes[hub.id]!.geometry.growthAngle = 0;
      }
      editor.cleanUpLayout();
      return { doc: editor.store.state.doc, hubId: hub.id, leafIds };
    };

    const horiz = buildNineLeafFan(undefined);
    const diag = buildNineLeafFan(-Math.PI / 4); // -45° диагональная крона

    const measureFanSpanAndReach = (res: ReturnType<typeof buildNineLeafFan>, angle: number) => {
      const hubPos = res.doc.nodes[res.hubId]!.geometry;
      const vx = -Math.sin(angle);
      const vy = Math.cos(angle);
      const lats = res.leafIds.map((id) => {
        const p = res.doc.nodes[id]!.geometry;
        return (p.x - hubPos.x) * vx + (p.y - hubPos.y) * vy;
      });
      const span = Math.max(...lats) - Math.min(...lats);
      const aiPos = res.doc.nodes[res.leafIds[0]!]!.geometry;
      const aiChord = Math.hypot(aiPos.x - hubPos.x, aiPos.y - hubPos.y);
      return { span, aiChord };
    };

    const mHoriz = measureFanSpanAndReach(horiz, 0);
    const mDiag = measureFanSpanAndReach(diag, -Math.PI / 4);

    // 1. 9 листьев занимают гармоничные ~430–470px (~54–58px на шаг, +25–30% воздуха для плотных вееров), а не раздутые 750–880px
    expect(mHoriz.span).toBeGreaterThan(415);
    expect(mHoriz.span).toBeLessThan(480);
    expect(mDiag.span).toBeGreaterThan(415);
    expect(mDiag.span).toBeLessThan(480);

    // 2. Диагональная крона -45° имеет ту же плотность, что и горизонтальная 0° (отсутствие √2-раздувания)
    expect(Math.abs(mDiag.span - mHoriz.span)).toBeLessThan(12);

    // 3. Крайняя 2-буквенная ветка «AI» образует аккуратную скруглённую дугу букета (~245–270px), а не 470–650px хлыст
    expect(mDiag.aiChord).toBeLessThan(285);
  });

  it('исключает столкновения текста и стволов в вертикальных кронах (−90°): единое чтение снизу вверх для разной длины («Account settings / AI Settings», «Help and Support / Integrations», «Новая ветка / Folders») и зазор между параллельными стволами «Big Plus → Creation Dialog» vs «Hamburge Menu + LOGO → opens Left Drawer»', () => {
    const doc = createEmptyMapDocument('Vertical Canopy Text & Spine Clearance');
    const rootId = doc.rootIds[0]!;
    const root = doc.nodes[rootId]!;
    root.geometry.x = 0;
    root.geometry.y = 0;

    const topFirstBar = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Top First bar',
      x: -220,
      y: -80,
    });
    doc.nodes[topFirstBar.id] = topFirstBar;
    root.childrenIds.push(topFirstBar.id);

    const leftHub = createChildNode({
      doc,
      parentId: topFirstBar.id,
      kind: 'organic',
      text: 'Left',
      x: -360,
      y: -180,
    });
    leftHub.geometry.growthAngle = -Math.PI / 2;
    doc.nodes[leftHub.id] = leftHub;
    topFirstBar.childrenIds.push(leftHub.id);

    // Левый вертикальный ствол: Big Plus -> Creation Dialog -> [Create New (-145° -> WhiteBoard, TasksBoard, MindMap), Use template]
    const bigPlus = createChildNode({
      doc,
      parentId: leftHub.id,
      kind: 'organic',
      text: 'Big Plus',
      x: -380,
      y: -310,
    });
    bigPlus.geometry.growthAngle = -Math.PI / 2;
    doc.nodes[bigPlus.id] = bigPlus;
    leftHub.childrenIds.push(bigPlus.id);

    const creationDialog = createChildNode({
      doc,
      parentId: bigPlus.id,
      kind: 'organic',
      text: 'Creation Dialog',
      x: -385,
      y: -450,
    });
    creationDialog.geometry.growthAngle = (-145 * Math.PI) / 180;
    doc.nodes[creationDialog.id] = creationDialog;
    bigPlus.childrenIds.push(creationDialog.id);

    const useTemplate = createChildNode({
      doc,
      parentId: creationDialog.id,
      kind: 'organic',
      text: 'Use template',
      x: -510,
      y: -500,
    });
    doc.nodes[useTemplate.id] = useTemplate;
    creationDialog.childrenIds.push(useTemplate.id);

    const createNew = createChildNode({
      doc,
      parentId: creationDialog.id,
      kind: 'organic',
      text: 'Create New',
      x: -495,
      y: -545,
    });
    createNew.geometry.growthAngle = (-145 * Math.PI) / 180;
    doc.nodes[createNew.id] = createNew;
    creationDialog.childrenIds.push(createNew.id);

    for (const [idx, lbl] of ['WhiteBoard', 'TasksBoard', 'MindMap'].entries()) {
      const leaf = createChildNode({
        doc,
        parentId: createNew.id,
        kind: 'organic',
        text: lbl,
        x: -610,
        y: -590 - idx * 38,
      });
      doc.nodes[leaf.id] = leaf;
      createNew.childrenIds.push(leaf.id);
    }

    // Правый вертикальный ствол: Hamburge Menu + LOGO -> opens Left Drawer -> [Bottom, Center, Top, Toppest]
    const hamburge = createChildNode({
      doc,
      parentId: leftHub.id,
      kind: 'organic',
      text: 'Hamburge Menu + LOGO',
      x: -350,
      y: -395,
    });
    hamburge.geometry.growthAngle = -Math.PI / 2;
    doc.nodes[hamburge.id] = hamburge;
    leftHub.childrenIds.push(hamburge.id);

    const opensDrawer = createChildNode({
      doc,
      parentId: hamburge.id,
      kind: 'organic',
      text: 'opens Left Drawer',
      x: -345,
      y: -560,
    });
    opensDrawer.geometry.growthAngle = -Math.PI / 2;
    doc.nodes[opensDrawer.id] = opensDrawer;
    hamburge.childrenIds.push(opensDrawer.id);

    const addVerticalFan = (parentX: number, hubTitle: string, items: string[]) => {
      const hub = createChildNode({
        doc,
        parentId: opensDrawer.id,
        kind: 'organic',
        text: hubTitle,
        x: parentX,
        y: -700,
      });
      hub.geometry.growthAngle = -Math.PI / 2;
      doc.nodes[hub.id] = hub;
      opensDrawer.childrenIds.push(hub.id);

      const ids: string[] = [];
      items.forEach((txt, idx) => {
        const item = createChildNode({
          doc,
          parentId: hub.id,
          kind: 'organic',
          text: txt,
          x: parentX + (idx - (items.length - 1) * 0.5) * 32,
          y: -850,
        });
        doc.nodes[item.id] = item;
        hub.childrenIds.push(item.id);
        ids.push(item.id);
      });
      return { hubId: hub.id, itemIds: ids };
    };

    const bottomFan = addVerticalFan(-470, 'Bottom', [
      'Language',
      'Account settings',
      'AI Settings',
      'User',
    ]);
    const centerFan = addVerticalFan(-360, 'Center', [
      'Help and Support',
      'Integrations',
      "What's new?",
    ]);
    const topFan = addVerticalFan(-250, 'Top', [
      'Home',
      'Новая ветка',
      'Folders',
      'My Planner',
      'Calendar',
    ]);

    const editor = createEditorStore(doc);
    editor.cleanUpLayout();
    const laidDoc = editor.store.state.doc;

    const parseGuidePolyline = (pathD: string) => {
      const coords = pathD
        .trim()
        .split(/[ML]\s*/)
        .filter(Boolean)
        .map((seg) => {
          const [xs, ys] = seg.trim().split(/\s+/);
          return { x: Number(xs), y: Number(ys) };
        });
      const cumLen = [0];
      for (let i = 1; i < coords.length; i++) {
        cumLen.push(
          cumLen[i - 1]! +
            Math.hypot(coords[i]!.x - coords[i - 1]!.x, coords[i]!.y - coords[i - 1]!.y),
        );
      }
      const pointAtDist = (dist: number) => {
        const clamped = Math.max(0, Math.min(cumLen[cumLen.length - 1]!, dist));
        for (let i = 1; i < cumLen.length; i++) {
          if (cumLen[i]! >= clamped) {
            const segLen = Math.max(1e-6, cumLen[i]! - cumLen[i - 1]!);
            const alpha = (clamped - cumLen[i - 1]!) / segLen;
            const p0 = coords[i - 1]!;
            const p1 = coords[i]!;
            const dx = p1.x - p0.x;
            const dy = p1.y - p0.y;
            const dLen = Math.hypot(dx, dy) || 1;
            return {
              x: p0.x + dx * alpha,
              y: p0.y + dy * alpha,
              tx: dx / dLen,
              ty: dy / dLen,
            };
          }
        }
        const last = coords[coords.length - 1]!;
        return { x: last.x, y: last.y, tx: 0, ty: -1 };
      };
      return { pointAtDist, totalLen: cumLen[cumLen.length - 1]! };
    };

    // Извлекает реальные точки капота глифов <textPath> (середина высоты букв над базовой линией) и точки ствола Безье
    const sampleBranchVisualInk = (nodeId: string) => {
      const n = laidDoc.nodes[nodeId]!;
      const p = laidDoc.nodes[n.parentId!]!;
      const curve = computeBranchCurve(
        n,
        p,
        laidDoc.settings.organicness,
        laidDoc.settings.branchSteepness,
      );
      const midTan = evalCubicTangent(curve, 0.7);
      const leftSide = resolveOrganicTextLeftSide(curve, midTan, p.geometry.growthAngle);
      const guide = computeOrganicTextGuide(
        n,
        p,
        curve,
        laidDoc.settings.branchThickness,
        n.text,
        laidDoc.nodes,
      );
      const poly = parseGuidePolyline(guide.pathD);
      const textW = estimateTextWidth(
        n.text,
        n.style.fontSize,
        n.style.fontFamily,
        n.style.bold,
        n.style.italic,
      );

      const glyphCapPoints: Array<{ x: number; y: number }> = [];
      const halfCap = n.style.fontSize * 0.45;
      for (let k = 0; k <= 10; k++) {
        const s = guide.startOffsetPx - textW * 0.46 + (textW * 0.92 * k) / 10;
        const gp = poly.pointAtDist(s);
        // Нормаль от базовой линии к верхушке букв в направлении чтения пути <textPath>
        const capNx = gp.ty;
        const capNy = -gp.tx;
        glyphCapPoints.push({
          x: gp.x + capNx * halfCap,
          y: gp.y + capNy * halfCap,
        });
      }

      const stemPoints: Array<{ x: number; y: number }> = [];
      for (let k = 2; k <= 10; k++) {
        stemPoints.push(evalCubic(curve, k / 10));
      }

      return { leftSide, glyphCapPoints, stemPoints };
    };

    // 1. Все ветви внутри вертикальных (-90°) вееров Bottom, Center, Top читаются единообразно снизу вверх (leftSide === false)
    //    и не имеют пересечений глифов одной ветви со стволом или глифами соседней ветви разной длины
    for (const fan of [bottomFan, centerFan, topFan]) {
      const samples = fan.itemIds.map((id) => sampleBranchVisualInk(id));
      for (const s of samples) {
        expect(s.leftSide).toBe(false);
        // Текст действительно идёт снизу вверх (конец фразы выше начала по оси Y)
        expect(s.glyphCapPoints[s.glyphCapPoints.length - 1]!.y).toBeLessThan(
          s.glyphCapPoints[0]!.y - 20,
        );
      }

      for (let i = 1; i < samples.length; i++) {
        const leftSib = samples[i - 1]!;
        const rightSib = samples[i]!;
        let minGlyphToLeftStem = Number.POSITIVE_INFINITY;
        for (const gp of rightSib.glyphCapPoints) {
          for (const sp of leftSib.stemPoints) {
            minGlyphToLeftStem = Math.min(minGlyphToLeftStem, Math.hypot(gp.x - sp.x, gp.y - sp.y));
          }
          for (const lgp of leftSib.glyphCapPoints) {
            minGlyphToLeftStem = Math.min(
              minGlyphToLeftStem,
              Math.hypot(gp.x - lgp.x, gp.y - lgp.y),
            );
          }
        }
        expect(minGlyphToLeftStem).toBeGreaterThan(15);
      }
    }

    // 2. Два параллельных вертикальных ствола под Left («Big Plus -> Creation Dialog» слева и «Hamburge Menu + LOGO -> opens Left Drawer» справа)
    //    разведены по горизонтали так, что вертикальный текст «Hamburge Menu + LOGO» и «opens Left Drawer» не задевает ни розетку Big Plus, ни Creation Dialog
    const laidBigPlus = laidDoc.nodes[bigPlus.id]!;
    const laidCreation = laidDoc.nodes[creationDialog.id]!;
    const laidHamburge = laidDoc.nodes[hamburge.id]!;
    const laidOpens = laidDoc.nodes[opensDrawer.id]!;

    expect(laidHamburge.geometry.x - laidBigPlus.geometry.x).toBeGreaterThanOrEqual(48);
    expect(laidOpens.geometry.x - laidCreation.geometry.x).toBeGreaterThanOrEqual(48);

    const bigPlusInk = sampleBranchVisualInk(bigPlus.id);
    const creationInk = sampleBranchVisualInk(creationDialog.id);
    const hamburgeInk = sampleBranchVisualInk(hamburge.id);
    const opensInk = sampleBranchVisualInk(opensDrawer.id);

    expect(bigPlusInk.leftSide).toBe(false);
    expect(creationInk.leftSide).toBe(false);
    expect(hamburgeInk.leftSide).toBe(false);
    expect(opensInk.leftSide).toBe(false);

    const leftSpineObstacles = [
      ...bigPlusInk.stemPoints,
      ...bigPlusInk.glyphCapPoints,
      ...creationInk.stemPoints,
      ...creationInk.glyphCapPoints,
      getOutwardGizmoAnchor(laidBigPlus, laidDoc.nodes[leftHub.id]),
      getOutwardGizmoAnchor(laidCreation, laidBigPlus),
    ];
    const rightSpineGlyphs = [...hamburgeInk.glyphCapPoints, ...opensInk.glyphCapPoints];

    let minSpineClearance = Number.POSITIVE_INFINITY;
    for (const gp of rightSpineGlyphs) {
      for (const obs of leftSpineObstacles) {
        minSpineClearance = Math.min(minSpineClearance, Math.hypot(gp.x - obs.x, gp.y - obs.y));
      }
    }
    expect(minSpineClearance).toBeGreaterThan(20);
  });

  it('сохраняет намеренный горизонтальный поворот дочерней кроны (opens Left Drawer → 180°) внутри наклонного родителя (Left → −135°) при автовыравнивании MagicWand без возврата в наклонное положение', () => {
    const doc = createEmptyMapDocument('Horizontal Sub-Canopy Preservation');
    const rootId = doc.rootIds[0]!;
    const root = doc.nodes[rootId]!;
    root.geometry.x = 0;
    root.geometry.y = 0;

    const topFirstBar = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Top First bar',
      x: -220,
      y: -80,
    });
    doc.nodes[topFirstBar.id] = topFirstBar;
    root.childrenIds.push(topFirstBar.id);

    const leftHub = createChildNode({
      doc,
      parentId: topFirstBar.id,
      kind: 'organic',
      text: 'Left',
      x: -360,
      y: -180,
    });
    doc.nodes[leftHub.id] = leftHub;
    topFirstBar.childrenIds.push(leftHub.id);

    // Верхний хребет: Hamburge Menu + LOGO -> opens Left Drawer -> [Toppest, Top, Center, Bottom]
    const hamburge = createChildNode({
      doc,
      parentId: leftHub.id,
      kind: 'organic',
      text: 'Hamburge Menu + LOGO',
      x: -520,
      y: -260,
    });
    doc.nodes[hamburge.id] = hamburge;
    leftHub.childrenIds.push(hamburge.id);

    const opensDrawer = createChildNode({
      doc,
      parentId: hamburge.id,
      kind: 'organic',
      text: 'opens Left Drawer',
      x: -680,
      y: -260,
    });
    doc.nodes[opensDrawer.id] = opensDrawer;
    hamburge.childrenIds.push(opensDrawer.id);

    const drawerChildIds: string[] = [];
    const drawerGroups = [
      ['Toppest', ['Logo Improved']],
      ['Top', ['Calendar', 'My Planner', 'Folders', 'Новая ветка', 'Home']],
      ['Center', ["What's new?", 'Integrations', 'Help and Support']],
      ['Bottom', ['User', 'AI Settings', 'Language', 'Account settings']],
    ] as const;
    for (const [idx, group] of drawerGroups.entries()) {
      const sub = createChildNode({
        doc,
        parentId: opensDrawer.id,
        kind: 'organic',
        text: group[0],
        x: -820,
        y: -380 + idx * 90,
      });
      doc.nodes[sub.id] = sub;
      opensDrawer.childrenIds.push(sub.id);
      drawerChildIds.push(sub.id);
      group[1].forEach((lbl, lIdx) => {
        const leaf = createChildNode({
          doc,
          parentId: sub.id,
          kind: 'organic',
          text: lbl,
          x: -960,
          y: sub.geometry.y + (lIdx - 1) * 36,
        });
        doc.nodes[leaf.id] = leaf;
        sub.childrenIds.push(leaf.id);
      });
    }

    // Нижний хребет: Big Plus -> Creation Dialog -> [Create New -> (MindMap, TasksBoard, WhiteBoard), Use template]
    const bigPlus = createChildNode({
      doc,
      parentId: leftHub.id,
      kind: 'organic',
      text: 'Big Plus',
      x: -500,
      y: -140,
    });
    doc.nodes[bigPlus.id] = bigPlus;
    leftHub.childrenIds.push(bigPlus.id);

    const creationDialog = createChildNode({
      doc,
      parentId: bigPlus.id,
      kind: 'organic',
      text: 'Creation Dialog',
      x: -640,
      y: -140,
    });
    doc.nodes[creationDialog.id] = creationDialog;
    bigPlus.childrenIds.push(creationDialog.id);

    const createNew = createChildNode({
      doc,
      parentId: creationDialog.id,
      kind: 'organic',
      text: 'Create New',
      x: -780,
      y: -165,
    });
    doc.nodes[createNew.id] = createNew;
    creationDialog.childrenIds.push(createNew.id);

    for (const [idx, lbl] of ['MindMap', 'TasksBoard', 'WhiteBoard'].entries()) {
      const leaf = createChildNode({
        doc,
        parentId: createNew.id,
        kind: 'organic',
        text: lbl,
        x: -910,
        y: -195 + idx * 36,
      });
      doc.nodes[leaf.id] = leaf;
      createNew.childrenIds.push(leaf.id);
    }

    const useTemplate = createChildNode({
      doc,
      parentId: creationDialog.id,
      kind: 'organic',
      text: 'Use template',
      x: -780,
      y: -110,
    });
    doc.nodes[useTemplate.id] = useTemplate;
    creationDialog.childrenIds.push(useTemplate.id);

    const editor = createEditorStore(doc);

    // 1. Поворачиваем родительский узел Left наклонно вверх-влево (-135°),
    //    а затем поворачиваем opens Left Drawer (и Creation Dialog) обратно ГОРИЗОНТАЛЬНО (180°)
    editor.rotateSubtreeCanopy(leftHub.id, (-135 * Math.PI) / 180);
    editor.rotateSubtreeCanopy(creationDialog.id, Math.PI);
    editor.rotateSubtreeCanopy(opensDrawer.id, Math.PI);

    // 2. Запускаем автовыравнивание (MagicWand)
    editor.cleanUpLayout();

    const laidDoc = editor.store.state.doc;

    // Угол Left остаётся -135°, а opens Left Drawer и Creation Dialog ОБЯЗАНЫ остаться горизонтальными (180°, |cos| > 0.99)
    expect(getEffectiveNodeGrowthAngle(laidDoc, leftHub.id)).toBeCloseTo((-135 * Math.PI) / 180, 2);
    expect(Math.cos(getEffectiveNodeGrowthAngle(laidDoc, opensDrawer.id))).toBeLessThan(-0.99);
    expect(Math.abs(Math.sin(getEffectiveNodeGrowthAngle(laidDoc, opensDrawer.id)))).toBeLessThan(0.03);
    expect(Math.cos(getEffectiveNodeGrowthAngle(laidDoc, creationDialog.id))).toBeLessThan(-0.99);

    for (const cid of drawerChildIds) {
      expect(Math.cos(getEffectiveNodeGrowthAngle(laidDoc, cid))).toBeLessThan(-0.99);
      expect(laidDoc.nodes[cid]!.geometry.x).toBeLessThan(
        laidDoc.nodes[opensDrawer.id]!.geometry.x - 80,
      );
    }

    // Вход ствола opens Left Drawer перпендикулярен её горизонтальной кроне (горизонтальная касательная (-1, 0))
    const opensCurve = computeBranchCurve(
      laidDoc.nodes[opensDrawer.id]!,
      laidDoc.nodes[hamburge.id]!,
      laidDoc.settings.organicness,
      laidDoc.settings.branchSteepness,
    );
    const opensArrivalTan = evalCubicTangent(opensCurve, 0.999);
    expect(opensArrivalTan.x).toBeLessThan(-0.995);
    expect(Math.abs(opensArrivalTan.y)).toBeLessThan(0.04);

    // Оба горизонтальных поддерева разведены по вертикали без наложений
    const opensIds = getSubtreeIds(laidDoc, opensDrawer.id, false);
    const creationIds = getSubtreeIds(laidDoc, creationDialog.id, false);
    const maxOpensY = Math.max(...opensIds.map((id) => laidDoc.nodes[id]!.geometry.y));
    const minCreationY = Math.min(...creationIds.map((id) => laidDoc.nodes[id]!.geometry.y));
    expect(maxOpensY).toBeLessThan(minCreationY - 12);

    // 3. Даже если нижний сосед Creation Dialog НЕ был повёрнут (остался -135°),
    //    горизонтальный поворот opens Left Drawer (180°) всё равно сохраняется при автовыравнивании
    editor.rotateSubtreeCanopy(creationDialog.id, (-135 * Math.PI) / 180);
    editor.cleanUpLayout();
    const laidDoc2 = editor.store.state.doc;
    expect(Math.cos(getEffectiveNodeGrowthAngle(laidDoc2, opensDrawer.id))).toBeLessThan(-0.99);
    expect(Math.abs(Math.sin(getEffectiveNodeGrowthAngle(laidDoc2, opensDrawer.id)))).toBeLessThan(
      0.03,
    );
  });
});
