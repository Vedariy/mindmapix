// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { Store } from '@tanstack/store';
import {
  AlertCircle,
  ArrowUpRight,
  Compass,
  FileText,
  GitMerge,
  MessageSquare,
  Send,
  Sparkles,
  Sprout,
  Square,
  X,
} from 'lucide-react';
import React, { useEffect } from 'react';
import type { AttachedFile, MapDocument, MindNode } from '../../../core/model/types';
import {
  resolveActiveEpistemicOptic,
  useAllowedCoThinkingProviders,
} from '../../../core/plugins/registry';
import { useAppSettings } from '../../../core/store/appSettingsStore';
import { useCoThinkingStudioState } from '../../../core/store/coThinkingStudioStore';
import type { EditorController } from '../../../core/store/editorStore';
import { openBranchArtifactComposer } from '../branchArtifactStore';
import { type CollabSessionManager, getCollabSessionForEditor } from '../collabSession';
import {
  closeDirectionalPromptPill,
  contextualDialogueStore,
  openContextualDialogue,
  openDirectionalPromptPill,
  sendContextualDialogueMessage,
  setDirectionalPromptPillDraft,
  toggleContextualDialogue,
} from '../contextualDialogueStore';
import { BranchArtifactComposerModal } from './BranchArtifactComposerModal';
import { ContextualDialogueDrawer } from './ContextualDialogueDrawer';
import { LensArchetypeStudioModal } from './LensArchetypeStudioModal';

const spatialAiErrorStore = new Store<{ message: string | null }>({ message: null });

function reportSpatialAiError(err: unknown): void {
  if (err instanceof DOMException && err.name === 'AbortError') return;
  const msg =
    err instanceof Error && err.message.trim()
      ? err.message.trim()
      : 'Не удалось выполнить AI-запрос. Проверьте подключение провайдера.';
  spatialAiErrorStore.setState(() => ({ message: msg }));
}

