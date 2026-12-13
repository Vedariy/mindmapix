// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import { Store } from '@tanstack/store';
import { createId } from '../model/document';
import type {
  AgentInitiativeMode,
  CoThinkingAgentArchetype,
  CoThinkingStudioPresetBundle,
  CustomCoThinkerArchetypePreset,
  CustomEpistemicLensPreset,
} from '../model/types';
import type {
  CoThinkingCustomPromptDirectives,
  CoThinkingPlaybookPackContribution,
} from '../plugins/types';

export const CO_THINKING_STUDIO_STORAGE_KEY = 'mindmapix:lens-archetype-studio:v1';

export type StudioModalTab = 'lenses' | 'archetypes' | 'playbooks';

export interface CoThinkingStudioState {
  lenses: CustomEpistemicLensPreset[];
  archetypes: CustomCoThinkerArchetypePreset[];
  modalOpen: boolean;
  activeTab: StudioModalTab;
}

const VALID_BASE_ARCHETYPES: ReadonlySet<string> = new Set([
  'synthesizer',
  'optic-holder',
  'source-scout',
  'horizon-projector',
]);

const VALID_INITIATIVE_MODES: ReadonlySet<string> = new Set([
  'on-beacon',
  'reflective',
  'sparring',
]);

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

function sanitizeLensPreset(raw: unknown): CustomEpistemicLensPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 96) : '';
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 96) : '';
  const anglePrompt =
    typeof obj.anglePrompt === 'string' ? obj.anglePrompt.trim().slice(0, 1200) : '';
  if (!id || !name || !anglePrompt) return null;

  const shortLabelRaw =
    typeof obj.shortLabel === 'string' && obj.shortLabel.trim()
      ? obj.shortLabel.trim()
      : name;
  const shortLabel = shortLabelRaw.slice(0, 32);
  const badgeEmoji =
    typeof obj.badgeEmoji === 'string' && obj.badgeEmoji.trim()
      ? obj.badgeEmoji.trim().slice(0, 8)
      : undefined;
  const starterPrompts = Array.isArray(obj.starterPrompts)
    ? obj.starterPrompts
        .filter((s): s is string => typeof s === 'string' && Boolean(s.trim()))
        .map((s) => s.trim().slice(0, 180))
        .slice(0, 4)
    : undefined;
  const sourcePackId =
    typeof obj.sourcePackId === 'string' && obj.sourcePackId.trim()
      ? obj.sourcePackId.trim().slice(0, 80)
      : undefined;

  return {
    id,
    name,
    shortLabel,
    ...(badgeEmoji ? { badgeEmoji } : {}),
    accentColor: sanitizeHexColor(obj.accentColor, '#06b6d4'),
    anglePrompt,
    ...(starterPrompts && starterPrompts.length > 0 ? { starterPrompts } : {}),
    ...(sourcePackId ? { sourcePackId } : {}),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : new Date().toISOString(),
  };
}

function sanitizeArchetypePreset(raw: unknown): CustomCoThinkerArchetypePreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 96) : '';
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 96) : '';
  const personaPrompt =
    typeof obj.personaPrompt === 'string' ? obj.personaPrompt.trim().slice(0, 1200) : '';
  if (!id || !name || !personaPrompt) return null;

  const baseArchetype: CoThinkingAgentArchetype =
    typeof obj.baseArchetype === 'string' && VALID_BASE_ARCHETYPES.has(obj.baseArchetype)
      ? (obj.baseArchetype as CoThinkingAgentArchetype)
      : 'optic-holder';

  const shortLabelRaw =
    typeof obj.shortLabel === 'string' && obj.shortLabel.trim()
      ? obj.shortLabel.trim()
      : name;
  const shortLabel = shortLabelRaw.slice(0, 32);
  const badgeEmoji =
    typeof obj.badgeEmoji === 'string' && obj.badgeEmoji.trim()
      ? obj.badgeEmoji.trim().slice(0, 8)
      : undefined;
  const preferredOpticId =
    typeof obj.preferredOpticId === 'string' && obj.preferredOpticId.trim()
      ? obj.preferredOpticId.trim().slice(0, 96)
      : undefined;
  const defaultInitiativeMode: AgentInitiativeMode | undefined =
    typeof obj.defaultInitiativeMode === 'string' &&
    VALID_INITIATIVE_MODES.has(obj.defaultInitiativeMode)
      ? (obj.defaultInitiativeMode as AgentInitiativeMode)
      : undefined;
  const sourcePackId =
    typeof obj.sourcePackId === 'string' && obj.sourcePackId.trim()
      ? obj.sourcePackId.trim().slice(0, 80)
      : undefined;

  return {
    id,
    name,
    shortLabel,
    ...(badgeEmoji ? { badgeEmoji } : {}),
    color: sanitizeHexColor(obj.color, '#8b5cf6'),
    baseArchetype,
    ...(preferredOpticId ? { preferredOpticId } : {}),
    personaPrompt,
    ...(defaultInitiativeMode ? { defaultInitiativeMode } : {}),
    ...(sourcePackId ? { sourcePackId } : {}),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : new Date().toISOString(),
  };
}

