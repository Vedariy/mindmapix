import React, { useId } from 'react';

export interface MindMapixBrandMarkProps {
  size?: number;
  className?: string;
}

export interface MindMapixLogoEmblemProps {
  /** ID градиента кольца центрального овала (если не задан — генерируется через useId) */
  ringGradientId?: string;
}

/**
 * Внутренняя векторная эмблема логотипа MindMapix в координатах `0 0 64 64`:
 * 5 органических S-ветвей Безье, концевые узелки и овальное центральное ядро.
 */
export const MindMapixLogoEmblem: React.FC<MindMapixLogoEmblemProps> = ({
  ringGradientId,
}) => {
  const autoUid = useId().replace(/:/g, '');
  const ringId = ringGradientId ?? `mmx-emblem-ring-${autoUid}`;

  return (
    <>
      {!ringGradientId && (
        <defs>
          <linearGradient id={ringId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="50%" stopColor="#818cf8" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
        </defs>
      )}

      {/* 5 органических S-ветвей Безье (2 слева + 3 справа, как на главном баннере) */}
      <g fill="none" strokeLinecap="round">
        <path d="M 25 32 C 19 31, 16 19, 10.5 17.5" stroke="#f472b6" strokeWidth="3.5" />
        <path d="M 25 32 C 19 33, 16.5 45, 11.5 47" stroke="#fbbf24" strokeWidth="3.5" />
        <path d="M 35 32 C 42 30, 45 17, 53 15.5" stroke="#38bdf8" strokeWidth="4.1" />
        <path d="M 36 32 C 43 32, 47 31.8, 54.5 31.5" stroke="#c084fc" strokeWidth="3.7" />
        <path d="M 35 32 C 42 34, 45.5 47, 52.5 48.5" stroke="#34d399" strokeWidth="4.1" />
      </g>

      {/* Концевые узелки ветвей */}
      <circle cx="10.5" cy="17.5" r="3.3" fill="#f472b6" />
      <circle cx="11.5" cy="47" r="3.3" fill="#fbbf24" />
      <circle cx="53" cy="15.5" r="3.9" fill="#38bdf8" />
      <circle cx="54.5" cy="31.5" r="3.5" fill="#c084fc" />
      <circle cx="52.5" cy="48.5" r="3.9" fill="#34d399" />

      {/* Центральная овальная идея */}
      <ellipse
        cx="29.5"
        cy="32"
        rx="10.5"
        ry="7.8"
        fill="#0f172a"
        stroke={`url(#${ringId})`}
        strokeWidth="3"
      />
      <circle cx="29.5" cy="32" r="2.8" fill="#e0f2fe" />
    </>
  );
};

/**
 * Компактная вложенная SVG-эмблема логотипа для значков на холсте (например, портал подкарты).
 */
export const MindMapixSubmapPortalIcon: React.FC<{
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}> = ({ x = -8.4, y = -8, width = 16.8, height = 14 }) => (
  <svg
    x={x}
    y={y}
    width={width}
    height={height}
    viewBox="6.6 10.5 52 43"
    fill="none"
    aria-hidden="true"
    data-submap-logo-emblem="true"
    style={{ overflow: 'visible', pointerEvents: 'none' }}
  >
    <MindMapixLogoEmblem />
  </svg>
);

/**
 * Фирменный знак MindMapix: скруглённый сапфирово-океанический бейдж
 * с овальным центральным ядром (градиент cyan → indigo → emerald)
 * и 5 асимметричными органическими кривыми Безье.
 */
export const MindMapixBrandMark: React.FC<MindMapixBrandMarkProps> = ({
  size = 26,
  className,
}) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `mmx-bg-${uid}`;
  const ringId = `mmx-ring-${uid}`;
  const rimId = `mmx-rim-${uid}`;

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
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="52%" stopColor="#172554" />
          <stop offset="100%" stopColor="#0c4a6e" />
        </linearGradient>
        <linearGradient id={ringId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>
        <linearGradient id={rimId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="rgba(56, 189, 248, 0.55)" />
          <stop offset="100%" stopColor="rgba(52, 211, 153, 0.45)" />
        </linearGradient>
      </defs>

      <rect
        x="1.25"
        y="1.25"
        width="61.5"
        height="61.5"
        rx="15.5"
        fill={`url(#${bgId})`}
        stroke={`url(#${rimId})`}
        strokeWidth="2.2"
      />

      <MindMapixLogoEmblem ringGradientId={ringId} />
    </svg>
  );
};
