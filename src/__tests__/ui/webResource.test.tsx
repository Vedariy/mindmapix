// SPDX-License-Identifier: MIT

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { WebResourcePane, youtubePlayerUrl } from '../../components/viewer/WebResourcePane';
import { createEmptyMapDocument } from '../../core/model/document';
import {
  WEB_RESOURCE_EVENT,
  webAddress,
  requestWebResource,
  type WebResourceRequest,
} from '../../core/plugins/webResource';
import { createEditorStore } from '../../core/store/editorStore';
import { registerBuiltinPlugins } from '../../plugins';

const url = 'https://resource.invalid/guide';

describe('Веб-ресурс', () => {
  it('не открывает специальные схемы, адреса с паролем и внешние HTTP-страницы', () => {
    for (const value of [
      'javascript:alert(1)',
      'file:///x',
      'http://example.org',
      'data:text/html,x',
      'https://u:pw@example.org',
      '//evil.invalid',
    ]) {
      expect(webAddress(value)).toBeNull();
    }
    expect(webAddress('http://127.0.0.1:8080/guide')).toBe('http://127.0.0.1:8080/guide');
  });

  it('меняет адрес карточки и соответствующий атрибут одной командой, сохраняя другие ссылки', () => {
    const doc = createEmptyMapDocument('Адрес');
    const editor = createEditorStore(doc);
    const id = editor.addChildNode(doc.rootIds[0], 'box', {
      content: { type: 'link', url },
      link: url,
      startEdit: false,
    })!;
    editor.addLink(id, 'https://second.invalid/');
    const read = () => editor.store.state.doc.nodes[id].attachments.links.map((link) => link.url);
    editor.setNodeContent(id, { type: 'link', url: url + '2' });
    expect(read()).toEqual([url + '2', 'https://second.invalid/']);
    editor.undo();
    expect(read()).toEqual([url, 'https://second.invalid/']);
    expect(editor.store.state.doc.nodes[id].content).toEqual({ type: 'link', url });
  });

  it('обрабатывает двойной клик по карточке и клик по значкам, сохраняя идентификатор владельца', async () => {
    registerBuiltinPlugins();
    const doc = createEmptyMapDocument('Исследование');
    const editor = createEditorStore(doc);
    const parent = doc.rootIds[0];
    editor.addLink(parent, url);
    const id = editor.addChildNode(parent, 'box', {
      content: { type: 'link', url },
      startEdit: false,
    })!;
    const calls: WebResourceRequest[] = [];
    const receive = (e: Event) => calls.push((e as CustomEvent<WebResourceRequest>).detail);
    window.addEventListener(WEB_RESOURCE_EVENT, receive);
    const el = document.createElement('div');
    document.body.appendChild(el);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const root = createRoot(el);
    const external = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      await act(async () => {
        root.render(
          <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
        );
      });
      expect(calls).toHaveLength(0);
      const fire = (selector: string, name: string) => {
        const target = el.querySelector(selector);
        expect(target, selector).toBeTruthy();
        target!.dispatchEvent(new MouseEvent(name, { bubbles: true }));
      };
      fire('[data-node-id="' + id + '"]', 'dblclick');
      fire('[data-media-widget="link"]', 'dblclick');
      fire('[data-media-widget="link"] circle', 'click');
      fire('[data-web-resource-badge="' + id + '"]', 'click');
      fire('[data-web-resource-badge="' + parent + '"]', 'click');
      expect(calls.map((c) => c.nodeId)).toEqual([id, id, id, id, parent]);
      expect(calls.every((c) => c.url === url && c.editor === editor)).toBe(true);
      expect(external).not.toHaveBeenCalled();
      expect(editor.store.state.editingNodeId).toBeNull();
      const close = vi.fn();
      await act(async () => {
        root.render(<WebResourcePane request={calls[0]} widthPercent={46} onClose={close} />);
      });
      const frame = el.querySelector('iframe')!;
      expect(frame.src).toBe(url);
      expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms');
      expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
      expect(el.querySelector('a[target="_blank"]')?.getAttribute('href')).toBe(url);
      const source = 'https://www.youtube.com/watch?v=AYDfORjFaiA&t=1m23s&si=ignored';
      await act(async () => {
        root.render(<WebResourcePane request={{ ...calls[0], url: source }} widthPercent={46} onClose={close} />);
      });
      const player = el.querySelector('iframe')!;
      expect(player.src).toBe('https://www.youtube-nocookie.com/embed/AYDfORjFaiA?start=83');
      expect(player.getAttribute('referrerpolicy')).toBe('origin');
      expect(player.hasAttribute('allowfullscreen')).toBe(true);
      expect(el.querySelector('a[target="_blank"]')?.getAttribute('href')).toBe(source);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(close).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener(WEB_RESOURCE_EVENT, receive);
      external.mockRestore();
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
      el.remove();
    }
  });

  it('отказывается загружать веб-ресурс из изолированной карты', () => {
    const doc = createEmptyMapDocument('Приватно');
    doc.settings.aiAccessPolicy = 'air-gapped';
    const editor = createEditorStore(doc);
    editor.addLink(doc.rootIds[0], url);
    const listener = vi.fn();
    const warn = vi.spyOn(window, 'alert').mockImplementation(() => {});
    window.addEventListener(WEB_RESOURCE_EVENT, listener);
    try {
      requestWebResource(editor, doc.rootIds[0]);
      expect(warn).toHaveBeenCalledOnce();
      expect(listener).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      window.removeEventListener(WEB_RESOURCE_EVENT, listener);
    }
  });
});

it('распознаёт ссылки YouTube только на известных доменах и путях видео', () => {
  for (const path of ['youtu.be/', 'm.youtube.com/shorts/', 'youtube.com/live/', 'www.youtube.com/embed/']) {
    expect(youtubePlayerUrl('https://' + path + 'AYDfORjFaiA?t=90')).toBe(
      'https://www.youtube-nocookie.com/embed/AYDfORjFaiA?start=90',
    );
  }
  expect(youtubePlayerUrl('https://youtube.com.example.org/watch?v=AYDfORjFaiA')).toBeNull();
  expect(youtubePlayerUrl('https://youtube.com/watch?v=bad')).toBeNull();
  expect(youtubePlayerUrl('https://youtube.com/@AYDfORjFaiA')).toBeNull();
});
