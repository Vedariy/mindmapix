// SPDX-License-Identifier: Apache-2.0
import { Check, HelpCircle, Plane, TrainFront } from 'lucide-react';

export function GroundingHintArt() {
  return (
    <>
      <path
        d="M50 56 C100 56 83 30 119 30 M50 56 C100 56 83 82 119 82"
        stroke="#869cbc"
        fill="none"
        strokeWidth="1.6"
      />
      <rect
        x="9"
        y="42"
        width="70"
        height="28"
        rx="14"
        stroke="#8eaaff"
        fill="#203553"
      />
      <text x="44" y="60">
        Поездка
      </text>
      <rect
        x="112"
        y="10"
        width="158"
        height="40"
        rx="8"
        fill="#153c3b"
        stroke="#65e9b7"
      />
      <Check x="120" y="21" size={18} color="#65e9b7" />
      <text x="145" y="26" fill="#65e9b7" textAnchor="start" fontWeight="bold">
        Опора
      </text>
      <text x="145" y="41" textAnchor="start">
        Билеты куплены
      </text>
      <rect
        x="112"
        y="62"
        width="158"
        height="40"
        rx="8"
        fill="#382e28"
        stroke="#ffc175"
        strokeDasharray="4 3"
      />
      <HelpCircle x="120" y="73" size={18} color="#ffc175" />
      <text x="145" y="78" fill="#ffc175" textAnchor="start" fontWeight="bold">
        Допущение
      </text>
      <text x="145" y="93" textAnchor="start">
        Нас встретят
      </text>
    </>
  );
}

export function PulseHintArt() {
  return (
    <>
      <path
        d="M41 52H111 Q137 52 155 27 H264 M41 52H111 Q137 52 155 85 H264"
        stroke="#738bae"
        strokeWidth="1.5"
        fill="none"
      />
      <path
        d="M41 52H111 Q137 52 155 85 H264"
        stroke="#ffc175"
        strokeWidth="2.5"
        fill="none"
      />
      <text x="207" y="21" fill="#afc0d6">
        Билеты
      </text>
      <text x="202" y="78">
        Где ночуем?
      </text>
      <circle cx="110" cy="52" r="24" fill="#ffac44" opacity=".1" />
      <circle cx="110" cy="52" r="17" fill="#ffac44" opacity=".22" />
      <circle cx="110" cy="52" r="11" fill="#ffbc61" />
      <text x="110" y="57" fill="#392614" fontSize="15" fontWeight="bold">
        ?
      </text>
      <rect
        x="8"
        y="38"
        width="75"
        height="28"
        rx="14"
        stroke="#8eaaff"
        fill="#203553"
      />
      <text x="45" y="56">
        Поездка
      </text>
      <HelpCircle x="243" y="62" size={17} color="#ffbc61" />
    </>
  );
}

export function PolesHintArt() {
  return (
    <>
      <circle
        cx="140"
        cy="56"
        r="50"
        stroke="#62769a"
        strokeDasharray="3 4"
        fill="none"
      />
      <path
        d="M43 56L103 35L176 77L237 56"
        stroke="#97a9c3"
        fill="none"
        strokeDasharray="3 3"
      />
      <path d="M43 56L103 35M176 77L237 56" stroke="#b9cbea" strokeWidth="2" />
      {['Дешевле', 'Быстрее'].map((label, i) => (
        <g key={label} transform={`translate(${i ? 237 : 43} 56)`}>
          <circle r="7" fill={i ? '#ffb575' : '#62dfbf'} />
          <circle
            r="13"
            fill="none"
            stroke={i ? '#ffb575' : '#62dfbf'}
            opacity=".6"
          />
          <text
            y={i ? -20 : 27}
            fill={i ? '#ffb575' : '#62dfbf'}
            fontWeight="bold"
          >
            {label}
          </text>
        </g>
      ))}
      <rect
        x="69"
        y="22"
        width="71"
        height="26"
        rx="13"
        stroke="#62dfbf"
        fill="#123638"
      />
      <TrainFront x="77" y="28" size={14} color="#62dfbf" />
      <text x="113" y="39">
        Поезд
      </text>
      <rect
        x="135"
        y="64"
        width="85"
        height="26"
        rx="13"
        stroke="#ffb575"
        fill="#3b3029"
      />
      <Plane x="142" y="70" size={14} color="#ffb575" />
      <text x="184" y="81">
        Самолёт
      </text>
    </>
  );
}
