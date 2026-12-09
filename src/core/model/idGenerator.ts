// SPDX-License-Identifier: MIT

export type EntityIdKind =
  | 'map'
  | 'workspace'
  | 'snapshot'
  | 'node'
  | 'relationship'
  | 'boundary'
  | 'asset'
  | 'attachment'
  | 'image'
  | 'link'
  | 'note'
  | 'cluster'
  | 'peer'
  | (string & {});

export type EntityOriginKind =
  | 'manual'
  | 'template'
  | 'import'
  | 'clone'
  | 'crystallized'
  | 'demoted'
  | 'submap'
  | 'system'
  | (string & {});

export interface EntityIdHint {
  /** Семантический тип создаваемой сущности */
  entity?: EntityIdKind;
  /** Идентификатор плагина-создателя (по умолчанию 'core') */
  pluginId?: string;
  /** Неизменяемый способ рождения объекта */
  origin?: EntityOriginKind;
  /** Исходный тип контента ('text', 'image', 'audio', 'video', 'link', 'plugin:...') */
  contentType?: string;
  /** Опциональные неизменяемые признаки для внешних генераторов ID */
  traits?: readonly string[];
}

export type IdGeneratorFn = (hint?: EntityIdHint) => string;

export function defaultUuidIdGenerator(_hint?: EntityIdHint): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id-' + Math.random().toString(36).slice(2, 11) + '-' + Date.now().toString(36);
}

let customIdGenerator: IdGeneratorFn | null = null;
let pluginIdGeneratorResolver: (() => IdGeneratorFn | null) | null = null;

/**
 * Регистрирует глобальный провайдер генерации идентификаторов (Composition Root DI Port).
 * Возвращает функцию восстановления предыдущего генератора.
 */
export function registerIdGenerator(generator: IdGeneratorFn): () => void {
  const prev = customIdGenerator;
  customIdGenerator = generator;
  return () => {
    if (customIdGenerator === generator) {
      customIdGenerator = prev;
    }
  };
}

export function resetIdGenerator(): void {
  customIdGenerator = null;
}

export function setPluginIdGeneratorResolver(resolver: (() => IdGeneratorFn | null) | null): void {
  pluginIdGeneratorResolver = resolver;
}

export function getActiveIdGenerator(): IdGeneratorFn {
  if (customIdGenerator) return customIdGenerator;
  const fromPlugin = pluginIdGeneratorResolver?.();
  if (fromPlugin) return fromPlugin;
  return defaultUuidIdGenerator;
}

export function generateEntityId(hint?: EntityIdHint): string {
  const normalizedHint: EntityIdHint | undefined = hint
    ? {
        ...hint,
        pluginId: hint.pluginId ?? 'core',
      }
    : undefined;
  return getActiveIdGenerator()(normalizedHint);
}
