import { useStore } from '@tanstack/react-store';
import { Store } from '@tanstack/store';
import { useEffect, useState } from 'react';
import type { MinimapVisibilityMode } from '../geometry/minimap';
import type { AgentInitiativeMode, WorkspaceViewMode } from '../model/types';
import { resetEntityVisualDefaults } from './entityVisualDefaultsStore';

export type GridPatternStyle = 'dots' | 'lines' | 'none';
export type UiAppearanceMode = 'light' | 'dark' | 'system';
export type FastToolbarDock = 'bottom' | 'left';
export type HeaderUxParadigm = 'instream' | 'classic';
export type IntentionGlyphFamily = 'topology' | 'biomorphic' | 'portal' | 'orbit';
export type IntentionGlyphLabelMode = 'functional' | 'narrative' | 'glyph-only';
export type AiContextScope = 'focus-subtree' | 'neighborhood';
export type AiResponseLanguage = 'auto' | 'ru' | 'en';
export type AiNodeDensity = 'concise' | 'detailed';

export interface ComfortModeRestoreSnapshot {
  uiControlScale: number;
  canvasControlScale: number;
  fastToolbarShowLabels: boolean;
  headerUxParadigm: HeaderUxParadigm;
}

export const COMFORT_MODE_UI_SCALE = 1.35;
export const COMFORT_MODE_CANVAS_SCALE = 1.55;

export const DEFAULT_FAST_TOOLBAR_ACTIONS: string[] = [
  'number-nodes',
  'toggle-boundary',
  'toggle-pin',
  'toggle-lock',
  'aqal-hotspot',
];

export interface AppSettings {
  uiAppearance: UiAppearanceMode;
  uiControlScale: number;
  canvasControlScale: number;
  gridStyle: GridPatternStyle;
  gridStep: number;
  gridDotRadius: number;
  gridOpacityLight: number;
  gridOpacityDark: number;
  defaultThemeId: string;
  defaultViewMode: WorkspaceViewMode;
  defaultFontFamily: string;
  autoFlipSubtreeOnDrag: boolean;
  /** Крутизна S-колена органических под-веток по умолчанию (0.0 — пологий, 0.45 — баланс, 1.0 — крутой) */
  branchSteepness: number;
  zoomSensitivity: number;
  showSelectionHints: boolean;
  autoSaveDelayMs: number;
  mainToolbarAutoHide: boolean;
  fastToolbarVisible: boolean;
  fastToolbarDock: FastToolbarDock;
  fastToolbarShowLabels: boolean;
  fastToolbarActions: string[];
  headerUxParadigm: HeaderUxParadigm;
  intentionGlyphFamily: IntentionGlyphFamily;
  intentionGlyphLabelMode: IntentionGlyphLabelMode;
  /** Активный терминологический профиль интерфейса ('neutral' по умолчанию, либо id из порта uiLexicons) */
  uiLexiconId: string;
  showHorizonCompass: boolean;
  /** Разрешена ли опциональная боковая шторка контекстного чата «✦ Диалог у ветви» */
  aiContextualChatEnabled: boolean;
  /** ID предпочитаемого провайдера CoThinkingAgentContribution (пустая строка — авто-выбор) */
  preferredAiProviderId: string;
  /** Объём отправляемого структурного среза карты ('focus-subtree' ~40 узлов | 'neighborhood' до 400 узлов) */
  aiContextScope: AiContextScope;
  /** Включать ли очищенный от HTML текст заметок узлов в контекст сомыслителя */
  aiIncludeNotes: boolean;
  /** Включать ли выдержки и метаданные прикреплённых документов в контекст сомыслителя */
  aiIncludeDocumentExcerpts: boolean;
  /** Язык формулировок сомыслителя ('auto' по языку карты | 'ru' | 'en') */
  aiResponseLanguage: AiResponseLanguage;
  /** Плотность формулировок ('concise' 3–7 слов в заголовке | 'detailed') */
  aiNodeDensity: AiNodeDensity;
  /** Дефолтный темперамент агентов при приглашении в «⚭ Круг» */
  aiDefaultInitiativeMode: AgentInitiativeMode;
  /** Сохранённый снимок размеров для точного возврата при выключении «Крупного спокойного режима» */
  comfortModeRestore: ComfortModeRestoreSnapshot | null;
  /** Показывать ли однократные ненавязчивые контекстные микро-подсказки по мере роста карты (Just-in-Time Whispers) */
  onboardingWhispersEnabled: boolean;
  /** Режим показа миникарты навигации ('auto' — при выходе карты за экран | 'always' | 'hidden') */
  minimapMode: MinimapVisibilityMode;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  uiAppearance: 'light',
  uiControlScale: 1.15,
  canvasControlScale: 1.25,
  gridStyle: 'dots',
  gridStep: 36,
  gridDotRadius: 1.25,
  gridOpacityLight: 0.75,
  gridOpacityDark: 0.42,
  defaultThemeId: 'clean-v4',
  defaultViewMode: 'organic',
  defaultFontFamily: 'Helvetica Neue',
  autoFlipSubtreeOnDrag: true,
  branchSteepness: 0.45,
  zoomSensitivity: 1,
  showSelectionHints: true,
  autoSaveDelayMs: 400,
  mainToolbarAutoHide: false,
  fastToolbarVisible: true,
  fastToolbarDock: 'bottom',
  fastToolbarShowLabels: false,
  fastToolbarActions: [...DEFAULT_FAST_TOOLBAR_ACTIONS],
  headerUxParadigm: 'instream',
  intentionGlyphFamily: 'topology',
  intentionGlyphLabelMode: 'functional',
  uiLexiconId: 'neutral',
  showHorizonCompass: true,
  aiContextualChatEnabled: true,
  preferredAiProviderId: '',
  aiContextScope: 'neighborhood',
  aiIncludeNotes: true,
  aiIncludeDocumentExcerpts: true,
  aiResponseLanguage: 'auto',
  aiNodeDensity: 'concise',
  aiDefaultInitiativeMode: 'reflective',
  comfortModeRestore: null,
  onboardingWhispersEnabled: true,
  minimapMode: 'auto',
};

