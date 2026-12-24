// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import {
  ArrowDown,
  ArrowUp,
  Compass,
  Crosshair,
  Download,
  FileText,
  GitFork,
  MousePointerClick,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  compileNarrativeThreadBlocks,
  getValidNarrativeThreads,
  renderNarrativeThreadToMarkdown,
} from '../../core/model/narrativeThreads';
import type { DocumentSourceAnchor } from '../../core/model/types';
import {
  setHorizonSpotlightNodeIds,
  useAllowedSystemOneProviders,
} from '../../core/plugins/registry';
import { useAppSettings } from '../../core/store/appSettingsStore';
import { type EditorController, getVisibleMapPaneSize } from '../../core/store/editorStore';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import { useLanguage } from '../../core/model/interfaceLanguage';

export interface NarrativeThreadSplitPaneProps {
  editor: EditorController;
  widthPercent: number;
  isDark: boolean;
  onStartPresentation: () => void;
  onOpenSourceAnchor?: (anchor: DocumentSourceAnchor) => void;
  onOpenLinkedMap?: (mapId: string) => void;
  onClose: () => void;
}

export const NarrativeThreadSplitPane: React.FC<NarrativeThreadSplitPaneProps> = ({
  editor,
  widthPercent,
  isDark,
  onStartPresentation,
  onOpenSourceAnchor,
  onOpenLinkedMap,
  onClose,
}) => {
  const { t, format } = useLanguage();
  const doc = useStore(editor.store, (s) => s.doc);
  const strokePicking = useStore(editor.store, (s) => s.narrativeStrokePicking);
  const appSettings = useAppSettings();
  const systemOneProviders = useAllowedSystemOneProviders(doc);

  const threads = useMemo(() => getValidNarrativeThreads(doc), [doc]);
  const activeThread = useMemo(() => {
    const activeId = doc.meta.activeNarrativeThreadId;
    return threads.find((t) => t.id === activeId) ?? threads[0] ?? null;
  }, [threads, doc.meta.activeNarrativeThreadId]);

  const blocks = useMemo(
    () => (activeThread ? compileNarrativeThreadBlocks(doc, activeThread) : []),
    [doc, activeThread],
  );

  const [gluingBusy, setGluingBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      setHorizonSpotlightNodeIds(null);
    };
  }, []);

  const handleGlueWithSystemOne = async () => {
    if (!activeThread || blocks.length < 2) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setGluingBusy(true);
    setStatusMessage(null);
    try {
      const provider = systemOneProviders.find((p) => Boolean(p.glueNarrativeThread));
      let transitions: Record<string, string> = {};
      if (provider?.glueNarrativeThread) {
        transitions = await provider.glueNarrativeThread({
          doc,
          threadTitle: activeThread.title,
          stations: blocks.map((b) => ({
            nodeId: b.nodeId,
            headline: b.headline,
            ...(b.incomingConnector ? { relationFromPrev: b.incomingConnector } : {}),
          })),
          language: appSettings.aiResponseLanguage,
          signal: ctrl.signal,
        });
      } else {
        // Детерминированная бессубъектная склейка для air-gapped / офлайна
        for (let i = 1; i < blocks.length; i++) {
          const b = blocks[i]!;
          transitions[b.nodeId] =
            b.incomingConnector ??
            (i === blocks.length - 1
              ? t('В итоге приходим к ключевому решению:')
              : t('Следующий шаг рассуждения:'));
        }
      }
      if (ctrl.signal.aborted) return;
      if (Object.keys(transitions).length > 0) {
        editor.setNarrativeTransitions(activeThread.id, transitions);
        setStatusMessage(
          format('Обновлены переходы станций ({count})', {
            count: Object.keys(transitions).length,
          }),
        );
      }
    } catch {
      if (!ctrl.signal.aborted) {
        setStatusMessage(t('Использованы базовые логические связки карты'));
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setGluingBusy(false);
      }
    }
  };

  const handleExportMarkdown = () => {
    if (!activeThread) return;
    const md = renderNarrativeThreadToMarkdown(doc, activeThread);
    const safeName =
      activeThread.title
        .replace(/[^\p{L}\p{N}_-]+/gu, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48) || 'narrative_thread';
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    triggerFileDownload(blob, `${safeName}.md`);
    setStatusMessage(t('Маршрут экспортирован в чистовой .md'));
  };

  const handleShowInGarden = (nodeId: string) => {
    editor.selectNode(nodeId);
    const pane = getVisibleMapPaneSize();
    editor.focusNodeInViewport(nodeId, pane.width, pane.height, 1.18);
    setHorizonSpotlightNodeIds([nodeId]);
  };

  return (
    <aside
      data-testid="narrative-thread-split-pane"
      className="file-preview-split-pane"
      style={{
        width: `${widthPercent}%`,
        minWidth: 320,
        maxWidth: '72%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        background: isDark ? '#0f172a' : '#ffffff',
        borderLeft: '1px solid var(--border-subtle)',
      }}
    >
      {/* Шапка Split-Screen маршрута рассказа */}
      <div
        style={{
          padding: '10px 12px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 13 }}>
          <FileText size={15} color="#0284c7" />
          <span>{t('Маршрут рассказа')}</span>
          <span className="badge" style={{ fontSize: 10.5 }}>
            {t('Анти-Word')}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {activeThread && blocks.length > 0 && (
            <>
              <button
                type="button"
                className="btn"
                style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                data-testid="narrative-start-f5-btn"
                title={t('Запустить режиссёрский облёт F5 со Spotlight по станциям маршрута')}
                onClick={onStartPresentation}
              >
                <Play size={12} />
                <span>F5</span>
              </button>
              <button
                type="button"
                className="btn"
                style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                data-testid="narrative-export-md-btn"
                title={t('Экспортировать связный рассказ со сносками опор и альтернативами в .md')}
                onClick={handleExportMarkdown}
              >
                <Download size={12} />
                <span>.md</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="icon-btn"
            style={{ height: 26, minWidth: 26, padding: 0 }}
            title={t('Закрыть панель маршрута рассказа')}
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Панель выбора и сборки именованных нитей */}
      <div
        style={{
          padding: '8px 12px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
        }}
      >
        {threads.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <select
              aria-label={t('Активный маршрут рассказа')}
              data-testid="narrative-thread-select"
              className="text-input"
              style={{ flex: 1, height: 29, fontSize: 12 }}
              value={activeThread?.id ?? ''}
              onChange={(e) => editor.setActiveNarrativeThread(e.target.value || null)}
            >
              {threads.map((th) => (
                <option key={th.id} value={th.id}>
                  {format('{title} ({count} ст.)', {
                    title: th.title,
                    count: th.stationNodeIds.length,
                  })}
                </option>
              ))}
            </select>

            {activeThread && (
              <button
                type="button"
                className="icon-btn"
                style={{ height: 28, minWidth: 28, padding: 0 }}
                title={t('Удалить текущий маршрут (узлы сада не затрагиваются)')}
                onClick={() => editor.deleteNarrativeThread(activeThread.id)}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        )}

        {activeThread && (
          <input
            type="text"
            aria-label={t('Название маршрута')}
            className="text-input"
            style={{ height: 28, fontSize: 12, fontWeight: 600 }}
            value={activeThread.title}
            onChange={(e) => editor.renameNarrativeThread(activeThread.id, e.target.value)}
          />
        )}

        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <button
            type="button"
            data-testid="narrative-stroke-pick-btn"
            className={`popup-chip ${strokePicking ? 'active' : ''}`}
            style={{ fontSize: 11 }}
            onClick={() => {
              if (!activeThread) {
                editor.createNarrativeThread({ title: t('Маршрут росчерком') });
              }
              editor.setNarrativeStrokePicking(!strokePicking);
            }}
          >
            <MousePointerClick size={11} />
            <span>{strokePicking ? t('Готово (1→2→3)') : t('Росчерком 1→2→3')}</span>
          </button>

          <button
            type="button"
            data-testid="narrative-build-chronology-btn"
            className="popup-chip"
            style={{ fontSize: 11 }}
            title={t('Собрать нить по реальной хронологии рождения мыслей (streamOrigin.seq)')}
            onClick={() => editor.createChronologicalNarrativeThread()}
          >
            <Plus size={11} />
            <span>{t('По ходу мысли')}</span>
          </button>

          <button
            type="button"
            data-testid="narrative-build-horizon-btn"
            className="popup-chip"
            style={{ fontSize: 11 }}
            title={t('Собрать доказательный маршрут от корней к активной ✧ Цели Горизонта')}
            onClick={() => editor.createHorizonGoalNarrativeThread()}
          >
            <Compass size={11} />
            <span>{t('От ✧ Цели')}</span>
          </button>

          {activeThread && blocks.length >= 2 && (
            <button
              type="button"
              data-testid="narrative-glue-system1-btn"
              className="popup-chip"
              style={{ fontSize: 11 }}
              disabled={gluingBusy}
              title={t('Бессубъектно склеить переходы между станциями через System 1 AI')}
              onClick={() => void handleGlueWithSystemOne()}
            >
              <Sparkles size={11} />
              <span>{gluingBusy ? t('Склейка…') : t('Склеить переходы')}</span>
            </button>
          )}
        </div>

        {statusMessage && (
          <div style={{ fontSize: 11, color: '#059669' }}>{statusMessage}</div>
        )}
      </div>

      {/* Тело связного рассказа: каждый блок двусторонне сцеплен со станцией карты */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {!activeThread || blocks.length === 0 ? (
          <div
            style={{
              padding: '24px 14px',
              textAlign: 'center',
              fontSize: 12,
              color: 'var(--text-muted)',
              lineHeight: 1.5,
            }}
          >
            {t(
              'Выберите «По ходу мысли», «От ✧ Цели» или включите «Росчерком 1→2→3» и прокликайте узлы на холсте слева. Каждый абзац останется живой частью Сада без отчуждённой копии.',
            )}
          </div>
        ) : (
          blocks.map((block, idx) => (
            <div
              key={block.nodeId}
              data-testid={`narrative-station-card-${block.nodeId}`}
              onMouseEnter={() => setHorizonSpotlightNodeIds([block.nodeId])}
              onMouseLeave={() => setHorizonSpotlightNodeIds(null)}
              style={{
                padding: '10px 11px',
                borderRadius: 10,
                border: '1px solid var(--border-subtle)',
                background: isDark ? 'rgba(30, 41, 59, 0.55)' : '#f8fafc',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              {block.incomingConnector && (
                <div
                  data-testid={`narrative-connector-${block.nodeId}`}
                  style={{
                    fontSize: 11,
                    fontStyle: 'italic',
                    color: 'var(--text-muted)',
                  }}
                >
                  ↳ {block.incomingConnector}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    width: 21,
                    height: 21,
                    borderRadius: '50%',
                    background: '#0284c7',
                    color: '#ffffff',
                    fontSize: 11,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {block.stationIndex}
                </span>

                {/* Двусторонняя правка тезиса: напрямую обновляет узел в Саду! */}
                <input
                  type="text"
                  data-testid={`narrative-station-input-${block.nodeId}`}
                  className="text-input"
                  style={{
                    flex: 1,
                    height: 29,
                    fontSize: 12.5,
                    fontWeight: 650,
                  }}
                  value={doc.nodes[block.nodeId]?.text ?? ''}
                  onChange={(e) => editor.updateNodeText(block.nodeId, e.target.value)}
                />
              </div>

              {block.linkedSubmap && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                  <span style={{ color: '#0284c7' }}>
                    🗺️ {t('Глава в подкарте:')} <strong>{block.linkedSubmap.title}</strong>
                  </span>
                  {onOpenLinkedMap && (
                    <button
                      type="button"
                      className="popup-chip"
                      style={{ fontSize: 10.5, padding: '1px 6px' }}
                      onClick={() => onOpenLinkedMap(block.linkedSubmap!.mapId)}
                    >
                      {t('Открыть главу')}
                    </button>
                  )}
                </div>
              )}

              {block.grounding && (
                <div
                  style={{
                    fontSize: 11,
                    padding: '4px 7px',
                    borderRadius: 6,
                    background:
                      block.grounding.status === 'pillar'
                        ? 'rgba(16, 185, 129, 0.12)'
                        : 'rgba(245, 158, 11, 0.12)',
                    color: block.grounding.status === 'pillar' ? '#059669' : '#b45309',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <ShieldCheck size={12} />
                    <span>{block.grounding.label}</span>
                  </span>
                  {block.grounding.sourceAnchor && onOpenSourceAnchor && (
                    <button
                      type="button"
                      className="popup-chip"
                      style={{ fontSize: 10.5, padding: '1px 6px' }}
                      onClick={() => onOpenSourceAnchor(block.grounding!.sourceAnchor!)}
                    >
                      {t('📄 К источнику')}
                    </button>
                  )}
                </div>
              )}

              {block.rejectedAlternatives.map((alt) => (
                <div
                  key={`${block.nodeId}-alt-${alt.variantLabel}`}
                  style={{
                    fontSize: 11,
                    padding: '4px 7px',
                    borderRadius: 6,
                    background: 'rgba(124, 58, 237, 0.09)',
                    color: isDark ? '#c4b5fd' : '#6d28d9',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <GitFork size={11} style={{ flexShrink: 0 }} />
                  <span>
                    {format('Отвергнутая альтернатива «{label}»: {summary}', {
                      label: alt.variantLabel,
                      summary: alt.summary,
                    })}
                  </span>
                </div>
              ))}

              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                <button
                  type="button"
                  data-testid={`narrative-show-in-garden-${block.nodeId}`}
                  className="popup-chip"
                  style={{ fontSize: 10.5 }}
                  onClick={() => handleShowInGarden(block.nodeId)}
                >
                  <Crosshair size={11} />
                  <span>{t('⤢ Показать в саду')}</span>
                </button>

                <div style={{ marginLeft: 'auto', display: 'flex', gap: 2 }}>
                  <button
                    type="button"
                    data-testid={`narrative-move-up-${block.nodeId}`}
                    className="icon-btn"
                    style={{ height: 22, minWidth: 22, padding: 0 }}
                    disabled={idx === 0}
                    title={t('Поднять станцию выше (мгновенно перешивает порядок нити на холсте)')}
                    onClick={() =>
                      editor.reorderNarrativeStations(activeThread.id, idx, idx - 1)
                    }
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    data-testid={`narrative-move-down-${block.nodeId}`}
                    className="icon-btn"
                    style={{ height: 22, minWidth: 22, padding: 0 }}
                    disabled={idx === blocks.length - 1}
                    title={t('Опустить станцию ниже')}
                    onClick={() =>
                      editor.reorderNarrativeStations(activeThread.id, idx, idx + 1)
                    }
                  >
                    <ArrowDown size={12} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ height: 22, minWidth: 22, padding: 0 }}
                    title={t('Убрать станцию из маршрута (сам узел остаётся в саду)')}
                    onClick={() =>
                      editor.toggleNarrativeStation(activeThread.id, block.nodeId)
                    }
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
};
