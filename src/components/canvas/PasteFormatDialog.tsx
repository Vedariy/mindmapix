// SPDX-License-Identifier: MIT
import { useEffect, useRef } from 'react';
import { FileText, Type } from 'lucide-react';
import './pasteFormat.css';

export function markdownFileName(text: string) {
  const title = text.match(/^ {0,3}#{1,6}[ \t]+(.+)$/m)?.[1] ?? text.trim().split(/[\r\n]/, 1)[0];
  const name = (title ?? '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\.(md|markdown)$/i, '').replace(/^\.+/, '');
  return (Array.from(name).slice(0, 56).join('').trim() || 'Заметка') + '.md';
}

export function PasteFormatDialog({ name, onChoose }: {
  name: string;
  onChoose: (choice: 'text' | 'markdown' | null) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
  }, []);
  return (
    <dialog ref={ref} className="paste-format" aria-label="Формат вставки"
      onCancel={() => onChoose(null)} onKeyDown={(event) => event.stopPropagation()}>
      <strong>Как вставить текст?</strong>
      <button type="button" onClick={() => onChoose('text')}>
        <Type size={19} /><span>Обычный текст<small>Показать все строки на карте</small></span>
      </button>
      <button type="button" onClick={() => onChoose('markdown')}>
        <FileText size={19} /><span>Markdown<small>Прикрепить файл «{name}»</small></span>
      </button>
      <button type="button" className="btn" onClick={() => onChoose(null)}>Отмена</button>
    </dialog>
  );
}
