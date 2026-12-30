// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import {
  FileText,
  FolderInput,
  Globe,
  Link2,
  Paperclip,
  Pin,
  PinOff,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { createId } from '../../core/model/document';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { markdownSource } from '../../core/model/markdownNote';
import type { AttachedFile, MapDocument, MindNode } from '../../core/model/types';
import { useRegisteredFileViewers } from '../../core/plugins/registry';
import type { CollabSessionPort } from '../../core/plugins/types';
import { resourceAddress, webAddress } from '../../core/plugins/webResource';
import type { EditorController } from '../../core/store/editorStore';
import { mapRepository } from '../../io/storage/mapRepository';
import { FilePreviewSplitPane } from './FilePreviewSplitPane';
import { WebResourcePane } from './WebResourcePane';

const MAX_ATTACHED_FILE_BYTES = 10 * 1024 * 1024;

export type NodeContentTab =
  | { kind: 'note' }
  | { kind: 'file'; fileId: string }
  | { kind: 'link'; url: string };

export interface NodeContentSplitPaneProps {
  editor: EditorController;
  nodeId: string;
  activeTab: NodeContentTab;
  pinned: boolean;
  initialEditMode?: boolean;
  openNonce?: number;
  isDark: boolean;
  widthPercent: number;
  collabSession?: CollabSessionPort | null;
  onTabChange: (tab: NodeContentTab) => void;
  onTogglePin: () => void;
  onOpenInspector: () => void;
  onClose: () => void;
  onExtractFileToCanvas?: (entryFile: File) => Promise<void> | void;
  onCreateLinkedSubmap?: (params: {
    ownerNodeId: string;
    submapDoc: MapDocument;
  }) => Promise<void> | void;
  onExtractNoteToBranches?: (nodeId: string, selectedText?: string) => void;
  onFoldChildrenIntoNote?: (nodeId: string) => void;
}

export function collectNodeWebLinks(node: MindNode): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw?: string) => {
    const normalized = raw ? webAddress(raw) : null;
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  };
  if (node.content?.type === 'link') push(node.content.url);
  for (const link of node.attachments.links) {
    if (link.kind === 'WEB') push(link.url);
  }
  return out;
}

export function resolveDefaultNodeContentTab(node: MindNode): NodeContentTab {
  if (node.attachments.notesHtml?.trim()) return { kind: 'note' };
  const firstFile = node.attachments.attachedFiles?.[0];
  if (firstFile) return { kind: 'file', fileId: firstFile.id };
  const firstUrl = webAddress(resourceAddress(node) ?? '');
  if (firstUrl) return { kind: 'link', url: firstUrl };
  return { kind: 'note' };
}

function linkTabLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export const NodeContentSplitPane: React.FC<NodeContentSplitPaneProps> = ({
  editor,
  nodeId,
  activeTab,
  pinned,
  initialEditMode = false,
  openNonce = 0,
  isDark,
  widthPercent,
  collabSession,
  onTabChange,
  onTogglePin,
  onOpenInspector,
  onClose,
  onExtractFileToCanvas,
  onCreateLinkedSubmap,
  onExtractNoteToBranches,
  onFoldChildrenIntoNote,
}) => {
  const { t, format } = useLanguage();
  const doc = useStore(editor.store, (s) => s.doc);
  const viewers = useRegisteredFileViewers();
  const noteViewer = useMemo(
    () => viewers.find((viewer) => viewer.renderMarkdownNote),
    [viewers],
  );
  const htmlViewer = useMemo(
    () => viewers.find((viewer) => viewer.renderHtmlNote),
    [viewers],
  );
  const node = doc.nodes[nodeId];

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  if (!node) return null;

  const attachedFiles: AttachedFile[] = node.attachments.attachedFiles ?? [];
  const webLinks = collectNodeWebLinks(node);
  const hasAnyExtraItems = attachedFiles.length > 0 || webLinks.length > 0;
  const isLocked = Boolean(node.locked);
  const isAirGapped = doc.settings.aiAccessPolicy === 'air-gapped';
  const foldableChildrenCount = node.childrenIds.filter((cid) => {
    const child = doc.nodes[cid];
    return Boolean(child && !child.locked && !child.attachments.linkedMapId);
  }).length;

  // Разрешаем активную вкладку с безопасным фолбеком, если выбранный файл/ссылка были удалены
  let effectiveTab: NodeContentTab = activeTab;
  if (effectiveTab.kind === 'file') {
    const targetFileId = effectiveTab.fileId;
    const exists = attachedFiles.some((f) => f.id === targetFileId);
    if (!exists) effectiveTab = resolveDefaultNodeContentTab(node);
  } else if (effectiveTab.kind === 'link') {
    const targetUrl = effectiveTab.url;
    const exists = webLinks.includes(targetUrl);
    if (!exists) effectiveTab = resolveDefaultNodeContentTab(node);
  }

  const activeFileId = effectiveTab.kind === 'file' ? effectiveTab.fileId : null;
  const activeFileIndex = activeFileId
    ? Math.max(0, attachedFiles.findIndex((f) => f.id === activeFileId))
    : 0;

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isLocked) return;
    if (file.size > MAX_ATTACHED_FILE_BYTES) {
      setActionError(
        format(
          'Файл «{name}» ({size}) превышает лимит 10 МБ для Local-First P2P синхронизации.',
          { name: file.name, size: formatByteSize(file.size) },
        ),
      );
      return;
    }
    setActionError(null);
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const assetId = createId();
    const mimeType = file.type || 'application/octet-stream';
    await mapRepository.saveSingleAsset(doc.id, assetId, bytes, mimeType);
    editor.attachFileToNode(node.id, {
      id: assetId,
      mimeType,
      byteSize: bytes.byteLength,
      originalName: file.name,
    });
    const updatedNode = editor.store.state.doc.nodes[node.id];
    const created = updatedNode?.attachments.attachedFiles?.find((f) => f.assetId === assetId);
    if (created) {
      onTabChange({ kind: 'file', fileId: created.id });
    }
  };

  const handleCommitLink = () => {
    const normalized = webAddress(linkDraft);
    if (!normalized) {
      setActionError(t('Укажите корректный HTTPS-адрес или локальный HTTP без пароля.'));
      return;
    }
    setActionError(null);
    if (!webLinks.includes(normalized)) {
      editor.addLink(node.id, normalized, 'WEB');
    }
    setLinkDraft('');
    setShowLinkInput(false);
    onTabChange({ kind: 'link', url: normalized });
  };

  const noteText = markdownSource(node.attachments.notesHtml);
  const isHtmlNote = node.attachments.notesFormat === 'html';

  return (
    <aside
      className="file-preview-split-pane"
      style={{ width: `${widthPercent}%` }}
      aria-label={t('Контент узла')}
      data-testid="node-content-split-pane"
    >
      <header className="fp-header">
        <div className="fp-header-filename" title={node.text || t('Заметка')}>
          {isHtmlNote ? '🌐' : '📝'} {node.text || t('Заметка')}
        </div>
        <div className="fp-header-actions">
          {!isLocked && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                style={{ display: 'none' }}
                onChange={(e) => void handleAttachFile(e)}
              />
              <button
                type="button"
                className="icon-btn"
                title={t('Прикрепить файл к узлу')}
                aria-label={t('Прикрепить файл к узлу')}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={15} />
              </button>
              <button
                type="button"
                className={`icon-btn ${showLinkInput ? 'active' : ''}`}
                title={t('Добавить ссылку к узлу')}
                aria-label={t('Добавить ссылку к узлу')}
                onClick={() => {
                  setActionError(null);
                  setShowLinkInput((v) => !v);
                }}
              >
                <Link2 size={15} />
              </button>
              {onFoldChildrenIntoNote && foldableChildrenCount > 0 && (
                <button
                  type="button"
                  className="icon-btn"
                  data-testid="fold-children-into-note-btn"
                  title={t('Свернуть подветки в заметку')}
                  aria-label={t('Свернуть подветки в заметку')}
                  onClick={() => {
                    onFoldChildrenIntoNote(node.id);
                    onTabChange({ kind: 'note' });
                  }}
                >
                  <FolderInput size={15} />
                </button>
              )}
            </>
          )}
          <button
            type="button"
            className={`icon-btn ${pinned ? 'active' : ''}`}
            aria-pressed={pinned}
            data-testid="node-content-pin-btn"
            title={
              pinned
                ? t('Открепить (следовать за выделением)')
                : t('Закрепить заметку при переходе по веткам')
            }
            onClick={onTogglePin}
          >
            {pinned ? <PinOff size={15} /> : <Pin size={15} />}
          </button>
          <button
            type="button"
            className="btn fp-mini-btn"
            onClick={onOpenInspector}
            title={t('Инспектор')}
          >
            <SlidersHorizontal size={13} />
            <span>{t('Инспектор')}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t('Закрыть просмотр (Esc)')}
            aria-label={t('Закрыть просмотр (Esc)')}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {hasAnyExtraItems && (
        <div
          className="fp-file-tabs"
          role="tablist"
          aria-label={t('Контент узла')}
          data-testid="node-content-tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab.kind === 'note'}
            className={`fp-file-tab ${effectiveTab.kind === 'note' ? 'active' : ''}`}
            onClick={() => onTabChange({ kind: 'note' })}
          >
            <FileText size={12} />
            <span>{isHtmlNote ? 'HTML' : t('Заметка')}</span>
          </button>
          {attachedFiles.map((f) => {
            const active = effectiveTab.kind === 'file' && effectiveTab.fileId === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`fp-file-tab ${active ? 'active' : ''}`}
                onClick={() => onTabChange({ kind: 'file', fileId: f.id })}
                title={f.name}
              >
                <Paperclip size={12} />
                <span>{f.name}</span>
              </button>
            );
          })}
          {webLinks.map((url) => {
            const active = effectiveTab.kind === 'link' && effectiveTab.url === url;
            return (
              <button
                key={url}
                type="button"
                role="tab"
                aria-selected={active}
                className={`fp-file-tab ${active ? 'active' : ''}`}
                onClick={() => onTabChange({ kind: 'link', url })}
                title={url}
              >
                <Globe size={12} />
                <span>{linkTabLabel(url)}</span>
              </button>
            );
          })}
        </div>
      )}

      {showLinkInput && !isLocked && (
        <div className="fp-quick-add-bar">
          <input
            type="url"
            className="input"
            autoFocus
            placeholder="https://..."
            aria-label={t('Добавить ссылку к узлу')}
            value={linkDraft}
            onChange={(e) => {
              setActionError(null);
              setLinkDraft(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleCommitLink();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.nativeEvent.stopPropagation();
                setShowLinkInput(false);
                setActionError(null);
              }
            }}
          />
          <button type="button" className="btn btn-primary fp-mini-btn" onClick={handleCommitLink}>
            {t('Добавить')}
          </button>
          <button
            type="button"
            className="btn fp-mini-btn"
            onClick={() => {
              setShowLinkInput(false);
              setActionError(null);
            }}
          >
            {t('Отмена')}
          </button>
        </div>
      )}

      {actionError && (
        <div className="fp-quick-add-error" role="alert">
          {actionError}
        </div>
      )}

      {effectiveTab.kind === 'note' ? (
        <div className="fp-body" key={`${node.id}:note:${isHtmlNote ? 'html' : 'md'}:${openNonce}`}>
          {isHtmlNote ? (
            htmlViewer?.renderHtmlNote?.(noteText, {
              isDark,
              sourceFileName: node.text || 'HTML',
              initialEditMode,
              onChange: !isLocked ? (source) => editor.setHtmlNote(node.id, source) : undefined,
            }) ?? <pre className="fp-plain-pre">{noteText}</pre>
          ) : (
            noteViewer?.renderMarkdownNote?.(noteText, {
              isDark,
              sourceFileName: node.text || t('Заметка'),
              onExtractFileToCanvas,
              initialEditMode,
              onChange: !isLocked ? (source) => editor.setMarkdownNote(node.id, source) : undefined,
              onExtractToBranches:
                !isLocked && onExtractNoteToBranches
                  ? (selectedText) => onExtractNoteToBranches(node.id, selectedText)
                  : undefined,
            }) ?? <pre className="fp-plain-pre">{noteText}</pre>
          )}
        </div>
      ) : effectiveTab.kind === 'file' ? (
        <FilePreviewSplitPane
          key={`${node.id}:file:${effectiveTab.fileId}`}
          embedded
          docId={doc.id}
          request={{
            files: attachedFiles,
            activeIndex: activeFileIndex,
            sourceLabel: node.text,
          }}
          isDark={isDark}
          widthPercent={widthPercent}
          onSelectIndex={(idx) => {
            const target = attachedFiles[idx];
            if (target) onTabChange({ kind: 'file', fileId: target.id });
          }}
          onClose={onClose}
          onExtractFileToCanvas={onExtractFileToCanvas}
          editor={editor}
          collabSession={collabSession}
          onCreateLinkedSubmap={onCreateLinkedSubmap}
        />
      ) : isAirGapped ? (
        <div className="fp-viewer-empty">
          <Globe size={28} style={{ opacity: 0.45 }} />
          <p>{t('В изолированном режиме веб-ресурсы недоступны внутри карты.')}</p>
        </div>
      ) : (
        <WebResourcePane
          key={`${node.id}:link:${effectiveTab.url}`}
          embedded
          request={{ editor, mapId: doc.id, nodeId: node.id, url: effectiveTab.url }}
          widthPercent={widthPercent}
          onClose={onClose}
        />
      )}
    </aside>
  );
};
