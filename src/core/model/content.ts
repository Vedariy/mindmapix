// SPDX-License-Identifier: MIT

export type BuiltinFallbackIcon =
  | 'text'
  | 'speaker'
  | 'play'
  | 'video'
  | 'image'
  | 'archive'
  | 'table'
  | 'file'
  | 'link'
  | 'code'
  | 'plugin';

export type FallbackVisual =
  | { kind: 'icon'; icon: BuiltinFallbackIcon }
  | { kind: 'emoji'; emoji: string }
  | { kind: 'asset'; assetId: string };

export interface FallbackRepresentation {
  visual: FallbackVisual;
  /** Опциональная короткая текстовая подпись / тайминг (для поиска, экспорта и доступности) */
  text?: string;
}

export type CoreContentPayload =
  | { type: 'text'; text: string }
  | {
      type: 'image';
      assetId: string;
      width?: number;
      height?: number;
      mimeType?: string;
    }
  | {
      type: 'audio';
      assetId: string;
      durationSec?: number;
      mimeType?: string;
      transcript?: string;
    }
  | {
      type: 'video';
      assetId: string;
      posterAssetId?: string;
      width?: number;
      height?: number;
      durationSec?: number;
      mimeType?: string;
    }
  | {
      type: 'file';
      assetId: string;
      fileName?: string;
      mimeType?: string;
      byteSize?: number;
    }
  | {
      type: 'link';
      url: string;
      previewTitle?: string;
    };

export interface PluginContentPayload {
  type: `plugin:${string}`;
  assetIds?: string[];
  /** Local node links indexed by the plugin's stable item / figure IDs. */
  nodeRefs?: Record<string, string>;
  data: Record<string, unknown>;
}

export type ContentPayload = CoreContentPayload | PluginContentPayload;

export interface ContentUnit {
  content: ContentPayload;
  fallbackRepresentation?: FallbackRepresentation;
}

export function createTextContent(text: string): CoreContentPayload {
  return { type: 'text', text };
}

export function isNonTextContent(content: ContentPayload | undefined): boolean {
  return Boolean(content && content.type !== 'text');
}

export function formatMediaDuration(durationSec?: number): string | undefined {
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec < 0) {
    return undefined;
  }
  const total = Math.round(durationSec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function extractCleanLinkLabel(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return 'Ссылка';
  try {
    const parsed = new URL(trimmed);
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    const shortPath = path.length > 18 ? `${path.slice(0, 17)}…` : path;
    return `${parsed.hostname.replace(/^www\./, '')}${shortPath}`;
  } catch {
    return trimmed.length > 32 ? `${trimmed.slice(0, 31)}…` : trimmed;
  }
}

/**
 * Распознаёт технические авто-имена синтетических файлов буфера обмена ОС/браузера
 * (`image.png`, `clipboard.png`, `blob`, `pasted-image.jpg` и т.п.), которые не должны превращаться в подпись "Image".
 */
export function isGenericClipboardAutoName(rawName: string | undefined): boolean {
  if (!rawName) return true;
  const base = rawName
    .trim()
    .replace(/\.[a-z0-9]{1,6}$/i, '')
    .trim();
  if (!base) return true;
  return /^(image|img|picture|photo|clipboard|pasted[\s_-]*image|pasted[\s_-]*file|blob|unnamed|untitled|file|audio|video)(\s*[-_(]?\d+\)?)?$/i.test(
    base,
  );
}

/**
 * Определяет семантический векторный глиф для нетекстового файла по его расширению и MIME-типу.
 */
export function inferFileGlyphIcon(
  fileName?: string,
  mimeType?: string,
): BuiltinFallbackIcon {
  const lowerName = (fileName ?? '').trim().toLowerCase();
  const mime = (mimeType ?? '').trim().toLowerCase();

  if (
    /\.(zip|rar|7z|tar|gz|tgz|bz2|xz|zst|dmg|iso)$/.test(lowerName) ||
    /zip|compressed|x-7z|x-rar|x-tar|gzip|bzip/.test(mime)
  ) {
    return 'archive';
  }
  if (
    mime.startsWith('audio/') ||
    /\.(mp3|wav|ogg|m4a|aac|flac|opus|weba|aiff)$/.test(lowerName)
  ) {
    return 'speaker';
  }
  if (
    mime.startsWith('video/') ||
    /\.(mp4|webm|mov|m4v|mkv|avi|ogv|3gp)$/.test(lowerName)
  ) {
    return 'video';
  }
  if (
    mime.startsWith('image/') ||
    /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico|heic|tiff?)$/.test(lowerName)
  ) {
    return 'image';
  }
  if (
    /\.(csv|tsv|xlsx?|ods|numbers|parquet)$/.test(lowerName) ||
    /csv|spreadsheet|ms-excel/.test(mime)
  ) {
    return 'table';
  }
  if (
    /\.(json|ya?ml|xml|toml|ini|js|jsx|ts|tsx|mjs|cjs|py|go|rs|java|kt|cs|cpp|c|h|hpp|sql|sh|bash|zsh|html?|css|scss)$/.test(
      lowerName,
    ) ||
    /json|xml|javascript|typescript|x-python|x-sh/.test(mime)
  ) {
    return 'code';
  }
  return 'file';
}

/**
 * Возвращает типизированный контент узла с прозрачной обратной совместимостью для legacy-узлов (`node.text`).
 */
