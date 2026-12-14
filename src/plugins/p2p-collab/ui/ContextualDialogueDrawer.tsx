// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import {
  ArrowUpRight,
  Check,
  Compass,
  FileText,
  MessageSquare,
  Pin,
  Send,
  Sliders,
  Sparkles,
  Sprout,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import type { CoThinkingAgentArchetype, MapDocument } from '../../../core/model/types';
import {
  resolveActiveEpistemicOptic,
  setHorizonSpotlightNodeIds,
  useAllowedCoThinkingProviders,
} from '../../../core/plugins/registry';
import { useAppSettings } from '../../../core/store/appSettingsStore';
import {
  openCoThinkingStudioModal,
  useCoThinkingStudioState,
} from '../../../core/store/coThinkingStudioStore';
import { documentTextCacheStore } from '../../../core/store/documentTextCache';
import type { EditorController } from '../../../core/store/editorStore';
import { getCollabSessionForEditor } from '../collabSession';
import {
  appendDialogueExcerptToNodeNotes,
  cancelContextualDialogueRequest,
  clearContextualDialogueThread,
  closeContextualDialogue,
  contextualDialogueStore,
  ensureMapDialogueThread,
  resolveEffectiveDialogueFocusIds,
  sendContextualDialogueMessage,
  setContextualDialogueDraft,
  setDialogueArchetype,
  setDialogueCustomArchetype,
  toggleDialogueFocusPin,
} from '../contextualDialogueStore';

const ARCHETYPE_OPTIONS: Array<{ id: CoThinkingAgentArchetype; label: string }> = [
  { id: 'optic-holder', label: 'Держатель Оптики' },
  { id: 'synthesizer', label: 'Синтезатор связей' },
  { id: 'source-scout', label: 'Скаут источников' },
  { id: 'horizon-projector', label: 'Проектор Горизонта' },
];

export interface ContextualDialogueDrawerProps {
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
}

