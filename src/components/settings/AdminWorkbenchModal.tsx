// SPDX-License-Identifier: MIT

import {
  Check,
  Columns2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_NEUTRAL_UI_LEXICON,
  FUNCTIONAL_PRAGMATIC_UI_LEXICON,
  FUNCTIONAL_UI_LEXICON_ID,
  GARDEN_UI_LEXICON_ID,
  NEUTRAL_UI_LEXICON_ID,
  ONTOLOGICAL_GARDEN_UI_LEXICON,
  UI_LEXICON_CATEGORIES,
  UI_LEXICON_ONTOLOGY_CATALOG,
  validateLexiconTemplatePlaceholders,
  type UiLexiconCategoryId,
  type UiLexiconKey,
} from '../../core/model/uiLexicon';
import {
  setPluginEnabled,
  useActiveUiLexicon,
  usePluginCatalog,
  useRegisteredAdminPanels,
  useRegisteredUiLexicons,
} from '../../core/plugins/registry';
import {
  clearAdminLexiconOverride,
  closeAdminWorkbench,
  exportAdminLexiconDiffJson,
  exportAdminTypeScriptSnippet,
  importAdminTuningJson,
  resetAllAdminLexiconOverrides,
  setAdminApplyLiveTuning,
  setAdminLexiconOverride,
  setAdminModeEnabled,
  setAdminPreviewBaseLexicon,
  useAdminTuningState,
} from '../../core/store/adminTuningStore';
import {
  isComfortErgonomicMode,
  toggleComfortErgonomicMode,
  updateAppSettings,
  useAppSettings,
  type IntentionGlyphFamily,
} from '../../core/store/appSettingsStore';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import {
  EmergenceGlyph,
  HorizonCompassGlyph,
  INTENTION_GLYPH_FAMILIES,
  MycorrhizaGlyph,
  PreserveProjectGlyph,
  SoilSeedGlyph,
} from '../common/IntentionGlyphs';

type WorkbenchTabId = 'lexicon' | 'semiotics' | 'physics' | 'contours' | `plugin:${string}`;

