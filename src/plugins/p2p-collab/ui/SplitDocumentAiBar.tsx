// SPDX-License-Identifier: Apache-2.0

import {
  Check,
  FileSearch,
  Map as MapIcon,
  MessageSquare,
  Quote,
  Sparkles,
  Sprout,
  X,
} from 'lucide-react';
import React, { useState, useSyncExternalStore } from 'react';
import { applySmartLayoutInPlace } from '../../../core/layout/smartLayout';
import {
  createChildNode,
  createEmptyMapDocument,
  createId,
} from '../../../core/model/document';
import { buildRootOriginLink } from '../../../core/model/horizon';
import type {
  AttachedFile,
  FieldGhostProposal,
  MapDocument,
} from '../../../core/model/types';
import { useAllowedCoThinkingProviders } from '../../../core/plugins/registry';
import type { FilePreviewAssistantContext } from '../../../core/plugins/types';
import { useAppSettings } from '../../../core/store/appSettingsStore';
import { getCollabSessionForEditor } from '../collabSession';
import {
  openContextualDialogue,
  sendContextualDialogueMessage,
} from '../contextualDialogueStore';

function isSupportedDocumentForExtraction(file: AttachedFile): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (
    ext === 'md' ||
    ext === 'markdown' ||
    ext === 'docx' ||
    ext === 'docs' ||
    ext === 'pdf' ||
    ext === 'txt' ||
    ext === 'csv' ||
    ext === 'json' ||
    ext === 'log'
  ) {
    return true;
  }
  return file.mimeType.startsWith('text/') || file.mimeType === 'application/pdf';
}

export function buildStructuredSubmapFromProposals(params: {
  sourceDoc: MapDocument;
  ownerNodeId: string;
  file: AttachedFile;
  proposals: readonly FieldGhostProposal[];
}): MapDocument {
  const { sourceDoc, ownerNodeId, file, proposals } = params;
  const cleanTitle = file.name.replace(/\.[^.]+$/, '').trim() || file.name;
  const subDoc = createEmptyMapDocument(cleanTitle);
  subDoc.meta.parentMapId = sourceDoc.id;
  subDoc.meta.parentNodeId = ownerNodeId;
  subDoc.meta.workspaceId = sourceDoc.meta.workspaceId;
  subDoc.meta.rootOrigins = [
    buildRootOriginLink({
      sourceDoc,
      sourceNodeIds: [ownerNodeId],
      contextSurface: `Документ: ${file.name}`,
    }),
  ];

  const centralId = subDoc.rootIds[0]!;
  proposals.slice(0, 6).forEach((prop, idx) => {
    const side = idx % 2 === 0 ? 1 : -1;
    const branch = createChildNode({
      doc: subDoc,
      // Сохраняем исходный ID побега (включая серверный Authority ProID!)
      id: subDoc.nodes[prop.id] ? undefined : prop.id,
      parentId: centralId,
      kind: 'organic',
      text: prop.title,
      x: side * 240,
      y: (Math.floor(idx / 2) - 1) * 90,
    });
    if (prop.rationale?.trim()) {
      branch.attachments.notesHtml = `<p>${prop.rationale.trim()}</p>`;
    }
    branch.pluginData = {
      sourceAnchor: prop.sourceAnchor ?? {
        assetId: file.assetId,
        fileName: file.name,
        ownerNodeId,
      },
    };
    subDoc.nodes[branch.id] = branch;
    subDoc.nodes[centralId]!.childrenIds.push(branch.id);

    (prop.childSeeds ?? []).slice(0, 4).forEach((seed, sIdx) => {
      const leaf = createChildNode({
        doc: subDoc,
        parentId: branch.id,
        kind: 'organic',
        text: seed,
        x: side * 420,
        y: branch.geometry.y + (sIdx - 1) * 52,
        branchColor: branch.style.branchColor,
      });
      subDoc.nodes[leaf.id] = leaf;
      branch.childrenIds.push(leaf.id);
    });
  });

  applySmartLayoutInPlace(subDoc);
  return subDoc;
}

