// SPDX-License-Identifier: MIT

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttachedFile } from '../../core/model/types';
import { findFileViewerFor } from '../../core/plugins/registry';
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
});