function loadPersistedStudioPresets(): Pick<CoThinkingStudioState, 'lenses' | 'archetypes'> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { lenses: [], archetypes: [] };
  }
  try {
    const raw = window.localStorage.getItem(CO_THINKING_STUDIO_STORAGE_KEY);
    if (!raw) return { lenses: [], archetypes: [] };
    const parsed = JSON.parse(raw) as {
      lenses?: unknown[];
      archetypes?: unknown[];
    };
    const lenses = Array.isArray(parsed?.lenses)
      ? parsed.lenses
          .map(sanitizeLensPreset)
          .filter((item): item is CustomEpistemicLensPreset => Boolean(item))
      : [];
    const archetypes = Array.isArray(parsed?.archetypes)
      ? parsed.archetypes
          .map(sanitizeArchetypePreset)
          .filter((item): item is CustomCoThinkerArchetypePreset => Boolean(item))
      : [];
    return { lenses, archetypes };
  } catch {
    return { lenses: [], archetypes: [] };
  }
}

function persistStudioPresets(
  state: Pick<CoThinkingStudioState, 'lenses' | 'archetypes'>,
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      CO_THINKING_STUDIO_STORAGE_KEY,
      JSON.stringify({
        lenses: state.lenses,
        archetypes: state.archetypes,
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

const initialPersisted = loadPersistedStudioPresets();

export const coThinkingStudioStore = new Store<CoThinkingStudioState>({
  lenses: initialPersisted.lenses,
  archetypes: initialPersisted.archetypes,
  modalOpen: false,
  activeTab: 'lenses',
});

export function useCoThinkingStudioState(): CoThinkingStudioState {
  return useStore(coThinkingStudioStore, (s) => s);
}

export function openCoThinkingStudioModal(tab?: StudioModalTab): void {
  coThinkingStudioStore.setState((prev) => ({
    ...prev,
    modalOpen: true,
    activeTab: tab ?? prev.activeTab,
  }));
}

export function closeCoThinkingStudioModal(): void {
  coThinkingStudioStore.setState((prev) => ({
    ...prev,
    modalOpen: false,
  }));
}

export function setCoThinkingStudioTab(tab: StudioModalTab): void {
  coThinkingStudioStore.setState((prev) => ({
    ...prev,
    activeTab: tab,
  }));
}

export function upsertCustomLensPreset(
  input: Omit<CustomEpistemicLensPreset, 'id' | 'updatedAt'> & {
    id?: string;
    updatedAt?: string;
  },
): CustomEpistemicLensPreset {
  const id = input.id?.trim() || `lens-${createId({ entity: 'generic', origin: 'manual' })}`;
  const candidate = sanitizeLensPreset({
    ...input,
    id,
    updatedAt: input.updatedAt ?? new Date().toISOString(),
  });
  if (!candidate) {
    throw new Error('Укажите название и методологическую рамку (anglePrompt) оптики.');
  }

  coThinkingStudioStore.setState((prev) => {
    const idx = prev.lenses.findIndex((l) => l.id === candidate.id);
    const nextLenses = [...prev.lenses];
    if (idx >= 0) {
      nextLenses[idx] = candidate;
    } else {
      nextLenses.push(candidate);
    }
    const next = { ...prev, lenses: nextLenses };
    persistStudioPresets(next);
    return next;
  });

  return candidate;
}

export function deleteCustomLensPreset(lensId: string): void {
  coThinkingStudioStore.setState((prev) => {
    const next = {
      ...prev,
      lenses: prev.lenses.filter((l) => l.id !== lensId),
    };
    persistStudioPresets(next);
    return next;
  });
}

export function upsertCustomArchetypePreset(
  input: Omit<CustomCoThinkerArchetypePreset, 'id' | 'updatedAt'> & {
    id?: string;
    updatedAt?: string;
  },
): CustomCoThinkerArchetypePreset {
  const id = input.id?.trim() || `arch-${createId({ entity: 'generic', origin: 'manual' })}`;
  const candidate = sanitizeArchetypePreset({
    ...input,
    id,
    updatedAt: input.updatedAt ?? new Date().toISOString(),
  });
  if (!candidate) {
    throw new Error('Укажите имя и системный характер (personaPrompt) архетипа.');
  }

  coThinkingStudioStore.setState((prev) => {
    const idx = prev.archetypes.findIndex((a) => a.id === candidate.id);
    const nextArchetypes = [...prev.archetypes];
    if (idx >= 0) {
      nextArchetypes[idx] = candidate;
    } else {
      nextArchetypes.push(candidate);
    }
    const next = { ...prev, archetypes: nextArchetypes };
    persistStudioPresets(next);
    return next;
  });

  return candidate;
}

export function deleteCustomArchetypePreset(archetypeId: string): void {
  coThinkingStudioStore.setState((prev) => {
    const next = {
      ...prev,
      archetypes: prev.archetypes.filter((a) => a.id !== archetypeId),
    };
    persistStudioPresets(next);
    return next;
  });
}

export function resetCoThinkingStudioPresets(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(CO_THINKING_STUDIO_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  coThinkingStudioStore.setState((prev) => ({
    ...prev,
    lenses: [],
    archetypes: [],
  }));
}

/**
 * Устанавливает пресеты из библиотечного методологического плейбука (23-й порт `CoThinkingPlaybookPackContribution`)
 * в пользовательскую коллекцию `Lens & Archetype Studio` (идемпотентный upsert по ID).
 */
export function installPlaybookPackIntoStudio(
  pack: CoThinkingPlaybookPackContribution,
): { installedLenses: number; installedArchetypes: number } {
  const nowIso = new Date().toISOString();
  const cleanLenses = pack.lenses
    .map((l) =>
      sanitizeLensPreset({
        ...l,
        sourcePackId: pack.id,
        updatedAt: l.updatedAt || nowIso,
      }),
    )
    .filter((l): l is CustomEpistemicLensPreset => Boolean(l));

  const cleanArchetypes = pack.archetypes
    .map((a) =>
      sanitizeArchetypePreset({
        ...a,
        sourcePackId: pack.id,
        updatedAt: a.updatedAt || nowIso,
      }),
    )
    .filter((a): a is CustomCoThinkerArchetypePreset => Boolean(a));

  coThinkingStudioStore.setState((prev) => {
    const lensMap = new Map(prev.lenses.map((l) => [l.id, l]));
    for (const l of cleanLenses) {
      lensMap.set(l.id, l);
    }
    const archMap = new Map(prev.archetypes.map((a) => [a.id, a]));
    for (const a of cleanArchetypes) {
      archMap.set(a.id, a);
    }
    const next = {
      ...prev,
      lenses: Array.from(lensMap.values()),
      archetypes: Array.from(archMap.values()),
    };
    persistStudioPresets(next);
    return next;
  });

  return {
    installedLenses: cleanLenses.length,
    installedArchetypes: cleanArchetypes.length,
  };
}

/**
 * Встроенный открытый стартовый мини-набор (`MIT`) для 1-клик знакомства со Студией оптик и архетипов.
 */
export const OPEN_STARTER_STUDIO_PACK: CoThinkingPlaybookPackContribution = {
  id: 'oss-pack-first-principles',
  title: 'Первые принципы и Сократический спарринг',
  subtitle: 'Открытый стартовый набор: деконструкция до базовых аксиом и бережная проверка гипотез на прочность.',
  categoryLabel: 'Open Starter',
  accentColor: '#06b6d4',
  lenses: [
    {
      id: 'oss-lens-first-principles',
      name: 'Первые принципы (First Principles)',
      shortLabel: '1-е принципы',
      badgeEmoji: '🔬',
      accentColor: '#06b6d4',
      anglePrompt:
        'Отдели физические и логические инварианты от привычных аналогий («так принято»). Разложи ветвь до фундаментальных аксиом и собери более простое решение с нуля.',
      starterPrompts: [
        'Какие утверждения в этой ветви — реальные аксиомы, а какие — просто привычка?',
        'Как пересобрать это решение с нуля из первых принципов вдвое проще?',
      ],
      sourcePackId: 'oss-pack-first-principles',
      updatedAt: '2026-12-13T00:00:00.000Z',
    },
  ],
  archetypes: [
    {
      id: 'oss-arch-socratic-challenger',
      name: 'Сократический оппонент',
      shortLabel: 'Сократ',
      badgeEmoji: '⚖️',
      color: '#f59e0b',
      baseArchetype: 'optic-holder',
      preferredOpticId: 'oss-lens-first-principles',
      personaPrompt:
        'Не соглашайся по инерции: задавай точные вопросы, вскрывающие непроверенные посылки, граничные случаи и контрпримеры, сохраняя уважение к замыслу автора.',
      defaultInitiativeMode: 'on-beacon',
      sourcePackId: 'oss-pack-first-principles',
      updatedAt: '2026-12-13T00:00:00.000Z',
    },
  ],
};

export function exportStudioPresetBundle(options?: {
  bundleTitle?: string;
  description?: string;
}): CoThinkingStudioPresetBundle {
  const state = coThinkingStudioStore.state;
  return {
    schemaVersion: 1,
    bundleTitle: options?.bundleTitle?.trim() || 'MindMapix Lens & Archetype Studio Bundle',
    ...(options?.description?.trim() ? { description: options.description.trim() } : {}),
    exportedAt: new Date().toISOString(),
    lenses: structuredClone(state.lenses),
    archetypes: structuredClone(state.archetypes),
  };
}

export function serializeStudioPresetBundleJson(options?: {
  bundleTitle?: string;
  description?: string;
}): string {
  return `${JSON.stringify(exportStudioPresetBundle(options), null, 2)}\n`;
}

export function parseStudioPresetBundleJson(rawJson: string): CoThinkingStudioPresetBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Некорректный JSON пресета Lens & Archetype Studio.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON-пакет должен быть объектом CoThinkingStudioPresetBundle.');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    throw new Error('Неподдерживаемая версия пакета пресетов (ожидается schemaVersion: 1).');
  }
  if (!Array.isArray(obj.lenses) || !Array.isArray(obj.archetypes)) {
    throw new Error('В JSON-пакете обязательны массивы "lenses" и "archetypes".');
  }

  const lenses = obj.lenses
    .map(sanitizeLensPreset)
    .filter((l): l is CustomEpistemicLensPreset => Boolean(l));
  const archetypes = obj.archetypes
    .map(sanitizeArchetypePreset)
    .filter((a): a is CustomCoThinkerArchetypePreset => Boolean(a));

  if (lenses.length === 0 && archetypes.length === 0) {
    throw new Error('Пакет не содержит ни одной валидной оптики или архетипа.');
  }

  return {
    schemaVersion: 1,
    bundleTitle:
      typeof obj.bundleTitle === 'string' && obj.bundleTitle.trim()
        ? obj.bundleTitle.trim().slice(0, 120)
        : 'Импортированный плейбук',
    ...(typeof obj.description === 'string' && obj.description.trim()
      ? { description: obj.description.trim().slice(0, 400) }
      : {}),
    exportedAt:
      typeof obj.exportedAt === 'string' && obj.exportedAt.trim()
        ? obj.exportedAt.trim()
        : new Date().toISOString(),
    lenses,
    archetypes,
  };
}

export function importStudioPresetBundleJson(
  rawJson: string,
  options?: { mode?: 'merge' | 'replace' },
): {
  bundleTitle: string;
  importedLenses: number;
  importedArchetypes: number;
} {
  const bundle = parseStudioPresetBundleJson(rawJson);
  const mode = options?.mode ?? 'merge';

  coThinkingStudioStore.setState((prev) => {
    let nextLenses: CustomEpistemicLensPreset[];
    let nextArchetypes: CustomCoThinkerArchetypePreset[];

    if (mode === 'replace') {
      nextLenses = bundle.lenses;
      nextArchetypes = bundle.archetypes;
    } else {
      const lensMap = new Map(prev.lenses.map((l) => [l.id, l]));
      for (const l of bundle.lenses) {
        lensMap.set(l.id, l);
      }
      const archMap = new Map(prev.archetypes.map((a) => [a.id, a]));
      for (const a of bundle.archetypes) {
        archMap.set(a.id, a);
      }
      nextLenses = Array.from(lensMap.values());
      nextArchetypes = Array.from(archMap.values());
    }

    const next = {
      ...prev,
      lenses: nextLenses,
      archetypes: nextArchetypes,
    };
    persistStudioPresets(next);
    return next;
  });

  return {
    bundleTitle: bundle.bundleTitle,
    importedLenses: bundle.lenses.length,
    importedArchetypes: bundle.archetypes.length,
  };
}

export function findStudioLensPresetById(
  lensId: string | null | undefined,
  extraPacks?: readonly CoThinkingPlaybookPackContribution[],
): CustomEpistemicLensPreset | undefined {
  const cleanId = lensId?.trim();
  if (!cleanId) return undefined;
  const fromUser = coThinkingStudioStore.state.lenses.find((l) => l.id === cleanId);
  if (fromUser) return fromUser;
  if (extraPacks) {
    for (const pack of extraPacks) {
      const found = pack.lenses.find((l) => l.id === cleanId);
      if (found) return found;
    }
  }
  return OPEN_STARTER_STUDIO_PACK.lenses.find((l) => l.id === cleanId);
}

export function findStudioArchetypePresetById(
  archetypeId: string | null | undefined,
  extraPacks?: readonly CoThinkingPlaybookPackContribution[],
): CustomCoThinkerArchetypePreset | undefined {
  const cleanId = archetypeId?.trim();
  if (!cleanId) return undefined;
  const fromUser = coThinkingStudioStore.state.archetypes.find((a) => a.id === cleanId);
  if (fromUser) return fromUser;
  if (extraPacks) {
    for (const pack of extraPacks) {
      const found = pack.archetypes.find((a) => a.id === cleanId);
      if (found) return found;
    }
  }
  return OPEN_STARTER_STUDIO_PACK.archetypes.find((a) => a.id === cleanId);
}

export function buildCustomPromptDirectives(params: {
  customOpticId?: string | null;
  customArchetypeId?: string | null;
  extraPacks?: readonly CoThinkingPlaybookPackContribution[];
}): CoThinkingCustomPromptDirectives | undefined {
  const arch = findStudioArchetypePresetById(params.customArchetypeId, params.extraPacks);
  const effectiveLensId = params.customOpticId || arch?.preferredOpticId;
  const lens = findStudioLensPresetById(effectiveLensId, params.extraPacks);

  if (!lens && !arch) return undefined;

  return {
    ...(lens
      ? {
          customOpticId: lens.id,
          customOpticName: lens.name,
          customOpticAnglePrompt: lens.anglePrompt,
        }
      : {}),
    ...(arch
      ? {
          customArchetypeId: arch.id,
          customArchetypeName: arch.name,
          customArchetypePersonaPrompt: arch.personaPrompt,
        }
      : {}),
  };
}
