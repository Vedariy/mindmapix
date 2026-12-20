// SPDX-License-Identifier: MIT
import { horizonZone } from './horizonZone';
export const maxNotes = 500;
export const duration = 32000;
export const countAt = (progress: number) => Math.round(5 * (1 + 9 * progress) ** 2);
export const progressAt = (count: number) => (Math.sqrt(count / 5) - 1) / 9;

const first = [
  'Море перед рассветом',
  'Зачем саду тишина?',
  'Ритм дыхания',
  'Собрать камни',
  'Цвет зимнего света',
];
const prompts = [
  'Нарисовать',
  'Записать',
  'Вспомнить',
  'Увидеть заново',
  'Сфотографировать',
  'Попробовать описать',
  'Показать друзьям',
  'Рассмотреть',
  'Представить',
  'Зарисовать по памяти',
];
const subjects = [
  'первую волну',
  'отражения в окнах',
  'лунную дорожку',
  'облака над бухтой',
  'камни на дне',
  'линию горизонта',
  'следы на песке',
  'силуэт маяка',
  'остров в тумане',
  'морские травы',
  'свет в мастерской',
  'сухие листья',
  'первый снег',
  'тени на стене',
  'цвет неба после дождя',
  'дорожку к дому',
  'новую клумбу',
  'сад через десять лет',
  'ветви старой яблони',
  'капли росы',
  'след самолёта',
  'город с высоты',
  'мост через реку',
  'старый трамвай',
  'утренний рынок',
  'окно детства',
  'пустую сцену',
  'руки музыканта',
  'афишу концерта',
  'пластинку на столе',
  'карту путешествия',
  'ветер в парусах',
  'созвездия над лесом',
  'ладони отца',
  'забытую тропу',
  'поворот реки',
  'самую тихую улицу',
  'форму паузы',
  'траекторию полёта',
  'тайную дверь',
  'мозаичный пол',
  'письмо из будущего',
  'туман над полем',
  'раннее утро',
  'свет под водой',
  'закат на крыше',
  'тень от чашки',
  'путь до школы',
  'шумный двор',
  'страницу дневника',
];
export function phrase(i: number) {
  const n = (i * 137) % maxNotes;
  return first[i] ?? prompts[n % prompts.length] + ' ' + subjects[Math.floor(n / prompts.length)];
}

export type Stone = {
  x: number;
  y: number;
  angle: number;
  weight: number;
  color: string;
  phase: number;
};
const colors = ['#8edacc', '#95cbd7', '#afbbe7', '#9ed5e4', '#b7b3df', '#e8cfa8', '#7cc3c8'];

// The sample vocabulary is curated by subject. Both views share the same IDs.
const topics = [
  [0, 2, 0, 0, 1, 0, 1, 1, 1, 1],
  [2, 2, 2, 2, 2, 3, 3, 3, 3, 3],
  [4, 4, 4, 4, 4, 5, 5, 5, 5, 5],
  [6, 6, 6, 9, 6, 6, 4, 5, 6, 7],
  [7, 7, 8, 8, 8, 8, 9, 9, 9, 9],
].flat();
const bays = [
  [-1.82, 0.87, 0.31],
  [-1.15, 0.86, 0.35],
  [2.62, 0.84, 0.29],
  [-0.48, 0.94, 0.27],
  [0.13, 0.82, 0.24],
  [0.87, 0.88, 0.32],
  [1.48, 0.95, 0.3],
  [2.05, 0.84, 0.26],
  [3.22, 0.9, 0.21],
  [3.84, 0.84, 0.27],
];
export function topic(i: number) {
  return [0, 3, 5, 7, 2][i] ?? topics[Math.floor(((i * 137) % maxNotes) / 10)];
}
const palette = [
  '#91d9df',
  '#86c6ca',
  '#cab6df',
  '#a9dcbd',
  '#a5b8e6',
  '#e1bf97',
  '#9ac0ea',
  '#9fddd3',
  '#b6b2e9',
  '#efbda6',
];

// Progressive best-candidate sampling. The first n positions are independent of n.
export function shorePoints(width: number, height: number, organic = false): Stone[] {
  let seed = 871;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const rx = Math.max(1, width / 2 - Math.min(68, width * 0.09));
  const ry = Math.max(1, height / 2 - Math.min(40, height * 0.06));
  const zone = horizonZone(width, height + 66);
  const points: Stone[] = [];
  const curve = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), 0.61);
  for (let i = 0; i < maxNotes; i++) {
    const group = topic(i);
    const [angle, depth, spread] = bays[group];
    let x = 0,
      y = 0,
      best = -1;
    for (let j = 0; j < 42; j++) {
      let a = i < 5 && j === 0 ? [-1.76, -0.39, 0.83, 2.14, 3.26][i] : random() * Math.PI * 2;
      let r = i < 5 && j === 0 ? 0.88 : 0.73 + random() * 0.27;
      if (organic && j < 36) {
        // Samples near the middle of a bay are more likely than its fringes.
        const u = random() + random() - 1;
        a = angle + spread * u;
        r = Math.max(
          0.68,
          Math.min(1, depth + 0.19 * (random() + random() - 1) + 0.055 * Math.sin(8 * u + angle)),
        );
        if (i < 5 && j === 0) {
          a = angle;
          r = depth;
        }
      } else if (organic && best >= 0) break;
      const px = width / 2 + rx * curve(Math.cos(a)) * r;
      const py = height / 2 + ry * curve(Math.sin(a)) * r;
      const clear = Math.min(126, Math.max(64, width * 0.105), height * 0.24);
      if (Math.hypot(px - zone.x, py + 54 - zone.y) < clear) continue;
      let d = Infinity;
      for (const q of points) {
        d = Math.min(d, (px - q.x) ** 2 + ((py - q.y) * 1.48) ** 2);
        if (d < best) break;
      }
      if (organic) d *= 0.42 + 0.58 * Math.exp(-4 * ((a - angle) / spread) ** 2);
      if (d > best) {
        best = d;
        x = px;
        y = py;
        if (i < 5 && j === 0) break;
      }
    }
    points.push({
      x,
      y,
      angle: (random() - 0.5) * 1.2,
      weight: organic ? 0.45 + 0.82 * random() ** 2 : 0.67 + 0.36 * random(),
      color: organic ? palette[group] : colors[Math.floor(random() * colors.length)],
      phase: random() * 24,
    });
  }
  return points;
}
