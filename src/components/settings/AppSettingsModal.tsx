import { useStore } from '@tanstack/react-store';
import {
  Archive,
  Blocks,
  Eye,
  GraduationCap,
  Lock,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import React, { useEffect } from 'react';
import {
  LOCALE_META,
  SUPPORTED_LANGUAGES,
  loadLanguage,
  setLanguage,
  useLanguage,
} from '../../core/model/interfaceLanguage';
import {
  AVAILABLE_FONT_FAMILIES,
  MAP_THEME_PRESETS,
  resolveCanvasBackground,
} from '../../core/model/palettes';
import type {
  AgentInitiativeMode,
  MapAiAccessPolicy,
  WorkspaceViewMode,
} from '../../core/model/types';
import { NEUTRAL_UI_LEXICON_ID } from '../../core/model/uiLexicon';
import {
  setPluginEnabled,
  usePluginCatalog,
  useRegisteredCoThinkingAgents,
  useRegisteredSettingsSections,
  useRegisteredUiLexicons,
} from '../../core/plugins/registry';
import {
  openAdminWorkbench,
  setAdminModeEnabled,
  useAdminTuningState,
} from '../../core/store/adminTuningStore';
import {
  type AiContextScope,
  type AiNodeDensity,
  type AiResponseLanguage,
  type GridPatternStyle,
  type HeaderUxParadigm,
  type IntentionGlyphLabelMode,
  type UiAppearanceMode,
  isComfortErgonomicMode,
  resetAppSettings,
  toggleComfortErgonomicMode,
  updateAppSettings,
  useAppSettings,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import { isEphemeralMap } from '../../io/storage/ephemeralVaultSession';
import {
  CORE_BASICS_TRACK_ID,
  resetAllOnboardingProgress,
  startOnboardingTrack,
} from '../../core/store/onboardingStore';
import type { EditorController } from '../../core/store/editorStore';
import {
  APP_VERSION,
  applyAppUpdate,
  checkForAppUpdate,
  useAppUpdateState,
} from '../../io/appUpdate';
import {
  EmergenceGlyph,
  HorizonCompassGlyph,
  INTENTION_GLYPH_FAMILIES,
  PreserveProjectGlyph,
} from '../common/IntentionGlyphs';

const CurrentMapCanvasSettings: React.FC<{ editor: EditorController }> = ({ editor }) => {
  const { t, format } = useLanguage();
  const docSettings = useStore(editor.store, (s) => s.doc.settings);
  const appSettings = useAppSettings();
  const uiDark = useResolvedUiDark();

  const resolvedCanvasBg = resolveCanvasBackground(
    docSettings.backgroundColor,
    docSettings.themeId,
    uiDark,
  );
  const activePreset = MAP_THEME_PRESETS.find((p) => p.id === (docSettings.themeId ?? 'clean-v4'));
  const defaultPresetBg = activePreset?.backgroundColor ?? '#ffffff';
  const effectiveSteepness = docSettings.branchSteepness ?? appSettings.branchSteepness;

  return (
    <section className="app-settings-section">
      <h3 className="app-settings-section-title">{t('Холст и стиль текущей карты')}</h3>

      <div className="field-group">
        <span className="field-label">{t('Фон холста')}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="color"
            aria-label={t('Цвет фона холста')}
            value={resolvedCanvasBg}
            onChange={(e) => editor.updateSettings({ backgroundColor: e.target.value })}
          />
          <button
            type="button"
            className={`popup-chip ${
              docSettings.backgroundColor.toLowerCase() === defaultPresetBg.toLowerCase()
                ? 'active'
                : ''
            }`}
            style={{ fontSize: 11.5 }}
            onClick={() => editor.updateSettings({ backgroundColor: defaultPresetBg })}
            title={t('Адаптировать фон автоматически под выбранную светлую/тёмную тему')}
          >
            {t('Авто (по теме)')}
          </button>
          <div style={{ display: 'inline-flex', gap: 5, marginLeft: 'auto' }}>
            {(
              [
                { hex: '#111622', label: 'Тёмный сланец' },
                { hex: '#ffffff', label: 'Чистый белый' },
                { hex: '#fdfaf3', label: 'Тёплая бумага' },
              ] as const
            ).map((sw) => (
              <button
                key={sw.hex}
                type="button"
                className={`color-swatch ${
                  resolvedCanvasBg.toLowerCase() === sw.hex ? 'selected' : ''
                }`}
                style={{ width: 22, height: 22, backgroundColor: sw.hex }}
                title={t(sw.label)}
                onClick={() => editor.updateSettings({ backgroundColor: sw.hex })}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="field-group">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="field-label">
            {format('Крутизна изгиба веток ({pct}%)', { pct: Math.round(effectiveSteepness * 100) })}
          </span>
          <div style={{ display: 'inline-flex', gap: 4 }}>
            {(
              [
                { label: 'Пологий', val: 0.15 },
                { label: 'Баланс', val: 0.45 },
                { label: 'Крутой', val: 0.85 },
              ] as const
            ).map((p) => (
              <button
                key={p.label}
                type="button"
                className={`popup-chip ${
                  Math.abs(effectiveSteepness - p.val) < 0.06 ? 'active' : ''
                }`}
                style={{ fontSize: 11, padding: '2px 7px' }}
                onClick={() => {
                  editor.updateSettings({ branchSteepness: p.val });
                  updateAppSettings({ branchSteepness: p.val });
                }}
              >
                {t(p.label)}
              </button>
            ))}
          </div>
        </div>
        <input
          type="range"
          aria-label={t('Крутизна изгиба веток')}
          min={0}
          max={1}
          step={0.05}
          value={effectiveSteepness}
          onChange={(e) => {
            const next = Number.parseFloat(e.target.value);
            editor.updateSettings({ branchSteepness: next });
            updateAppSettings({ branchSteepness: next });
          }}
        />
      </div>

      <div className="field-group">
        <span className="field-label">
          {format('Органичность изгибов ({val})', { val: docSettings.organicness })}
        </span>
        <input
          type="range"
          aria-label={t('Органичность изгибов')}
          min={-2}
          max={2}
          step={0.5}
          value={docSettings.organicness}
          onChange={(e) =>
            editor.updateSettings({ organicness: Number.parseFloat(e.target.value) })
          }
        />
      </div>

      <div className="field-group" style={{ marginTop: 6 }}>
        <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Lock size={13} />
          <span>{t('Доступ AI-сомыслителя к этой карте')}</span>
        </span>
        {isEphemeralMap(editor.store.state.doc.id) ? (
          <div
            style={{
              fontSize: 12,
              lineHeight: 1.45,
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {t('🔒 Сейф-режим: принудительно включён Air-Gapped (Без AI). Данные зашифрованной карты не передаются локальным и облачным моделям и не попадают в «Почву».')}
          </div>
        ) : (
        <div className="segmented-row" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
          {(
            [
              {
                id: 'enabled',
                label: 'Разрешён',
                hint: 'Разрешена работа выбранного активного AI-провайдера',
              },
              {
                id: 'local-only',
                label: '🏠 Локально',
                hint: 'Разрешены строго локальные модели на этой машине (localhost), облако заблокировано',
              },
              {
                id: 'air-gapped',
                label: '🔒 Без AI',
                hint: 'Air-Gapped режим: полная блокировка отправки топологии и скрытие AI-действий на этой карте',
              },
            ] as Array<{ id: MapAiAccessPolicy; label: string; hint: string }>
          ).map((policy) => {
            const activePolicy = docSettings.aiAccessPolicy ?? 'enabled';
            return (
              <button
                key={policy.id}
                type="button"
                data-map-ai-policy={policy.id}
                className={`btn ${activePolicy === policy.id ? 'btn-primary' : ''}`}
                style={{ height: 32, fontSize: 12, padding: '0 8px' }}
                title={t(policy.hint)}
                onClick={() => editor.updateSettings({ aiAccessPolicy: policy.id })}
              >
                {t(policy.label)}
              </button>
            );
          })}
        </div>
        )}
      </div>
    </section>
  );
};

interface AppSettingsModalProps {
  onBackups?: () => void;
  open: boolean;
  onClose: () => void;
  editor?: EditorController;
}

export const AppSettingsModal: React.FC<AppSettingsModalProps> = ({ open, onClose, onBackups, editor }) => {
  const { lang, t, format } = useLanguage();
  const settings = useAppSettings();
  const uiDark = useResolvedUiDark();
  const pluginCatalog = usePluginCatalog();
  const coThinkingProviders = useRegisteredCoThinkingAgents();
  const intelligenceSections = useRegisteredSettingsSections('intelligence');
  const registeredUiLexicons = useRegisteredUiLexicons();
  const adminTuning = useAdminTuningState();
  const appUpdate = useAppUpdateState();

  useEffect(() => {
    if (!open) return;
    void checkForAppUpdate();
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

  if (!open) return null;

  return (
    <div
      className="app-settings-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('Настройки приложения')}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="floating-panel app-settings-dialog" onPointerDown={(e) => e.stopPropagation()}>
        <div className="app-settings-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Settings size={18} style={{ color: 'var(--accent)' }} />
            <span style={{ fontSize: 15, fontWeight: 700 }}>{t('Настройки приложения')}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title={t('Закрыть (Esc)')}>
            <X size={17} />
          </button>
        </div>

        <div className="app-settings-body">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span className="badge">MindMapix v{APP_VERSION}</span>
              {appUpdate.updateAvailable && (
                <span
                  className="badge"
                  data-testid="app-update-available-badge"
                  style={{ color: 'var(--accent)', borderColor: 'var(--accent)' }}
                >
                  {appUpdate.remoteVersion && appUpdate.remoteVersion !== APP_VERSION
                    ? format('Доступна v{version}', { version: appUpdate.remoteVersion })
                    : t('Доступно обновление')}
                </span>
              )}
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                data-testid="app-update-btn"
                className={`btn ${appUpdate.updateAvailable ? 'btn-primary' : ''}`}
                disabled={appUpdate.updating}
                title={t('Сохранить открытую карту, сбросить кэш PWA / Service Worker и загрузить свежую версию приложения')}
                onClick={() => void applyAppUpdate({ editor })}
              >
                <RefreshCw size={15} />
                <span>{appUpdate.updating ? t('Обновление…') : t('Обновить приложение')}</span>
              </button>
              {onBackups && (
                <button
                  type="button"
                  className="btn"
                  aria-haspopup="dialog"
                  onClick={() => {
                    onClose();
                    onBackups();
                  }}
                >
                  <Archive size={16} /> {t('Резервные копии')}
                </button>
              )}
            </div>
          </div>
          {/* Секция 0: Тема и язык интерфейса */}
          <section className="app-settings-section">
            <h3 className="app-settings-section-title">{t('Внешний вид и тёмная тема')}</h3>

            <div className="field-group" data-testid="settings-interface-language-group">
              <span className="field-label">{t('Язык интерфейса')}</span>
              <div
                className="segmented-row"
                style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))' }}
              >
                {SUPPORTED_LANGUAGES.map((id) => {
                  const meta = LOCALE_META[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      lang={id}
                      data-interface-language={id}
                      aria-pressed={lang === id}
                      className={`btn ${lang === id ? 'btn-primary' : ''}`}
                      style={{ height: 34, fontSize: 12.5, padding: '0 8px' }}
                      onMouseEnter={() => void loadLanguage(id)}
                      onFocus={() => void loadLanguage(id)}
                      onClick={() => void setLanguage(id)}
                    >
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {t('Язык сохраняется локально и применяется на всех экранах и панелях приложения.')}
              </div>
            </div>

            <div className="field-group" style={{ marginTop: 4 }}>
              <span className="field-label">{t('Архитектура верхней среды')}</span>
              <div className="segmented-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
                {(
                  [
                    {
                      id: 'instream',
                      label: 'Поток (InStream)',
                      hint: 'Нейроэргономическая триада: открытое поле, мультиплексор оптик, кокон внимания, отдельная орбита соприсутствия и затихание при вводе',
                    },
                    {
                      id: 'classic',
                      label: 'Классика (Classic)',
                      hint: 'Привычная инструментальная панель с раздельными меню Карта / Экспорт и постоянными текстовыми подписями',
                    },
                  ] as Array<{ id: HeaderUxParadigm; label: string; hint: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    data-header-paradigm={mode.id}
                    className={`btn ${settings.headerUxParadigm === mode.id ? 'btn-primary' : ''}`}
                    style={{ height: 34, fontSize: 12.5, padding: '0 10px' }}
                    title={t(mode.hint)}
                    onClick={() => updateAppSettings({ headerUxParadigm: mode.id })}
                  >
                    <span>{t(mode.label)}</span>
                  </button>
                ))}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {settings.headerUxParadigm === 'instream'
                  ? t('Режим InStream убирает визуальный шум над холстом, собирает оптики мышления в единый слот «Оптика ▾», отделяет орбиту соприсутствия (⚭) от проекций и мягко приглушает шапку при печати текста.')
                  : t('Классический режим отображает развёрнутый ряд кнопок (Структура, История, Карта, Экспорт, отдельные линзы плагинов и Слайд-шоу).')}
              </div>
            </div>

            <div className="field-group" style={{ marginTop: 4 }}>
              <span className="field-label">{t('Режим интерфейса и адаптации холста')}</span>
              <div className="segmented-row" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
                {(
                  [
                    { id: 'light', label: 'Светлая', Icon: Sun },
                    { id: 'dark', label: 'Тёмная', Icon: Moon },
                    { id: 'system', label: 'Система', Icon: Monitor },
                  ] as Array<{ id: UiAppearanceMode; label: string; Icon: typeof Sun }>
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    className={`btn ${settings.uiAppearance === id ? 'btn-primary' : ''}`}
                    style={{ height: 34, fontSize: 12.5, padding: '0 8px' }}
                    onClick={() => updateAppSettings({ uiAppearance: id })}
                  >
                    <Icon size={14} />
                    <span>{t(label)}</span>
                  </button>
                ))}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {t('В тёмном режиме панели, инспектор и светлые карты мягко адаптируются под тёмный сланец без изменения сохранённых цветов документа.')}
              </div>
            </div>

            <div className="field-group" style={{ marginTop: 4 }}>
              <div className="comfort-settings-banner">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                    {t('👓 Крупный спокойный режим (детям и 60+)')}
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--text-secondary)',
                      lineHeight: 1.35,
                      marginTop: 2,
                    }}
                  >
                    {t('Одним кликом укрупняет кнопки и элементы на холсте, включает текстовые подписи в нижнем доке и убирает лишний шум шапки.')}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="settings-comfort-mode-toggle"
                  className={`btn ${isComfortErgonomicMode(settings) ? 'btn-primary' : ''}`}
                  style={{ height: 34, padding: '0 12px', fontSize: 12.5, flexShrink: 0 }}
                  onClick={() => toggleComfortErgonomicMode()}
                  aria-pressed={isComfortErgonomicMode(settings)}
                >
                  <Eye size={14} />
                  <span>{isComfortErgonomicMode(settings) ? t('Включён') : t('Включить')}</span>
                </button>
              </div>
            </div>

            <div className="field-group" style={{ marginTop: 4 }}>
              <span className="field-label">{t('Размер элементов управления')}</span>
              <div className="segmented-row" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
                {(
                  [
                    { label: 'Компактный', ui: 0.95, canvas: 1.0 },
                    { label: 'Крупный', ui: 1.15, canvas: 1.25 },
                    { label: 'Очень крупный', ui: 1.3, canvas: 1.5 },
                  ] as const
                ).map((preset) => {
                  const isActive =
                    Math.abs(settings.uiControlScale - preset.ui) < 0.03 &&
                    Math.abs(settings.canvasControlScale - preset.canvas) < 0.04;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      className={`btn ${isActive ? 'btn-primary' : ''}`}
                      style={{ height: 32, fontSize: 12, padding: '0 8px' }}
                      onClick={() =>
                        updateAppSettings({
                          uiControlScale: preset.ui,
                          canvasControlScale: preset.canvas,
                        })
                      }
                    >
                      {t(preset.label)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="app-settings-grid-2">
              <div className="field-group">
                <span className="field-label">
                  {format('Иконки панелей и меню: {pct}%', { pct: Math.round(settings.uiControlScale * 100) })}
                </span>
                <input
                  type="range"
                  aria-label={t('Размер иконок панелей и меню')}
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

              <div className="field-group">
                <span className="field-label">
                  {format('Элементы на холсте (пульт, бейджи, ручки): {pct}%', { pct: Math.round(settings.canvasControlScale * 100) })}
                </span>
                <input
                  type="range"
                  aria-label={t('Размер элементов управления на холсте')}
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
            </div>

            <div className="field-group" style={{ marginTop: 6 }}>
              <span className="field-label">{t('Визуальная грамматика глифов намерений в шапке')}</span>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 6,
                }}
              >
                {INTENTION_GLYPH_FAMILIES.map((fam) => {
                  const isActive = settings.intentionGlyphFamily === fam.id;
                  return (
                    <button
                      key={fam.id}
                      type="button"
                      className={`btn glyph-family-card ${isActive ? 'btn-primary' : ''}`}
                      style={{
                        height: 38,
                        fontSize: 12,
                        padding: '0 10px',
                        justifyContent: 'space-between',
                      }}
                      title={t(fam.hint)}
                      onClick={() => updateAppSettings({ intentionGlyphFamily: fam.id })}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {t(fam.label)}
                      </span>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          flexShrink: 0,
                          opacity: 0.92,
                        }}
                      >
                        <EmergenceGlyph size={17} family={fam.id} />
                        <PreserveProjectGlyph size={17} family={fam.id} />
                        <HorizonCompassGlyph size={16} family={fam.id} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="field-group" style={{ marginTop: 4 }}>
              <span className="field-label">{t('Подписи у глифов шапки')}</span>
              <div className="segmented-row" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
                {(
                  [
                    { id: 'functional', label: 'Карта / Экспорт' },
                    { id: 'narrative', label: 'Исток / Проекция' },
                    { id: 'glyph-only', label: 'Только глифы' },
                  ] as Array<{ id: IntentionGlyphLabelMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    className={`btn ${
                      settings.intentionGlyphLabelMode === mode.id ? 'btn-primary' : ''
                    }`}
                    style={{ height: 32, fontSize: 12, padding: '0 8px' }}
                    onClick={() => updateAppSettings({ intentionGlyphLabelMode: mode.id })}
                  >
                    {t(mode.label)}
                  </button>
                ))}
              </div>
            </div>

            {registeredUiLexicons.length > 0 && (
              <div
                className="field-group"
                style={{ marginTop: 4 }}
                data-testid="settings-ui-lexicon-group"
              >
                <span className="field-label">{t('Терминология интерфейса')}</span>
                <div
                  className="segmented-row"
                  style={{
                    gridTemplateColumns: `repeat(${Math.min(
                      3,
                      registeredUiLexicons.length + 1,
                    )}, minmax(0, 1fr))`,
                  }}
                >
                  <button
                    type="button"
                    data-ui-lexicon-option={NEUTRAL_UI_LEXICON_ID}
                    className={`btn ${
                      settings.uiLexiconId === NEUTRAL_UI_LEXICON_ID ||
                      !registeredUiLexicons.some((l) => l.id === settings.uiLexiconId)
                        ? 'btn-primary'
                        : ''
                    }`}
                    style={{ height: 32, fontSize: 12, padding: '0 8px' }}
                    title={t('Универсальная светская и научно-когнитивная терминология без ботанических метафор')}
                    onClick={() => updateAppSettings({ uiLexiconId: NEUTRAL_UI_LEXICON_ID })}
                  >
                    {t('Когнитивная (стандарт)')}
                  </button>

                  {registeredUiLexicons.map((lex) => (
                    <button
                      key={lex.id}
                      type="button"
                      data-ui-lexicon-option={lex.id}
                      className={`btn ${settings.uiLexiconId === lex.id ? 'btn-primary' : ''}`}
                      style={{ height: 32, fontSize: 12, padding: '0 8px' }}
                      title={lex.hint ?? lex.label}
                      onClick={() => updateAppSettings({ uiLexiconId: lex.id })}
                    >
                      {lex.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Секция 0.5: Холст и стиль текущей открытой карты */}
          {editor && <CurrentMapCanvasSettings editor={editor} />}

          {/* Секция 1: Холст и сетка */}
          <section className="app-settings-section">
            <h3 className="app-settings-section-title">{t('Холст и сетка')}</h3>

            <div className="field-group">
              <span className="field-label">{t('Стиль сетки')}</span>
              <div className="segmented-row" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
                {(
                  [
                    { id: 'dots', label: 'Точки' },
                    { id: 'lines', label: 'Линии' },
                    { id: 'none', label: 'Без сетки' },
                  ] as Array<{ id: GridPatternStyle; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`btn ${settings.gridStyle === item.id ? 'btn-primary' : ''}`}
                    style={{ height: 32, fontSize: 12.5, padding: '0 8px' }}
                    onClick={() => updateAppSettings({ gridStyle: item.id })}
                  >
                    {t(item.label)}
                  </button>
                ))}
              </div>
            </div>

            <div className="app-settings-grid-2">
              <div className="field-group">
                <span className="field-label">
                  {format('Яркость сетки (тёмная тема): {pct}%', { pct: Math.round(settings.gridOpacityDark * 100) })}
                </span>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={2}
                  value={Math.round(settings.gridOpacityDark * 100)}
                  onChange={(e) =>
                    updateAppSettings({
                      gridOpacityDark: Number.parseInt(e.target.value, 10) / 100,
                    })
                  }
                />
              </div>

              <div className="field-group">
                <span className="field-label">
                  {format('Яркость сетки (светлая тема): {pct}%', { pct: Math.round(settings.gridOpacityLight * 100) })}
                </span>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={2}
                  value={Math.round(settings.gridOpacityLight * 100)}
                  onChange={(e) =>
                    updateAppSettings({
                      gridOpacityLight: Number.parseInt(e.target.value, 10) / 100,
                    })
                  }
                />
              </div>

              <div className="field-group">
                <span className="field-label">{format('Шаг сетки: {px} px', { px: settings.gridStep })}</span>
                <input
                  type="range"
                  min={20}
                  max={60}
                  step={2}
                  value={settings.gridStep}
                  onChange={(e) =>
                    updateAppSettings({ gridStep: Number.parseInt(e.target.value, 10) })
                  }
                />
              </div>

              <div className="field-group">
                <span className="field-label">
                  {format('Размер точек: {px} px', { px: settings.gridDotRadius.toFixed(2) })}
                </span>
                <input
                  type="range"
                  min={0.8}
                  max={2.4}
                  step={0.05}
                  value={settings.gridDotRadius}
                  disabled={settings.gridStyle !== 'dots'}
                  onChange={(e) =>
                    updateAppSettings({ gridDotRadius: Number.parseFloat(e.target.value) })
                  }
                />
              </div>
            </div>
          </section>

          {/* Секция 2: Новые карты по умолчанию */}
          <section className="app-settings-section">
            <h3 className="app-settings-section-title">{t('Новые карты по умолчанию')}</h3>

            <div className="app-settings-grid-2">
              <div className="field-group">
                <span className="field-label">{t('Тема оформления')}</span>
                <select
                  className="input-control"
                  value={settings.defaultThemeId}
                  onChange={(e) => updateAppSettings({ defaultThemeId: e.target.value })}
                >
                  {MAP_THEME_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {t(preset.name)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <span className="field-label">{t('Режим отображения')}</span>
                <select
                  className="input-control"
                  value={settings.defaultViewMode}
                  onChange={(e) =>
                    updateAppSettings({ defaultViewMode: e.target.value as WorkspaceViewMode })
                  }
                >
                  <option value="organic">{t('Органика (iMindMap)')}</option>
                  <option value="speed">{t('Speed Map (Капсулы)')}</option>
                  <option value="radial">{t('Радиус 360°')}</option>
                  <option value="capture">{t('Пузыри (Fast Capture)')}</option>
                </select>
              </div>

              <div className="field-group">
                <span className="field-label">{t('Шрифт новых узлов')}</span>
                <select
                  className="input-control"
                  value={settings.defaultFontFamily}
                  onChange={(e) => updateAppSettings({ defaultFontFamily: e.target.value })}
                >
                  {AVAILABLE_FONT_FAMILIES.map((font) => (
                    <option key={font} value={font}>
                      {font}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <span className="field-label">
                  {format('Задержка автосохранения: {ms} мс', { ms: settings.autoSaveDelayMs })}
                </span>
                <input
                  type="range"
                  min={200}
                  max={2000}
                  step={100}
                  value={settings.autoSaveDelayMs}
                  onChange={(e) =>
                    updateAppSettings({ autoSaveDelayMs: Number.parseInt(e.target.value, 10) })
                  }
                />
              </div>
            </div>
          </section>

          {/* Секция 3: Поведение и навигация */}
          <section className="app-settings-section">
            <h3 className="app-settings-section-title">{t('Поведение и навигация')}</h3>

            <label className="app-settings-toggle-row">
              <div>
                <div className="app-settings-toggle-title">
                  {t('Авто-разворот поддерева по касательной C2 → P3')}
                </div>
                <div className="app-settings-toggle-desc">
                  {t('Зеркально отражать дочерние ветки при переносе через центр или изгибе контрольной точкой C2')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoFlipSubtreeOnDrag}
                onChange={(e) => updateAppSettings({ autoFlipSubtreeOnDrag: e.target.checked })}
              />
            </label>

            <label className="app-settings-toggle-row">
              <div>
                <div className="app-settings-toggle-title">
                  {t('Подсказка мультивыделения на холсте')}
                </div>
                <div className="app-settings-toggle-desc">
                  {t('Показывать нижнюю плашку счётчика и подсказок при выделении нескольких объектов')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.showSelectionHints}
                onChange={(e) => updateAppSettings({ showSelectionHints: e.target.checked })}
              />
            </label>

            <label className="app-settings-toggle-row">
              <div>
                <div className="app-settings-toggle-title">
                  {t('Контекстные микро-подсказки при освоении механик')}
                </div>
                <div className="app-settings-toggle-desc">
                  {t('Однократные тихие подсказки по мере роста вашей карты (например, про 2D-вращение широкой кроны ↺ или чтение вложений в Split-Screen)')}
                </div>
              </div>
              <input
                type="checkbox"
                data-testid="settings-whispers-toggle"
                checked={settings.onboardingWhispersEnabled}
                onChange={(e) =>
                  updateAppSettings({ onboardingWhispersEnabled: e.target.checked })
                }
              />
            </label>

            <div className="comfort-settings-banner" style={{ marginTop: 6 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                  {t('🎓 Интерактивное обучение («Руки помнят»)')}
                </div>
                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    lineHeight: 1.35,
                    marginTop: 2,
                  }}
                >
                  {t('Сбросить пройденные треки и однократные подсказки и запустить живую практику на холсте.')}
                </div>
              </div>
              <button
                type="button"
                data-testid="settings-restart-onboarding-btn"
                className="btn"
                style={{ height: 32, padding: '0 11px', fontSize: 12, flexShrink: 0 }}
                onClick={() => {
                  resetAllOnboardingProgress();
                  startOnboardingTrack(CORE_BASICS_TRACK_ID, { resetTrackSteps: true });
                  onClose();
                }}
              >
                <GraduationCap size={14} />
                <span>{t('Пройти заново')}</span>
              </button>
            </div>

            <label className="app-settings-toggle-row">
              <div>
                <div className="app-settings-toggle-title">
                  {t('Компас Намерения и Горизонта у названия карты')}
                </div>
                <div className="app-settings-toggle-desc">
                  {t('Тихий глиф-ориентир для фиксации цели исследования, проекции веток на новые контексты и проращивания связанных пространств')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.showHorizonCompass}
                onChange={(e) => updateAppSettings({ showHorizonCompass: e.target.checked })}
              />
            </label>

            <label className="app-settings-toggle-row">
              <div>
                <div className="app-settings-toggle-title">
                  {t('Режим Дзен — автоскрытие верхней шапки документа')}
                </div>
                <div className="app-settings-toggle-desc">
                  {t('Освобождает максимум места на холсте: шапка скрыта и плавно выезжает при наведении на компактный логотип в левом верхнем углу')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.mainToolbarAutoHide}
                onChange={(e) => updateAppSettings({ mainToolbarAutoHide: e.target.checked })}
              />
            </label>

            <label className="app-settings-toggle-row">
              <div>
                <div className="app-settings-toggle-title">
                  {t('Пользовательская Fast-панель быстрых действий')}
                </div>
                <div className="app-settings-toggle-desc">
                  {t('Ваши закреплённые ускорители (встроены без дублей в нижний док создания или вынесены отдельной вертикальной рейкой слева)')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.fastToolbarVisible}
                onChange={(e) => updateAppSettings({ fastToolbarVisible: e.target.checked })}
              />
            </label>

            {!editor && (
              <div className="field-group" style={{ marginTop: 4 }}>
                <span className="field-label">
                  {format('Крутизна изгиба под-веток по умолчанию: {pct}% ({label})', {
                    pct: Math.round(settings.branchSteepness * 100),
                    label:
                      settings.branchSteepness < 0.3
                        ? t('Пологий')
                        : settings.branchSteepness > 0.68
                          ? t('Крутой')
                          : t('Сбалансированный'),
                  })}
                </span>
                <input
                  type="range"
                  aria-label={t('Крутизна изгиба под-веток')}
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.branchSteepness}
                  onChange={(e) => {
                    const next = Number.parseFloat(e.target.value);
                    updateAppSettings({ branchSteepness: next });
                  }}
                />
              </div>
            )}

            <div className="field-group" style={{ marginTop: 4 }}>
              <span className="field-label">
                {format('Чувствительность масштабирования: {val}×', { val: settings.zoomSensitivity.toFixed(1) })}
              </span>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.1}
                value={settings.zoomSensitivity}
                onChange={(e) =>
                  updateAppSettings({ zoomSensitivity: Number.parseFloat(e.target.value) })
                }
              />
            </div>
          </section>

          {/* Секция 3.5: Интеллект, контекстный диалог и границы приватности */}
          <section
            className="app-settings-section"
            data-testid="app-settings-intelligence-section"
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <h3
                className="app-settings-section-title"
                style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}
              >
                <Sparkles size={14} style={{ color: 'var(--accent)' }} />
                <span>{t('Интеллект и приватность')}</span>
              </h3>
              <span className="badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <ShieldCheck size={11} /> Zero-Lock
              </span>
            </div>

            {coThinkingProviders.length > 0 && (
              <div className="field-group">
                <span className="field-label">{t('Активный контур сомыслителя')}</span>
                <select
                  aria-label={t('Активный контур сомыслителя')}
                  className="input-control"
                  value={settings.preferredAiProviderId}
                  onChange={(e) =>
                    updateAppSettings({ preferredAiProviderId: e.target.value })
                  }
                >
                  <option value="">{t('Автоматически (приоритет активного контура)')}</option>
                  {coThinkingProviders.map((prov) => (
                    <option key={prov.id} value={prov.id}>
                      {prov.label} {prov.locality === 'loopback' ? '· localhost' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="app-settings-toggle-row">
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  {t('Контекстная шторка «✦ Диалог у ветви»')}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {t('Опциональный личный кокон беседы по выбранной ветви (0 px в закрытом виде, не сохраняется в .omx)')}
                </div>
              </div>
              <input
                type="checkbox"
                aria-label={t('Контекстная шторка Диалог у ветви')}
                checked={settings.aiContextualChatEnabled}
                onChange={(e) =>
                  updateAppSettings({ aiContextualChatEnabled: e.target.checked })
                }
              />
            </label>

            <div className="field-group">
              <span className="field-label">{t('Граница отправляемого контекста карты')}</span>
              <div className="segmented-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
                {(
                  [
                    {
                      id: 'focus-subtree',
                      label: 'Только ветвь (до 40 узл.)',
                      hint: 'Выбранные узлы, их предки и потомки. В диалоге отправляется только текущая реплика.',
                    },
                    {
                      id: 'neighborhood',
                      label: 'Окрестность карты',
                      hint: 'Может включать другие ветви и корни. Объём зависит от выбранного провайдера.',
                    },
                  ] as Array<{ id: AiContextScope; label: string; hint: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-ai-context-scope={item.id}
                    className={`btn ${settings.aiContextScope === item.id ? 'btn-primary' : ''}`}
                    style={{ height: 32, fontSize: 12, padding: '0 8px' }}
                    title={t(item.hint)}
                    onClick={() => updateAppSettings({ aiContextScope: item.id })}
                  >
                    {t(item.label)}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 6 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={settings.aiIncludeNotes}
                    onChange={(e) => updateAppSettings({ aiIncludeNotes: e.target.checked })}
                  />
                  <span>{t('Включать заметки узлов')}</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={settings.aiIncludeDocumentExcerpts}
                    onChange={(e) =>
                      updateAppSettings({ aiIncludeDocumentExcerpts: e.target.checked })
                    }
                  />
                  <span>{t('Включать выдержки документов')}</span>
                </label>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <div className="field-group">
                <span className="field-label">{t('Язык ответов')}</span>
                <select
                  aria-label={t('Язык ответов сомыслителя')}
                  className="input-control"
                  value={settings.aiResponseLanguage}
                  onChange={(e) =>
                    updateAppSettings({
                      aiResponseLanguage: e.target.value as AiResponseLanguage,
                    })
                  }
                >
                  <option value="auto">{t('Авто (по карте)')}</option>
                  <option value="ru">Русский</option>
                  <option value="en">English</option>
                </select>
              </div>

              <div className="field-group">
                <span className="field-label">{t('Плотность узлов')}</span>
                <select
                  aria-label={t('Плотность формулировок узлов')}
                  className="input-control"
                  value={settings.aiNodeDensity}
                  onChange={(e) =>
                    updateAppSettings({
                      aiNodeDensity: e.target.value as AiNodeDensity,
                    })
                  }
                >
                  <option value="concise">{t('Лаконично (3–7 слов)')}</option>
                  <option value="detailed">{t('Развёрнуто')}</option>
                </select>
              </div>

              <div className="field-group">
                <span className="field-label">{t('Темперамент в Круге')}</span>
                <select
                  aria-label={t('Дефолтный темперамент в Круге')}
                  className="input-control"
                  value={settings.aiDefaultInitiativeMode}
                  onChange={(e) =>
                    updateAppSettings({
                      aiDefaultInitiativeMode: e.target.value as AgentInitiativeMode,
                    })
                  }
                >
                  <option value="reflective">{t('Тихий наблюдатель')}</option>
                  <option value="on-beacon">{t('Только по маяку')}</option>
                  <option value="sparring">{t('Спарринг-оппонент')}</option>
                </select>
              </div>
            </div>

            {intelligenceSections.map((section) => (
              <div
                key={section.id}
                data-settings-contribution-id={section.id}
                style={{
                  marginTop: 6,
                  paddingTop: 10,
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                {section.render({ isDark: uiDark, editor })}
              </div>
            ))}
          </section>

          {/* Секция 4: Плагины и модульные лицензии (MIT Core + Apache-2.0 Plugins) */}
          {pluginCatalog.length > 0 && (
            <section className="app-settings-section">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <h3
                  className="app-settings-section-title"
                  style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}
                >
                  <Blocks size={14} style={{ color: 'var(--accent)' }} />
                  <span>{t('Модульные плагины')}</span>
                </h3>
                <span className="badge">{t('Ядро: MIT')}</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {pluginCatalog.map(({ plugin, enabled }) => (
                  <label
                    key={plugin.id}
                    className="app-settings-toggle-row"
                    style={{ alignItems: 'flex-start', gap: 12 }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 6,
                          fontSize: 13,
                          fontWeight: 600,
                        }}
                      >
                        <span>{plugin.name}</span>
                        <span className="badge">{plugin.license}</span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>
                          v{plugin.version}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: 'var(--text-secondary)',
                          marginTop: 3,
                          lineHeight: 1.4,
                        }}
                      >
                        {plugin.description}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={enabled}
                      aria-label={format('Плагин {name}', { name: plugin.name })}
                      style={{ marginTop: 3 }}
                      onChange={(e) => setPluginEnabled(plugin.id, e.target.checked)}
                    />
                  </label>
                ))}
              </div>
            </section>
          )}

          {/* Секция автора / калибровки (Режим Admin) */}
          <section className="app-settings-section" data-testid="settings-admin-mode-section">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <h3 className="app-settings-section-title" style={{ margin: 0 }}>
                {t('Лаборатория автора (режим Admin)')}
              </h3>
              <span className="badge">⌘⌥⇧A</span>
            </div>

            <label
              className="app-settings-toggle-row"
              style={{ alignItems: 'flex-start', gap: 12 }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  {t('Включить режим Admin (калибровка терминологии и среды)')}
                </div>
                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    marginTop: 3,
                    lineHeight: 1.4,
                  }}
                >
                  {t('Открывает доступ к эталонному садовому канону (Источнику правды), сопоставлению всех словарных регистров, живому fine-tuning терминов и экспорту JSON / TypeScript.')}
                </div>
              </div>
              <input
                type="checkbox"
                data-testid="settings-admin-mode-checkbox"
                checked={adminTuning.adminModeEnabled}
                onChange={(e) => setAdminModeEnabled(e.target.checked)}
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                data-testid="settings-open-admin-workbench-btn"
                className="btn btn-primary"
                style={{ height: 32, fontSize: 12.5, padding: '0 12px' }}
                onClick={() => {
                  onClose();
                  openAdminWorkbench();
                }}
              >
                {t('Открыть лабораторию Admin →')}
              </button>
            </div>
          </section>
        </div>

        <div className="app-settings-footer">
          <button
            type="button"
            className="btn"
            style={{ height: 34, fontSize: 12.5 }}
            onClick={() => resetAppSettings()}
          >
            <RotateCcw size={14} />
            <span>{t('Сбросить по умолчанию')}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 34, fontSize: 13 }}
            onClick={onClose}
          >
            {t('Готово')}
          </button>
        </div>
      </div>
    </div>
  );
};
