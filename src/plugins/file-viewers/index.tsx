// SPDX-License-Identifier: Apache-2.0

import { unzipSync } from 'fflate';
import {
  Archive,
  Code2,
  Download,
  Eye,
  FilePlus2,
  Folder,
  GitBranchPlus,
  Maximize2,
  Minimize2,
  Pencil,
  Play,
  Shield,
  ShieldCheck,
  WrapText,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../../core/model/interfaceLanguage';
import type { AttachedFile } from '../../core/model/types';
import { useRegisteredMarkdownCodeBlocks } from '../../core/plugins/registry';
import type {
  FileViewerRenderContext,
  HtmlNoteRenderOptions,
  MarkdownCodeBlockContribution,
  MarkdownNoteRenderOptions,
  MindMapixPlugin,
} from '../../core/plugins/types';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import { parseDocxBytesToSafeHtml } from './docxParser';
import {
  renderMarkdownToSafeHtml,
  splitMarkdownWithCustomCodeBlocks,
} from './markdownRenderer';

export { parseDocxBytesToSafeHtml } from './docxParser';
export {
  renderMarkdownToSafeHtml,
  splitMarkdownWithCustomCodeBlocks,
} from './markdownRenderer';

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

const MarkdownFileViewer: React.FC<{ ctx: FileViewerRenderContext }> = ({ ctx }) => {
  const sourceText = useMemo(
    () => new TextDecoder('utf-8', { fatal: false }).decode(ctx.bytes),
    [ctx.bytes],
  );
  return (
    <MarkdownPreview
      sourceText={sourceText}
      isDark={ctx.isDark}
      sourceFileName={ctx.file.name}
      onExtractFileToCanvas={ctx.onExtractFileToCanvas}
    />
  );
};

function matchCodeBlockRenderer(
  renderers: MarkdownCodeBlockContribution[],
  language: string,
  code: string,
): MarkdownCodeBlockContribution | undefined {
  const normalized = language.trim().toLowerCase();
  return renderers.find(
    (r) =>
      (normalized.length > 0 &&
        r.languages.some((lang) => lang.trim().toLowerCase() === normalized)) ||
      Boolean(r.canHandle?.(normalized, code)),
  );
}

function MarkdownPreview({
  sourceText,
  isDark = false,
  sourceFileName,
  onExtractFileToCanvas,
  onChange,
  initialEditMode = false,
  onExtractToBranches,
}: {
  sourceText: string;
  isDark?: boolean;
  sourceFileName?: string;
  onExtractFileToCanvas?: (entryFile: File) => Promise<void> | void;
  onChange?: (source: string) => void;
  initialEditMode?: boolean;
  onExtractToBranches?: (selectedText?: string) => void;
}) {
  const { t } = useLanguage();
  const isEditable = Boolean(onChange);
  const [rawMode, setRawMode] = useState(() => Boolean(initialEditMode && isEditable));
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const codeBlockRenderers = useRegisteredMarkdownCodeBlocks();

  const segments = useMemo(() => {
    if (codeBlockRenderers.length === 0) {
      return [{ kind: 'markdown' as const, source: sourceText }];
    }
    return splitMarkdownWithCustomCodeBlocks(sourceText, (lang, code) =>
      matchCodeBlockRenderer(codeBlockRenderers, lang, code),
    );
  }, [sourceText, codeBlockRenderers]);

  const hasCustomBlocks = useMemo(
    () => segments.some((seg) => seg.kind === 'code-block'),
    [segments],
  );

  const renderedHtml = useMemo(
    () => (hasCustomBlocks ? '' : renderMarkdownToSafeHtml(sourceText)),
    [hasCustomBlocks, sourceText],
  );

  return (
    <div className="fp-viewer-column">
      <div className="fp-viewer-subbar">
        <span className="fp-viewer-hint">Markdown</span>
        <div className="fp-subbar-actions">
          {onExtractToBranches && sourceText.trim().length > 0 && (
            <button
              type="button"
              className="btn fp-mini-btn"
              data-testid="note-extract-to-branches-btn"
              title={t('Вынести выделенный фрагмент или списки заметки в дочерние ветки')}
              onClick={() => {
                const el = textareaRef.current;
                const selected =
                  rawMode && el && el.selectionEnd > el.selectionStart
                    ? el.value.slice(el.selectionStart, el.selectionEnd).trim()
                    : undefined;
                onExtractToBranches(selected && selected.length > 0 ? selected : undefined);
              }}
            >
              <GitBranchPlus size={13} />
              <span>{t('В ветки')}</span>
            </button>
          )}
          <button
            type="button"
            className={`btn fp-mini-btn ${!rawMode ? 'btn-primary' : ''}`}
            onClick={() => setRawMode(false)}
          >
            <Eye size={13} />
            <span>{t('Просмотр')}</span>
          </button>
          <button
            type="button"
            className={`btn fp-mini-btn ${rawMode ? 'btn-primary' : ''}`}
            onClick={() => setRawMode(true)}
          >
            {isEditable ? <Pencil size={13} /> : <Code2 size={13} />}
            <span>{isEditable ? t('Правка') : t('Исходник')}</span>
          </button>
        </div>
      </div>

      <div
        className={`fp-viewer-scroll${rawMode && isEditable ? ' is-editing' : ''}`}
        onDoubleClick={(e) => {
          if (rawMode || !isEditable) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest('a, button, input, textarea, select, .fp-custom-code-block')) {
            return;
          }
          setRawMode(true);
        }}
      >
        {rawMode ? (
          isEditable ? (
            <textarea
              ref={textareaRef}
              className="fp-plain-pre fp-note-editor"
              value={sourceText}
              onChange={(e) => onChange?.(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
                  e.preventDefault();
                  e.nativeEvent.stopPropagation();
                  setRawMode(false);
                }
              }}
              aria-label={sourceFileName || t('Заметка')}
              placeholder={t('Введите Markdown…')}
              autoFocus
            />
          ) : (
            <pre className="fp-plain-pre">{sourceText}</pre>
          )
        ) : isEditable && !sourceText.trim() ? (
          <div className="fp-viewer-empty">
            <p>{t('У этой ветки пока нет заметки.')}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setRawMode(true)}
            >
              <Pencil size={14} />
              <span>{t('Написать заметку')}</span>
            </button>
          </div>
        ) : !hasCustomBlocks ? (
          <article
            className="fp-markdown-article"
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        ) : (
          <article className="fp-markdown-article">
            {segments.map((seg, idx) =>
              seg.kind === 'markdown' ? (
                <div
                  key={`md-${idx}`}
                  className="fp-markdown-fragment"
                  dangerouslySetInnerHTML={{ __html: renderMarkdownToSafeHtml(seg.source) }}
                />
              ) : (
                <div key={`cb-${idx}-${seg.renderer.id}`} className="fp-custom-code-block">
                  {seg.renderer.renderBlock({
                    language: seg.language,
                    code: seg.code,
                    isDark,
                    sourceFileName,
                    onExtractFileToCanvas,
                  })}
                </div>
              ),
            )}
          </article>
        )}
      </div>
    </div>
  );
}

