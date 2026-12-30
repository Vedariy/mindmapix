// SPDX-License-Identifier: MIT

import { act, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { PasteFormatDialog } from '../../components/canvas/PasteFormatDialog';
import { createEmptyMapDocument } from '../../core/model/document';
import { markdownSource } from '../../core/model/markdownNote';
import type { AttachedFile } from '../../core/model/types';
import { findFileViewerFor } from '../../core/plugins/registry';
import { createEditorStore } from '../../core/store/editorStore';
import { registerBuiltinPlugins } from '../../plugins';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setTextareaValue(el: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Markdown Viewer (note inline edit vs read-only attachment source)', () => {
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

  const mdFile: AttachedFile = {
    id: 'md-1',
    assetId: 'asset-md-1',
    name: 'notes.md',
    mimeType: 'text/markdown',
    byteSize: 42,
  };

  const buttonByText = (label: string) =>
    Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (btn) => btn.textContent?.trim() === label,
    );

  it('shows «Исходник» and read-only <pre> for attached .md files', async () => {
    const viewer = findFileViewerFor(mdFile)!;
    const bytes = new TextEncoder().encode('**Привет**\n\nАбзац');

    await act(async () => {
      root.render(
        viewer.renderViewer({
          file: mdFile,
          bytes,
          objectUrl: null,
          isDark: false,
          onDownload: vi.fn(),
          onClose: vi.fn(),
        }),
      );
    });

    expect(buttonByText('Правка')).toBeUndefined();
    const sourceBtn = buttonByText('Исходник');
    expect(sourceBtn).toBeDefined();

    await act(async () => {
      sourceBtn!.click();
    });

    expect(container.querySelector('textarea')).toBeNull();
    expect(container.querySelector('pre.fp-plain-pre')?.textContent).toBe('**Привет**\n\nАбзац');
  });

  it('shows «Исходник» and read-only <pre> when renderMarkdownNote has no onChange (locked note)', async () => {
    const viewer = findFileViewerFor(mdFile)!;

    await act(async () => {
      root.render(viewer.renderMarkdownNote!('**Только чтение**', { sourceFileName: 'Заметка' }));
    });

    expect(buttonByText('Правка')).toBeUndefined();
    await act(async () => {
      buttonByText('Исходник')!.click();
    });

    expect(container.querySelector('textarea')).toBeNull();
    expect(container.querySelector('pre.fp-plain-pre')?.textContent).toBe('**Только чтение**');
  });

  it('switches to «Правка» editor for editable notes, updates content live, and exits edit on Escape without closing viewer', async () => {
    const viewer = findFileViewerFor(mdFile)!;
    const onChange = vi.fn();
    const onWindowEsc = vi.fn();
    window.addEventListener('keydown', onWindowEsc);

    const Harness = () => {
      const [text, setText] = useState('**Шаг 1**');
      return (
        <>
          {viewer.renderMarkdownNote!(text, {
            sourceFileName: 'План',
            onChange: (next) => {
              onChange(next);
              setText(next);
            },
          })}
        </>
      );
    };

    try {
      await act(async () => {
        root.render(<Harness />);
      });

      expect(buttonByText('Исходник')).toBeUndefined();
      const editBtn = buttonByText('Правка');
      expect(editBtn).toBeDefined();
      expect(container.querySelector('article.fp-markdown-article strong')?.textContent).toBe('Шаг 1');

      await act(async () => {
        editBtn!.click();
      });

      const textarea = container.querySelector<HTMLTextAreaElement>('textarea.fp-note-editor');
      expect(textarea).not.toBeNull();
      expect(textarea!.value).toBe('**Шаг 1**');
      expect(container.querySelector('.fp-viewer-scroll.is-editing')).not.toBeNull();

      await act(async () => {
        setTextareaValue(textarea!, '**Обновлено**');
      });
      expect(onChange).toHaveBeenCalledWith('**Обновлено**');
      expect(textarea!.value).toBe('**Обновлено**');

      // Escape возвращает к просмотру, не пробрасывая событие закрытия окна вьюера
      await act(async () => {
        textarea!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      expect(container.querySelector('textarea')).toBeNull();
      expect(container.querySelector('article.fp-markdown-article strong')?.textContent).toBe('Обновлено');
      expect(onWindowEsc).not.toHaveBeenCalled();

      // Повторное нажатие Escape в режиме просмотра свободно доходит до слушателя окна
      await act(async () => {
        buttonByText('Просмотр')!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
      });
      expect(onWindowEsc).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('keydown', onWindowEsc);
    }
  });

  it('supports double-click to enter edit mode, Cmd/Ctrl+Enter to return to preview, initialEditMode, and empty-note CTA', async () => {
    const viewer = findFileViewerFor(mdFile)!;
    const Harness = ({ initialText, initialEditMode }: { initialText: string; initialEditMode?: boolean }) => {
      const [text, setText] = useState(initialText);
      return (
        <>
          {viewer.renderMarkdownNote!(text, {
            sourceFileName: 'Заметка',
            initialEditMode,
            onChange: setText,
          })}
        </>
      );
    };

    // 1. Пустая заметка без initialEditMode показывает приглашение «Написать заметку»
    await act(async () => {
      root.render(<Harness initialText="" />);
    });
    expect(container.textContent).toContain('У этой ветки пока нет заметки.');
    await act(async () => {
      buttonByText('Написать заметку')!.click();
    });
    const ta1 = container.querySelector<HTMLTextAreaElement>('textarea.fp-note-editor');
    expect(ta1).not.toBeNull();
    await act(async () => {
      setTextareaValue(ta1!, '**Черновик**');
    });

    // Cmd/Ctrl+Enter возвращает к просмотру
    await act(async () => {
      ta1!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }),
      );
    });
    expect(container.querySelector('textarea')).toBeNull();
    expect(container.querySelector('article.fp-markdown-article strong')?.textContent).toBe('Черновик');

    // Двойной клик по статье снова открывает редактор
    await act(async () => {
      container.querySelector('article.fp-markdown-article')!.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true }),
      );
    });
    expect(container.querySelector('textarea.fp-note-editor')).not.toBeNull();
  });

  it('appends pasted multiline text to node Markdown note in 1 Undo and offers «В заметку узла» in PasteFormatDialog', async () => {
    const doc = createEmptyMapDocument('Карта');
    const editor = createEditorStore(doc);
    const id = editor.addChildNode(doc.rootIds[0]!, 'organic', { text: 'Онбординг', startEdit: false })!;
    editor.setNotesHtml(id, '<p>Первый абзац</p>');

    const onChoose = vi.fn();
    await act(async () => {
      root.render(
        <PasteFormatDialog name="notes.md" targetNoteLabel="Онбординг" onChoose={onChoose} />,
      );
    });
    const toNoteBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('В заметку узла'),
    );
    expect(toNoteBtn).toBeDefined();
    await act(async () => {
      toNoteBtn!.click();
    });
    expect(onChoose).toHaveBeenCalledWith('note');

    editor.appendMarkdownNote(id, 'Строка 1\nСтрока 2');
    const updated = editor.store.state.doc.nodes[id]!;
    expect(updated.attachments.notesFormat).toBe('markdown');
    expect(markdownSource(updated.attachments.notesHtml)).toBe('Первый абзац\n\nСтрока 1\nСтрока 2');

    // 1 Undo полностью откатывает дописывание
    editor.undo();
    expect(editor.store.state.doc.nodes[id]!.attachments.notesHtml).toBe('<p>Первый абзац</p>');
  });

  it('shows hover preview card over 📝 badge and hides it on pointer leave', async () => {
    vi.useFakeTimers();
    try {
      const doc = createEmptyMapDocument('Карта');
      const editor = createEditorStore(doc);
      const id = editor.addChildNode(doc.rootIds[0]!, 'organic', { text: 'Идентичность', startEdit: false })!;
      editor.setMarkdownNote(id, 'OAuth-first\nВход через Twitch');

      await act(async () => {
        root.render(
          <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
        );
      });

      const titleEl = Array.from(container.querySelectorAll('svg title')).find(
        (el) => el.textContent === 'Открыть заметку узла',
      );
      expect(titleEl).toBeDefined();
      const badgeGroup = titleEl!.parentElement!;

      await act(async () => {
        badgeGroup.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, clientX: 120, clientY: 90 }));
        vi.advanceTimersByTime(250);
      });

      const card = container.querySelector('[data-testid="canvas-note-hover-preview"]');
      expect(card).not.toBeNull();
      expect(card!.textContent).toContain('Идентичность');
      expect(card!.textContent).toContain('OAuth-first');

      await act(async () => {
        badgeGroup.dispatchEvent(new MouseEvent('pointerout', { bubbles: true }));
      });
      expect(container.querySelector('[data-testid="canvas-note-hover-preview"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
