// SPDX-License-Identifier: MIT

import type { TemplateCategory, TemplateComplexityTier, TemplateContribution } from '../../core/plugins/types';

export type GuideFilterCategoryId = 'all' | TemplateCategory;

export function templatesInCategory(templates: TemplateContribution[], category: GuideFilterCategoryId) {
  if (category === 'all') return templates;
  return templates
    .filter(t => t.category === category)
    .sort((a, b) => Number(!!b.featuredInCategory) - Number(!!a.featuredInCategory));
}

export interface GuideCategoryChipMeta {
  id: GuideFilterCategoryId;
  label: string;
  shortLabel: string;
}

export const GUIDE_CATEGORY_CHIPS: GuideCategoryChipMeta[] = [
  { id: 'all', label: 'Все сценарии', shortLabel: 'Все' },
  { id: 'integrations', label: '🔗 Интеграции', shortLabel: 'Интеграции' },
  { id: 'learning', label: '🎒 Школа и учёба', shortLabel: 'Школа и учёба' },
  { id: 'life-and-family', label: '🏡 Дом, семья и 60+', shortLabel: 'Дом и 60+' },
  { id: 'creativity-and-crafts', label: '🌱 Сад, ремёсла и творчество', shortLabel: 'Сад и творчество' },
  { id: 'work-and-business', label: '💼 Продажи, бизнес и уроки', shortLabel: 'Работа и бизнес' },
  { id: 'problem-and-conflict', label: '🕊️ Конфликты и решения', shortLabel: 'Конфликты и решения' },
  { id: 'science-and-invention', label: '🔬 ВУЗы, ТРИЗ и наука', shortLabel: 'ВУЗ и наука' },
];

export function formatComplexityBadge(tier?: TemplateComplexityTier): {
  dot: string;
  label: string;
} | null {
  switch (tier) {
    case 'beginner':
      return { dot: '🟢', label: 'Старт за 1 мин' };
    case 'everyday':
      return { dot: '🔵', label: 'Быт и практика' };
    case 'professional':
      return { dot: '🟡', label: 'Профи' };
    case 'research':
      return { dot: '🟣', label: 'Наука и R&D' };
    default:
      return null;
  }
}
