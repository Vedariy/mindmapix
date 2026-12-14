import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyMapDocument, createChildNode } from '../../core/model/document';
import { editSpace, member, revision } from '../../core/model/thoughtSpace';
import { addInterpretation, foldRevision } from '../../core/model/thoughtDepth';
import { DepthLens } from '../../plugins/thought-space/DepthLens';
import { mapRepository } from '../../io/storage/mapRepository';

let dispose = () => {};
afterEach(() => {
  dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(readonly = false) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const d = createEmptyMapDocument('Начало');
  const root = d.nodes[d.rootIds[0]];
  for (const [i, title] of ['Часть A', 'Часть Б', 'Часть В'].entries()) {
    const n = createChildNode({
      doc: d,
      parentId: root.id,
      id: String(i),
      text: title,
      kind: 'box',
      x: 110,
      y: i * 140,
    });
    d.nodes[n.id] = n;
    root.childrenIds.push(n.id);
  }
  const rev = revision(editSpace(d), [member(d, '0'), member(d, '1')]);
  const start = foldRevision(d, rev.id, { x: 340, y: 90 }, 'Композиция');
  addInterpretation(d, start, [member(d, '1'), member(d, '2')], 'Ещё один взгляд');
  d.nodes[start].attachments.linkedMapId = 'external';
  const original = structuredClone(d);
  const host = document.createElement('div');
  document.body.append(host);
  const r = createRoot(host),
    exit = vi.fn();
  dispose = () => {
    act(() => r.unmount());
    host.remove();
  };
  act(() =>
    r.render(
      <DepthLens
        start={start}
        doc={d}
        dark={false}
        shared={readonly}
        writable={!readonly}
        availableMaps={[]}
        variants={{}}
        onExit={exit}
        onInterpret={vi.fn()}
        addChild={() => false}
      />,
    ),
  );
  const dialog = document.querySelector('dialog')!;
  const get = (label: string) =>
    [...dialog.querySelectorAll('button')].find(
      (n) => n.getAttribute('aria-label') === label || n.textContent?.trim().startsWith(label),
    );
  function click(label: string) {
    const button = get(label);
    if (!button) throw Error('Нет действия ' + label);
    act(() => button.click());
  }
  const key = (key: string) =>
    act(() => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
  return { dialog, get, click, key, exit, d, original };
}

describe('Погружение', () => {
  it('changes scale and navigates a child, keeping the parent view and its document', () => {
    const { dialog, click, key, exit, d, original } = mount();
    click('Целое');
    expect(dialog.querySelectorAll('[data-depth-part]')).toHaveLength(0);
    click('Части');
    click('Ещё один взгляд');
    expect(dialog.querySelector('[data-depth-part="2"]')).toBeTruthy();
    click('Часть В');
    expect(dialog.querySelector('[aria-current]')?.textContent).toBe('Часть В');
    key('Escape');
    expect(dialog.querySelector('.td-views [aria-pressed=true]')?.textContent).toContain(
      'Ещё один взгляд',
    );
    key('Escape');
    expect(exit).toHaveBeenCalledTimes(1);
    expect(d).toEqual(original);
  });
  it('keeps a shared read-only session local and blocks loading a private map', () => {
    const load = vi.spyOn(mapRepository, 'loadMapWithAssets');
    const { get, click, d, original } = mount(true);
    expect(get('Добавить ветвь')).toBeUndefined();
    expect(get('Другое раскрытие')).toBeUndefined();
    expect(get('Связь с личной картой')?.disabled).toBe(true);
    click('Связь с личной картой');
    click('Ещё один взгляд');
    expect(load).not.toHaveBeenCalled();
    expect(d).toEqual(original);
  });
});
