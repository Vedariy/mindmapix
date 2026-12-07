// SPDX-License-Identifier: Apache-2.0

import { Code2, Download, Eye, WrapText } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { AttachedFile } from '../../core/model/types';
import type { FileViewerRenderContext, MindMapixPlugin } from '../../core/plugins/types';
import { parseDocxBytesToSafeHtml } from './docxParser';
import { renderMarkdownToSafeHtml } from './markdownRenderer';

export { parseDocxBytesToSafeHtml } from './docxParser';
export { renderMarkdownToSafeHtml } from './markdownRenderer';

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

const MarkdownFileViewer: React.FC<{ ctx: FileViewerRenderContext }> = ({ ctx }) => {
  const [rawMode, setRawMode] = useState(false);

  const sourceText = useMemo(
    () => new TextDecoder('utf-8', { fatal: false }).decode(ctx.bytes),
    [ctx.bytes],
  );
  const renderedHtml = useMemo(() => renderMarkdownToSafeHtml(sourceText), [sourceText]);

  return (
    <div className="fp-viewer-column">
      <div className="fp-viewer-subbar">
        <span className="fp-viewer-hint">Markdown</span>
        <div className="fp-subbar-actions">
          <button
            type="button"
            className={`btn fp-mini-btn ${!rawMode ? 'btn-primary' : ''}`}
            onClick={() => setRawMode(false)}
          >
            <Eye size={13} />
            <span>Просмотр</span>
          </button>
          <button
            type="button"
            className={`btn fp-mini-btn ${rawMode ? 'btn-primary' : ''}`}
            onClick={() => setRawMode(true)}
          >
            <Code2 size={13} />
            <span>Исходник</span>
          </button>
        </div>
      </div>

      <div className="fp-viewer-scroll">
        {rawMode ? (
          <pre className="fp-plain-pre">{sourceText}</pre>
        ) : (
          <article
            className="fp-markdown-article"
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        )}
      </div>
    </div>
  );
};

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
]);

function isMarkdownFile(file: AttachedFile): boolean {
  const ext = getFileExtension(file.name);
  return ext === 'md' || ext === 'markdown' || file.mimeType.includes('markdown');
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

export const fileViewersPlugin: MindMapixPlugin = {
  id: 'file-viewers',
  name: 'Document Preview Suite (.md / .docx / .txt / .pdf)',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Встроенные просмотрщики прикреплённых файлов в режиме разделённого экрана: Markdown, Word (.docx/.docs), PDF и текстовые файлы с подсветкой строк.',
  enabledByDefault: true,
  fileViewers: [
    {
      id: 'viewer-markdown',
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
      id: 'viewer-docx',
      label: 'Word / DOCX',
      priority: 90,
      canHandle: isDocxFile,
      renderViewer: (ctx) => <DocxFileViewer ctx={ctx} />,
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