const PlainTextFileViewer: React.FC<{ ctx: FileViewerRenderContext }> = ({ ctx }) => {
  const [wrap, setWrap] = useState(true);
  const text = useMemo(
    () => new TextDecoder('utf-8', { fatal: false }).decode(ctx.bytes),
    [ctx.bytes],
  );
  const lines = useMemo(() => text.replace(/\r\n/g, '\n').split('\n'), [text]);

  return (
    <div className="fp-viewer-column">
      <div className="fp-viewer-subbar">
        <span className="fp-viewer-hint">
          {lines.length} строк · UTF-8
        </span>
        <div className="fp-subbar-actions">
          <button
            type="button"
            className={`btn fp-mini-btn ${wrap ? 'btn-primary' : ''}`}
            onClick={() => setWrap((v) => !v)}
          >
            <WrapText size={13} />
            <span>Перенос строк</span>
          </button>
        </div>
      </div>
      <div className="fp-viewer-scroll">
        <div className={`fp-text-lines ${wrap ? 'wrap' : 'nowrap'}`}>
          {lines.map((line, idx) => (
            <div key={idx} className="fp-text-line">
              <span className="fp-line-num">{idx + 1}</span>
              <span className="fp-line-body">{line || ' '}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const DocxFileViewer: React.FC<{ ctx: FileViewerRenderContext }> = ({ ctx }) => {
  const parsed = useMemo(() => parseDocxBytesToSafeHtml(ctx.bytes), [ctx.bytes]);

  return (
    <div className="fp-viewer-column">
      <div className="fp-viewer-subbar">
        <span className="fp-viewer-hint">
          {parsed.isLegacyBinaryDoc ? 'Word (.doc)' : 'Word Document (.docx / .docs)'}
        </span>
        <button type="button" className="btn fp-mini-btn" onClick={ctx.onDownload}>
          <Download size={13} />
          <span>Скачать оригинал</span>
        </button>
      </div>
      <div className="fp-viewer-scroll">
        <article
          className="fp-markdown-article fp-docx-sheet"
          dangerouslySetInnerHTML={{ __html: parsed.html }}
        />
      </div>
    </div>
  );
};

const HTML_INTERACTIVE_SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups';

function HtmlPreview({
  sourceText,
  title,
  resetKey,
  onDownload,
  onChange,
  initialEditMode = false,
  renderCodeView,
}: {
  sourceText: string;
  title: string;
  resetKey?: string;
  onDownload?: () => void;
  onChange?: (source: string) => void;
  initialEditMode?: boolean;
  renderCodeView?: () => React.ReactNode;
}) {
  const { t } = useLanguage();
  const isEditable = Boolean(onChange);
  const [viewMode, setViewMode] = useState<'page' | 'code'>(() =>
    initialEditMode && isEditable ? 'code' : 'page',
  );
  const [interactive, setInteractive] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!resetKey) return;
    setViewMode('page');
    setInteractive(false);
    setFullscreen(false);
  }, [resetKey]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [fullscreen]);

  const sandboxBar = (
    <div
      className={`fp-html-sandbox-bar ${interactive ? 'is-interactive' : ''}`}
      data-html-sandbox-mode={interactive ? 'interactive' : 'static'}
    >
      <span className="fp-html-sandbox-status">
        {interactive ? <ShieldCheck size={13} /> : <Shield size={13} />}
        <span>
          {interactive
            ? t('Интерактивный режим в изолированной песочнице')
            : t('Скрипты отключены для безопасности')}
        </span>
      </span>
      <button
        type="button"
        className={`btn fp-mini-btn ${interactive ? '' : 'btn-primary'}`}
        data-html-toggle-interactive="true"
        onClick={() => setInteractive((v) => !v)}
      >
        {!interactive && <Play size={12} />}
        <span>{interactive ? t('Отключить скрипты') : t('Включить интерактив')}</span>
      </button>
    </div>
  );

  const iframeEl = (
    <iframe
      key={`${resetKey ?? 'html-note'}:${interactive ? 'interactive' : 'static'}`}
      title={title}
      srcDoc={sourceText}
      sandbox={interactive ? HTML_INTERACTIVE_SANDBOX : ''}
      referrerPolicy="no-referrer"
      className="fp-html-frame"
    />
  );

  const isEmptyEditable = isEditable && !sourceText.trim();

  return (
    <div className="fp-viewer-column" data-testid="html-file-viewer">
      <div className="fp-viewer-subbar" style={{ flexWrap: 'wrap' }}>
        <span className="fp-viewer-hint">{t('HTML-страница')}</span>
        <div className="fp-subbar-actions">
          <button
            type="button"
            className={`btn fp-mini-btn ${viewMode === 'page' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('page')}
          >
            <Eye size={13} />
            <span>{t('Страница')}</span>
          </button>
          <button
            type="button"
            className={`btn fp-mini-btn ${viewMode === 'code' ? 'btn-primary' : ''}`}
            onClick={() => {
              setFullscreen(false);
              setViewMode('code');
            }}
          >
            {isEditable ? <Pencil size={13} /> : <Code2 size={13} />}
            <span>{isEditable ? t('Правка') : t('Код')}</span>
          </button>
          {viewMode === 'page' && !isEmptyEditable && (
            <button
              type="button"
              className="btn fp-mini-btn"
              data-html-fullscreen-btn="true"
              onClick={() => setFullscreen(true)}
            >
              <Maximize2 size={12} />
              <span>{t('Во всё окно')}</span>
            </button>
          )}
        </div>
      </div>

      {viewMode === 'code' ? (
        isEditable ? (
          <div className="fp-viewer-scroll is-editing">
            <textarea
              className="fp-plain-pre fp-note-editor"
              value={sourceText}
              onChange={(e) => onChange?.(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
                  e.preventDefault();
                  e.nativeEvent.stopPropagation();
                  setViewMode('page');
                }
              }}
              aria-label={title}
              placeholder={t('Введите HTML…')}
              autoFocus
            />
          </div>
        ) : renderCodeView ? (
          renderCodeView()
        ) : (
          <div className="fp-viewer-scroll">
            <pre className="fp-plain-pre">{sourceText}</pre>
          </div>
        )
      ) : isEmptyEditable ? (
        <div className="fp-viewer-empty">
          <p>{t('HTML-код пока пуст.')}</p>
          <button type="button" className="btn btn-primary" onClick={() => setViewMode('code')}>
            <Pencil size={14} />
            <span>{t('Написать HTML')}</span>
          </button>
        </div>
      ) : (
        <>
          {sandboxBar}
          {!fullscreen && iframeEl}
        </>
      )}

      {fullscreen &&
        viewMode === 'page' &&
        !isEmptyEditable &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fp-html-fullscreen-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            data-testid="html-fullscreen-overlay"
          >
            <div className="fp-html-fullscreen-sheet">
              <div className="fp-viewer-subbar" style={{ flexWrap: 'wrap' }}>
                <span className="fp-viewer-hint" style={{ fontSize: 13 }}>
                  {title}
                </span>
                <div className="fp-subbar-actions">
                  {onDownload && (
                    <button type="button" className="btn fp-mini-btn" onClick={onDownload}>
                      <Download size={12} />
                      <span>{t('Скачать файл')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn fp-mini-btn"
                    data-html-exit-fullscreen="true"
                    onClick={() => setFullscreen(false)}
                  >
                    <Minimize2 size={12} />
                    <span>{t('Свернуть')}</span>
                  </button>
                </div>
              </div>
              {sandboxBar}
              {iframeEl}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

const HtmlFileViewer: React.FC<{ ctx: FileViewerRenderContext }> = ({ ctx }) => {
  const sourceText = useMemo(
    () => new TextDecoder('utf-8', { fatal: false }).decode(ctx.bytes),
    [ctx.bytes],
  );
  return (
    <HtmlPreview
      sourceText={sourceText}
      title={ctx.file.name}
      resetKey={ctx.file.id}
      onDownload={ctx.onDownload}
      renderCodeView={() => <PlainTextFileViewer ctx={ctx} />}
    />
  );
};

const PdfFileViewer: React.FC<{ ctx: FileViewerRenderContext }> = ({ ctx }) => {
  if (!ctx.objectUrl) {
    return (
      <div className="fp-viewer-empty">
        <p>Предпросмотр PDF недоступен в текущей среде.</p>
        <button type="button" className="btn btn-primary" onClick={ctx.onDownload}>
          <Download size={14} />
          <span>Скачать PDF</span>
        </button>
      </div>
    );
  }

  return (
    <div className="fp-viewer-column">
      <iframe
        title={ctx.file.name}
        src={ctx.objectUrl}
        className="fp-pdf-frame"
      />
    </div>
  );
};

const TEXT_EXTENSIONS = new Set([
  'txt',
  'log',
  'json',
  'csv',
  'tsv',
  'xml',
  'yaml',
  'yml',
  'ini',
  'env',
  'js',
  'ts',
  'tsx',
  'jsx',
  'css',
  'html',
  'sql',
  'sh',
  'py',
  'mmd',
  'mermaid',
]);

function isMarkdownFile(file: AttachedFile): boolean {
  const ext = getFileExtension(file.name);
  return ext === 'md' || ext === 'markdown' || file.mimeType.includes('markdown');
}

function isHtmlFile(file: AttachedFile): boolean {
  const ext = getFileExtension(file.name);
  return (
    ext === 'html' ||
    ext === 'htm' ||
    file.mimeType === 'text/html' ||
    file.mimeType.startsWith('text/html;')
  );
}

function isPdfFile(file: AttachedFile): boolean {
  const ext = getFileExtension(file.name);
  return ext === 'pdf' || file.mimeType === 'application/pdf';
}

function isDocxFile(file: AttachedFile): boolean {
  const ext = getFileExtension(file.name);
  return (
    ext === 'docx' ||
    ext === 'docs' ||
    ext === 'doc' ||
    file.mimeType.includes('wordprocessingml') ||
    file.mimeType === 'application/msword'
  );
}

function isPlainTextFile(file: AttachedFile): boolean {
  const ext = getFileExtension(file.name);
  return TEXT_EXTENSIONS.has(ext) || file.mimeType.startsWith('text/');
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);

function isImageFile(file: AttachedFile): boolean {
  const ext = getFileExtension(file.name);
  return IMAGE_EXTENSIONS.has(ext) || file.mimeType.startsWith('image/');
}

function isZipArchiveFile(file: AttachedFile): boolean {
  const ext = getFileExtension(file.name);
  return (
    ext === 'zip' ||
    file.mimeType === 'application/zip' ||
    file.mimeType === 'application/x-zip-compressed'
  );
}

function formatEntryBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

function inferMimeFromEntryName(name: string): string {
  const ext = getFileExtension(name);
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'md' || ext === 'markdown') return 'text/markdown';
  if (ext === 'html' || ext === 'htm') return 'text/html;charset=utf-8';
  if (ext === 'mmd' || ext === 'mermaid') return 'text/vnd.mermaid;charset=utf-8';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'ogg') return 'audio/ogg';
  if (ext === 'mp4') return 'video/mp4';
  if (ext === 'webm') return 'video/webm';
  if (ext === 'zip') return 'application/zip';
  if (ext === 'docx') {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (TEXT_EXTENSIONS.has(ext)) return 'text/plain;charset=utf-8';
  return 'application/octet-stream';
}

interface ParsedZipEntry {
  path: string;
  name: string;
  ext: string;
  isDirectory: boolean;
  byteSize: number;
  bytes: Uint8Array;
}

const ZipArchiveViewer: React.FC<{ ctx: FileViewerRenderContext }> = ({ ctx }) => {
  const [query, setQuery] = useState('');
  const [extractedPaths, setExtractedPaths] = useState<Record<string, boolean>>({});

  const parsed = useMemo((): {
    entries: ParsedZipEntry[];
    totalUnpackedBytes: number;
    error: string | null;
  } => {
    try {
      const rawMap = unzipSync(ctx.bytes);
      const entries: ParsedZipEntry[] = [];
      let totalUnpackedBytes = 0;

      for (const [rawPath, entryBytes] of Object.entries(rawMap)) {
        if (rawPath.startsWith('__MACOSX/')) continue;
        const isDirectory = rawPath.endsWith('/');
        const cleanPath = rawPath.replace(/\/+$/, '');
        if (!cleanPath) continue;
        const parts = cleanPath.split('/');
        const baseName = parts[parts.length - 1] || cleanPath;
        totalUnpackedBytes += entryBytes.byteLength;
        entries.push({
          path: cleanPath,
          name: baseName,
          ext: isDirectory ? 'dir' : getFileExtension(baseName),
          isDirectory,
          byteSize: entryBytes.byteLength,
          bytes: entryBytes,
        });
      }

      entries.sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return a.path.localeCompare(b.path, 'ru');
      });

      return { entries, totalUnpackedBytes, error: null };
    } catch (err) {
      return {
        entries: [],
        totalUnpackedBytes: 0,
        error:
          err instanceof Error
            ? `Не удалось распаковать ZIP-архив: ${err.message}`
            : 'Не удалось прочитать структуру ZIP-архива',
      };
    }
  }, [ctx.bytes]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return parsed.entries;
    return parsed.entries.filter((e) => e.path.toLowerCase().includes(q));
  }, [parsed.entries, query]);

  const fileCount = parsed.entries.filter((e) => !e.isDirectory).length;

  if (parsed.error) {
    return (
      <div className="fp-viewer-empty">
        <Archive size={30} style={{ opacity: 0.5 }} />
        <div style={{ fontWeight: 650, fontSize: 13.5 }}>{parsed.error}</div>
        <button type="button" className="btn btn-primary" onClick={ctx.onDownload}>
          <Download size={14} />
          <span>Скачать ZIP-архив</span>
        </button>
      </div>
    );
  }

  return (
    <div className="fp-viewer-column" data-testid="zip-archive-viewer">
      <div className="fp-viewer-subbar" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span className="fp-viewer-hint">
          ZIP · {fileCount} файл. · {formatEntryBytes(parsed.totalUnpackedBytes)} распаковано
        </span>
        <input
          type="search"
          className="input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Фильтр файлов в архиве…"
          aria-label="Фильтр файлов в архиве"
          style={{ height: 26, fontSize: 12, maxWidth: 210, padding: '0 9px' }}
        />
      </div>

      <div className="fp-viewer-scroll" style={{ padding: '10px 12px' }}>
        {filteredEntries.length === 0 ? (
          <div className="fp-viewer-empty" style={{ minHeight: 140 }}>
            Архив пуст или нет совпадений по фильтру
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {filteredEntries.map((entry) => {
              const isExtracted = Boolean(extractedPaths[entry.path]);
              return (
                <div
                  key={entry.path}
                  data-zip-entry={entry.path}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '7px 10px',
                    borderRadius: 9,
                    border: `1px solid ${ctx.isDark ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.09)'}`,
                    background: ctx.isDark ? 'rgba(15,23,42,0.42)' : 'rgba(248,250,252,0.9)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      minWidth: 0,
                      flex: 1,
                    }}
                  >
                    {entry.isDirectory ? (
                      <Folder size={15} style={{ flexShrink: 0, opacity: 0.72 }} />
                    ) : (
                      <span
                        className="badge"
                        style={{
                          fontSize: 10,
                          padding: '1px 6px',
                          textTransform: 'uppercase',
                          flexShrink: 0,
                        }}
                      >
                        {entry.ext || 'file'}
                      </span>
                    )}
                    <span
                      title={entry.path}
                      style={{
                        fontSize: 12.5,
                        fontWeight: entry.isDirectory ? 650 : 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {entry.path}
                    </span>
                  </div>

                  {!entry.isDirectory && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <span style={{ fontSize: 11, opacity: 0.68, marginRight: 2 }}>
                        {formatEntryBytes(entry.byteSize)}
                      </span>
                      {ctx.onExtractFileToCanvas && (
                        <button
                          type="button"
                          className="btn fp-mini-btn"
                          data-zip-extract-to-canvas={entry.path}
                          title="Извлечь этот файл из архива прямо на холст карты как Свободный узел"
                          onClick={async () => {
                            const copy = new Uint8Array(entry.bytes.byteLength);
                            copy.set(entry.bytes);
                            const extractedFile = new File([copy], entry.name, {
                              type: inferMimeFromEntryName(entry.name),
                            });
                            await ctx.onExtractFileToCanvas?.(extractedFile);
                            setExtractedPaths((prev) => ({ ...prev, [entry.path]: true }));
                          }}
                        >
                          <FilePlus2 size={12} />
                          <span>{isExtracted ? '✓ На холсте' : 'На холст'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn fp-mini-btn"
                        data-zip-download-entry={entry.path}
                        title={`Скачать ${entry.name}`}
                        onClick={() => {
                          const copy = new Uint8Array(entry.bytes.byteLength);
                          copy.set(entry.bytes);
                          triggerFileDownload(
                            new Blob([copy], { type: inferMimeFromEntryName(entry.name) }),
                            entry.name,
                          );
                        }}
                      >
                        <Download size={12} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

const ImageFileViewer: React.FC<{ ctx: FileViewerRenderContext }> = ({ ctx }) => {
  const dataUrlFallback = useMemo(() => {
    if (ctx.objectUrl) return ctx.objectUrl;
    let bin = '';
    for (let i = 0; i < ctx.bytes.byteLength; i++) {
      bin += String.fromCharCode(ctx.bytes[i]!);
    }
    const mime = inferMimeFromEntryName(ctx.file.name);
    return `data:${mime};base64,${typeof btoa === 'function' ? btoa(bin) : ''}`;
  }, [ctx.objectUrl, ctx.bytes, ctx.file.name]);

  return (
    <div className="fp-viewer-column">
      <div className="fp-viewer-subbar">
        <span className="fp-viewer-hint">
          Изображение · {formatEntryBytes(ctx.bytes.byteLength)}
        </span>
        <button type="button" className="btn fp-mini-btn" onClick={ctx.onDownload}>
          <Download size={13} />
          <span>Скачать оригинал</span>
        </button>
      </div>
      <div
        className="fp-viewer-scroll"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}
      >
        <img
          src={dataUrlFallback}
          alt={ctx.file.name}
          style={{
            maxWidth: '100%',
            maxHeight: '100%',
            objectFit: 'contain',
            borderRadius: 10,
            boxShadow: '0 10px 28px rgba(15, 23, 42, 0.22)',
          }}
        />
      </div>
    </div>
  );
};

export const fileViewersPlugin: MindMapixPlugin = {
  id: 'file-viewers',
  name: 'Document Preview Suite (.md / .docx / .txt / .pdf / .zip / images)',
  version: '1.1.0',
  license: 'Apache-2.0',
  description:
    'Встроенные просмотрщики прикреплённых файлов в режиме разделённого экрана: Markdown, Word (.docx/.docs), PDF, ZIP-архивы (с выносом файлов на холст), изображения и текстовые файлы.',
  enabledByDefault: true,
  fileViewers: [
    {
      id: 'viewer-zip',
      label: 'ZIP Архив',
      priority: 105,
      canHandle: isZipArchiveFile,
      renderViewer: (ctx) => <ZipArchiveViewer ctx={ctx} />,
    },
    {
      id: 'viewer-markdown',
      renderMarkdownNote: (source: string, options?: MarkdownNoteRenderOptions) => (
        <MarkdownPreview
          sourceText={source}
          isDark={options?.isDark}
          sourceFileName={options?.sourceFileName}
          onExtractFileToCanvas={options?.onExtractFileToCanvas}
          onChange={options?.onChange}
          initialEditMode={options?.initialEditMode}
          onExtractToBranches={options?.onExtractToBranches}
        />
      ),
      label: 'Markdown',
      priority: 100,
      canHandle: isMarkdownFile,
      renderViewer: (ctx) => <MarkdownFileViewer ctx={ctx} />,
    },
    {
      id: 'viewer-pdf',
      label: 'PDF',
      priority: 95,
      canHandle: isPdfFile,
      renderViewer: (ctx) => <PdfFileViewer ctx={ctx} />,
    },
    {
      id: 'viewer-html',
      renderHtmlNote: (source: string, options?: HtmlNoteRenderOptions) => (
        <HtmlPreview
          sourceText={source}
          title={options?.sourceFileName || 'HTML'}
          onChange={options?.onChange}
          initialEditMode={options?.initialEditMode}
        />
      ),
      label: 'HTML',
      priority: 92,
      canHandle: isHtmlFile,
      renderViewer: (ctx) => <HtmlFileViewer ctx={ctx} />,
    },
    {
      id: 'viewer-docx',
      label: 'Word / DOCX',
      priority: 90,
      canHandle: isDocxFile,
      renderViewer: (ctx) => <DocxFileViewer ctx={ctx} />,
    },
    {
      id: 'viewer-image',
      label: 'Изображение',
      priority: 85,
      canHandle: isImageFile,
      renderViewer: (ctx) => <ImageFileViewer ctx={ctx} />,
    },
    {
      id: 'viewer-text',
      label: 'Text',
      priority: 50,
      canHandle: isPlainTextFile,
      renderViewer: (ctx) => <PlainTextFileViewer ctx={ctx} />,
    },
  ],
};
