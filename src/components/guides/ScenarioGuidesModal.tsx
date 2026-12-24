// SPDX-License-Identifier: MIT

import {
  BookOpen,
  Compass,
  Disc3,
  Eye,
  GraduationCap,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../../core/model/interfaceLanguage';
import type { AttachedFile } from '../../core/model/types';
import {
  useRegisteredGuideBooks,
  useRegisteredOnboardingTracks,
  useRegisteredTemplates,
} from '../../core/plugins/registry';
import type {
  GuideBookContribution,
  OnboardingTrackContribution,
  TemplateContribution,
} from '../../core/plugins/types';
import {
  isComfortErgonomicMode,
  toggleComfortErgonomicMode,
  useAppSettings,
} from '../../core/store/appSettingsStore';
import {
  CORE_BASICS_TRACK_ID,
  CORE_ONBOARDING_TRACKS,
  startOnboardingTrack,
  useOnboardingState,
} from '../../core/store/onboardingStore';
import { registerAssetInMemoryCache } from '../../io/storage/mapRepository';
import {
  GUIDE_CATEGORY_CHIPS,
  type GuideFilterCategoryId,
  formatComplexityBadge,
  templatesInCategory,
} from './guideCategories';

export interface ScenarioGuidesModalProps {
  open: boolean;
  highlightSplitGuide?: boolean;
  currentDocId: string;
  creatingMap?: boolean;
  onClose: () => void;
  onOpenFilesInSplit: (files: AttachedFile[], activeIndex?: number, sourceLabel?: string) => void;
  onCreateMapFromGuide: (tpl: TemplateContribution) => Promise<void> | void;
}

type ModalTabId = 'interactive' | 'books' | 'onboarding';

export const ScenarioGuidesModal: React.FC<ScenarioGuidesModalProps> = ({
  open,
  highlightSplitGuide,
  currentDocId,
  creatingMap = false,
  onClose,
  onOpenFilesInSplit,
  onCreateMapFromGuide,
}) => {
  const { t, format } = useLanguage();
  const templates = useRegisteredTemplates();
  const guideBooks = useRegisteredGuideBooks();
  const pluginTracks = useRegisteredOnboardingTracks();
  const onboardingState = useOnboardingState();
  const appSettings = useAppSettings();
  const comfortActive = isComfortErgonomicMode(appSettings);

  const [activeTab, setActiveTab] = useState<ModalTabId>('interactive');
  const [categoryFilter, setCategoryFilter] = useState<GuideFilterCategoryId>('all');
  const [query, setQuery] = useState('');

  const allTracks = useMemo<OnboardingTrackContribution[]>(() => {
    return [...CORE_ONBOARDING_TRACKS, ...pluginTracks].sort(
      (a, b) => (a.order ?? 100) - (b.order ?? 100),
    );
  }, [pluginTracks]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  useEffect(() => {
    if (open && highlightSplitGuide) {
      setActiveTab('interactive');
      setCategoryFilter('all');
      setQuery('');
    }
  }, [open, highlightSplitGuide]);

  const filteredTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templatesInCategory(templates, categoryFilter).filter((tpl) => {
      if (!q) return true;
      const haystack = [
        tpl.label,
        tpl.badge,
        tpl.audienceLabel ?? '',
        tpl.guideTitle ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [templates, categoryFilter, query]);

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return guideBooks.filter((book) => {
      if (categoryFilter !== 'all' && book.category !== categoryFilter && book.category !== 'quickstart') {
        return false;
      }
      if (!q) return true;
      const haystack = `${book.title} ${book.subtitle} ${book.audienceLabel}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [guideBooks, categoryFilter, query]);

  const filteredTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allTracks;
    return allTracks.filter((tr) => {
      const stepsText = tr.steps.map((s) => `${s.title} ${s.instruction}`).join(' ');
      const haystack = `${tr.title} ${tr.subtitle} ${stepsText}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [allTracks, query]);

  if (!open) return null;
  const guideTemplateId = allTracks.find((track) => track.id === onboardingState.activeTrackId)?.guideTemplateId;
  const highlightedTemplate = highlightSplitGuide
    ? filteredTemplates.find((tpl) => tpl.guideMarkdown && (!guideTemplateId || tpl.id === guideTemplateId))
    : undefined;
  const displayedTemplates = highlightedTemplate
    ? [highlightedTemplate, ...filteredTemplates.filter((tpl) => tpl !== highlightedTemplate)]
    : filteredTemplates;

  const openMarkdownInSplit = (params: {
    assetKeySlug: string;
    fileName: string;
    markdown: string;
    sourceLabel: string;
    companionBook?: GuideBookContribution;
  }) => {
    const encoder = new TextEncoder();
    const files: AttachedFile[] = [];

    const primaryBytes = encoder.encode(params.markdown);
    const primaryAssetId = `virtual-guide-${params.assetKeySlug}`;
    registerAssetInMemoryCache(
      currentDocId,
      primaryAssetId,
      primaryBytes,
      'text/markdown;charset=utf-8',
    );
    files.push({
      id: `att-${primaryAssetId}`,
      assetId: primaryAssetId,
      name: params.fileName,
      mimeType: 'text/markdown;charset=utf-8',
      byteSize: primaryBytes.byteLength,
    });

    if (params.companionBook && params.companionBook.markdown.trim()) {
      const bookBytes = encoder.encode(params.companionBook.markdown);
      const bookAssetId = `virtual-book-${params.companionBook.id}`;
      registerAssetInMemoryCache(
        currentDocId,
        bookAssetId,
        bookBytes,
        'text/markdown;charset=utf-8',
      );
      files.push({
        id: `att-${bookAssetId}`,
        assetId: bookAssetId,
        name: params.companionBook.fileName,
        mimeType: 'text/markdown;charset=utf-8',
        byteSize: bookBytes.byteLength,
      });
    }

    onOpenFilesInSplit(files, 0, params.sourceLabel);
    onClose();
  };

  const handleReadTemplateGuideInSplit = (tpl: TemplateContribution) => {
    if (!tpl.guideMarkdown) return;
    const companionBook =
      (tpl.companionBookFile
        ? guideBooks.find((b) => b.fileName === tpl.companionBookFile)
        : undefined) ??
      (tpl.id === guideTemplateId ? undefined :
        guideBooks.find((b) => b.category === tpl.category && b.category !== 'quickstart'));
    openMarkdownInSplit({
      assetKeySlug: tpl.id,
      fileName: `${tpl.id}.md`,
      markdown: tpl.guideMarkdown,
      sourceLabel: tpl.guideTitle ?? tpl.label,
      companionBook,
    });
  };

  const handleReadBookInSplit = (book: GuideBookContribution) => {
    if (!book.markdown.trim()) return;
    openMarkdownInSplit({
      assetKeySlug: book.id,
      fileName: book.fileName,
      markdown: book.markdown,
      sourceLabel: book.title,
    });
  };

  return (
    <div
      className="app-settings-backdrop scenario-guides-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('Гайды и жизненные сценарии')}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="floating-panel scenario-guides-dialog"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="app-settings-header scenario-guides-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <BookOpen size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                {t('Гайды и жизненные рецепты (от 6 до 85+ лет)')}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {t('Откройте пошаговую шпаргалку справа от текущей карты или создайте готовый шаблон')}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              data-testid="modal-start-onboarding-btn"
              className="btn"
              style={{ height: 32, padding: '0 11px', fontSize: 12 }}
              onClick={() => {
                startOnboardingTrack(CORE_BASICS_TRACK_ID, { resetTrackSteps: true });
                onClose();
              }}
              title={t('Запустить интерактивный 5-шаговый квест прямо на текущей открытой карте')}
            >
              <GraduationCap size={14} style={{ color: 'var(--accent)' }} />
              <span>{t('Живая практика (60 сек)')}</span>
            </button>

            <button
              type="button"
              data-testid="modal-comfort-mode-toggle"
              className={`btn comfort-mode-pill ${comfortActive ? 'btn-primary' : ''}`}
              style={{ height: 32, padding: '0 11px', fontSize: 12 }}
              onClick={() => toggleComfortErgonomicMode()}
              title={t('Укрупнить кнопки и кружки на холсте и включить текстовые подписи в нижней панели (удобно детям и в возрасте 60+)')}
              aria-pressed={comfortActive}
            >
              <Eye size={14} />
              <span>{t('👓 Крупный режим')}{comfortActive ? ` ${t('· Вкл')}` : ''}</span>
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              title={t('Закрыть (Esc)')}
              aria-label={t('Закрыть окно гайдов')}
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="scenario-guides-controls">
          <div className="scenario-guides-top-row">
            <div className="dash-starter-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'interactive'}
                className={`dash-starter-tab ${activeTab === 'interactive' ? 'active' : ''}`}
                onClick={() => setActiveTab('interactive')}
              >
                {format('🎯 Готовые маршруты ({count})', { count: templates.length })}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'books'}
                className={`dash-starter-tab ${activeTab === 'books' ? 'active' : ''}`}
                onClick={() => setActiveTab('books')}
              >
                {format('📚 Книги по сферам и ВУЗам ({count})', { count: guideBooks.length })}
              </button>
              <button
                type="button"
                role="tab"
                data-testid="guides-tab-onboarding"
                aria-selected={activeTab === 'onboarding'}
                className={`dash-starter-tab ${activeTab === 'onboarding' ? 'active' : ''}`}
                onClick={() => setActiveTab('onboarding')}
              >
                {format('🎓 Живые онбординги ({count})', { count: allTracks.length })}
              </button>
            </div>

            <div className="dash-search-box" style={{ minWidth: 210, maxWidth: 280 }}>
              <Search size={14} className="dash-search-icon" />
              <input
                type="search"
                className="dash-search-input"
                placeholder={t('Задача, роль, факультет…')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>

          {activeTab !== 'onboarding' && (
            <div className="guide-category-chip-bar" role="group" aria-label={t('Фильтр по задачам')}>
              {GUIDE_CATEGORY_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  data-guide-category={chip.id}
                  className={`popup-chip guide-category-chip ${
                    categoryFilter === chip.id ? 'active' : ''
                  }`}
                  onClick={() => setCategoryFilter(chip.id)}
                >
                  {t(chip.label)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="scenario-guides-body">
          {activeTab === 'interactive' ? (
            filteredTemplates.length === 0 ? (
              <div className="scenario-guides-empty">
                {t('По вашему запросу маршрутов не найдено. Попробуйте сбросить фильтр категории.')}
              </div>
            ) : (
              <div className="scenario-guides-grid">
                {displayedTemplates.map((tpl) => {
                  const IconComponent =
                    tpl.icon === 'disc' ? Disc3 : tpl.icon === 'sparkles' ? Sparkles : Compass;
                  const accent = tpl.accentColor ?? '#0284c7';
                  const complexityMeta = formatComplexityBadge(tpl.complexity);
                  const pairedTrack = tpl.recommendedTrackId
                    ? allTracks.find((tr) => tr.id === tpl.recommendedTrackId)
                    : undefined;
                  return (
                    <div key={tpl.id} className="scenario-guide-card">
                      <div className="scenario-guide-card-head">
                        <div
                          className="dash-starter-icon"
                          style={{
                            background: 'var(--surface-muted)',
                            color: accent,
                            fontSize: tpl.emoji ? 18 : undefined,
                          }}
                        >
                          {tpl.emoji ? (
                            <span aria-hidden="true">{tpl.emoji}</span>
                          ) : (
                            <IconComponent size={17} />
                          )}
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="dash-starter-title">{tpl.label}</div>
                          <div className="dash-starter-desc">{tpl.badge}</div>
                        </div>
                      </div>

                      {(tpl.audienceLabel || complexityMeta || pairedTrack) && (
                        <div className="scenario-guide-badges">
                          {complexityMeta && (
                            <span className="scenario-guide-pill">
                              {complexityMeta.dot} {t(complexityMeta.label)}
                            </span>
                          )}
                          {tpl.audienceLabel && (
                            <span className="scenario-guide-pill">{tpl.audienceLabel}</span>
                          )}
                          {pairedTrack && (
                            <button
                              type="button"
                              data-testid={`start-paired-track-${tpl.id}`}
                              className="popup-chip"
                              style={{ fontSize: 10.5, padding: '1px 7px', height: 21 }}
                              onClick={() => {
                                startOnboardingTrack(pairedTrack.id, { resetTrackSteps: true });
                                onClose();
                              }}
                              title={format('Запустить пошаговую живую практику «{title}» на текущей карте', { title: pairedTrack.title })}
                            >
                              {format('🎓 Квест · {duration}', { duration: pairedTrack.estimatedDurationLabel })}
                            </button>
                          )}
                        </div>
                      )}

                      <div className="scenario-guide-actions">
                        {tpl.guideMarkdown && (
                          <button
                            type="button"
                            data-testid={`open-split-guide-${tpl.id}`}
                            data-onboarding-split={tpl === highlightedTemplate || undefined}
                            className="btn"
                            style={{ height: 30, fontSize: 12, padding: '0 10px', flex: 1 }}
                            onClick={() => handleReadTemplateGuideInSplit(tpl)}
                            title={t('Открыть пошаговую шпаргалку справа от текущей карты без изменения ваших веток')}
                          >
                            <BookOpen size={13} />
                            <span>{t('Шпаргалка сбоку')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid={`spawn-guide-map-${tpl.id}`}
                          className="btn btn-primary"
                          style={{ height: 30, fontSize: 12, padding: '0 10px', flex: 1 }}
                          disabled={creatingMap}
                          onClick={async () => {
                            await onCreateMapFromGuide(tpl);
                            onClose();
                          }}
                          title={t('Создать новую готовую карту по этому маршруту')}
                        >
                          <Plus size={14} />
                          <span>{t('Создать карту')}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : activeTab === 'books' ? (
            filteredBooks.length === 0 ? (
              <div className="scenario-guides-empty">
                {t('Книги по выбранному фильтру не найдены.')}
              </div>
            ) : (
              <div className="scenario-guides-grid">
                {filteredBooks.map((book) => (
                  <div key={book.id} className="scenario-guide-card">
                    <div className="scenario-guide-card-head">
                      <div
                        className="dash-starter-icon"
                        style={{ background: 'var(--surface-muted)', fontSize: 19 }}
                      >
                        <span aria-hidden="true">{book.emoji}</span>
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="dash-starter-title">{book.title}</div>
                        <div className="dash-starter-desc" style={{ whiteSpace: 'normal' }}>
                          {book.subtitle}
                        </div>
                      </div>
                    </div>

                    <div className="scenario-guide-badges">
                      <span className="scenario-guide-pill">{book.audienceLabel}</span>
                    </div>

                    <div className="scenario-guide-actions">
                      <button
                        type="button"
                        data-testid={`open-guide-book-${book.id}`}
                        className="btn btn-primary"
                        style={{ height: 30, fontSize: 12, padding: '0 12px', width: '100%' }}
                        onClick={() => handleReadBookInSplit(book)}
                      >
                        <BookOpen size={13} />
                        <span>{t('Читать сбоку от карты (Split-Screen)')}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : filteredTracks.length === 0 ? (
            <div className="scenario-guides-empty">
              {t('Треки живого обучения по запросу не найдены.')}
            </div>
          ) : (
            <div className="scenario-guides-grid">
              {filteredTracks.map((tr) => {
                const isDone = onboardingState.completedTrackIds.includes(tr.id);
                const isCurrent = onboardingState.activeTrackId === tr.id;
                return (
                  <div key={tr.id} className="scenario-guide-card">
                    <div className="scenario-guide-card-head">
                      <div
                        className="dash-starter-icon"
                        style={{ background: 'var(--surface-muted)', fontSize: 19 }}
                      >
                        <span aria-hidden="true">{tr.emoji}</span>
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="dash-starter-title">{tr.title}</div>
                        <div className="dash-starter-desc" style={{ whiteSpace: 'normal' }}>
                          {tr.subtitle}
                        </div>
                      </div>
                    </div>

                    <div className="scenario-guide-badges">
                      <span className="scenario-guide-pill">
                        {format('⏱ {duration} · {steps} шаг.', { duration: tr.estimatedDurationLabel, steps: tr.steps.length })}
                      </span>
                      {isDone && (
                        <span className="scenario-guide-pill">{t('✓ Пройдено')}</span>
                      )}
                      {isCurrent && (
                        <span className="scenario-guide-pill">{t('● Активен')}</span>
                      )}
                    </div>

                    <div
                      style={{
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                        lineHeight: 1.4,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                      }}
                    >
                      {tr.steps.map((s) => (
                        <div key={s.id}>{s.title}</div>
                      ))}
                    </div>

                    <div className="scenario-guide-actions">
                      <button
                        type="button"
                        data-testid={`start-onboarding-track-${tr.id}`}
                        className="btn btn-primary"
                        style={{ height: 30, fontSize: 12, padding: '0 12px', width: '100%' }}
                        onClick={() => {
                          startOnboardingTrack(tr.id, { resetTrackSteps: true });
                          onClose();
                        }}
                      >
                        <GraduationCap size={13} />
                        <span>
                          {isDone ? t('Пройти ещё раз на карте') : t('Начать практику на карте →')}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
