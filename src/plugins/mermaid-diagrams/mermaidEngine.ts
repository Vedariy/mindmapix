// SPDX-License-Identifier: Apache-2.0

import DOMPurify from 'dompurify';
import type { MermaidConfig } from 'mermaid';
import { getNodeContent, resolveContentDisplaySummary } from '../../core/model/content';
import type { MapDocument, MindNode } from '../../core/model/types';

export interface MermaidDiagramTemplate {
  id: string;
  label: string;
  shortLabel: string;
  code: string;
}

export interface MermaidRenderOptions {
  isDark: boolean;
  /**
   * При `true` отключает HTML-лейблы (`<foreignObject>`), чтобы SVG гарантированно
   * рендерился внутри `<image href="blob:...">`, экспортировался в PNG через `<canvas>`
   * и корректно открывался в любых внешних векторных редакторах.
   */
  standaloneSvg?: boolean;
}

export interface MermaidRenderOutput {
  svg: string;
  width: number;
  height: number;
  diagramType: string;
}

export type MermaidCustomRendererFn = (
  code: string,
  options: MermaidRenderOptions,
) => Promise<MermaidRenderOutput>;

export const MERMAID_TEMPLATES: MermaidDiagramTemplate[] = [
  {
    id: 'flowchart',
    label: 'Блок-схема (Flowchart)',
    shortLabel: 'Блок-схема',
    code: `flowchart LR
    A([Идея]) --> B{Проверка гипотезы}
    B -->|Подтверждена| C[Прототип]
    B -->|Нужна правка| D[Уточнение]
    D --> B
    C --> E((Релиз))`,
  },
  {
    id: 'sequence',
    label: 'Диаграмма последовательности (Sequence)',
    shortLabel: 'Sequence',
    code: `sequenceDiagram
    participant U as Пользователь
    participant A as Приложение
    participant S as Сервис
    U->>A: Запрос действия
    A->>S: Проверка и расчёт
    alt Успешно
        S-->>A: Результат 200 OK
        A-->>U: Отобразить ответ
    else Ошибка
        S-->>A: Код ошибки
        A-->>U: Показать подсказку
    end`,
  },
  {
    id: 'state',
    label: 'Диаграмма состояний (State)',
    shortLabel: 'Состояния',
    code: `stateDiagram-v2
    [*] --> Черновик
    Черновик --> НаПроверке : Отправить
    НаПроверке --> Опубликовано : Принять
    НаПроверке --> Черновик : На доработку
    Опубликовано --> Архив : Завершить
    Архив --> [*]`,
  },
  {
    id: 'er',
    label: 'Схема данных (ER)',
    shortLabel: 'ER-схема',
    code: `erDiagram
    WORKSPACE ||--o{ MAP : contains
    MAP ||--|{ NODE : has
    NODE ||--o{ ASSET : attaches
    WORKSPACE {
        string id PK
        string name
    }
    MAP {
        string id PK
        string title
    }
    NODE {
        string id PK
        string text
    }`,
  },
  {
    id: 'class',
    label: 'Диаграмма классов (Class)',
    shortLabel: 'Классы',
    code: `classDiagram
    class PluginRegistry {
        +registerPlugin(plugin)
        +setPluginEnabled(id, enabled)
    }
    class MindMapixPlugin {
        +string id
        +string license
    }
    PluginRegistry o-- MindMapixPlugin : manages`,
  },
  {
    id: 'gantt',
    label: 'Диаграмма Ганта (Gantt)',
    shortLabel: 'Гант',
    code: `gantt
    title Дорожная карта релиза
    dateFormat  YYYY-MM-DD
    section Исследование
    Архитектура       :done,    a1, 2026-01-05, 5d
    Прототип          :active,  a2, after a1, 7d
    section Реализация
    Разработка        :         b1, after a2, 10d
    Тестирование      :         b2, after b1, 4d`,
  },
  {
    id: 'timeline',
    label: 'Хронология (Timeline)',
    shortLabel: 'Таймлайн',
    code: `timeline
    title Ключевые этапы проекта
    Этап 1 : Исследование : Интервью с пользователями
    Этап 2 : MVP : Пилотный запуск
    Этап 3 : Масштабирование : Плагинная экосистема`,
  },
  {
    id: 'mindmap',
    label: 'Интеллект-карта (Mindmap)',
    shortLabel: 'Mindmap',
    code: `mindmap
  root((Центральная тема))
    Стратегия
      Цели
      Риски
    Продукт
      Сценарии
      Метрики`,
  },
];