export const AdminWorkbenchModal: React.FC = () => {
  const admin = useAdminTuningState();
  const settings = useAppSettings();
  const activeLexicon = useActiveUiLexicon();
  const registeredLexicons = useRegisteredUiLexicons();
  const registeredAdminPanels = useRegisteredAdminPanels();
  const pluginCatalog = usePluginCatalog();

  const [dockMode, setDockMode] = useState<'dock' | 'wide'>('dock');
  const [activeTab, setActiveTab] = useState<WorkbenchTabId>('lexicon');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | UiLexiconCategoryId>('all');
  const [onlyOverridden, setOnlyOverridden] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!admin.workbenchOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
          target.blur();
          return;
        }
        e.preventDefault();
        closeAdminWorkbench();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [admin.workbenchOpen]);

  const overrideKeys = useMemo(
    () => Object.keys(admin.lexiconOverrides) as UiLexiconKey[],
    [admin.lexiconOverrides],
  );

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return UI_LEXICON_ONTOLOGY_CATALOG.filter((spec) => {
      if (categoryFilter !== 'all' && spec.category !== categoryFilter) return false;
      const hasOverride = Object.prototype.hasOwnProperty.call(
        admin.lexiconOverrides,
        spec.key,
      );
      if (onlyOverridden && !hasOverride) return false;
      if (!q) return true;

      const gardenVal = ONTOLOGICAL_GARDEN_UI_LEXICON[spec.key];
      const neutralVal = DEFAULT_NEUTRAL_UI_LEXICON[spec.key];
      const funcVal = FUNCTIONAL_PRAGMATIC_UI_LEXICON[spec.key];
      const currentVal = activeLexicon[spec.key];

      const haystack = `${spec.key} ${spec.conceptTitle} ${spec.ontologicalEssence} ${gardenVal} ${neutralVal} ${funcVal} ${currentVal}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery, categoryFilter, onlyOverridden, admin.lexiconOverrides, activeLexicon]);

  if (!admin.adminModeEnabled || !admin.workbenchOpen) {
    return null;
  }

  const showTransientFeedback = (msg: string) => {
    setFeedbackMsg(msg);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        setFeedbackMsg((prev) => (prev === msg ? null : prev));
      }, 3200);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showTransientFeedback(`${label} скопирован в буфер обмена`);
        return;
      }
    } catch {
      // fallback to download
    }
    triggerFileDownload(
      new Blob([text], { type: 'text/plain;charset=utf-8' }),
      'mindmapix-lexicon-tuning.txt',
    );
    showTransientFeedback(`${label} сохранён в файл`);
  };

  const handleDownloadJson = () => {
    const json = exportAdminLexiconDiffJson();
    triggerFileDownload(
      new Blob([json], { type: 'application/json;charset=utf-8' }),
      'mindmapix-terminology-tuning.json',
    );
    showTransientFeedback('JSON-патч терминологии скачан');
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw = await file.text();
      const res = importAdminTuningJson(raw);
      showTransientFeedback(`Импортировано ключей: ${res.importedCount}`);
    } catch (err) {
      showTransientFeedback(
        err instanceof Error ? `Ошибка JSON: ${err.message}` : 'Не удалось разобрать JSON',
      );
    }
  };

  const comfortActive = isComfortErgonomicMode(settings);

  return (
    <div
      className={`admin-workbench-layer ${dockMode === 'wide' ? 'is-wide-backdrop' : 'is-live-dock'}`}
      data-testid="admin-workbench-modal"
      onMouseDown={(e) => {
        if (dockMode === 'wide' && e.target === e.currentTarget) {
          closeAdminWorkbench();
        }
      }}
    >
      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleImportFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <aside
        className={`admin-workbench-panel ${dockMode === 'wide' ? 'is-wide' : 'is-dock'}`}
        aria-label="Лаборатория Admin — сопоставление онтологии и fine-tuning"
      >
        {/* ШАПКА ЛАБОРАТОРИИ ADMIN */}
        <header className="admin-wb-header">
          <div className="admin-wb-title-block">
            <span className="admin-wb-badge">ADMIN</span>
            <div>
              <h2 className="admin-wb-title">Лаборатория онтологии и калибровки</h2>
              <p className="admin-wb-subtitle">
                Садовый канон как источник правды · Живой fine-tuning без перезагрузки (⌘⌥⇧A)
              </p>
            </div>
          </div>

          <div className="admin-wb-header-actions">
            <button
              type="button"
              data-testid="admin-toggle-live-tuning"
              className={`btn ${admin.applyLiveTuning ? 'btn-primary' : ''}`}
              style={{ height: 30, padding: '0 10px', fontSize: 12 }}
              onClick={() => setAdminApplyLiveTuning(!admin.applyLiveTuning)}
              title="Временно отключите, чтобы в 1 клик увидеть интерфейс глазами обычного пользователя без потери ваших правок"
            >
              {admin.applyLiveTuning ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>
                {admin.applyLiveTuning ? 'Живой показ: ВКЛ' : 'Пауза (глазами пользователя)'}
              </span>
            </button>

            <button
              type="button"
              className="dash-icon-btn"
              onClick={() => setDockMode((m) => (m === 'dock' ? 'wide' : 'dock'))}
              title={
                dockMode === 'dock'
                  ? 'Развернуть в широкую матрицу сопоставления'
                  : 'Свернуть в боковой док для живого наблюдения за экраном'
              }
              aria-label="Переключить ширину панели Admin"
            >
              {dockMode === 'dock' ? <Maximize2 size={15} /> : <Columns2 size={15} />}
            </button>

            <button
              type="button"
              className="dash-icon-btn"
              onClick={closeAdminWorkbench}
              title="Закрыть панель (режим Admin останется активен, Esc)"
              aria-label="Закрыть Лабораторию Admin"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* ПОЛОСА ВЫБОРА БАЗОВОГО РЕГИСТРА И ЭКСПОРТА ПРАВОК */}
        <div className="admin-wb-preset-strip">
          <div className="admin-wb-preset-left">
            <label className="admin-wb-inline-label" htmlFor="admin-base-preset-select">
              Опорный регистр:
            </label>
            <select
              id="admin-base-preset-select"
              data-testid="admin-base-preset-select"
              className="admin-wb-select"
              value={admin.previewBaseLexiconId}
              onChange={(e) => setAdminPreviewBaseLexicon(e.target.value)}
            >
              <option value="active-consumer">
                Активный контур пользователя ({settings.uiLexiconId})
              </option>
              <option value={GARDEN_UI_LEXICON_ID}>
                🌱 Живой сад — Источник правды (garden)
              </option>
              <option value={NEUTRAL_UI_LEXICON_ID}>
                🧭 Научно-когнитивный — Базовый (neutral)
              </option>
              <option value={FUNCTIONAL_UI_LEXICON_ID}>
                📐 Прикладной / Функциональный (functional)
              </option>
              {registeredLexicons.map((lex) => (
                <option key={lex.id} value={lex.id}>
                  Плагин: {lex.label} ({lex.id})
                </option>
              ))}
            </select>

            <span className="admin-wb-override-pill">
              Правок: <strong>{overrideKeys.length}</strong>
            </span>
          </div>

          <div className="admin-wb-preset-actions">
            <button
              type="button"
              data-testid="admin-copy-json-btn"
              className="btn"
              style={{ height: 28, padding: '0 9px', fontSize: 11.5 }}
              onClick={() => void handleCopyText(exportAdminLexiconDiffJson(), 'JSON-патч')}
              title="Скопировать JSON только с изменёнными вами ключами"
            >
              <Copy size={12} />
              <span>JSON-патч</span>
            </button>

            <button
              type="button"
              data-testid="admin-copy-ts-btn"
              className="btn"
              style={{ height: 28, padding: '0 9px', fontSize: 11.5 }}
              onClick={() =>
                void handleCopyText(
                  exportAdminTypeScriptSnippet(
                    activeLexicon,
                    overrideKeys.length > 0 ? 'overrides-only' : 'full-dictionary',
                  ),
                  'TypeScript-словарь',
                )
              }
              title="Скопировать готовый TypeScript-фрагмент для фиксации в коде"
            >
              <Copy size={12} />
              <span>TS-код</span>
            </button>

            <button
              type="button"
              className="btn"
              style={{ height: 28, padding: '0 8px', fontSize: 11.5 }}
              onClick={handleDownloadJson}
              title="Скачать .json файл ваших терминологических правок"
            >
              <Download size={12} />
            </button>

            <button
              type="button"
              className="btn"
              style={{ height: 28, padding: '0 8px', fontSize: 11.5 }}
              onClick={() => importInputRef.current?.click()}
              title="Импортировать ранее сохранённый .json патч"
            >
              <Upload size={12} />
            </button>

            {overrideKeys.length > 0 && (
              <button
                type="button"
                data-testid="admin-reset-overrides-btn"
                className="btn"
                style={{ height: 28, padding: '0 9px', fontSize: 11.5 }}
                onClick={() => {
                  resetAllAdminLexiconOverrides();
                  showTransientFeedback('Все поштучные правки сброшены');
                }}
                title="Очистить все поштучные правки и вернуться к опорному регистру"
              >
                <RotateCcw size={12} />
                <span>Сброс</span>
              </button>
            )}
          </div>
        </div>

        {feedbackMsg && (
          <div className="admin-wb-feedback" role="status">
            <Check size={13} />
            <span>{feedbackMsg}</span>
          </div>
        )}

        {/* ВКЛАДКИ ЛАБОРАТОРИИ */}
        <nav className="admin-wb-tabs" role="tablist" aria-label="Разделы Лаборатории Admin">
          <button
            type="button"
            role="tab"
            data-testid="admin-tab-lexicon"
            aria-selected={activeTab === 'lexicon'}
            className={`admin-wb-tab ${activeTab === 'lexicon' ? 'active' : ''}`}
            onClick={() => setActiveTab('lexicon')}
          >
            Словарь и Онтология ({UI_LEXICON_ONTOLOGY_CATALOG.length})
          </button>
          <button
            type="button"
            role="tab"
            data-testid="admin-tab-semiotics"
            aria-selected={activeTab === 'semiotics'}
            className={`admin-wb-tab ${activeTab === 'semiotics' ? 'active' : ''}`}
            onClick={() => setActiveTab('semiotics')}
          >
            Семиотика и Глифы
          </button>
          <button
            type="button"
            role="tab"
            data-testid="admin-tab-physics"
            aria-selected={activeTab === 'physics'}
            className={`admin-wb-tab ${activeTab === 'physics' ? 'active' : ''}`}
            onClick={() => setActiveTab('physics')}
          >
            Физика и Эргономика
          </button>
          <button
            type="button"
            role="tab"
            data-testid="admin-tab-contours"
            aria-selected={activeTab === 'contours'}
            className={`admin-wb-tab ${activeTab === 'contours' ? 'active' : ''}`}
            onClick={() => setActiveTab('contours')}
          >
            Контуры и Модули ({pluginCatalog.length})
          </button>
          {registeredAdminPanels.map((panel) => {
            const tabKey: WorkbenchTabId = `plugin:${panel.id}`;
            return (
              <button
                key={panel.id}
                type="button"
                role="tab"
                data-testid={`admin-tab-plugin-${panel.id}`}
                aria-selected={activeTab === tabKey}
                className={`admin-wb-tab ${activeTab === tabKey ? 'active' : ''}`}
                onClick={() => setActiveTab(tabKey)}
              >
                {panel.label}
                {panel.badge ? ` (${panel.badge})` : ''}
              </button>
            );
          })}
        </nav>

        {/* ТЕЛО АКТИВНОЙ ВКЛАДКИ */}
        <div className="admin-wb-body">
          {activeTab === 'lexicon' && (
            <div className="admin-wb-lexicon-pane">
              <div className="admin-wb-filter-toolbar">
                <div className="admin-wb-search-box">
                  <Search size={14} className="soil-search-icon" />
                  <input
                    type="search"
                    data-testid="admin-lexicon-search"
                    className="admin-wb-search-input"
                    placeholder="Найти концепт, садовый термин, ключ или онтологический смысл…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                <button
                  type="button"
                  data-testid="admin-filter-overridden-only"
                  className={`instream-lens-chip ${onlyOverridden ? 'active' : ''}`}
                  onClick={() => setOnlyOverridden((v) => !v)}
                >
                  Только правки ({overrideKeys.length})
                </button>
              </div>

              <div className="admin-wb-category-chips" role="group" aria-label="Домены онтологии">
                <button
                  type="button"
                  className={`instream-lens-chip ${categoryFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setCategoryFilter('all')}
                >
                  Все ({UI_LEXICON_ONTOLOGY_CATALOG.length})
                </button>
                {UI_LEXICON_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    data-admin-category-chip={cat.id}
                    className={`instream-lens-chip ${categoryFilter === cat.id ? 'active' : ''}`}
                    title={cat.description}
                    onClick={() =>
                      setCategoryFilter((prev) => (prev === cat.id ? 'all' : cat.id))
                    }
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="admin-wb-concepts-list">
                {filteredCatalog.length === 0 ? (
                  <div className="soil-empty-state">
                    <div className="soil-empty-title">Понятий по фильтру не найдено</div>
                    <div className="soil-empty-desc">
                      Сбросьте строку поиска или переключатель «Только правки».
                    </div>
                  </div>
                ) : (
                  filteredCatalog.map((spec) => {
                    const gardenText = ONTOLOGICAL_GARDEN_UI_LEXICON[spec.key];
                    const neutralText = DEFAULT_NEUTRAL_UI_LEXICON[spec.key];
                    const functionalText = FUNCTIONAL_PRAGMATIC_UI_LEXICON[spec.key];
                    const hasOverride = Object.prototype.hasOwnProperty.call(
                      admin.lexiconOverrides,
                      spec.key,
                    );
                    const liveValue = activeLexicon[spec.key];
                    const missingPlaceholders = validateLexiconTemplatePlaceholders(
                      spec.key,
                      liveValue,
                    );

                    return (
                      <article
                        key={spec.key}
                        data-admin-lexicon-card={spec.key}
                        className={`admin-concept-card ${hasOverride ? 'is-overridden' : ''}`}
                      >
                        <div className="admin-concept-top">
                          <div className="admin-concept-heading">
                            <strong>{spec.conceptTitle}</strong>
                            <code className="admin-concept-key">{spec.key}</code>
                            {spec.placeholders && spec.placeholders.length > 0 && (
                              <span className="dash-quiet-tag">
                                Переменные: {spec.placeholders.join(', ')}
                              </span>
                            )}
                          </div>
                          {hasOverride && (
                            <span className="admin-override-tag">Изменено вручную</span>
                          )}
                        </div>

                        <div className="admin-concept-essence">{spec.ontologicalEssence}</div>

                        {/* ТРИ РЕФЕРЕНСНЫХ ПОЛЮСА СОПОСТАВЛЕНИЯ */}
                        <div className="admin-reference-grid">
                          <div className="admin-ref-cell is-garden-source">
                            <div className="admin-ref-header">
                              <span>🌱 Источник правды (Сад)</span>
                              <button
                                type="button"
                                className="admin-ref-pick-btn"
                                onClick={() => setAdminLexiconOverride(spec.key, gardenText)}
                              >
                                Взять
                              </button>
                            </div>
                            <div className="admin-ref-value">{gardenText}</div>
                          </div>

                          <div className="admin-ref-cell">
                            <div className="admin-ref-header">
                              <span>🧭 Научно-когнитивный</span>
                              <button
                                type="button"
                                className="admin-ref-pick-btn"
                                onClick={() => setAdminLexiconOverride(spec.key, neutralText)}
                              >
                                Взять
                              </button>
                            </div>
                            <div className="admin-ref-value">{neutralText}</div>
                          </div>

                          <div className="admin-ref-cell">
                            <div className="admin-ref-header">
                              <span>📐 Прикладной</span>
                              <button
                                type="button"
                                className="admin-ref-pick-btn"
                                onClick={() => setAdminLexiconOverride(spec.key, functionalText)}
                              >
                                Взять
                              </button>
                            </div>
                            <div className="admin-ref-value">{functionalText}</div>
                          </div>
                        </div>

                        {/* ЖИВОЕ ПОЛЕ FINE-TUNING */}
                        <div className="admin-live-edit-row">
                          <input
                            type="text"
                            data-admin-lexicon-input={spec.key}
                            className="input-control admin-live-input"
                            value={liveValue}
                            aria-label={`Fine-tuning для ${spec.key}`}
                            onChange={(e) => setAdminLexiconOverride(spec.key, e.target.value)}
                          />
                          {hasOverride && (
                            <button
                              type="button"
                              className="btn"
                              style={{ height: 32, padding: '0 9px', fontSize: 11.5 }}
                              onClick={() => clearAdminLexiconOverride(spec.key)}
                              title="Вернуть значение из выбранного опорного регистра"
                            >
                              <RotateCcw size={12} />
                            </button>
                          )}
                        </div>

                        {missingPlaceholders.length > 0 && (
                          <div className="admin-placeholder-warn">
                            Внимание: для подстановки контекста строка должна содержать{' '}
                            <code>{missingPlaceholders.join(', ')}</code>
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {activeTab === 'semiotics' && (
            <div className="admin-wb-section-stack">
              <div className="admin-wb-card">
                <h3 className="admin-wb-card-title">Парадигма верхней среды и подписей</h3>
                <div className="segmented-row" style={{ gridTemplateColumns: '1fr 1fr', marginBottom: 10 }}>
                  <button
                    type="button"
                    className={`btn ${settings.headerUxParadigm === 'instream' ? 'btn-primary' : ''}`}
                    style={{ height: 32, fontSize: 12.5 }}
                    onClick={() => updateAppSettings({ headerUxParadigm: 'instream' })}
                  >
                    InStream (парящие острова)
                  </button>
                  <button
                    type="button"
                    className={`btn ${settings.headerUxParadigm === 'classic' ? 'btn-primary' : ''}`}
                    style={{ height: 32, fontSize: 12.5 }}
                    onClick={() => updateAppSettings({ headerUxParadigm: 'classic' })}
                  >
                    Классика (боковая панель и ряд)
                  </button>
                </div>

                <div className="segmented-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                  {(
                    [
                      { id: 'functional', label: 'Функциональные' },
                      { id: 'narrative', label: 'Нарративные' },
                      { id: 'glyph-only', label: 'Только глифы' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      className={`btn ${
                        settings.intentionGlyphLabelMode === mode.id ? 'btn-primary' : ''
                      }`}
                      style={{ height: 32, fontSize: 12 }}
                      onClick={() => updateAppSettings({ intentionGlyphLabelMode: mode.id })}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="admin-wb-card">
                <h3 className="admin-wb-card-title">
                  Сравнительная матрица 4 графических семейств (все 5 глифов среды)
                </h3>
                <div className="admin-glyph-matrix">
                  {INTENTION_GLYPH_FAMILIES.map((fam) => {
                    const active = settings.intentionGlyphFamily === fam.id;
                    return (
                      <button
                        key={fam.id}
                        type="button"
                        className={`admin-glyph-family-row ${active ? 'active' : ''}`}
                        onClick={() =>
                          updateAppSettings({
                            intentionGlyphFamily: fam.id as IntentionGlyphFamily,
                          })
                        }
                      >
                        <div className="admin-glyph-family-meta">
                          <strong>{fam.label}</strong>
                          <span>{fam.hint}</span>
                        </div>
                        <div className="admin-glyph-quintet">
                          <span title="Исток (Emergence)">
                            <EmergenceGlyph size={20} family={fam.id} />
                          </span>
                          <span title="Сохранение и Проекция (Preserve / Project)">
                            <PreserveProjectGlyph size={20} family={fam.id} />
                          </span>
                          <span title="Горизонт возможностей (Horizon)">
                            <HorizonCompassGlyph size={20} family={fam.id} />
                          </span>
                          <span title="Семя / Импульс (Soil / Buffer)">
                            <SoilSeedGlyph size={20} family={fam.id} resonating />
                          </span>
                          <span title="Микориза / Топология (Lineage)">
                            <MycorrhizaGlyph size={20} family={fam.id} />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'physics' && (
            <div className="admin-wb-section-stack">
              <div className="admin-wb-card">
                <h3 className="admin-wb-card-title">
                  <Sliders size={14} /> Геометрия ветвей и масштаб среды
                </h3>

                <div className="field-group" style={{ marginBottom: 12 }}>
                  <span className="field-label">
                    Крутизна органического S-изгиба по умолчанию:{' '}
                    {Math.round(settings.branchSteepness * 100)}%
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(settings.branchSteepness * 100)}
                    onChange={(e) =>
                      updateAppSettings({
                        branchSteepness: Number.parseInt(e.target.value, 10) / 100,
                      })
                    }
                  />
                </div>

                <div className="field-group" style={{ marginBottom: 12 }}>
                  <span className="field-label">
                    Масштаб панелей интерфейса: {Math.round(settings.uiControlScale * 100)}%
                  </span>
                  <input
                    type="range"
                    min={90}
                    max={140}
                    step={5}
                    value={Math.round(settings.uiControlScale * 100)}
                    onChange={(e) =>
                      updateAppSettings({
                        uiControlScale: Number.parseInt(e.target.value, 10) / 100,
                      })
                    }
                  />
                </div>

                <div className="field-group" style={{ marginBottom: 12 }}>
                  <span className="field-label">
                    Масштаб интерактивных элементов холста:{' '}
                    {Math.round(settings.canvasControlScale * 100)}%
                  </span>
                  <input
                    type="range"
                    min={85}
                    max={180}
                    step={5}
                    value={Math.round(settings.canvasControlScale * 100)}
                    onChange={(e) =>
                      updateAppSettings({
                        canvasControlScale: Number.parseInt(e.target.value, 10) / 100,
                      })
                    }
                  />
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn ${comfortActive ? 'btn-primary' : ''}`}
                    style={{ height: 32, fontSize: 12.5 }}
                    onClick={() => toggleComfortErgonomicMode()}
                  >
                    {comfortActive ? '👓 Крупный режим включён' : 'Включить 👓 Крупный режим'}
                  </button>

                  <button
                    type="button"
                    className={`btn ${settings.autoFlipSubtreeOnDrag ? 'btn-primary' : ''}`}
                    style={{ height: 32, fontSize: 12.5 }}
                    onClick={() =>
                      updateAppSettings({
                        autoFlipSubtreeOnDrag: !settings.autoFlipSubtreeOnDrag,
                      })
                    }
                  >
                    Авто-разворот кроны C2→P3:{' '}
                    {settings.autoFlipSubtreeOnDrag ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'contours' && (
            <div className="admin-wb-section-stack">
              <div className="admin-wb-card">
                <h3 className="admin-wb-card-title">
                  <Sparkles size={14} /> Архитектура трёх режимов терминологии и среды
                </h3>
                <div className="admin-contour-summary">
                  <div>
                    <strong>1. Базовый режим (Standard / Free):</strong> активен культурно-нейтральный
                    светский / научно-когнитивный словарь (<code>neutral</code>), без ботанических
                    слов и без заблокированных переключателей.
                  </div>
                  <div>
                    <strong>2. Расширенный режим словарей (порт <code>uiLexicons</code>):</strong>{' '}
                    зарегистрировано внешних словарей: <strong>{registeredLexicons.length}</strong>.
                    При подключении коммерческого пакета со словарём «Живой сад» в окне обычных
                    настроек автоматически открывается переключатель{' '}
                    <em>«Терминология интерфейса»</em>.
                  </div>
                  <div>
                    <strong>3. Режим автора / Admin (активен сейчас):</strong> даёт прямой доступ к
                    эталонному садовому канону (Источнику правды), сопоставлению с когнитивным и
                    прикладным словарями, живому fine-tuning и экспорту JSON/TypeScript.
                  </div>
                </div>

                <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    data-testid="admin-disable-mode-btn"
                    className="btn"
                    style={{ height: 32, fontSize: 12.5 }}
                    onClick={() => setAdminModeEnabled(false)}
                  >
                    Выйти из режима Admin (вернуться в обычный вид)
                  </button>
                </div>
              </div>

              <div className="admin-wb-card">
                <h3 className="admin-wb-card-title">
                  Живое управление модулями PluginRegistry ({pluginCatalog.length})
                </h3>
                <div className="admin-plugins-list">
                  {pluginCatalog.map(({ plugin, enabled }) => (
                    <label key={plugin.id} className="admin-plugin-row">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 12.8 }}>
                          {plugin.name}{' '}
                          <code style={{ fontSize: 11, opacity: 0.75 }}>{plugin.id}</code>
                        </div>
                        <div style={{ fontSize: 11.8, color: 'var(--text-secondary)' }}>
                          {plugin.description}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => setPluginEnabled(plugin.id, e.target.checked)}
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab.startsWith('plugin:') &&
            registeredAdminPanels
              .filter((p) => `plugin:${p.id}` === activeTab)
              .map((p) => <div key={p.id}>{p.render()}</div>)}
        </div>
      </aside>
    </div>
  );
};