function clearSpatialAiError(): void {
  spatialAiErrorStore.setState(() => ({ message: null }));
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export interface SingleNodeSpatialIntentFanProps {
  doc: MapDocument;
  node: MindNode;
  manager: CollabSessionManager;
  onClosePopup: () => void;
}

/**
 * Компактный пространственный веер когнитивных намерений на одном узле (внутри контекстного меню узла):
 * не открывает шумных окон, а сразу выращивает бережные Эфирные побеги либо открывает капсулу импульса / Диалог.
 */
export const SingleNodeSpatialIntentFan: React.FC<SingleNodeSpatialIntentFanProps> = ({
  doc,
  node,
  manager,
  onClosePopup,
}) => {
  const settings = useAppSettings();
  const studio = useCoThinkingStudioState();
  void studio.lenses;
  const allowedProviders = useAllowedCoThinkingProviders(
    doc,
    settings.preferredAiProviderId,
  );
  const busyNodeId = useStore(manager.store, (s) => s.spatialSynthesisBusyNodeId);

  const hasCoThinkers = allowedProviders.length > 0;
  const activeOptic = resolveActiveEpistemicOptic(doc);
  const isBusy = busyNodeId !== null;

  if (!hasCoThinkers) {
    return (
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 5,
          paddingTop: 4,
          borderTop: '1px dashed var(--border-subtle, rgba(148,163,184,0.25))',
        }}
      >
        <button
          type="button"
          data-testid="spatial-ai-artifact-chip"
          className="popup-chip"
          style={{ fontSize: 11 }}
          onClick={() => {
            openBranchArtifactComposer({
              mapId: doc.id,
              focusNodeIds: [node.id],
            });
            onClosePopup();
          }}
          title="Собрать поддерево ветви в чистовой Markdown-документ (RFC / ADR / Резюме) и открыть в Split-Screen"
        >
          <FileText size={11} /> В документ
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="single-node-spatial-ai-fan"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 5,
        paddingTop: 4,
        borderTop: '1px dashed var(--border-subtle, rgba(148,163,184,0.25))',
      }}
    >
      <button
        type="button"
        data-testid="spatial-ai-unfold-chip"
        className="popup-chip"
        style={{ fontSize: 11 }}
        disabled={isBusy}
        onClick={() => {
          clearSpatialAiError();
          void manager
            .invokeSpatialIntent({
              intent: 'unfold',
              focusNodeIds: [node.id],
            })
            .catch(reportSpatialAiError);
          onClosePopup();
        }}
        title="Предложить 2–4 лаконичных дочерних Эфирных побега для раскрытия ветви"
      >
        <Sparkles size={11} /> Развернуть
      </button>

      <button
        type="button"
        data-testid="spatial-ai-optic-chip"
        className="popup-chip"
        style={{ fontSize: 11 }}
        disabled={isBusy}
        onClick={() => {
          clearSpatialAiError();
          void manager
            .invokeSpatialIntent({
              intent: 'optic-challenge',
              focusNodeIds: [node.id],
              opticId: activeOptic?.opticId,
            })
            .catch(reportSpatialAiError);
          onClosePopup();
        }}
        title={
          activeOptic
            ? `Найти слепое пятно или системное противоречие через оптику ${activeOptic.title}`
            : 'Найти скрытое допущение, риск или контр-ракурс для этой ветви'
        }
      >
        <Compass size={11} />{' '}
        {activeOptic ? `Слепое пятно · ${activeOptic.shortLabel}` : 'Слепое пятно'}
      </button>

      <button
        type="button"
        data-testid="spatial-ai-seeds-chip"
        className="popup-chip"
        style={{ fontSize: 11 }}
        disabled={isBusy}
        onClick={() => {
          clearSpatialAiError();
          void manager
            .invokeSpatialIntent({
              intent: 'soil-questions',
              focusNodeIds: [node.id],
            })
            .catch(reportSpatialAiError);
          onClosePopup();
        }}
        title="Посеять рядом исследовательские вопросы-семена без утяжеления дерева"
      >
        <Sprout size={11} /> Семена
      </button>

      <button
        type="button"
        data-testid="spatial-ai-prompt-pill-chip"
        className="popup-chip"
        style={{ fontSize: 11 }}
        onClick={() => {
          openDirectionalPromptPill({
            mapId: doc.id,
            focusNodeIds: [node.id],
          });
          onClosePopup();
        }}
        title="Задать короткий вопрос к этой ветви с ответом в виде Эфирных побегов (⌥Space)"
      >
        ⚡ Вопрос…
      </button>

      {settings.aiContextualChatEnabled && hasCoThinkers && (
        <button
          type="button"
          data-testid="spatial-ai-open-dialogue-chip"
          className="popup-chip"
          style={{ fontSize: 11 }}
          onClick={() => {
            openContextualDialogue({
              mapId: doc.id,
              focusNodeIds: [node.id],
            });
            onClosePopup();
          }}
          title="Открыть личный контекстный чат «✦ Диалог у ветви» (⌥⇧Space)"
        >
          <MessageSquare size={11} /> Диалог
        </button>
      )}

      <button
        type="button"
        data-testid="spatial-ai-artifact-chip"
        className="popup-chip"
        style={{ fontSize: 11 }}
        onClick={() => {
          openBranchArtifactComposer({
            mapId: doc.id,
            focusNodeIds: [node.id],
          });
          onClosePopup();
        }}
        title="Собрать эту ветвь в чистовой Markdown-документ (RFC / ADR / Резюме / План) прямо в Split-Screen"
      >
        <FileText size={11} /> В документ
      </button>
    </div>
  );
};

export interface CanvasSpatialAiHudProps {
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  onOpenAttachedFiles?: (
    files: AttachedFile[],
    activeIndex: number,
    sourceLabel?: string,
  ) => void;
}

/**
 * Единый HUD-слой пространственного AI на холсте (`0 px` в состоянии покоя):
 * 1. Однострочная капсула вопроса у узла (`DirectionalPromptPill`, `⌥Space`);
 * 2. Панель синтеза для мульти-выделения `2+` узлов (`🌉 Найти мост` / `✦ Обобщить` / `💬 Обсудить`);
 * 3. Невесомый индикатор активного синтеза с кнопкой `Стоп`;
 * 4. Опциональная боковая шторка `✦ Диалог у ветви` (`⌥⇧Space`).
 */