const DIAGRAM_HEADER_PATTERNS: Array<{ kind: string; label: string; pattern: RegExp }> = [
  { kind: 'sequence', label: 'Диаграмма последовательности', pattern: /^sequenceDiagram\b/i },
  { kind: 'flowchart', label: 'Блок-схема', pattern: /^flowchart(?:\s+(?:TB|TD|BT|RL|LR))?\b/i },
  { kind: 'flowchart', label: 'Граф / Блок-схема', pattern: /^graph\s+(?:TB|TD|BT|RL|LR)\b/i },
  { kind: 'state', label: 'Диаграмма состояний', pattern: /^stateDiagram(?:-v2)?\b/i },
  { kind: 'class', label: 'Диаграмма классов', pattern: /^classDiagram(?:-v2)?\b/i },
  { kind: 'er', label: 'ER-диаграмма', pattern: /^erDiagram\b/i },
  { kind: 'gantt', label: 'Диаграмма Ганта', pattern: /^gantt\b/i },
  { kind: 'mindmap', label: 'Интеллект-карта', pattern: /^mindmap\b/i },
  { kind: 'timeline', label: 'Хронология', pattern: /^timeline\b/i },
  { kind: 'pie', label: 'Круговая диаграмма', pattern: /^pie\b/i },
  { kind: 'journey', label: 'Путь пользователя', pattern: /^journey\b/i },
  { kind: 'gitGraph', label: 'Git-граф', pattern: /^gitGraph\b/i },
  { kind: 'quadrant', label: 'Матрица квадрантов', pattern: /^quadrantChart\b/i },
  { kind: 'requirement', label: 'Диаграмма требований', pattern: /^requirementDiagram\b/i },
  { kind: 'c4', label: 'C4-архитектура', pattern: /^C4(?:Context|Container|Component|Dynamic|Deployment)\b/ },
  { kind: 'sankey', label: 'Диаграмма Санки', pattern: /^sankey-beta\b/i },
  { kind: 'xychart', label: 'XY-график', pattern: /^xychart-beta\b/i },
  { kind: 'block', label: 'Блочная схема', pattern: /^block-beta\b/i },
  { kind: 'packet', label: 'Схема пакета', pattern: /^packet-beta\b/i },
  { kind: 'kanban', label: 'Канбан-доска', pattern: /^kanban\b/i },
  { kind: 'architecture', label: 'Архитектурная схема', pattern: /^architecture-beta\b/i },
  { kind: 'radar', label: 'Радарная диаграмма', pattern: /^radar-beta\b/i },
  { kind: 'treemap', label: 'Древовидная карта', pattern: /^treemap-beta\b/i },
  { kind: 'zenuml', label: 'ZenUML-диаграмма', pattern: /^zenuml\b/i },
];

function stripFrontmatterAndComments(raw: string): { frontmatterTitle?: string; firstDirective: string } {
  let text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  let frontmatterTitle: string | undefined;

  if (/^---\s*\n/.test(text)) {
    const endIdx = text.indexOf('\n---', 3);
    if (endIdx > 0) {
      const fm = text.slice(3, endIdx);
      const titleMatch = /^\s*title\s*:\s*['"]?(.+?)['"]?\s*$/m.exec(fm);
      if (titleMatch?.[1]) {
        frontmatterTitle = titleMatch[1].trim();
      }
      text = text.slice(endIdx + 4);
    }
  }

  // Пропускаем директивы %%{init: ...}%% и обычные комментарии %%
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('%%')) continue;
    return { frontmatterTitle, firstDirective: trimmed };
  }

  return { frontmatterTitle, firstDirective: '' };
}

/**
 * Определяет, является ли безымянный fenced-блок кода диаграммой Mermaid
 * (полезно для Markdown-документов, где указан просто ``` без слова mermaid).
 */
export function isLikelyMermaidCode(code: string): boolean {
  const { firstDirective } = stripFrontmatterAndComments(code);
  if (!firstDirective) return false;
  if (/^%%\{[\s\S]*\}%%/.test(code.trim())) return true;
  return DIAGRAM_HEADER_PATTERNS.some((entry) => entry.pattern.test(firstDirective));
}

