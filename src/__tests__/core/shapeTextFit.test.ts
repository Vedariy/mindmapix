// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { BOX_SHAPES, CENTRAL_SHAPES } from '../../core/geometry/boxShapes';
import {
  computeBoxDimensions,
  computeCentralDimensions,
  computeShapeTextLayout,
  computeTextEditDimensions,
} from '../../core/geometry/textLayout';
import { createEmptyMapDocument } from '../../core/model/document';
import type { MindNode } from '../../core/model/types';
import { createEditorStore } from '../../core/store/editorStore';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';

function layout(node: MindNode) {
  const dims = node.kind === 'central' ? computeCentralDimensions(node) : computeBoxDimensions(node);
  const label = computeShapeTextLayout(node, dims);
  expect(label.width).toBeLessThanOrEqual(label.innerWidth);
  expect(label.height).toBeLessThanOrEqual(label.innerHeight);
  return label;
}

describe('Текст внутри фигуры', () => {
  it('расширяет овал во время ввода и сохраняет размеры черновика при подтверждении', () => {
    const editor = createEditorStore(createEmptyMapDocument('Мой'));
    const doc = editor.store.state.doc;
    const root = doc.nodes[doc.rootIds[0]!]!;
    const text = 'Мой secure-харнесс';
    const draft = computeTextEditDimensions(root, text, doc);
    expect(draft.width).toBeGreaterThan(root.geometry.width!);
    expect(root.text).toBe('Мой');
    editor.updateNodeText(root.id, text);
    const saved = editor.store.state.doc.nodes[root.id]!;
    expect(computeCentralDimensions(saved)).toEqual(draft);
    const label = layout(saved);
    expect(label.fontSize).toBe(root.style.fontSize);
    expect(label.lines.join(' ').replace('- ', '-')).toBe(text);
    expect((label.width / (draft.width - 8)) ** 2 + (label.height / (draft.height - 8)) ** 2)
      .toBeLessThan(1);
    editor.undo();
    expect(editor.store.state.doc.nodes[root.id]!.geometry).toEqual(root.geometry);
  });

  it('помнит кегль при повторном сжатии, сохранении, увеличении, смене стиля и отмене', () => {
    const editor = createEditorStore(createEmptyMapDocument('Мой secure-харнесс'));
    const id = editor.store.state.doc.rootIds[0]!;
    editor.updateNodeStyle(id, { fontSize: 31, italic: true });
    editor.resizeNode(id, 128, 70);
    const small = layout(editor.store.state.doc.nodes[id]!).fontSize;
    expect(small).toBeLessThan(31);
    expect(renderStandaloneSvg(editor.store.state.doc)).toContain(`font-size="${small}"`);
    const reopened = createEditorStore(JSON.parse(JSON.stringify(editor.store.state.doc)));
    const resize = (w: number, h: number) => {
      reopened.resizeNode(id, w, h);
      const node = reopened.store.state.doc.nodes[id]!;
      expect(node.style.fontSize).toBe(31);
      expect(computeCentralDimensions(node)).toEqual({ width: w, height: h });
      return layout(node).fontSize;
    };
    const medium = resize(210, 116);
    expect(medium).toBeGreaterThan(small);
    expect(medium).toBeLessThan(31);
    expect(resize(520, 320)).toBe(31);
    expect(resize(750, 500)).toBe(31);
    expect(resize(128, 70)).toBe(small);
    reopened.updateNodeStyle(id, { fontSize: 24 });
    reopened.resizeNode(id, 520, 320);
    expect(layout(reopened.store.state.doc.nodes[id]!).fontSize).toBe(24);
    reopened.undo();
    expect(layout(reopened.store.state.doc.nodes[id]!).fontSize).toBeLessThan(24);
  });

  it('при вводе в сжатый блок растит сам блок, не уменьшая текст ещё раз', () => {
    const editor = createEditorStore(createEmptyMapDocument('Корень'));
    const id = editor.addChildNode(editor.store.state.doc.rootIds[0]!, 'box', {
      text: 'Заголовок', startEdit: false,
    })!;
    editor.resizeNode(id, 92, 48);
    const node = editor.store.state.doc.nodes[id]!;
    const before = layout(node);
    const text = 'Сверхдлинноесловобезпробелов\nВторая строка\nТретья строка';
    const draft = computeTextEditDimensions(node, text, editor.store.state.doc);
    expect(draft.width).toBeGreaterThan(92);
    expect(draft.height).toBeGreaterThan(48);
    editor.updateNodeText(id, text);
    const saved = editor.store.state.doc.nodes[id]!;
    expect(computeBoxDimensions(saved)).toEqual(draft);
    expect(layout(saved).fontSize).toBeGreaterThanOrEqual(before.fontSize);
    editor.resizeNode(id, 1200, 900);
    expect(layout(editor.store.state.doc.nodes[id]!).fontSize).toBe(node.style.fontSize);
  });

  it('учитывает иконки, длинные слова и пустые строки во всех формах центра и блока', () => {
    const doc = createEmptyMapDocument('Заголовок\n\nДлинноеСловоБезПереноса');
    const node = doc.nodes[doc.rootIds[0]!]!;
    node.attachments.icons = ['⭐'];
    for (const shape of [...CENTRAL_SHAPES, ...BOX_SHAPES]) {
      node.kind = 'textAlign' in shape ? 'box' : 'central';
      if ('textAlign' in shape) node.style.boxShape = shape.id;
      else node.style.centralShape = shape.id;
      node.geometry.userSized = false;
      const auto = layout(node);
      expect(auto.fontSize).toBe(node.style.fontSize);
      expect(auto.lines[0]).toContain('⭐');
      expect(auto.lines).toContain('');
      Object.assign(node.geometry, { width: 72, height: 36, userSized: true });
      const manual = layout(node);
      expect(manual.fontSize).toBeGreaterThan(0);
      expect(manual.fontSize).toBeLessThan(node.style.fontSize);
    }
  });
});
