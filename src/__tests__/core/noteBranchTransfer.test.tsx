// SPDX-License-Identifier: MIT

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeContentSplitPane } from '../../components/viewer/NodeContentSplitPane';
import { createEmptyMapDocument } from '../../core/model/document';
import { markdownSource } from '../../core/model/markdownNote';
import {
  parseMarkdownToBranchTree,
  serializeChildrenToMarkdown,
} from '../../core/model/noteBranchTransfer';
import { createEditorStore } from '../../core/store/editorStore';
import { registerBuiltinPlugins } from '../../plugins';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Wave 3: Bidirectional Note ⇄ Sub-branches transfer', () => {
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

  it('parses nested Markdown lists, headings with body notes, and plain-line fallback', () => {
    const fromLists = parseMarkdownToBranchTree(
      '- Авторизация\n  - OAuth Twitch\n    > Подтягивает ник и аватар\n  - OAuth YouTube\n- Оплата\n  1. Карта\n  2. Крипта',
    );
    expect(fromLists).toHaveLength(2);
    expect(fromLists[0]!.text).toBe('Авторизация');
    expect(fromLists[0]!.children.map((c) => c.text)).toEqual(['OAuth Twitch', 'OAuth YouTube']);
    expect(fromLists[0]!.children[0]!.notesMarkdown).toBe('Подтягивает ник и аватар');
    expect(fromLists[1]!.children.map((c) => c.text)).toEqual(['Карта', 'Крипта']);

    const fromHeadings = parseMarkdownToBranchTree(
      '## Архитектура\nГлавный принцип\n### Клиент\n- React\n- Store',
    );
    expect(fromHeadings).toHaveLength(1);
    expect(fromHeadings[0]!.text).toBe('Архитектура');
    expect(fromHeadings[0]!.notesMarkdown).toBe('Главный принцип');
    expect(fromHeadings[0]!.children[0]!.text).toBe('Клиент');
    expect(fromHeadings[0]!.children[0]!.children.map((c) => c.text)).toEqual(['React', 'Store']);

    const fromPlain = parseMarkdownToBranchTree('Идея А\n\nИдея Б');
    expect(fromPlain.map((i) => i.text)).toEqual(['Идея А', 'Идея Б']);
  });

  it('sprouts nested branches from Markdown atomically in 1 Undo', () => {
    const doc = createEmptyMapDocument('Проект');
    const editor = createEditorStore(doc);
    const parentId = editor.addChildNode(doc.rootIds[0]!, 'organic', {
      text: 'Онбординг',
      startEdit: false,
    })!;

    const items = parseMarkdownToBranchTree(
      '- Вход\n  - Twitch\n  - YouTube\n- Профиль\n  > Минимум полей',
    );
    const created = editor.sproutBranchesFromMarkdown(parentId, items);
    expect(created).toHaveLength(4);

    const parent = editor.store.state.doc.nodes[parentId]!;
    expect(parent.childrenIds).toHaveLength(2);
    const firstChild = editor.store.state.doc.nodes[parent.childrenIds[0]!]!;
    const secondChild = editor.store.state.doc.nodes[parent.childrenIds[1]!]!;
    expect(firstChild.text).toBe('Вход');
    expect(firstChild.childrenIds.map((id) => editor.store.state.doc.nodes[id]!.text)).toEqual([
      'Twitch',
      'YouTube',
    ]);
    expect(secondChild.text).toBe('Профиль');
    expect(markdownSource(secondChild.attachments.notesHtml)).toBe('Минимум полей');

    // 1 Undo полностью убирает все 4 созданных узла
    editor.undo();
    expect(editor.store.state.doc.nodes[parentId]!.childrenIds).toHaveLength(0);
    for (const cid of created) {
      expect(editor.store.state.doc.nodes[cid]).toBeUndefined();
    }
  });

  it('folds unlocked children into parent Markdown note in 1 Undo, transfers files/links, and protects locked/submap branches', () => {
    const doc = createEmptyMapDocument('Карта');
    const editor = createEditorStore(doc);
    const parentId = editor.addChildNode(doc.rootIds[0]!, 'organic', {
      text: 'Модуль',
      startEdit: false,
    })!;
    editor.setMarkdownNote(parentId, 'Контекст модуля');

    const childA = editor.addChildNode(parentId, 'organic', { text: 'Этап 1', startEdit: false })!;
    editor.setMarkdownNote(childA, 'Деталь этапа');
    editor.addLink(childA, 'https://spec.example.com/1');
    editor.attachFileToNode(childA, {
      id: 'asset-a',
      mimeType: 'text/plain',
      byteSize: 12,
      originalName: 'notes.txt',
    });
    const grandChild = editor.addChildNode(childA, 'organic', {
      text: 'Подшаг 1.1',
      startEdit: false,
    })!;

    const lockedChild = editor.addChildNode(parentId, 'organic', {
      text: 'Защищено',
      startEdit: false,
    })!;
    editor.toggleLock(lockedChild);

    const submapChild = editor.addChildNode(parentId, 'organic', {
      text: 'Подкарта',
      startEdit: false,
    })!;
    editor.linkNodeToSubmap(submapChild, 'submap-1', 'Вложенная');

    const plan = serializeChildrenToMarkdown(editor.store.state.doc, parentId);
    expect(plan.foldableChildIds).toEqual([childA]);
    expect(plan.skippedCount).toBe(2);

    const result = editor.foldChildrenIntoNote(parentId);
    expect(result).toEqual({ foldedCount: 2, skippedCount: 2 });

    const afterParent = editor.store.state.doc.nodes[parentId]!;
    expect(afterParent.childrenIds).toEqual([lockedChild, submapChild]);
    expect(editor.store.state.doc.nodes[childA]).toBeUndefined();
    expect(editor.store.state.doc.nodes[grandChild]).toBeUndefined();

    const noteText = markdownSource(afterParent.attachments.notesHtml);
    expect(noteText).toContain('Контекст модуля');
    expect(noteText).toContain('- Этап 1');
    expect(noteText).toContain('> Деталь этапа');
    expect(noteText).toContain('  - Подшаг 1.1');

    // Артефакты (файл + ссылка) бережно перенесены на родителя
    expect(afterParent.attachments.attachedFiles?.some((f) => f.assetId === 'asset-a')).toBe(true);
    expect(afterParent.attachments.links.some((l) => l.url === 'https://spec.example.com/1')).toBe(
      true,
    );

    // 1 Undo возвращает всё поддерево и исходную заметку
    editor.undo();
    expect(editor.store.state.doc.nodes[parentId]!.childrenIds).toEqual([
      childA,
      lockedChild,
      submapChild,
    ]);
    expect(editor.store.state.doc.nodes[grandChild]?.text).toBe('Подшаг 1.1');
    expect(markdownSource(editor.store.state.doc.nodes[parentId]!.attachments.notesHtml)).toBe(
      'Контекст модуля',
    );
  });

  it('wires «В ветки» (including selected text in editor) and «Свернуть подветки в заметку» inside NodeContentSplitPane', async () => {
    const doc = createEmptyMapDocument('Карта');
    const editor = createEditorStore(doc);
    const parentId = editor.addChildNode(doc.rootIds[0]!, 'organic', {
      text: 'План',
      startEdit: false,
    })!;
    editor.setMarkdownNote(parentId, 'Вступление\n- Первый пункт\n- Второй пункт');

    await act(async () => {
      root.render(
        <NodeContentSplitPane
          editor={editor}
          nodeId={parentId}
          activeTab={{ kind: 'note' }}
          pinned={false}
          initialEditMode
          isDark={false}
          widthPercent={46}
          onTabChange={() => {}}
          onTogglePin={() => {}}
          onOpenInspector={() => {}}
          onClose={() => {}}
          onExtractNoteToBranches={(nid, selectedText) => {
            const target = editor.store.state.doc.nodes[nid];
            if (!target) return;
            const source = selectedText ?? markdownSource(target.attachments.notesHtml);
            const items = parseMarkdownToBranchTree(source);
            if (items.length > 0) editor.sproutBranchesFromMarkdown(nid, items);
          }}
          onFoldChildrenIntoNote={(nid) => {
            editor.foldChildrenIntoNote(nid);
          }}
        />,
      );
    });

    // Выделяем только «- Первый пункт» в textarea и жмём «В ветки»
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea.fp-note-editor')!;
    const start = textarea.value.indexOf('- Первый пункт');
    textarea.setSelectionRange(start, start + '- Первый пункт'.length);

    const extractBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="note-extract-to-branches-btn"]',
    )!;
    await act(async () => {
      extractBtn.click();
    });

    const kidsAfterExtract = editor.store.state.doc.nodes[parentId]!.childrenIds.map(
      (id) => editor.store.state.doc.nodes[id]!.text,
    );
    expect(kidsAfterExtract).toEqual(['Первый пункт']);

    // Кнопка сворачивания подветок в заметку появляется в шапке и работает
    const foldBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="fold-children-into-note-btn"]',
    );
    expect(foldBtn).not.toBeNull();
    await act(async () => {
      foldBtn!.click();
    });
    expect(editor.store.state.doc.nodes[parentId]!.childrenIds).toHaveLength(0);
    expect(markdownSource(editor.store.state.doc.nodes[parentId]!.attachments.notesHtml)).toContain(
      '- Первый пункт',
    );
  });
});