export function getNodeContent(node: { text: string; content?: ContentPayload }): ContentPayload {
  if (node.content) {
    return node.content;
  }
  return { type: 'text', text: node.text ?? '' };
}

/**
 * Вычисляет эффективный `FallbackRepresentation` (явно сохранённый в объекте либо автоматический дефолт ядра).
 */
export function resolveFallbackRepresentation(
  content: ContentPayload,
  explicit?: FallbackRepresentation,
): FallbackRepresentation {
  if (explicit) {
    if (!explicit.text && (content.type === 'audio' || content.type === 'video')) {
      const dur = formatMediaDuration(content.durationSec);
      if (dur) {
        return { ...explicit, text: dur };
      }
    }
    return explicit;
  }

  switch (content.type) {
    case 'text':
      return {
        visual: { kind: 'icon', icon: 'text' },
        text: content.text,
      };
    case 'audio':
      return {
        visual: { kind: 'icon', icon: 'speaker' },
        text: formatMediaDuration(content.durationSec) ?? content.transcript?.trim() ?? undefined,
      };
    case 'video':
      return {
        visual: content.posterAssetId
          ? { kind: 'asset', assetId: content.posterAssetId }
          : { kind: 'icon', icon: 'play' },
        text: formatMediaDuration(content.durationSec),
      };
    case 'image':
      return {
        visual: { kind: 'asset', assetId: content.assetId },
      };
    case 'file':
      return {
        visual: { kind: 'icon', icon: inferFileGlyphIcon(content.fileName, content.mimeType) },
      };
    case 'link':
      return {
        visual: { kind: 'icon', icon: 'link' },
        text: content.previewTitle?.trim() || extractCleanLinkLabel(content.url),
      };
    default:
      return {
        visual: { kind: 'icon', icon: 'plugin' },
      };
  }
}

/**
 * Текстовое зеркало для поля `MindNode.text` (обратная совместимость со schemaVersion: 1 и текстовым поиском).
 */
export function resolveTextMirror(
  content: ContentPayload,
  explicitFallback?: FallbackRepresentation,
): string {
  if (content.type === 'text') {
    return content.text;
  }
  if (explicitFallback?.text?.trim()) {
    return explicitFallback.text.trim();
  }
  if (content.type === 'link') {
    return content.previewTitle?.trim() || extractCleanLinkLabel(content.url);
  }
  if (content.type === 'file' && content.fileName?.trim() && !isGenericClipboardAutoName(content.fileName)) {
    return content.fileName.trim();
  }
  if (content.type === 'audio' && content.transcript?.trim()) {
    return content.transcript.trim();
  }
  return '';
}

export function resolveFallbackGlyphEmoji(visual: FallbackVisual): string {
  if (visual.kind === 'emoji') {
    return visual.emoji || '🧩';
  }
  if (visual.kind === 'asset') {
    return '🖼️';
  }
  switch (visual.icon) {
    case 'speaker':
      return '🔊';
    case 'play':
      return '▶️';
    case 'video':
      return '🎬';
    case 'image':
      return '🖼️';
    case 'archive':
      return '🗜️';
    case 'table':
      return '📊';
    case 'file':
      return '📄';
    case 'link':
      return '🔗';
    case 'code':
      return '💻';
    case 'text':
      return '📝';
    case 'plugin':
    default:
      return '🧩';
  }
}

function defaultTypeNoun(content: ContentPayload): string {
  switch (content.type) {
    case 'audio':
      return 'Аудио';
    case 'video':
      return 'Видео';
    case 'image':
      return 'Изображение';
    case 'file':
      return content.fileName?.trim() || 'Файл';
    case 'link':
      return 'Ссылка';
    case 'text':
      return '';
    default:
      return content.type.replace(/^plugin:/, '') || 'Контент';
  }
}

/**
 * Человекочитаемое краткое представление для текстовых списков (OutlineDrawer, OPML, Markdown, заголовки подкарт).
 */
export function resolveContentDisplaySummary(
  content: ContentPayload,
  explicitFallback?: FallbackRepresentation,
): string {
  if (content.type === 'text') {
    return content.text;
  }
  const fb = resolveFallbackRepresentation(content, explicitFallback);
  const glyph = resolveFallbackGlyphEmoji(fb.visual);
  const label = fb.text?.trim() || defaultTypeNoun(content);
  return label ? `${glyph} ${label}` : glyph;
}

/**
 * Извлекает все `assetId`, на которые ссылаются `content` и `fallbackRepresentation`
 * (для переноса в Sub-maps, упаковки в .omx и бэкапы Workspace).
 */
export function collectContentAssetIds(
  content?: ContentPayload,
  fallback?: FallbackRepresentation,
): string[] {
  const ids = new Set<string>();

  if (content) {
    if (content.type === 'image' || content.type === 'audio' || content.type === 'file') {
      if (content.assetId) ids.add(content.assetId);
    } else if (content.type === 'video') {
      if (content.assetId) ids.add(content.assetId);
      if (content.posterAssetId) ids.add(content.posterAssetId);
    } else if (content.type.startsWith('plugin:')) {
      for (const aid of (content as PluginContentPayload).assetIds ?? []) {
        if (aid) ids.add(aid);
      }
    }
  }

  if (fallback?.visual.kind === 'asset' && fallback.visual.assetId) {
    ids.add(fallback.visual.assetId);
  }

  return Array.from(ids);
}
