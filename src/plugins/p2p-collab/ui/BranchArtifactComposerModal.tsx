// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { FileText, Sparkles, X, Zap } from 'lucide-react';
import React from 'react';
import type {
  AttachedFile,
  BranchArtifactFormat,
  MapDocument,
} from '../../../core/model/types';
import { useAllowedArtifactSynthesizers } from '../../../core/plugins/registry';
import type { EditorController } from '../../../core/store/editorStore';
import {
  branchArtifactComposerStore,
  closeBranchArtifactComposer,
  compileBranchArtifactToSplitScreen,
  setBranchArtifactCustomInstruction,
  setBranchArtifactFormat,
} from '../branchArtifactStore';

const ARTIFACT_FORMATS: ReadonlyArray<{
  id: BranchArtifactFormat;
  label: string;
  hint: string;
}> = [
  {
    id: 'executive-brief',
    label: '📋 Резюме / Конспект',
    hint: 'Связная выжимка тезисов ветви, заметок и перекрёстных связей',
  },
  {
    id: 'rfc-spec',
    label: '🏗 RFC / Спецификация',
    hint: 'Назначение, архитектура, системные зависимости и открытые вопросы',
  },
  {
    id: 'adr-decision',
    label: '⚖️ ADR Решение',
    hint: 'Architecture Decision Record: контекст, принятое решение и последствия',
  },
  {
    id: 'action-plan',
    label: '✅ План действий',
    hint: 'Исполнимый чеклист задач GFM (`- [ ]`) по иерархии ветви',
  },
];

export interface BranchArtifactComposerModalProps {
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  onOpenAttachedFiles?: (
    files: AttachedFile[],
    activeIndex: number,
    sourceLabel?: string,
  ) => void;
}

export const BranchArtifactComposerModal: React.FC<BranchArtifactComposerModalProps> = ({
  doc,
  editor,
  isDark,
  onOpenAttachedFiles,
}) => {
  const composer = useStore(branchArtifactComposerStore, (s) => s);
  const allowedSynthesizers = useAllowedArtifactSynthesizers(doc);

  if (!composer.open || composer.mapId !== doc.id) {
    return null;
  }

  const isAirGapped = (doc.settings.aiAccessPolicy ?? 'enabled') === 'air-gapped';
  const hasAiSynthesizer = !isAirGapped && allowedSynthesizers.length > 0;
  const anchorNode = composer.focusNodeIds[0]
    ? doc.nodes[composer.focusNodeIds[0]]
    : undefined;
  const scopeLabel =
    composer.focusNodeIds.length > 1
      ? `${composer.focusNodeIds.length} выбранных ветвей`
      : anchorNode?.text?.trim() || doc.meta.title || 'Ветвь';

  return (
    <div
      data-testid="branch-artifact-composer-modal"
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        top: 84,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 44,
        pointerEvents: 'auto',
        width: 'min(450px, calc(100vw - 28px))',
        padding: '12px 14px',
        borderRadius: 14,
        border: isDark
          ? '1px solid rgba(56, 189, 248, 0.35)'
          : '1px solid rgba(2, 132, 199, 0.28)',
        background: isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.98)',
        backdropFilter: 'blur(16px)',
        boxShadow: '0 18px 44px rgba(15, 23, 42, 0.24)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <FileText size={16} color="#0ea5e9" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              Собрать ветвь в документ (Split-Screen)
            </div>
            <div
              style={{
                fontSize: 11,
                color: 'var(--text-muted)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              Опора: «{scopeLabel}»
            </div>
          </div>
        </div>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 26, height: 26 }}
          onClick={() => closeBranchArtifactComposer()}
          title="Закрыть (Esc)"
        >
          <X size={14} />
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {ARTIFACT_FORMATS.map((fmt) => (
          <button
            key={fmt.id}
            type="button"
            data-testid={`artifact-format-${fmt.id}`}
            className={`popup-chip ${composer.format === fmt.id ? 'active' : ''}`}
            style={{ fontSize: 11.5 }}
            disabled={composer.busy}
            onClick={() => setBranchArtifactFormat(fmt.id)}
            title={fmt.hint}
          >
            {fmt.label}
          </button>
        ))}
      </div>

      <input
        type="text"
        data-testid="branch-artifact-instruction-input"
        aria-label="Дополнительный акцент для документа"
        className="input-control"
        style={{ height: 30, fontSize: 12 }}
        placeholder="Акцент сборки (необязательно, например: для ревью безопасности)…"
        value={composer.customInstruction}
        disabled={composer.busy}
        onChange={(e) => setBranchArtifactCustomInstruction(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            closeBranchArtifactComposer();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            void compileBranchArtifactToSplitScreen({
              editor,
              mode: hasAiSynthesizer ? 'ai' : 'structural',
              onOpenAttachedFiles,
            });
          }
        }}
      />

      {composer.error && (
        <div style={{ fontSize: 11.5, color: 'var(--danger)' }}>{composer.error}</div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 7,
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          data-testid="branch-artifact-structural-btn"
          className="popup-chip"
          style={{ fontSize: 11.5, height: 30 }}
          disabled={composer.busy}
          onClick={() => {
            void compileBranchArtifactToSplitScreen({
              editor,
              mode: 'structural',
              onOpenAttachedFiles,
            });
          }}
          title="Мгновенно собрать структурный Markdown по ветви, заметкам и связям офлайн за 0 токенов"
        >
          <Zap size={12} /> Структурно (0 токенов)
        </button>

        {hasAiSynthesizer && (
          <button
            type="button"
            data-testid="branch-artifact-ai-btn"
            className="btn btn-primary"
            style={{ height: 30, fontSize: 12, padding: '0 12px' }}
            disabled={composer.busy}
            onClick={() => {
              void compileBranchArtifactToSplitScreen({
                editor,
                mode: 'ai',
                onOpenAttachedFiles,
              });
            }}
            title="Синтезировать связный чистовой документ с помощью активного AI-сомыслителя и открыть в Split-Screen"
          >
            <Sparkles size={13} />
            <span>{composer.busy ? 'Сборка…' : 'Собрать с AI → Split'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
