// SPDX-License-Identifier: MIT
import {
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from 'react';
import { BedDouble, MapPin, Ticket, Wallet } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { EpistemicOpticDescriptor } from '../../core/plugins/types';
import type { WorkspaceViewMode } from '../../core/model/types';
import { useLanguage } from '../../core/model/interfaceLanguage';
import './viewHints.css';

type Mode = WorkspaceViewMode | 'optics';
const hints: Record<Mode, string> = {
  organic:
    'Ведите ветви от центральной темы. Выделяйте важные пункты блоками и добавляйте значки, чтобы быстрее находить их на карте.',
  speed:
    'Разбейте план на пункты и подпункты. В компактных капсулах легко проследить, к какой теме относится каждая деталь.',
  radial:
    'Основные темы образуют секторы вокруг центра. Чем дальше от центра, тем подробнее деление. Так видна структура всей карты.',
  capture:
    'Введите мысль и нажмите Enter — появится пузырь. Перетащите один пузырь на другой, чтобы объединить идеи в группу.',
  optics:
    'Выберите способ взглянуть на текущую карту. Например, AQAL делит её на четыре сектора и помогает заметить, что вы упустили.',
};

const colors = ['#55ceff', '#a99aff', '#62dfbf', '#ffb575'];
function Preview({ mode, t }: { mode: Mode; t: (label: string) => string }) {
  return (
    <svg
      className="view-hint-art"
      viewBox="0 0 280 112"
      aria-hidden="true"
      textAnchor="middle"
      fontSize="11"
      fill="#f1f6ff"
    >
      {mode === 'radial' ? (
        <g transform="translate(140 56)">
          {colors.map((color, i) => (
            <g key={color} fill={color} transform={`rotate(${90 * i})`}>
              <path d="M1 -34 A34 34 0 0 1 34 -1 H19 A19 19 0 0 0 1 -19Z" />
              <path
                opacity=".55"
                d="M1 -49 A49 49 0 0 1 34 -35 L25 -26 A36 36 0 0 0 1 -36Z M35 -34 A49 49 0 0 1 49 -1 H36 A36 36 0 0 0 26 -25Z"
              />
            </g>
          ))}
          <circle r="16" fill="#46577b" />
          <text x="-84" y="-19">
            {t('Билеты')}
          </text>
          <text x="85" y="27">
            {t('Отель')}
          </text>
        </g>
      ) : mode === 'optics' ? (
        <>
          <path
            d="M140 9V103M15 56H265"
            stroke="#8192b6"
            strokeDasharray="3 4"
          />
          {['Я', 'ОНО', 'МЫ', 'ОНИ'].map((name, i) => (
            <g
              key={name}
              transform={`translate(${i % 2 ? 204 : 76} ${i < 2 ? 32 : 80})`}
            >
              <rect
                x="-57"
                y="-19"
                width="114"
                height="38"
                rx="7"
                fill={colors[i]}
                opacity=".12"
              />
              <text y="-3" fontWeight="bold" fill={colors[i]}>
                {t(name)}
              </text>
              <text y="12">
                {t(['Мои желания', 'Факты', 'Общие планы', 'Условия'][i]!)}
              </text>
            </g>
          ))}
        </>
      ) : mode === 'capture' ? (
        <>
          <circle
            cx="74"
            cy="56"
            r="50"
            stroke="#55ceff"
            strokeOpacity=".72"
            strokeDasharray="4 4"
            fill="#55ceff"
            fillOpacity=".12"
          />
          {[
            { x: 54, y: 47, r: 24, label: 'Море', color: colors[0] },
            { x: 96, y: 67, r: 21, label: 'Пляж', color: colors[0] },
            { x: 172, y: 73, r: 26, label: 'Музей', color: colors[1] },
            { x: 231, y: 39, r: 27, label: 'Поезд', color: colors[3] },
          ].map(({ x, y, r, label, color }) => (
            <g key={label}>
              <circle
                cx={x}
                cy={y}
                r={r}
                stroke={color}
                fill={color}
                fillOpacity=".18"
              />
              <text x={x} y={y + 4}>
                {t(label)}
              </text>
            </g>
          ))}
        </>
      ) : mode === 'speed' ? (
        <>
          <g fill="none" strokeWidth="1.6">
            <path
              stroke={colors[1]}
              d="M76 56 H87 V30 H103 M169 30 H185 M185 17 V43 M185 17 H199 M185 43 H199"
            />
            <path
              stroke={colors[2]}
              d="M76 56 H87 V82 H103 M169 82 H185 M185 69 V95 M185 69 H199 M185 95 H199"
            />
          </g>
          {[
            { x: 43, y: 56, label: 'Поездка', color: colors[0] },
            { x: 136, y: 30, label: 'Дорога', color: colors[1] },
            { x: 136, y: 82, label: 'Жильё', color: colors[2] },
            { x: 232, y: 17, label: 'Поезд', color: colors[1] },
            { x: 232, y: 43, label: 'Такси', color: colors[1] },
            { x: 232, y: 69, label: 'Отель', color: colors[2] },
            { x: 232, y: 95, label: 'Хостел', color: colors[2] },
          ].map(({ x, y, label, color }) => (
            <g key={label} transform={`translate(${x} ${y})`}>
              <rect
                x="-33"
                y="-10"
                width="66"
                height="20"
                rx="10"
                stroke={color}
                fill={color}
                fillOpacity=".12"
              />
              <text y="4">{t(label)}</text>
            </g>
          ))}
        </>
      ) : (
        <>
          <path
            fill={colors[0]}
            d="M117 47 C90 49 104 29 78 29 L12 29 Q10 30 12 31 C84 32 77 29 88 40 Q99 55 117 55Z"
          />
          <path
            fill={colors[3]}
            d="M158 61 Q181 61 190 79 C199 96 227 94 267 93 Q270 94 267 95 C207 99 197 99 185 83 Q175 70 158 71Z"
          />
          <path
            fill="none"
            stroke={colors[1]}
            strokeWidth="3"
            d="M163 49 C185 48 173 23 192 23"
          />
          <path
            fill="none"
            stroke={colors[2]}
            strokeWidth="3"
            d="M117 63 C94 65 105 86 87 86"
          />
          <ellipse
            cx="140"
            cy="56"
            rx="36"
            ry="18"
            stroke={colors[0]}
            strokeWidth="2"
            fill="#182844"
          />
          <text x="140" y="60" fontWeight="bold">
            {t('Поездка')}
          </text>
          <MapPin x="13" y="11" size={15} color={colors[0]} />
          <text x="58" y="23">
            {t('Маршрут')}
          </text>
          <rect
            x="191"
            y="10"
            width="79"
            height="26"
            rx="6"
            stroke={colors[1]}
            fill={colors[1]}
            fillOpacity=".14"
          />
          <Ticket x="198" y="16" size={15} color={colors[1]} />
          <text x="240" y="27">
            {t('Билеты')}
          </text>
          <rect
            x="11"
            y="73"
            width="77"
            height="26"
            rx="6"
            stroke={colors[2]}
            fill={colors[2]}
            fillOpacity=".14"
          />
          <BedDouble x="19" y="78" size={16} color={colors[2]} />
          <text x="59" y="90">
            {t('Отель')}
          </text>
          <Wallet x="202" y="73" size={15} color={colors[3]} />
          <text x="244" y="86">
            {t('Бюджет')}
          </text>
        </>
      )}
    </svg>
  );
}

type Props = ComponentPropsWithoutRef<'button'> & {
  mode: Mode;
  optic?: EpistemicOpticDescriptor;
  heading: string;
  dark: boolean;
  detail?: string;
};

export function ViewHintButton({
  mode,
  heading,
  optic,
  dark,
  detail,
  children,
  onClick,
  ...props
}: Props) {
  const { t } = useLanguage();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  function cancel() {
    window.clearTimeout(timer.current);
  }
  function close() {
    cancel();
    setAnchor(null);
  }
  function show(touch = false) {
    cancel();
    timer.current = window.setTimeout(
      () => {
        if (
          !button.current ||
          button.current.getAttribute('aria-expanded') === 'true'
        )
          return;
        held.current = touch;
        setAnchor(button.current.getBoundingClientRect());
      },
      touch ? 520 : 350,
    );
  }
  useEffect(() => cancel, []);
  useEffect(() => {
    if (!anchor) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', escape);
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [anchor]);
  useLayoutEffect(() => {
    if (!anchor || !card.current) return;
    const menu = button.current
      ?.closest('.dropdown-menu')
      ?.getBoundingClientRect();
    const el = card.current;
    const side =
      optic &&
      menu &&
      (menu.right + el.offsetWidth + 20 <= window.innerWidth
        ? menu.right + 10
        : menu.left >= el.offsetWidth + 20
          ? menu.left - el.offsetWidth - 10
          : undefined);
    if (side !== undefined) el.style.left = side + 'px';
    const top =
      side !== undefined
        ? anchor.top + (anchor.height - el.offsetHeight) / 2
        : (menu ?? anchor).bottom + 10;
    const limit = window.innerHeight - card.current.offsetHeight - 8;
    card.current.style.top = Math.max(8, Math.min(top, limit)) + 'px';
  }, [anchor, optic]);
  const width = anchor ? Math.min(304, window.innerWidth - 24) : 0;
  return (
    <>
      <button
        {...props}
        ref={button}
        aria-describedby={anchor ? id : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'touch') show();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'touch') close();
        }}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) show();
        }}
        onBlur={close}
        onPointerDown={(e) => {
          held.current = false;
          close();
          if (e.pointerType === 'touch') show(true);
        }}
        onPointerCancel={close}
        onPointerUp={cancel}
        onContextMenu={(e) => {
          if (held.current) e.preventDefault();
        }}
        onClick={(e) => {
          if (held.current && e.detail) {
            held.current = false;
            return;
          }
          close();
          onClick?.(e);
        }}
      >
        {children}
      </button>
      {anchor &&
        createPortal(
          <div
            ref={card}
            id={id}
            role="tooltip"
            data-theme={dark ? 'dark' : 'light'}
            className="view-hint"
            style={{
              width,
              left: Math.max(
                12,
                Math.min(
                  anchor.left + (anchor.width - width) / 2,
                  window.innerWidth - width - 12,
                ),
              ),
              top: anchor.bottom + 12,
            }}
          >
            {optic?.hint ? (
              <svg
                className="view-hint-art"
                viewBox="0 0 280 112"
                aria-hidden="true"
                textAnchor="middle"
                fontSize="11"
                fill="#f1f6ff"
              >
                {optic.hint.art}
              </svg>
            ) : (
              !optic && <Preview mode={mode} t={t} />
            )}
            <strong>{t(heading)}</strong>
            <p>
              {optic
                ? t(optic.hint?.explanation ?? optic.description ?? '')
                : t(hints[mode])}
            </p>
            {detail && <small>{detail}</small>}
          </div>,
          document.body,
        )}
    </>
  );
}
