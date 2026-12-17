// SPDX-License-Identifier: Apache-2.0
export function AqalHintArt() {
  return (
    <>
      <path d="M140 6V106M8 56H272" stroke="#7187af" strokeDasharray="3 4" />
      {[
        ['Я', 'Хочу к морю', '#d7a2ff'],
        ['ОНО', 'Билет 8 000 ₽', '#70cbff'],
        ['МЫ', 'А дети?', '#ffb575'],
        ['ОНИ', 'Правила въезда', '#65e9b7'],
      ].map(([label, text, color], i) => (
        <g
          key={label}
          transform={`translate(${i % 2 ? 207 : 73} ${i < 2 ? 30 : 82})`}
        >
          <rect
            x="-61"
            y="-21"
            width="122"
            height="42"
            rx="8"
            fill={color}
            fillOpacity={i === 2 ? 0.19 : 0.07}
            stroke={i === 2 ? color : 'none'}
            strokeDasharray="4 3"
          />
          <text y="-4" fontSize="10" fontWeight="700" fill={color}>
            {label}
          </text>
          <text y="12">{text}</text>
        </g>
      ))}
    </>
  );
}