export function detectMermaidDiagramType(code: string): { kind: string; label: string } {
  const { firstDirective } = stripFrontmatterAndComments(code);
  for (const entry of DIAGRAM_HEADER_PATTERNS) {
    if (entry.pattern.test(firstDirective)) {
      return { kind: entry.kind, label: entry.label };
    }
  }
  return { kind: 'mermaid', label: 'Mermaid-диаграмма' };
}

export function inferMermaidTitle(code: string, fallback?: string): string {
  const { frontmatterTitle } = stripFrontmatterAndComments(code);
  if (frontmatterTitle) return frontmatterTitle;

  const accTitleMatch = /^\s*accTitle\s*:\s*(.+)$/m.exec(code);
  if (accTitleMatch?.[1]?.trim()) {
    return accTitleMatch[1].trim();
  }

  const titleLineMatch = /^\s*title\s+(.+)$/m.exec(code);
  if (titleLineMatch?.[1]?.trim()) {
    return titleLineMatch[1].trim();
  }

  if (fallback && fallback.trim().length > 0) {
    return fallback.trim();
  }
  return detectMermaidDiagramType(code).label;
}

function buildMermaidConfig(options: MermaidRenderOptions): MermaidConfig {
  const isDark = options.isDark;
  const htmlLabels = !options.standaloneSvg;

  return {
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    htmlLabels,
    flowchart: {
      htmlLabels,
      useMaxWidth: !options.standaloneSvg,
      curve: 'basis',
    },
    sequence: {
      useMaxWidth: !options.standaloneSvg,
      wrap: true,
      diagramMarginX: 28,
      diagramMarginY: 16,
      actorMargin: 42,
      messageMargin: 32,
      boxMargin: 10,
      noteMargin: 10,
    },
    gantt: {
      useMaxWidth: !options.standaloneSvg,
    },
    journey: {
      useMaxWidth: !options.standaloneSvg,
    },
    state: {
      useMaxWidth: !options.standaloneSvg,
    },
    er: {
      useMaxWidth: !options.standaloneSvg,
    },
    pie: {
      useMaxWidth: !options.standaloneSvg,
    },
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    theme: isDark ? 'dark' : 'default',
    themeVariables: isDark
      ? {
          darkMode: true,
          background: 'transparent',
          fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          primaryColor: '#172235',
          primaryTextColor: '#eef2f8',
          primaryBorderColor: '#38bdf8',
          secondaryColor: '#121b2d',
          secondaryTextColor: '#cbd5e1',
          secondaryBorderColor: '#475569',
          tertiaryColor: '#121b2d',
          tertiaryTextColor: '#e2e8f0',
          mainBkg: '#172235',
          nodeBkg: '#172235',
          nodeBorder: '#38bdf8',
          nodeTextColor: '#eef2f8',
          clusterBkg: '#121b2d',
          clusterBorder: '#3b4e6b',
          titleColor: '#bae6fd',
          edgeLabelBackground: '#101725',
          border1: '#38bdf8',
          border2: '#475569',
          defaultLinkColor: '#7dd3fc',
          lineColor: '#7dd3fc',
          textColor: '#eef2f8',
          actorBkg: '#172235',
          actorBorder: '#38bdf8',
          actorTextColor: '#f1f5f9',
          actorLineColor: '#64748b',
          signalColor: '#e2e8f0',
          signalTextColor: '#f1f5f9',
          labelBoxBkgColor: '#172235',
          labelBoxBorderColor: '#38bdf8',
          labelTextColor: '#f1f5f9',
          loopTextColor: '#e2e8f0',
          noteBkgColor: '#1e3a5f',
          noteBorderColor: '#38bdf8',
          noteTextColor: '#f1f5f9',
          activationBkgColor: '#0c4a6e',
          activationBorderColor: '#38bdf8',
        }
      : {
          darkMode: false,
          background: 'transparent',
          fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          primaryColor: '#eff6ff',
          primaryTextColor: '#0f172a',
          primaryBorderColor: '#0284c7',
          secondaryColor: '#f8fafc',
          secondaryTextColor: '#1e293b',
          secondaryBorderColor: '#94a3b8',
          tertiaryColor: '#f8fafc',
          tertiaryTextColor: '#0f172a',
          mainBkg: '#eff6ff',
          nodeBkg: '#eff6ff',
          nodeBorder: '#0284c7',
          nodeTextColor: '#0f172a',
          clusterBkg: '#f8fafc',
          clusterBorder: '#cbd5e1',
          titleColor: '#0369a1',
          edgeLabelBackground: '#ffffff',
          border1: '#0284c7',
          border2: '#94a3b8',
          defaultLinkColor: '#334155',
          lineColor: '#334155',
          textColor: '#0f172a',
          actorBkg: '#f8fafc',
          actorBorder: '#0284c7',
          actorTextColor: '#0f172a',
          actorLineColor: '#64748b',
          signalColor: '#1e293b',
          signalTextColor: '#0f172a',
          labelBoxBkgColor: '#eff6ff',
          labelBoxBorderColor: '#0284c7',
          labelTextColor: '#0f172a',
          loopTextColor: '#1e293b',
          noteBkgColor: '#fef9c3',
          noteBorderColor: '#ca8a04',
          noteTextColor: '#1e293b',
        },
  };
}