const STORAGE_KEY = 'mindmapix:appSettings:v1';

function clamp(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  const s = raw ?? {};
  const uiAppearance: UiAppearanceMode =
    s.uiAppearance === 'light' || s.uiAppearance === 'dark' || s.uiAppearance === 'system'
      ? s.uiAppearance
      : DEFAULT_APP_SETTINGS.uiAppearance;
  const gridStyle: GridPatternStyle =
    s.gridStyle === 'dots' || s.gridStyle === 'lines' || s.gridStyle === 'none'
      ? s.gridStyle
      : DEFAULT_APP_SETTINGS.gridStyle;
  const defaultViewMode: WorkspaceViewMode =
    s.defaultViewMode === 'organic' ||
    s.defaultViewMode === 'speed' ||
    s.defaultViewMode === 'radial' ||
    s.defaultViewMode === 'capture'
      ? s.defaultViewMode
      : DEFAULT_APP_SETTINGS.defaultViewMode;

  return {
    uiAppearance,
    uiControlScale:
      Math.round(
        clamp(Number(s.uiControlScale), 0.9, 1.4, DEFAULT_APP_SETTINGS.uiControlScale) * 20,
      ) / 20,
    canvasControlScale:
      Math.round(
        clamp(Number(s.canvasControlScale), 0.85, 1.8, DEFAULT_APP_SETTINGS.canvasControlScale) *
          20,
      ) / 20,
    gridStyle,
    gridStep: Math.round(clamp(Number(s.gridStep), 20, 64, DEFAULT_APP_SETTINGS.gridStep)),
    gridDotRadius:
      Math.round(clamp(Number(s.gridDotRadius), 0.7, 2.6, DEFAULT_APP_SETTINGS.gridDotRadius) * 20) /
      20,
    gridOpacityLight:
      Math.round(
        clamp(Number(s.gridOpacityLight), 0.08, 1, DEFAULT_APP_SETTINGS.gridOpacityLight) * 100,
      ) / 100,
    gridOpacityDark:
      Math.round(
        clamp(Number(s.gridOpacityDark), 0.08, 1, DEFAULT_APP_SETTINGS.gridOpacityDark) * 100,
      ) / 100,
    defaultThemeId:
      typeof s.defaultThemeId === 'string' && s.defaultThemeId.trim()
        ? s.defaultThemeId
        : DEFAULT_APP_SETTINGS.defaultThemeId,
    defaultViewMode,
    defaultFontFamily:
      typeof s.defaultFontFamily === 'string' && s.defaultFontFamily.trim()
        ? s.defaultFontFamily
        : DEFAULT_APP_SETTINGS.defaultFontFamily,
    autoFlipSubtreeOnDrag:
      typeof s.autoFlipSubtreeOnDrag === 'boolean'
        ? s.autoFlipSubtreeOnDrag
        : DEFAULT_APP_SETTINGS.autoFlipSubtreeOnDrag,
    branchSteepness:
      Math.round(
        clamp(Number(s.branchSteepness), 0, 1, DEFAULT_APP_SETTINGS.branchSteepness) * 20,
      ) / 20,
    zoomSensitivity:
      Math.round(clamp(Number(s.zoomSensitivity), 0.4, 2.2, DEFAULT_APP_SETTINGS.zoomSensitivity) * 10) /
      10,
    showSelectionHints:
      typeof s.showSelectionHints === 'boolean'
        ? s.showSelectionHints
        : DEFAULT_APP_SETTINGS.showSelectionHints,
    autoSaveDelayMs: Math.round(
      clamp(Number(s.autoSaveDelayMs), 200, 3000, DEFAULT_APP_SETTINGS.autoSaveDelayMs),
    ),
    mainToolbarAutoHide:
      typeof s.mainToolbarAutoHide === 'boolean'
        ? s.mainToolbarAutoHide
        : DEFAULT_APP_SETTINGS.mainToolbarAutoHide,
    fastToolbarVisible:
      typeof s.fastToolbarVisible === 'boolean'
        ? s.fastToolbarVisible
        : DEFAULT_APP_SETTINGS.fastToolbarVisible,
    fastToolbarDock:
      s.fastToolbarDock === 'bottom' || s.fastToolbarDock === 'left'
        ? s.fastToolbarDock
        : DEFAULT_APP_SETTINGS.fastToolbarDock,
    fastToolbarShowLabels:
      typeof s.fastToolbarShowLabels === 'boolean'
        ? s.fastToolbarShowLabels
        : DEFAULT_APP_SETTINGS.fastToolbarShowLabels,
    fastToolbarActions: Array.isArray(s.fastToolbarActions)
      ? Array.from(
          new Set(
            s.fastToolbarActions.filter(
              (item): item is string => typeof item === 'string' && item.trim().length > 0,
            ),
          ),
        )
      : [...DEFAULT_FAST_TOOLBAR_ACTIONS],
    headerUxParadigm:
      s.headerUxParadigm === 'instream' || s.headerUxParadigm === 'classic'
        ? s.headerUxParadigm
        : DEFAULT_APP_SETTINGS.headerUxParadigm,
    intentionGlyphFamily:
      s.intentionGlyphFamily === 'topology' ||
      s.intentionGlyphFamily === 'biomorphic' ||
      s.intentionGlyphFamily === 'portal' ||
      s.intentionGlyphFamily === 'orbit'
        ? s.intentionGlyphFamily
        : DEFAULT_APP_SETTINGS.intentionGlyphFamily,
    intentionGlyphLabelMode:
      s.intentionGlyphLabelMode === 'functional' ||
      s.intentionGlyphLabelMode === 'narrative' ||
      s.intentionGlyphLabelMode === 'glyph-only'
        ? s.intentionGlyphLabelMode
        : DEFAULT_APP_SETTINGS.intentionGlyphLabelMode,
    uiLexiconId:
      typeof s.uiLexiconId === 'string' && s.uiLexiconId.trim().length > 0
        ? s.uiLexiconId.trim()
        : DEFAULT_APP_SETTINGS.uiLexiconId,
    showHorizonCompass:
      typeof s.showHorizonCompass === 'boolean'
        ? s.showHorizonCompass
        : DEFAULT_APP_SETTINGS.showHorizonCompass,
    aiContextualChatEnabled:
      typeof s.aiContextualChatEnabled === 'boolean'
        ? s.aiContextualChatEnabled
        : DEFAULT_APP_SETTINGS.aiContextualChatEnabled,
    preferredAiProviderId:
      typeof s.preferredAiProviderId === 'string'
        ? s.preferredAiProviderId.trim()
        : DEFAULT_APP_SETTINGS.preferredAiProviderId,
    aiContextScope:
      s.aiContextScope === 'focus-subtree' || s.aiContextScope === 'neighborhood'
        ? s.aiContextScope
        : DEFAULT_APP_SETTINGS.aiContextScope,
    aiIncludeNotes:
      typeof s.aiIncludeNotes === 'boolean'
        ? s.aiIncludeNotes
        : DEFAULT_APP_SETTINGS.aiIncludeNotes,
    aiIncludeDocumentExcerpts:
      typeof s.aiIncludeDocumentExcerpts === 'boolean'
        ? s.aiIncludeDocumentExcerpts
        : DEFAULT_APP_SETTINGS.aiIncludeDocumentExcerpts,
    aiResponseLanguage:
      s.aiResponseLanguage === 'auto' ||
      s.aiResponseLanguage === 'ru' ||
      s.aiResponseLanguage === 'en'
        ? s.aiResponseLanguage
        : DEFAULT_APP_SETTINGS.aiResponseLanguage,
    aiNodeDensity:
      s.aiNodeDensity === 'concise' || s.aiNodeDensity === 'detailed'
        ? s.aiNodeDensity
        : DEFAULT_APP_SETTINGS.aiNodeDensity,
    aiDefaultInitiativeMode:
      s.aiDefaultInitiativeMode === 'on-beacon' ||
      s.aiDefaultInitiativeMode === 'reflective' ||
      s.aiDefaultInitiativeMode === 'sparring'
        ? s.aiDefaultInitiativeMode
        : DEFAULT_APP_SETTINGS.aiDefaultInitiativeMode,
    comfortModeRestore:
      s.comfortModeRestore &&
      typeof s.comfortModeRestore === 'object' &&
      Number.isFinite(Number(s.comfortModeRestore.uiControlScale)) &&
      Number.isFinite(Number(s.comfortModeRestore.canvasControlScale))
        ? {
            uiControlScale:
              Math.round(clamp(Number(s.comfortModeRestore.uiControlScale), 0.9, 1.4, 1.15) * 20) /
              20,
            canvasControlScale:
              Math.round(
                clamp(Number(s.comfortModeRestore.canvasControlScale), 0.85, 1.8, 1.25) * 20,
              ) / 20,
            fastToolbarShowLabels: Boolean(s.comfortModeRestore.fastToolbarShowLabels),
            headerUxParadigm:
              s.comfortModeRestore.headerUxParadigm === 'classic' ? 'classic' : 'instream',
          }
        : null,
    onboardingWhispersEnabled:
      typeof s.onboardingWhispersEnabled === 'boolean'
        ? s.onboardingWhispersEnabled
        : DEFAULT_APP_SETTINGS.onboardingWhispersEnabled,
    minimapMode:
      s.minimapMode === 'auto' || s.minimapMode === 'always' || s.minimapMode === 'hidden'
        ? s.minimapMode
        : DEFAULT_APP_SETTINGS.minimapMode,
  };
}

