// SPDX-License-Identifier: MIT
import { useMemo, memo, useState, type CSSProperties } from 'react';
import { useDiscoveryMotion } from './discoveryMotion';
import { Dust } from './Universe';
import { complexityDiameter, type DiscoveryStar } from './discoveryLayout';

const Singularity = memo(function Singularity() {
  return (
    <div className="scan-core" aria-hidden="true">
      <div className="scan-disc">
        <div className="scan-stream" />
      </div>
      <div className="scan-shadow" />
      <div className="scan-disc scan-front">
        <div className="scan-stream" />
      </div>
      <div className="scan-halo" />
    </div>
  );
});

type Props = {
  stars: DiscoveryStar[];
  active?: string;
  primary?: string;
  collapsing?: string;
  highlight?: string;
  matching: Set<string>;
  busy: boolean;
  disabled: boolean;
  select: (star: DiscoveryStar) => void;
};
export const DiscoveryGalaxy = memo(function DiscoveryGalaxy({
  stars,
  active,
  primary,
  collapsing,
  highlight,
  matching,
  busy,
  disabled,
  select,
}: Props) {
  const [hover, setHover] = useState<string>();
  const [pin, setPin] = useState<{ path: string; x: number; y: number }>();
  const chosen = stars.find((s) => s.file.path === active);
  const focused = stars.find((s) => s.file.path === (pin?.path ?? hover ?? highlight)) ?? chosen;
  const fieldRef = useDiscoveryMotion(stars, busy, chosen, pin);
  const maximum = useMemo(
    () => stars.reduce((max, s) => Math.max(max, s.file.nodes ?? 0), 0),
    [stars],
  );
  const folderName =
    chosen?.folder.split('/').filter(Boolean).slice(-2).join(' / ') || 'Корневая папка';
  return (
    <div
      ref={fieldRef}
      className="uni-field discover-field"
      role="group"
      aria-label="Карты по папкам"
      data-scanning={busy}
    >
      <Dust />
      <Singularity />
      {chosen && (
        <svg className="discovery-selection" aria-hidden="true">
          <path className="cluster-outline" />
          <path className="copy-links" />
        </svg>
      )}
      {stars.map((s) => {
        const { file } = s,
          lit = s === focused;
        const pinned = pin?.path === file.path ? pin : undefined;
        const dim = !matching.has(file.path);
        return (
          <button
            key={file.path}
            className="uni-star found-star"
            aria-label={'Показать «' + file.title + '» · ' + file.path}
            aria-pressed={s === chosen}
            data-same={file.hash === chosen?.file.hash}
            data-primary={primary === file.path}
            data-collapse={collapsing === file.path}
            data-lit={lit}
            data-pinned={!!pinned}
            data-dim={dim}
            data-cluster={s.folder === chosen?.folder}
            disabled={disabled || dim}
            style={
              {
                left: pinned ? pinned.x + '%' : 'var(--orbit-x)',
                top: pinned ? pinned.y + '%' : 'var(--orbit-y)',
                '--star-diameter': complexityDiameter(stars.length, file.nodes, maximum) + 'px',
                '--glow': 'hsl(' + s.hue + ' 87% 79%)',
              } as CSSProperties
            }
            onPointerEnter={(event) => {
              const node = event.currentTarget;
              const field = node.parentElement!.getBoundingClientRect(),
                rect = node.getBoundingClientRect();
              if (field.width && field.height)
                setPin({
                  path: file.path,
                  x: ((rect.left + rect.width / 2 - field.left) * 100) / field.width,
                  y: ((rect.top + rect.height / 2 - field.top) * 100) / field.height,
                });
            }}
            onPointerLeave={() => setPin(undefined)}
            onPointerCancel={() => setPin(undefined)}
            onFocus={() => setHover(file.path)}
            onBlur={() => setHover(undefined)}
            onClick={() => select(s)}
          >
            <i />
          </button>
        );
      })}
      {chosen && (
        <div className="found-caption" title={chosen.folder}>
          <strong>{folderName}</strong>
        </div>
      )}
    </div>
  );
});
