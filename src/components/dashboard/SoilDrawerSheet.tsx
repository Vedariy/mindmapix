// SPDX-License-Identifier: MIT

import { Check, Search, Sparkles, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../../core/model/interfaceLanguage';
import {
  extractMapValenceHooks,
  extractSummaryValenceHooks,
  isSystemOneAllowedForValencePolicy,
  matchSoilSeedsToHooks,
} from '../../core/model/soilAndValences';
import type {
  MapSummary,
  SoilSeed,
  SoilValenceHook,
  SoilValenceMatch,
  SoilValenceReactionKind,
  WorkspaceViewMode,
} from '../../core/model/types';
import { formatLexiconString } from '../../core/model/uiLexicon';
import {
  resolveAllowedSystemOneProviders,
  useActiveUiLexicon,
} from '../../core/plugins/registry';
import { useAppSettings } from '../../core/store/appSettingsStore';
import {
  useCreateMapMutation,
  useDeleteSoilSeedMutation,
  useDropSoilSeedMutation,
  useGraftSoilSeedToMapMutation,
  useUpdateSoilSeedMutation,
} from '../../io/queries/mapQueries';
import { mapRepository } from '../../io/storage/mapRepository';
import { EmergenceGlyph, SoilSeedGlyph } from '../common/IntentionGlyphs';

export interface SoilDrawerSheetProps {
  open: boolean;
  onClose: () => void;
  seeds: readonly SoilSeed[];
  maps: readonly MapSummary[];
  targetWorkspaceId: string;
  onOpenMap: (
    mapId: string,
    options?: {
      openRootGuideInSplit?: boolean;
      openHorizonOnEntry?: boolean;
      focusNodeId?: string;
    },
  ) => void;
}

const REACTION_META: Record<
  SoilValenceReactionKind,
  { badge: string; className: string; hint: string }
> = {
  supports: {
    badge: '+ Подкрепляет',
    className: 'is-supports',
    hint: 'Откликается на открытый вопрос или Намерение карты',
  },
  counterexample: {
    badge: '⚡ Проверка опоры',
    className: 'is-counter',
    hint: 'Создаёт продуктивное трение или контрпример к допущению',
  },
  bridge: {
    badge: '✧ Межкартовый мост',
    className: 'is-bridge',
    hint: 'Связывает два пространства горизонтальной преемственностью',
  },
};

/**
 * Поисковый и резонансный слой буфера «Импульсы» (Zero-Guilt: без счётчиков долга и дедлайнов).
 * Подтягивает локальные крючки валентности из карт (с соблюдением `aiAccessPolicy === 'air-gapped'`),
 * показывает найденные смысловые резонансы и позволяет в 1 клик встроить импульс в карту или развернуть в новую.
 */
export const SoilDrawerSheet: React.FC<SoilDrawerSheetProps> = ({
  open,
  onClose,
  seeds,
  maps,
  targetWorkspaceId,
  onOpenMap,
}) => {
  const { t, format, locale } = useLanguage();
  const appSettings = useAppSettings();
  const lex = useActiveUiLexicon();
  const dropSeedMutation = useDropSoilSeedMutation();
  const updateSeedMutation = useUpdateSoilSeedMutation();
  const deleteSeedMutation = useDeleteSoilSeedMutation();
  const graftSeedMutation = useGraftSoilSeedToMapMutation();
  const createMapMutation = useCreateMapMutation();

  const [newSeedText, setNewSeedText] = useState('');
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'active' | 'grafted' | 'all'>('active');
  const [manualGraftSeedId, setManualGraftSeedId] = useState<string | null>(null);
  const [deepHooks, setDeepHooks] = useState<SoilValenceHook[] | null>(null);
  const [vectorState, setVectorState] = useState<{
    seedVectors: Map<string, number[]>;
    hookVectors: Map<string, number[]>;
  }>({
    seedVectors: new Map(),
    hookVectors: new Map(),
  });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  // Фоновая гидратация глубоких крючков валентности (`? вопросы`, `Допущения`, `✧ Цели`) со строгим соблюдением `aiAccessPolicy`
  useEffect(() => {
    if (!open || maps.length === 0) {
      setDeepHooks(null);
      return;
    }
    let cancelled = false;

    const hydrate = async () => {
      const collectedHooks: SoilValenceHook[] = [];
      const nextSeedVecs = new Map<string, number[]>();
      const nextHookVecs = new Map<string, number[]>();

      const recentMaps = maps.slice(0, 30);
      for (const summary of recentMaps) {
        if (cancelled) return;
        const loaded = await mapRepository.loadMapWithAssets(summary.id);
        if (!loaded) {
          collectedHooks.push(...extractSummaryValenceHooks(summary));
          continue;
        }
        const doc = loaded.document;
        const docHooks = extractMapValenceHooks(doc);
        collectedHooks.push(...docHooks);

        // Строгий приватный барьер: карты с `air-gapped` никогда не вызывают AI-провайдеров
        const allowedProviders = resolveAllowedSystemOneProviders(doc);
        const embedProvider = allowedProviders.find(
          (p) =>
            typeof p.embedTexts === 'function' &&
            (p.isConfigured ? p.isConfigured() : true) &&
            isSystemOneAllowedForValencePolicy(doc.settings.aiAccessPolicy, p.locality),
        );

        if (embedProvider?.embedTexts && docHooks.length > 0) {
          const modelSig = `${embedProvider.id}:${embedProvider.locality ?? 'local'}`;
          const missingHooks: SoilValenceHook[] = [];
          for (const h of docHooks) {
            const cached = await mapRepository.getValenceVector(`hook:${h.hookId}`, modelSig);
            if (cached) {
              nextHookVecs.set(h.hookId, cached);
            } else {
              missingHooks.push(h);
            }
          }
          if (missingHooks.length > 0 && !cancelled) {
            try {
              const vecs = await embedProvider.embedTexts({
                texts: missingHooks.map((h) => h.text),
              });
              for (let i = 0; i < missingHooks.length; i += 1) {
                const vec = vecs[i];
                const h = missingHooks[i];
                if (h && vec && vec.length > 0) {
                  nextHookVecs.set(h.hookId, vec);
                  await mapRepository.saveValenceVector({
                    entityKey: `hook:${h.hookId}`,
                    modelSignature: modelSig,
                    vector: vec,
                  });
                }
              }
            } catch {
              // Graceful fallback на детерминированный морфологический индекс
            }
          }

          const activeSeeds = seeds.filter((s) => s.state === 'active').slice(0, 25);
          const missingSeeds: SoilSeed[] = [];
          for (const s of activeSeeds) {
            if (nextSeedVecs.has(s.id)) continue;
            const cached = await mapRepository.getValenceVector(`seed:${s.id}`, modelSig);
            if (cached) {
              nextSeedVecs.set(s.id, cached);
            } else {
              missingSeeds.push(s);
            }
          }
          if (missingSeeds.length > 0 && !cancelled) {
            try {
              const vecs = await embedProvider.embedTexts({
                texts: missingSeeds.map((s) => s.text),
              });
              for (let i = 0; i < missingSeeds.length; i += 1) {
                const vec = vecs[i];
                const s = missingSeeds[i];
                if (s && vec && vec.length > 0) {
                  nextSeedVecs.set(s.id, vec);
                  await mapRepository.saveValenceVector({
                    entityKey: `seed:${s.id}`,
                    modelSignature: modelSig,
                    vector: vec,
                  });
                }
              }
            } catch {
              // Graceful fallback
            }
          }
        }
      }

      if (!cancelled) {
        setDeepHooks(collectedHooks);
        setVectorState({
          seedVectors: nextSeedVecs,
          hookVectors: nextHookVecs,
        });
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [open, maps, seeds]);

  const effectiveHooks = useMemo<SoilValenceHook[]>(() => {
    if (deepHooks) return deepHooks;
    const out: SoilValenceHook[] = [];
    for (const m of maps) {
      out.push(...extractSummaryValenceHooks(m));
    }
    return out;
  }, [deepHooks, maps]);

  const matches = useMemo<SoilValenceMatch[]>(
    () =>
      matchSoilSeedsToHooks(seeds, effectiveHooks, {
        seedVectors: vectorState.seedVectors,
        hookVectors: vectorState.hookVectors,
      }),
    [seeds, effectiveHooks, vectorState],
  );

  const seedById = useMemo(() => {
    const m = new Map<string, SoilSeed>();
    for (const s of seeds) m.set(s.id, s);
    return m;
  }, [seeds]);

  const matchesBySeedId = useMemo(() => {
    const m = new Map<string, SoilValenceMatch[]>();
    for (const item of matches) {
      const list = m.get(item.seedId) ?? [];
      list.push(item);
      m.set(item.seedId, list);
    }
    return m;
  }, [matches]);

  const filteredSeeds = useMemo(() => {
    const q = query.trim().toLowerCase();
    return seeds.filter((s) => {
      if (filterMode === 'active' && s.state !== 'active') return false;
      if (filterMode === 'grafted' && s.state !== 'grafted') return false;
      if (q && !s.text.toLowerCase().includes(q) && !(s.originMapTitle ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [seeds, query, filterMode]);

  if (!open) return null;

  const handleAddSeed = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newSeedText.trim();
    if (!cleaned || dropSeedMutation.isPending) return;
    await dropSeedMutation.mutateAsync({
      text: cleaned,
      workspaceId: targetWorkspaceId,
      sourceKind: 'typed',
    });
    setNewSeedText('');
  };

  const handleGraftMatch = async (match: SoilValenceMatch) => {
    const seed = seedById.get(match.seedId);
    if (!seed || graftSeedMutation.isPending) return;
    const res = await graftSeedMutation.mutateAsync({
      seed,
      targetMapId: match.mapId,
      targetNodeId: match.targetNodeId,
      reaction: match.reaction,
    });
    onClose();
    onOpenMap(res.mapId, { focusNodeId: res.graftedNodeId });
  };

  const handleManualGraft = async (seed: SoilSeed, targetMapId: string) => {
    if (graftSeedMutation.isPending) return;
    const res = await graftSeedMutation.mutateAsync({
      seed,
      targetMapId,
      reaction: seed.originMapId && seed.originMapId !== targetMapId ? 'bridge' : 'supports',
    });
    setManualGraftSeedId(null);
    onClose();
    onOpenMap(res.mapId, { focusNodeId: res.graftedNodeId });
  };

  const handleSproutNewMapFromSeed = async (
    seed: SoilSeed,
    initialViewMode: WorkspaceViewMode = 'organic',
  ) => {
    if (createMapMutation.isPending) return;
    const cleanTitle =
      seed.text.length <= 68 ? seed.text : `${seed.text.slice(0, 65).trimEnd()}…`;
    const doc = await createMapMutation.mutateAsync({
      title: cleanTitle,
      intention: seed.text,
      initialViewMode,
      workspaceId: seed.workspaceId ?? targetWorkspaceId,
    });
    await updateSeedMutation.mutateAsync({
      ...seed,
      state: 'grafted',
      graftedToMapId: doc.id,
      graftedNodeId: doc.rootIds[0],
    });
    onClose();
    onOpenMap(doc.id);
  };

  return (
    <div
      className="soil-drawer-backdrop"
      data-testid="soil-drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="soil-drawer-sheet"
        data-testid="soil-drawer-sheet"
        aria-label={lex.bufferDrawerAria}
      >
        <header className="soil-drawer-header">
          <div className="soil-drawer-title-row">
            <div className="soil-drawer-glyph">
              <SoilSeedGlyph
                size={20}
                family={appSettings.intentionGlyphFamily}
                resonating={matches.length > 0}
              />
            </div>
            <div>
              <h3 className="soil-drawer-title">{lex.bufferName}</h3>
              <p className="soil-drawer-subtitle">{lex.bufferSubtitle}</p>
            </div>
          </div>

          <button
            type="button"
            className="dash-icon-btn"
            onClick={onClose}
            title={format('Закрыть {name} (Esc)', { name: lex.bufferName })}
            aria-label={format('Закрыть панель {name}', { name: lex.bufferName })}
          >
            <X size={16} />
          </button>
        </header>

        <form className="soil-quick-add-form" onSubmit={(e) => void handleAddSeed(e)}>
          <input
            type="text"
            data-testid="soil-drawer-add-input"
            className="input-control"
            placeholder={lex.bufferAddPlaceholder}
            value={newSeedText}
            onChange={(e) => setNewSeedText(e.target.value)}
          />
          <button
            type="submit"
            data-testid="soil-drawer-add-btn"
            className="btn btn-primary"
            style={{ height: 34, padding: '0 13px', fontSize: 12.5, flexShrink: 0 }}
            disabled={!newSeedText.trim() || dropSeedMutation.isPending}
          >
            {lex.bufferAddButton}
          </button>
        </form>

        {/* Поиск и спокойный фильтр состояний без счётчиков долга */}
        <div className="soil-filter-bar">
          <div className="soil-search-wrap">
            <Search size={14} className="soil-search-icon" />
            <input
              type="search"
              className="soil-search-input"
              placeholder={lex.bufferSearchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="soil-state-pills" role="tablist">
            {(
              [
                { id: 'active', label: lex.bufferTabActive },
                { id: 'grafted', label: lex.bufferTabIntegrated },
                { id: 'all', label: t('Все') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filterMode === tab.id}
                className={`soil-state-pill ${filterMode === tab.id ? 'active' : ''}`}
                onClick={() => setFilterMode(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="soil-drawer-body">
          {/* Блок 1: Смысловые резонансы (Открытые валентности) */}
          {filterMode !== 'grafted' && matches.length > 0 && !query.trim() && (
            <section
              className="soil-resonance-section"
              data-testid="soil-resonance-section"
              aria-label={lex.bufferSectionResonances}
            >
              <div className="soil-section-label">
                <Sparkles size={13} />
                <span>{lex.bufferSectionResonances}</span>
              </div>

              <div className="soil-resonance-list">
                {matches.slice(0, 6).map((m) => {
                  const seed = seedById.get(m.seedId);
                  if (!seed) return null;
                  const meta =
                    m.reaction === 'bridge'
                      ? {
                          ...REACTION_META.bridge,
                          badge: lex.bridgeReactionBadge,
                          hint: lex.bridgeReactionHint,
                        }
                      : REACTION_META[m.reaction];
                  return (
                    <article
                      key={`${m.seedId}:${m.mapId}`}
                      className="soil-resonance-card"
                      data-testid={`soil-resonance-card-${m.reaction}`}
                    >
                      <div className="soil-resonance-top">
                        <span
                          className={`soil-reaction-badge ${meta.className}`}
                          title={t(meta.hint)}
                        >
                          {t(meta.badge)}
                        </span>
                        <span className="soil-resonance-target-map">→ «{m.mapTitle}»</span>
                      </div>

                      <div className="soil-resonance-seed-text">«{seed.text}»</div>

                      <div className="soil-resonance-hook">
                        {m.hookKind === 'question'
                          ? t('? Вопрос: ')
                          : m.hookKind === 'assumption'
                            ? t('Допущение: ')
                            : m.hookKind === 'goal'
                              ? t('✧ Цель: ')
                              : t('Контекст: ')}
                        <span>{m.hookText}</span>
                      </div>

                      <div className="soil-resonance-actions">
                        <button
                          type="button"
                          data-testid={`soil-graft-match-${m.seedId}`}
                          className="btn btn-primary soil-graft-btn"
                          disabled={graftSeedMutation.isPending}
                          onClick={() => void handleGraftMatch(m)}
                        >
                          <Check size={13} />
                          <span>
                            {m.reaction === 'bridge'
                              ? lex.integrateAndLinkBridgeBtn
                              : lex.integrateIntoMapBtn}
                          </span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Блок 2: Поток импульсов в буфере */}
          <section className="soil-seeds-section" aria-label={lex.bufferSectionActive}>
            <div className="soil-section-label">
              <span>
                {filterMode === 'grafted'
                  ? lex.bufferSectionIntegrated
                  : lex.bufferSectionActive}
              </span>
            </div>

            {filteredSeeds.length === 0 ? (
              <div className="soil-empty-state">
                <SoilSeedGlyph size={26} family={appSettings.intentionGlyphFamily} />
                <div className="soil-empty-title">
                  {query.trim()
                    ? lex.bufferEmptySearchTitle
                    : filterMode === 'grafted'
                      ? lex.bufferEmptyIntegratedTitle
                      : lex.bufferEmptyTitle}
                </div>
                <div className="soil-empty-desc">{lex.bufferEmptyDesc}</div>
              </div>
            ) : (
              <div className="soil-seeds-list">
                {filteredSeeds.map((seed) => {
                  const seedMatches = matchesBySeedId.get(seed.id) ?? [];
                  const isPickingMap = manualGraftSeedId === seed.id;
                  return (
                    <article
                      key={seed.id}
                      className={`soil-seed-card ${seed.state === 'grafted' ? 'is-grafted' : ''}`}
                      data-testid="soil-seed-card"
                    >
                      <div className="soil-seed-text">{seed.text}</div>

                      <div className="soil-seed-meta">
                        <span>
                          {new Date(seed.createdAt).toLocaleString(locale, {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {seed.sourceKind === 'voice' && (
                          <span className="dash-quiet-tag">{t('🎙 Голос')}</span>
                        )}
                        {seed.originMapTitle && (
                          <span className="dash-quiet-tag">{format('из «{title}»', { title: seed.originMapTitle })}</span>
                        )}
                        {seed.state === 'grafted' && (
                          <span className="dash-quiet-tag">{lex.bufferStatusIntegratedTag}</span>
                        )}
                      </div>

                      {seed.state === 'active' && (
                        <div className="soil-seed-actions">
                          <button
                            type="button"
                            className="soil-action-chip"
                            disabled={createMapMutation.isPending}
                            onClick={() => void handleSproutNewMapFromSeed(seed, 'organic')}
                            title={lex.unfoldToNewMapHint}
                          >
                            <EmergenceGlyph size={13} family={appSettings.intentionGlyphFamily} />
                            <span>{lex.unfoldToNewMapBtn}</span>
                          </button>

                          {maps.length > 0 && (
                            <button
                              type="button"
                              className={`soil-action-chip ${isPickingMap ? 'active' : ''}`}
                              onClick={() =>
                                setManualGraftSeedId((prev) => (prev === seed.id ? null : seed.id))
                              }
                            >
                              <span>
                                {seedMatches[0]
                                  ? formatLexiconString(lex.integrateMatchedPickerLabel, {
                                      title: seedMatches[0].mapTitle,
                                    })
                                  : lex.integratePickerLabel}
                              </span>
                            </button>
                          )}

                          <button
                            type="button"
                            className="soil-action-chip is-quiet-del"
                            onClick={() => void deleteSeedMutation.mutateAsync(seed.id)}
                            title={lex.bufferDeleteItemTitle}
                            aria-label={lex.bufferDeleteItemTitle}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}

                      {isPickingMap && maps.length > 0 && (
                        <div className="soil-manual-map-picker">
                          {maps.slice(0, 8).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              className="soil-manual-map-option"
                              onClick={() => void handleManualGraft(seed, m.id)}
                            >
                              <span>{m.title}</span>
                              <span className="soil-manual-map-cta">{lex.integrateOptionCta}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
