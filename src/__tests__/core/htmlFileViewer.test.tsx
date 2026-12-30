// SPDX-License-Identifier: MIT

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeInspector } from '../../components/inspector/NodeInspector';
import { NodeContentSplitPane } from '../../components/viewer/NodeContentSplitPane';
import { createEmptyMapDocument } from '../../core/model/document';
import { extractHtmlTitle, markdownSource } from '../../core/model/markdownNote';
import type { AttachedFile } from '../../core/model/types';
import { findFileViewerFor } from '../../core/plugins/registry';
import { createEditorStore } from '../../core/store/editorStore';
import { registerBuiltinPlugins } from '../../plugins';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('HTML File Viewer (sandboxed preview + opt-in interactivity + code + fullscreen)', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    registerBuiltinPlugins();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  const makeHtmlFile = (id: string, name: string, mimeType = 'text/html'): AttachedFile => ({
    id,
    assetId: `asset-${id}`,
    name,
    mimeType,
    byteSize: 256,
  });

  it('matches .html, .htm and text/html files with viewer-html ahead of viewer-text', () => {
    expect(findFileViewerFor(makeHtmlFile('1', 'studio.html', 'text/html'))?.id).toBe('viewer-html');
    expect(findFileViewerFor(makeHtmlFile('2', 'demo.htm', 'application/octet-stream'))?.id).toBe(
      'viewer-html',
    );
    expect(findFileViewerFor(makeHtmlFile('3', 'page', 'text/html; charset=utf-8'))?.id).toBe(
      'viewer-html',
    );
  });

  it('opens HTML in strict static sandbox by default, enables opt-in JS without allow-same-origin, supports code/fullscreen, and resets per file', async () => {
    const viewer = findFileViewerFor(makeHtmlFile('f1', 'studio.html'))!;
    const bytes1 = new TextEncoder().encode(
      '<!DOCTYPE html><html><body><h1>Живая студия</h1><script>console.log(1)</script></body></html>',
    );
    const bytes2 = new TextEncoder().encode('<!DOCTYPE html><html><body><h1>Другой файл</h1></body></html>');
    const onDownload = vi.fn();
    const onClose = vi.fn();

    const renderFile = async (file: AttachedFile, bytes: Uint8Array) => {
      await act(async () => {
        root.render(
          viewer.renderViewer({
            file,
            bytes,
            objectUrl: null,
            isDark: true,
            onDownload,
            onClose,
          }),
        );
      });
    };

    const file1 = makeHtmlFile('f1', 'studio.html');
    await renderFile(file1, bytes1);

    // 1. По умолчанию открывается в безопасном статическом режиме (sandbox="")
    const getIframe = () => document.querySelector<HTMLIFrameElement>('iframe.fp-html-frame');
    expect(getIframe()).not.toBeNull();
    expect(getIframe()!.getAttribute('sandbox')).toBe('');
    expect(getIframe()!.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(getIframe()!.getAttribute('srcdoc')).toContain('Живая студия');
    expect(container.textContent).toContain('Скрипты отключены для безопасности');

    // 2. Включение интерактива добавляет allow-scripts, но строго БЕЗ allow-same-origin
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-html-toggle-interactive]')!.click();
    });
    const interactiveSandbox = getIframe()!.getAttribute('sandbox') ?? '';
    expect(interactiveSandbox).toContain('allow-scripts');
    expect(interactiveSandbox).not.toContain('allow-same-origin');
    expect(container.textContent).toContain('Интерактивный режим в изолированной песочнице');

    // 3. Полноэкранный режим рендерит ровно 1 iframe в оверлее и закрывается по Escape
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-html-fullscreen-btn]')!.click();
    });
    expect(document.querySelector('[data-testid="html-fullscreen-overlay"]')).not.toBeNull();
    expect(document.querySelectorAll('iframe.fp-html-frame')).toHaveLength(1);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.querySelector('[data-testid="html-fullscreen-overlay"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // 4. Переключение в режим «Код» показывает исходник с нумерацией строк
    const codeBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Код',
    )!;
    await act(async () => {
      codeBtn.click();
    });
    expect(getIframe()).toBeNull();
    expect(container.textContent).toContain('<!DOCTYPE html>');

    // 5. При переключении на другой HTML-файл интерактивность автоматически сбрасывается обратно в безопасный режим
    const file2 = makeHtmlFile('f2', 'other.html');
    await renderFile(file2, bytes2);
    expect(getIframe()).not.toBeNull();
    expect(getIframe()!.getAttribute('sandbox')).toBe('');
    expect(getIframe()!.getAttribute('srcdoc')).toContain('Другой файл');
  });

  it('supports HTML node content type in inspector (MD <-> HTML), sandboxed preview, inline edit («Правка»), and HTML paste auto-detection', async () => {
    const doc = createEmptyMapDocument('Прототип');
    const editor = createEditorStore(doc);
    const id = editor.addChildNode(doc.rootIds[0]!, 'organic', { text: 'Prototype', startEdit: false })!;
    const rawHtml =
      '<!DOCTYPE html><html lang="ru"><head><title>Онбординг новичка</title></head><body><h1>Привет</h1></body></html>';
    editor.setMarkdownNote(id, rawHtml);
    editor.selectNode(id);

    expect(extractHtmlTitle(rawHtml)).toBe('Онбординг новичка');

    // 1. В инспекторе есть кнопка HTML рядом с MD; переключение сохраняет исходник и меняет бейдж/заголовок
    await act(async () => {
      root.render(
        <NodeInspector editor={editor} activeTab="content" onTabChange={() => {}} onClose={() => {}} />,
      );
    });
    const htmlBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'HTML',
    );
    expect(htmlBtn).toBeDefined();
    await act(async () => {
      htmlBtn!.click();
    });
    expect(editor.store.state.doc.nodes[id]!.attachments.notesFormat).toBe('html');
    expect(container.textContent).toContain('Заметка · HTML');
    expect(container.querySelector<HTMLTextAreaElement>('.inspector-body textarea')?.value).toBe(rawHtml);

    // 2. В NodeContentSplitPane HTML-узел открывается в изолированной песочнице с кнопкой «Правка» (не «Код»)
    await act(async () => {
      root.render(
        <NodeContentSplitPane
          editor={editor}
          nodeId={id}
          activeTab={{ kind: 'note' }}
          pinned={false}
          isDark={true}
          widthPercent={46}
          onTabChange={() => {}}
          onTogglePin={() => {}}
          onOpenInspector={() => {}}
          onClose={() => {}}
        />,
      );
    });

    const iframe = container.querySelector<HTMLIFrameElement>('iframe.fp-html-frame');
    expect(iframe).not.toBeNull();
    expect(iframe!.getAttribute('sandbox')).toBe('');
    expect(iframe!.getAttribute('srcdoc')).toContain('Онбординг новичка');

    // Включаем интерактив — allow-scripts без allow-same-origin
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-html-toggle-interactive]')!.click();
    });
    const sandbox = container.querySelector<HTMLIFrameElement>('iframe.fp-html-frame')!.getAttribute('sandbox') ?? '';
    expect(sandbox).toContain('allow-scripts');
    expect(sandbox).not.toContain('allow-same-origin');

    // Кнопка «Правка» переключает в живой редактор <textarea>, Esc возвращает на «Страницу»
    const editBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Правка',
    )!;
    expect(editBtn).toBeDefined();
    await act(async () => {
      editBtn.click();
    });
    const ta = container.querySelector<HTMLTextAreaElement>('textarea.fp-note-editor')!;
    expect(ta).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(ta, '<!DOCTYPE html><html><body><h2>Обновлено</h2></body></html>');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(markdownSource(editor.store.state.doc.nodes[id]!.attachments.notesHtml)).toContain('Обновлено');

    await act(async () => {
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('textarea.fp-note-editor')).toBeNull();
    expect(container.querySelector<HTMLIFrameElement>('iframe.fp-html-frame')?.getAttribute('srcdoc')).toContain(
      'Обновлено',
    );

    // 3. Автодетект HTML при вставке в пустую заметку узла
    const freshId = editor.addChildNode(doc.rootIds[0]!, 'organic', { text: 'Макет', startEdit: false })!;
    editor.appendMarkdownNote(freshId, '<!DOCTYPE html><html><body><p>Demo</p></body></html>');
    expect(editor.store.state.doc.nodes[freshId]!.attachments.notesFormat).toBe('html');
  });
});