export const CanvasSpatialAiHud: React.FC<CanvasSpatialAiHudProps> = ({
  doc,
  editor,
  isDark,
  onOpenAttachedFiles,
}) => {
  const settings = useAppSettings();
  const studio = useCoThinkingStudioState();
  void studio.lenses;
  const allowedProviders = useAllowedCoThinkingProviders(
    doc,
    settings.preferredAiProviderId,
  );
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const promptPill = useStore(contextualDialogueStore, (s) => s.promptPill);
  const manager = getCollabSessionForEditor(editor);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((doc.settings.aiAccessPolicy ?? 'enabled') === 'air-gapped') return;
      if (allowedProviders.length === 0) return;

      // ⌥⇧Space -> шторка «✦ Диалог у ветви»
      if (e.altKey && e.shiftKey && e.code === 'Space') {
        if (isEditableElement(e.target)) return;
        if (!settings.aiContextualChatEnabled) return;
        e.preventDefault();
        toggleContextualDialogue(doc.id);
        return;
      }

      // ⌥Space -> однострочная капсула вопроса у выбранного узла
      if (e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'Space') {
        if (isEditableElement(e.target)) return;
        const focus =
          selectedNodeIds.length > 0
            ? selectedNodeIds
            : selectedNodeId
              ? [selectedNodeId]
              : doc.rootIds.slice(0, 1);
        if (focus.length === 0) return;
        e.preventDefault();
        openDirectionalPromptPill({
          mapId: doc.id,
          focusNodeIds: focus,
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    doc.id,
    doc.rootIds,
    doc.settings.aiAccessPolicy,
    allowedProviders.length,
    selectedNodeId,
    selectedNodeIds,
    settings.aiContextualChatEnabled,
  ]);

  const isAirGapped = (doc.settings.aiAccessPolicy ?? 'enabled') === 'air-gapped';
  const showAiControls = !isAirGapped && allowedProviders.length > 0;
  const spatialError = useStore(spatialAiErrorStore, (s) => s.message);

  return (
    <>
      <BranchArtifactComposerModal
        doc={doc}
        editor={editor}
        isDark={isDark}
        onOpenAttachedFiles={onOpenAttachedFiles}
      />
      {spatialError && (
        <div
          data-testid="spatial-ai-error-banner"
          role="alert"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 62,
            right: 18,
            zIndex: 39,
            maxWidth: 'min(360px, calc(100vw - 36px))',
            pointerEvents: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 11px',
            borderRadius: 12,
            background: isDark ? 'rgba(69, 10, 10, 0.94)' : 'rgba(254, 242, 242, 0.98)',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            boxShadow: '0 10px 24px rgba(15, 23, 42, 0.18)',
            fontSize: 11.5,
            color: isDark ? '#fecaca' : '#991b1b',
          }}
        >
          <AlertCircle size={14} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, lineHeight: 1.35 }}>{spatialError}</span>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            onClick={clearSpatialAiError}
            title="Закрыть предупреждение"
          >
            <X size={12} />
          </button>
        </div>
      )}
      {showAiControls && manager && (
        <CanvasSpatialAiHudActiveControls
          doc={doc}
          editor={editor}
          isDark={isDark}
          manager={manager}
          selectedNodeIds={selectedNodeIds}
          promptPill={promptPill}
          providerLabel={
            allowedProviders[0]?.locality === 'loopback' ? 'localhost' : 'Edge RAM'
          }
          chatEnabled={settings.aiContextualChatEnabled}
          contextScope={settings.aiContextScope}
        />
      )}
      {/* Офлайн 0-token плашка «📄 В документ» при мульти-выделении 2+ узлов, когда AI не подключён или в Air-Gapped */}
      {(!showAiControls || !manager) && selectedNodeIds.length >= 2 && (
        <div
          data-testid="multi-selection-spatial-ai-bar"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 124,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 34,
            pointerEvents: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
            borderRadius: 999,
            border: isDark
              ? '1px solid rgba(148, 163, 184, 0.32)'
              : '1px solid rgba(15, 23, 42, 0.18)',
            background: isDark
              ? 'rgba(15, 23, 42, 0.92)'
              : 'rgba(255, 255, 255, 0.96)',
            backdropFilter: 'blur(12px)',
            boxShadow: '0 10px 26px rgba(15, 23, 42, 0.16)',
            fontSize: 11.5,
          }}
        >
          <span style={{ fontWeight: 650, padding: '0 4px', color: isDark ? '#cbd5e1' : '#334155' }}>
            {selectedNodeIds.length} узл.:
          </span>
          <button
            type="button"
            data-testid="multi-ai-artifact-btn"
            className="popup-chip active"
            style={{ fontSize: 11 }}
            onClick={() => {
              openBranchArtifactComposer({
                mapId: doc.id,
                focusNodeIds: selectedNodeIds,
              });
            }}
            title="Собрать выбранные ветви в единый Markdown-документ (0 токенов, офлайн) и открыть в Split-Screen"
          >
            <FileText size={11} /> В документ
          </button>
        </div>
      )}
      {showAiControls && <ContextualDialogueDrawer doc={doc} editor={editor} isDark={isDark} />}
      <LensArchetypeStudioModal editor={editor} isDark={isDark} />
    </>
  );
};

