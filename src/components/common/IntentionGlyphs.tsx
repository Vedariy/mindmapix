// SPDX-License-Identifier: MIT

import React from 'react';
import type {
  IntentionGlyphFamily,
  IntentionGlyphLabelMode,
} from '../../core/store/appSettingsStore';

export type { IntentionGlyphFamily, IntentionGlyphLabelMode };

export interface IntentionGlyphProps {
  size?: number;
  family?: IntentionGlyphFamily;
  className?: string;
}

export const INTENTION_GLYPH_FAMILIES: ReadonlyArray<{
  id: IntentionGlyphFamily;
  label: string;
  hint: string;
}> = [
  {
    id: 'topology',
    label: 'Топология графа',
    hint: 'Ветвление связей из точки ↔ кристаллизация сети в оболочку',
  },
  {
    id: 'biomorphic',
    label: 'Семя и Мембрана',
    hint: 'Органические побеги из ядра ↔ замкнутая мембрана и дуга поверхности',
  },
  {
    id: 'portal',
    label: 'Портал и Линза',
    hint: 'Распахнутые створки вокруг семени ↔ проекция пространства на поверхность',
  },
  {
    id: 'orbit',
    label: 'Орбита и Поток',
    hint: 'Разворачивающаяся спираль ↔ устойчивая орбита с касательным выходом',
  },
];

/**
 * Глиф 1 — Исток / Привнесение (Emergence & Inflow):
 * создание новой карты, открытие и импорт материала в интеллектуальное пространство.
 */
export const EmergenceGlyph: React.FC<IntentionGlyphProps> = ({
  size = 20,
  family = 'topology',
  className,
}) => {
  const cls = ['mmx-intention-glyph', `mmx-glyph-${family}`, className].filter(Boolean).join(' ');

  if (family === 'biomorphic') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <path d="M 16.8 16.8 A 7.1 7.1 0 1 1 7.2 7.2" opacity={0.82} />
        <circle cx={9.8} cy={14.2} r={2.05} fill="currentColor" stroke="none" />
        <g className="mmx-g-shoot-1">
          <path d="M 9.8 14.2 C 10.3 9.5, 13.9 6.3, 19.2 5.2" />
          <circle cx={19.2} cy={5.2} r={1.45} fill="currentColor" stroke="none" />
        </g>
        <path d="M 10.6 13.4 C 14.3 12.8, 16.8 10.8, 19.8 11.4" className="mmx-g-shoot-2" />
      </svg>
    );
  }

  if (family === 'portal') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <path d="M 10.5 19.5 C 5.7 17.4, 4.2 11.8, 7.4 5.8" className="mmx-g-petal-l" />
        <path d="M 13.5 19.5 C 18.3 17.4, 19.8 11.8, 16.6 5.8" className="mmx-g-petal-r" />
        <circle
          cx={12}
          cy={10.3}
          r={2.2}
          fill="currentColor"
          stroke="none"
          className="mmx-g-seed"
        />
      </svg>
    );
  }

  if (family === 'orbit') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <circle cx={11.5} cy={12.5} r={2.05} fill="currentColor" stroke="none" />
        <g className="mmx-g-spiral">
          <path d="M 11.5 10.4 C 14.5 10.4, 15.6 13.6, 13.4 15.6 C 10.5 18, 6.1 16.2, 5.5 12.1 C 4.8 7.4, 9.2 4.2, 14.2 4.8 C 16.8 5.1, 18.6 6.5, 19.6 8.6" />
          <circle cx={19.6} cy={8.6} r={1.55} fill="currentColor" stroke="none" />
        </g>
      </svg>
    );
  }

  // Default: 'topology' (Топология графа)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cls}
    >
      <circle cx={5.2} cy={12} r={2.15} fill="currentColor" stroke="none" />
      <g className="mmx-g-branch-up">
        <path d="M 6.8 11.1 C 10.5 10.3, 13 6.2, 17.5 5.5" />
        <circle cx={17.5} cy={5.5} r={1.65} fill="currentColor" stroke="none" />
      </g>
      <g className="mmx-g-branch-mid">
        <path d="M 7.2 12 H 19.2" />
        <circle cx={19.2} cy={12} r={1.65} fill="currentColor" stroke="none" />
      </g>
      <g className="mmx-g-branch-dn">
        <path d="M 6.8 12.9 C 10.5 13.7, 13 17.8, 17.5 18.5" />
        <circle cx={17.5} cy={18.5} r={1.65} fill="currentColor" stroke="none" />
      </g>
    </svg>
  );
};