function loadInitialSettings(): AppSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_APP_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return sanitizeSettings(parsed);
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

function persistSettings(next: AppSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Игнорируем переполнение или приватный режим браузера
  }
}

export function applyDocumentControlScaleVars(settings: Pick<AppSettings, 'uiControlScale' | 'canvasControlScale'>): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty('--ui-control-scale', String(settings.uiControlScale));
  document.documentElement.style.setProperty(
    '--canvas-control-scale',
    String(settings.canvasControlScale),
  );
}

const initialSettings = loadInitialSettings();
applyDocumentControlScaleVars(initialSettings);

export const appSettingsStore = new Store<AppSettings>(initialSettings);

export function updateAppSettings(patch: Partial<AppSettings>): void {
  appSettingsStore.setState((prev) => {
    const next = sanitizeSettings({ ...prev, ...patch });
    persistSettings(next);
    applyDocumentControlScaleVars(next);
    return next;
  });
}

export function resetAppSettings(): void {
  const next = { ...DEFAULT_APP_SETTINGS };
  persistSettings(next);
  applyDocumentControlScaleVars(next);
  appSettingsStore.setState(() => next);
  resetEntityVisualDefaults();
}

export function useAppSettings(): AppSettings {
  return useStore(appSettingsStore, (s) => s);
}

