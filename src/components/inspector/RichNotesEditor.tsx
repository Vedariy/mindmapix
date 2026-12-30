import DOMPurify from 'dompurify';
import { Bold, Code2, Italic, List, Underline } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../core/model/interfaceLanguage';

interface RichNotesEditorProps {
  nodeId: string;
  notesHtml: string | undefined;
  onChange: (nextHtml: string) => void;
  disabled?: boolean;
  headerAction?: React.ReactNode;
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function normalizeNotesToHtml(raw: string | undefined): string {
  if (!raw || !raw.trim()) return '';
  const hasHtmlTags = /<[a-z][\s\S]*>/i.test(raw);
  if (!hasHtmlTags) {
    return raw
      .split(/\r?\n/)
      .map((line) => `<p>${line.trim() ? escapeHtmlText(line) : '<br>'}</p>`)
      .join('');
  }
  return DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } });
}

function cleanPastedHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'ul',
      'ol',
      'li',
      'blockquote',
      'code',
      'pre',
      'a',
    ],
    ALLOWED_ATTR: ['href', 'target', 'rel'],
  });
}

export const RichNotesEditor: React.FC<RichNotesEditorProps> = ({
  nodeId,
  notesHtml,
  onChange,
  disabled = false,
  headerAction,
}) => {
  const { t } = useLanguage();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastNodeIdRef = useRef<string>('');
  const lastEmittedRef = useRef<string>('');
  const [sourceMode, setSourceMode] = useState(false);
  const [isEmpty, setIsEmpty] = useState(() => !notesHtml || !notesHtml.trim());

  const syncDomToStore = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const textOnly = (el.textContent ?? '').replace(/\u00A0/g, ' ').trim();
    if (!textOnly) {
      setIsEmpty(true);
      lastEmittedRef.current = '';
      onChange('');
      return;
    }
    const sanitized = DOMPurify.sanitize(el.innerHTML, {
      USE_PROFILES: { html: true },
    }).trim();
    setIsEmpty(!sanitized);
    lastEmittedRef.current = sanitized;
    onChange(sanitized);
  }, [onChange]);

  useEffect(() => {
    if (sourceMode) return;
    const el = editorRef.current;
    if (!el) return;

    const normalized = normalizeNotesToHtml(notesHtml);
    const nodeChanged = lastNodeIdRef.current !== nodeId;
    const externalChange = normalized !== lastEmittedRef.current;

    if (nodeChanged || externalChange) {
      el.innerHTML = normalized;
      lastNodeIdRef.current = nodeId;
      lastEmittedRef.current = normalized;
      const textOnly = (el.textContent ?? '').replace(/\u00A0/g, ' ').trim();
      setIsEmpty(!textOnly);
    }
  }, [nodeId, notesHtml, sourceMode]);

  const applyFormatCommand = (command: 'bold' | 'italic' | 'underline' | 'insertUnorderedList') => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    if (typeof document.execCommand === 'function') {
      document.execCommand(command, false);
    }
    syncDomToStore();
  };

  return (
    <div className="field-group">
      <div className="notes-header-row">
        <span className="field-label">{t('Заметки (Notes)')}</span>
        <div className="notes-toolbar" role="toolbar" aria-label={t('Форматирование заметки')}>
          {headerAction}
          {!sourceMode && !disabled && (
            <>
              <button
                type="button"
                className="notes-tool-btn"
                title={t('Жирный (Cmd/Ctrl + B)')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatCommand('bold')}
              >
                <Bold size={13} />
              </button>
              <button
                type="button"
                className="notes-tool-btn"
                title={t('Курсив (Cmd/Ctrl + I)')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatCommand('italic')}
              >
                <Italic size={13} />
              </button>
              <button
                type="button"
                className="notes-tool-btn"
                title={t('Подчёркнутый (Cmd/Ctrl + U)')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatCommand('underline')}
              >
                <Underline size={13} />
              </button>
              <button
                type="button"
                className="notes-tool-btn"
                title={t('Маркированный список')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatCommand('insertUnorderedList')}
              >
                <List size={13} />
              </button>
            </>
          )}
          <button
            type="button"
            className={`notes-tool-btn ${sourceMode ? 'active' : ''}`}
            title={
              sourceMode ? t('Вернуться к визуальному редактору') : t('Показать исходный HTML')
            }
            onClick={() => {
              lastNodeIdRef.current = '';
              setSourceMode((v) => !v);
            }}
          >
            <Code2 size={13} />
          </button>
        </div>
      </div>

      {sourceMode ? (
        <textarea
          className="textarea-control notes-source-textarea"
          placeholder={t('<p>HTML-разметка заметки…</p>')}
          value={notesHtml ?? ''}
          disabled={disabled}
          onChange={(e) => {
            if (disabled) return;
            const raw = e.target.value;
            const clean = raw.trim()
              ? DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } })
              : '';
            lastEmittedRef.current = clean;
            setIsEmpty(!clean);
            onChange(clean);
          }}
        />
      ) : (
        <div
          ref={editorRef}
          className="notes-rich-editor"
          contentEditable={!disabled}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={t('Заметки узла')}
          aria-readonly={disabled}
          data-empty={isEmpty ? 'true' : 'false'}
          data-placeholder={
            disabled
              ? t('Заметка отсутствует (узел заблокирован)')
              : t('Добавьте заметку или конспект к ветке…')
          }
          style={disabled ? { opacity: 0.72, cursor: 'default', background: '#f8fafc' } : undefined}
          onInput={disabled ? undefined : syncDomToStore}
          onBlur={disabled ? undefined : syncDomToStore}
          onPaste={(e) => {
            if (disabled) return;
            const html = e.clipboardData.getData('text/html');
            const text = e.clipboardData.getData('text/plain');
            if (!html && !text) return;
            e.preventDefault();
            const safeFragment = html
              ? cleanPastedHtml(html)
              : escapeHtmlText(text).replace(/\r?\n/g, '<br>');
            if (typeof document.execCommand === 'function') {
              document.execCommand('insertHTML', false, safeFragment);
            }
            syncDomToStore();
          }}
        />
      )}
    </div>
  );
};
