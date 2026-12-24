// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import {
  ArrowUpRight,
  Check,
  Compass,
  Crosshair,
  EyeOff,
  Plus,
  ShieldAlert,
  Sparkles,
  Sprout,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { computeAssumptionStressTestImpact } from '../../core/model/cognitiveGrounding';
import { getNodeContent, resolveContentDisplaySummary } from '../../core/model/content';
import { createId } from '../../core/model/document';
import {
  buildDeterministicWeIntentionCandidates,
  resolveActiveGoalLabel,
} from '../../core/model/horizon';
import {
  DEFAULT_WORKSPACE_ID,
  type FieldGhostProposal,
  type HorizonPossibility,
  type ParticipantFacet,
  type SeedPlantingMode,
  type WeIntentionCandidateDraft,
  type Workspace,
} from '../../core/model/types';
import {
  setHorizonSpotlightNodeIds,
  useAllowedCoThinkingProviders,
  useAllowedHorizonProjectors,
} from '../../core/plugins/registry';
import type {
  FieldParticipantPresence,
  LocalParticipantIdentity,
} from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import { HorizonCompassGlyph } from '../common/IntentionGlyphs';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { useAppSettings } from '../../core/store/appSettingsStore';

const PRESET_CONTEXT_SURFACES = [
  'Повседневность',
  'Доход и экономика',
  'Инженерия и ПО',
  'Сообщество',
  'Обучение',
] as const;

export interface HorizonSurfaceSheetProps {
  editor: EditorController;
  workspaces: Workspace[];
  currentWorkspaceId: string;
  localParticipant?: LocalParticipantIdentity;
  circleParticipants?: FieldParticipantPresence[];
  pickingRootNodes: boolean;
  pickedNodeIds: string[];
  onTogglePickingRootNodes: () => void;
  onChangePickedNodeIds: (nodeIds: string[]) => void;
  onSproutPossibility: (params: {
    possibility: HorizonPossibility;
    targetWorkspaceId: string;
    plantingMode: SeedPlantingMode;
  }) => Promise<void> | void;
  onOpenSpawnedMap: (mapId: string) => void;
  onOpenRootsPopover?: () => void;
  onPublishFieldProposals?: (proposals: FieldGhostProposal[]) => void;
  onClose: () => void;
}