export function extractSvgDimensions(svgMarkup: string): { width: number; height: number } {
  const openTagMatch = /<svg\b[^>]*>/i.exec(svgMarkup);
  const openTag = openTagMatch?.[0] ?? '';

  const viewBoxMatch = /\bviewBox\s*=\s*["']([^"']+)["']/i.exec(openTag);
  if (viewBoxMatch?.[1]) {
    const parts = viewBoxMatch[1]
      .trim()
      .split(/[\s,]+/)
      .map((n) => Number.parseFloat(n));
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
      const vbW = parts[2]!;
      const vbH = parts[3]!;
      if (vbW > 0 && vbH > 0) {
        return { width: Math.ceil(vbW), height: Math.ceil(vbH) };
      }
    }
  }

  const widthMatch = /\bwidth\s*=\s*["'](\d+(?:\.\d+)?)(?:px)?["']/i.exec(openTag);
  const heightMatch = /\bheight\s*=\s*["'](\d+(?:\.\d+)?)(?:px)?["']/i.exec(openTag);
  const w = widthMatch ? Number.parseFloat(widthMatch[1]!) : Number.NaN;
  const h = heightMatch ? Number.parseFloat(heightMatch[1]!) : Number.NaN;

  return {
    width: Number.isFinite(w) && w > 0 ? Math.ceil(w) : 640,
    height: Number.isFinite(h) && h > 0 ? Math.ceil(h) : 360,
  };
}

/**
 * Нормализует корневой `<svg>` для автономного использования (скачивание .svg,
 * встраивание в `<image href="blob:...">` на холст и растеризация в PNG).
 */
export function normalizeStandaloneMermaidSvg(
  svgMarkup: string,
  width: number,
  height: number,
): string {
  return svgMarkup.replace(/<svg\b([^>]*)>/i, (_full, attrsRaw: string) => {
    let attrs = attrsRaw;
    if (!/\bxmlns\s*=/.test(attrs)) {
      attrs += ' xmlns="http://www.w3.org/2000/svg"';
    }
    if (!/\bxmlns:xlink\s*=/.test(attrs) && /xlink:href/i.test(svgMarkup)) {
      attrs += ' xmlns:xlink="http://www.w3.org/1999/xlink"';
    }
    if (/\bwidth\s*=/.test(attrs)) {
      attrs = attrs.replace(/\bwidth\s*=\s*["'][^"']*["']/i, `width="${width}"`);
    } else {
      attrs += ` width="${width}"`;
    }
    if (/\bheight\s*=/.test(attrs)) {
      attrs = attrs.replace(/\bheight\s*=\s*["'][^"']*["']/i, `height="${height}"`);
    } else {
      attrs += ` height="${height}"`;
    }
    if (!/\bviewBox\s*=/.test(attrs)) {
      attrs += ` viewBox="0 0 ${width} ${height}"`;
    }
    return `<svg${attrs}>`;
  });
}

type DomPurifySvgConfig = Parameters<typeof DOMPurify.sanitize>[1] & {
  HTML_INTEGRATION_POINTS?: Record<string, boolean>;
};

/**
 * Очищает SVG, сгенерированный Mermaid, через DOMPurify, сохраняя встроенные
 * `<style>`, `<marker>`, `<defs>` и HTML-подписи внутри `<foreignObject>`
 * (`HTML_INTEGRATION_POINTS: { foreignobject: true }`), и вырезая скрипты/обработчики.
 */
export function sanitizeMermaidSvg(rawSvg: string): string {
  if (typeof window === 'undefined') {
    return rawSvg.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  }
  const config: DomPurifySvgConfig = {
    USE_PROFILES: { svg: true, svgFilters: true, html: true },
    FORCE_BODY: true,
    ADD_TAGS: ['foreignobject', 'style'],
    HTML_INTEGRATION_POINTS: { foreignobject: true },
    ADD_ATTR: [
      'xmlns',
      'xmlns:xlink',
      'viewBox',
      'preserveAspectRatio',
      'dominant-baseline',
      'alignment-baseline',
      'text-anchor',
      'marker-end',
      'marker-start',
      'marker-mid',
      'markerWidth',
      'markerHeight',
      'markerUnits',
      'refX',
      'refY',
      'orient',
      'rx',
      'ry',
      'class',
      'style',
      'id',
      'role',
      'aria-roledescription',
    ],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: [
      'onload',
      'onerror',
      'onclick',
      'onmouseover',
      'onmouseout',
      'onfocus',
      'onblur',
    ],
  };
  return DOMPurify.sanitize(rawSvg, config);
}

const RENDER_CACHE_MAX = 64;
const renderCache = new Map<string, MermaidRenderOutput>();
let renderSequence = 0;
let renderQueue: Promise<unknown> = Promise.resolve();
let customRendererOverride: MermaidCustomRendererFn | null = null;

/**
 * Позволяет подменить движок рендеринга в unit-тестах (где jsdom не реализует SVG getBBox).
 */
export function setMermaidRendererForTests(fn: MermaidCustomRendererFn | null): void {
  customRendererOverride = fn;
  renderCache.clear();
}

export function clearMermaidRenderCache(): void {
  renderCache.clear();
}

function getCacheKey(code: string, options: MermaidRenderOptions): string {
  return `${options.isDark ? 'dark' : 'light'}::${options.standaloneSvg ? 'svg' : 'dom'}::${code}`;
}

function rememberCache(key: string, value: MermaidRenderOutput): void {
  if (renderCache.size >= RENDER_CACHE_MAX) {
    const oldestKey = renderCache.keys().next().value;
    if (oldestKey !== undefined) {
      renderCache.delete(oldestKey);
    }
  }
  renderCache.set(key, value);
}

function cleanupMermaidTempNodes(renderId: string): void {
  if (typeof document === 'undefined') return;
  document.getElementById(`d${renderId}`)?.remove();
  const stray = document.getElementById(renderId);
  if (stray && stray.parentElement === document.body) {
    stray.remove();
  }
}

/**
 * Рендерит код Mermaid в очищенный SVG с очередью сериализации (mermaid.initialize
 * модифицирует глобальную конфигурацию) и LRU-кэшированием.
 */
export async function renderMermaidDiagram(
  rawCode: string,
  options: MermaidRenderOptions,
): Promise<MermaidRenderOutput> {
  const code = rawCode.trim();
  if (!code) {
    throw new Error('Пустой код диаграммы Mermaid');
  }

  const cacheKey = getCacheKey(code, options);
  const cached = renderCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (customRendererOverride) {
    const output = await customRendererOverride(code, options);
    const sanitized = sanitizeMermaidSvg(output.svg);
    const dims =
      output.width > 0 && output.height > 0
        ? { width: output.width, height: output.height }
        : extractSvgDimensions(sanitized);
    const finalSvg = options.standaloneSvg
      ? normalizeStandaloneMermaidSvg(sanitized, dims.width, dims.height)
      : sanitized;
    const result: MermaidRenderOutput = {
      svg: finalSvg,
      width: dims.width,
      height: dims.height,
      diagramType: output.diagramType || detectMermaidDiagramType(code).kind,
    };
    rememberCache(cacheKey, result);
    return result;
  }

  const task = renderQueue.then(async (): Promise<MermaidRenderOutput> => {
    const again = renderCache.get(cacheKey);
    if (again) return again;

    const mermaidMod = await import('mermaid');
    const mermaid = mermaidMod.default;
    mermaid.initialize(buildMermaidConfig(options));

    renderSequence += 1;
    const renderId = `mmx-mmd-${renderSequence}`;
    try {
      const rendered = await mermaid.render(renderId, code);
      const sanitized = sanitizeMermaidSvg(rendered.svg);
      const dims = extractSvgDimensions(sanitized);
      const finalSvg = options.standaloneSvg
        ? normalizeStandaloneMermaidSvg(sanitized, dims.width, dims.height)
        : sanitized;
      const result: MermaidRenderOutput = {
        svg: finalSvg,
        width: dims.width,
        height: dims.height,
        diagramType: rendered.diagramType || detectMermaidDiagramType(code).kind,
      };
      rememberCache(cacheKey, result);
      return result;
    } finally {
      cleanupMermaidTempNodes(renderId);
    }
  });

  renderQueue = task.catch(() => undefined);
  return task;
}

export function encodeSvgToUtf8Bytes(svg: string): Uint8Array {
  return new TextEncoder().encode(svg);
}

/**
 * Растеризует автономный SVG Mermaid в PNG Blob (2x HiDPI).
 */
export async function renderMermaidSvgToPngBlob(
  svgMarkup: string,
  width: number,
  height: number,
  backgroundColor?: string,
): Promise<Blob> {
  const safeW = Math.max(64, Math.min(4096, Math.round(width)));
  const safeH = Math.max(64, Math.min(4096, Math.round(height)));
  const scale = safeW * safeH > 2_000_000 ? 1 : 2;
  const standalone = normalizeStandaloneMermaidSvg(svgMarkup, safeW, safeH);
  const svgBlob = new Blob([standalone], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось декодировать SVG для экспорта в PNG'));
      el.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = safeW * scale;
    canvas.height = safeH * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D недоступен');
    if (backgroundColor) {
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, safeW, safeH);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png'),
    );
    if (!pngBlob) {
      throw new Error('Браузер не смог сформировать PNG');
    }
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function escapeMermaidMindmapLabel(raw: string): string {
  const singleLine = raw
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/"/g, "'")
    .trim();
  return singleLine || 'Без названия';
}

function formatMermaidMindmapNode(label: string, depth: number, index: number): string {
  const safe = escapeMermaidMindmapLabel(label);
  if (depth === 0) {
    return `root(("${safe}"))`;
  }
  const hasSpecialChars = /[()[\]{}:;`#<>]/.test(safe);
  if (depth === 1) {
    return `b${index}("${safe}")`;
  }
  if (hasSpecialChars) {
    return `n${depth}_${index}["${safe}"]`;
  }
  return safe;
}

/**
 * Экспортирует иерархию активной интеллект-карты в синтаксис Mermaid `mindmap`.
 */
export function exportDocumentToMermaidMindmap(doc: MapDocument): string {
  const lines: string[] = ['mindmap'];
  const counter = { value: 0 };

  const emitNode = (node: MindNode, depth: number, visited: Set<string>) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    counter.value += 1;
    const label = resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation);
    const indent = '  '.repeat(depth + 1);
    lines.push(`${indent}${formatMermaidMindmapNode(label, depth, counter.value)}`);

    for (const childId of node.childrenIds) {
      const child = doc.nodes[childId];
      if (child) {
        emitNode(child, depth + 1, visited);
      }
    }
  };

  const roots = doc.rootIds
    .map((id) => doc.nodes[id])
    .filter((n): n is MindNode => Boolean(n));

  const visited = new Set<string>();
  if (roots.length === 0) {
    const title = escapeMermaidMindmapLabel(doc.meta.title || 'Интеллект-карта');
    lines.push(`  root(("${title}"))`);
  } else if (roots.length === 1) {
    emitNode(roots[0]!, 0, visited);
  } else {
    const title = escapeMermaidMindmapLabel(doc.meta.title || 'Интеллект-карта');
    lines.push(`  root(("${title}"))`);
    for (const root of roots) {
      emitNode(root, 1, visited);
    }
  }

  return `${lines.join('\n')}\n`;
}
