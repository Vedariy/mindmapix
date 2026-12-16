// SPDX-License-Identifier: Apache-2.0
import type { Part } from '../../core/model/projections';
export function Drawing({
  parts,
  width,
  height,
}: {
  parts: Part[];
  width?: number;
  height?: number;
}) {
  const root = parts.find((a) => a.bounds?.width && a.bounds.height)?.bounds;
  if (!root) return null;
  const frame = root;
  return (
    <svg
      width={width}
      height={height}
      x={width ? -width / 2 : 0}
      y={height ? -height / 2 : 0}
      role="img"
      aria-label="Локальная сборка"
      viewBox={[frame.x, frame.y, Math.max(1, frame.width), Math.max(1, frame.height)].join(' ')}
    >
      {parts.map((part) => {
        const b = part.bounds;
        if (!b) return null;
        const { x, y, width: w, height: h, fill } = b;
        if (part.role === 'TEXT') {
          const font = b.font || Math.min(20, h * 0.8);
          return (
            <text key={part.key} x={x} y={y + font * 0.86} fontSize={font} fill={fill || '#202631'}>
              {part.text.split('\n').map((line, i) => (
                <tspan key={i} x={x} dy={i ? font * 1.16 : 0}>
                  {line}
                </tspan>
              ))}
            </text>
          );
        }
        if (part.role === 'ELLIPSE')
          return (
            <ellipse
              key={part.key}
              cx={x + w / 2}
              cy={y + h / 2}
              rx={w / 2}
              ry={h / 2}
              fill={fill ?? 'none'}
            />
          );
        return (
          <rect
            key={part.key}
            x={x}
            y={y}
            width={w}
            height={h}
            rx={b.radius ?? 0}
            fill={fill ?? 'none'}
            stroke={fill ? 'none' : '#bfced4'}
            strokeDasharray="4 4"
          />
        );
      })}
    </svg>
  );
}

export function Assembly({ parts }: { parts: Part[] }) {
  if (!parts.some((v) => v.bounds?.width && v.bounds.height))
    return <p>У слоёв нет координат. Доступно дерево частей.</p>;
  return (
    <figure className="wx-assembly">
      <Drawing parts={parts} />
      <figcaption>Локальная сборка · приблизительно</figcaption>
    </figure>
  );
}