/**
 * Глиф 2 — Сохранение среды и Проекция (Preserve & Project):
 * сохранение целостности пространства (.omx, .zip) и материализация внешних представлений (PDF, SVG, PNG, OPML, MD).
 */
export const PreserveProjectGlyph: React.FC<IntentionGlyphProps> = ({
  size = 20,
  family = 'topology',
  className,
}) => {
  const cls = ['mmx-intention-glyph', `mmx-glyph-${family}`, className].filter(Boolean).join(' ');

  if (family === 'biomorphic') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <ellipse cx={9.6} cy={12} rx={5.9} ry={6.8} className="mmx-g-shell" />
        <circle cx={9.6} cy={12} r={2.05} fill="currentColor" stroke="none" />
        <g className="mmx-g-proj">
          <path d="M 13.4 12 H 18.3" />
          <path d="M 18.2 6.1 C 21.3 9.1, 21.3 14.9, 18.2 17.9" />
        </g>
      </svg>
    );
  }

  if (family === 'portal') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <rect x={3.8} y={6} width={10.2} height={12} rx={5.1} className="mmx-g-shell" />
        <circle cx={8.9} cy={12} r={1.95} fill="currentColor" stroke="none" />
        <g className="mmx-g-proj">
          <path d="M 14.1 9.4 L 18.1 7.6 M 14.1 14.6 L 18.1 16.4" strokeWidth={1.45} opacity={0.72} />
          <path d="M 18.2 5.3 C 21.1 8.8, 21.1 15.2, 18.2 18.7" />
        </g>
      </svg>
    );
  }

  if (family === 'orbit') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <circle cx={10.8} cy={12.8} r={2.15} fill="currentColor" stroke="none" />
        <ellipse
          cx={10.8}
          cy={12.8}
          rx={7.5}
          ry={4.5}
          transform="rotate(-26 10.8 12.8)"
          className="mmx-g-orbit"
        />
        <g className="mmx-g-escape">
          <path d="M 14.1 7.4 L 19.8 4.6" />
          <path d="M 16.5 4.3 L 19.8 4.6 L 18.7 7.7" strokeWidth={1.6} />
        </g>
      </svg>
    );
  }

  // Default: 'topology' (Кристаллизация сети в оболочку)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cls}
    >
      <path
        d="M 12 3.5 L 19.3 7.8 L 19.3 16.2 L 12 20.5 L 4.7 16.2 L 4.7 7.8 Z"
        className="mmx-g-crystal"
      />
      <path
        d="M 12 12 V 4.3 M 12 12 L 18.6 15.8 M 12 12 L 5.4 15.8"
        strokeWidth={1.45}
        opacity={0.72}
        className="mmx-g-struts"
      />
      <circle cx={12} cy={12} r={2.1} fill="currentColor" stroke="none" />
    </svg>
  );
};

/**
 * Глиф 3 — Компас Горизонта (Horizon Compass):
 * тихий ориентир Намерения и Поверхности возможного будущего рядом с названием карты.
 */
export const HorizonCompassGlyph: React.FC<IntentionGlyphProps> = ({
  size = 19,
  family = 'topology',
  className,
}) => {
  const cls = ['mmx-intention-glyph', `mmx-glyph-${family}`, className].filter(Boolean).join(' ');

  if (family === 'biomorphic') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <path d="M 3.2 16.2 C 7.8 11.6, 16.2 11.6, 20.8 16.2" />
        <path d="M 7.4 19 C 10.3 16.9, 13.7 16.9, 16.6 19" opacity={0.5} />
        <circle
          cx={12}
          cy={7.2}
          r={2.1}
          fill="currentColor"
          stroke="none"
          className="mmx-g-hstar"
        />
      </svg>
    );
  }

  if (family === 'portal') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <path d="M 2.8 16.4 C 6.2 11.4, 9.7 15.2, 13.3 11.6 C 16.3 8.7, 18.8 11.8, 21.2 15.4" />
        <circle
          cx={15.2}
          cy={6.4}
          r={2}
          fill="currentColor"
          stroke="none"
          className="mmx-g-hstar"
        />
      </svg>
    );
  }

  if (family === 'orbit') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <path d="M 3.2 17 A 10.2 10.2 0 0 1 20.8 17" />
        <ellipse cx={12} cy={8.2} rx={4.7} ry={1.8} opacity={0.52} />
        <circle
          cx={12}
          cy={8.2}
          r={2.05}
          fill="currentColor"
          stroke="none"
          className="mmx-g-hstar"
        />
      </svg>
    );
  }

  // Default: 'topology' (Геодезическая поверхность и фокус)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cls}
    >
      <path d="M 3 16.3 C 8 11.8, 16 11.8, 21 16.3" />
      <path d="M 6.8 18.8 L 12 10 L 17.2 18.8" strokeWidth={1.4} opacity={0.58} />
      <circle cx={12} cy={5.8} r={2} fill="currentColor" stroke="none" className="mmx-g-hstar" />
    </svg>
  );
};

