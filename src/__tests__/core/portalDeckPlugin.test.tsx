// SPDX-License-Identifier: Apache-2.0

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { ReferenceMapSplitPane } from '../../components/viewer/ReferenceMapSplitPane';
import { createEmptyMapDocument } from '../../core/model/document';
import { setPluginEnabled } from '../../core/plugins/registry';
import { createEditorStore } from '../../core/store/editorStore';
import { BUILTIN_PLUGINS, registerBuiltinPlugins } from '../../plugins';
import {
  PORTAL_DECK_PLUGIN_ID,
  closePortalDeck,
  computePortalDeckPosition,
} from '../../plugins/portal-deck';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Portal Deck Plugin (Apache-2.0): пульт портала подкарт (Перейти / Открыть справа)', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    registerBuiltinPlugins();
    for (const plugin of BUILTIN_PLUGINS) {
      setPluginEnabled(plugin.id, true);
    }
    closePortalDeck();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(() => {
    closePortalDeck();
    act(() => {
      root.unmount();
    });
    container.remove();
    for (const plugin of BUILTIN_PLUGINS) {
      setPluginEnabled(plugin.id, true);
    }
  });

  it('удерживает позицию пульта в пределах видимого экрана у правого и нижнего края', () => {
    const clampedRight = computePortalDeckPosition({ x: 1270, y: 120 }, { width: 1280, height: 800 });
    expect(clampedRight.left).toBeLessThanOrEqual(1280 - 276 - 12);
    expect(clampedRight.top).toBe(130);

    const flippedUp = computePortalDeckPosition({ x: 500, y: 760 }, { width: 1280, height: 800 });
    expect(flippedUp.top).toBeLessThan(760 - 100);
  });

  it('показывает пульт портала при клике, поддерживает «Перейти», «Справа», Alt+клик, Escape, повторный клик и откат при выключении плагина', async () => {
    const doc = createEmptyMapDocument('IBG');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const projId = editor.addChildNode(rootId, 'organic', {
      text: 'StreamDonation',
      startEdit: false,
    })!;
    editor.linkNodeToSubmap(projId, 'map-streamdonation', 'платформа StreamDonation');

    const onOpenLinkedMap = vi.fn();
    const onOpenLinkedMapInSplit = vi.fn();
    const onOpenInspectorTab = vi.fn();

    await act(async () => {
      root.render(
        <MindMapCanvas
          editor={editor}
          spacePressed={false}
          onOpenInspectorTab={onOpenInspectorTab}
          onOpenLinkedMap={onOpenLinkedMap}
          onOpenLinkedMapInSplit={onOpenLinkedMapInSplit}
          availableMaps={[
            {
              id: 'map-streamdonation',
              title: 'платформа StreamDonation',
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
              nodeCount: 42,
              rootCount: 1,
            },
          ]}
        />,
      );
    });

    const portalBadge = () =>
      container.querySelector<SVGGElement>('[data-submap-portal="map-streamdonation"]')!;
    expect(portalBadge()).not.toBeNull();

    // 1. Одиночный клик открывает пульт портала, переход ещё не произошёл
    await act(async () => {
      portalBadge().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    const deck = document.body.querySelector('[data-testid="portal-deck-popover"]');
    expect(deck).not.toBeNull();
    expect(deck!.textContent).toContain('платформа StreamDonation');
    expect(onOpenLinkedMap).not.toHaveBeenCalled();

    // 2. Клик «Справа» закрывает пульт и вызывает открытие в правой split-панели
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-testid="portal-deck-split"]')!
        .click();
    });
    expect(document.body.querySelector('[data-testid="portal-deck-popover"]')).toBeNull();
    expect(onOpenLinkedMapInSplit).toHaveBeenCalledWith({
      linkedMapId: 'map-streamdonation',
      linkedMapTitle: 'платформа StreamDonation',
      portalNodeId: projId,
    });

    // 3. Повторное открытие -> клик «Перейти» вызывает навигацию в карту
    await act(async () => {
      portalBadge().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    expect(document.body.querySelector('[data-testid="portal-deck-popover"]')).not.toBeNull();
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-testid="portal-deck-navigate"]')!
        .click();
    });
    expect(document.body.querySelector('[data-testid="portal-deck-popover"]')).toBeNull();
    expect(onOpenLinkedMap).toHaveBeenCalledTimes(1);
    expect(onOpenLinkedMap).toHaveBeenLastCalledWith('map-streamdonation');

    // 4. Escape закрывает пульт без переходов
    await act(async () => {
      portalBadge().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    expect(document.body.querySelector('[data-testid="portal-deck-popover"]')).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelector('[data-testid="portal-deck-popover"]')).toBeNull();
    expect(onOpenLinkedMap).toHaveBeenCalledTimes(1);

    // 5. Повторный клик по тому же значку при открытом пульте сразу переходит в карту
    await act(async () => {
      portalBadge().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    await act(async () => {
      portalBadge().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    expect(document.body.querySelector('[data-testid="portal-deck-popover"]')).toBeNull();
    expect(onOpenLinkedMap).toHaveBeenCalledTimes(2);

    // 6. Alt + клик сразу открывает карту в правой панели без пульта
    await act(async () => {
      portalBadge().dispatchEvent(
        new MouseEvent('click', { bubbles: true, detail: 1, altKey: true }),
      );
    });
    expect(document.body.querySelector('[data-testid="portal-deck-popover"]')).toBeNull();
    expect(onOpenLinkedMapInSplit).toHaveBeenCalledTimes(2);

    // 7. Кнопка настроек в пульте выделяет узел и открывает вкладку content инспектора
    await act(async () => {
      portalBadge().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-testid="portal-deck-settings"]')!
        .click();
    });
    expect(editor.store.state.selectedNodeId).toBe(projId);
    expect(onOpenInspectorTab).toHaveBeenCalledWith('content');

    // 8. При отключении плагина portal-deck клик по значку портала откатывается к мгновенному переходу в 1 клик
    await act(async () => {
      setPluginEnabled(PORTAL_DECK_PLUGIN_ID, false);
    });
    await act(async () => {
      portalBadge().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    expect(document.body.querySelector('[data-testid="portal-deck-popover"]')).toBeNull();
    expect(onOpenLinkedMap).toHaveBeenCalledTimes(3);
  });

  it('ReferenceMapSplitPane в режиме portal отображает заголовок портала и бейдж чужой звезды', async () => {
    await act(async () => {
      root.render(
        <ReferenceMapSplitPane
          request={{
            sourceMapId: 'map-missing-local',
            sourceMapTitle: 'платформа StreamDonation',
            highlightNodeIds: [],
            mode: 'portal',
            workspaceName: 'Инфраструктура Beta',
            workspaceColor: '#10b981',
          }}
          widthPercent={46}
          onPlantNodeAsSeed={() => {}}
          onOpenFullMap={() => {}}
          onClose={() => {}}
        />,
      );
    });

    const pane = container.querySelector('[data-testid="reference-map-split-pane"]');
    expect(pane).not.toBeNull();
    expect(pane?.getAttribute('data-split-mode')).toBe('portal');
    expect(pane?.textContent).toContain('платформа StreamDonation');
    expect(pane?.textContent).toContain('Портал · Просмотр');
    expect(pane?.textContent).toContain('Инфраструктура Beta');
  });
});