/**
 * Поверх существующих шкал `uiControlScale` / `canvasControlScale` проверяет,
 * включён ли «Крупный спокойный режим» (для детей младших классов и старшего поколения 60+):
 * крупные элементы управления + текстовые подписи в нижнем доке.
 */
export function isComfortErgonomicMode(
  settings: Pick<AppSettings, 'uiControlScale' | 'canvasControlScale' | 'fastToolbarShowLabels'>,
): boolean {
  return (
    settings.uiControlScale >= 1.3 - 0.01 &&
    settings.canvasControlScale >= 1.5 - 0.01 &&
    settings.fastToolbarShowLabels === true
  );
}

export function enableComfortErgonomicMode(): void {
  const cur = appSettingsStore.state;
  if (isComfortErgonomicMode(cur)) return;
  updateAppSettings({
    comfortModeRestore: {
      uiControlScale: cur.uiControlScale,
      canvasControlScale: cur.canvasControlScale,
      fastToolbarShowLabels: cur.fastToolbarShowLabels,
      headerUxParadigm: cur.headerUxParadigm,
    },
    uiControlScale: COMFORT_MODE_UI_SCALE,
    canvasControlScale: COMFORT_MODE_CANVAS_SCALE,
    fastToolbarShowLabels: true,
    headerUxParadigm: 'instream',
  });
}

