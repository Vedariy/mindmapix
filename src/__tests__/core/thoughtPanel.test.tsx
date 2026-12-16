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
  it('lets a question change the field without selecting a nearby topic or changing the map', () => {
    const { editor, el, click, press } = mount();
    const before = editor.store.state;
    const card = () => el.querySelector('[data-field-card]')!;
    const position = () => card().parentElement!.getAttribute('transform');
    const halo = () => el.querySelector('[data-field-halo] ellipse[stroke]')!;
    // Aim at the visible neighbour without dragging the original node.
    const svg = el.querySelector('.is-preview')!;
    const pointer = (type: string) =>
      act(() => {
        svg.dispatchEvent(
          new MouseEvent(type, { bubbles: true, clientX: 100, clientY: 30, buttons: 1 }),
        );
      });
    pointer('pointerdown');
    pointer('pointerup');
    expect(el.querySelector('[data-field-halo="nearby"]')).toBeTruthy();
    expect(el.querySelector('[aria-label="Свой вопрос"]')).toBeNull();
    const at = position();
    click('Задать вопрос');
    click('Что помогает?');
    const dash = halo().getAttribute('stroke-dasharray');
    click('Что мешает?');
    expect(halo().getAttribute('stroke-dasharray')).not.toBe(dash);
    expect(position()).toBe(at);
    expect(card().textContent).toContain('Что мешает?');
    expect(el.querySelector('.ts-field-summary')?.textContent).toBe('Только положение');
    expect(editor.store.state.doc).toBe(before.doc);
    expect(editor.store.state.revision).toBe(before.revision);
    click('Свернуть панель');
    expect(el.querySelector('.ts-body')?.hasAttribute('hidden')).toBe(true);
    press('ArrowRight');
    expect(position()).not.toBe(at);
    click('Развернуть панель');
    click('Оставить здесь');
    const doc = editor.store.state.doc;
    expect(Object.values(readSpace(doc)!.placements)[0].contextRefs).toEqual([]);
    expect(JSON.stringify(doc)).not.toContain('Что мешает?');
    click('Ещё одно место');
    expect(card().textContent).toContain('Примерка');
    expect(el.textContent).not.toContain('Что мешает?');
  });
  it('keeps a self-authored question out of the saved reading, including its inherited note', () => {
    const { editor, el, click, topic } = mount();
    const type = (selector: string, value: string) => {
      const field = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
      act(() => {
        field.focus();
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(
          field,
          value,
        );
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    click('Оставить здесь');
    type('textarea', 'Сохранённое пояснение');
    click('Сохранить пояснение');
    click('Ещё одно место');
    click('Задать вопрос');
    const question = 'Где место тишине?';
    type('input[aria-label="Свой вопрос"]', question);
    const preview = el.querySelector('[data-field-card]')!;
    expect(preview.textContent).toContain(question);
    const current = preview.parentElement!.getAttribute('transform');
    act(() =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      ),
    );
    expect(preview.parentElement!.getAttribute('transform')).toBe(current);
    act(() => el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    click('Оставить здесь');
    const doc = editor.store.state.doc;
    const placements = Object.values(readSpace(doc)!.placements);
    expect(placements).toHaveLength(2);
    expect(placements[1]).toMatchObject({ contextRefs: [topic.id], note: 'Сохранённое пояснение' });
    expect(JSON.stringify(doc)).not.toContain(question);
    act(() => editor.undo());
    expect(Object.keys(readSpace(editor.store.state.doc)!.placements)).toHaveLength(1);
  });
  it('restores the last point after a cancelled gesture and keeps the chosen theme', () => {
    const { editor, el, click, topic } = mount();
    const layer = el.querySelector('.is-preview')!;
    const send = (type: string, x: number, id: number) =>
      act(() => {
        const event = new MouseEvent(type, { bubbles: true, buttons: 1, clientX: x, clientY: 32 });
        Object.defineProperty(event, 'pointerId', { value: id });
        layer.dispatchEvent(event);
      });
    const pos = () =>
      el.querySelector('[data-field-card]')!.parentElement!.getAttribute('transform');
    send('pointerdown', 95, 1);
    send('pointerup', 95, 1);
    const initial = pos();
    act(() => el.querySelector<HTMLButtonElement>('.ts-field-near button')!.click());
    send('pointerdown', 600, 2);
    expect(pos()).not.toBe(initial);
    send('pointercancel', 600, 3);
    expect(pos()).not.toBe(initial);
    send('pointercancel', 600, 2);
    expect(pos()).toBe(initial);
    expect(el.querySelector('[data-field-halo="selected"]')).toBeTruthy();
    send('pointerdown', 700, 4);
    send('pointerup', 700, 4);
    send('lostpointercapture', 700, 4);
    expect(pos()).not.toBe(initial);
    click('Оставить здесь');
    expect(Object.values(readSpace(editor.store.state.doc)!.placements)[0].contextRefs).toEqual([
      topic.id,
    ]);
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
