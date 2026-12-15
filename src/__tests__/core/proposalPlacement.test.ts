import { expect, it } from 'vitest';
import { computeNodeWorldBounds2D } from '../../core/layout/smartLayout';
import { createChildNode, createEmptyMapDocument } from '../../core/model/document';
import { graftGhostProposalIntoDocument } from '../../core/model/horizon';

it('оставляет подпись дочерней ветки и предыдущие заметки свободными при повторном посеве', () => {
  const doc = createEmptyMapDocument('Карта');
  const root = doc.nodes[doc.rootIds[0]!]!;
  const anchor = createChildNode({ doc, parentId: root.id, kind: 'organic', text: 'Что это?', x: -230, y: -240 });
  doc.nodes[anchor.id] = anchor;
  root.childrenIds.push(anchor.id);
  const child = createChildNode({ doc, parentId: anchor.id, kind: 'organic',
    text: 'Гайд отличный, но нужны доработки', x: -575, y: -240 });
  doc.nodes[child.id] = child;
  anchor.childrenIds.push(child.id);
  const original = JSON.stringify(doc.nodes);
  const occupied = [computeNodeWorldBounds2D(doc, child)];
  for (const id of ['one', 'two', 'three']) {
    graftGhostProposalIntoDocument(doc, {
      id, anchorNodeId: anchor.id, title: 'Заметка в почве', authorId: 'me', authorName: 'Я',
      authorKind: 'human', createdAt: '2026-12-15', morphology: id === 'one' ? 'soil-seed' : 'branch-sprout',
    }, id === 'one' ? undefined : { mode: 'plant-as-seed' });
    const note = doc.nodes[id]!;
    const b = computeNodeWorldBounds2D(doc, note);
    for (const other of occupied) {
      expect(b.maxX <= other.minX || b.minX >= other.maxX ||
        b.maxY <= other.minY || b.minY >= other.maxY).toBe(true);
    }
    expect(note.projection?.offsetY).toBe(note.geometry.y - anchor.geometry.y);
    expect(note.projection?.offsetX).toBe(note.geometry.x - anchor.geometry.x);
    occupied.push(b);
  }
  expect([root, anchor, child]).toEqual(Object.values(JSON.parse(original)));
});
