import { useStore } from '@tanstack/react-store';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  History,
  ListTree,
  Plus,
  Search,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useLanguage } from '../../core/model/interfaceLanguage';
import {
  getNodeContent,
  inferFileGlyphIcon,
  resolveContentDisplaySummary,
} from '../../core/model/content';
import { getChildForkVariantMeta } from '../../core/model/decisionForks';
import {
  getDescendantCount,
  getFreeRootIds,
  isFreeRootNode,
  relationshipEndpointsLabel,
} from '../../core/model/document';
import type { MapDocument, MindNode } from '../../core/model/types';
import { useRegisteredOutlineFilters } from '../../core/plugins/registry';
import { type EditorController, getVisibleMapPaneSize } from '../../core/store/editorStore';

interface OutlineDrawerProps {
  editor: EditorController;
  onClose: () => void;
  onSwitchToHistory?: () => void;
}

function extractFileExtToken(name?: string): string {
  if (!name) return '';
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function buildNodeSemanticSearchTokens(doc: MapDocument, node: MindNode): string {
  const parts: string[] = [];
  const content = getNodeContent(node);
  parts.push(content.type);

  if (isFreeRootNode(doc, node.id)) {
    parts.push('free', 'note', 'sticky', 'свободный', 'заметка', 'листок');
  }
  if (node.presentation === 'sticky-note') {
    parts.push('sticky', 'note', 'стикер', 'заметка');
  }

  if (content.type === 'image') {
    parts.push('image', 'photo', 'picture', 'изображение', 'картинка', 'фото');
    const meta = doc.assets[content.assetId];
    if (meta?.mimeType) parts.push(meta.mimeType);
    if (meta?.originalName) {
      parts.push(meta.originalName, extractFileExtToken(meta.originalName));
    }
  } else if (content.type === 'audio') {
    parts.push('audio', 'sound', 'voice', 'аудио', 'звук');
    const meta = doc.assets[content.assetId];
    if (meta?.mimeType) parts.push(meta.mimeType);
    if (meta?.originalName) {
      parts.push(meta.originalName, extractFileExtToken(meta.originalName));
    }
  } else if (content.type === 'video') {
    parts.push('video', 'movie', 'clip', 'видео');
    const meta = doc.assets[content.assetId];
    if (meta?.mimeType) parts.push(meta.mimeType);
    if (meta?.originalName) {
      parts.push(meta.originalName, extractFileExtToken(meta.originalName));
    }
  } else if (content.type === 'file') {
    const meta = doc.assets[content.assetId];
    const fname = content.fileName || meta?.originalName || '';
    const mime = content.mimeType || meta?.mimeType || '';
    const ext = extractFileExtToken(fname);
    const glyph = inferFileGlyphIcon(fname, mime);
    parts.push('file', 'document', 'файл', 'документ', fname, mime, ext, glyph);
    if (glyph === 'archive' || ext === 'zip') {
      parts.push('zip', 'archive', 'архив');
    } else if (ext === 'pdf') {
      parts.push('pdf');
    } else if (glyph === 'table') {
      parts.push('table', 'spreadsheet', 'таблица');
    } else if (glyph === 'code') {
      parts.push('code', 'код');
    }
  } else if (content.type === 'link') {
    parts.push('link', 'url', 'ссылка', content.url, content.previewTitle ?? '');
  }

  for (const af of node.attachments.attachedFiles ?? []) {
    const ext = extractFileExtToken(af.name);
    parts.push(af.name, af.mimeType, ext);
    if (ext === 'pdf' || af.mimeType === 'application/pdf') parts.push('pdf');
    if (ext === 'zip' || af.mimeType.includes('zip')) parts.push('zip', 'archive', 'архив');
  }

  return parts.filter(Boolean).join(' ');
}

export const OutlineDrawer: React.FC<OutlineDrawerProps> = ({
  editor,
  onClose,
  onSwitchToHistory,
}) => {
  const { t, format } = useLanguage();
  const doc = useStore(editor.store, (s) => s.doc);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const selectedRelIds = useStore(editor.store, (s) => s.selectedRelIds);
  const selectedSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);
  const selectedRelSet = useMemo(() => new Set(selectedRelIds), [selectedRelIds]);
  const [query, setQuery] = useState('');
  const [activeFilterId, setActiveFilterId] = useState<string | null>(null);
  const filterContribs = useRegisteredOutlineFilters();

  const filterChips = useMemo(
    () => filterContribs.flatMap((c) => c.getFilterChips(doc)),
    [filterContribs, doc],
  );
  const activeChip = useMemo(
    () => filterChips.find((ch) => ch.id === activeFilterId) ?? null,
    [filterChips, activeFilterId],
  );

  const matchingIds = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q && !activeChip) return null;
    const matched = new Set<string>();
    for (const node of Object.values(doc.nodes)) {
      if (activeChip && !activeChip.matchesNode(doc, node)) {
        continue;
      }
      const filesHay = (node.attachments.attachedFiles ?? []).map((f) => f.name).join(' ');
      const displaySummary = resolveContentDisplaySummary(
        getNodeContent(node),
        node.fallbackRepresentation,
      );
      const semanticTokens = buildNodeSemanticSearchTokens(doc, node);
      const hay =
        `${node.text} ${displaySummary} ${node.attachments.notesHtml ?? ''} ${filesHay} ${semanticTokens}`.toLowerCase();
      if (!q || hay.includes(q)) {
        matched.add(node.id);
        // Подсвечиваем цепочку предков, чтобы сохранить контекст дерева
        let cur = node.parentId ? doc.nodes[node.parentId] : undefined;
        while (cur) {
          matched.add(cur.id);
          cur = cur.parentId ? doc.nodes[cur.parentId] : undefined;
        }
      }
    }
    return matched;
  }, [doc, query, activeChip]);

  const filteredRelationships = useMemo(() => {
    const rels = doc.relationships ?? [];
    const q = query.trim().toLowerCase();
    if (!q && !activeChip) return rels;
    return rels.filter((rel) => {
      if (activeChip) {
        const relMatch = activeChip.matchesRelationship
          ? activeChip.matchesRelationship(doc, rel)
          : false;
        if (!relMatch) return false;
      }
      if (!q) return true;
      const srcText = doc.nodes[rel.sourceNodeId]?.text ?? '';
      const tgtText = doc.nodes[rel.targetNodeId]?.text ?? '';
      const filesHay = (rel.attachments?.attachedFiles ?? []).map((f) => f.name).join(' ');
      const hay =
        `${rel.label ?? ''} ${rel.attachments?.notesHtml ?? ''} ${filesHay} ${srcText} ${tgtText}`.toLowerCase();
      return hay.includes(q);
    });
  }, [doc, query, activeChip]);

  const freeRootIds = useMemo(() => {
    const allFree = getFreeRootIds(doc);
    if (!matchingIds) return allFree;
    return allFree.filter((fid) => matchingIds.has(fid));
  }, [doc, matchingIds]);

  const renderTreeItem = (nodeId: string, depth: number): React.ReactNode => {
    if (matchingIds && !matchingIds.has(nodeId)) return null;
    const node = doc.nodes[nodeId];
    if (!node) return null;

    const isSelected = selectedSet.has(nodeId);
    const hasChildren = node.childrenIds.length > 0;
    const showChildren = hasChildren && (!node.collapsed || Boolean(matchingIds));
    const forkInfo = getChildForkVariantMeta(doc, nodeId);

    return (
      <div key={nodeId}>
        <div
          className={`outline-row ${isSelected ? 'selected' : ''}`}
          data-outline-node-id={nodeId}
          style={{
            paddingLeft: `${10 + depth * 16}px`,
            opacity: forkInfo && !forkInfo.isCommitted ? 0.68 : 1,
          }}
          onMouseDown={(e) => {
            if (e.shiftKey || e.metaKey || e.ctrlKey) {
              e.preventDefault();
            }
          }}
          onClick={(e) => {
            const isMod = e.metaKey || e.ctrlKey;
            if (e.shiftKey) {
              editor.selectSiblingRange(nodeId, { orderMode: 'tree', additive: isMod });
              return;
            }
            if (isMod) {
              editor.toggleNodeSelection(nodeId);
              return;
            }
            const pane = getVisibleMapPaneSize();
            editor.focusNodeInViewport(nodeId, pane.width, pane.height);
          }}
        >
          {hasChildren ? (
            <button
              type="button"
              className="outline-chevron"
              title={
                node.collapsed
                  ? t('Развернуть ветку (Alt+Клик — всё поддерево)')
                  : t('Свернуть ветку (Alt+Клик — всё поддерево)')
              }
              onClick={(e) => {
                e.stopPropagation();
                editor.toggleCollapse(nodeId, { recursive: e.altKey });
              }}
            >
              {node.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
          ) : (
            <span style={{ width: 18, flexShrink: 0 }} />
          )}

          <span
            className="outline-dot"
            style={{ backgroundColor: node.style.branchColor }}
          />

          <span className="outline-label">
            {node.attachments.icons?.join('')}{' '}
            {resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation) ||
              t('(без текста)')}
          </span>

          {forkInfo && (
            <span
              className="badge"
              style={{
                fontSize: 10,
                padding: '1px 5px',
                borderColor: forkInfo.color,
                color: forkInfo.color,
              }}
              title={
                forkInfo.isCommitted
                  ? format('Активная грань развилки «{label}»', { label: forkInfo.variant.label })
                  : format('Альтернатива развилки «{label}»', { label: forkInfo.variant.label })
              }
            >
              ⑂ {forkInfo.variant.label}
            </span>
          )}

          {hasChildren && node.collapsed && (
            <span
              className="badge"
              style={{ fontSize: 10.5, padding: '1px 6px', cursor: 'pointer' }}
              title={t('Развернуть поддерево')}
              onClick={(e) => {
                e.stopPropagation();
                editor.toggleCollapse(nodeId, { recursive: e.altKey });
              }}
            >
              +{getDescendantCount(doc, nodeId)}
            </span>
          )}

          {node.locked && <span title={t('Заблокирован')}>🔒</span>}
          {node.attachments.notesHtml && <span title={t('Заметка')}>📝</span>}
          {(node.attachments.attachedFiles?.length ?? 0) > 0 && <span title={t('Файлы')}>📎</span>}
          {node.attachments.links.length > 0 && <span title={t('Ссылка')}>🔗</span>}

          <button
            type="button"
            className="outline-add-btn"
            title={t('Добавить дочернюю ветку')}
            onClick={(e) => {
              e.stopPropagation();
              editor.addChildNode(nodeId, 'organic');
            }}
          >
            <Plus size={13} />
          </button>
        </div>

        {showChildren &&
          node.childrenIds.map((cid) => renderTreeItem(cid, depth + 1))}
      </div>
    );
  };

  return (
    <aside className="floating-panel outline-drawer" aria-label={t('Структура карты и поиск')}>
      <div className="inspector-header">
        {onSwitchToHistory ? (
          <div className="spatial-memory-drawer-tabs" role="tablist" aria-label={t('Память пространства')}>
            <button
              type="button"
              role="tab"
              aria-selected={true}
              className="spatial-memory-tab active"
            >
              <ListTree size={14} />
              <span>{t('Структура')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              className="spatial-memory-tab"
              onClick={onSwitchToHistory}
              title={t('Переключить на Историю действий и снимков версий (⌥H)')}
            >
              <History size={14} />
              <span>{t('История')}</span>
            </button>
          </div>
        ) : (
          <span style={{ fontSize: 13.5, fontWeight: 700 }}>{t('Структура и поиск')}</span>
        )}
        <button type="button" className="icon-btn" onClick={onClose} title={t('Закрыть панель')}>
          <X size={16} />
        </button>
      </div>

      <div style={{ padding: '10px 12px 6px' }}>
        <div className="search-input-wrap" style={{ maxWidth: '100%' }}>
          <Search size={14} />
          <input
            type="search"
            className="search-input"
            style={{ height: 34, fontSize: 13 }}
            placeholder={t('Найти узел или заметку…')}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div
          className="outline-fold-bar"
          style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 7, flexWrap: 'wrap' }}
        >
          <button
            type="button"
            className="popup-chip"
            style={{ fontSize: 11, padding: '2px 7px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
            title={t('Свернуть дерево до 1-го уровня (⌥1)')}
            onClick={() => editor.collapseToLevel(1)}
          >
            <ChevronsDownUp size={12} /> {t('Ур. 1')}
          </button>
          <button
            type="button"
            className="popup-chip"
            style={{ fontSize: 11, padding: '2px 7px' }}
            title={t('Свернуть дерево до 2-го уровня (⌥2)')}
            onClick={() => editor.collapseToLevel(2)}
          >
            {t('Ур. 2')}
          </button>
          <button
            type="button"
            className="popup-chip"
            style={{ fontSize: 11, padding: '2px 7px' }}
            title={t('Свернуть дерево до 3-го уровня (⌥3)')}
            onClick={() => editor.collapseToLevel(3)}
          >
            {t('Ур. 3')}
          </button>
          <button
            type="button"
            className="popup-chip"
            style={{ fontSize: 11, padding: '2px 7px', marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}
            title={t('Развернуть все свёрнутые ветви (⌥0)')}
            onClick={() => editor.expandAll()}
          >
            <ChevronsUpDown size={12} /> {t('Все')}
          </button>
        </div>

        {filterChips.length > 0 && (
          <div
            className="outline-filter-chips"
            style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 8 }}
          >
            <button
              type="button"
              className={`popup-chip ${activeChip === null ? 'active' : ''}`}
              style={{ fontSize: 11, padding: '2px 8px' }}
              onClick={() => setActiveFilterId(null)}
            >
              {t('Все')}
            </button>
            {filterChips.map((chip) => {
              const isAct = activeChip?.id === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  className={`popup-chip ${isAct ? 'active' : ''}`}
                  style={{
                    fontSize: 11,
                    padding: '2px 8px',
                    borderColor: isAct && chip.activeColor ? chip.activeColor : undefined,
                  }}
                  onClick={() => setActiveFilterId(isAct ? null : chip.id)}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="outline-tree-scroll">
        {doc.rootIds.map((rid) => renderTreeItem(rid, 0))}

        {freeRootIds.length > 0 && (
          <div
            data-testid="outline-free-nodes-section"
            style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}
          >
            <div
              style={{
                padding: '4px 12px 6px',
                fontSize: 11,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: 'var(--text-secondary)',
              }}
            >
              {format('Свободные узлы ({count})', { count: freeRootIds.length })}
            </div>
            {freeRootIds.map((fid) => renderTreeItem(fid, 0))}
          </div>
        )}

        {filteredRelationships.length > 0 && (
          <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
            <div
              style={{
                padding: '4px 12px 6px',
                fontSize: 11,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: 'var(--text-secondary)',
              }}
            >
              {format('Соединительные линии ({count})', { count: filteredRelationships.length })}
            </div>
            {filteredRelationships.map((rel) => {
              const endpoints = relationshipEndpointsLabel(doc, rel);
              const isRelSelected = selectedRelSet.has(rel.id);
              const titleText = rel.label
                ? `${rel.attachments?.icons?.join('') ?? ''} ${rel.label}`.trim()
                : endpoints;
              return (
                <div
                  key={`outline-rel-${rel.id}`}
                  className={`outline-row ${isRelSelected ? 'selected' : ''}`}
                  style={{ paddingLeft: 14 }}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey) {
                      editor.selectRelationship(rel.id, true);
                      return;
                    }
                    const pane = getVisibleMapPaneSize();
                    editor.focusRelationshipInViewport(rel.id, pane.width, pane.height);
                  }}
                >
                  <span
                    className="outline-dot"
                    style={{ backgroundColor: rel.color || '#65a30d' }}
                  />
                  <span className="outline-label" title={endpoints}>
                    {titleText}
                  </span>
                  {rel.attachments?.notesHtml && <span title={t('Заметка связи')}>📝</span>}
                  {(rel.attachments?.attachedFiles?.length ?? 0) > 0 && (
                    <span title={t('Прикреплённые файлы')}>📎</span>
                  )}
                  {(rel.attachments?.links?.length ?? 0) > 0 && (
                    <span title={t('Ссылка связи')}>🔗</span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {matchingIds && matchingIds.size === 0 && filteredRelationships.length === 0 && (
          <div style={{ padding: 20, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
            {t('Совпадений не найдено')}
          </div>
        )}
      </div>
    </aside>
  );
};
