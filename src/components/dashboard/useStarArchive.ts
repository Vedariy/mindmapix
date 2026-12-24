// SPDX-License-Identifier: MIT
import { useRef, useState } from 'react';
import { translate } from '../../core/model/interfaceLanguage';
import type { MapSummary } from '../../core/model/types';
import { horizonField } from './noteLayout';

export const starArchiveKey = 'mindmapix:collapsed-stars:1';

function read() {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(starArchiveKey) ?? '[]');
    if (Array.isArray(ids))
      return new Set(ids.filter((id): id is string => typeof id === 'string'));
  } catch {
    /* no readable local state */
  }
  return new Set<string>();
}

// A local visibility preference only. The original layout still owns the
// star's coordinates and links, and the library still owns the document.
export function useStarArchive(maps: MapSummary[]) {
  const [hidden, setHidden] = useState(read);
  const [error, setError] = useState('');
  const target = useRef<HTMLButtonElement>(null);
  const archived = maps.filter((m) => hidden.has(m.id));
  const visible = maps.filter((m) => !hidden.has(m.id));
  function change(id: string, hide: boolean) {
    const next = read();
    if (hide) next.add(id);
    else next.delete(id);
    try {
      localStorage.setItem(starArchiveKey, JSON.stringify([...next]));
    } catch {
      setError(translate('Не удалось сохранить видимость карты в этом браузере.'));
      return false;
    }
    setError('');
    setHidden(next);
    return true;
  }
  function approach(x: number, y: number) {
    const core = target.current?.querySelector('i');
    const r = core?.getBoundingClientRect();
    if (!r?.width) return;
    const center = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const hit = horizonField({ x, y }, center, r.width / 2 + 12);
    return { ...hit, center };
  }
  function collapse(id: string, x: number, y: number, color: string) {
    const hit = approach(x, y);
    if (!change(id, true)) return false;
    const core = target.current?.querySelector('i');
    if (hit && core && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      const spark = document.createElement('i');
      spark.className = 'uni-collapse';
      spark.setAttribute('aria-hidden', 'true');
      Object.assign(spark.style, { left: hit.center.x + 'px', top: hit.center.y + 'px', color });
      document.body.append(spark);
      const a = spark.animate?.(
        [
          { transform: `translate(${x - hit.center.x}px,${y - hit.center.y}px) scale(1)` },
          { transform: 'translate(-17px, 7px) scale(.72,.33) rotate(-20deg)', offset: 0.65 },
          { transform: 'scale(0)', opacity: 0 },
        ],
        { duration: 420, easing: 'ease-in', fill: 'forwards' },
      );
      if (a) a.onfinish = a.oncancel = () => spark.remove();
      else spark.remove();
    }
    return true;
  }
  return {
    archived,
    visible,
    error,
    target,
    approach,
    collapse,
    restore: (id: string) => change(id, false),
  };
}
export type StarArchive = ReturnType<typeof useStarArchive>;
