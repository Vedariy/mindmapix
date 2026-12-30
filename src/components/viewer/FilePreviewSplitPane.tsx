// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import { Download, FileText, Paperclip, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AttachedFile, MapDocument } from '../../core/model/types';
import {
  useRegisteredFilePreviewAssistants,
  useRegisteredFileViewers,
} from '../../core/plugins/registry';
import type { CollabSessionPort } from '../../core/plugins/types';
import {
  clearDocumentTextCacheForMap,
  setActiveSplitDocumentInRam,
  updateActiveSplitSelectedQuote,
} from '../../core/store/documentTextCache';
import type { EditorController } from '../../core/store/editorStore';
import { extractDocumentPlainText } from '../../io/documents/documentTextExtractor';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { getCachedAssetBytes, mapRepository } from '../../io/storage/mapRepository';

export interface FilePreviewRequest {
  files: AttachedFile[];
  activeIndex: number;
  sourceLabel?: string;
}

interface FilePreviewSplitPaneProps {
  docId: string;
  request: FilePreviewRequest;
  isDark: boolean;
  widthPercent: number;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
  onExtractFileToCanvas?: (entryFile: File) => Promise<void> | void;
  editor?: EditorController;
  collabSession?: CollabSessionPort | null;
  onCreateLinkedSubmap?: (params: {
    ownerNodeId: string;
    submapDoc: MapDocument;
  }) => Promise<void> | void;
  /** Встраиваемый режим (внутри NodeContentSplitPane: без внешнего <aside>, шапки и вкладок файлов) */
  embedded?: boolean;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

function resolvePreviewMime(file: AttachedFile): string {
  if (file.mimeType && file.mimeType !== 'application/octet-stream') {
    return file.mimeType;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'zip') return 'application/zip';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'md' || ext === 'markdown') return 'text/markdown;charset=utf-8';
  if (ext === 'html' || ext === 'htm') return 'text/html;charset=utf-8';
  if (ext === 'mmd' || ext === 'mermaid') return 'text/vnd.mermaid;charset=utf-8';
  if (ext === 'txt') return 'text/plain;charset=utf-8';
  return 'application/octet-stream';
}

function findOwnerNodeIdForAsset(
  doc: MapDocument | null,
  assetId: string | undefined,
  fallbackNodeId: string | null,
): string | null {
  if (!doc || !assetId) return fallbackNodeId;
  for (const node of Object.values(doc.nodes)) {
    if (node.attachments?.attachedFiles?.some((f) => f.assetId === assetId)) {
      return node.id;
    }
  }
  return fallbackNodeId ?? doc.rootIds[0] ?? null;
}

const SplitPanePluginAssistantsSlot: React.FC<{
  editor: EditorController;
  collabSession?: CollabSessionPort | null;
  file: AttachedFile;
  extractedText: string;
  hasTextLayer: boolean;
  selectedQuote: string;
  onChangeSelectedQuote: (quote: string) => void;
  isDark: boolean;
  onCreateLinkedSubmap?: (params: {
    ownerNodeId: string;
    submapDoc: MapDocument;
  }) => Promise<void> | void;
  /** Встраиваемый режим (внутри NodeContentSplitPane: без внешнего <aside>, шапки и вкладок файлов) */
  embedded?: boolean;
}> = ({
  editor,
  collabSession,
  file,
  extractedText,
  hasTextLayer,
  selectedQuote,
  onChangeSelectedQuote,
  isDark,
  onCreateLinkedSubmap,
}) => {
  const assistants = useRegisteredFilePreviewAssistants();
  const doc = useStore(editor.store, (s) => s.doc);
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const ownerNodeId = useMemo(
    () => findOwnerNodeIdForAsset(doc, file.assetId, selectedNodeId),
    [doc, file.assetId, selectedNodeId],
  );

  if (assistants.length === 0) return null;

  return (
    <>
      {assistants.map((assistant) => (
        <React.Fragment key={assistant.id}>
          {assistant.renderSplitPaneBar({
            doc,
            editor,
            collabSession,
            file,
            ownerNodeId,
            extractedText,
            hasTextLayer,
            selectedQuote,
            onChangeSelectedQuote,
            isDark,
            onCreateLinkedSubmap,
          })}
        </React.Fragment>
      ))}
    </>
  );
};

