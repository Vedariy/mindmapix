// SPDX-License-Identifier: MIT

import { Download, FileText, Paperclip, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import type { AttachedFile } from '../../core/model/types';
import { useRegisteredFileViewers } from '../../core/plugins/registry';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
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
  if (ext === 'txt') return 'text/plain;charset=utf-8';
  return 'application/octet-stream';
}

export const FilePreviewSplitPane: React.FC<FilePreviewSplitPaneProps> = ({
  docId,
  request,
  isDark,
  widthPercent,
  onSelectIndex,
  onClose,
  onExtractFileToCanvas,
}) => {
  const viewers = useRegisteredFileViewers();
  const safeIndex = Math.min(Math.max(0, request.activeIndex), Math.max(0, request.files.length - 1));
  const activeFile = request.files[safeIndex];

  const [loading, setLoading] = useState(true);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
            setErrorMsg(`Файл «${activeFile.name}» ещё загружается по P2P или недоступен локально.`);
          }
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setBytes(null);
          setErrorMsg(err instanceof Error ? err.message : 'Не удалось прочитать файл');
          setLoading(false);
        }
      }
    };

    void loadBytes();
    return () => {
      cancelled = true;
    };
  }, [docId, activeFile]);

  const objectUrl = useMemo(() => {
    if (!bytes || !activeFile || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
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

  return (
    <aside
      className="file-preview-split-pane"
      style={{ width: `${widthPercent}%` }}
      aria-label={`Просмотр файла ${activeFile.name}`}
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
              {matchedViewer && <span className="badge">{matchedViewer.label}</span>}
            </div>
          </div>
        </div>

        <div className="fp-header-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={handleDownload}
            disabled={!bytes}
            title="Скачать файл"
          >
            <Download size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Закрыть просмотр (Esc)"
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {request.files.length > 1 && (
        <div className="fp-file-tabs" role="tablist" aria-label="Прикреплённые файлы">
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

      <div className="fp-body">
        {loading ? (
          <div className="fp-viewer-empty">Загрузка файла…</div>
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
              Нет подключённого плагина-просмотрщика для «{activeFile.name}»
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 320 }}>
              Проверьте настройки модульных плагинов или скачайте файл на компьютер.
            </div>
            <button type="button" className="btn btn-primary" onClick={handleDownload}>
              <Download size={14} />
              <span>Скачать файл</span>
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  );
};
