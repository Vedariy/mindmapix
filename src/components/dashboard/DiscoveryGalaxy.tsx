// SPDX-License-Identifier: MIT
import { useRef, useMemo, memo, useState, type CSSProperties } from 'react';
import { useLanguage } from '../../core/model/interfaceLanguage';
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
  outlines: string;
  canMove: boolean;
  propose: (source: DiscoveryStar['file'], anchor: DiscoveryStar['file']) => void;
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
  outlines,
  canMove,
  propose,
  active,
  primary,
  collapsing,
  highlight,
  matching,
  busy,
  disabled,
  select,
}: Props) {
  const { t } = useLanguage();
  const [hover, setHover] = useState<string>();
  const [pin, setPin] = useState<{ path: string; x: number; y: number }>();
  const chosen = stars.find((s) => s.file.path === active);
  const focused = stars.find((s) => s.file.path === (pin?.path ?? hover ?? highlight)) ?? chosen;
  const fieldRef = useDiscoveryMotion(stars, busy, chosen, pin);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | undefined>(undefined);
  const folders = useMemo(() => [...new Set(stars.map((s) => s.folder))], [stars]);
  const [trail, setTrail] = useState<{
    x: number;
    y: number;
    endX: number;
    endY: number;
    target?: DiscoveryStar;
  }>();
  function dropTarget(x: number, y: number, source: DiscoveryStar) {
    for (const node of document.elementsFromPoint(x, y)) {
      if (!fieldRef.current?.contains(node)) continue;
      const item = node.closest<HTMLElement | SVGPathElement>('[data-folder]');
      if (!item) continue;
      const folder = item.dataset.folder;
      if (folder === source.folder) {
        if (item.matches('button')) return;
        continue;
      }
      return stars.find(
        (star) => star.folder === folder && matching.has(star.file.path) && star.file.ticket,
      );
    }
  }
  const maximum = useMemo(
    () => stars.reduce((max, s) => Math.max(max, s.file.nodes ?? 0), 0),
    [stars],
  );
  const folderName =
    chosen?.folder.split('/').filter(Boolean).slice(-2).join(' / ') || t('Корневая папка');
  return (
    <div
      ref={fieldRef}
      className="uni-field discover-field"
      role="group"
      aria-label={t('Карты по папкам')}
      data-scanning={busy}
      data-outlines={trail ? 'all' : outlines}
      data-dragging={!!trail}
    >
      <Dust />
      <Singularity />
      {chosen && (
        <svg className="discovery-selection" aria-hidden="true">
          {!busy &&
            folders.map((folder) => (
              <path
                key={folder}
                className="folder-contour"
                data-folder={folder}
                data-target={trail?.target?.folder === folder}
                data-selected={folder === chosen.folder}
              />
            ))}
          <path className="cluster-outline" />
          {trail && (
            <line
              className="move-trail"
              x1={trail.x}
              y1={trail.y}
              x2={trail.endX}
              y2={trail.endY}
            />
          )}
          <path className="copy-links" />
        </svg>
      )}
      {trail && (
        <div className="drop-destination">
          {trail.target ? '→ ' + (trail.target.folder || '/') : t('Выберите другое созвездие')}
        </div>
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
            aria-label={
              t('Показать') + ' «' + file.title + '» · ' + (s.alpha ? t('α папки · ') : '') + file.path
            }
            aria-pressed={s === chosen}
            title={outlines === 'all' ? file.title + ' · ' + s.folder : undefined}
            data-folder={s.folder}
            data-alpha={s.alpha}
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
                '--glow': s.glow,
              } as CSSProperties
            }
            onPointerDown={(event) => {
              if (
                !event.isPrimary ||
                event.button !== 0 ||
                !canMove ||
                busy ||
                !file.ticket ||
                disabled ||
                folders.length < 2
              )
                return;
              drag.current = {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                moved: false,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const start = drag.current;
              if (!start || start.id !== event.pointerId) return;
              const { clientX: x, clientY: y } = event;
              if (!start.moved && Math.hypot(x - start.x, y - start.y) < 6) return;
              const box = fieldRef.current!.getBoundingClientRect();
              const origin = event.currentTarget.getBoundingClientRect();
              start.moved = true;
              setTrail({
                x: origin.left + origin.width / 2 - box.left,
                y: origin.top + origin.height / 2 - box.top,
                endX: x - box.left,
                endY: y - box.top,
                target: dropTarget(x, y, s),
              });
            }}
            onPointerUp={(event) => {
              const start = drag.current;
              if (!start || start.id !== event.pointerId) return;
              if (start.moved && !busy && !disabled) {
                const target = dropTarget(event.clientX, event.clientY, s);
                if (target) propose(file, target.file);
              }
              setTrail(undefined);
              if (start.moved) setPin(undefined);
            }}
            onLostPointerCapture={() => {
              setTrail(undefined);
              drag.current = undefined;
            }}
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
            {s.alpha && (
              <b className="folder-alpha" aria-hidden="true">
                α
              </b>
            )}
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
