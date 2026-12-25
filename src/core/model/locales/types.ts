// SPDX-License-Identifier: MIT

/** Flat mapping from Russian source string literal to target locale string. */
export type LocaleDictionary = Record<string, string>;

/** Legacy bilingual tuple kept for backwards compatibility with registerTranslations(). */
export type TranslationPair = readonly [en: string, zhCN: string];
