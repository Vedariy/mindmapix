export const CLEAN_V4_PALETTE: string[] = [
  '#0088ce', // Голубой
  '#92d400', // Лаймово-зелёный
  '#ff6e00', // Оранжевый
  '#c50084', // Пурпурный
  '#2526a9', // Индиго
  '#00af3f', // Изумрудный
  '#d0103a', // Рубиновый
  '#6e2585', // Фиолетовый
];

export interface MapThemePreset {
  id: string;
  name: string;
  isDark: boolean;
  backgroundColor: string;
  textColor: string;
  centralFill: string;
  palette: string[];
}

export const MAP_THEME_PRESETS: MapThemePreset[] = [
  {
    id: 'clean-v4',
    name: 'Классика Органика',
    isDark: false,
    backgroundColor: '#ffffff',
    textColor: '#1e293b',
    centralFill: '#ffffff',
    palette: CLEAN_V4_PALETTE,
  },
  {
    id: 'ayoa-pastel',
    name: 'Modern Pastel',
    isDark: false,
    backgroundColor: '#f8fafc',
    textColor: '#0f172a',
    centralFill: '#ffffff',
    palette: [
      '#0ea5e9',
      '#10b981',
      '#f59e0b',
      '#ec4899',
      '#6366f1',
      '#14b8a6',
      '#f43f5e',
      '#8b5cf6',
    ],
  },
  {
    id: 'warm-paper',
    name: 'Тёплая бумага',
    isDark: false,
    backgroundColor: '#fdfaf3',
    textColor: '#292524',
    centralFill: '#fffbeb',
    palette: [
      '#0284c7',
      '#65a30d',
      '#ea580c',
      '#be185d',
      '#4338ca',
      '#059669',
      '#b91c1c',
      '#7e22ce',
    ],
  },
  {
    id: 'midnight-dark',
    name: 'Midnight Slate',
    isDark: true,
    backgroundColor: '#0f172a',
    textColor: '#e6edf7',
    centralFill: '#182235',
    palette: [
      '#38bdf8',
      '#a3e635',
      '#fb923c',
      '#f472b6',
      '#818cf8',
      '#34d399',
      '#fb7185',
      '#c084fc',
    ],
  },
  {
    id: 'obsidian-dark',
    name: 'Обсидиан Velvet',
    isDark: true,
    backgroundColor: '#12151e',
    textColor: '#e8ecf4',
    centralFill: '#1b202d',
    palette: [
      '#58a6ff',
      '#7ee787',
      '#ffa657',
      '#f778ba',
      '#a5a6ff',
      '#56d4dd',
      '#ff7b72',
      '#d2a8ff',
    ],
  },
];

export const DEFAULT_LEVEL_FONT_SIZES: number[] = [28, 22, 18, 16, 15, 14, 13, 12];

export const DEFAULT_BRANCH_THICKNESS: [number, number, number] = [35, 5, 1];

export const AVAILABLE_FONT_FAMILIES: string[] = [
  'Helvetica Neue',
  'Inter',
  'Arial',
  'Georgia',
  'Trebuchet MS',
  'JetBrains Mono',
];

export function decodeJavaColor(codeStr: string): string {
  const intVal = Number.parseInt(codeStr, 10);
  if (Number.isNaN(intVal)) {
    return '#ffffff';
  }
  const rgb = intVal & 0xffffff;
  return '#' + rgb.toString(16).padStart(6, '0');
}

export function normalizeHexColor(color: string | undefined, fallback = '#0088ce'): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  if (trimmed.toLowerCase() === 'white') return '#ffffff';
  if (trimmed.toLowerCase() === 'black') return '#000000';
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function lightenHex(hexColor: string, amount = 0.85): string {
  const hex = normalizeHexColor(hexColor, '#0088ce').slice(1);
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);

  const mix = (channel: number) => Math.round(channel + (255 - channel) * amount);
  const toHex = (channel: number) => Math.max(0, Math.min(255, channel)).toString(16).padStart(2, '0');

  return `#${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`;
}

export function tintForTheme(hexColor: string, isDark: boolean): string {
  if (!isDark) {
    return lightenHex(hexColor, 0.85);
  }
  // Для тёмной темы смешиваем цвет ветки с мягким графитово-сланцевым фоном #182030
  const hex = normalizeHexColor(hexColor, '#38bdf8').slice(1);
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const mixDark = (c: number, base: number) => Math.round(base * 0.78 + c * 0.22);
  const toHex = (channel: number) => Math.max(0, Math.min(255, channel)).toString(16).padStart(2, '0');
  return `#${toHex(mixDark(r, 24))}${toHex(mixDark(g, 32))}${toHex(mixDark(b, 48))}`;
}

export function getColorLuminance(hexColor: string | undefined): number {
  const hex = normalizeHexColor(hexColor, '#ffffff').slice(1);
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function isDarkBackgroundColor(hexColor: string | undefined): boolean {
  if (!hexColor) return false;
  return getColorLuminance(hexColor) < 110;
}

export function isDarkThemeId(themeId: string | undefined): boolean {
  if (!themeId) return false;
  const preset = MAP_THEME_PRESETS.find((p) => p.id === themeId);
  return Boolean(preset?.isDark);
}

/**
 * Неразрушающая адаптация слишком тёмных цветов веток (например, индиго #2526a9 из .imx) на тёмном холсте.
 */
export function adaptBranchColorForDark(branchColor: string, isDark: boolean): string {
  if (!isDark) return branchColor;
  const lum = getColorLuminance(branchColor);
  if (lum < 56) {
    return lightenHex(branchColor, 0.34);
  }
  if (lum < 78) {
    return lightenHex(branchColor, 0.18);
  }
  return branchColor;
}

/**
 * Неразрушающая адаптация тёмного текста (#0f172a / #1e293b) в мягкий светлый (#e6edf7) на тёмном холсте.
 */
export function adaptTextColorForDark(textColor: string | undefined, isDark: boolean): string {
  const raw = textColor || (isDark ? '#e6edf7' : '#0f172a');
  if (!isDark) return raw;
  return getColorLuminance(raw) < 105 ? '#e6edf7' : raw;
}

/**
 * Неразрушающая адаптация светлых заливок блоков и центральной идеи на тёмном холсте.
 */
export function adaptFillColorForDark(
  fillColor: string | undefined,
  branchColor: string,
  isDark: boolean,
  isCentral = false,
): string {
  if (!isDark) {
    return fillColor ?? (isCentral ? '#ffffff' : lightenHex(branchColor, 0.85));
  }
  if (!fillColor || getColorLuminance(fillColor) > 175) {
    return isCentral ? '#182132' : tintForTheme(branchColor, true);
  }
  return fillColor;
}

/**
 * Визуальный фон холста: если включён глобальный тёмный режим UI, мягко адаптирует дефолтный светлый фон карты.
 */
export function resolveCanvasBackground(
  docBgColor: string,
  docThemeId: string | undefined,
  uiIsDark: boolean,
): string {
  if (isDarkThemeId(docThemeId) || isDarkBackgroundColor(docBgColor)) {
    return docBgColor;
  }
  if (uiIsDark) {
    // Адаптируем стандартные светлые фоны пресетов в бархатный тёмный сланец без мутации документа
    const norm = normalizeHexColor(docBgColor, '#ffffff');
    if (norm === '#ffffff' || norm === '#f8fafc' || norm === '#fdfaf3') {
      return '#111622';
    }
  }
  return docBgColor;
}
