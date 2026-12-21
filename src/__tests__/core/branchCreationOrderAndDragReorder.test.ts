import { describe, expect, it } from 'vitest';
import { createChildNode, createEmptyMapDocument } from '../../core/model/document';
import { createEditorStore } from '../../core/store/editorStore';

describe('Branch Creation Order, Secondary Leaf-Neighbor Reorder & Chronological Sorting', () => {
  it.each([1, -1] as const)(
    'при первичном автоформатировании выстраивает ветви строго по очерёдности создания сверху вниз без зигзага (полушарие %i)',
    (side) => {
      const doc = createEmptyMapDocument('Порядок создания');
      const rootId = doc.rootIds[0]!;
      const editor = createEditorStore(doc);

      const hubId = editor.addChildNode(rootId, 'organic', {
        position: { x: side * 240, y: 0 },
        text: 'Раздел',
        startEdit: false,
      })!;

      // Первая ветвь получает потомка, чтобы при дальнейшем накидывании через Tab включился зигзаг computeNewChildPlacement
      const firstId = editor.addChildNode(hubId, 'organic', { text: '1. Первая', startEdit: false })!;
      editor.addChildNode(firstId, 'organic', { text: 'Подветка', startEdit: false });

      const createdIds = [firstId];
      for (let i = 2; i <= 6; i++) {
        createdIds.push(
          editor.addChildNode(hubId, 'organic', { text: `${i}. Мысль`, startEdit: false })!,
        );
      }

      // Проверяем строго возрастающий createdAt и фиксацию updatedAt при редактировании без подмены createdAt
      const docBeforeEdit = editor.store.state.doc;
      for (let i = 1; i < createdIds.length; i++) {
        expect(docBeforeEdit.nodes[createdIds[i]!]!.createdAt).toBeGreaterThan(
          docBeforeEdit.nodes[createdIds[i - 1]!]!.createdAt!,
        );
      }
      const origCreatedAt = docBeforeEdit.nodes[firstId]!.createdAt!;
      editor.updateNodeText(firstId, '1. Первая (исправлено)');
      expect(editor.store.state.doc.nodes[firstId]!.createdAt).toBe(origCreatedAt);
      expect(editor.store.state.doc.nodes[firstId]!.updatedAt).toBeTypeOf('number');

      // Первичное автоформатирование обязано расположить ветви строго 1 -> 2 -> 3 -> 4 -> 5 -> 6 сверху вниз
      editor.cleanUpLayout();
      const laidDoc = editor.store.state.doc;
      const ys = createdIds.map((id) => laidDoc.nodes[id]!.geometry.y);
      for (let i = 1; i < ys.length; i++) {
        expect(ys[i]!).toBeGreaterThan(ys[i - 1]!);
      }
    },
  );

  it('сохраняет вставку рядом (Enter / Shift+Enter) при автовыравнивании и возвращает хронологию через sort-created-cw / sort-created-ccw в обоих полушариях', () => {
    const editor = createEditorStore(createEmptyMapDocument('Хронология'));
    const rootId = editor.store.state.doc.rootIds[0]!;

    // Правое полушарие
    const rightParent = editor.addChildNode(rootId, 'organic', {
      position: { x: 240, y: 0 },
      text: 'Справа',
      startEdit: false,
    })!;
    const rA = editor.addChildNode(rightParent, 'organic', { text: 'Я-первая', startEdit: false })!;
    const rB = editor.addChildNode(rightParent, 'organic', { text: 'Б-вторая', startEdit: false })!;
    const rC = editor.addChildNode(rightParent, 'organic', { text: 'А-третья', startEdit: false })!;

    // Вставляем D после A (Enter) и E перед A (Shift+Enter)
    const rD = editor.addSiblingNode(rA, false)!;
    editor.updateNodeText(rD, 'В-четвёртая');
    const rE = editor.addSiblingNode(rA, true)!;
    editor.updateNodeText(rE, 'Г-пятая');

    // Автоформатирование уважает явную вставку рядом: [E, A, D, B, C]
    editor.cleanUpLayout();
    const afterLayout = editor.store.state.doc;
    const expectedAfterInsert = [rE, rA, rD, rB, rC];
    for (let i = 1; i < expectedAfterInsert.length; i++) {
      expect(afterLayout.nodes[expectedAfterInsert[i]!]!.geometry.y).toBeGreaterThan(
        afterLayout.nodes[expectedAfterInsert[i - 1]!]!.geometry.y,
      );
    }

    // Явная сортировка по созданию (по часовой) возвращает истинную хронологию [A, B, C, D, E]
    expect(editor.reorderSiblingNodes(expectedAfterInsert, 'sort-created-cw')).toBe(true);
    const afterCreatedCw = editor.store.state.doc;
    const chronoOrder = [rA, rB, rC, rD, rE];
    expect(afterCreatedCw.nodes[rightParent]!.childrenIds).toEqual(chronoOrder);
    for (let i = 1; i < chronoOrder.length; i++) {
      expect(afterCreatedCw.nodes[chronoOrder[i]!]!.geometry.y).toBeGreaterThan(
        afterCreatedCw.nodes[chronoOrder[i - 1]!]!.geometry.y,
      );
    }

    // Против часовой разворачивает хронологию: [E, D, C, B, A]
    expect(editor.reorderSiblingNodes(chronoOrder, 'sort-created-ccw')).toBe(true);
    const afterCreatedCcw = editor.store.state.doc;
    expect(afterCreatedCcw.nodes[rightParent]!.childrenIds).toEqual([...chronoOrder].reverse());

    // Левое полушарие: по часовой (6 -> 9 -> 12 ч) самая ранняя ветвь встаёт снизу, а последующее cleanUpLayout сохраняет этот порядок
    const leftParent = editor.addChildNode(rootId, 'organic', {
      position: { x: -240, y: 0 },
      text: 'Слева',
      startEdit: false,
    })!;
    const l1 = editor.addChildNode(leftParent, 'organic', { text: '1-я слева', startEdit: false })!;
    const l2 = editor.addChildNode(leftParent, 'organic', { text: '2-я слева', startEdit: false })!;
    const l3 = editor.addChildNode(leftParent, 'organic', { text: '3-я слева', startEdit: false })!;

    editor.cleanUpLayout();
    expect(editor.store.state.doc.nodes[l1]!.geometry.y).toBeLessThan(
      editor.store.state.doc.nodes[l3]!.geometry.y,
    );

    expect(editor.reorderSiblingNodes([l1, l2, l3], 'sort-created-cw')).toBe(true);
    // По часовой на левой стороне: 1-я внизу (6 ч), 3-я наверху (12 ч)
    expect(editor.store.state.doc.nodes[l1]!.geometry.y).toBeGreaterThan(
      editor.store.state.doc.nodes[l3]!.geometry.y,
    );
    // Повторное автовыравнивание не переворачивает обратно отсортированную левую крону
    editor.cleanUpLayout();
    expect(editor.store.state.doc.nodes[l1]!.geometry.y).toBeGreaterThan(
      editor.store.state.doc.nodes[l3]!.geometry.y,
    );
  });

  it('при вторичном ручном перетаскивании рассчитывает нового соседа по 2D-соседству листа ветви, игнорирует чисто горизонтальное удлинение и поддерживает Alt+Drag и Undo', () => {
    const editor = createEditorStore(createEmptyMapDocument('Соседство листа'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const parentId = editor.addChildNode(rootId, 'organic', {
      position: { x: 220, y: 0 },
      text: 'Родитель',
      startEdit: false,
    })!;

    const aId = editor.addChildNode(parentId, 'organic', {
      position: { x: 420, y: 0 },
      text: 'А',
      startEdit: false,
    })!;
    const bId = editor.addChildNode(parentId, 'organic', {
      position: { x: 660, y: 60 },
      text: 'Б длинная ветка для проверки 2D',
      startEdit: false,
    })!;
    const cId = editor.addChildNode(parentId, 'organic', {
      position: { x: 430, y: 120 },
      text: 'В',
      startEdit: false,
    })!;
    const dId = editor.addChildNode(parentId, 'organic', {
      position: { x: 660, y: 180 },
      text: 'Г длинная ветка снизу',
      startEdit: false,
    })!;

    expect(editor.store.state.doc.nodes[parentId]!.childrenIds).toEqual([aId, bId, cId, dId]);

    // 1. Чисто горизонтальное удлинение ветки Б (+110 по X, +6 по Y) НЕ меняет порядок сиблингов
    editor.beginTransaction('Растягивание ветки');
    editor.moveNodeBy(bId, 110, 6, true);
    editor.commitTransaction();
    expect(editor.store.state.doc.nodes[parentId]!.childrenIds).toEqual([aId, bId, cId, dId]);

    // 2. Вторичное перетаскивание Г в транзакции прямо под кончик короткого листа А (435, 18) -> [А, Г, Б, В]
    const dBefore = { ...editor.store.state.doc.nodes[dId]!.geometry };
    editor.beginTransaction('Перенос ветки Г к А');
    const steps = 6;
    const dxStep = (435 - dBefore.x) / steps;
    const dyStep = (18 - dBefore.y) / steps;
    for (let s = 0; s < steps; s++) {
      editor.moveNodeBy(dId, dxStep, dyStep, true);
    }
    editor.commitTransaction();

    expect(editor.store.state.doc.nodes[parentId]!.childrenIds).toEqual([aId, dId, bId, cId]);

    // Автоформатирование закрепляет новый порядок [А, Г, Б, В]
    editor.cleanUpLayout();
    const afterMoveLayout = editor.store.state.doc;
    expect(afterMoveLayout.nodes[aId]!.geometry.y).toBeLessThan(afterMoveLayout.nodes[dId]!.geometry.y);
    expect(afterMoveLayout.nodes[dId]!.geometry.y).toBeLessThan(afterMoveLayout.nodes[bId]!.geometry.y);
    expect(afterMoveLayout.nodes[bId]!.geometry.y).toBeLessThan(afterMoveLayout.nodes[cId]!.geometry.y);

    // Undo откатывает автоформатирование, а второй Undo одним шагом откатывает перетаскивание вместе с порядком childrenIds
    editor.undo();
    editor.undo();
    expect(editor.store.state.doc.nodes[parentId]!.childrenIds).toEqual([aId, bId, cId, dId]);

    // 3. Вынос самой нижней ветки выше самого верхнего листа А -> встаёт первой даже если смещена далеко вправо
    editor.moveNodeTo(dId, 680, -80);
    expect(editor.store.state.doc.nodes[parentId]!.childrenIds).toEqual([dId, aId, bId, cId]);

    // 4. Переподвешивание (Alt+Drag / reparentNode) ставит ветку рядом с ближайшим листом нового родителя, сохраняя исходный createdAt
    const otherParentId = editor.addChildNode(rootId, 'organic', {
      position: { x: 220, y: 340 },
      text: 'Другой родитель',
      startEdit: false,
    })!;
    const guestId = editor.addChildNode(otherParentId, 'organic', {
      position: { x: 440, y: 128 },
      text: 'Переносимая ветвь',
      startEdit: false,
    })!;
    const guestOrigCreatedAt = editor.store.state.doc.nodes[guestId]!.createdAt!;

    // Бросаем guestId в точке (440, 128) — прямо под кончиком В (430, 120)
    expect(
      editor.reparentNode(guestId, parentId, { arrangeOnCanvas: true }),
    ).toBe(true);
    const reparentedDoc = editor.store.state.doc;
    expect(reparentedDoc.nodes[guestId]!.createdAt).toBe(guestOrigCreatedAt);
    const idxC = reparentedDoc.nodes[parentId]!.childrenIds.indexOf(cId);
    const idxGuest = reparentedDoc.nodes[parentId]!.childrenIds.indexOf(guestId);
    expect(idxGuest).toBe(idxC + 1);
  });

  it('бережно сохраняет визуальный порядок старых карт без createdAt и корректно встраивает новые ветви', () => {
    const doc = createEmptyMapDocument('Старая карта');
    const rootId = doc.rootIds[0]!;
    const parent = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Старый раздел',
      x: 220,
      y: 0,
      createdAt: null,
    });
    doc.nodes[parent.id] = parent;
    doc.nodes[rootId]!.childrenIds.push(parent.id);

    // Старые узлы без createdAt, где визуальный Y [L3, L1, L2] отличается от childrenIds [L1, L2, L3]
    const l1 = createChildNode({ doc, parentId: parent.id, kind: 'organic', text: 'L1', x: 420, y: 0, createdAt: null });
    const l2 = createChildNode({ doc, parentId: parent.id, kind: 'organic', text: 'L2', x: 420, y: 80, createdAt: null });
    const l3 = createChildNode({ doc, parentId: parent.id, kind: 'organic', text: 'L3', x: 420, y: -80, createdAt: null });
    doc.nodes[l1.id] = l1;
    doc.nodes[l2.id] = l2;
    doc.nodes[l3.id] = l3;
    parent.childrenIds.push(l1.id, l2.id, l3.id);

    const editor = createEditorStore(doc);
    editor.cleanUpLayout();
    const afterLegacyLayout = editor.store.state.doc;
    expect(afterLegacyLayout.nodes[l3.id]!.geometry.y).toBeLessThan(
      afterLegacyLayout.nodes[l1.id]!.geometry.y,
    );
    expect(afterLegacyLayout.nodes[l1.id]!.geometry.y).toBeLessThan(
      afterLegacyLayout.nodes[l2.id]!.geometry.y,
    );

    // Добавляем новую ветвь с createdAt: старые сохраняют [L3, L1, L2], новая встаёт в конец
    const newId = editor.addChildNode(parent.id, 'organic', { text: 'Новая', startEdit: false })!;
    editor.cleanUpLayout();
    const afterMixedLayout = editor.store.state.doc;
    expect(afterMixedLayout.nodes[l3.id]!.geometry.y).toBeLessThan(
      afterMixedLayout.nodes[l1.id]!.geometry.y,
    );
    expect(afterMixedLayout.nodes[l1.id]!.geometry.y).toBeLessThan(
      afterMixedLayout.nodes[l2.id]!.geometry.y,
    );
    expect(afterMixedLayout.nodes[l2.id]!.geometry.y).toBeLessThan(
      afterMixedLayout.nodes[newId]!.geometry.y,
    );

    // Сортировка по созданию ставит старые узлы (по fallback индексу childrenIds: L1, L2, L3) перед новой ветвью
    expect(editor.reorderSiblingNodes([l1.id, l2.id, l3.id, newId], 'sort-created-cw')).toBe(true);
    expect(editor.store.state.doc.nodes[parent.id]!.childrenIds).toEqual([
      l1.id,
      l2.id,
      l3.id,
      newId,
    ]);
  });
});