const CanvasSpatialAiHudActiveControls: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  manager: CollabSessionManager;
  selectedNodeIds: string[];
  promptPill: {
    open: boolean;
    mapId: string | null;
    focusNodeIds: string[];
    draft: string;
  };
  providerLabel: string;
  chatEnabled: boolean;
  contextScope: 'focus-subtree' | 'neighborhood';
}> = ({
  doc,
  editor,
  isDark,
  manager,
  selectedNodeIds,
  promptPill,
  providerLabel,
  chatEnabled,
  contextScope,
}) => {
  const busyNodeId = useStore(manager.store, (s) => s.spatialSynthesisBusyNodeId);

  const pillActiveForDoc = promptPill.open && promptPill.mapId === doc.id;
  const pillAnchorNode =
    pillActiveForDoc && promptPill.focusNodeIds[0]
      ? doc.nodes[promptPill.focusNodeIds[0]]
      : undefined;

  const pillScreenPos = pillAnchorNode
    ? {
        x: pillAnchorNode.geometry.x * doc.viewport.zoom + doc.viewport.x,
        y: pillAnchorNode.geometry.y * doc.viewport.zoom + doc.viewport.y + 42,
      }
    : null;

  const submitPromptPillToSprouts = () => {
    const clean = promptPill.draft.trim();
    if (!clean) return;
    const focusIds = [...promptPill.focusNodeIds];
    closeDirectionalPromptPill();
    clearSpatialAiError();
    void manager
      .invokeSpatialIntent({
        intent: 'custom-question',
        focusNodeIds: focusIds,
        promptNote: clean,
      })
      .catch(reportSpatialAiError);
  };

  return (
    <>
      {/* 1. Невесомый индикатор активного синтеза с кнопкой Стоп */}
      {busyNodeId && (
        <div
          data-testid="spatial-ai-stop-pill"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 62,
            right: 18,
            zIndex: 38,
            pointerEvents: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 11px',
            borderRadius: 999,
            background: isDark ? 'rgba(30, 41, 59, 0.92)' : 'rgba(255, 255, 255, 0.95)',
            border: '1px solid rgba(139, 92, 246, 0.45)',
            boxShadow: '0 8px 22px rgba(15, 23, 42, 0.16)',
            fontSize: 12,
            color: isDark ? '#ddd6fe' : '#5b21b6',
          }}
        >
          <Sparkles size={13} />
          <span>Выращиваем побеги…</span>
          <button
            type="button"
            className="popup-chip"
            style={{ fontSize: 11, padding: '2px 7px' }}
            onClick={() => manager.cancelActiveSpatialRequests()}
          >
            <Square size={10} /> Стоп
          </button>
        </div>
      )}

      {/* 2. Однострочная капсула вопроса непосредственно у узла */}
      {pillActiveForDoc && pillScreenPos && (
        <div
          data-testid="directional-prompt-pill"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            left: `clamp(180px, ${pillScreenPos.x.toFixed(1)}px, calc(100% - 180px))`,
            top: `clamp(72px, ${pillScreenPos.y.toFixed(1)}px, calc(100% - 110px))`,
            transform: 'translateX(-50%)',
            zIndex: 40,
            pointerEvents: 'auto',
            width: 'min(368px, calc(100vw - 28px))',
            padding: '8px 10px',
            borderRadius: 13,
            border: isDark
              ? '1px solid rgba(167, 139, 250, 0.45)'
              : '1px solid rgba(124, 58, 237, 0.35)',
            background: isDark
              ? 'rgba(15, 23, 42, 0.94)'
              : 'rgba(255, 255, 255, 0.97)',
            backdropFilter: 'blur(14px)',
            boxShadow: '0 14px 34px rgba(15, 23, 42, 0.22)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
            <input
              type="text"
              data-testid="directional-prompt-input"
              aria-label="Вопрос к ветви"
              autoFocus
              className="input-control"
              style={{ flex: 1, height: 30, fontSize: 12.5 }}
              placeholder="Вопрос к ветви → ответ побегами…"
              value={promptPill.draft}
              onChange={(e) => setDirectionalPromptPillDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitPromptPillToSprouts();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  closeDirectionalPromptPill();
                }
              }}
            />
            <button
              type="button"
              data-testid="directional-prompt-submit"
              className="btn btn-primary"
              style={{ height: 30, padding: '0 9px' }}
              disabled={!promptPill.draft.trim()}
              onClick={submitPromptPillToSprouts}
              title="Вырастить Эфирные побеги (Enter)"
            >
              <Send size={13} />
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 26, height: 26 }}
              onClick={() => closeDirectionalPromptPill()}
              title="Закрыть (Esc)"
            >
              <X size={13} />
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 10.5,
              color: isDark ? '#94a3b8' : '#64748b',
            }}
          >
            <span>
              Контекст: {contextScope === 'focus-subtree' ? 'ветвь (~40 узл.)' : 'окрестность'} ·{' '}
              {providerLabel}
            </span>
            {chatEnabled && (
              <button
                type="button"
                data-testid="directional-pill-to-dialogue-btn"
                className="horizon-text-link"
                style={{
                  fontSize: 11,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                }}
                onClick={() => {
                  const carriedDraft = promptPill.draft.trim();
                  const focusIds = [...promptPill.focusNodeIds];
                  openContextualDialogue({
                    mapId: doc.id,
                    focusNodeIds: focusIds,
                    initialDraft: carriedDraft ? '' : undefined,
                  });
                  if (carriedDraft) {
                    void sendContextualDialogueMessage({
                      editor,
                      text: carriedDraft,
                    });
                  }
                }}
              >
                <span>В диалог</span>
                <ArrowUpRight size={11} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* 3. Пространственная плашка синтеза при мульти-выделении 2+ узлов (выше .dock-context-shelf) */}
      {selectedNodeIds.length >= 2 && (
        <div
          data-testid="multi-selection-spatial-ai-bar"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 124,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 34,
            pointerEvents: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
            borderRadius: 999,
            border: isDark
              ? '1px solid rgba(167, 139, 250, 0.36)'
              : '1px solid rgba(124, 58, 237, 0.28)',
            background: isDark
              ? 'rgba(15, 23, 42, 0.9)'
              : 'rgba(255, 255, 255, 0.95)',
            backdropFilter: 'blur(12px)',
            boxShadow: '0 10px 26px rgba(15, 23, 42, 0.16)',
            fontSize: 11.5,
          }}
        >
          <span style={{ fontWeight: 650, padding: '0 4px', color: isDark ? '#cbd5e1' : '#334155' }}>
            {selectedNodeIds.length} узл.:
          </span>
          <button
            type="button"
            data-testid="multi-ai-bridge-btn"
            className="popup-chip active"
            style={{ fontSize: 11 }}
            disabled={busyNodeId !== null}
            onClick={() => {
              clearSpatialAiError();
              void manager
                .invokeSpatialIntent({
                  intent: 'bridge-selection',
                  focusNodeIds: selectedNodeIds,
                })
                .catch(reportSpatialAiError);
            }}
            title="Найти системный мост или разрешение противоречия между выбранными ветвями"
          >
            <GitMerge size={11} /> Найти мост
          </button>
          <button
            type="button"
            data-testid="multi-ai-synthesize-btn"
            className="popup-chip"
            style={{ fontSize: 11 }}
            disabled={busyNodeId !== null}
            onClick={() => {
              clearSpatialAiError();
              void manager
                .invokeSpatialIntent({
                  intent: 'synthesize-cluster',
                  focusNodeIds: selectedNodeIds,
                })
                .catch(reportSpatialAiError);
            }}
            title="Синтезировать обобщающий эфирный побег по выбранным узлам"
          >
            <Sparkles size={11} /> Обобщить
          </button>
          <button
            type="button"
            data-testid="multi-ai-artifact-btn"
            className="popup-chip"
            style={{ fontSize: 11 }}
            onClick={() => {
              openBranchArtifactComposer({
                mapId: doc.id,
                focusNodeIds: selectedNodeIds,
              });
            }}
            title="Собрать выбранные ветви в единый Markdown-документ (RFC / ADR / Резюме) и открыть в Split-Screen"
          >
            <FileText size={11} /> В документ
          </button>
          {chatEnabled && (
            <button
              type="button"
              data-testid="multi-ai-dialogue-btn"
              className="popup-chip"
              style={{ fontSize: 11 }}
              onClick={() => {
                openContextualDialogue({
                  mapId: doc.id,
                  focusNodeIds: selectedNodeIds,
                  pinFocus: true,
                });
              }}
              title="Обсудить выбранную связку узлов в личной шторке «✦ Диалог у ветви»"
            >
              <MessageSquare size={11} /> Обсудить
            </button>
          )}
        </div>
      )}
    </>
  );
};