export const FilePreviewSplitPane: React.FC<FilePreviewSplitPaneProps> = ({
  docId,
  request,
  isDark,
  widthPercent,
  onSelectIndex,
  onClose,
  onExtractFileToCanvas,
  editor,
  collabSession,
  onCreateLinkedSubmap,
  embedded = false,
}) => {
  const { t, format } = useLanguage();
  const viewers = useRegisteredFileViewers();
  const safeIndex = Math.min(
    Math.max(0, request.activeIndex),
    Math.max(0, request.files.length - 1),
  );
  const activeFile = request.files[safeIndex];

  const [loading, setLoading] = useState(true);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedQuote, setSelectedQuote] = useState('');
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedQuote('');
  }, [activeFile?.id]);

  useEffect(() => {
    if (!activeFile) return;
    let cancelled = false;

    const loadBytes = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const cached = getCachedAssetBytes(docId, activeFile.assetId);
        if (cached) {
          if (!cancelled) {
            setBytes(cached.bytes);
            setLoading(false);
          }
          return;
        }
        const loaded = await mapRepository.loadMapWithAssets(docId);
        const raw = loaded?.assetBlobs[activeFile.assetId];
        if (!cancelled) {
          if (raw) {
            setBytes(raw);
          } else {
            setBytes(null);
            setErrorMsg(
              format('Файл «{name}» ещё загружается по P2P или недоступен локально.', {
                name: activeFile.name,
              }),
            );
          }
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setBytes(null);
          setErrorMsg(err instanceof Error ? err.message : t('Не удалось прочитать файл'));
          setLoading(false);
        }
      }
    };

    void loadBytes();
    return () => {
      cancelled = true;
    };
  }, [docId, activeFile, format, t]);

  const extracted = useMemo(() => {
    if (!bytes || !activeFile) {
      return {
        format: 'unsupported' as const,
        plainText: '',
        charCount: 0,
        hasTextLayer: false,
      };
    }
    return extractDocumentPlainText(activeFile.name, activeFile.mimeType, bytes);
  }, [bytes, activeFile]);

  const aiAccessPolicy = React.useSyncExternalStore(
    (cb) => (editor ? editor.store.subscribe(cb) : () => {}),
    () => editor?.store.state.doc.settings.aiAccessPolicy ?? 'enabled',
    () => 'enabled' as const,
  );

  useEffect(() => {
    if (!activeFile || !bytes) {
      setActiveSplitDocumentInRam(docId, null);
      return;
    }
    if (aiAccessPolicy === 'air-gapped') {
      clearDocumentTextCacheForMap(docId);
      return;
    }
    const doc = editor?.store.state.doc ?? null;
    const ownerNodeId = findOwnerNodeIdForAsset(
      doc,
      activeFile.assetId,
      editor?.store.state.selectedNodeId ?? null,
    );
    setActiveSplitDocumentInRam(docId, {
      assetId: activeFile.assetId,
      fileName: activeFile.name,
      ownerNodeId,
      format: extracted.format,
      plainText: extracted.plainText,
      hasTextLayer: extracted.hasTextLayer,
      selectedQuote: '',
    });
    return () => {
      setActiveSplitDocumentInRam(docId, null);
    };
  }, [docId, activeFile, bytes, extracted, editor, aiAccessPolicy]);

  const handleChangeSelectedQuote = (nextQuote: string) => {
    const clean = nextQuote.trim().slice(0, 1800);
    setSelectedQuote(clean);
    updateActiveSplitSelectedQuote(docId, clean);
  };

  const captureDomSelection = () => {
    if (typeof window === 'undefined' || typeof window.getSelection !== 'function') return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const anchor = sel.anchorNode;
    if (bodyRef.current && anchor && !bodyRef.current.contains(anchor)) {
      return;
    }
    const raw = sel.toString().replace(/\s+/g, ' ').trim();
    if (raw.length >= 3) {
      handleChangeSelectedQuote(raw);
    }
  };

  const objectUrl = useMemo(() => {
    if (
      !bytes ||
      !activeFile ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return null;
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: resolvePreviewMime(activeFile) });
    return URL.createObjectURL(blob);
  }, [bytes, activeFile]);

  useEffect(() => {
    return () => {
      if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [objectUrl]);

  if (!activeFile) return null;

  const matchedViewer = viewers.find((v) => v.canHandle(activeFile));

  const handleDownload = () => {
    if (!bytes) return;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: resolvePreviewMime(activeFile) });
    triggerFileDownload(blob, activeFile.name);
  };

  const contentBody = (
    <>
      {embedded && (
        <div className="fp-embedded-filebar">
          <div className="fp-header-meta">
            <span>{formatByteSize(activeFile.byteSize)}</span>
            {matchedViewer && <span className="badge">{t(matchedViewer.label)}</span>}
          </div>
          <button
            type="button"
            className="btn fp-mini-btn"
            onClick={handleDownload}
            disabled={!bytes}
            title={t('Скачать файл')}
          >
            <Download size={13} />
            <span>{t('Скачать файл')}</span>
          </button>
        </div>
      )}

      {editor && !loading && !errorMsg && bytes && (
        <SplitPanePluginAssistantsSlot
          editor={editor}
          collabSession={collabSession}
          file={activeFile}
          extractedText={extracted.plainText}
          hasTextLayer={extracted.hasTextLayer}
          selectedQuote={selectedQuote}
          onChangeSelectedQuote={handleChangeSelectedQuote}
          isDark={isDark}
          onCreateLinkedSubmap={onCreateLinkedSubmap}
        />
      )}

      <div
        ref={bodyRef}
        className="fp-body"
        onMouseUp={captureDomSelection}
        onKeyUp={captureDomSelection}
      >
        {loading ? (
          <div className="fp-viewer-empty">{t('Загрузка файла…')}</div>
        ) : errorMsg ? (
          <div className="fp-viewer-empty" style={{ color: 'var(--danger)' }}>
            {errorMsg}
          </div>
        ) : bytes && matchedViewer ? (
          matchedViewer.renderViewer({
            file: activeFile,
            bytes,
            objectUrl,
            isDark,
            onDownload: handleDownload,
            onClose,
            onExtractFileToCanvas,
          })
        ) : bytes ? (
          <div className="fp-viewer-empty">
            <FileText size={32} style={{ opacity: 0.45 }} />
            <div style={{ fontWeight: 650, fontSize: 14 }}>
              {format('Нет подключённого плагина-просмотрщика для «{name}»', {
                name: activeFile.name,
              })}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 320 }}>
              {t('Проверьте настройки модульных плагинов или скачайте файл на компьютер.')}
            </div>
            <button type="button" className="btn btn-primary" onClick={handleDownload}>
              <Download size={14} />
              <span>{t('Скачать файл')}</span>
            </button>
          </div>
        ) : null}
      </div>
    </>
  );

  if (embedded) {
    return <div className="fp-embedded-host">{contentBody}</div>;
  }

  return (
    <aside
      className="file-preview-split-pane"
      style={{ width: `${widthPercent}%` }}
      aria-label={format('Просмотр файла {name}', { name: activeFile.name })}
    >
      <header className="fp-header">
        <div className="fp-header-main">
          <div className="fp-header-icon">
            <FileText size={16} />
          </div>
          <div className="fp-header-titles">
            <div className="fp-header-filename" title={activeFile.name}>
              {activeFile.name}
            </div>
            <div className="fp-header-meta">
              {request.sourceLabel && (
                <span className="fp-source-label" title={request.sourceLabel}>
                  {request.sourceLabel}
                </span>
              )}
              <span>{formatByteSize(activeFile.byteSize)}</span>
              {matchedViewer && <span className="badge">{t(matchedViewer.label)}</span>}
            </div>
          </div>
        </div>

        <div className="fp-header-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={handleDownload}
            disabled={!bytes}
            title={t('Скачать файл')}
          >
            <Download size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title={t('Закрыть просмотр (Esc)')}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {request.files.length > 1 && (
        <div className="fp-file-tabs" role="tablist" aria-label={t('Прикреплённые файлы')}>
          {request.files.map((f, idx) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={idx === safeIndex}
              className={`fp-file-tab ${idx === safeIndex ? 'active' : ''}`}
              onClick={() => onSelectIndex(idx)}
              title={f.name}
            >
              <Paperclip size={12} />
              <span>{f.name}</span>
            </button>
          ))}
        </div>
      )}

      {contentBody}
    </aside>
  );
};
