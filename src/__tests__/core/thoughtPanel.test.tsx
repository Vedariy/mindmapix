import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useStore } from '@tanstack/react-store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyMapDocument, createFreeNode } from '../../core/model/document';
import { readSpace } from '../../core/model/thoughtSpace';
import type { CollabSessionSnapshot, CollabSessionPort } from '../../core/plugins/types';
import { createEditorStore } from '../../core/store/editorStore';
import { ThoughtPanel } from '../../plugins/thought-space';

function mount(collabSession?: CollabSessionPort) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const doc = createEmptyMapDocument('Основная мысль');
  const topic = createFreeNode({
    doc,
    x: 90,
    y: 20,
    text: 'Возможности',
    presentation: 'sticky-note',
  });
  doc.nodes[topic.id] = topic;
  const editor = createEditorStore(doc);
  editor.selectNode(doc.rootIds[0]);
  const el = document.createElement('div');
  document.body.append(el);
  const root = createRoot(el);
  function Test() {
    const current = useStore(editor.store, (s) => s.doc);
    return (
      <ThoughtPanel doc={current} editor={editor} isDark={false} collabSession={collabSession} />
    );
  }
  act(() => root.render(<Test />));
  cleanup = () => {
    act(() => root.unmount());
    el.remove();
  };
  function button(text: string) {
    const b = [...el.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') || b.textContent)?.trim() === text,
    );
    if (!b) throw Error(text + ' отсутствует в ' + el.textContent);
    return b;
  }
  const click = (text: string) =>
    act(() => {
      button(text).click();
    });
  const press = (key: string) =>
    act(() => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    });
  click('Пространство мысли');
  click('Примерить рядом');
  return { editor, el, button, click, press, topic };
}

let cleanup = () => {};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe('Примерка на холсте', () => {
  it('keeps movement, suggestions and cancellation entirely local', () => {
    const { editor, el, press } = mount();
    const before = editor.store.state;
    const pos = () => el.querySelector('.ts-layer > g > g:last-child')?.getAttribute('transform');
    const initial = pos();
    press('ArrowRight');
    expect(pos()).not.toBe(initial);
    act(() =>
      el
        .querySelector('input[type="checkbox"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );
    press('Escape');
    expect(el.querySelector('.is-preview')).toBeNull();
    expect(editor.store.state.doc).toBe(before.doc);
    expect(editor.store.state.revision).toBe(before.revision);
    expect(readSpace(before.doc)).toBeUndefined();
  });
  it('commits only selected contexts and undoes in one step', () => {
    const { editor, el, click, topic } = mount();
    const box = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    act(() => {
      box.click();
    });
    click('Оставить здесь');
    const state = readSpace(editor.store.state.doc)!;
    expect(Object.values(state.placements)[0].contextRefs).toEqual([topic.id]);
    expect(Object.keys(state.contours)).toHaveLength(0);
    act(() => editor.undo());
    expect(readSpace(editor.store.state.doc)).toBeUndefined();
  });
  it('rejects a stale draft before creating a revision', () => {
    const { editor, el, click } = mount();
    act(() =>
      editor.applyDocMutation('Изменение', (d) => {
        d.nodes[d.rootIds[0]].text = 'Другая формулировка';
      }),
    );
    click('Оставить здесь');
    expect(readSpace(editor.store.state.doc)).toBeUndefined();
    expect(el.querySelector('[role=status]')?.textContent).toContain('Карта изменилась');
    expect(el.querySelector('.is-preview')).toBeTruthy();
  });
  it('checks permissions again at commit even before the UI has rerendered', () => {
    let snapshot: CollabSessionSnapshot = {
      status: 'connected',
      syncedInitialDoc: true,
      canEditThoughtSpace: true,
    };
    const { editor, el, click } = mount({
      subscribe: () => () => {},
      getSnapshot: () => snapshot,
    } as unknown as CollabSessionPort);
    snapshot = { ...snapshot, canEditThoughtSpace: false };
    click('Оставить здесь');
    expect(readSpace(editor.store.state.doc)).toBeUndefined();
    expect(el.querySelector('[role=status]')?.textContent).toContain('Запись недоступна');
  });
});
