// SPDX-License-Identifier: MIT
import { useEffect, useRef } from 'react';
import { FileText, StickyNote, Type } from 'lucide-react';
import { translate, useLanguage } from '../../core/model/interfaceLanguage';
import './pasteFormat.css';

export type PasteFormatChoice = 'text' | 'markdown' | 'note';

export function markdownFileName(text: string) {
  const title = text.match(/^ {0,3}#{1,6}[ \t]+(.+)$/m)?.[1] ?? text.trim().split(/[\r\n]/, 1)[0];
  const name = (title ?? '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\.(md|markdown)$/i, '').replace(/^\.+/, '');
  return (Array.from(name).slice(0, 56).join('').trim() || translate('Заметка')) + '.md';
}

export function PasteFormatDialog({ name, targetNoteLabel, onChoose }: {
  name: string;
  targetNoteLabel?: string;
  onChoose: (choice: PasteFormatChoice | null) => void;
}) {
  const { t, format } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
  }, []);
  return (
    <dialog ref={ref} className="paste-format" aria-label={t('Формат вставки')}
      onCancel={() => onChoose(null)} onKeyDown={(event) => event.stopPropagation()}>
      <strong>{t('Как вставить текст?')}</strong>
      <button type="button" onClick={() => onChoose('text')}>
        <Type size={19} /><span>{t('Обычный текст')}<small>{t('Показать все строки на карте')}</small></span>
      </button>
      {targetNoteLabel !== undefined && (
        <button type="button" onClick={() => onChoose('note')}>
          <StickyNote size={19} />
          <span>
            {t('В заметку узла')}
            <small>{format('Добавить в заметку ветки «{name}»', { name: targetNoteLabel || t('Заметка') })}</small>
          </span>
        </button>
      )}
      <button type="button" onClick={() => onChoose('markdown')}>
        <FileText size={19} /><span>Markdown<small>{format('Прикрепить файл «{name}»', { name })}</small></span>
      </button>
      <button type="button" className="btn" onClick={() => onChoose(null)}>{t('Отмена')}</button>
    </dialog>
  );
}