export const HorizonSurfaceSheet: React.FC<HorizonSurfaceSheetProps> = ({
  editor,
  workspaces,
  currentWorkspaceId,
  localParticipant,
  circleParticipants,
  pickingRootNodes,
  pickedNodeIds,
  onTogglePickingRootNodes,
  onChangePickedNodeIds,
  onSproutPossibility,
  onOpenSpawnedMap,
  onOpenRootsPopover,
  onPublishFieldProposals,
  onClose,
}) => {
  const { t, format } = useLanguage();
  const doc = useStore(editor.store, (s) => s.doc);
  const assumptionStressTestNodeId = useStore(editor.store, (s) => s.assumptionStressTestNodeId);
  const localPreviewVariantByNodeId = useStore(
    editor.store,
    (s) => s.localPreviewVariantByNodeId,
  );
  const stressImpact = useMemo(
    () =>
      computeAssumptionStressTestImpact(
        doc,
        assumptionStressTestNodeId,
        localPreviewVariantByNodeId,
      ),
    [doc, assumptionStressTestNodeId, localPreviewVariantByNodeId],
  );
  const [redTeamBusyCardId, setRedTeamBusyCardId] = useState<string | null>(null);
  const [redTeamStatusNote, setRedTeamStatusNote] = useState<string | null>(null);
  const appSettings = useAppSettings();
  const projectors = useAllowedHorizonProjectors(doc);
  const coThinkers = useAllowedCoThinkingProviders(doc, appSettings.preferredAiProviderId);

  const horizon = doc.meta.horizon;
  const possibilities = horizon?.possibilities ?? [];
  const facets = horizon?.facets ?? [];
  const activeGoal = useMemo(() => resolveActiveGoalLabel(doc), [doc]);

  const effectiveLocalParticipant = useMemo<LocalParticipantIdentity>(
    () =>
      localParticipant ?? {
        participantId: 'local-author',
        name: doc.meta.author?.trim() || t('Автор'),
        color: '#0284c7',
      },
    [localParticipant, doc.meta.author, t],
  );

  const localExistingFacet = useMemo(
    () => facets.find((f) => f.participantId === effectiveLocalParticipant.participantId),
    [facets, effectiveLocalParticipant.participantId],
  );

  const [intentionDraft, setIntentionDraft] = useState(horizon?.intention ?? '');
  const [customGoalDraft, setCustomGoalDraft] = useState(horizon?.customGoal ?? '');
  const [facetDraft, setFacetDraft] = useState(localExistingFacet?.lensNote ?? '');
  const [facetEditorOpen, setFacetEditorOpen] = useState(false);
  const [contextDraft, setContextDraft] = useState(() => t('Повседневность'));
  const [titleDraft, setTitleDraft] = useState('');
  const [summaryDraft, setSummaryDraft] = useState('');
  const [showDormant, setShowDormant] = useState(false);

  const [sproutingCardId, setSproutingCardId] = useState<string | null>(null);
  const [sproutWorkspaceId, setSproutWorkspaceId] = useState(
    currentWorkspaceId || DEFAULT_WORKSPACE_ID,
  );
  const [sproutPlantingMode, setSproutPlantingMode] = useState<SeedPlantingMode>('soil-leaflets');

  const [projectingLoading, setProjectingLoading] = useState(false);
  const [projectorError, setProjectorError] = useState<string | null>(null);
  const [suggestedContexts, setSuggestedContexts] = useState<string[]>([]);
  const [crystallizingIntention, setCrystallizingIntention] = useState(false);
  const [intentionCandidates, setIntentionCandidates] = useState<WeIntentionCandidateDraft[]>([]);

  useEffect(() => {
    setIntentionDraft(doc.meta.horizon?.intention ?? '');
    setCustomGoalDraft(doc.meta.horizon?.customGoal ?? '');
  }, [doc.id, doc.meta.horizon?.intention, doc.meta.horizon?.customGoal]);

  useEffect(() => {
    setFacetDraft(localExistingFacet?.lensNote ?? '');
  }, [doc.id, localExistingFacet?.lensNote]);

  const isCollectiveCircle = (circleParticipants?.length ?? 0) > 1 || facets.length > 0;

  const commitLocalFacet = (nextNote: string) => {
    editor.upsertHorizonFacet({
      participantId: effectiveLocalParticipant.participantId,
      participantName: effectiveLocalParticipant.name,
      participantKind: 'human',
      color: effectiveLocalParticipant.color,
      lensNote: nextNote,
      opticId: localExistingFacet?.opticId,
    });
  };

  const resolveParticipantVisual = (
    participantId: string,
  ): { name: string; color: string; isAgent: boolean } => {
    if (participantId === effectiveLocalParticipant.participantId) {
      return {
        name: effectiveLocalParticipant.name,
        color: effectiveLocalParticipant.color,
        isAgent: false,
      };
    }
    const fromCircle = circleParticipants?.find((p) => p.participantId === participantId);
    if (fromCircle) {
      return {
        name: fromCircle.name,
        color: fromCircle.color,
        isAgent: fromCircle.kind === 'agent',
      };
    }
    const fromFacet: ParticipantFacet | undefined = facets.find(
      (f) => f.participantId === participantId,
    );
    if (fromFacet) {
      return {
        name: fromFacet.participantName,
        color: fromFacet.color,
        isAgent: fromFacet.participantKind === 'agent',
      };
    }
    return { name: t('Участник'), color: '#64748b', isAgent: false };
  };

  useEffect(() => {
    setSproutWorkspaceId(currentWorkspaceId || DEFAULT_WORKSPACE_ID);
  }, [currentWorkspaceId]);

  // При активном режиме добора корней подсвечиваем уже набранные узлы
  useEffect(() => {
    if (pickingRootNodes && pickedNodeIds.length > 0) {
      setHorizonSpotlightNodeIds(pickedNodeIds);
    } else if (pickingRootNodes) {
      setHorizonSpotlightNodeIds(null);
    }
  }, [pickingRootNodes, pickedNodeIds]);

  useEffect(() => {
    return () => {
      setHorizonSpotlightNodeIds(null);
    };
  }, []);

  const groupedByContext = useMemo(() => {
    const visible = possibilities.filter((p) => showDormant || p.state !== 'dormant');
    const map = new Map<string, HorizonPossibility[]>();
    for (const p of visible) {
      const key = p.contextSurface || t('Общий контекст');
      const list = map.get(key);
      if (list) list.push(p);
      else map.set(key, [p]);
    }
    return Array.from(map.entries());
  }, [possibilities, showDormant]);

  const dormantCount = useMemo(
    () => possibilities.filter((p) => p.state === 'dormant').length,
    [possibilities],
  );

  const resolveNodeLabel = (nodeId: string): { text: string; color: string } | null => {
    const node = doc.nodes[nodeId];
    if (!node) return null;
    const text =
      resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation)
        .replace(/\s+/g, ' ')
        .trim() || t('Узел');
    return { text, color: node.style.branchColor };
  };

  const handleAddPossibility = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = titleDraft.trim();
    if (!cleanTitle) return;
    editor.addHorizonPossibility({
      contextSurface: contextDraft.trim() || t('Общий контекст'),
      title: cleanTitle,
      summary: summaryDraft.trim() || undefined,
      sourceNodeIds: pickedNodeIds,
    });
    setTitleDraft('');
    setSummaryDraft('');
    if (pickingRootNodes) {
      onTogglePickingRootNodes();
    }
  };

  const primaryProjector = projectors[0];
  const crystallizerProjector = projectors.find((p) => Boolean(p.crystallizeWeIntention));
  const primaryCoThinker = coThinkers[0];
  const canCrystallizeIntention = Boolean(crystallizerProjector || primaryCoThinker);
  const canCrystallizeOffline =
    !canCrystallizeIntention && (Object.keys(doc.nodes).length > 0 || facets.length > 0);

  const handleCrystallizeWeIntention = async () => {
    if (!canCrystallizeIntention && !canCrystallizeOffline) return;
    setCrystallizingIntention(true);
    setProjectorError(null);
    try {
      const stylePolicy = {
        language: appSettings.aiResponseLanguage,
        density: appSettings.aiNodeDensity,
      };
      let candidates: WeIntentionCandidateDraft[] = [];
      if (crystallizerProjector?.crystallizeWeIntention) {
        candidates = await crystallizerProjector.crystallizeWeIntention({
          doc,
          facets,
          focusNodeIds: pickedNodeIds.length > 0 ? pickedNodeIds : undefined,
          stylePolicy,
        });
      } else if (primaryCoThinker) {
        const proposals = await primaryCoThinker.invokeOnField({
          doc,
          archetype: 'synthesizer',
          focusNodeIds: pickedNodeIds.length > 0 ? pickedNodeIds : doc.rootIds.slice(0, 1),
          facets,
          fieldPhase: 'convergence',
          intent: 'crystallize-intention',
          stylePolicy,
        });
        candidates = proposals.map((p) => ({
          id: p.id,
          intention: p.title,
          rationale: p.rationale,
          sourceNodeIds: p.sourceNodeIds,
        }));
      } else {
        candidates = buildDeterministicWeIntentionCandidates(doc);
      }
      const clean = candidates.filter((c) => Boolean(c.intention?.trim()));
      setIntentionCandidates(
        clean.length > 0 ? clean : buildDeterministicWeIntentionCandidates(doc),
      );
    } catch (err) {
      setProjectorError(
        err instanceof Error ? err.message : t('Не удалось кристаллизовать Мы-Намерение'),
      );
    } finally {
      setCrystallizingIntention(false);
    }
  };

  const handleFindHiddenAssumptions = async (card: HorizonPossibility) => {
    setRedTeamBusyCardId(card.id);
    setRedTeamStatusNote(null);
    setProjectorError(null);
    try {
      const focusIds =
        card.sourceNodeIds.length > 0 ? card.sourceNodeIds : doc.rootIds.slice(0, 1);
      const anchorId = focusIds[0] ?? doc.rootIds[0];
      let proposals: FieldGhostProposal[] = [];

      if (primaryCoThinker) {
        const raw = await primaryCoThinker.invokeOnField({
          doc,
          archetype: 'optic-holder',
          focusNodeIds: focusIds,
          facets,
          fieldPhase: 'convergence',
          intent: 'red-team-assumptions',
          promptNote: `Цель Горизонта: «${card.title}» (${card.contextSurface}). Найди 1–2 скрытых уязвимых допущения, при нарушении которых эта цель не сработает.`,
          stylePolicy: {
            language: appSettings.aiResponseLanguage,
            density: appSettings.aiNodeDensity,
          },
        });
        proposals = raw.slice(0, 2).map((p) => ({
          ...p,
          morphology: 'soil-seed' as const,
          anchorNodeId: p.anchorNodeId ?? anchorId,
          sourceNodeIds: p.sourceNodeIds?.length ? p.sourceNodeIds : focusIds,
        }));
      }

      if (proposals.length === 0) {
        const now = new Date().toISOString();
        proposals = [
          {
            id: createId({ entity: 'note', origin: 'crystallized', traits: ['free', 'note'] }),
            morphology: 'soil-seed',
            authorId: effectiveLocalParticipant.participantId,
            authorName: t('Проверка опор (Red Team)'),
            authorKind: 'human',
            authorColor: '#d97706',
            anchorNodeId: anchorId,
            sourceNodeIds: focusIds,
            title: format('Скрытое допущение для «{title}»: что должно остаться верным?', {
              title: card.title.slice(0, 36),
            }),
            rationale: t(
              'Сформулируйте неявное условие среды, ресурсов или поведения людей, без которого эта цель теряет опору.',
            ),
            createdAt: now,
          },
        ];
      }

      if (onPublishFieldProposals) {
        onPublishFieldProposals(proposals);
        setRedTeamStatusNote(
          format('Появилось {count} эфирных побега в почве — привьёте вручную при необходимости', {
            count: proposals.length,
          }),
        );
      } else {
        for (const proposal of proposals) {
          editor.graftFieldProposal(proposal, { mode: 'plant-as-seed' });
        }
        setRedTeamStatusNote(
          format('Добавлено {count} узлов проверки опор прямо в почву карты', {
            count: proposals.length,
          }),
        );
      }
    } catch (err) {
      setProjectorError(
        err instanceof Error ? err.message : t('Не удалось найти скрытые допущения'),
      );
    } finally {
      setRedTeamBusyCardId(null);
    }
  };

  const handleRunProjector = async () => {
    if (!primaryProjector) return;
    setProjectingLoading(true);
    setProjectorError(null);
    try {
      const drafts = await primaryProjector.projectKnowledgeToContext({
        doc,
        targetContext: contextDraft.trim() || t('Новый контекст'),
        focusNodeIds: pickedNodeIds.length > 0 ? pickedNodeIds : undefined,
      });
      for (const d of drafts) {
        editor.addHorizonPossibility({
          contextSurface: d.contextSurface || contextDraft.trim() || t('Новый контекст'),
          title: d.title,
          summary: d.summary,
          sourceNodeIds: d.sourceNodeIds,
          suggestedSeeds: d.suggestedSeeds,
        });
      }
    } catch (err) {
      setProjectorError(err instanceof Error ? err.message : t('Не удалось выполнить проекцию'));
    } finally {
      setProjectingLoading(false);
    }
  };

  const handleSuggestContexts = async () => {
    if (!primaryProjector?.suggestContextSurfaces) return;
    setProjectingLoading(true);
    setProjectorError(null);
    try {
      const items = await primaryProjector.suggestContextSurfaces({
        doc,
        focusNodeIds: pickedNodeIds.length > 0 ? pickedNodeIds : undefined,
      });
      setSuggestedContexts(items.map((i) => i.contextSurface).filter(Boolean));
    } catch (err) {
      setProjectorError(err instanceof Error ? err.message : t('Не удалось предложить контексты'));
    } finally {
      setProjectingLoading(false);
    }
  };

  return (
    <aside
      className="floating-panel horizon-surface-sheet"
      aria-label={t('Поверхность Горизонта и Намерения')}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <header className="horizon-sheet-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span className="horizon-header-badge">
            <HorizonCompassGlyph size={17} family={appSettings.intentionGlyphFamily} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.2 }}>
              {t('Намерение и Горизонт')}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {t('Проекция знаний на контексты и образы будущего')}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {onOpenRootsPopover && (
            <button
              type="button"
              className="btn"
              style={{ height: 27, fontSize: 11.5, padding: '0 8px' }}
              onClick={onOpenRootsPopover}
              title={t('Посмотреть или привить питающие корни из других карт')}
            >
              <Sprout size={13} />
              <span>{format('Корни ({count})', { count: doc.meta.rootOrigins?.length ?? 0 })}</span>
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            style={{ height: 28, minWidth: 28, padding: '0 6px' }}
            onClick={onClose}
            title={t('Закрыть панель Горизонта')}
            aria-label={t('Закрыть панель Горизонта')}
          >
            <X size={15} />
          </button>
        </div>
      </header>

      <div className="horizon-sheet-body">
        {/* БЛОК 1: Намерение (Призма Мы-Намерения + Личные грани) и активная Цель */}
        <section className="horizon-section">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              marginBottom: 4,
            }}
          >
            <label
              className="horizon-field-label"
              htmlFor="horizon-intention-input"
              style={{ margin: 0 }}
            >
              {isCollectiveCircle
                ? t('Мы-Намерение (общее ядро поля)')
                : t('Намерение (исходный вектор интереса)')}
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {canCrystallizeIntention && (
                <button
                  type="button"
                  data-testid="horizon-crystallize-intention-btn"
                  className="horizon-text-link"
                  disabled={crystallizingIntention}
                  onClick={() => void handleCrystallizeWeIntention()}
                  title={t(
                    'Синтезировать общее Мы-Намерение из личных граней участников и структуры карты без авто-перезаписи',
                  )}
                >
                  {crystallizingIntention ? t('✦ Синтез…') : t('✦ Кристаллизовать')}
                </button>
              )}
              {canCrystallizeOffline && (
                <button
                  type="button"
                  data-testid="horizon-crystallize-offline-btn"
                  className="horizon-text-link"
                  disabled={crystallizingIntention}
                  onClick={() => void handleCrystallizeWeIntention()}
                  title={t(
                    'Собрать варианты Намерения локально по структуре карты и граням (0 токенов, офлайн)',
                  )}
                >
                  {t('Собрать из карты')}
                </button>
              )}
              <button
                type="button"
                className="horizon-text-link"
                onClick={() => setFacetEditorOpen((v) => !v)}
                title={t('Обозначить личный ракурс или грань внимания внутри общего поля')}
              >
                {localExistingFacet
                  ? facetEditorOpen
                    ? t('Скрыть грань')
                    : t('Моя грань ✎')
                  : t('+ Моя грань')}
              </button>
            </div>
          </div>
          <input
            id="horizon-intention-input"
            type="text"
            className="horizon-input"
            placeholder={t('Например: Разобраться, как устроены блокчейн и криптовалюты…')}
            value={intentionDraft}
            onChange={(e) => setIntentionDraft(e.target.value)}
            onBlur={() => editor.setMapIntention(intentionDraft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
          />

          {intentionCandidates.length > 0 && (
            <div
              data-testid="horizon-intention-candidates"
              style={{
                marginTop: 7,
                padding: '7px 9px',
                borderRadius: 9,
                border: '1px solid rgba(167, 139, 250, 0.35)',
                background: 'rgba(139, 92, 246, 0.06)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 11,
                  fontWeight: 650,
                  color: 'var(--text-secondary)',
                }}
              >
                <span>{t('✦ Предложенные формулировки Мы-Намерения:')}</span>
                <button
                  type="button"
                  className="horizon-text-link"
                  onClick={() => {
                    setIntentionCandidates([]);
                    setHorizonSpotlightNodeIds(null);
                  }}
                >
                  {t('Скрыть')}
                </button>
              </div>

              {intentionCandidates.map((cand, idx) => (
                <div
                  key={cand.id ?? `intent-cand-${idx}`}
                  data-testid="horizon-intention-candidate-card"
                  onMouseEnter={() => {
                    if (cand.sourceNodeIds && cand.sourceNodeIds.length > 0) {
                      setHorizonSpotlightNodeIds(cand.sourceNodeIds);
                    }
                  }}
                  onMouseLeave={() => {
                    setHorizonSpotlightNodeIds(null);
                  }}
                  style={{
                    padding: '6px 8px',
                    borderRadius: 8,
                    background: 'var(--surface-elevated, rgba(255,255,255,0.65))',
                    border: '1px solid var(--border-subtle, rgba(148,163,184,0.22))',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{cand.intention}</div>
                  {cand.rationale && (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {cand.rationale}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      data-testid="horizon-draft-intention-btn"
                      className="popup-chip"
                      style={{ fontSize: 11 }}
                      onClick={() => {
                        setIntentionDraft(cand.intention);
                      }}
                    >
                      {t('✎ В поле')}
                    </button>
                    <button
                      type="button"
                      data-testid="horizon-accept-intention-btn"
                      className="popup-chip active"
                      style={{ fontSize: 11 }}
                      onClick={() => {
                        setIntentionDraft(cand.intention);
                        editor.setMapIntention(cand.intention);
                        setIntentionCandidates([]);
                        setHorizonSpotlightNodeIds(null);
                      }}
                    >
                      <Check size={11} /> {t('Принять')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {(facets.length > 0 || facetEditorOpen) && (
            <div style={{ marginTop: 7, display: 'flex', flexDirection: 'column', gap: 5 }}>
              {facets.length > 0 && (
                <div
                  className="horizon-facets-list"
                  style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}
                >
                  {facets.map((facet) => {
                    const isMine =
                      facet.participantId === effectiveLocalParticipant.participantId;
                    return (
                      <span
                        key={facet.participantId}
                        data-facet-participant-id={facet.participantId}
                        className="horizon-root-tag"
                        style={{
                          borderColor: `${facet.color}44`,
                          cursor: isMine ? 'pointer' : 'default',
                        }}
                        title={`${facet.participantName}${
                          facet.lensNote ? `: ${facet.lensNote}` : ''
                        }`}
                        onClick={() => {
                          if (isMine) setFacetEditorOpen(true);
                        }}
                      >
                        <span
                          className="horizon-root-dot"
                          style={{ background: facet.color }}
                        />
                        <span className="horizon-root-tag-text">
                          {facet.participantKind === 'agent' ? '✦ ' : ''}
                          <b>{facet.participantName}:</b>{' '}
                          {facet.lensNote || facet.opticId || t('в круге')}
                        </span>
                        {isMine && (
                          <button
                            type="button"
                            aria-label={t('Убрать мою грань намерения')}
                            onClick={(e) => {
                              e.stopPropagation();
                              setFacetDraft('');
                              editor.removeHorizonFacet(facet.participantId);
                              setFacetEditorOpen(false);
                            }}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}

              {facetEditorOpen && (
                <input
                  type="text"
                  aria-label={t('Личная грань намерения')}
                  className="horizon-input"
                  placeholder={t(
                    'Мой ракурс в поле (например: Архитектура, Экономика и риски, Оптика ТРИЗ)…',
                  )}
                  value={facetDraft}
                  onChange={(e) => setFacetDraft(e.target.value)}
                  onBlur={() => {
                    commitLocalFacet(facetDraft);
                    if (!facetDraft.trim()) setFacetEditorOpen(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitLocalFacet(facetDraft);
                      if (!facetDraft.trim()) setFacetEditorOpen(false);
                      e.currentTarget.blur();
                    }
                  }}
                />
              )}
            </div>
          )}

          <div style={{ marginTop: 8 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                marginBottom: 4,
              }}
            >
              <span className="horizon-field-label" style={{ margin: 0 }}>
                {t('Текущая Цель (выбранный ориентир на Горизонте)')}
              </span>
              {activeGoal && (
                <button
                  type="button"
                  className="horizon-text-link"
                  onClick={() => {
                    editor.setFocusedHorizonPossibility(null);
                    editor.setMapCustomGoal('');
                    setCustomGoalDraft('');
                  }}
                >
                  {t('Снять фокус')}
                </button>
              )}
            </div>

            {activeGoal?.possibility ? (
              <div className="horizon-active-goal-box">
                <Target size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 650 }}>{activeGoal.label}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {format('Контекст: {context}', {
                      context: t(activeGoal.possibility.contextSurface),
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <input
                type="text"
                aria-label={t('Своя формулировка цели')}
                className="horizon-input"
                placeholder={t('Необязательно — можно выбрать из карточек Горизонта ниже…')}
                value={customGoalDraft}
                onChange={(e) => setCustomGoalDraft(e.target.value)}
                onBlur={() => editor.setMapCustomGoal(customGoalDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  }
                }}
              />
            )}
          </div>
        </section>

        {/* БЛОК 2: Новая контекстная проекция */}
        <form className="horizon-section" onSubmit={handleAddPossibility}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              marginBottom: 5,
            }}
          >
            <span className="horizon-field-label" style={{ margin: 0 }}>
              {t('Поверхность контекста для проекции')}
            </span>
            {primaryProjector?.suggestContextSurfaces && (
              <button
                type="button"
                className="horizon-text-link"
                disabled={projectingLoading}
                onClick={() => void handleSuggestContexts()}
              >
                {t('✧ Предложить контексты')}
              </button>
            )}
          </div>

          <div className="horizon-context-chips">
            {[...PRESET_CONTEXT_SURFACES.map((c) => t(c)), ...suggestedContexts]
              .filter((v, idx, arr) => arr.indexOf(v) === idx)
              .map((ctxName) => (
                <button
                  key={ctxName}
                  type="button"
                  className={`popup-chip ${contextDraft === ctxName ? 'active' : ''}`}
                  style={{ fontSize: 11 }}
                  onClick={() => setContextDraft(ctxName)}
                >
                  {ctxName}
                </button>
              ))}
          </div>

          <input
            type="text"
            aria-label={t('Контекст проекции')}
            className="horizon-input"
            style={{ marginTop: 6 }}
            placeholder={t('Контекст (например: Садовое сообщество, Быт, Монетизация)…')}
            value={contextDraft}
            onChange={(e) => setContextDraft(e.target.value)}
          />

          {/* Питающие ветки-корни */}
          <div style={{ marginTop: 8 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                marginBottom: 4,
              }}
            >
              <span className="horizon-field-label" style={{ margin: 0 }}>
                {format('Питающие ветки карты ({count})', { count: pickedNodeIds.length })}
              </span>
              <button
                type="button"
                className={`popup-chip ${pickingRootNodes ? 'active' : ''}`}
                style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                onClick={onTogglePickingRootNodes}
                title={t(
                  'Кликайте по веткам на холсте, чтобы добавить или убрать их из корней возможности',
                )}
              >
                <Crosshair size={11} />
                <span>
                  {pickingRootNodes ? t('Готово (клик на холсте)') : t('Добрать на холсте')}
                </span>
              </button>
            </div>

            {pickedNodeIds.length > 0 ? (
              <div className="horizon-root-tags">
                {pickedNodeIds.map((nid) => {
                  const info = resolveNodeLabel(nid);
                  if (!info) return null;
                  return (
                    <span key={nid} className="horizon-root-tag">
                      <span
                        className="horizon-root-dot"
                        style={{ background: info.color }}
                      />
                      <span className="horizon-root-tag-text">{info.text}</span>
                      <button
                        type="button"
                        aria-label={format('Убрать корень {text}', { text: info.text })}
                        onClick={() =>
                          onChangePickedNodeIds(pickedNodeIds.filter((id) => id !== nid))
                        }
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : (
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {t('Опирается на всю карту целиком (или выделите конкретные ветки)')}
              </div>
            )}
          </div>

          <input
            type="text"
            aria-label={t('Образ возможности')}
            className="horizon-input"
            style={{ marginTop: 8 }}
            placeholder={t('Что становится возможным в этом контексте?')}
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
          />

          <input
            type="text"
            aria-label={t('Краткое пояснение возможности')}
            className="horizon-input"
            style={{ marginTop: 5 }}
            placeholder={t('Краткая гипотеза или заметка (необязательно)…')}
            value={summaryDraft}
            onChange={(e) => setSummaryDraft(e.target.value)}
          />

          {projectorError && (
            <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--danger)' }}>
              {projectorError}
            </div>
          )}
          {redTeamStatusNote && (
            <div
              data-testid="horizon-red-team-status"
              style={{ marginTop: 6, fontSize: 11.5, color: '#059669' }}
            >
              {redTeamStatusNote}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8 }}>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ flex: 1, height: 31, fontSize: 12 }}
              disabled={!titleDraft.trim()}
            >
              <Plus size={14} />
              <span>{t('На Горизонт')}</span>
            </button>

            {primaryProjector && (
              <button
                type="button"
                className="btn"
                style={{ height: 31, fontSize: 12 }}
                disabled={projectingLoading}
                onClick={() => void handleRunProjector()}
                title={t(primaryProjector.label)}
              >
                <Sparkles size={13} style={{ color: 'var(--accent)' }} />
                <span>{projectingLoading ? t('Проекция…') : t('Преломить ✧')}</span>
              </button>
            )}
          </div>
        </form>

        {/* БЛОК 3: Открывшиеся возможности по контекстам */}
        <section className="horizon-section" style={{ borderBottom: 'none', paddingBottom: 4 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 6,
            }}
          >
            <span className="horizon-field-label" style={{ margin: 0 }}>
              {format('Поверхность Горизонта ({count})', {
                count: possibilities.filter((p) => p.state !== 'dormant').length,
              })}
            </span>
            {dormantCount > 0 && (
              <button
                type="button"
                className="horizon-text-link"
                onClick={() => setShowDormant((v) => !v)}
              >
                {showDormant
                  ? t('Скрыть тень')
                  : format('В тени ({count})', { count: dormantCount })}
              </button>
            )}
          </div>

          {groupedByContext.length === 0 ? (
            <div className="horizon-empty-hint">
              <Compass size={20} style={{ opacity: 0.45 }} />
              <div>
                {t(
                  'Горизонт пока чист. Приложите знания этой карты к новому контексту выше, чтобы зафиксировать открывшиеся возможности.',
                )}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {groupedByContext.map(([ctxSurface, items]) => (
                <div key={ctxSurface} className="horizon-context-group">
                  <div className="horizon-context-group-title">{t(ctxSurface)}</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {items.map((card) => {
                      const isFocused =
                        horizon?.focusedPossibilityId === card.id || card.state === 'focused';
                      const isSprouted = card.state === 'sprouted';
                      const isDormant = card.state === 'dormant';
                      const isSproutExpanded = sproutingCardId === card.id;
                      const resonatingIds = card.resonatingParticipantIds ?? [];
                      const isLocalResonating = resonatingIds.includes(
                        effectiveLocalParticipant.participantId,
                      );
                      const resonatingVisuals = resonatingIds.map((pid) => ({
                        pid,
                        ...resolveParticipantVisual(pid),
                      }));
                      const resonanceTooltip =
                        resonatingVisuals.length > 0
                          ? format('В резонансе: {names}', {
                              names: resonatingVisuals.map((v) => v.name).join(', '),
                            })
                          : t(
                              'Отметить созвучие своей орбитой присутствия (без голосования баллами)',
                            );

                      return (
                        <div
                          key={card.id}
                          data-horizon-card-id={card.id}
                          className={`horizon-card ${isFocused ? 'is-focused' : ''} ${
                            isSprouted ? 'is-sprouted' : ''
                          } ${isDormant ? 'is-dormant' : ''}`}
                          onMouseEnter={() => {
                            if (!pickingRootNodes && card.sourceNodeIds.length > 0) {
                              setHorizonSpotlightNodeIds(card.sourceNodeIds);
                            }
                          }}
                          onMouseLeave={() => {
                            if (!pickingRootNodes) {
                              setHorizonSpotlightNodeIds(null);
                            }
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              justifyContent: 'space-between',
                              gap: 6,
                            }}
                          >
                            <div style={{ fontSize: 12.5, fontWeight: 650, lineHeight: 1.3 }}>
                              {card.title}
                            </div>
                            {isFocused && <span className="badge">{t('✧ Цель')}</span>}
                            {isSprouted && !isFocused && (
                              <span
                                className="badge"
                                style={{
                                  background: 'rgba(16, 185, 129, 0.16)',
                                  color: '#10b981',
                                }}
                              >
                                {t('🌱 Росток')}
                              </span>
                            )}
                          </div>

                          {stressImpact?.affectedPossibilityIds.includes(card.id) && (
                            <div
                              data-testid="horizon-card-stress-warning"
                              style={{
                                marginTop: 5,
                                padding: '5px 8px',
                                borderRadius: 7,
                                fontSize: 11,
                                lineHeight: 1.35,
                                background: 'rgba(245, 158, 11, 0.14)',
                                border: '1px dashed rgba(217, 119, 6, 0.65)',
                                color: '#b45309',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                              }}
                            >
                              <ShieldAlert size={13} style={{ flexShrink: 0 }} />
                              <span>
                                <strong>{t('Теряет опору')}</strong>{' '}
                                {format('при отказе от допущения «{text}»', {
                                  text: doc.nodes[stressImpact.testedNodeId]?.text ?? t('узел'),
                                })}
                                {isFocused ? ' (Keystone Assumption)' : ''}
                              </span>
                            </div>
                          )}

                          {card.summary && (
                            <div
                              style={{
                                fontSize: 11.5,
                                color: 'var(--text-secondary)',
                                marginTop: 3,
                                lineHeight: 1.35,
                              }}
                            >
                              {card.summary}
                            </div>
                          )}

                          {card.sourceNodeIds.length > 0 && (
                            <div className="horizon-root-tags" style={{ marginTop: 5 }}>
                              {card.sourceNodeIds.map((nid) => {
                                const info = resolveNodeLabel(nid);
                                if (!info) return null;
                                return (
                                  <span key={nid} className="horizon-root-tag is-readonly">
                                    <span
                                      className="horizon-root-dot"
                                      style={{ background: info.color }}
                                    />
                                    <span className="horizon-root-tag-text">{info.text}</span>
                                  </span>
                                );
                              })}
                            </div>
                          )}

                          <div className="horizon-card-actions">
                            <button
                              type="button"
                              className={`popup-chip ${isFocused ? 'active' : ''}`}
                              style={{ fontSize: 11 }}
                              onClick={() =>
                                editor.setFocusedHorizonPossibility(isFocused ? null : card.id)
                              }
                            >
                              {isFocused ? (
                                <>
                                  <Check size={11} /> {t('Цель')}
                                </>
                              ) : (
                                t('Сделать целью')
                              )}
                            </button>

                            <button
                              type="button"
                              aria-pressed={isLocalResonating}
                              data-resonance-card-id={card.id}
                              className={`popup-chip ${isLocalResonating ? 'active' : ''}`}
                              style={{
                                fontSize: 11,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                              title={resonanceTooltip}
                              onClick={() =>
                                editor.toggleHorizonPossibilityResonance(
                                  card.id,
                                  effectiveLocalParticipant.participantId,
                                )
                              }
                            >
                              <span>⚭</span>
                              {resonatingVisuals.length > 0 ? (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                  }}
                                >
                                  {resonatingVisuals.slice(0, 5).map((vis, idx) => (
                                    <span
                                      key={vis.pid}
                                      data-resonance-orbit-id={vis.pid}
                                      style={{
                                        width: 8,
                                        height: 8,
                                        borderRadius: '50%',
                                        backgroundColor: vis.color,
                                        boxShadow: '0 0 0 1.5px var(--surface-elevated, #ffffff)',
                                        marginLeft: idx === 0 ? 0 : -2,
                                        display: 'inline-block',
                                      }}
                                    />
                                  ))}
                                </span>
                              ) : (
                                <span>{t('Созвучно')}</span>
                              )}
                            </button>

                            {isSprouted && card.spawnedMapId ? (
                              <button
                                type="button"
                                className="popup-chip active"
                                style={{ fontSize: 11 }}
                                onClick={() => onOpenSpawnedMap(card.spawnedMapId!)}
                              >
                                <span>{t('Открыть росток')}</span>
                                <ArrowUpRight size={11} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={`popup-chip ${isSproutExpanded ? 'active' : ''}`}
                                style={{ fontSize: 11 }}
                                onClick={() =>
                                  setSproutingCardId(isSproutExpanded ? null : card.id)
                                }
                              >
                                <Sprout size={11} />
                                <span>{t('Прорастить ✧')}</span>
                              </button>
                            )}

                            {isFocused && (
                              <button
                                type="button"
                                data-testid="horizon-red-team-assumptions-btn"
                                className="popup-chip"
                                style={{ fontSize: 11 }}
                                disabled={redTeamBusyCardId === card.id}
                                title={t(
                                  'System 2 Red Team: найти 1–2 упущенных скрытых допущения в эфирном слое почвы',
                                )}
                                onClick={() => void handleFindHiddenAssumptions(card)}
                              >
                                <ShieldAlert size={11} />
                                <span>
                                  {redTeamBusyCardId === card.id
                                    ? t('Ищем льдину…')
                                    : t('Найти скрытое допущение')}
                                </span>
                              </button>
                            )}

                            <div style={{ marginLeft: 'auto', display: 'flex', gap: 2 }}>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ height: 24, minWidth: 24, padding: '0 4px' }}
                                title={isDormant ? t('Вернуть из тени') : t('Увести в тень')}
                                onClick={() =>
                                  editor.updateHorizonPossibility(card.id, {
                                    state: isDormant ? 'latent' : 'dormant',
                                  })
                                }
                              >
                                <EyeOff size={12} />
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ height: 24, minWidth: 24, padding: '0 4px' }}
                                title={t('Удалить карточку возможности')}
                                onClick={() => editor.removeHorizonPossibility(card.id)}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>

                          {isSproutExpanded && (
                            <div className="horizon-sprout-drawer">
                              <div className="horizon-field-label">
                                {t('Целевое пространство')}
                              </div>
                              <select
                                aria-label={t('Целевое пространство для новой карты')}
                                className="horizon-input"
                                value={sproutWorkspaceId}
                                onChange={(e) => setSproutWorkspaceId(e.target.value)}
                              >
                                {workspaces.map((ws) => (
                                  <option key={ws.id} value={ws.id}>
                                    {ws.icon} {ws.name}
                                  </option>
                                ))}
                              </select>

                              <div className="horizon-field-label" style={{ marginTop: 6 }}>
                                {t('Способ посева питающих корней')}
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                {(
                                  [
                                    {
                                      id: 'soil-leaflets',
                                      label: t('Семенами-листками в почву холста'),
                                    },
                                    {
                                      id: 'initial-branches',
                                      label: t('Стартовыми органическими ветвями'),
                                    },
                                    {
                                      id: 'roots-only',
                                      label: t('Чистый холст + корневой мост в шапке'),
                                    },
                                  ] as Array<{ id: SeedPlantingMode; label: string }>
                                ).map((opt) => (
                                  <label
                                    key={opt.id}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 6,
                                      fontSize: 11.5,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <input
                                      type="radio"
                                      name={`sprout-mode-${card.id}`}
                                      checked={sproutPlantingMode === opt.id}
                                      onChange={() => setSproutPlantingMode(opt.id)}
                                    />
                                    <span>{opt.label}</span>
                                  </label>
                                ))}
                              </div>

                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ width: '100%', height: 30, fontSize: 12, marginTop: 8 }}
                                onClick={() => {
                                  setSproutingCardId(null);
                                  void onSproutPossibility({
                                    possibility: card,
                                    targetWorkspaceId: sproutWorkspaceId,
                                    plantingMode: sproutPlantingMode,
                                  });
                                }}
                              >
                                <Sprout size={13} />
                                <span>{t('Создать связанное пространство →')}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};