export const SplitDocumentAiBar: React.FC<FilePreviewAssistantContext> = ({
  doc,
  editor,
  file,
  ownerNodeId,
  extractedText,
  hasTextLayer,
  selectedQuote,
  onChangeSelectedQuote,
  isDark,
  onCreateLinkedSubmap,
}) => {
  const settings = useAppSettings();
  const allowedProviders = useAllowedCoThinkingProviders(
    doc,
    settings.preferredAiProviderId,
  );
  const manager = getCollabSessionForEditor(editor);
  const busyNodeId = useSyncExternalStore(
    (cb) => (manager ? manager.store.subscribe(cb) : () => {}),
    () => manager?.store.state.spatialSynthesisBusyNodeId ?? null,
    () => null,
  );
  const [manualQuoteOpen, setManualQuoteOpen] = useState(false);
  const [manualQuoteDraft, setManualQuoteDraft] = useState('');
  const [submapCreatedTitle, setSubmapCreatedTitle] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);

  if (!isSupportedDocumentForExtraction(file)) {
    return null;
  }

  const isAirGapped = (doc.settings.aiAccessPolicy ?? 'enabled') === 'air-gapped';
  const hasAiProvider = !isAirGapped && allowedProviders.length > 0 && Boolean(manager);
  const targetAnchorId = ownerNodeId ?? doc.rootIds[0] ?? null;
  const isBusy = busyNodeId !== null;

  const activeDocContext = {
    assetId: file.assetId,
    fileName: file.name,
    ownerNodeId: targetAnchorId,
    textExcerpt: extractedText || selectedQuote,
    ...(selectedQuote ? { selectedQuote } : {}),
  };

  // Офлайн-перенос выделенной цитаты в Эфирный побег (0 LLM-токенов, работает даже без AI-провайдеров!)
  const handlePlantRawQuote = () => {
    const clean = selectedQuote.trim();
    if (!clean || !targetAnchorId) return;
    const headline =
      clean.length > 84 ? `${clean.slice(0, 83).trimEnd()}…` : clean;
    const proposal: FieldGhostProposal = {
      id: createId({ entity: 'note', origin: 'manual' }),
      morphology: 'soil-seed',
      authorId: manager?.store.state.localProfile.userId ?? 'local-author',
      authorName: manager?.store.state.localProfile.name ?? 'Автор',
      authorKind: 'human',
      anchorNodeId: targetAnchorId,
      sourceNodeIds: [targetAnchorId],
      title: headline,
      rationale: `Выдержка из «${file.name}»: ${clean.slice(0, 260)}`,
      sourceAnchor: {
        assetId: file.assetId,
        fileName: file.name,
        ownerNodeId: targetAnchorId,
        quoteExcerpt: clean.slice(0, 260),
      },
      createdAt: new Date().toISOString(),
    };

    if (manager) {
      manager.upsertFieldProposal(proposal);
    } else {
      editor.graftFieldProposal(proposal, { mode: 'plant-as-seed' });
    }
    setStatusFeedback('Цитата вынесена на холст как Эфирный побег');
    onChangeSelectedQuote('');
  };

  const handleCrystallizeQuoteWithAi = async () => {
    if (!manager || !selectedQuote.trim() || !targetAnchorId) return;
    setStatusFeedback(null);
    setErrorFeedback(null);
    try {
      const res = await manager.invokeSpatialIntent({
        intent: 'quote-crystallize',
        focusNodeIds: [targetAnchorId],
        promptNote: selectedQuote.trim(),
        activeDocument: activeDocContext,
      });
      if (res.length > 0) {
        setStatusFeedback(`Выращено эфирных побегов: ${res.length}`);
        onChangeSelectedQuote('');
      }
    } catch (err) {
      setErrorFeedback(
        err instanceof Error ? err.message : 'Не удалось выжать тезис из цитаты',
      );
    }
  };

  const handleAskQuoteInDialogue = () => {
    const clean = selectedQuote.trim();
    if (!clean) return;
    const focus = targetAnchorId ? [targetAnchorId] : [];
    const prompt = `Разбери фрагмент из «${file.name}»:\n«${clean.slice(0, 420)}»`;
    openContextualDialogue({
      mapId: doc.id,
      focusNodeIds: focus,
      archetype: 'source-scout',
      pinFocus: focus.length > 0,
    });
    void sendContextualDialogueMessage({
      editor,
      text: prompt,
    });
    onChangeSelectedQuote('');
  };

  const handleExtractDocumentToGhosts = async () => {
    if (!manager || !targetAnchorId) return;
    setStatusFeedback(null);
    setErrorFeedback(null);
    try {
      const res = await manager.invokeSpatialIntent({
        intent: 'document-extract',
        focusNodeIds: [targetAnchorId],
        activeDocument: activeDocContext,
      });
      if (res.length > 0) {
        setStatusFeedback(`На холсте проросло ${res.length} побег. из «${file.name}»`);
      }
    } catch (err) {
      setErrorFeedback(
        err instanceof Error ? err.message : 'Не удалось разобрать документ в побеги',
      );
    }
  };

  const handleVerifyBranchAgainstDocument = async () => {
    if (!manager || !targetAnchorId) return;
    setStatusFeedback(null);
    setErrorFeedback(null);
    try {
      const res = await manager.invokeSpatialIntent({
        intent: 'document-verify',
        focusNodeIds: [targetAnchorId],
        activeDocument: activeDocContext,
      });
      if (res.length > 0) {
        setStatusFeedback(`Скаут источников отметил ${res.length} наблюд. у ветви`);
      }
    } catch (err) {
      setErrorFeedback(
        err instanceof Error ? err.message : 'Не удалось сверить ветвь с документом',
      );
    }
  };

  const handleBuildLinkedSubmap = async () => {
    if (!manager || !targetAnchorId) return;
    setStatusFeedback(null);
    setErrorFeedback(null);
    try {
      const proposals = await manager.invokeSpatialIntent({
        intent: 'document-submap',
        focusNodeIds: [targetAnchorId],
        activeDocument: activeDocContext,
        publishProposals: false,
      });
      if (proposals.length === 0) return;

      const submapDoc = buildStructuredSubmapFromProposals({
        sourceDoc: editor.store.state.doc,
        ownerNodeId: targetAnchorId,
        file,
        proposals,
      });

      if (onCreateLinkedSubmap) {
        await onCreateLinkedSubmap({
          ownerNodeId: targetAnchorId,
          submapDoc,
        });
      } else {
        editor.linkNodeToSubmap(targetAnchorId, submapDoc.id, submapDoc.meta.title);
      }
      setSubmapCreatedTitle(submapDoc.meta.title);
      setStatusFeedback(`Создана и привязана подкарта «${submapDoc.meta.title}»`);
    } catch (err) {
      setErrorFeedback(
        err instanceof Error ? err.message : 'Не удалось собрать связанную подкарту',
      );
    }
  };

  // Для текстовых файлов (.md/.txt/.docx) с активным текстовым слоем без AI и без выделенной цитаты
  // полоска соблюдает Zero-Noise (0 px). Для PDF/сканов без текстового слоя всегда оставляем 0-token кнопку «Фрагмент».
  const isPdfFile =
    (file.mimeType || '').toLowerCase() === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf');
  if (!hasAiProvider && !selectedQuote && hasTextLayer && !isPdfFile) {
    return null;
  }

  return (
    <div
      data-testid="split-doc-assistant-strip"
      style={{
        padding: '7px 12px',
        borderBottom: isDark
          ? '1px solid rgba(148, 163, 184, 0.16)'
          : '1px solid rgba(15, 23, 42, 0.08)',
        background: isDark
          ? 'rgba(15, 23, 42, 0.55)'
          : 'rgba(248, 250, 252, 0.92)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        fontSize: 11.5,
      }}
    >
      {/* 1. Полоска действий по выделенной цитате в документе */}
      {selectedQuote && (
        <div
          data-testid="split-doc-selection-bar"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
            padding: '6px 8px',
            borderRadius: 9,
            border: isDark
              ? '1px solid rgba(52, 211, 153, 0.35)'
              : '1px solid rgba(16, 185, 129, 0.32)',
            background: isDark
              ? 'rgba(6, 78, 59, 0.25)'
              : 'rgba(236, 253, 245, 0.9)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Quote size={12} color="#10b981" style={{ flexShrink: 0 }} />
            <span
              style={{
                flex: 1,
                fontStyle: 'italic',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={selectedQuote}
            >
              «{selectedQuote}»
            </span>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 20, height: 20 }}
              onClick={() => onChangeSelectedQuote('')}
              title="Сбросить выделенную цитату"
            >
              <X size={12} />
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            <button
              type="button"
              data-testid="split-doc-quote-to-seed-btn"
              className="popup-chip active"
              style={{ fontSize: 11 }}
              onClick={handlePlantRawQuote}
              title="Мгновенно вынести цитату на холст как Эфирный побег с якорем на файл (0 токенов)"
            >
              <Sprout size={11} /> Цитату в побег
            </button>

            {hasAiProvider && (
              <button
                type="button"
                data-testid="split-doc-quote-crystallize-btn"
                className="popup-chip"
                style={{ fontSize: 11 }}
                disabled={isBusy}
                onClick={() => void handleCrystallizeQuoteWithAi()}
                title="Кристаллизовать суть выделенного абзаца в лаконичные Эфирные побеги"
              >
                <Sparkles size={11} /> Выжать тезис
              </button>
            )}

            {hasAiProvider && settings.aiContextualChatEnabled && (
              <button
                type="button"
                data-testid="split-doc-quote-to-dialogue-btn"
                className="popup-chip"
                style={{ fontSize: 11 }}
                onClick={handleAskQuoteInDialogue}
                title="Обсудить этот фрагмент в шторке «✦ Диалог у ветви»"
              >
                <MessageSquare size={11} /> В диалог
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. Действия над документом: AI-сомыслитель (если доступен) или 0-token кнопка «Фрагмент» для PDF/сканов */}
      {hasAiProvider ? (
        <div
          data-testid="split-doc-ai-bar"
          style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}
        >
          <button
            type="button"
            data-testid="split-doc-extract-ghosts-btn"
            className="popup-chip"
            style={{ fontSize: 11 }}
            disabled={isBusy || (!hasTextLayer && !selectedQuote)}
            onClick={() => void handleExtractDocumentToGhosts()}
            title="Бережно разобрать документ в 2–4 Эфирных побега у ветви без свалки в основном графе"
          >
            <Sparkles size={11} /> В побеги
          </button>

          <button
            type="button"
            data-testid="split-doc-create-submap-btn"
            className="popup-chip"
            style={{ fontSize: 11 }}
            disabled={isBusy || (!hasTextLayer && !selectedQuote)}
            onClick={() => void handleBuildLinkedSubmap()}
            title="Собрать структуру документа в отдельную связанную подкарту (Sub-map) с живыми корнями"
          >
            <MapIcon size={11} />{' '}
            {submapCreatedTitle ? '✓ В подкарте' : 'В подкарту'}
          </button>

          <button
            type="button"
            data-testid="split-doc-verify-branch-btn"
            className="popup-chip"
            style={{ fontSize: 11 }}
            disabled={isBusy || (!hasTextLayer && !selectedQuote)}
            onClick={() => void handleVerifyBranchAgainstDocument()}
            title="Сверить тезисы ветви с фактологией открытого документа (Скаут источников)"
          >
            <FileSearch size={11} /> Сверить ветвь
          </button>

          <button
            type="button"
            data-testid="split-doc-manual-quote-toggle"
            className={`popup-chip ${manualQuoteOpen ? 'active' : ''}`}
            style={{ fontSize: 10.5, marginLeft: 'auto' }}
            onClick={() => setManualQuoteOpen((v) => !v)}
            title="Вставить фрагмент вручную (удобно при чтении PDF во встроенном фрейме)"
          >
            <Quote size={10} /> Фрагмент
          </button>
        </div>
      ) : (
        (!hasTextLayer || isPdfFile) && (
          <div
            data-testid="split-doc-offline-quote-bar"
            style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}
          >
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Офлайн-цитирование (0 токенов)
            </span>
            <button
              type="button"
              data-testid="split-doc-manual-quote-toggle"
              className={`popup-chip ${manualQuoteOpen ? 'active' : ''}`}
              style={{ fontSize: 10.5, marginLeft: 'auto' }}
              onClick={() => setManualQuoteOpen((v) => !v)}
              title="Вставить фрагмент вручную и вынести в Эфирный побег (0 токенов, удобно для PDF и Air-Gapped)"
            >
              <Quote size={10} /> Фрагмент
            </button>
          </div>
        )
      )}

      {hasAiProvider && !hasTextLayer && !selectedQuote && !manualQuoteOpen && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          Текстовый слой не обнаружен (скан или внешний PDF-фрейм) — нажмите «Фрагмент», чтобы вставить цитату.
        </div>
      )}

      {manualQuoteOpen && (
        <div style={{ display: 'flex', gap: 5 }}>
          <input
            type="text"
            data-testid="split-doc-manual-quote-input"
            aria-label="Цитата из документа"
            className="input-control"
            style={{ flex: 1, height: 28, fontSize: 11.5 }}
            placeholder="Вставьте абзац или цитату из документа…"
            value={manualQuoteDraft}
            onChange={(e) => setManualQuoteDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && manualQuoteDraft.trim()) {
                e.preventDefault();
                onChangeSelectedQuote(manualQuoteDraft);
                setManualQuoteDraft('');
                setManualQuoteOpen(false);
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 28, fontSize: 11, padding: '0 10px' }}
            disabled={!manualQuoteDraft.trim()}
            onClick={() => {
              onChangeSelectedQuote(manualQuoteDraft);
              setManualQuoteDraft('');
              setManualQuoteOpen(false);
            }}
          >
            Выбрать
          </button>
        </div>
      )}

      {errorFeedback && (
        <div
          data-testid="split-doc-error-feedback"
          role="alert"
          style={{
            fontSize: 11,
            color: isDark ? '#fca5a5' : '#b91c1c',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <span style={{ flex: 1 }}>⚠ {errorFeedback}</span>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 18, height: 18 }}
            onClick={() => setErrorFeedback(null)}
            title="Скрыть ошибку"
          >
            <X size={11} />
          </button>
        </div>
      )}

      {statusFeedback && (
        <div
          data-testid="split-doc-status-feedback"
          style={{
            fontSize: 11,
            color: '#10b981',
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <Check size={11} /> {statusFeedback}
        </div>
      )}
    </div>
  );
};
