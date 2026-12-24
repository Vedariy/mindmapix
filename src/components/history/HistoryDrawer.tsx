import { useStore } from '@tanstack/react-store';
import {
  BookmarkPlus,
  Check,
  Clock,
  CopyPlus,
  Edit3,
  History,
  ListTree,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatMessage, getLocaleTag, useLanguage } from '../../core/model/interfaceLanguage';
import type { MapSnapshot } from '../../core/model/types';
import {
  type EditorController,
  computeDocumentDiffSummary,
} from '../../core/store/editorStore';
import { mapRepository } from '../../io/storage/mapRepository';

interface HistoryDrawerProps {
  editor: EditorController;
  onClose: () => void;
  onSwitchToOutline?: () => void;
  onForkSnapshotAsMap?: (snapshot: MapSnapshot) => Promise<void> | void;
  snapshotsRevision?: number;
}

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString(getLocaleTag(), {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatSnapshotDate(iso: string): string {
  try {
    const loc = getLocaleTag();
    const d = new Date(iso);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const time = d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
    if (sameDay) {
      return formatMessage('Сегодня, {time}', { time });
    }
    return d.toLocaleString(loc, {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const HistoryDrawer: React.FC<HistoryDrawerProps> = ({
  editor,
  onClose,
  onSwitchToOutline,
  onForkSnapshotAsMap,
  snapshotsRevision = 0,
}) => {
  const { t, format } = useLanguage();
  const doc = useStore(editor.store, (s) => s.doc);
  const past = useStore(editor.store, (s) => s.past);
  const future = useStore(editor.store, (s) => s.future);
  const collabActive = useStore(editor.store, (s) => s.collabActive);
  const canUndo = useStore(editor.store, (s) =>
    s.collabActive ? s.collabCanUndo : s.past.length > 0,
  );
  const canRedo = useStore(editor.store, (s) =>
    s.collabActive ? s.collabCanRedo : s.future.length > 0,
  );

  const [activeTab, setActiveTab] = useState<'timeline' | 'snapshots'>('timeline');
  const [snapshots, setSnapshots] = useState<MapSnapshot[]>([]);
  const [loadingSnapshots, setLoadingSnapshots] = useState(true);
  const [newLabel, setNewLabel] = useState('');
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const renameDraftRef = useRef('');
  const renameHandledRef = useRef(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadSnapshots = useCallback(async () => {
    setLoadingSnapshots(true);
    try {
      const list = await mapRepository.listSnapshots(doc.id);
      setSnapshots(list);
    } finally {
      setLoadingSnapshots(false);
    }
  }, [doc.id]);

  useEffect(() => {
    void loadSnapshots();
  }, [loadSnapshots, snapshotsRevision]);

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((cur) => (cur === msg ? null : cur));
    }, 2400);
  }, []);

  const handleSaveManualSnapshot = async () => {
    if (savingSnapshot) return;
    setSavingSnapshot(true);
    try {
      const currentDoc = editor.store.state.doc;
      const saved = await mapRepository.saveSnapshot(currentDoc, {
        label: newLabel.trim() || undefined,
        kind: 'manual',
      });
      setNewLabel('');
      setSnapshots((prev) => [saved, ...prev]);
      setActiveTab('snapshots');
      flashStatus(format('Снимок «{label}» сохранён', { label: saved.label }));
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleRestoreSnapshot = async (snapshot: MapSnapshot) => {
    const currentDoc = editor.store.state.doc;
    const latestSnap = snapshots[0];
    const alreadySaved =
      latestSnap && computeDocumentDiffSummary(currentDoc, latestSnap.document).identical;

    // Перед откатом сохраняем страховочный автоснимок текущего состояния, чтобы ничего не пропало
    if (!alreadySaved) {
      const safety = await mapRepository.saveSnapshot(currentDoc, {
        label: t('Перед восстановлением версии'),
        kind: 'auto',
      });
      setSnapshots((prev) => [safety, ...prev]);
    }

    editor.restoreDocumentSnapshot(snapshot.document, snapshot.label);
    flashStatus(format('Восстановлено: «{label}» (можно отменить ⌘Z)', { label: snapshot.label }));
  };

  const handleCommitRename = async (snapshotId: string, draftValue?: string) => {
    const cleaned = (draftValue ?? renameDraftRef.current).trim();
    setRenamingId(null);
    if (!cleaned) return;
    const updated = await mapRepository.renameSnapshot(snapshotId, cleaned);
    if (updated) {
      setSnapshots((prev) => prev.map((s) => (s.id === snapshotId ? updated : s)));
    }
  };

  const handleDeleteSnapshot = async (snapshotId: string) => {
    await mapRepository.deleteSnapshot(snapshotId);
    setSnapshots((prev) => prev.filter((s) => s.id !== snapshotId));
  };

  const handleClearAutoSnapshots = async () => {
    await mapRepository.clearAutoSnapshots(doc.id);
    setSnapshots((prev) => prev.filter((s) => s.kind !== 'auto'));
    flashStatus(t('Автоснимки очищены'));
  };

  const timelineItems = useMemo(() => {
    const items: Array<{
      index: number;
      id: string;
      label: string;
      timestamp?: string;
      status: 'past' | 'current' | 'future';
    }> = [
      {
        index: 0,
        id: 'initial-state',
        label: t('Исходное состояние карты'),
        status: past.length === 0 ? 'current' : 'past',
      },
    ];

    past.forEach((entry, idx) => {
      const stepIndex = idx + 1;
      items.push({
        index: stepIndex,
        id: entry.id,
        label: entry.label,
        timestamp: entry.timestamp,
        status: stepIndex === past.length ? 'current' : 'past',
      });
    });

    future.forEach((entry, idx) => {
      const stepIndex = past.length + idx + 1;
      items.push({
        index: stepIndex,
        id: entry.id,
        label: entry.label,
        timestamp: entry.timestamp,
        status: 'future',
      });
    });

    // Показываем свежие шаги сверху вниз, чтобы актуальная точка всегда была на виду
    return items.reverse();
  }, [past, future]);

  const autoSnapshotsCount = useMemo(
    () => snapshots.filter((s) => s.kind === 'auto').length,
    [snapshots],
  );

  return (
    <aside className="floating-panel outline-drawer history-drawer" aria-label={t('История изменений и снимки версий')}>
      <div className="inspector-header">
        {onSwitchToOutline ? (
          <div className="spatial-memory-drawer-tabs" role="tablist" aria-label={t('Память пространства')}>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              className="spatial-memory-tab"
              onClick={onSwitchToOutline}
              title={t('Переключить на Структуру карты и поиск (⌘K)')}
            >
              <ListTree size={14} />
              <span>{t('Структура')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={true}
              className="spatial-memory-tab active"
            >
              <History size={14} />
              <span>{t('История')}</span>
            </button>
          </div>
        ) : (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 700 }}>
            <History size={15} />
            {t('История')}
          </span>
        )}
        <button type="button" className="icon-btn" onClick={onClose} title={t('Закрыть панель истории (⌥H)')}>
          <X size={16} />
        </button>
      </div>

      {/* Быстрое сохранение именованного снимка версии */}
      <div className="history-capture-bar">
        <input
          type="text"
          className="text-input history-label-input"
          placeholder={t('Название снимка версии…')}
          aria-label={t('Название снимка версии')}
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleSaveManualSnapshot();
            }
          }}
        />
        <button
          type="button"
          className="btn btn-primary history-save-btn"
          disabled={savingSnapshot}
          onClick={() => void handleSaveManualSnapshot()}
          title={t('Сохранить снимок текущей версии карты в локальную историю браузера')}
        >
          <BookmarkPlus size={14} />
          <span>{t('Снимок')}</span>
        </button>
      </div>

      {statusMessage && (
        <div className="history-status-toast" role="status">
          <Check size={13} />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Вкладки: Лента действий сессии / Сохранённые снимки версий */}
      <div className="history-tabs" role="tablist" aria-label={t('Разделы истории')}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'timeline'}
          className={`history-tab-btn ${activeTab === 'timeline' ? 'active' : ''}`}
          onClick={() => setActiveTab('timeline')}
        >
          <span>{t('Действия')}</span>
          <span className="history-tab-count">{past.length + future.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'snapshots'}
          className={`history-tab-btn ${activeTab === 'snapshots' ? 'active' : ''}`}
          onClick={() => setActiveTab('snapshots')}
        >
          <span>{t('Снимки версий')}</span>
          <span className="history-tab-count">{snapshots.length}</span>
        </button>
      </div>

      {activeTab === 'timeline' ? (
        <div className="history-body">
          <div className="history-timeline-controls">
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className="btn"
                style={{ height: 27, padding: '0 8px', fontSize: 11.5 }}
                disabled={!canUndo}
                onClick={() => editor.undo()}
                title={t('Шаг назад (Cmd/Ctrl + Z)')}
              >
                <Undo2 size={13} /> {t('Назад')}
              </button>
              <button
                type="button"
                className="btn"
                style={{ height: 27, padding: '0 8px', fontSize: 11.5 }}
                disabled={!canRedo}
                onClick={() => editor.redo()}
                title={t('Шаг вперёд (Cmd/Ctrl + Shift + Z)')}
              >
                <Redo2 size={13} /> {t('Вперёд')}
              </button>
            </div>
            <span className="history-step-counter">
              {format('Шаг {current} / {total}', { current: past.length, total: past.length + future.length })}
            </span>
          </div>

          {collabActive ? (
            <div className="history-empty-note">
              {t('В активной сессии Live P2P отмена/повтор управляются персонально через Yjs (кнопки «Назад» / «Вперёд» выше). Для именованных контрольных точек используйте вкладку «Снимки версий».')}
            </div>
          ) : (
            <div className="history-timeline-list" role="list" aria-label={t('Лента действий сессии')}>
              {timelineItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="listitem"
                  data-history-step={item.index}
                  data-history-status={item.status}
                  className={`history-step-row is-${item.status}`}
                  onClick={() => editor.jumpToHistoryIndex(item.index)}
                  title={
                    item.status === 'current'
                      ? t('Текущее состояние карты')
                      : format('Перейти к шагу #{index}: {label}', { index: item.index, label: item.label })
                  }
                >
                  <span className="history-step-dot" aria-hidden="true" />
                  <span className="history-step-main">
                    <span className="history-step-label">{item.label}</span>
                    <span className="history-step-meta">
                      {item.index === 0 ? t('Старт сессии') : format('Шаг #{index}', { index: item.index })}
                      {item.timestamp ? ` · ${formatTimeShort(item.timestamp)}` : ''}
                    </span>
                  </span>
                  {item.status === 'current' && (
                    <span className="history-current-pill">{t('Сейчас')}</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="history-body">
          {autoSnapshotsCount >= 3 && (
            <div className="history-snapshots-toolbar">
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {t('Хранятся локально в IndexedDB')}
              </span>
              <button
                type="button"
                className="popup-chip"
                style={{ fontSize: 11, padding: '2px 7px' }}
                onClick={() => void handleClearAutoSnapshots()}
                title={t('Удалить только автоматические снимки (именные сохранятся)')}
              >
                {format('Очистить авто ({count})', { count: autoSnapshotsCount })}
              </button>
            </div>
          )}

          {loadingSnapshots ? (
            <div className="history-empty-note">{t('Загрузка снимков версий…')}</div>
          ) : snapshots.length === 0 ? (
            <div className="history-empty-note">
              <strong>{t('Пока нет сохранённых снимков.')}</strong>
              <p style={{ margin: '6px 0 0' }}>
                {t('Нажмите «Снимок» выше, чтобы зафиксировать контрольную точку, или продолжайте редактировать — автоснимки создаются периодически автоматически.')}
              </p>
            </div>
          ) : (
            <div className="history-snapshots-list" role="list" aria-label={t('Сохранённые снимки версий')}>
              {snapshots.map((snap) => {
                const diff = computeDocumentDiffSummary(doc, snap.document);
                const isRenaming = renamingId === snap.id;

                return (
                  <div
                    key={snap.id}
                    role="listitem"
                    data-snapshot-id={snap.id}
                    className={`history-snapshot-card ${diff.identical ? 'is-identical' : ''}`}
                  >
                    <div className="history-snapshot-top">
                      {snap.previewSvg && (
                        <div
                          className="history-snapshot-thumb"
                          // Локальный SVG-превью из собственного renderPreviewSvg
                          dangerouslySetInnerHTML={{ __html: snap.previewSvg }}
                        />
                      )}
                      <div className="history-snapshot-info">
                        {isRenaming ? (
                          <input
                            type="text"
                            className="text-input"
                            style={{ height: 26, fontSize: 12, padding: '2px 6px' }}
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => {
                              const val = e.target.value;
                              renameDraftRef.current = val;
                              setRenameDraft(val);
                            }}
                            onBlur={() => {
                              if (renameHandledRef.current) return;
                              renameHandledRef.current = true;
                              void handleCommitRename(snap.id, renameDraftRef.current);
                            }}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                renameHandledRef.current = true;
                                void handleCommitRename(snap.id, renameDraftRef.current);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                renameHandledRef.current = true;
                                setRenamingId(null);
                              }
                            }}
                          />
                        ) : (
                          <div className="history-snapshot-title-row">
                            <span className="history-snapshot-title" title={snap.label}>
                              {snap.label}
                            </span>
                            <span
                              className={`history-kind-badge is-${snap.kind}`}
                              title={
                                snap.kind === 'manual'
                                  ? t('Именной снимок (не удаляется автоматически)')
                                  : t('Автоматический снимок')
                              }
                            >
                              {snap.kind === 'manual' ? t('Именной') : t('Авто')}
                            </span>
                          </div>
                        )}

                        <div className="history-snapshot-meta">
                          <Clock size={11} />
                          <span>{formatSnapshotDate(snap.createdAt)}</span>
                          <span>·</span>
                          <span>{format('{nodes} узл.', { nodes: snap.nodeCount })}</span>
                        </div>

                        <div className="history-snapshot-diff">
                          {diff.identical ? (
                            <span className="history-diff-pill is-same">{t('Совпадает с текущей')}</span>
                          ) : (
                            <>
                              {diff.addedNodes > 0 && (
                                <span
                                  className="history-diff-pill is-added"
                                  title={t('На текущей карте больше узлов, чем в этом снимке')}
                                >
                                  {format('+{count} нов.', { count: diff.addedNodes })}
                                </span>
                              )}
                              {diff.removedNodes > 0 && (
                                <span
                                  className="history-diff-pill is-removed"
                                  title={t('Узлов, присутствовавших в снимке и удалённых на текущей карте')}
                                >
                                  {format('−{count} уд.', { count: diff.removedNodes })}
                                </span>
                              )}
                              {diff.modifiedNodes > 0 && (
                                <span
                                  className="history-diff-pill is-modified"
                                  title={t('Изменённых узлов относительно этого снимка')}
                                >
                                  {format('~{count} изм.', { count: diff.modifiedNodes })}
                                </span>
                              )}
                              {diff.addedNodes === 0 &&
                                diff.removedNodes === 0 &&
                                diff.modifiedNodes === 0 && (
                                  <span className="history-diff-pill is-modified">
                                    {t('Отличаются стиль / связи')}
                                  </span>
                                )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="history-snapshot-actions">
                      <button
                        type="button"
                        className="btn history-action-restore"
                        disabled={diff.identical}
                        onClick={() => void handleRestoreSnapshot(snap)}
                        title={t('Восстановить эту версию на холсте (запишется как 1 шаг Undo)')}
                      >
                        <RotateCcw size={12} />
                        <span>{t('Восстановить')}</span>
                      </button>

                      {onForkSnapshotAsMap && (
                        <button
                          type="button"
                          className="btn history-action-secondary"
                          onClick={() => void onForkSnapshotAsMap(snap)}
                          title={t('Открыть этот снимок как отдельную новую карту в текущем пространстве')}
                        >
                          <CopyPlus size={12} />
                          <span>{t('Копия')}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="icon-btn history-action-icon"
                        onClick={() => {
                          renameHandledRef.current = false;
                          renameDraftRef.current = snap.label;
                          setRenamingId(snap.id);
                          setRenameDraft(snap.label);
                        }}
                        title={t('Переименовать снимок (закрепит как именной)')}
                        aria-label={format('Переименовать снимок {label}', { label: snap.label })}
                      >
                        <Edit3 size={13} />
                      </button>

                      <button
                        type="button"
                        className="icon-btn history-action-icon"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => void handleDeleteSnapshot(snap.id)}
                        title={t('Удалить снимок')}
                        aria-label={format('Удалить снимок {label}', { label: snap.label })}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