/**
 * Глиф Соприсутствия (Presence Orbit · «⚭ Круг»):
 * два пересекающихся органических кольца-орбиты вокруг общего поля резонанса
 * (без радиовещательной антенны «((o))», чтобы не смешивать со-мышление с трансляцией или звуком).
 */
export const PresenceOrbitGlyph: React.FC<{
  size?: number;
  active?: boolean;
  className?: string;
}> = ({ size = 17, active = false, className }) => {
  const cls = ['mmx-intention-glyph', 'mmx-presence-orbit-glyph', className]
    .filter(Boolean)
    .join(' ');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cls}
    >
      <circle cx={9.1} cy={12} r={5.4} />
      <circle cx={14.9} cy={12} r={5.4} />
      {active && (
        <circle cx={12} cy={12} r={1.85} fill="currentColor" stroke="none" />
      )}
    </svg>
  );
};

/**
 * Глиф 4 — Семя и Почва (Soil & Seed):
 * спокойная чаша почвы с созревающим зерном и тонким ростком валентности (без бейджей долга).
 */
export const SoilSeedGlyph: React.FC<
  IntentionGlyphProps & { resonating?: boolean }
> = ({ size = 18, family = 'topology', resonating = false, className }) => {
  const cls = [
    'mmx-intention-glyph',
    `mmx-glyph-${family}`,
    resonating ? 'is-resonating' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  if (family === 'biomorphic') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <path d="M 3.5 15.2 C 7.2 19.8, 16.8 19.8, 20.5 15.2" />
        <path d="M 12 13.8 C 12 10.2, 14.3 7.4, 17.5 6.4" />
        <path d="M 12 11.4 C 10.1 9.6, 8.2 8.7, 6.4 8.9" opacity={0.78} />
        <circle cx={12} cy={14.6} r={2.15} fill="currentColor" stroke="none" />
      </svg>
    );
  }

  if (family === 'portal') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <path d="M 4.4 13.5 A 7.8 5.2 0 0 0 19.6 13.5" />
        <path d="M 7.2 18.4 H 16.8" opacity={0.55} />
        <circle cx={12} cy={11.4} r={2.2} fill="currentColor" stroke="none" />
        <path d="M 12 9.2 V 5.2" />
      </svg>
    );
  }

  if (family === 'orbit') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cls}
      >
        <ellipse cx={12} cy={15.2} rx={7.8} ry={3.2} />
        <circle cx={12} cy={12.4} r={2.1} fill="currentColor" stroke="none" />
        <path d="M 12 10.3 C 12 7.8, 13.8 6.1, 16.2 5.4" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cls}
    >
      <path d="M 3.6 15.8 C 7.8 19.2, 16.2 19.2, 20.4 15.8" />
      <circle cx={12} cy={13.4} r={2.15} fill="currentColor" stroke="none" />
      <path d="M 12 11.2 V 6.2" />
      <circle cx={12} cy={5.2} r={1.35} fill="currentColor" stroke="none" opacity={resonating ? 1 : 0.72} />
    </svg>
  );
};

/**
 * Глиф 5 — Микориза пространств (Mycorrhiza Network):
 * корневое сплетение M <-> N между интеллектуальными территориями.
 */
export const MycorrhizaGlyph: React.FC<IntentionGlyphProps> = ({
  size = 18,
  family = 'topology',
  className,
}) => {
  const cls = ['mmx-intention-glyph', `mmx-glyph-${family}`, className]
    .filter(Boolean)
    .join(' ');

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cls}
    >
      <path d="M 5.5 7.5 C 10.2 7.5, 10.8 16.5, 18.5 16.5" />
      <path d="M 5.5 16.5 C 10.8 16.5, 11.2 7.5, 18.5 7.5" opacity={0.82} />
      <circle cx={5.5} cy={7.5} r={2.05} fill="currentColor" stroke="none" />
      <circle cx={18.5} cy={7.5} r={2.05} fill="currentColor" stroke="none" />
      <circle cx={5.5} cy={16.5} r={1.75} fill="currentColor" stroke="none" opacity={0.85} />
      <circle cx={18.5} cy={16.5} r={1.75} fill="currentColor" stroke="none" opacity={0.85} />
    </svg>
  );
};
