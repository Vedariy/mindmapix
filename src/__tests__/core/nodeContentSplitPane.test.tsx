// SPDX-License-Identifier: MIT

import { act, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { NodeInspector } from '../../components/inspector/NodeInspector';
import {
  NodeContentSplitPane,
  resolveDefaultNodeContentTab,
  type NodeContentTab,
} from '../../components/viewer/NodeContentSplitPane';
import { createEmptyMapDocument } from '../../core/model/document';
import { markdownSource } from '../../core/model/markdownNote';
import { createEditorStore } from '../../core/store/editorStore';
import { mapRepository } from '../../io/storage/mapRepository';
import { registerBuiltinPlugins } from '../../plugins';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Wave 2: Unified notes & NodeContentSplitPane', () => {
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

  it('opens split viewer when clicking 📝 even on legacy HTML notes without notesFormat=markdown', async () => {
    const doc = createEmptyMapDocument('Карта');
    const editor = createEditorStore(doc);
    const id = editor.addChildNode(doc.rootIds[0]!, 'organic', { text: 'Обычная', startEdit: false })!;
    editor.setNotesHtml(id, '<p>Старый <strong>HTML</strong> текст</p>');
    const openNote = vi.fn();

    await act(async () => {
      root.render(
        <MindMapCanvas
          editor={editor}
          spacePressed={false}
          onOpenInspectorTab={() => {}}
          onOpenMarkdownNote={openNote}
        />,
      );
    });

    const badgeTitle = Array.from(container.querySelectorAll('svg title')).find(
      (el) => el.textContent === 'Открыть заметку узла',
    );
    expect(badgeTitle).toBeDefined();
    await act(async () => {
      badgeTitle!.parentElement!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(openNote).toHaveBeenCalledWith(id);
  });

  it('renders «Открыть во вьювере» button in NodeInspector for both Rich and Markdown notes', async () => {
    const doc = createEmptyMapDocument('Карта');
    const editor = createEditorStore(doc);
    const id = editor.addChildNode(doc.rootIds[0]!, 'organic', { text: 'Узел', startEdit: false })!;
    editor.selectNode(id);
    const onOpenNodeContent = vi.fn();

    await act(async () => {
      root.render(
        <NodeInspector
          editor={editor}
          activeTab="content"
          onTabChange={() => {}}
          onClose={() => {}}
          onOpenNodeContent={onOpenNodeContent}
        />,
      );
    });

    const btn = container.querySelector<HTMLButtonElement>('button[aria-label="Открыть во вьювере"]');
    expect(btn).not.toBeNull();
    await act(async () => {
      btn!.click();
    });
    expect(onOpenNodeContent).toHaveBeenCalledWith(id);
  });

  it('switches cleanly across Note, Attached File, and Web Link tabs and allows quick link add in NodeContentSplitPane', async () => {
    const doc = createEmptyMapDocument('Проект');
    const editor = createEditorStore(doc);
    const id = editor.addChildNode(doc.rootIds[0]!, 'organic', { text: 'Спека', startEdit: false })!;
    editor.setNotesHtml(id, '<p><strong>Описание</strong> модуля</p>');
    editor.addLink(id, 'https://docs.example.com/guide');

    const assetId = 'asset-readme';
    const fileBytes = new TextEncoder().encode('# Спецификация\n\nТекст файла');
    await mapRepository.saveSingleAsset(doc.id, assetId, fileBytes, 'text/markdown');
    editor.attachFileToNode(id, {
      id: assetId,
      mimeType: 'text/markdown',
      byteSize: fileBytes.byteLength,
      originalName: 'spec.md',
    });

    const Harness = () => {
      const [tab, setTab] = useState<NodeContentTab>(() =>
        resolveDefaultNodeContentTab(editor.store.state.doc.nodes[id]!),
      );
      const [pinned, setPinned] = useState(false);
      return (
        <NodeContentSplitPane
          editor={editor}
          nodeId={id}
          activeTab={tab}
          pinned={pinned}
          isDark={false}
          widthPercent={46}
          onTabChange={setTab}
          onTogglePin={() => setPinned((v) => !v)}
          onOpenInspector={() => {}}
          onClose={() => {}}
        />
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    // 1. Вкладки содержат Заметку, spec.md и docs.example.com
    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map((b) => b.textContent?.trim())).toEqual([
      'Заметка',
      'spec.md',
      'docs.example.com',
    ]);
    expect(container.querySelector('article.fp-markdown-article strong')?.textContent).toBe('Описание');

    // 2. Переключение на прикреплённый файл spec.md
    await act(async () => {
      tabs[1]!.click();
    });
    expect(container.textContent).toContain('Спецификация');
    // В файле кнопка «Исходник», не «Правка»
    expect(
      Array.from(container.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Исходник'),
    ).toBe(true);

    // 3. Переключение на веб-ресурс
    await act(async () => {
      tabs[2]!.click();
    });
    const iframe = container.querySelector<HTMLIFrameElement>('iframe');
    expect(iframe).not.toBeNull();
    expect(iframe!.src).toBe('https://docs.example.com/guide');

    // 4. Быстрое добавление ссылки из шапки
    const addLinkBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Добавить ссылку к узлу"]',
    )!;
    await act(async () => {
      addLinkBtn.click();
    });
    const urlInput = container.querySelector<HTMLInputElement>('input[type="url"]')!;
    await act(async () => {
      setInputValue(urlInput, 'https://api.example.com/v2');
    });
    const submitBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Добавить',
    )!;
    await act(async () => {
      submitBtn.click();
    });
    expect(container.querySelector<HTMLIFrameElement>('iframe')?.src).toBe(
      'https://api.example.com/v2',
    );
    expect(markdownSource(editor.store.state.doc.nodes[id]!.attachments.notesHtml)).toContain('Описание');
  });

  it('respects air-gapped policy on Web Link tab inside NodeContentSplitPane', async () => {
    const doc = createEmptyMapDocument('Секрет');
    doc.settings.aiAccessPolicy = 'air-gapped';
    const editor = createEditorStore(doc);
    const id = editor.addChildNode(doc.rootIds[0]!, 'organic', { text: 'Ссылка', startEdit: false })!;
    editor.addLink(id, 'https://external.example.com');

    await act(async () => {
      root.render(
        <NodeContentSplitPane
          editor={editor}
          nodeId={id}
          activeTab={{ kind: 'link', url: 'https://external.example.com' }}
          pinned={false}
          isDark={false}
          widthPercent={46}
          onTabChange={() => {}}
          onTogglePin={() => {}}
          onOpenInspector={() => {}}
          onClose={() => {}}
        />,
      );
    });

    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).toContain('изолированном режиме');
  });
});
