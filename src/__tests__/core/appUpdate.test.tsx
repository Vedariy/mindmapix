// SPDX-License-Identifier: MIT

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppSettingsModal } from '../../components/settings/AppSettingsModal';
import { createEmptyMapDocument } from '../../core/model/document';
import { createEditorStore } from '../../core/store/editorStore';
import {
  APP_VERSION,
  applyAppUpdate,
  checkForAppUpdate,
  getAppUpdateState,
  parseWorkOfflineMeta,
  resetAppUpdateStateForTests,
} from '../../io/appUpdate';
import { mapRepository } from '../../io/storage/mapRepository';

describe('App Update („Обновить приложение“)', () => {
  const origFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = origFetch;
    resetAppUpdateStateForTests();
    vi.restoreAllMocks();
  });

  it('обнаруживает новый билд по work-offline.js и безопасно обновляет приложение без потери правок карты', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

    expect(
      parseWorkOfflineMeta(
        'self.workOffline = { version: "111aaa222bbb", appVersion: "0.6.0", assets: [] };',
      ),
    ).toEqual({ version: '111aaa222bbb', appVersion: '0.6.0' });

    let remoteHash = '111aaa222bbb';
    let remoteAppVersion = APP_VERSION;
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('work-offline.js')) {
        return new Response(
          `self.workOffline = { version: "${remoteHash}", appVersion: "${remoteAppVersion}", assets: [] };`,
          { status: 200 },
        );
      }
      return new Response('', { status: 200 });
    }) as typeof fetch;

    // 1. Первичная проверка фиксирует текущий загруженный хэш сборки — обновления пока нет
    expect(await checkForAppUpdate()).toBe(false);
    expect(getAppUpdateState().updateAvailable).toBe(false);

    // 2. На сервере вышел новый билд -> checkForAppUpdate выставляет updateAvailable + remoteVersion
    remoteHash = '999fff888eee';
    remoteAppVersion = '0.6.1';
    expect(await checkForAppUpdate()).toBe(true);
    expect(getAppUpdateState()).toMatchObject({
      updateAvailable: true,
      remoteVersion: '0.6.1',
    });

    // 3. Рендерим AppSettingsModal — отображается бейдж новой версии и кнопка «Обновить приложение»
    const doc = createEmptyMapDocument('Карта перед обновлением');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    editor.startEditing(rootId);
    editor.updateNodeText(rootId, 'Сохранённая перед обновлением мысль');

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    await act(async () => {
      root.render(<AppSettingsModal open={true} onClose={() => {}} editor={editor} />);
    });

    expect(container.querySelector('[data-testid="app-update-available-badge"]')?.textContent).toContain(
      '0.6.1',
    );
    expect(container.querySelector('[data-testid="app-update-btn"]')?.textContent).toContain(
      'Обновить приложение',
    );

    // 4. Мокаем Service Worker и CacheStorage и вызываем applyAppUpdate —
    // карта сохраняется в IndexedDB, кэши mindmapix-pwa-* и SW очищаются, вызывается reload
    const unregister = vi.fn(async () => true);
    const deleteCache = vi.fn(async () => true);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: async () => undefined,
        getRegistrations: async () => [{ unregister }],
      },
    });
    Object.defineProperty(window, 'caches', {
      configurable: true,
      value: {
        keys: async () => ['mindmapix-pwa-v5-old', 'unrelated-cache'],
        delete: deleteCache,
      },
    });

    const reload = vi.fn();
    await act(async () => {
      await applyAppUpdate({ editor, reload });
    });

    expect(editor.store.state.editingNodeId).toBeNull();
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith('mindmapix-pwa-v5-old');
    expect(reload).toHaveBeenCalledTimes(1);

    const saved = await mapRepository.loadMapWithAssets(doc.id);
    expect(saved?.document.nodes[rootId]?.text).toBe('Сохранённая перед обновлением мысль');

    await mapRepository.deleteMap(doc.id);
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