export function toggleComfortErgonomicMode(): boolean {
  const cur = appSettingsStore.state;
  if (isComfortErgonomicMode(cur)) {
    const restore = cur.comfortModeRestore;
    const shouldUseRestore =
      restore &&
      !(
        restore.uiControlScale >= 1.3 - 0.01 &&
        restore.canvasControlScale >= 1.5 - 0.01 &&
        restore.fastToolbarShowLabels === true
      );
    updateAppSettings({
      uiControlScale: shouldUseRestore
        ? restore.uiControlScale
        : DEFAULT_APP_SETTINGS.uiControlScale,
      canvasControlScale: shouldUseRestore
        ? restore.canvasControlScale
        : DEFAULT_APP_SETTINGS.canvasControlScale,
      fastToolbarShowLabels: shouldUseRestore
        ? restore.fastToolbarShowLabels
        : DEFAULT_APP_SETTINGS.fastToolbarShowLabels,
      headerUxParadigm: shouldUseRestore
        ? restore.headerUxParadigm
        : DEFAULT_APP_SETTINGS.headerUxParadigm,
      comfortModeRestore: null,
    });
    return false;
  }
  enableComfortErgonomicMode();
  return true;
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveUiIsDark(mode: UiAppearanceMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return getSystemPrefersDark();
}

export function applyDocumentUiThemeAttribute(isDark: boolean): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
}

export function toggleUiDarkAppearance(): void {
  const cur = appSettingsStore.state.uiAppearance;
  const currentlyDark = resolveUiIsDark(cur);
  const nextMode: UiAppearanceMode = currentlyDark ? 'light' : 'dark';
  updateAppSettings({ uiAppearance: nextMode });
  applyDocumentUiThemeAttribute(nextMode === 'dark');
}

export function useResolvedUiDark(): boolean {
  const mode = useStore(appSettingsStore, (s) => s.uiAppearance);
  const [sysDark, setSysDark] = useState<boolean>(() => getSystemPrefersDark());

  useEffect(() => {
    if (mode !== 'system' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    setSysDark(mql.matches);
    const onChange = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [mode]);

  const isDark = mode === 'dark' ? true : mode === 'light' ? false : sysDark;

  useEffect(() => {
    applyDocumentUiThemeAttribute(isDark);
  }, [isDark]);

  return isDark;
}
