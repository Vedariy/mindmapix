// SPDX-License-Identifier: MIT

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReferenceMapSplitPane } from '../../components/viewer/ReferenceMapSplitPane';
import { SendToMapModal } from '../../components/viewer/SendToMapModal';
import { createEmptyMapDocument } from '../../core/model/document';
import { markdownSource } from '../../core/model/markdownNote';
import { createEditorStore } from '../../core/store/editorStore';
import { clearCrossMapClipboardForTests } from '../../io/storage/crossMapClipboard';
import { buildMapSummary, createDefaultWorkspace, mapRepository } from '../../io/storage/mapRepository';
import { registerBuiltinPlugins } from '../../plugins';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Two-way ReferenceMapSplitPane & SendToMapModal teleport', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    registerBuiltinPlugins();
    clearCrossMapClipboardForTests();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    clearCrossMapClipboardForTests();
  });

  it('transfers subtrees both ways (Right -> Left and Left -> Right) in ReferenceMapSplitPane preserving HTML/MD notes', async () => {
    const leftDoc = createEmptyMapDocument('Левая карта');
    const leftEditor = createEditorStore(leftDoc);
    const leftRoot = leftDoc.rootIds[0]!;
    const leftBranch = leftEditor.addChildNode(leftRoot, 'organic', {
      text: 'Из левой в правую',
      startEdit: false,
    })!;
    leftEditor.setMarkdownNote(leftBranch, 'Контент слева');

    const rightDoc = createEmptyMapDocument('Правая карта');
    const rightEditor = createEditorStore(rightDoc);
    const rightRoot = rightDoc.rootIds[0]!;
    const rightBranch = rightEditor.addChildNode(rightRoot, 'box', {
      text: 'Из правой в левую',
      startEdit: false,
    })!;
    rightEditor.setHtmlNote(rightBranch, '<!DOCTYPE html><html><body><p>Макет</p></body></html>');
    await mapRepository.saveMap(rightEditor.store.state.doc);

    const ws = createDefaultWorkspace();
    await act(async () => {
      root.render(
        <ReferenceMapSplitPane
          request={{
            sourceMapId: rightDoc.id,
            sourceMapTitle: 'Правая карта',
            highlightNodeIds: [rightBranch],
            mode: 'transfer',
          }}
          widthPercent={48}
          activeEditor={leftEditor}
          availableMaps={[buildMapSummary(leftEditor.store.state.doc), buildMapSummary(rightEditor.store.state.doc)]}
          workspaces={[ws]}
          onSwitchReferenceMap={() => {}}
          onPlantNodeAsSeed={() => {}}
          onOpenFullMap={() => {}}
          onClose={() => {}}
        />,
      );
      await new Promise((r) => setTimeout(r, 60));
    });

    // 1. Справа -> Налево: при выделенном корне слева прививает правую ветку с её HTML-контентом
    leftEditor.selectNode(leftRoot);
    const toLeftBtn = container.querySelector<HTMLButtonElement>('[data-testid="plant-reference-seed-btn"]')!;
    expect(toLeftBtn).not.toBeNull();
    await act(async () => {
      toLeftBtn.click();
      await new Promise((r) => setTimeout(r, 40));
    });

    const leftKids = leftEditor.store.state.doc.nodes[leftRoot]!.childrenIds.map(
      (id) => leftEditor.store.state.doc.nodes[id]!,
    );
    const importedFromRight = leftKids.find((n) => n.text === 'Из правой в левую');
    expect(importedFromRight).toBeDefined();
    expect(importedFromRight!.attachments.notesFormat).toBe('html');
    expect(markdownSource(importedFromRight!.attachments.notesHtml)).toContain('<p>Макет</p>');

    // 2. Слева -> Направо: отправляем выделенную ветку из левой карты прямо в правую карту
    await act(async () => {
      leftEditor.selectNode(leftBranch);
    });
    const toRightBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="send-active-to-reference-btn"]',
    )!;
    expect(toRightBtn.disabled).toBe(false);
    await act(async () => {
      toRightBtn.click();
      await new Promise((r) => setTimeout(r, 60));
    });

    const savedRight = await mapRepository.loadMapWithAssets(rightDoc.id);
    const foundInRight = Object.values(savedRight!.document.nodes).find(
      (n) => n.text === 'Из левой в правую',
    );
    expect(foundInRight).toBeDefined();
    expect(markdownSource(foundInRight!.attachments.notesHtml)).toBe('Контент слева');
  });

  it('teleports a subtree via SendToMapModal in Move mode and optionally leaves a portal link on the source branch', async () => {
    const srcDoc = createEmptyMapDocument('Основная карта');
    const srcEditor = createEditorStore(srcDoc);
    const branchId = srcEditor.addChildNode(srcDoc.rootIds[0]!, 'organic', {
      text: 'Блок оплаты',
      startEdit: false,
    })!;
    srcEditor.addChildNode(branchId, 'organic', { text: 'Stripe', startEdit: false });
    srcEditor.addChildNode(branchId, 'organic', { text: 'Крипта', startEdit: false });
    await mapRepository.saveMap(srcEditor.store.state.doc);

    const dstDoc = createEmptyMapDocument('Финансы');
    await mapRepository.saveMap(dstDoc);

    const onSent = vi.fn();
    const ws = createDefaultWorkspace();

    await act(async () => {
      root.render(
        <SendToMapModal
          editor={srcEditor}
          nodeIds={[branchId]}
          availableMaps={[buildMapSummary(srcEditor.store.state.doc), buildMapSummary(dstDoc)]}
          workspaces={[ws]}
          onClose={() => {}}
          onSent={onSent}
        />,
      );
      await new Promise((r) => setTimeout(r, 60));
    });

    // Переключаем режим на «Переместить» и включаем «Оставить ссылку-портал»
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="send-mode-move"]')!.click();
    });
    const portalCheckbox = container.querySelector<HTMLInputElement>(
      '[data-testid="send-leave-portal-checkbox"]',
    )!;
    expect(portalCheckbox).not.toBeNull();
    await act(async () => {
      portalCheckbox.click();
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="confirm-send-to-map-btn"]')!.click();
      await new Promise((r) => setTimeout(r, 60));
    });

    expect(onSent).toHaveBeenCalledWith(
      expect.objectContaining({
        targetMapId: dstDoc.id,
        transferMode: 'move',
        graftedCount: 3,
      }),
    );

    // В исходной карте узел остался как портал на целевую карту, а его дочерние ветки уехали
    const portalNode = srcEditor.store.state.doc.nodes[branchId]!;
    expect(portalNode).toBeDefined();
    expect(portalNode.attachments.linkedMapId).toBe(dstDoc.id);
    expect(portalNode.childrenIds).toHaveLength(0);

    // В целевой карте появилось полное поддерево из 3 узлов
    const loadedDst = await mapRepository.loadMapWithAssets(dstDoc.id);
    const movedRoot = Object.values(loadedDst!.document.nodes).find(
      (n) => n.text === 'Блок оплаты',
    );
    expect(movedRoot).toBeDefined();
    expect(movedRoot!.childrenIds).toHaveLength(2);
  });
});
