import { branchBadgePositions } from '../../core/geometry/branchBadges';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeRelationshipCurve,
  computeVisibleRelationshipCurve,
  projectPointToRelationshipCurvature,
} from '../../core/geometry/annotations';
import {
  absControlPointToRel,
  computeBranchCurve,
  evalCubic,
  getNodeExitDirection,
  relControlPointToAbs,
} from '../../core/geometry/bezier';
import {
  BOX_ROLE_PRESETS,
  BOX_SHAPES,
  CENTRAL_SHAPES,
  buildBoxShapeGeometry,
  buildCentralShapeGeometry,
  getBoxAnchorInsetX,
} from '../../core/geometry/boxShapes';
import { computeTaperedBranchPath, getBranchWidths } from '../../core/geometry/taperedPolygon';
import {
  getBrowserVisualViewportScale,
  shouldAllowBrowserPinchZoomOut,
} from '../../core/geometry/viewportZoomGuard';
import {
  computeCentralDimensions,
  computeDisplayBranchCurve,
  computeOrganicTextGuide,
  computeSpeedPillMetrics,
  computeTextPathD,
  estimateTextWidth,
  isLeftHemisphere,
} from '../../core/geometry/textLayout';
import { measureVisibleTreeBounds2D } from '../../core/layout/smartLayout';
import { createEmptyMapDocument } from '../../core/model/document';
import {
  DEFAULT_APP_SETTINGS,
  appSettingsStore,
  resetAppSettings,
  updateAppSettings,
} from '../../core/store/appSettingsStore';
import { createEditorStore } from '../../core/store/editorStore';
import { renderPreviewSvg, renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { importImxArchive } from '../../io/imx/imxImporter';
import { mapRepository } from '../../io/storage/mapRepository';

describe('Индикаторы органической ветви', () => {
  it('следуют изгибу, обходят кнопки и не перекрывают друг друга', () => {
    const curve = {
      p0: { x: 0, y: 0 }, c1: { x: 0, y: 130 },
      c2: { x: 100, y: 200 }, p3: { x: 200, y: 200 },
    };
    const widths = { startWidth: 20, endWidth: 4 };
    const buttons = [{ x: 175, y: 211, radius: 15 }];
    const points = branchBadgePositions(curve, widths, false, 5, 1, 24, buttons);
    expect(points).toHaveLength(5);
    expect(points[0]!.x).toBeLessThan(150);
    expect(points[4]!.y).toBeLessThan(points[0]!.y - 20);
    for (const [i, point] of points.entries()) {
      expect(Math.hypot(point.x - 175, point.y - 211)).toBeGreaterThanOrEqual(30);
      for (const other of points.slice(0, i)) {
        expect(Math.abs(point.x - other.x) >= 23 || Math.abs(point.y - other.y) >= 21).toBe(true);
      }
    }
  });

  it('переносит значки на короткой вертикальной ветви на сторону без текста', () => {
    const curve = {
      p0: { x: 0, y: 0 }, c1: { x: 0, y: 4 },
      c2: { x: 0, y: 8 }, p3: { x: 0, y: 12 },
    };
    const points = branchBadgePositions(curve, { startWidth: 4, endWidth: 4 }, true, 3, 1, 11, []);
    expect(points.map(p => p.x)).toEqual([15, 38, 61]);
  });
});

describe('Geometry Kernel & Editor Store (Undo/Redo + Transactions + SmartLayout)', () => {
  it.each([-1, 1])('добавляет ветку центра в свободную четверть без сдвига соседей (знак Y %i)', (sign) => {
    const doc = createEmptyMapDocument('Trexwallet');
    const rootId = doc.rootIds[0]!;
    const root = doc.nodes[rootId]!;
    root.geometry.x = 450;
    root.geometry.y = 310;
    const editor = createEditorStore(doc);
    const back = editor.addChildNode(rootId, 'organic', {
      text: 'Бэк', position: { x: 250, y: 210 }, startEdit: false,
    })!;
    editor.addChildNode(back, 'organic', { text: 'VPS', startEdit: false });
    const front = editor.addChildNode(rootId, 'organic', {
      text: 'Фронт', position: { x: 800, y: 310 + sign * 160 }, startEdit: false,
    })!;
    const before = editor.store.state.doc.nodes;
    const id = editor.addChildNode(rootId, 'organic')!;
    const after = editor.store.state.doc.nodes;
    expect(after[id]!.geometry.x).toBeGreaterThan(root.geometry.x);
    expect((after[id]!.geometry.y - root.geometry.y) * sign).toBeLessThan(-100);
    expect(after[id]!.geometry.quadrantSlot).toBeUndefined();
    expect(after[front]!.geometry).toEqual(before[front]!.geometry);
    expect(after[back]!.geometry).toEqual(before[back]!.geometry);

    // Следующая ветка занимает свободную нижнюю четверть слева.
    editor.stopEditing();
    const left = editor.addChildNode(rootId, 'box')!;
    const box = editor.store.state.doc.nodes[left]!;
    expect(box.geometry.x).toBeLessThan(root.geometry.x);
    expect(box.geometry.y).toBeGreaterThan(root.geometry.y + 100);
  });

  it('обрезает дугу по обводкам обоих эллипсов и сохраняет привязку ручки изгиба', () => {
    const editor = createEditorStore(createEmptyMapDocument('Платёжный шлюз'));
    const targetId = editor.addCentralIdea({ x: 340, y: -750 }, 'Касса');
    const doc = editor.store.state.doc;
    const source = doc.nodes[doc.rootIds[0]!]!;
    const target = doc.nodes[targetId]!;
    const full = computeRelationshipCurve(source, target, -60);
    const { curve, midPoint } = computeVisibleRelationshipCurve(doc, source, target, -60);
    for (const [node, tip] of [[source, curve.p0], [target, curve.p3]] as const) {
      const { width, height } = computeCentralDimensions(node);
      const dx = tip.x - node.geometry.x;
      const dy = tip.y - node.geometry.y;
      expect(Math.hypot(dx / (width / 2 + 4), dy / (height / 2 + 4))).toBeGreaterThan(1);
      expect(Math.hypot(dx / (width / 2 + 6), dy / (height / 2 + 6))).toBeLessThan(1);
    }
    expect(midPoint).toEqual(full.midPoint);
    expect(projectPointToRelationshipCurvature(source, target, midPoint)).toBe(-60);
    const reverse = computeVisibleRelationshipCurve(doc, target, source, 60);
    for (const t of [0, 0.25, 0.5, 1]) {
      const point = evalCubic(curve, t);
      const other = evalCubic(reverse.curve, 1 - t);
      expect(point.x).toBeCloseTo(other.x, 5);
      expect(point.y).toBeCloseTo(other.y, 5);
    }
  });

  it('учитывает поворот и размеры блока, оставляет открытый кончик органической ветки', () => {
    const editor = createEditorStore(createEmptyMapDocument());
    const root = editor.store.state.doc.rootIds[0]!;
    const id = editor.addChildNode(root, 'box', { startEdit: false })!;
    const branchId = editor.addChildNode(root, 'organic', { startEdit: false })!;
    const doc = editor.store.state.doc;
    const box = doc.nodes[id]!;
    const label = doc.nodes[branchId]!;
    const rotated = { ...box, geometry: {
      x: 400, y: 0, rotation: 90, width: 200, height: 80, userSized: true,
    } };
    const source = { ...label, geometry: { x: 0, y: 0 } };
    const { curve } = computeVisibleRelationshipCurve(doc, source, rotated, 0);
    expect(curve.p0).toEqual({ x: 0, y: 0 });
    expect(curve.p3.x).toBeCloseTo(357.5, 2);
    expect(curve.p3.y).toBe(0);
  });

  it('обратимо переводит относительные и абсолютные контрольные точки Безье', () => {
    const p0 = { x: 100, y: 200 };
    const p3 = { x: 420, y: 120 };
    const rel = { t: 0.32, offset: -28.5 };

    const abs = relControlPointToAbs(p0, p3, rel);
    const roundTrip = absControlPointToRel(p0, p3, abs);

    expect(roundTrip.t).toBeCloseTo(rel.t, 5);
    expect(roundTrip.offset).toBeCloseTo(rel.offset, 5);
  });

  it('строит замкнутый сужающийся полигон и разворачивает textPath в левом полушарии', () => {
    const doc = createEmptyMapDocument('Тест');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;

    const leftBranchId = editor.addChildNode(rootId, 'organic', {
      position: { x: -240, y: -60 },
      text: 'Левая ветка',
    })!;
    const rightBranchId = editor.addChildNode(rootId, 'organic', {
      position: { x: 240, y: -60 },
      text: 'Правая ветка',
    })!;

    const state = editor.store.state.doc;
    const root = state.nodes[rootId]!;
    const leftCurve = computeBranchCurve(state.nodes[leftBranchId]!, root);
    const rightCurve = computeBranchCurve(state.nodes[rightBranchId]!, root);

    expect(isLeftHemisphere(leftCurve)).toBe(true);
    expect(isLeftHemisphere(rightCurve)).toBe(false);

    const leftPath = computeTextPathD(leftCurve);
    expect(leftPath.startsWith(`M ${leftCurve.p3.x.toFixed(2)}`)).toBe(true);

    const poly = computeTaperedBranchPath(rightCurve, 35, 5, 24);
    expect(poly.startsWith('M ')).toBe(true);
    expect(poly.endsWith('Z')).toBe(true);
  });

  it('поддерживает более 100 шагов Undo/Redo и группирует drag-транзакцию в один шаг', () => {
    const editor = createEditorStore(createEmptyMapDocument('История'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const childId = editor.addChildNode(rootId, 'organic', { text: 'Шаг 0' })!;

    for (let i = 1; i <= 115; i++) {
      editor.updateNodeText(childId, `Шаг ${i}`);
    }
    expect(editor.store.state.past.length).toBeGreaterThanOrEqual(115);

    // 105 откатов подряд
    for (let i = 0; i < 105; i++) {
      editor.undo();
    }
    expect(editor.store.state.doc.nodes[childId]?.text).toBe('Шаг 10');

    editor.redo();
    expect(editor.store.state.doc.nodes[childId]?.text).toBe('Шаг 11');

    // Drag-транзакция из 20 кадров должна записать ровно 1 шаг истории
    const historyBeforeDrag = editor.store.state.past.length;
    editor.beginTransaction('Перетаскивание');
    for (let step = 0; step < 20; step++) {
      editor.moveNodeBy(childId, 5, 3, true);
    }
    editor.commitTransaction();
    expect(editor.store.state.past.length).toBe(historyBeforeDrag + 1);
  });

  it('сохраняет координаты закреплённых (pinned) веток при Clean Up раскладке', () => {
    const editor = createEditorStore(createEmptyMapDocument('Раскладка'));
    const rootId = editor.store.state.doc.rootIds[0]!;

    const pinnedId = editor.addChildNode(rootId, 'organic', {
      position: { x: 333, y: -177 },
      text: 'Закреплена',
    })!;
    const freeId = editor.addChildNode(rootId, 'box', {
      position: { x: 333, y: -175 },
      text: 'Свободный блок',
    })!;

    editor.togglePin(pinnedId);
    const pinnedBefore = { ...editor.store.state.doc.nodes[pinnedId]!.geometry };

    editor.cleanUpLayout();

    const pinnedAfter = editor.store.state.doc.nodes[pinnedId]!.geometry;
    const freeAfter = editor.store.state.doc.nodes[freeId]!.geometry;

    expect(pinnedAfter.x).toBe(pinnedBefore.x);
    expect(pinnedAfter.y).toBe(pinnedBefore.y);
    expect(freeAfter.y).not.toBe(-175);
  });

  it('зеркально разворачивает поддерево при переносе ветки в другое полушарие (кейс Cognitive Architecture)', () => {
    const imxPath = resolve(
      __dirname,
      '../../../fixtures/imx/Research_Notes_v7.imx',
    );
    const { document: doc } = importImxArchive(
      new Uint8Array(readFileSync(imxPath)),
      'Research_Notes_v7.imx',
    );
    const editor = createEditorStore(doc);

    const authorNode = Object.values(editor.store.state.doc.nodes).find(
      (n) => n.text.trim() === 'Cognitive Architecture',
    )!;
    const root = editor.store.state.doc.nodes[doc.rootIds[0]!]!;

    // Изначально Author Theory справа от центра, и все 3 её дочерние ветки смотрят вправо
    expect(authorNode.geometry.x).toBeGreaterThan(root.geometry.x);
    const initialChildOffsets = authorNode.childrenIds.map((cid) => {
      const c = editor.store.state.doc.nodes[cid]!;
      expect(c.geometry.x).toBeGreaterThan(authorNode.geometry.x);
      return c.geometry.x - authorNode.geometry.x;
    });

    // Перетаскиваем Author Theory влево-вверх за центральную идею по кадрам транзакции
    const targetX = root.geometry.x - 420;
    const targetY = root.geometry.y - 460;
    const totalDx = targetX - authorNode.geometry.x;
    const totalDy = targetY - authorNode.geometry.y;

    editor.beginTransaction('Перенос Author Theory влево');
    for (let i = 0; i < 10; i++) {
      editor.moveNodeBy(authorNode.id, totalDx / 10, totalDy / 10, true);
    }
    editor.commitTransaction();

    const movedDoc = editor.store.state.doc;
    const movedAuthor = movedDoc.nodes[authorNode.id]!;
    expect(getNodeExitDirection(movedDoc, authorNode.id)).toBe(-1);

    // Все дочерние ветки обязаны зеркально развернуться влево с сохранением длин полок
    movedAuthor.childrenIds.forEach((cid, idx) => {
      const c = movedDoc.nodes[cid]!;
      expect(c.geometry.x).toBeLessThan(movedAuthor.geometry.x);
      expect(movedAuthor.geometry.x - c.geometry.x).toBeCloseTo(initialChildOffsets[idx]!, 4);
    });

    // Undo полностью возвращает ветку и её поддерево в исходное правое положение
    editor.undo();
    const restoredDoc = editor.store.state.doc;
    const restoredAuthor = restoredDoc.nodes[authorNode.id]!;
    restoredAuthor.childrenIds.forEach((cid, idx) => {
      const c = restoredDoc.nodes[cid]!;
      expect(c.geometry.x - restoredAuthor.geometry.x).toBeCloseTo(initialChildOffsets[idx]!, 4);
    });
  });

  it('разворачивает поддерево по знаку X конечного вектора C2 -> P3 при изгибе контрольной точкой', () => {
    const editor = createEditorStore(createEmptyMapDocument('Касательная C2 -> P3'));
    const rootId = editor.store.state.doc.rootIds[0]!;

    // Родительская ветка справа от центра (x = +300, y = -120)
    const parentBranchId = editor.addChildNode(rootId, 'organic', {
      position: { x: 300, y: -120 },
      text: 'Родитель',
      startEdit: false,
    })!;
    const childAId = editor.addChildNode(parentBranchId, 'organic', {
      position: { x: 480, y: -150 },
      text: 'Подветка А',
      startEdit: false,
    })!;
    const grandChildId = editor.addChildNode(childAId, 'organic', {
      position: { x: 630, y: -150 },
      text: 'Внучатая ветка',
      startEdit: false,
    })!;

    const initialChildX = editor.store.state.doc.nodes[childAId]!.geometry.x;
    const initialGrandChildX = editor.store.state.doc.nodes[grandChildId]!.geometry.x;
    expect(getNodeExitDirection(editor.store.state.doc, parentBranchId)).toBe(1);

    // Выгибаем контрольную точку C2 правее кончика P3 (x = 460 > 300),
    // так что конечная линия C2 -> P3 входит в кончик справа налево (знак X < 0)
    editor.updateControlPoint(parentBranchId, 1, { x: 460, y: -120 });

    const bentDoc = editor.store.state.doc;
    const parentAfterBend = bentDoc.nodes[parentBranchId]!;
    const childAfterBend = bentDoc.nodes[childAId]!;
    const grandChildAfterBend = bentDoc.nodes[grandChildId]!;

    expect(parentAfterBend.geometry.x).toBe(300); // Сам кончик остался справа от центра
    expect(getNodeExitDirection(bentDoc, parentBranchId)).toBe(-1); // Но C2 -> P3 смотрит влево!
    expect(childAfterBend.geometry.x).toBeCloseTo(2 * 300 - initialChildX, 4);
    expect(grandChildAfterBend.geometry.x).toBeCloseTo(2 * 300 - initialGrandChildX, 4);

    // Добавление новой дочерней ветки через Tab / пульт тоже идёт влево по C2 -> P3
    const newChildId = editor.addChildNode(parentBranchId, 'organic', {
      text: 'Новая по касательной',
      startEdit: false,
    })!;
    expect(editor.store.state.doc.nodes[newChildId]!.geometry.x).toBeLessThan(300);

    // Сброс контрольных точек возвращает касательную вправо и разворачивает всё поддерево обратно вправо
    editor.resetControlPoints(parentBranchId);
    const resetDoc = editor.store.state.doc;
    expect(getNodeExitDirection(resetDoc, parentBranchId)).toBe(1);
    expect(resetDoc.nodes[childAId]!.geometry.x).toBeCloseTo(initialChildX, 4);
    expect(resetDoc.nodes[grandChildId]!.geometry.x).toBeCloseTo(initialGrandChildX, 4);
    expect(resetDoc.nodes[newChildId]!.geometry.x).toBeGreaterThan(300);
  });

  it('масштабирует, вращает и зеркалирует изображения на ветке с поддержкой Undo и SVG-экспорта', () => {
    const editor = createEditorStore(createEmptyMapDocument('Картинки'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const branchId = editor.addChildNode(rootId, 'organic', {
      position: { x: 260, y: -80 },
      text: 'Ветка с фото',
      startEdit: false,
    })!;

    editor.registerAssetAndAttach(
      branchId,
      {
        id: 'asset-photo-1',
        mimeType: 'image/png',
        byteSize: 128,
        width: 200,
        height: 300,
      },
      'branch',
    );

    const attached = editor.store.state.doc.nodes[branchId]!.attachments.branchImages[0]!;
    expect(attached).toBeDefined();

    // Транзакция масштабирования + поворота на 30°
    editor.beginTransaction('Ресайз и поворот фото');
    editor.updateBranchImage(
      branchId,
      attached.id,
      { width: 240, height: 360, offsetX: 35, rotation: 30 },
      true,
    );
    editor.commitTransaction();

    const updated = editor.store.state.doc.nodes[branchId]!.attachments.branchImages[0]!;
    expect(updated.width).toBe(240);
    expect(updated.height).toBe(360);
    expect(updated.offsetX).toBe(35);
    expect(updated.rotation).toBe(30);

    // В SVG-экспорте присутствует rotate(30.00)
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const svg = renderStandaloneSvg(editor.store.state.doc, { 'asset-photo-1': fakePng });
    expect(svg).toContain('rotate(30.00)');

    // При переносе ветки через центр влево offsetX и угол поворота зеркалируются
    editor.moveNodeBy(branchId, -520, 0);
    const mirrored = editor.store.state.doc.nodes[branchId]!.attachments.branchImages[0]!;
    expect(mirrored.offsetX).toBe(-35);
    expect(mirrored.rotation).toBe(-30);

    // Undo возвращает ветку и фото обратно
    editor.undo();
    const afterUndoMove = editor.store.state.doc.nodes[branchId]!.attachments.branchImages[0]!;
    expect(afterUndoMove.offsetX).toBe(35);
    expect(afterUndoMove.rotation).toBe(30);
  });

  it('выделяет ряд одноранговых ветвей через Shift и произвольные узлы/связи через Cmd с групповыми операциями', () => {
    const editor = createEditorStore(createEmptyMapDocument('Мультивыделение'));
    const rootId = editor.store.state.doc.rootIds[0]!;

    const groupParentId = editor.addChildNode(rootId, 'organic', {
      position: { x: 240, y: 0 },
      text: 'Группа',
      startEdit: false,
    })!;
    const s1 = editor.addChildNode(groupParentId, 'organic', {
      position: { x: 420, y: -120 },
      text: 'Элемент 1',
      startEdit: false,
    })!;
    const s2 = editor.addChildNode(groupParentId, 'organic', {
      position: { x: 420, y: -40 },
      text: 'Элемент 2',
      startEdit: false,
    })!;
    const s3 = editor.addChildNode(groupParentId, 'organic', {
      position: { x: 420, y: 40 },
      text: 'Элемент 3',
      startEdit: false,
    })!;
    const s4 = editor.addChildNode(groupParentId, 'organic', {
      position: { x: 420, y: 120 },
      text: 'Элемент 4',
      startEdit: false,
    })!;
    const otherBranch = editor.addChildNode(rootId, 'organic', {
      position: { x: -240, y: 0 },
      text: 'Другая ветка',
      startEdit: false,
    })!;
    const relId = editor.addRelationship(s1, otherBranch, 'Связь')!;

    // 1. Shift-диапазон одноранговых ветвей: от s1 до s4 -> [s1, s2, s3, s4]
    editor.selectNode(s1);
    editor.selectSiblingRange(s4);
    expect(editor.store.state.selectedNodeIds).toEqual([s1, s2, s3, s4]);

    // Сужение диапазона от того же якоря (s1 -> s2) работает без потери якоря
    editor.selectSiblingRange(s2);
    expect(editor.store.state.selectedNodeIds).toEqual([s1, s2]);

    // Обратный порядок: якорь s4 -> Shift+клик s2 -> [s2, s3, s4]
    editor.selectNode(s4);
    editor.selectSiblingRange(s2);
    expect(editor.store.state.selectedNodeIds).toEqual([s2, s3, s4]);

    // 2. Cmd-добавление произвольного узла из другой ветки и связи
    editor.toggleNodeSelection(otherBranch);
    expect(editor.store.state.selectedNodeIds).toEqual([s2, s3, s4, otherBranch]);

    // Повторный Cmd-клик по s3 снимает выделение только с s3
    editor.toggleNodeSelection(s3);
    expect(editor.store.state.selectedNodeIds).toEqual([s2, s4, otherBranch]);

    // Cmd-клик по стрелке связи добавляет её в selectedRelIds не сбрасывая ветки
    editor.selectRelationship(relId, true);
    expect(editor.store.state.selectedRelIds).toEqual([relId]);
    expect(editor.store.state.selectedNodeIds).toEqual([s2, s4, otherBranch]);

    // 3. Групповое перемещение не двигает дочернюю ветку дважды, если выделены родитель + потомок
    editor.setSelectedNodes([groupParentId, s1]);
    const s1BeforeX = editor.store.state.doc.nodes[s1]!.geometry.x;
    editor.moveNodesBy([groupParentId, s1], 50, 20);
    expect(editor.store.state.doc.nodes[s1]!.geometry.x).toBeCloseTo(s1BeforeX + 50, 4);

    // 4. Групповая стилизация и удаление в один шаг Undo
    editor.setSelectedNodes([s2, s3, s4]);
    editor.setBranchesColor([s2, s3, s4], '#d0103a');
    expect(editor.store.state.doc.nodes[s2]!.style.branchColor).toBe('#d0103a');
    expect(editor.store.state.doc.nodes[s3]!.style.branchColor).toBe('#d0103a');
    expect(editor.store.state.doc.nodes[s4]!.style.branchColor).toBe('#d0103a');

    editor.deleteNodes([s2, s3, s4]);
    expect(editor.store.state.doc.nodes[s2]).toBeUndefined();
    expect(editor.store.state.doc.nodes[s3]).toBeUndefined();
    expect(editor.store.state.doc.nodes[s4]).toBeUndefined();

    // Один Undo возвращает сразу все 3 удалённые ветки
    editor.undo();
    expect(editor.store.state.doc.nodes[s2]).toBeDefined();
    expect(editor.store.state.doc.nodes[s3]).toBeDefined();
    expect(editor.store.state.doc.nodes[s4]).toBeDefined();
  });

  it('флаг lock жёстко блокирует ручные правки, перемещение, стиль и удаление узла до разблокировки', () => {
    const editor = createEditorStore(createEmptyMapDocument('Блокировка'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const parentId = editor.addChildNode(rootId, 'organic', {
      position: { x: 220, y: 0 },
      text: 'Родитель',
      startEdit: false,
    })!;
    const lockedId = editor.addChildNode(parentId, 'organic', {
      position: { x: 420, y: -40 },
      text: 'Защищённая ветка',
      startEdit: false,
    })!;

    const before = structuredClone(editor.store.state.doc.nodes[lockedId]!);
    editor.toggleLock(lockedId);
    expect(editor.store.state.doc.nodes[lockedId]!.locked).toBe(true);

    // Все ручные мутации должны игнорироваться
    editor.moveNodeBy(lockedId, 120, 80);
    editor.moveNodeBy(parentId, 60, 40); // Даже при сдвиге родителя заблокированный потомок остаётся на месте
    editor.updateNodeText(lockedId, 'Попытка переименовать');
    editor.setBranchColor(lockedId, '#d0103a');
    editor.setNodeKind(lockedId, 'box');
    editor.updateNodeStyle(lockedId, { bold: true, fontSize: 32 });
    editor.updateControlPoint(lockedId, 1, { x: 500, y: 100 });
    editor.setNotesHtml(lockedId, '<p>Заметка</p>');
    editor.addLink(lockedId, 'https://example.com');
    editor.startEditing(lockedId);
    editor.deleteNode(lockedId);
    editor.deleteNode(parentId); // Родителя с заблокированным потомком тоже нельзя случайно удалить

    const afterLocked = editor.store.state.doc.nodes[lockedId]!;
    expect(afterLocked).toBeDefined();
    expect(afterLocked.geometry.x).toBe(before.geometry.x);
    expect(afterLocked.geometry.y).toBe(before.geometry.y);
    expect(afterLocked.text).toBe(before.text);
    expect(afterLocked.style.branchColor).toBe(before.style.branchColor);
    expect(afterLocked.kind).toBe('organic');
    expect(afterLocked.geometry.controlPoints).toBeUndefined();
    expect(afterLocked.attachments.notesHtml).toBeUndefined();
    expect(afterLocked.attachments.links.length).toBe(0);
    expect(editor.store.state.editingNodeId).toBeNull();

    // После разблокировки правки снова работают
    editor.toggleLock(lockedId);
    expect(editor.store.state.doc.nodes[lockedId]!.locked).toBeUndefined();
    editor.updateNodeText(lockedId, 'Теперь можно менять');
    expect(editor.store.state.doc.nodes[lockedId]!.text).toBe('Теперь можно менять');
  });

  it('сохраняет и сбрасывает настройки приложения (яркость сетки, стиль, авто-разворот, размеры контролов)', () => {
    resetAppSettings();
    expect(appSettingsStore.state.gridOpacityDark).toBe(DEFAULT_APP_SETTINGS.gridOpacityDark);
    expect(appSettingsStore.state.gridOpacityDark).toBeGreaterThan(0.4);
    expect(appSettingsStore.state.uiControlScale).toBe(1.15);
    expect(appSettingsStore.state.canvasControlScale).toBe(1.25);

    updateAppSettings({
      gridStyle: 'lines',
      gridOpacityDark: 0.62,
      gridStep: 44,
      autoFlipSubtreeOnDrag: false,
      uiControlScale: 1.3,
      canvasControlScale: 1.55,
    });
    expect(appSettingsStore.state.gridStyle).toBe('lines');
    expect(appSettingsStore.state.gridOpacityDark).toBe(0.62);
    expect(appSettingsStore.state.gridStep).toBe(44);
    expect(appSettingsStore.state.autoFlipSubtreeOnDrag).toBe(false);
    expect(appSettingsStore.state.uiControlScale).toBe(1.3);
    expect(appSettingsStore.state.canvasControlScale).toBe(1.55);

    resetAppSettings();
    expect(appSettingsStore.state).toEqual(DEFAULT_APP_SETTINGS);
  });

  it('автоматически расширяет высоту Центральной идеи под многострочный заголовок и рендерит подписи связей поверх центра в SVG', () => {
    const editor = createEditorStore(createEmptyMapDocument('AQAL 2.0 Кентавр · Мышление'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const rootNode = editor.store.state.doc.nodes[rootId]!;
    const cDims = computeCentralDimensions(rootNode);
    expect(cDims.height).toBeGreaterThan(124);

    const aId = editor.addChildNode(rootId, 'box', {
      position: { x: -240, y: -120 },
      text: 'Узел А',
      startEdit: false,
    })!;
    const bId = editor.addChildNode(rootId, 'box', {
      position: { x: 240, y: 120 },
      text: 'Узел Б',
      startEdit: false,
    })!;
    editor.addRelationship(aId, bId, 'Мост через центр');

    const svg = renderStandaloneSvg(editor.store.state.doc);
    const centralTextPos = svg.indexOf('AQAL 2.0');
    const relLabelPos = svg.indexOf('Мост через центр');
    expect(centralTextPos).toBeGreaterThan(-1);
    expect(relLabelPos).toBeGreaterThan(centralTextPos);

    // Миниатюра превью фокусируется на главном центре (не мельчит из-за далёкого второго центра) и рендерит заголовок центра
    editor.addCentralIdea({ x: 3200, y: 2400 }, 'Далёкий навигатор');
    const preview = renderPreviewSvg(editor.store.state.doc);
    expect(preview).toContain('preview-central-label');
    expect(preview).toContain('AQAL 2.0');
    const vbMatch = /viewBox="([^"]+)"/.exec(preview);
    const vbWidth = Number(vbMatch?.[1]?.split(' ')[2] ?? 0);
    expect(vbWidth).toBeGreaterThan(400);
    expect(vbWidth).toBeLessThan(1600);
  });

  it('поддерживает 9 форм блоков (boxShape): геометрия, авторазмер, групповое переключение, lock, Undo и SVG-экспорт', () => {
    // 1. Все 9 форм строят уникальные замкнутые SVG-контуры, а заметка имеет линию сгиба
    const seenPaths = new Set<string>();
    for (const meta of BOX_SHAPES) {
      const geom = buildBoxShapeGeometry(meta.id, 0, 0, 180, 64, 0);
      expect(geom.pathD.startsWith('M ')).toBe(true);
      expect(geom.pathD.endsWith('Z')).toBe(true);
      seenPaths.add(geom.pathD);
      if (meta.id === 'note') {
        expect(geom.detailPathD).toBeTruthy();
      }
    }
    expect(seenPaths.size).toBe(BOX_SHAPES.length);
    expect(getBoxAnchorInsetX('parallelogram', 180, 64)).toBeGreaterThan(0);
    expect(getBoxAnchorInsetX('diamond', 180, 64)).toBe(0);

    // 2. Store: переключение формы адаптирует габариты, уважает lock, наследуется соседом и откатывается за 1 Undo
    const editor = createEditorStore(createEmptyMapDocument('Фигуры блоков'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const boxA = editor.addChildNode(rootId, 'box', {
      text: 'Условие запуска?',
      startEdit: false,
    })!;
    const boxB = editor.addChildNode(rootId, 'box', {
      text: 'Артефакт отчёта',
      startEdit: false,
    })!;
    const lockedBox = editor.addChildNode(rootId, 'box', {
      text: 'Заблокированный блок',
      startEdit: false,
    })!;
    editor.toggleLock(lockedBox);

    const roundedHeight = editor.store.state.doc.nodes[boxA]!.geometry.height!;
    editor.setBoxShape(boxA, 'diamond');
    const diamondNode = editor.store.state.doc.nodes[boxA]!;
    expect(diamondNode.style.boxShape).toBe('diamond');
    expect(diamondNode.geometry.height!).toBeGreaterThan(roundedHeight);

    // Соседний блок наследует форму ромба
    const siblingId = editor.addSiblingNode(boxA, false)!;
    expect(editor.store.state.doc.nodes[siblingId]!.kind).toBe('box');
    expect(editor.store.state.doc.nodes[siblingId]!.style.boxShape).toBe('diamond');

    // Групповое переключение меняет разблокированные узлы за 1 Undo, пропуская locked
    editor.setBoxesShape([boxA, boxB, lockedBox], 'note');
    expect(editor.store.state.doc.nodes[boxA]!.style.boxShape).toBe('note');
    expect(editor.store.state.doc.nodes[boxB]!.style.boxShape).toBe('note');
    expect(editor.store.state.doc.nodes[lockedBox]!.style.boxShape).toBeUndefined();

    // Возврат к карточке восстанавливает компактную высоту (когда !userSized)
    editor.setBoxShape(boxA, 'rounded');
    expect(editor.store.state.doc.nodes[boxA]!.geometry.height!).toBeLessThan(
      diamondNode.geometry.height!,
    );

    editor.undo(); // отменяет возврат к rounded -> снова note
    expect(editor.store.state.doc.nodes[boxA]!.style.boxShape).toBe('note');
    editor.undo(); // одним шагом отменяет групповой note для boxA и boxB
    expect(editor.store.state.doc.nodes[boxA]!.style.boxShape).toBe('diamond');
    expect(editor.store.state.doc.nodes[boxB]!.style.boxShape).toBeUndefined();

    // 3. SVG-экспорт и миниатюра рендерят фигурные контуры (включая сгиб заметки)
    editor.setBoxShape(boxB, 'note');
    const standalone = renderStandaloneSvg(editor.store.state.doc);
    const preview = renderPreviewSvg(editor.store.state.doc);
    expect(standalone).toContain('opacity="0.78"'); // линия сгиба у note
    expect(standalone).toContain('Условие запуска?');
    expect(preview).toContain('<path d="M ');
  });

  it('поддерживает пресеты ролей (Гипотеза, Риск, Решение и др.) и 6 форм Центральной идеи', () => {
    // 1. Все 6 форм центральной идеи строят уникальные контуры + внутреннюю обводку (pad < 0)
    const centralPaths = new Set<string>();
    for (const meta of CENTRAL_SHAPES) {
      const outer = buildCentralShapeGeometry(meta.id, -110, -62, 220, 124, 0);
      const inner = buildCentralShapeGeometry(meta.id, -110, -62, 220, 124, -6);
      expect(outer.pathD.startsWith('M ')).toBe(true);
      expect(outer.pathD.endsWith('Z')).toBe(true);
      expect(inner.pathD).not.toBe(outer.pathD);
      centralPaths.add(outer.pathD);
    }
    expect(centralPaths.size).toBe(CENTRAL_SHAPES.length);
    expect(BOX_ROLE_PRESETS.length).toBe(8);

    // 2. Пресет роли переводит органическую ветку в стилизованный блок за 1 Undo, уважая lock
    const editor = createEditorStore(createEmptyMapDocument('Роли и центр'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const organicId = editor.addChildNode(rootId, 'organic', {
      text: 'Критичный блокер',
      startEdit: false,
    })!;
    const lockedId = editor.addChildNode(rootId, 'organic', {
      text: 'Защищённая ветка',
      startEdit: false,
    })!;
    editor.toggleLock(lockedId);

    editor.applyBoxRolePreset([organicId, lockedId], 'risk');
    const riskNode = editor.store.state.doc.nodes[organicId]!;
    expect(riskNode.kind).toBe('box');
    expect(riskNode.style.boxShape).toBe('rect');
    expect(riskNode.style.branchColor).toBe('#dc2626');
    expect(riskNode.style.bold).toBe(true);
    expect(editor.store.state.doc.nodes[lockedId]!.kind).toBe('organic');

    editor.undo();
    expect(editor.store.state.doc.nodes[organicId]!.kind).toBe('organic');

    // Тёмная тема: пресет роли подбирает приглушённую тёмную заливку
    editor.applyThemePreset('midnight-dark');
    editor.applyBoxRolePreset([organicId], 'hypothesis');
    const darkHypNode = editor.store.state.doc.nodes[organicId]!;
    expect(darkHypNode.style.boxShape).toBe('cloud');
    expect(darkHypNode.style.fillColor).not.toBe('#ffffff');

    // 3. Смена формы центральной идеи, адаптация размеров, lock и экспорт SVG
    editor.setCentralShape(rootId, 'diamond');
    expect(editor.store.state.doc.nodes[rootId]!.style.centralShape).toBe('diamond');
    expect(editor.store.state.doc.nodes[rootId]!.geometry.height).toBeGreaterThan(124);

    editor.toggleLock(rootId);
    editor.setCentralShape(rootId, 'hexagon');
    expect(editor.store.state.doc.nodes[rootId]!.style.centralShape).toBe('diamond');

    editor.toggleLock(rootId);
    editor.setCentralShape(rootId, 'hexagon');
    expect(editor.store.state.doc.nodes[rootId]!.style.centralShape).toBe('hexagon');

    const hexGeom = buildCentralShapeGeometry(
      'hexagon',
      editor.store.state.doc.nodes[rootId]!.geometry.x -
        (editor.store.state.doc.nodes[rootId]!.geometry.width ?? 220) / 2,
      editor.store.state.doc.nodes[rootId]!.geometry.y -
        (editor.store.state.doc.nodes[rootId]!.geometry.height ?? 124) / 2,
      editor.store.state.doc.nodes[rootId]!.geometry.width ?? 220,
      editor.store.state.doc.nodes[rootId]!.geometry.height ?? 124,
      0,
    );
    const svg = renderStandaloneSvg(editor.store.state.doc);
    const preview = renderPreviewSvg(editor.store.state.doc);
    expect(svg).toContain(hexGeom.pathD);
    expect(preview).toContain(hexGeom.pathD);
  });

  it('по умолчанию берёт название новой карты при редактировании и сохранении из текста первой центральной ноды', async () => {
    const editor = createEditorStore(createEmptyMapDocument());
    const firstRootId = editor.store.state.doc.rootIds[0]!;

    // 1. Изменение текста первой центральной ноды (в т.ч. многострочного) обновляет название карты
    editor.updateNodeText(firstRootId, 'Запуск продукта\nQ4 2026');
    expect(editor.store.state.doc.meta.title).toBe('Запуск продукта Q4 2026');
    expect(editor.store.state.doc.meta.titleCustomized).toBeUndefined();

    // 2. Вторая центральная нода (MultiMaps) НЕ перетирает название карты
    const secondRootId = editor.addCentralIdea({ x: 500, y: 0 }, 'Второй центр');
    editor.updateNodeText(secondRootId, 'Соседняя подтема');
    expect(editor.store.state.doc.meta.title).toBe('Запуск продукта Q4 2026');

    // 3. Сохранение в репозиторий использует текст первой центральной ноды по умолчанию
    const rawNewDoc = createEmptyMapDocument('Новая интеллект-карта');
    rawNewDoc.nodes[rawNewDoc.rootIds[0]!]!.text = 'Архитектура микросервисов';
    const savedSummary = await mapRepository.saveMap(rawNewDoc);
    expect(savedSummary.title).toBe('Архитектура микросервисов');
    const reloaded = await mapRepository.loadMapWithAssets(rawNewDoc.id);
    expect(reloaded?.document.meta.title).toBe('Архитектура микросервисов');

    // 4. Ручное переименование карты в тулбаре фиксирует кастомное имя, а очистка — снова привязывает к первой центральной ноде
    editor.setMapTitle('Собственное имя файла');
    expect(editor.store.state.doc.meta.title).toBe('Собственное имя файла');
    expect(editor.store.state.doc.meta.titleCustomized).toBe(true);

    editor.updateNodeText(firstRootId, 'Обновлённый центр');
    expect(editor.store.state.doc.meta.title).toBe('Собственное имя файла');

    editor.setMapTitle('   ');
    expect(editor.store.state.doc.meta.titleCustomized).toBeUndefined();
    expect(editor.store.state.doc.meta.title).toBe('Обновлённый центр');
  });

  it('исправляет UX-геометрию веток: бесшовная толщина 3+ уровня, симметричный веер, настройка крутизны изгиба, удаление пустой ветки по Esc и тихий зум камеры', () => {
    const editor = createEditorStore(createEmptyMapDocument('Local Mac'));
    const rootId = editor.store.state.doc.rootIds[0]!;

    // 1. Создание ветки «Proxy» подтягивает избыточную длину хвоста под короткое слово
    const proxyId = editor.addChildNode(rootId, 'organic')!;
    const initialProxyX = editor.store.state.doc.nodes[proxyId]!.geometry.x;
    editor.updateNodeText(proxyId, 'Proxy');
    editor.stopEditing();
    const compactProxyX = editor.store.state.doc.nodes[proxyId]!.geometry.x;
    expect(compactProxyX).toBeLessThanOrEqual(initialProxyX);

    // 2. Три дочерние ветки под «Proxy» раскрываются симметричным веером вокруг Y родителя, а не свисают только вниз
    const e1 = editor.addChildNode(proxyId, 'organic', {
      text: 'vedariy@gmail.com',
      startEdit: false,
    })!;
    const e2 = editor.addChildNode(proxyId, 'organic', {
      text: 'vedariy@proton.me',
      startEdit: false,
    })!;
    const e3 = editor.addChildNode(proxyId, 'organic', {
      text: 'protovedariy@gmail.com',
      startEdit: false,
    })!;

    const proxyY = editor.store.state.doc.nodes[proxyId]!.geometry.y;
    const y1 = editor.store.state.doc.nodes[e1]!.geometry.y;
    const y2 = editor.store.state.doc.nodes[e2]!.geometry.y;
    const y3 = editor.store.state.doc.nodes[e3]!.geometry.y;
    expect(y1).toBeLessThan(proxyY);
    expect(y2).toBe(proxyY);
    expect(y3).toBeGreaterThan(proxyY);
    expect(Math.abs(proxyY - y1)).toBeCloseTo(Math.abs(y3 - proxyY), 2);

    // Длинная подпись на отклонённой ветке получает достаточный горизонтальный вылет полки
    const e3SpanX =
      editor.store.state.doc.nodes[e3]!.geometry.x -
      editor.store.state.doc.nodes[proxyId]!.geometry.x;
    expect(e3SpanX).toBeGreaterThan(175);

    // 3. Бесшовная стыковка толщины веток на глубине 1 -> 2 -> 3 -> 4 (без «ступеньки»)
    const lvl3Id = editor.addChildNode(e1, 'organic', { text: 'Уровень 3', startEdit: false })!;
    const lvl4Id = editor.addChildNode(lvl3Id, 'organic', { text: 'Уровень 4', startEdit: false })!;
    const doc = editor.store.state.doc;
    const thickness = doc.settings.branchThickness;
    const wLvl1 = getBranchWidths(doc.nodes[rootId]!, thickness, doc.nodes);
    const wLvl2 = getBranchWidths(doc.nodes[proxyId]!, thickness, doc.nodes);
    const wLvl3 = getBranchWidths(doc.nodes[e1]!, thickness, doc.nodes);
    const wLvl4 = getBranchWidths(doc.nodes[lvl3Id]!, thickness, doc.nodes);

    expect(wLvl2.startWidth).toBeCloseTo(wLvl1.endWidth, 5);
    expect(wLvl3.startWidth).toBeCloseTo(wLvl2.endWidth, 5);
    expect(wLvl4.startWidth).toBeCloseTo(wLvl3.endWidth, 5);
    expect(doc.nodes[lvl4Id]).toBeDefined();

    // 4. Крутизна изгиба веток (branchSteepness) плавно меняет геометрию S-колена и полку текста
    const gentleCurve = computeBranchCurve(doc.nodes[e3]!, doc.nodes[proxyId]!, 0, 0.15);
    const steepCurve = computeBranchCurve(doc.nodes[e3]!, doc.nodes[proxyId]!, 0, 0.9);
    expect(gentleCurve.c1.x).toBeGreaterThan(steepCurve.c1.x);
    expect(gentleCurve.c1.y).toBeLessThan(steepCurve.c1.y);
    const guide = computeOrganicTextGuide(
      doc.nodes[e3]!,
      doc.nodes[proxyId]!,
      gentleCurve,
      thickness,
      doc.nodes[e3]!.text,
      doc.nodes,
    );
    expect(guide.pathD.startsWith('M ')).toBe(true);

    // 5. Нажатие Esc (cancelEditing) на только что созданной ветке без текста удаляет её и не засоряет Undo
    const countBeforeEsc = Object.keys(editor.store.state.doc.nodes).length;
    const historyBeforeEsc = editor.store.state.past.length;
    const tempBranchId = editor.addChildNode(e1, 'organic')!;
    expect(editor.store.state.editingNodeId).toBe(tempBranchId);
    expect(editor.store.state.freshlyCreatedNodeId).toBe(tempBranchId);

    editor.cancelEditing();
    expect(editor.store.state.doc.nodes[tempBranchId]).toBeUndefined();
    expect(Object.keys(editor.store.state.doc.nodes).length).toBe(countBeforeEsc);
    expect(editor.store.state.past.length).toBe(historyBeforeEsc);

    // Но Esc при редактировании уже существующей ветки сохраняет её прежний текст и сам узел
    editor.startEditing(proxyId);
    editor.cancelEditing();
    expect(editor.store.state.doc.nodes[proxyId]?.text).toBe('Proxy');

    // 6. Зум и сдвиг камеры (setViewport) не переключают saveStatus в тревожный 'unsaved'
    editor.setSaveStatus('saved');
    editor.panBy(40, -25);
    editor.zoomAtScreenPoint(1.2, 400, 300);
    expect(editor.store.state.saveStatus).toBe('saved');
  });

  it('сортирует и циклически переупорядочивает одноранговые ветви по часовой (↻) и против часовой (↺) в одном полушарии и по кругу 360° с зеркалированием поддеревьев', () => {
    const editor = createEditorStore(createEmptyMapDocument('Круг веток'));
    const rootId = editor.store.state.doc.rootIds[0]!;

    // 1. Правое полушарие: по часовой = сверху вниз, против часовой = снизу вверх
    const rightParent = editor.addChildNode(rootId, 'organic', {
      position: { x: 220, y: 0 },
      text: 'Справа',
      startEdit: false,
    })!;
    const rC = editor.addChildNode(rightParent, 'organic', {
      position: { x: 400, y: -60 },
      text: 'В. Третья',
      startEdit: false,
    })!;
    const rA = editor.addChildNode(rightParent, 'organic', {
      position: { x: 400, y: 0 },
      text: 'А. Первая',
      startEdit: false,
    })!;
    const rB = editor.addChildNode(rightParent, 'organic', {
      position: { x: 400, y: 60 },
      text: 'Б. Вторая',
      startEdit: false,
    })!;

    // Сортировка А→Я по часовой (↻): А сверху (-60), Б в центре (0), В снизу (+60)
    expect(editor.reorderSiblingNodes([rC, rA, rB], 'sort-cw')).toBe(true);
    expect(editor.store.state.doc.nodes[rA]!.geometry.y).toBe(-60);
    expect(editor.store.state.doc.nodes[rB]!.geometry.y).toBe(0);
    expect(editor.store.state.doc.nodes[rC]!.geometry.y).toBe(60);
    expect(editor.store.state.doc.nodes[rightParent]!.childrenIds).toEqual([rA, rB, rC]);

    // Сортировка А→Я против часовой (↺): А снизу (+60), Б в центре (0), В сверху (-60)
    expect(editor.reorderSiblingNodes([rC, rA, rB], 'sort-ccw')).toBe(true);
    expect(editor.store.state.doc.nodes[rA]!.geometry.y).toBe(60);
    expect(editor.store.state.doc.nodes[rB]!.geometry.y).toBe(0);
    expect(editor.store.state.doc.nodes[rC]!.geometry.y).toBe(-60);

    // 2. Левое полушарие: по часовой стрелке идёт снизу вверх (7 ч -> 9 ч -> 11 ч)
    const leftParent = editor.addChildNode(rootId, 'organic', {
      position: { x: -220, y: 0 },
      text: 'Слева',
      startEdit: false,
    })!;
    const l1 = editor.addChildNode(leftParent, 'organic', {
      position: { x: -400, y: -60 },
      text: '2. Шаг',
      startEdit: false,
    })!;
    const l2 = editor.addChildNode(leftParent, 'organic', {
      position: { x: -400, y: 60 },
      text: '1. Шаг',
      startEdit: false,
    })!;
    // В левом полушарии слот +60 (7:30) раньше по часовой, чем -60 (10:30), поэтому сейчас уже 1 -> 2 по часовой;
    // sort-ccw поставит «1. Шаг» наверх (-60), а «2. Шаг» вниз (+60)
    expect(editor.reorderSiblingNodes([l1, l2], 'sort-ccw')).toBe(true);
    expect(editor.store.state.doc.nodes[l2]!.geometry.y).toBe(-60);
    expect(editor.store.state.doc.nodes[l1]!.geometry.y).toBe(60);

    // 3. Полный круг 360° вокруг центральной идеи с дочерними поддеревьями (NE -> SE -> SW -> NW)
    const cDoc = createEmptyMapDocument('360 CW');
    const cEditor = createEditorStore(cDoc);
    const cRoot = cDoc.rootIds[0]!;

    const qNE = cEditor.addChildNode(cRoot, 'organic', {
      position: { x: 240, y: -120 },
      quadrantSlot: 'ne',
      text: 'NE',
      startEdit: false,
    })!;
    const qSE = cEditor.addChildNode(cRoot, 'organic', {
      position: { x: 240, y: 120 },
      quadrantSlot: 'se',
      text: 'SE',
      startEdit: false,
    })!;
    const neSub = cEditor.addChildNode(qNE, 'organic', {
      position: { x: 390, y: -120 },
      text: 'NE-child',
      startEdit: false,
    })!;
    const seSub = cEditor.addChildNode(qSE, 'organic', {
      position: { x: 390, y: 120 },
      text: 'SE-child',
      startEdit: false,
    })!;
    const qSW = cEditor.addChildNode(cRoot, 'organic', {
      position: { x: -240, y: 120 },
      quadrantSlot: 'sw',
      text: 'SW',
      startEdit: false,
    })!;
    const qNW = cEditor.addChildNode(cRoot, 'organic', {
      position: { x: -240, y: -120 },
      quadrantSlot: 'nw',
      text: 'NW',
      startEdit: false,
    })!;

    // Сдвиг на 1 шаг по часовой (rotate-cw): NE -> SE, SE -> SW (переход справа налево с зеркалированием seSub!), SW -> NW, NW -> NE
    expect(cEditor.reorderSiblingNodes([qNE, qSE, qSW, qNW], 'rotate-cw')).toBe(true);
    const afterCw = cEditor.store.state.doc;
    expect(afterCw.nodes[qNW]!.geometry.x).toBeGreaterThan(0);
    expect(afterCw.nodes[qNW]!.geometry.y).toBeLessThan(0);
    expect(afterCw.nodes[qNW]!.geometry.quadrantSlot).toBe('ne');

    expect(afterCw.nodes[qNE]!.geometry.x).toBeGreaterThan(0);
    expect(afterCw.nodes[qNE]!.geometry.y).toBeGreaterThan(0);
    expect(afterCw.nodes[neSub]!.geometry.x).toBeGreaterThan(afterCw.nodes[qNE]!.geometry.x);

    // SE перешёл в SW (левое полушарие), и его дочерняя ветка seSub зеркально развернулась влево
    expect(afterCw.nodes[qSE]!.geometry.x).toBeLessThan(0);
    expect(afterCw.nodes[qSE]!.geometry.y).toBeGreaterThan(0);
    expect(afterCw.nodes[qSE]!.geometry.quadrantSlot).toBe('sw');
    expect(afterCw.nodes[seSub]!.geometry.x).toBeLessThan(afterCw.nodes[qSE]!.geometry.x);

    expect(afterCw.nodes[cRoot]!.childrenIds).toEqual([qNW, qNE, qSE, qSW]);

    // Сдвиг обратно против часовой (rotate-ccw) или Undo возвращает всё на исходные места
    cEditor.undo();
    const afterUndo = cEditor.store.state.doc;
    expect(afterUndo.nodes[qSE]!.geometry.x).toBeGreaterThan(0);
    expect(afterUndo.nodes[seSub]!.geometry.x).toBeGreaterThan(afterUndo.nodes[qSE]!.geometry.x);
    expect(afterUndo.nodes[cRoot]!.childrenIds).toEqual([qNE, qSE, qSW, qNW]);
  });

  it('разделяет входной и выходной якоря капсул Speed-режима и не инвертирует поддерево при высокой вертикальной дуге C2', () => {
    const editor = createEditorStore(createEmptyMapDocument('План на 10 декабря'));
    const rootId = editor.store.state.doc.rootIds[0]!;

    const workId = editor.addChildNode(rootId, 'organic', {
      position: { x: -460, y: -240 },
      text: 'Работа',
      startEdit: false,
    })!;
    const streamId = editor.addChildNode(workId, 'organic', {
      position: { x: -640, y: -290 },
      text: 'СтримДонаты',
      startEdit: false,
    })!;
    const dachaId = editor.addChildNode(rootId, 'organic', {
      position: { x: -340, y: 120 },
      text: 'Дом-дача',
      startEdit: false,
    })!;

    editor.setViewMode('speed');

    // 1. В Speed-режиме подводящая ветка заканчивается на ВНУТРЕННЕМ торце капсулы,
    // а внешняя развилка (node.geometry.x) служит источником дочерних веток и пульта
    const doc0 = editor.store.state.doc;
    const dachaNode = doc0.nodes[dachaId]!;
    const rootNode = doc0.nodes[rootId]!;
    const dachaPill = computeSpeedPillMetrics(doc0, dachaNode);
    const dachaCurve = computeDisplayBranchCurve(doc0, dachaNode, rootNode);

    expect(dachaPill.exitDir).toBe(-1);
    expect(dachaPill.outerAnchorX).toBe(dachaNode.geometry.x);
    expect(dachaPill.innerAnchorX).toBeCloseTo(dachaNode.geometry.x + dachaPill.pillW, 4);
    expect(dachaCurve.p3.x).toBeCloseTo(dachaPill.innerAnchorX, 4);

    // 2. Вытягивание ручки C2 высоко вверх с небольшим отклонением влево от P3 (крутая вертикальная дуга)
    // НЕ переворачивает направление выхода ветки «Работа» и её поддерево обратно к центру
    const workBeforeCurve = computeDisplayBranchCurve(
      editor.store.state.doc,
      editor.store.state.doc.nodes[workId]!,
      rootNode,
    );
    const tallArchC2 = {
      x: workBeforeCurve.p3.x - 24,
      y: workBeforeCurve.p3.y - 410,
    };
    editor.updateControlPoint(workId, 1, tallArchC2);

    const docAfterArch = editor.store.state.doc;
    expect(getNodeExitDirection(docAfterArch, workId)).toBe(-1);
    expect(docAfterArch.nodes[streamId]!.geometry.x).toBeLessThan(
      docAfterArch.nodes[workId]!.geometry.x,
    );

    // При этом в Speed-режиме позиция перетаскиваемой ручки C2 следует за курсором 1:1 без скачка
    const workAfterArchCurve = computeDisplayBranchCurve(
      docAfterArch,
      docAfterArch.nodes[workId]!,
      docAfterArch.nodes[rootId]!,
    );
    expect(workAfterArchCurve.c2.x).toBeCloseTo(tallArchC2.x, 2);
    expect(workAfterArchCurve.c2.y).toBeCloseTo(tallArchC2.y, 2);

    const workPillArch = computeSpeedPillMetrics(docAfterArch, docAfterArch.nodes[workId]!);
    expect(workAfterArchCurve.p3.x).toBeCloseTo(workPillArch.innerAnchorX, 4);

    // И у дочерней капсулы «СтримДонаты» ветка выходит из внешнего торца «Работа» и входит во внутренний торец «СтримДонаты»
    const streamPill = computeSpeedPillMetrics(docAfterArch, docAfterArch.nodes[streamId]!);
    const streamCurve = computeDisplayBranchCurve(
      docAfterArch,
      docAfterArch.nodes[streamId]!,
      docAfterArch.nodes[workId]!,
    );
    expect(streamCurve.p0.x).toBeCloseTo(workPillArch.outerAnchorX, 4);
    expect(streamCurve.p3.x).toBeCloseTo(streamPill.innerAnchorX, 4);
    expect(streamCurve.p3.x).toBeGreaterThan(streamPill.outerAnchorX);

    // 3. Явный горизонтальный крюк на 180° всё так же разворачивает exitDir,
    // и капсула синхронно переходит на противоположную от пульта сторону без наложения
    const deliberateHookC2 = {
      x: docAfterArch.nodes[workId]!.geometry.x - 190,
      y: docAfterArch.nodes[workId]!.geometry.y,
    };
    editor.updateControlPoint(workId, 1, deliberateHookC2);
    const docHooked = editor.store.state.doc;
    expect(getNodeExitDirection(docHooked, workId)).toBe(1);
    const hookedPill = computeSpeedPillMetrics(docHooked, docHooked.nodes[workId]!);
    expect(hookedPill.exitDir).toBe(1);
    // При exitDir = +1 капсула лежит СЛЕВА от outerAnchorX, а пульт и дети раскрываются ВПРАВО от outerAnchorX
    expect(hookedPill.pillX + hookedPill.pillW).toBeCloseTo(hookedPill.outerAnchorX, 4);
    expect(docHooked.nodes[streamId]!.geometry.x).toBeGreaterThan(hookedPill.outerAnchorX);
  });

  it('разводит 2D-территории нескольких деревьев MultiMaps при Clean Up (MagicWand) без наезда ветвей на соседние Центральные идеи и сохраняет органическую дугу одиночных веток', () => {
    const editor = createEditorStore(createEmptyMapDocument('MultiMap SmartLayout'));
    const mainRootId = editor.store.state.doc.rootIds[0]!;
    editor.addChildNode(mainRootId, 'box', {
      text: 'Правый блок главного дерева',
      position: { x: 260, y: 40 },
      startEdit: false,
    });

    // Вторая Центральная идея — увеличенный круг 420x420 со свёрнутым блоком (+3), уходящим вниз-вправо
    const greenRootId = editor.addCentralIdea({ x: 600, y: 0 }, 'Новая идея')!;
    editor.stopEditing();
    editor.resizeBoxNode(greenRootId, 420, 420);
    const greenBoxId = editor.addChildNode(greenRootId, 'box', {
      text: 'Новый блок',
      position: { x: 1030, y: 210 },
      startEdit: false,
    })!;
    const foldedChild1 = editor.addChildNode(greenBoxId, 'organic', {
      text: 'Скрытая 1',
      startEdit: false,
    })!;
    editor.addChildNode(greenBoxId, 'organic', { text: 'Скрытая 2', startEdit: false });
    editor.addChildNode(greenBoxId, 'organic', { text: 'Скрытая 3', startEdit: false });
    editor.toggleCollapse(greenBoxId);

    // Третья Центральная идея расположена справа слишком близко к зелёному кругу (x = 1180), с веткой вверх-вправо
    const orangeRootId = editor.addCentralIdea({ x: 1180, y: 10 }, 'Новая идея')!;
    editor.stopEditing();
    const orangeBranchId = editor.addChildNode(orangeRootId, 'organic', {
      text: 'Новая ветка',
      position: { x: 1490, y: -140 },
      startEdit: false,
    })!;

    editor.cleanUpLayout();
    const after = editor.store.state.doc;

    // 1. Главный корень остаётся заякоренным в (0, 0), а соседние подкарты сохраняют порядок слева направо
    expect(after.nodes[mainRootId]!.geometry.x).toBe(0);
    expect(after.nodes[mainRootId]!.geometry.y).toBe(0);
    expect(after.nodes[greenRootId]!.geometry.x).toBeGreaterThan(
      after.nodes[mainRootId]!.geometry.x,
    );
    expect(after.nodes[orangeRootId]!.geometry.x).toBeGreaterThan(
      after.nodes[greenRootId]!.geometry.x,
    );

    // 2. Полные 2D-границы всех трёх деревьев (включая бейдж «+3» у свёрнутого блока) не пересекаются и имеют чистый зазор >= 100px
    const bMain = measureVisibleTreeBounds2D(after, mainRootId);
    const bGreen = measureVisibleTreeBounds2D(after, greenRootId);
    const bOrange = measureVisibleTreeBounds2D(after, orangeRootId);

    expect(bGreen.minX).toBeGreaterThanOrEqual(bMain.maxX + 100);
    expect(bOrange.minX).toBeGreaterThanOrEqual(bGreen.maxX + 100);

    // 3. Одиночные ветки сохраняют живую органическую дугу (вниз у зелёного блока, вверх у оранжевой ветки), а не превращаются в плоское горизонтальное копьё
    expect(after.nodes[greenBoxId]!.geometry.y).toBeGreaterThan(
      after.nodes[greenRootId]!.geometry.y + 25,
    );
    expect(after.nodes[orangeBranchId]!.geometry.y).toBeLessThan(
      after.nodes[orangeRootId]!.geometry.y - 25,
    );

    // 4. Скрытые дети свёрнутого блока (+3) переехали синхронно вместе со своим родителем
    expect(after.nodes[foldedChild1]!.geometry.x).toBeGreaterThan(
      after.nodes[greenBoxId]!.geometry.x,
    );
  });

  it('не допускает вылета начала/конца текста за внешний кончик органической ветки на крутых дугах (кейс "Hamburge Menu + LOGO")', () => {
    const editor = createEditorStore(createEmptyMapDocument('Organic Text Overhang Regression'));
    const rootId = editor.store.state.doc.rootIds[0]!;

    // Создаём левую ветвь «Big Plus» и круто уходящую влево-вверх под-ветку «Hamburge Menu + LOGO»
    const bigPlusId = editor.addChildNode(rootId, 'organic', {
      text: 'Big Plus',
      position: { x: -300, y: 0 },
      startEdit: false,
    })!;
    const hamburgeId = editor.addChildNode(bigPlusId, 'organic', {
      text: 'Hamburge Menu + LOGO',
      position: { x: -570, y: -140 },
      startEdit: false,
    })!;

    // 1. Даже если ветка сжата вручную до dx = -270 при большом dy = -140 (как на сохранённой карте),
    // computeOrganicTextGuide адаптивно раскрывает полку вдоль реальной кривой и не пускает «Ham» в пустоту левее p3
    editor.moveNodeTo(hamburgeId, -570, -140);
    const manualDoc = editor.store.state.doc;
    const hNodeManual = manualDoc.nodes[hamburgeId]!;
    const pNodeManual = manualDoc.nodes[bigPlusId]!;
    const manualCurve = computeDisplayBranchCurve(manualDoc, hNodeManual, pNodeManual);
    const manualGuide = computeOrganicTextGuide(
      hNodeManual,
      pNodeManual,
      manualCurve,
      manualDoc.settings.branchThickness,
      hNodeManual.text,
      manualDoc.nodes,
    );
    const rawW = estimateTextWidth(
      hNodeManual.text,
      hNodeManual.style.fontSize,
      hNodeManual.style.fontFamily,
      hNodeManual.style.bold,
      hNodeManual.style.italic,
    );

    expect(isLeftHemisphere(manualCurve)).toBe(true);
    expect(manualGuide.tStart).toBeLessThan(0.42);
    // Левый край текста обязан лежать >= runwayLen (т.е. строго правее/внутри внешнего левого кончика зелёной ветки p3!)
    expect(manualGuide.startOffsetPx - rawW * 0.5).toBeGreaterThanOrEqual(manualGuide.runwayLen + 2);
    expect(manualGuide.startOffsetPx + rawW * 0.5).toBeLessThanOrEqual(
      manualGuide.runwayLen + manualGuide.shelfLength - 2,
    );

    // 2. При добавлении сиблингов веером и при Clean Up (SmartLayout) длина ветки и полка текста гарантированно вмещают всю фразу
    const creationDialogId = editor.addChildNode(bigPlusId, 'organic', {
      text: 'Creation Dialog',
      startEdit: false,
    })!;
    editor.addChildNode(creationDialogId, 'organic', { text: 'New', startEdit: false });
    editor.addChildNode(bigPlusId, 'organic', { text: 'Sibling Three', startEdit: false });
    editor.cleanUpLayout();

    const laidOutDoc = editor.store.state.doc;
    const hNode = laidOutDoc.nodes[hamburgeId]!;
    const pNode = laidOutDoc.nodes[bigPlusId]!;
    const curve = computeDisplayBranchCurve(laidOutDoc, hNode, pNode);
    const guide = computeOrganicTextGuide(
      hNode,
      pNode,
      curve,
      laidOutDoc.settings.branchThickness,
      hNode.text,
      laidOutDoc.nodes,
    );

    expect(guide.shelfLength).toBeGreaterThanOrEqual(rawW + 12);
    if (isLeftHemisphere(curve)) {
      expect(guide.startOffsetPx - rawW * 0.5).toBeGreaterThanOrEqual(guide.runwayLen + 2);
      expect(guide.startOffsetPx + rawW * 0.5).toBeLessThanOrEqual(
        guide.runwayLen + guide.shelfLength - 2,
      );
    } else {
      expect(guide.startOffsetPx - rawW * 0.5).toBeGreaterThanOrEqual(2);
      expect(guide.startOffsetPx + rawW * 0.5).toBeLessThanOrEqual(guide.shelfLength - 2);
    }
  });

  it('viewportZoomGuard: пропускает pinch-out к браузеру только при активном Visual Viewport zoom (> 1.02)', () => {
    const prevVv = window.visualViewport;
    try {
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: { scale: 1 },
      });
      expect(getBrowserVisualViewportScale()).toBe(1);
      expect(shouldAllowBrowserPinchZoomOut({ ctrlKey: true, metaKey: false, deltaY: 12 })).toBe(
        false,
      );

      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: { scale: 1.9 },
      });
      expect(getBrowserVisualViewportScale()).toBe(1.9);
      // Сведение двух пальцев (deltaY > 0) отпускаем браузеру, чтобы вернуть 100%
      expect(shouldAllowBrowserPinchZoomOut({ ctrlKey: true, metaKey: false, deltaY: 10 })).toBe(
        true,
      );
      // Разведение двух пальцев (deltaY < 0) или обычный скролл без ctrl/meta НЕ пропускаем
      expect(shouldAllowBrowserPinchZoomOut({ ctrlKey: true, metaKey: false, deltaY: -10 })).toBe(
        false,
      );
      expect(shouldAllowBrowserPinchZoomOut({ ctrlKey: false, metaKey: false, deltaY: 10 })).toBe(
        false,
      );
    } finally {
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: prevVv,
      });
    }
  });
});