export const ContextualDialogueDrawer: React.FC<ContextualDialogueDrawerProps> = ({
  doc,
  editor,
  isDark,
}) => {
  const settings = useAppSettings();
  const studio = useCoThinkingStudioState();
  const drawerOpen = useStore(contextualDialogueStore, (s) => s.drawerOpen);
  const draftInput = useStore(contextualDialogueStore, (s) => s.draftInput);
  const busy = useStore(contextualDialogueStore, (s) => s.busy);
  const error = useStore(contextualDialogueStore, (s) => s.error);
  const threadFromStore = useStore(
    contextualDialogueStore,
    (s) => s.threadsByMapId[doc.id],
  );
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const activeSplitDoc = useStore(
    documentTextCacheStore,
    (s) => s.activeSplitByMapId[doc.id] ?? null,
  );

  const allowedProviders = useAllowedCoThinkingProviders(
    doc,
    settings.preferredAiProviderId,
  );
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (drawerOpen) {
      ensureMapDialogueThread(doc.id);
      // Закрываем конкурирующие правые панели (Инспектор и Нарративный Split), чтобы шторка диалога не перекрывала их
      editor.setNarrativeSplitOpen(false);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('mindmapix:close-right-inspector'));
      }
    }
  }, [drawerOpen, doc.id, editor]);

  const thread =
    threadFromStore ?? {
      mapId: doc.id,
      pinnedFocusNodeIds: null,
      archetype: 'optic-holder' as const,
      messages: [],
    };

  useEffect(() => {
    if (drawerOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [drawerOpen, thread.messages.length, busy]);

  if (!drawerOpen || !settings.aiContextualChatEnabled) {
    return null;
  }

  if ((doc.settings.aiAccessPolicy ?? 'enabled') === 'air-gapped') {
    return null;
  }

  void selectedNodeId;
  void selectedNodeIds;
  const focusIds = resolveEffectiveDialogueFocusIds(doc, editor, thread);
  const primaryFocusId = focusIds[0] ?? doc.rootIds[0] ?? '';
  const primaryFocusText =
    (primaryFocusId && doc.nodes[primaryFocusId]?.text?.trim()) || doc.meta.title || 'Карта';
  const isPinned = Boolean(thread.pinnedFocusNodeIds && thread.pinnedFocusNodeIds.length > 0);
  const activeOptic = resolveActiveEpistemicOptic(doc);
  const activeProvider = allowedProviders[0];
  const collab = getCollabSessionForEditor(editor);

  const starterPrompts =
    focusIds.length >= 2
      ? [
          'В чём главное напряжение или связь между выбранными узлами?',
          'Как объединить эти ветви в более целостную модель?',
          'Какое звено упущено между ними?',
        ]
      : activeOptic?.starterPrompts && activeOptic.starterPrompts.length > 0
        ? activeOptic.starterPrompts
        : activeOptic
          ? [
              `Разбери эту ветвь через оптику ${activeOptic.shortLabel}`,
              'Какое неявное допущение или противоречие здесь скрыто?',
              'Какие 2–3 сильных следующих шага отсюда вырастают?',
            ]
          : [
              'Проверь слабые места и риски этой ветви',
              'Помоги глубже декомпозировать эту идею',
              'Какой неочевидный ракурс мы здесь упускаем?',
            ];

  const handleSubmit = () => {
    if (busy || !draftInput.trim()) return;
    void sendContextualDialogueMessage({
      editor,
      text: draftInput,
    });
  };

  return (
    <aside
      data-testid="contextual-dialogue-drawer"
      aria-label="Диалог у ветви"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        top: 58,
        right: 12,
        bottom: 14,
        width: 'min(364px, calc(100vw - 24px))',
        zIndex: 42,
        pointerEvents: 'auto',
        display: 'flex',
        flexDirection: 'column',
        borderRadius: 16,
        border: isDark
          ? '1px solid rgba(148, 163, 184, 0.24)'
          : '1px solid rgba(15, 23, 42, 0.12)',
        background: isDark
          ? 'rgba(15, 23, 42, 0.92)'
          : 'rgba(255, 255, 255, 0.96)',
        backdropFilter: 'blur(16px)',
        boxShadow: isDark
          ? '0 20px 44px rgba(0, 0, 0, 0.5)'
          : '0 16px 40px rgba(15, 23, 42, 0.15)',
        color: isDark ? '#e2e8f0' : '#0f172a',
        overflow: 'hidden',
      }}
    >
      {/* Шапка живого фокуса */}
      <header
        style={{
          padding: '10px 12px 9px',
          borderBottom: isDark
            ? '1px solid rgba(148, 163, 184, 0.16)'
            : '1px solid rgba(148, 163, 184, 0.2)',
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Sparkles size={15} color="#8b5cf6" />
          <span style={{ fontWeight: 700, fontSize: 13.5, flex: 1 }}>
            Диалог у ветви
          </span>
          <button
            type="button"
            data-testid="dialogue-open-studio-btn"
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            title="Открыть Lens & Archetype Studio (кастомные оптики и архетипы)"
            onClick={() => openCoThinkingStudioModal()}
          >
            <Sliders size={13} />
          </button>
          {thread.messages.length > 0 && (
            <button
              type="button"
              data-testid="dialogue-clear-btn"
              className="icon-btn"
              style={{ width: 26, height: 26 }}
              title="Очистить личную нить размышлений"
              onClick={() => clearContextualDialogueThread(doc.id)}
            >
              <Trash2 size={13} />
            </button>
          )}
          <button
            type="button"
            data-testid="dialogue-close-btn"
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            title="Закрыть шторку (Esc / ⌥⇧Space)"
            onClick={() => {
              setHorizonSpotlightNodeIds(null);
              closeContextualDialogue();
            }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Живой локус + Pin фокуса + активная Оптика */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
          <span
            data-testid="dialogue-focus-badge"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              maxWidth: 196,
              padding: '2px 8px',
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              background: isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(224, 242, 254, 0.9)',
              color: isDark ? '#7dd3fc' : '#0369a1',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={primaryFocusText}
          >
            📍{' '}
            {focusIds.length >= 2
              ? `${focusIds.length} узл.: ${primaryFocusText}`
              : primaryFocusText}
          </span>

          <button
            type="button"
            data-testid="dialogue-pin-focus-btn"
            className={`popup-chip ${isPinned ? 'active' : ''}`}
            style={{ fontSize: 10.5, padding: '2px 7px' }}
            onClick={() => toggleDialogueFocusPin(doc.id, focusIds)}
            title={
              isPinned
                ? 'Фокус закреплён — можно свободно листать карту. Нажмите, чтобы снова следовать за выделением'
                : 'Закрепить текущую ветвь, чтобы свободно перемещаться по карте во время беседы'
            }
          >
            <Pin size={10} /> {isPinned ? 'Закреплён' : 'Закрепить'}
          </button>

          {activeOptic && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                padding: '2px 7px',
                borderRadius: 999,
                fontSize: 10.5,
                fontWeight: 650,
                background: isDark ? 'rgba(139, 92, 246, 0.2)' : 'rgba(237, 233, 254, 0.95)',
                color: isDark ? '#c4b5fd' : '#6d28d9',
              }}
            >
              <Compass size={10} /> {activeOptic.shortLabel}
            </span>
          )}

          {activeSplitDoc && settings.aiIncludeDocumentExcerpts && (
            <span
              data-testid="dialogue-active-doc-badge"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                maxWidth: 150,
                padding: '2px 7px',
                borderRadius: 999,
                fontSize: 10.5,
                fontWeight: 600,
                background: isDark ? 'rgba(16, 185, 129, 0.18)' : 'rgba(209, 250, 229, 0.95)',
                color: isDark ? '#6ee7b7' : '#047857',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={`В контекст включён открытый документ: ${activeSplitDoc.fileName}`}
            >
              <FileText size={10} /> {activeSplitDoc.fileName}
            </span>
          )}
        </div>

        {/* Селектор архетипа + прозрачная строка приватности */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <select
            data-testid="dialogue-archetype-select"
            aria-label="Архетип собеседника"
            className="input-control"
            style={{ height: 26, fontSize: 11.5, padding: '0 7px', width: 'auto', maxWidth: 196 }}
            value={
              thread.customArchetypeId &&
              studio.archetypes.some((a) => a.id === thread.customArchetypeId)
                ? `custom:${thread.customArchetypeId}`
                : thread.archetype
            }
            onChange={(e) => {
              const val = e.target.value;
              if (val.startsWith('custom:')) {
                setDialogueCustomArchetype(doc.id, val.slice('custom:'.length));
              } else {
                setDialogueArchetype(doc.id, val as CoThinkingAgentArchetype);
              }
            }}
          >
            {ARCHETYPE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                ✦ {opt.label}
              </option>
            ))}
            {studio.archetypes.length > 0 && (
              <optgroup label="Студия архетипов">
                {studio.archetypes.map((arch) => (
                  <option key={arch.id} value={`custom:${arch.id}`}>
                    {arch.badgeEmoji ?? '🛡'} {arch.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <span
            style={{
              fontSize: 10.5,
              color: isDark ? '#94a3b8' : '#64748b',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title="Переписка хранится только локально у вас и не попадает в .omx или общий чат комнаты"
          >
            Личный кокон · {activeProvider?.locality === 'loopback' ? 'localhost' : activeProvider ? 'Edge RAM' : 'не настроен'}
          </span>
        </div>
      </header>

      {/* Лента сообщений */}
      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {thread.messages.length === 0 && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              marginTop: 6,
            }}
          >
            <div
              style={{
                fontSize: 12,
                color: isDark ? '#94a3b8' : '#64748b',
                lineHeight: 1.45,
              }}
            >
              Свободно размышляйте о выбранной ветви без засорения карты. Любой созревший тезис из ответа высаживается в живой граф одним кликом.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="popup-chip"
                  style={{
                    justifyContent: 'flex-start',
                    textAlign: 'left',
                    fontSize: 11.5,
                    padding: '6px 9px',
                    height: 'auto',
                    whiteSpace: 'normal',
                  }}
                  onClick={() => {
                    void sendContextualDialogueMessage({ editor, text: prompt });
                  }}
                >
                  <MessageSquare size={11} style={{ flexShrink: 0 }} />
                  <span>{prompt}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {thread.messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              data-dialogue-role={msg.role}
              style={{
                alignSelf: isUser ? 'flex-end' : 'stretch',
                maxWidth: isUser ? '88%' : '100%',
                padding: isUser ? '7px 10px' : '9px 11px',
                borderRadius: 12,
                background: isUser
                  ? isDark
                    ? 'rgba(139, 92, 246, 0.28)'
                    : 'rgba(124, 58, 237, 0.12)'
                  : isDark
                    ? 'rgba(30, 41, 59, 0.78)'
                    : 'rgba(241, 245, 249, 0.92)',
                fontSize: 12.5,
                lineHeight: 1.45,
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>

              {/* Упомянутые опорные узлы карты */}
              {!isUser && msg.referencedNodeIds && msg.referencedNodeIds.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {msg.referencedNodeIds
                    .filter((nid) => Boolean(doc.nodes[nid]))
                    .slice(0, 4)
                    .map((nid) => (
                      <button
                        key={nid}
                        type="button"
                        className="popup-chip"
                        style={{ fontSize: 10.5, padding: '1px 6px' }}
                        onMouseEnter={() => setHorizonSpotlightNodeIds([nid])}
                        onMouseLeave={() => setHorizonSpotlightNodeIds(null)}
                        onClick={() => editor.selectNode(nid)}
                      >
                        <ArrowUpRight size={10} />
                        <span>{doc.nodes[nid]?.text?.slice(0, 26) || 'Узел'}</span>
                      </button>
                    ))}
                </div>
              )}

              {/* Кристаллизованные выжимки для 1-клик переноса в граф */}
              {!isUser &&
                msg.crystallizedProposals &&
                msg.crystallizedProposals.length > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      paddingTop: 6,
                      borderTop: isDark
                        ? '1px solid rgba(148, 163, 184, 0.16)'
                        : '1px solid rgba(148, 163, 184, 0.22)',
                    }}
                  >
                    {msg.crystallizedProposals.map((prop) => (
                      <div
                        key={prop.id}
                        data-crystallized-proposal-id={prop.id}
                        onMouseEnter={() => {
                          if (prop.sourceNodeIds && prop.sourceNodeIds.length > 0) {
                            setHorizonSpotlightNodeIds(prop.sourceNodeIds);
                          }
                        }}
                        onMouseLeave={() => setHorizonSpotlightNodeIds(null)}
                        style={{
                          padding: '6px 8px',
                          borderRadius: 9,
                          border: isDark
                            ? '1px dashed rgba(167, 139, 250, 0.4)'
                            : '1px dashed rgba(124, 58, 237, 0.35)',
                          background: isDark
                            ? 'rgba(15, 23, 42, 0.55)'
                            : 'rgba(255, 255, 255, 0.9)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 5,
                        }}
                      >
                        <div style={{ fontSize: 11.5, fontWeight: 650, lineHeight: 1.3 }}>
                          ✦ {prop.title}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          <button
                            type="button"
                            data-testid="dialogue-plant-proposal-btn"
                            className="popup-chip"
                            style={{ fontSize: 10.5, padding: '2px 7px' }}
                            onClick={() => {
                              const anchored = {
                                ...prop,
                                anchorNodeId: prop.anchorNodeId || primaryFocusId || undefined,
                              };
                              collab?.upsertFieldProposal(anchored);
                            }}
                            title="Вынести на холст (и в общий Круг) как бережный Эфирный побег"
                          >
                            <Sprout size={10} /> В побег
                          </button>

                          <button
                            type="button"
                            data-testid="dialogue-graft-proposal-btn"
                            className="popup-chip active"
                            style={{ fontSize: 10.5, padding: '2px 7px' }}
                            onClick={() => {
                              const anchored = {
                                ...prop,
                                anchorNodeId: prop.anchorNodeId || primaryFocusId || undefined,
                              };
                              editor.graftFieldProposal(anchored);
                            }}
                            title="Сразу привить в фокусную ветвь с сохранением идентификатора"
                          >
                            <Check size={10} /> Привить
                          </button>

                          {primaryFocusId && (
                            <button
                              type="button"
                              data-testid="dialogue-append-note-btn"
                              className="popup-chip"
                              style={{ fontSize: 10.5, padding: '2px 7px' }}
                              onClick={() => {
                                appendDialogueExcerptToNodeNotes({
                                  editor,
                                  nodeId: primaryFocusId,
                                  excerptText: prop.rationale
                                    ? `${prop.title} — ${prop.rationale}`
                                    : prop.title,
                                });
                              }}
                              title="Дописать этот тезис в заметку фокусного узла"
                            >
                              <FileText size={10} /> В заметку
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
            </div>
          );
        })}

        {busy && (
          <div
            style={{
              fontSize: 11.5,
              color: isDark ? '#c4b5fd' : '#6d28d9',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Sparkles size={12} />
            <span>Сомыслитель осмысляет срез ветви…</span>
          </div>
        )}

        {error && (
          <div
            data-testid="dialogue-error-box"
            style={{
              padding: '7px 9px',
              borderRadius: 9,
              fontSize: 11.5,
              background: isDark ? 'rgba(127, 29, 29, 0.35)' : 'rgba(254, 226, 226, 0.9)',
              color: isDark ? '#fca5a5' : '#b91c1c',
            }}
          >
            {error}
          </div>
        )}
      </div>

      {/* Поле ввода */}
      <footer
        style={{
          padding: '8px 10px 10px',
          borderTop: isDark
            ? '1px solid rgba(148, 163, 184, 0.16)'
            : '1px solid rgba(148, 163, 184, 0.2)',
          display: 'flex',
          gap: 6,
          alignItems: 'flex-end',
        }}
      >
        <textarea
          data-testid="dialogue-input"
          aria-label="Сообщение сомыслителю"
          className="input-control"
          rows={2}
          placeholder="Спросить или поспорить по этой ветви…"
          style={{
            flex: 1,
            resize: 'none',
            minHeight: 42,
            maxHeight: 96,
            padding: '7px 9px',
            fontSize: 12.5,
            lineHeight: 1.35,
          }}
          value={draftInput}
          onChange={(e) => setContextualDialogueDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              closeContextualDialogue();
            }
          }}
        />
        {busy ? (
          <button
            type="button"
            data-testid="dialogue-stop-btn"
            className="btn"
            style={{ height: 36, padding: '0 10px' }}
            title="Остановить генерацию"
            onClick={() => cancelContextualDialogueRequest()}
          >
            <Square size={13} />
          </button>
        ) : (
          <button
            type="button"
            data-testid="dialogue-send-btn"
            className="btn btn-primary"
            style={{ height: 36, padding: '0 11px' }}
            disabled={!draftInput.trim()}
            title="Отправить (Enter)"
            onClick={handleSubmit}
          >
            <Send size={14} />
          </button>
        )}
      </footer>
    </aside>
  );
};
