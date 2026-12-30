// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import { ArrowUpRight, Columns2, Plus, Sprout, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { getNodeContent, resolveContentDisplaySummary } from '../../core/model/content';
import { buildRootOriginLink } from '../../core/model/horizon';
import { useLanguage } from '../../core/model/interfaceLanguage';
import type { MapDocument, MapSummary } from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';
import { mapRepository } from '../../io/storage/mapRepository';

export interface ReferenceMapSplitRequest {
  sourceMapId: string;
  sourceMapTitle?: string;
  highlightNodeIds: string[];
  /** Режим отображения панели: корни пространства, портал подкарты или свободный двусторонний перенос */
  mode?: 'roots' | 'portal' | 'transfer';
  /** Название звезды целевой карты (для межзвёздных порталов) */
  workspaceName?: string;
  /** Цвет звезды целевой карты */
  workspaceColor?: string;
}

export interface RootsPopoverProps {
  editor: EditorController;
  availableMaps: MapSummary[];
  onNavigateToRootMap: (sourceMapId: string, focusNodeId?: string) => void;
  onOpenReferenceSplit: (req: ReferenceMapSplitRequest) => void;
  onClose: () => void;
}

export const RootsPopover: React.FC<RootsPopoverProps> = ({
  editor,
  availableMaps,
  onNavigateToRootMap,
  onOpenReferenceSplit,
  onClose,
}) => {
  const { t, format } = useLanguage();
  const doc = useStore(editor.store, (s) => s.doc);
  const rootOrigins = doc.meta.rootOrigins ?? [];

  const [graftOpen, setGraftOpen] = useState(rootOrigins.length === 0);
  const [selectedSourceMapId, setSelectedSourceMapId] = useState<string>('');
  const [loadedSourceDoc, setLoadedSourceDoc] = useState<MapDocument | null>(null);
  const [selectedSourceNodeIds, setSelectedSourceNodeIds] = useState<string[]>([]);
  const [graftContext, setGraftContext] = useState('');

  const otherMaps = useMemo(
    () => availableMaps.filter((m) => m.id !== doc.id),
    [availableMaps, doc.id],
  );

  const availableMapIds = useMemo(() => new Set(availableMaps.map((m) => m.id)), [availableMaps]);

  useEffect(() => {
    if (!selectedSourceMapId && otherMaps.length > 0) {
      setSelectedSourceMapId(otherMaps[0]!.id);
    }
  }, [otherMaps, selectedSourceMapId]);

  useEffect(() => {
    if (!graftOpen || !selectedSourceMapId) {
      setLoadedSourceDoc(null);
      setSelectedSourceNodeIds([]);
      return;
    }
    let cancelled = false;
    void mapRepository.loadMapWithAssets(selectedSourceMapId).then((res) => {
      if (cancelled) return;
      if (res?.document) {
        setLoadedSourceDoc(res.document);
        const firstRoot = res.document.rootIds[0];
        setSelectedSourceNodeIds(firstRoot ? [firstRoot] : []);
      } else {
        setLoadedSourceDoc(null);
        setSelectedSourceNodeIds([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [graftOpen, selectedSourceMapId]);

  const candidateNodes = useMemo(() => {
    if (!loadedSourceDoc) return [];
    return Object.values(loadedSourceDoc.nodes)
      .map((node) => {
        const text =
          resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation)
            .replace(/\s+/g, ' ')
            .trim() || t('Узел');
        return {
          id: node.id,
          text,
          color: node.style.branchColor,
          isRoot: loadedSourceDoc.rootIds.includes(node.id),
        };
      })
      .slice(0, 48);
  }, [loadedSourceDoc]);

  const handleConfirmGraft = () => {
    if (!loadedSourceDoc) return;
    const link = buildRootOriginLink({
      sourceDoc: loadedSourceDoc,
      sourceNodeIds: selectedSourceNodeIds,
      contextSurface: graftContext.trim() || undefined,
    });
    editor.upsertRootOriginLink(link);
    setGraftOpen(false);
    setGraftContext('');
  };

  return (
    <aside
      className="floating-panel horizon-roots-popover"
      aria-label={t('Питающие корни пространства')}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <header className="horizon-sheet-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Sprout size={15} style={{ color: '#10b981' }} />
          <span style={{ fontSize: 13, fontWeight: 700 }}>
            {format('Корни пространства ({count})', { count: rootOrigins.length })}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn"
          style={{ height: 26, minWidth: 26, padding: '0 5px' }}
          onClick={onClose}
          title={t('Закрыть')}
          aria-label={t('Закрыть поповер корней')}
        >
          <X size={14} />
        </button>
      </header>

      <div className="horizon-sheet-body" style={{ maxHeight: 420 }}>
        {rootOrigins.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '6px 2px 10px' }}>
            {t('У этой карты пока нет привитых корней из других интеллектуальных пространств.')}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
            {rootOrigins.map((origin) => {
              const isLocalAvailable = availableMapIds.has(origin.sourceMapId);
              const liveTitle =
                availableMaps.find((m) => m.id === origin.sourceMapId)?.title ??
                origin.sourceMapTitle;

              return (
                <div key={origin.id} className="horizon-card">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                    }}
                  >
                    <div style={{ fontSize: 12.5, fontWeight: 700, minWidth: 0 }}>
                      {liveTitle}
                    </div>
                    {origin.contextSurface && (
                      <span className="badge" style={{ flexShrink: 0 }}>
                        {origin.contextSurface}
                      </span>
                    )}
                  </div>

                  {origin.rootNodes.length > 0 && (
                    <div className="horizon-root-tags" style={{ marginTop: 6 }}>
                      {origin.rootNodes.map((rn) => (
                        <span key={rn.sourceNodeId} className="horizon-root-tag is-readonly">
                          <span
                            className="horizon-root-dot"
                            style={{ background: rn.branchColor ?? '#10b981' }}
                          />
                          <span className="horizon-root-tag-text">{rn.snapshotText}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="horizon-card-actions" style={{ marginTop: 7 }}>
                    {isLocalAvailable ? (
                      <>
                        <button
                          type="button"
                          className="popup-chip"
                          style={{ fontSize: 11 }}
                          onClick={() => {
                            onClose();
                            onNavigateToRootMap(
                              origin.sourceMapId,
                              origin.rootNodes[0]?.sourceNodeId,
                            );
                          }}
                        >
                          <span>{t('Перейти к корням')}</span>
                          <ArrowUpRight size={11} />
                        </button>
                        <button
                          type="button"
                          className="popup-chip active"
                          style={{ fontSize: 11 }}
                          onClick={() => {
                            onClose();
                            onOpenReferenceSplit({
                              sourceMapId: origin.sourceMapId,
                              sourceMapTitle: liveTitle,
                              highlightNodeIds: origin.rootNodes.map((r) => r.sourceNodeId),
                            });
                          }}
                        >
                          <Columns2 size={11} />
                          <span>{t('Справа в Split-Screen')}</span>
                        </button>
                      </>
                    ) : (
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {t('Слепок корней сохранён автономно в .omx')}
                      </span>
                    )}

                    <button
                      type="button"
                      className="icon-btn"
                      style={{ marginLeft: 'auto', height: 24, minWidth: 24, padding: '0 4px' }}
                      title={t('Отсоединить корень')}
                      onClick={() => editor.removeRootOriginLink(origin.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {otherMaps.length > 0 && (
          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
            {!graftOpen ? (
              <button
                type="button"
                className="btn"
                style={{ width: '100%', height: 30, fontSize: 12 }}
                onClick={() => setGraftOpen(true)}
              >
                <Plus size={13} />
                <span>{t('Привить корни из другой карты…')}</span>
              </button>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="horizon-field-label" style={{ margin: 0 }}>
                  {t('Карта-источник знаний')}
                </div>
                <select
                  aria-label={t('Карта-источник корней')}
                  className="horizon-input"
                  value={selectedSourceMapId}
                  onChange={(e) => setSelectedSourceMapId(e.target.value)}
                >
                  {otherMaps.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  className="horizon-input"
                  placeholder={t('Линза контекста (необязательно)…')}
                  value={graftContext}
                  onChange={(e) => setGraftContext(e.target.value)}
                />

                {candidateNodes.length > 0 && (
                  <div
                    style={{
                      maxHeight: 132,
                      overflowY: 'auto',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 8,
                      padding: 6,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 3,
                    }}
                  >
                    {candidateNodes.map((cn) => {
                      const checked = selectedSourceNodeIds.includes(cn.id);
                      return (
                        <label
                          key={cn.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 11.5,
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedSourceNodeIds((prev) =>
                                checked ? prev.filter((id) => id !== cn.id) : [...prev, cn.id],
                              )
                            }
                          />
                          <span
                            className="horizon-root-dot"
                            style={{ background: cn.color }}
                          />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {cn.isRoot ? `★ ${cn.text}` : cn.text}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1, height: 30, fontSize: 12 }}
                    disabled={!loadedSourceDoc}
                    onClick={handleConfirmGraft}
                  >
                    {t('Привить корень')}
                  </button>
                  {rootOrigins.length > 0 && (
                    <button
                      type="button"
                      className="btn"
                      style={{ height: 30, fontSize: 12 }}
                      onClick={() => setGraftOpen(false)}
                    >
                      {t('Отмена')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
