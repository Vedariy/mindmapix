import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument, createChildNode, createFreeNode } from '../../core/model/document';
import { member, enclose, readSpace } from '../../core/model/thoughtSpace';
import { bounds, scene, standalone } from '../../plugins/thought-space/scene';

function example(side: number) {
  const doc = createEmptyMapDocument('StreamDonation');
  const root = doc.nodes[doc.rootIds[0]!]!;
  function child(parent: typeof root, x: number, y: number, text: string) {
    const n = createChildNode({
      doc,
      parentId: parent.id,
      x: root.geometry.x + side * x,
      y: root.geometry.y + y,
      kind: 'organic',
      text,
    });
    doc.nodes[n.id] = n;
    parent.childrenIds.push(n.id);
    return n;
  }
  const flow = child(root, 400, -152, 'Флоу разработки');
  const features = child(root, 295, 0, 'Фичи');
  const obs = child(features, 426, -40, 'OBS');
  child(features, 426, 36, 'Layout');
  const nodes = [
    obs,
    flow,
    child(flow, 519, -207, 'Фронт'),
    child(flow, 493, -152, 'Бэк'),
    child(flow, 607, -98, 'Тестирование'),
  ];
  enclose(
    doc,
    nodes.map((n) => member(doc, n.id)),
  );
  return { doc, root, nodes };
}

describe('Thought contour geometry', () => {
  it.each([1, -1])(
    'joins a curved fork and nearby OBS without enclosing the root (side %i)',
    (side) => {
      const { doc, root, nodes } = example(side);
      const space = readSpace(doc)!;
      const contour = scene(doc, space, bounds(doc)).contours[0]!;
      expect(contour.pathD.match(/M /g)).toHaveLength(1);
      expect(contour.pathD).toMatch(/Z$/);
      expect(contour.pathD).not.toMatch(/NaN|Infinity/);
      const b = contour.boxes[0]!;
      expect(side > 0 ? b.minX - root.geometry.x : root.geometry.x - b.maxX).toBeGreaterThan(75);
      expect(b.maxY).toBeLessThan(root.geometry.y);
      expect(b.minY).toBeLessThan(nodes[2]!.geometry.y - 25);
      expect(contour.at.y + 13).toBeLessThan(b.minY);
      expect(standalone({ doc, isDarkTheme: true })!.underlaySvg).toContain(`d="${contour.pathD}"`);
      doc.viewport.zoom = 0.4;
      expect(scene(doc, space, bounds(doc)).contours[0]!.pathD).toBe(contour.pathD);
      nodes[1]!.collapsed = true;
      expect(scene(doc, space, bounds(doc)).contours[0]!.boxes[0]!.minY).toBeGreaterThan(b.minY);
    },
  );

  it('keeps distant groups visible without drawing a bridge across the map', () => {
    const doc = createEmptyMapDocument('Места');
    const members = [-25000, 25000].map((x) => {
      const n = createFreeNode({ doc, x, y: 10, text: 'Заметка', presentation: 'sticky-note' });
      doc.nodes[n.id] = n;
      return member(doc, n.id);
    });
    enclose(doc, members);
    const c = scene(doc, readSpace(doc)!, bounds(doc)).contours[0]!;
    expect(c.pathD.match(/M /g)).toHaveLength(2);
    expect(c.pathD).not.toMatch(/NaN|Infinity/);
  });
});
