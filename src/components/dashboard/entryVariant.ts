// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react';

export const entryVariants = {
  A: 'Напишите всё, что приходит в голову…',
  B: 'Начните с любой мысли…',
  C: 'Что занимает ваши мысли?',
};
export type EntryVariant = keyof typeof entryVariants;
const key = 'mindmapix:entry-variant:1';
const valid = (v: string | null) => v === 'A' || v === 'B' || v === 'C';
export function drawVariant(sample: number): EntryVariant {
  return sample < 1 / 3 ? 'A' : sample < 2 / 3 ? 'B' : 'C';
}

function assign(): { variant: EntryVariant; preview: boolean } {
  const preview = new URLSearchParams(window.location.search).get('entry');
  if (valid(preview)) return { variant: preview, preview: true };
  try {
    const saved = localStorage.getItem(key);
    if (valid(saved)) return { variant: saved, preview: false };
  } catch { /* Private browsing may block persistence. */ }
  return { variant: drawVariant(Math.random()), preview: false };
}

export function useEntryVariant(visible: boolean) {
  const [assignment] = useState(assign);
  useEffect(() => {
    if (!visible || assignment.preview) return;
    try { localStorage.setItem(key, assignment.variant); } catch { /* Keep this view stable. */ }
  }, [visible, assignment]);
  return assignment;
}
