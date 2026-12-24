import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyMapDocument, FREE_NOTE_TONE_PALETTE } from '../../core/model/document';
import { resetAppSettings } from '../../core/store/appSettingsStore';
import { createEditorStore, resolveInheritedChildKind } from '../../core/store/editorStore';
import {
  getNodeVisualDefaults,
  getRelationshipVisualDefaults,
  resetEntityVisualDefaults,
} from '../../core/store/entityVisualDefaultsStore';
import { createStickyLeaflet, setStickyLeafletTone } from '../../plugins/sticky-clusters';

describe('Наследование визуальных настроек по умолчанию из предыдущей настройки типа сущности', () => {
  beforeEach(() => {
    resetEntityVisualDefaults();
  });

  afterEach(() => {
    resetEntityVisualDefaults();
  });

  it('запоминает и применяет настройки свободной заметки (шрифт, B/I, фигура, оттенок/цвет) и не смешивает их с другими типами', () => {
    const doc = createEmptyMapDocument('Тест заметок');
    const editor = createEditorStore(doc);
    const rootId = editor.store.state.doc.rootIds[0]!;

    const note1 = createStickyLeaflet(editor, {
      worldPos: { x: 260, y: -60 },
      text: 'Первая заметка',
      startEdit: false,
    });

    // Настраиваем первую заметку
    setStickyLeafletTone(editor, [note1], 'sky');
    editor.updateNodeStyle(note1, {
      fontSize: 17,
      bold: true,
      italic: true,
      fontFamily: 'Georgia',
    });
    editor.setBoxShape(note1, 'diamond');

    // Новая заметка автоматически наследует все визуальные настройки предыдущей
    const note2 = createStickyLeaflet(editor, {
      worldPos: { x: 480, y: -60 },
      text: 'Вторая заметка',
      startEdit: false,
    });
    const n2 = editor.store.state.doc.nodes[note2]!;
    expect(n2.style.boxShape).toBe('diamond');
    expect(n2.presentation).toBe('box');
    expect(n2.style.fontSize).toBe(17);
    expect(n2.style.bold).toBe(true);
    expect(n2.style.italic).toBe(true);
    expect(n2.style.fontFamily).toBe('Georgia');
    expect(n2.style.branchColor).toBe(FREE_NOTE_TONE_PALETTE.sky.stroke);
    expect(n2.style.fillColor).toBe(FREE_NOTE_TONE_PALETTE.sky.fill);
    expect(
      (n2.pluginData?.['sticky-clusters'] as { colorTone?: string } | undefined)?.colorTone,
    ).toBe('sky');

    // Возврат фигуры на «Заметка» (note) и смена цвета на произвольный
    editor.setBoxShape(note2, 'note');
    editor.setBranchColor(note2, '#7c3aed');

    const note3 = createStickyLeaflet(editor, {
      worldPos: { x: 680, y: -60 },
      text: 'Третья заметка',
      startEdit: false,
    });
    const n3 = editor.store.state.doc.nodes[note3]!;
    expect(n3.style.boxShape).toBe('note');
    expect(n3.presentation).toBe('sticky-note');
    expect(n3.style.branchColor).toBe('#7c3aed');
    expect(n3.style.fontSize).toBe(17);
    expect(n3.style.bold).toBe(true);

    // Органическая ветка и ветка-блок в дереве НЕ затронуты настройками свободной заметки
    const organicId = editor.addChildNode(rootId, 'organic', {
      text: 'Обычная ветка',
      startEdit: false,
    })!;
    const boxId = editor.addChildNode(rootId, 'box', {
      text: 'Обычный блок',
      startEdit: false,
    })!;
    expect(editor.store.state.doc.nodes[organicId]!.style.bold).toBe(false);
    expect(editor.store.state.doc.nodes[organicId]!.style.italic).toBe(false);
    expect(editor.store.state.doc.nodes[boxId]!.style.boxShape).toBeUndefined();
    expect(editor.store.state.doc.nodes[boxId]!.style.bold).toBe(false);
  });

  it('раздельно запоминает визуальные настройки для box, organic, central и relationship', () => {
    const doc = createEmptyMapDocument('Типы сущностей');
    const editor = createEditorStore(doc);
    const rootId = editor.store.state.doc.rootIds[0]!;

    // 1. Ветка-блок (box)
    const box1 = editor.addChildNode(rootId, 'box', { text: 'Блок 1', startEdit: false })!;
    editor.setBoxShape(box1, 'hexagon');
    editor.setFillColor(box1, '#fef3c7');
    editor.updateNodeStyle(box1, { fontSize: 18, bold: true, italic: false });

    const box2 = editor.addChildNode(rootId, 'box', { text: 'Блок 2', startEdit: false })!;
    const b2 = editor.store.state.doc.nodes[box2]!;
    expect(b2.style.boxShape).toBe('hexagon');
    expect(b2.style.fillColor).toBe('#fef3c7');
    expect(b2.style.fontSize).toBe(18);
    expect(b2.style.bold).toBe(true);

    // 2. Органическая ветка (organic)
    const org1 = editor.addChildNode(rootId, 'organic', { text: 'Ветка 1', startEdit: false })!;
    editor.updateNodeStyle(org1, { fontSize: 19, italic: true, textColor: '#0f766e' });

    const org2 = editor.addChildNode(rootId, 'organic', { text: 'Ветка 2', startEdit: false })!;
    const o2 = editor.store.state.doc.nodes[org2]!;
    expect(o2.style.fontSize).toBe(19);
    expect(o2.style.italic).toBe(true);
    expect(o2.style.bold).toBe(false);
    expect(o2.style.textColor).toBe('#0f766e');

    // Конвертация органической ветки в блок подхватывает последнюю фигуру блока
    editor.setNodeKind(org2, 'box');
    expect(editor.store.state.doc.nodes[org2]!.style.boxShape).toBe('hexagon');

    // 3. Центральная идея (central)
    editor.setCentralShape(rootId, 'cloud');
    editor.setBranchColor(rootId, '#7c3aed', false);
    editor.setFillColor(rootId, '#f5f3ff');
    editor.updateNodeStyle(rootId, { fontSize: 32, italic: true });

    const central2 = editor.addCentralIdea({ x: 520, y: 0 }, 'Второй центр');
    const c2 = editor.store.state.doc.nodes[central2]!;
    expect(c2.style.centralShape).toBe('cloud');
    expect(c2.style.branchColor).toBe('#7c3aed');
    expect(c2.style.fillColor).toBe('#f5f3ff');
    expect(c2.style.fontSize).toBe(32);
    expect(c2.style.italic).toBe(true);

    // 4. Соединительная линия (relationship)
    const rel1 = editor.addRelationship(box1, org1, 'Первая связь')!;
    editor.setRelationshipsColor([rel1], '#dc2626');
    editor.updateRelationshipsStyle([rel1], {
      lineStyle: 'solid',
      strokeWidth: 4,
      arrowEnds: 'both',
      fontSize: 15,
      italic: true,
    });

    const rel2 = editor.addRelationship(box2, central2, 'Вторая связь')!;
    const r2 = editor.store.state.doc.relationships!.find((r) => r.id === rel2)!;
    expect(r2.color).toBe('#dc2626');
    expect(r2.style?.lineStyle).toBe('solid');
    expect(r2.style?.strokeWidth).toBe(4);
    expect(r2.style?.arrowEnds).toBe('both');
    expect(r2.style?.fontSize).toBe(15);
    expect(r2.style?.italic).toBe(true);
  });

  it('не перезаписывает настройки по умолчанию при попытке изменить заблокированный узел и очищается при resetAppSettings', () => {
    const doc = createEmptyMapDocument('Lock и сброс');
    const editor = createEditorStore(doc);

    const note1 = createStickyLeaflet(editor, {
      worldPos: { x: 240, y: 40 },
      text: 'Заблокированная заметка',
      startEdit: false,
    });
    editor.toggleLock(note1);
    editor.updateNodeStyle(note1, { fontSize: 28, bold: true });
    editor.setBoxShape(note1, 'cloud');
    setStickyLeafletTone(editor, [note1], 'rose');

    expect(getNodeVisualDefaults('free-note')).toEqual({});

    // Разблокируем, меняем настройки и убеждаемся, что resetAppSettings всё сбрасывает
    editor.toggleLock(note1);
    editor.updateNodeStyle(note1, { fontSize: 20, bold: true });
    editor.setBoxShape(note1, 'callout');
    expect(getNodeVisualDefaults('free-note')).toMatchObject({
      fontSize: 20,
      bold: true,
      boxShape: 'callout',
    });

    resetAppSettings();
    expect(getNodeVisualDefaults('free-note')).toEqual({});
    expect(getRelationshipVisualDefaults()).toEqual({});
  });

  it('при Tab и Enter наследует формат (блок или ветка) и стиль непосредственно от родителя/соседа', () => {
    const doc = createEmptyMapDocument('Наследование Tab/Enter');
    const editor = createEditorStore(doc);
    const rootId = editor.store.state.doc.rootIds[0]!;

    // Создаём и стилизуем блок (box)
    const parentBoxId = editor.addChildNode(rootId, 'box', {
      text: 'Родительский блок',
      startEdit: false,
    })!;
    editor.setBranchColor(parentBoxId, '#0284c7', false);
    editor.setFillColor(parentBoxId, '#13283c');
    editor.setBoxShape(parentBoxId, 'hexagon');
    editor.updateNodeStyle(parentBoxId, {
      fontFamily: 'Georgia',
      fontSize: 20,
      bold: true,
      italic: true,
      textColor: '#e0f2fe',
    });

    // Создаём и стилизуем совершенно другую органическую ветку, чтобы сбить глобальные defaults
    const otherOrgId = editor.addChildNode(rootId, 'organic', {
      text: 'Другая ветка',
      startEdit: false,
    })!;
    editor.setBranchColor(otherOrgId, '#f97316', false);
    editor.updateNodeStyle(otherOrgId, {
      fontFamily: 'Inter',
      fontSize: 13,
      bold: false,
      italic: false,
      textColor: '#222222',
    });

    // Также создаём другой блок со своим стилем, чтобы сбить defaults для box
    const otherBoxId = editor.addChildNode(rootId, 'box', {
      text: 'Другой блок',
      startEdit: false,
    })!;
    editor.setBoxShape(otherBoxId, 'diamond');
    editor.setFillColor(otherBoxId, '#fef08a');
    editor.updateNodeStyle(otherBoxId, { fontSize: 12, bold: false, italic: false });

    // 1. Tab на родительском блоке -> дочерний узел становится БЛОКОМ с точным стилем родителя
    const parentBox = editor.store.state.doc.nodes[parentBoxId]!;
    const tabChildId = editor.addChildNode(parentBoxId, resolveInheritedChildKind(parentBox), {
      inheritParentStyle: true,
      startEdit: false,
    })!;
    const tabChild = editor.store.state.doc.nodes[tabChildId]!;
    expect(tabChild.kind).toBe('box');
    expect(tabChild.style.branchColor).toBe('#0284c7');
    expect(tabChild.style.fillColor).toBe('#13283c');
    expect(tabChild.style.boxShape).toBe('hexagon');
    expect(tabChild.style.fontFamily).toBe('Georgia');
    expect(tabChild.style.fontSize).toBe(20);
    expect(tabChild.style.bold).toBe(true);
    expect(tabChild.style.italic).toBe(true);
    expect(tabChild.style.textColor).toBe('#e0f2fe');

    // 2. Enter на дочернем блоке -> соседний узел тоже БЛОК с точным стилем этого узла
    const enterSiblingBoxId = editor.addSiblingNode(tabChildId, false)!;
    const enterSiblingBox = editor.store.state.doc.nodes[enterSiblingBoxId]!;
    expect(enterSiblingBox.kind).toBe('box');
    expect(enterSiblingBox.parentId).toBe(parentBoxId);
    expect(enterSiblingBox.style.branchColor).toBe('#0284c7');
    expect(enterSiblingBox.style.fillColor).toBe('#13283c');
    expect(enterSiblingBox.style.boxShape).toBe('hexagon');
    expect(enterSiblingBox.style.fontFamily).toBe('Georgia');
    expect(enterSiblingBox.style.fontSize).toBe(20);
    expect(enterSiblingBox.style.bold).toBe(true);
    expect(enterSiblingBox.style.italic).toBe(true);
    expect(enterSiblingBox.style.textColor).toBe('#e0f2fe');

    // 3. Tab и Enter на органической ветке -> органические ветки с её стилем
    const orgNode = editor.store.state.doc.nodes[otherOrgId]!;
    const orgChildId = editor.addChildNode(otherOrgId, resolveInheritedChildKind(orgNode), {
      inheritParentStyle: true,
      startEdit: false,
    })!;
    const orgChild = editor.store.state.doc.nodes[orgChildId]!;
    expect(orgChild.kind).toBe('organic');
    expect(orgChild.style.branchColor).toBe('#f97316');
    expect(orgChild.style.fontFamily).toBe('Inter');
    expect(orgChild.style.fontSize).toBe(13);
    expect(orgChild.style.bold).toBe(false);

    const orgSiblingId = editor.addSiblingNode(orgChildId, false)!;
    const orgSibling = editor.store.state.doc.nodes[orgSiblingId]!;
    expect(orgSibling.kind).toBe('organic');
    expect(orgSibling.style.branchColor).toBe('#f97316');
    expect(orgSibling.style.fontSize).toBe(13);
  });
});
