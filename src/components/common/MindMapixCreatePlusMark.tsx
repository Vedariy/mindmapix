// SPDX-License-Identifier: MIT

import React, { useId } from 'react';

export interface MindMapixCreatePlusMarkProps {
  size?: number;
  active?: boolean;
  className?: string;
}

/**
 * Фирменная иконка создания «+» MindMapix:
 * сапфирово-океанический медальон в эстетике MindMapixBrandMark с градиентным кольцом
 * (cyan → indigo → emerald), 4 созвездиями сущностей (Ветка, Блок, Центр, Заметка)
 * и сияющим центральным знаком «+».
 */
export const MindMapixCreatePlusMark: React.FC<MindMapixCreatePlusMarkProps> = ({
  size = 24,
  active = false,
  className,
}) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `mmx-plus-bg-${uid}`;
  const ringId = `mmx-plus-ring-${uid}`;
  const crossId = `mmx-plus-cross-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0, display: 'block' }}
    >
      <defs>
        <linearGradient id={bgId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={active ? '#0c4a6e' : '#0f172a'} />
          <stop offset="52%" stopColor={active ? '#1e3a8a' : '#172554'} />
          <stop offset="100%" stopColor={active ? '#065f46' : '#0c4a6e'} />
        </linearGradient>
        <linearGradient id={ringId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>
        <linearGradient id={crossId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e0f2fe" />
        </linearGradient>
      </defs>

      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="16"
        fill={`url(#${bgId})`}
        stroke={`url(#${ringId})`}
        strokeWidth={active ? '3.1' : '2.4'}
      />

      {/* Мягкая внутренняя орбита */}
      <circle
        cx="32"
        cy="32"
        r="21.5"
        stroke={`url(#${ringId})`}
        strokeWidth="1.5"
        strokeOpacity={active ? '0.52' : '0.3'}
        strokeDasharray="4.5 4.5"
      />

      {/* 4 угловых цветовых искры 4 создаваемых сущностей: Ветка, Блок, Центр, Заметка */}
      <circle cx="15.5" cy="15.5" r="2.7" fill="#38bdf8" />
      <circle cx="48.5" cy="15.5" r="2.7" fill="#818cf8" />
      <circle cx="48.5" cy="48.5" r="2.7" fill="#34d399" />
      <circle cx="15.5" cy="48.5" r="2.7" fill="#fbbf24" />

      {/* Центральный фирменный знак «+» */}
      <path
        d="M 32 17.5 V 46.5 M 17.5 32 H 46.5"
        stroke={`url(#${crossId})`}
        strokeWidth="5.6"
        strokeLinecap="round"
      />
    </svg>
  );
};
