// SPDX-License-Identifier: Apache-2.0

import { computeBoxDimensions, estimateTextWidth } from '../../core/geometry/textLayout';
import {
  createCentralNode,
  createChildNode,
  createEmptyMapDocument,
  createId,
} from '../../core/model/document';
import { CLEAN_V4_PALETTE } from '../../core/model/palettes';
import type { AttachedFile, MapDocument, MindNode, NodeKind, Relationship } from '../../core/model/types';

const RAW_METHODOLOGY_DOCS = import.meta.glob('../../../docs/methodologies/**/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function resolveMethodologyMarkdown(relPath: string): string | undefined {
  const suffix = `/docs/methodologies/${relPath}`;
  for (const [k, content] of Object.entries(RAW_METHODOLOGY_DOCS)) {
    if (k.endsWith(suffix) || k.endsWith(relPath)) {
      return content;
    }
  }
  return undefined;
}

interface TemplateNodeSpec {
  key?: string;
  text: string;
  kind?: Exclude<NodeKind, 'central'>;
  bold?: boolean;
  notesHtml?: string;
  methodologyFiles?: string[];
  children?: TemplateNodeSpec[];
}

interface QuadrantSpec extends TemplateNodeSpec {
  key: 'ur' | 'lr' | 'll' | 'ul';
  color: string;
  side: 1 | -1;
  verticalSlot: 'top' | 'bottom';
}

function note(summary: string, details?: string): string {
  const parts = [`<p><strong>${summary}</strong></p>`];
  if (details) {
    parts.push(`<p>${details}</p>`);
  }
  return parts.join('');
}

const CENTER_NOTES_HTML = [
  '<p><strong>Единая интегральная карта способов мышления (AQAL 2.0)</strong></p>',
  '<p>Фундамент Кена Уилбера (<em>All Quadrants, All Levels, All Lines, All States, All Types</em>) объединяет 60+ методик мышления в целостную навигационную систему. К каждому узлу методологии прикреплён подробный Markdown-практикум (<code>📎</code>).</p>',
  '<ul>',
  '<li><strong>AQAL-дирижёр:</strong> проверяет, не застрял ли ум только в одном квадранте (например, чинит логику/процессы, игнорируя культуру или внутреннее состояние).</li>',
  '<li><strong>Cynefin-маршрутизатор:</strong> определяет природу среды (Явная / Запутанная / Сложная / Хаотичная) до выбора инструмента.</li>',
  '<li><strong>Кентавр-мышление (Человек + ИИ):</strong> позволяет одному человеку в реальном времени прогонять задачу через все 4 квадранта (ИИ как Red Team, морфологический ящик, фасилитатор мини-Event Storming и зеркало рефлексии).</li>',
  '</ul>',
].join('');

const NAVIGATOR_NOTES_HTML = [
  '<p><strong>Операционный навигатор AQAL 2.0</strong></p>',
  '<p>Сопроводительная карта (MultiMap): сквозные оси полного AQAL (Линии и Типы), таблица выбора связки методов по Cynefin и 5-шаговый Кентавр-прогон задачи.</p>',
].join('');

// Порядок [UR, LR, LL, UL] синхронизирован с Radial Map 360° (старт от 12 часов по часовой стрелке):
// UR -> верх-право, LR -> низ-право, LL -> низ-лево, UL -> верх-лево.
const AQAL_QUADRANTS: QuadrantSpec[] = [
  {
    key: 'ur',
    text: '2. UR «ОНО» · Логика и Алгоритмы',
    color: '#0088ce',
    side: 1,
    verticalSlot: 'top',
    bold: true,
    notesHtml: note(
      'Верхне-правый квадрант (Внешнее Индивидуальное: «ОНО» — Мозг, Логика, Алгоритмы)',
      'Фокус: объективные когнитивные операции, строгая декомпозиция, вероятностный расчёт, защита от искажений мозга и причинное моделирование.',
    ),
    children: [
      {
        text: 'Инструментальный (Алгоритмы)',
        bold: true,
        notesHtml: note('Базовый уровень UR', 'Структурирование пространства задачи и управляемый перебор решений.'),
        children: [
          {
            text: '6 шляп и Метод Диснея',
            methodologyFiles: ['02-ur-logic/01-six-hats-disney-method.md'],
            notesHtml: note(
              'Э. де Боно / Метод Уолта Диснея',
              'Последовательное разделение когнитивных режимов (факты, генерация, критика, реализация), чтобы они не подавляли друг друга.',
            ),
          },
          {
            text: 'SCAMPER и Фокальные объекты',
            methodologyFiles: ['02-ur-logic/02-scamper-focal-objects.md'],
            notesHtml: note(
              'Комбинаторный поиск идей',
              'Системный перебор трансформаций и перенос признаков случайных объектов на решаемую задачу.',
            ),
          },
          {
            text: 'Мышление первыми принципами',
            methodologyFiles: ['02-ur-logic/03-first-principles.md'],
            notesHtml: note(
              'First Principles Thinking',
              'Деконструкция задачи до фундаментальных физических, экономических или логических аксиом и сборка решения заново.',
            ),
          },
          {
            text: 'Пирамида Минто (MECE) и Issue Trees',
            methodologyFiles: ['02-ur-logic/04-minto-mece-issue-trees.md'],
            notesHtml: note(
              'Б. Минто — строгая декомпозиция',
              'Разбиение проблемы на взаимоисключающие и совместно исчерпывающие ветки без пересечений и слепых пятен.',
            ),
          },
          {
            text: 'Структурные аналогии',
            methodologyFiles: ['02-ur-logic/05-structural-analogies.md'],
            notesHtml: note(
              'Аналогическое мышление (Д. Гентнер — Structural Mapping)',
              'Перенос глубинной структуры отношений из зрелой предметной области в новую (а не поверхностного сходства).',
            ),
          },
          {
            text: 'Вычислительное мышление',
            methodologyFiles: ['02-ur-logic/06-computational-thinking.md'],
            notesHtml: note(
              'Computational Thinking (Дж. Уинг)',
              'Декомпозиция, распознавание паттернов, абстракция и формализация решения в воспроизводимый алгоритм.',
            ),
          },
        ],
      },
      {
        text: 'Аналитический (Дебайесинг)',
        bold: true,
        notesHtml: note('Средний уровень UR', 'Борьба с когнитивными искажениями и принятие решений в неопределённости.'),
        children: [
          {
            key: 'ur-bayes',
            text: 'Байес и Суперпрогнозирование',
            methodologyFiles: ['02-ur-logic/07-bayesian-superforecasting.md'],
            notesHtml: note(
              'Байесовское обновление и калибровка (Ф. Тетлок)',
              'Динамический пересчёт вероятностей по мере поступления новых данных и измерение точности собственных прогнозов.',
            ),
          },
          {
            text: 'Инверсия и Pre-mortem',
            methodologyFiles: ['02-ur-logic/08-inversion-premortem.md'],
            notesHtml: note(
              'К. Якоби / Ч. Мангер / Г. Клейн',
              'Мышление от обратного: проектирование гарантированного провала ещё до старта ради его предотвращения.',
            ),
          },
          {
            text: 'ACH и Red Teaming',
            methodologyFiles: ['02-ur-logic/09-ach-red-teaming.md'],
            notesHtml: note(
              'Анализ конкурирующих гипотез и «Красная команда»',
              'Разведывательные техники намеренной фальсификации любимой гипотезы и поиска уязвимостей в собственном плане.',
            ),
          },
          {
            text: 'Оценки Ферми и Чувствительность',
            methodologyFiles: ['02-ur-logic/10-fermi-sensitivity-analysis.md'],
            notesHtml: note(
              'Fermi Estimation & Sensitivity Analysis',
              'Быстрая проверка порядков величин на неполных данных и поиск 1–2 параметров, реально определяющих результат.',
            ),
          },
          {
            text: 'EV, Теория решений и Опционы',
            methodologyFiles: ['02-ur-logic/11-expected-value-decision-theory-real-options.md'],
            notesHtml: note(
              'Ожидаемая ценность и Реальные опционы',
              'Оценка асимметрии «риск / выигрыш», цены ошибки и обратимости решений (двери одного и двух направлений).',
            ),
          },
        ],
      },
      {
        text: 'Мета-уровень (Причинность)',
        bold: true,
        notesHtml: note('Мета-уровень UR', 'Сложная причинность, научная эпистемология и стратегическое моделирование.'),
        children: [
          {
            text: 'Абдуктивное мышление (Пирс)',
            methodologyFiles: ['02-ur-logic/12-abductive-thinking.md'],
            notesHtml: note(
              'Ч. С. Пирс — логика наилучшего объяснения',
              'Выдвижение смелой научной догадки, наилучшим образом объясняющей неполный набор улик.',
            ),
          },
          {
            text: 'Контрфактическое и Графы (Перл)',
            methodologyFiles: ['02-ur-logic/13-counterfactual-causal-graphs.md'],
            notesHtml: note(
              'Джуда Перл — лестница причинности',
              'Построение строгих причинно-следственных графов: различение корреляции, интервенции и контрфактуала («что было бы без X?»).',
            ),
          },
          {
            text: 'Квантовоподобное мышление',
            methodologyFiles: ['02-ur-logic/14-quantum-like-cognition.md'],
            notesHtml: note(
              'Дж. Бузмайер (Quantum Cognition)',
              'Моделирование выбора через суперпозицию, где предпочтение не хранится готовым, а рождается в момент измерения/вопроса.',
            ),
          },
          {
            text: 'Критический рационализм (Поппер)',
            methodologyFiles: ['02-ur-logic/15-critical-rationalism-falsifiability.md'],
            notesHtml: note(
              'К. Поппер / Д. Дойч — фальсифицируемость',
              'Поиск «хороших объяснений», которые трудно варьировать без разрушения, и постановка опровергающих экспериментов.',
            ),
          },
          {
            key: 'ur-game-theory',
            text: 'Теория игр и Механизм-дизайн',
            methodologyFiles: ['02-ur-logic/16-game-theory-mechanism-design.md'],
            notesHtml: note(
              'Дж. фон Нейман / Дж. Нэш / Л. Гурвиц',
              'Моделирование стратегического поведения рациональных агентов и проектирование правил игры (мостик к LR).',
            ),
          },
        ],
      },
    ],
  },
  {
    key: 'lr',
    text: '3. LR «ОНИ» · Системы и Эволюция',
    color: '#00af3f',
    side: 1,
    verticalSlot: 'bottom',
    bold: true,
    notesHtml: note(
      'Нижне-правый квадрант (Внешнее Коллективное: «ОНИ» — Системы, Архитектура, Среда)',
      'Фокус: сложные технические и социальные сети, обратные связи, противоречия в системах, границы доменов и эволюция больших структур.',
    ),
    children: [
      {
        text: 'Инженерно-архитектурный',
        bold: true,
        notesHtml: note('Базовый уровень LR', 'Проектирование систем, разрешение противоречий и архитектура потоков.'),
        children: [
          {
            text: 'ТРИЗ и ИКР (Альтшуллер)',
            methodologyFiles: ['03-lr-systems/01-triz-ikr.md'],
            notesHtml: note(
              'Г. Альтшуллер — Теория решения изобретательских задач',
              'Разрешение системных и физических противоречий без компромиссов, движение к Идеальному Конечному Результату.',
            ),
          },
          {
            text: 'Теория ограничений (TOC)',
            methodologyFiles: ['03-lr-systems/02-theory-of-constraints-toc.md'],
            notesHtml: note(
              'Э. Голдратт — TOC и Мыслительные процессы',
              'Поиск единственного «узкого горлышка» системы + логические деревья (Дерево текущей реальности, Грозовая туча).',
            ),
          },
          {
            text: 'Морфологический анализ (Цвикки)',
            methodologyFiles: ['03-lr-systems/03-morphological-analysis.md'],
            notesHtml: note(
              'Ф. Цвикки — морфологический ящик',
              'Многомерная матрица всех возможных комбинаций параметров системы для обнаружения неочевидных конфигураций.',
            ),
          },
          {
            key: 'lr-ddd',
            text: 'DDD и Контекстное картирование',
            methodologyFiles: ['03-lr-systems/04-ddd-context-mapping.md'],
            notesHtml: note(
              'Э. Эванс — Domain-Driven Design',
              'Декомпозиция сложной предметной области на ограниченные контексты (Bounded Contexts), агрегаты и явные контракты.',
            ),
          },
          {
            text: 'VSM, Закон Конвея и Team Topologies',
            methodologyFiles: ['03-lr-systems/05-vsm-conway-team-topologies.md'],
            notesHtml: note(
              'Архитектура потоков ценности и команд',
              'Картирование сквозного потока создания ценности и синхронизация структуры системы со структурой команд.',
            ),
          },
        ],
      },
      {
        text: 'Динамический и стратегический',
        bold: true,
        notesHtml: note('Средний уровень LR', 'Работа со сложностью, временем, ландшафтом и неопределённостью.'),
        children: [
          {
            key: 'lr-systems',
            text: 'Системное мышление и CLD',
            methodologyFiles: ['03-lr-systems/06-systems-thinking-cld-meadows.md'],
            notesHtml: note(
              'Д. Медоуз + Мышление 2–3 порядка',
              'Диаграммы причинных петель (CLD), задержки, отложенные последствия и 12 точек воздействия (Leverage Points).',
            ),
          },
          {
            text: 'Цикл OODA (Бойд)',
            methodologyFiles: ['03-lr-systems/07-ooda-loop.md'],
            notesHtml: note(
              'Дж. Бойд — Observe, Orient, Decide, Act',
              'Сверхбыстрая адаптация системы через непрерывную пересборку ментальной модели в фазе «Ориентация».',
            ),
          },
          {
            text: 'Антихрупкость (Талеб)',
            methodologyFiles: ['03-lr-systems/08-antifragility.md'],
            notesHtml: note(
              'Н. Талеб — выигрыш от волатильности',
              'Проектирование систем, усиливающихся от стресса и хаоса (стратегия штанги, асимметричные ставки, локализация сбоев).',
            ),
          },
          {
            text: 'Карты Уордли (Wardley Mapping)',
            methodologyFiles: ['03-lr-systems/09-wardley-mapping.md'],
            notesHtml: note(
              'С. Уордли — эволюция ландшафта',
              'Картирование цепочки ценности по оси эволюции (Генезис → Кастом → Продукт → Коммодити) для стратегического позиционирования.',
            ),
          },
          {
            text: 'Фреймворк Cynefin (Сноуден)',
            methodologyFiles: ['03-lr-systems/10-cynefin-framework.md'],
            notesHtml: note(
              'Д. Сноуден — типология сред',
              'Диагностика среды (Явная / Запутанная / Сложная / Хаотичная / Неопределённая) для выбора адекватного класса мышления.',
            ),
          },
          {
            text: 'Сценарии и Бэккастинг',
            methodologyFiles: ['03-lr-systems/11-scenario-planning-backcasting.md'],
            notesHtml: note(
              'П. Вак / П. Шварц + Backcasting',
              'Проектирование ветвящихся будущих миров на критических неопределённостях и обратное планирование от цели.',
            ),
          },
          {
            text: 'Агентное моделирование',
            methodologyFiles: ['03-lr-systems/12-agent-based-modeling-emergence.md'],
            notesHtml: note(
              'Эмерджентность и сложные адаптивные системы (Санта-Фе)',
              'Понимание макроповедения системы из простых локальных правил взаимодействия автономных агентов.',
            ),
          },
        ],
      },
      {
        text: 'Метасистемный и эволюционный',
        bold: true,
        notesHtml: note('Мета-уровень LR', 'Эволюция самих систем, экологический контур и позиция наблюдателя.'),
        children: [
          {
            text: 'Метасистемное и Трансспекция',
            methodologyFiles: ['03-lr-systems/13-metasystemic-transspective.md'],
            notesHtml: note(
              'Видение эволюции самих систем',
              'Способность удерживать одновременно прошлое, настоящее и будущее, а также позиции «внутри» и «снаружи» системы.',
            ),
          },
          {
            text: 'Экологическое и Регенеративное',
            methodologyFiles: ['03-lr-systems/14-ecological-biomimetic-regenerative.md'],
            notesHtml: note(
              'Г. Бейтсон / Биомиметика / К. Сэнфорд',
              'Восприятие разума и среды как единого контура; переход от «меньше вреда» к воспроизводству жизнеспособности среды.',
            ),
          },
          {
            key: 'lr-rhizome',
            text: 'Ризоматическое мышление (Делёз)',
            methodologyFiles: ['03-lr-systems/15-rhizomatic-thinking.md'],
            notesHtml: note(
              'Ж. Делёз и Ф. Гваттари',
              'Отказ от жёсткой древовидной иерархии в пользу нелинейных, децентрализованных сетей множественных связей.',
            ),
          },
          {
            text: 'Кибернетика второго порядка',
            methodologyFiles: ['03-lr-systems/16-second-order-cybernetics.md'],
            notesHtml: note(
              'Х. фон Фёрстер',
              'Включение самого наблюдателя и проектировщика внутрь контура системы, которую он изучает и изменяет.',
            ),
          },
        ],
      },
    ],
  },
  {
    key: 'll',
    text: '4. LL «МЫ» · Культура и Диалог',
    color: '#ff6e00',
    side: -1,
    verticalSlot: 'bottom',
    bold: true,
    notesHtml: note(
      'Нижне-левый квадрант (Внутреннее Коллективное: «МЫ» — Культура, Смыслы, Совместное моделирование)',
      'Фокус: интерсубъективность, общий язык, выравнивание ментальных моделей, ценностные парадигмы и порождение коллективных смыслов.',
    ),
    children: [
      {
        text: 'Инструментальный (Эмпатия и Язык)',
        bold: true,
        notesHtml: note('Базовый уровень LL', 'Эмпатия, прикладная коммуникация и совместное моделирование предметной области.'),
        children: [
          {
            text: 'Дизайн-мышление и JTBD',
            methodologyFiles: ['04-ll-culture/01-design-thinking-jtbd.md'],
            notesHtml: note(
              'Design Thinking + Jobs To Be Done (К. Кристенсен / Б. Моэста)',
              'Решение задач через эмпатию к контексту пользователя и понимание глубинной «работы», на которую нанимается продукт.',
            ),
          },
          {
            text: 'Нарративное и Рефрейминг',
            methodologyFiles: ['04-ll-culture/02-narrative-thinking-reframing.md'],
            notesHtml: note(
              'Работа с общей историей и рамкой',
              'Изменение метафоры и коллективного нарратива, в котором группа воспринимает проблему и собственные возможности.',
            ),
          },
          {
            key: 'll-event-storming',
            text: 'Event Storming (Брандолини)',
            methodologyFiles: ['04-ll-culture/03-event-storming.md'],
            notesHtml: note(
              'А. Брандолини — совместное доменное моделирование (мост LL ↔ LR)',
              'Визуальное исследование сложной предметной области на единой временной шкале: доменные события, команды, акторы, политики и «горячие точки» конфликтов/неясности. Быстро синхронизирует ментальные модели бизнеса и инженерии.',
            ),
          },
          {
            text: 'Impact, Story и Example Mapping',
            methodologyFiles: ['04-ll-culture/04-impact-story-example-mapping.md'],
            notesHtml: note(
              'Г. Аджич / Дж. Паттон — выравнивание команды',
              'Совместное связывание бизнес-целей, акторов, поведения, пользовательского пути и конкретных проверяемых примеров.',
            ),
          },
          {
            text: 'Steelmanning и NVC (Розенберг)',
            methodologyFiles: ['04-ll-culture/05-steelmanning-nvc.md'],
            notesHtml: note(
              'Принцип великодушия + Ненасильственное общение',
              'Усиление аргумента оппонента до его лучшей версии и разделение фактов, чувств, потребностей и конкретных просьб.',
            ),
          },
          {
            text: 'Liberating Structures и Социократия',
            methodologyFiles: ['04-ll-culture/06-liberating-structures-sociocracy.md'],
            notesHtml: note(
              'Фасилитационные микроструктуры и принцип согласия (Consent)',
              'Вовлечение всех голосов группы и переход от «все согласны» к «нет критических возражений — безопасно попробовать».',
            ),
          },
        ],
      },
      {
        text: 'Парадигмальный (Уровни и Культура)',
        bold: true,
        notesHtml: note('Средний уровень LL (Levels)', 'Ценностные картины мира, стадии развития взрослых и культурные коды.'),
        children: [
          {
            text: 'Спиральная динамика',
            methodologyFiles: ['04-ll-culture/07-spiral-dynamics.md'],
            notesHtml: note(
              'К. Грейвз / Д. Бек и К. Кован',
              'Понимание ценностных систем (мемов), из которых говорят люди, и перевод смыслов между уровнями без обесценивания.',
            ),
          },
          {
            text: 'Развитие взрослых (Киган)',
            methodologyFiles: ['04-ll-culture/08-adult-development-kegan.md'],
            notesHtml: note(
              'Р. Киган / С. Кук-Гройтер',
              'Стадии конструирования смысла: социализированный → самоавторский → самотрансформирующийся разум.',
            ),
          },
          {
            text: 'Герменевтика и Этнография',
            methodologyFiles: ['04-ll-culture/09-hermeneutics-ethnography.md'],
            notesHtml: note(
              'Х.-Г. Гадамер + Антропологический взгляд',
              '«Слияние горизонтов» понимания, чтение скрытых культурных кодов, ритуалов и неписаных правил сообщества.',
            ),
          },
          {
            text: 'Культурное картирование',
            methodologyFiles: ['04-ll-culture/10-cultural-mapping-schein-meyer.md'],
            notesHtml: note(
              'Э. Шейн / Э. Мейер / Г. Хофстеде',
              'Диагностика слоёв культуры (артефакты → декларируемые ценности → базовые неосознанные допущения) и кросс-культурных осей.',
            ),
          },
        ],
      },
      {
        text: 'Мета-уровень (Коллективный инсайт)',
        bold: true,
        notesHtml: note('Мета-уровень LL', 'Коллективное присутствие, общий поток смыслов и порождение нового.'),
        children: [
          {
            key: 'll-bohm',
            text: 'Диалог Бома',
            methodologyFiles: ['04-ll-culture/11-bohm-dialogue.md'],
            notesHtml: note(
              'Дэвид Бом — подвешивание убеждений',
              'Коллективное «подвешивание» допущений и статусов для выхода на уровень общего потока смыслов.',
            ),
          },
          {
            text: 'Теория U (Отто Шармер)',
            methodologyFiles: ['04-ll-culture/12-theory-u.md'],
            notesHtml: note(
              'Presencing — коллективное присутствие',
              'Отпускание прошлых шаблонов и считывание будущего, которое готово проявиться через группу.',
            ),
          },
          {
            text: 'Генеративное мышление (Чейт)',
            methodologyFiles: ['04-ll-culture/13-generative-thinking.md'],
            notesHtml: note(
              'Ричард Чейт',
              'Выход за пределы операционного решения проблем к переосмыслению самой природы и миссии системы.',
            ),
          },
          {
            text: 'Коллективный интеллект (Пейдж)',
            methodologyFiles: ['04-ll-culture/14-collective-intelligence-deliberation.md'],
            notesHtml: note(
              'С. Пейдж / Дж. Фишкин — делиберативное мышление',
              'Использование когнитивного разнообразия и протоколов обсуждения так, чтобы группа превосходила любого отдельного эксперта.',
            ),
          },
          {
            text: 'Метамодернистский синтез',
            methodologyFiles: ['04-ll-culture/15-metamodern-oscillation.md'],
            notesHtml: note(
              'Осцилляция между иронией и искренностью',
              'Способность группы удерживать одновременно критическую деконструкцию и искреннюю вовлечённость в созидание смысла.',
            ),
          },
        ],
      },
    ],
  },
  {
    key: 'ul',
    text: '1. UL «Я» · Сознание и Восприятие',
    color: '#6e2585',
    side: -1,
    verticalSlot: 'top',
    bold: true,
    notesHtml: note(
      'Верхне-левый квадрант (Внутреннее Индивидуальное: «Я» и Сознание)',
      'Фокус: работа с собственным восприятием, интуицией, состояниями ума, «Тенью» и выходом за рамки привычного бинарного «эго-мышления».',
    ),
    children: [
      {
        text: 'Инструментальный (Фокус)',
        bold: true,
        notesHtml: note('Базовый уровень UL', 'Управление вниманием, языковыми фильтрами и экстернализацией ассоциаций.'),
        children: [
          {
            text: 'Латеральное и Случайный стимул',
            methodologyFiles: ['01-ul-consciousness/01-lateral-thinking-random-stimulus.md'],
            notesHtml: note(
              'Эдвард де Боно',
              'Намеренный сдвиг точки сборки, разрушающий привычные нейронные колеи и шаблонные траектории поиска.',
            ),
          },
          {
            key: 'ul-mindmap',
            text: 'Карты ума и Zettelkasten',
            methodologyFiles: ['01-ul-consciousness/02-mind-maps-zettelkasten.md'],
            notesHtml: note(
              'Т. Бьюзен / Н. Луман / Э. Матущак (Evergreen Notes)',
              'Радиантное мышление и экстернализация ассоциативных связей в живую персональную сеть знаний.',
            ),
          },
          {
            text: 'E-Prime и Общая семантика',
            methodologyFiles: ['01-ul-consciousness/03-e-prime-general-semantics.md'],
            notesHtml: note(
              'Д. Бурланд-мл. (на базе А. Коржибски)',
              'Очистка внутреннего диалога от жёстких ярлыков отождествления («карта — не территория», отказ от глагола «быть»).',
            ),
          },
          {
            text: 'Техника Фейнмана и Метапознание',
            methodologyFiles: ['01-ul-consciousness/04-feynman-technique-metacognition.md'],
            notesHtml: note(
              'Р. Фейнман / Metacognition',
              'Проверка понимания через предельно простое объяснение без жаргона и осознанное наблюдение за ходом собственной мысли.',
            ),
          },
          {
            text: 'Визуальное мышление (Скетчинг)',
            methodologyFiles: ['01-ul-consciousness/05-visual-thinking-sketchnoting.md'],
            notesHtml: note(
              'Р. Арнхейм / Д. Роэм',
              'Перекодирование сложных абстракций в пространственные образы и схемы, снимающее ограничения линейного текста.',
            ),
          },
        ],
      },
      {
        text: 'Глубинный (Состояния и Тень)',
        bold: true,
        notesHtml: note('Средний уровень UL (States & Shadow)', 'Переключение состояний сознания, телесный отклик и снятие внутренних защит.'),
        children: [
          {
            text: 'Потоковое и Диффузное мышление',
            methodologyFiles: ['01-ul-consciousness/06-flow-and-diffuse-thinking.md'],
            notesHtml: note(
              'М. Чиксентмихайи / Б. Оакли',
              'Осознанное переключение режимов сознания между жёстким аналитическим фокусом и фоновым инкубационным синтезом.',
            ),
          },
          {
            text: 'Фокусирование и Энактивизм',
            methodologyFiles: ['01-ul-consciousness/07-focusing-and-enactivism.md'],
            notesHtml: note(
              'Ю. Джендлин / Ф. Варела',
              'Опора на телесное предвербальное знание (felt sense) и познание через непосредственное действие в среде.',
            ),
          },
          {
            key: 'ul-shadow',
            text: 'Работа с Тенью (3-2-1, IFS)',
            methodologyFiles: ['01-ul-consciousness/08-shadow-work-321-ifs-ladder.md'],
            notesHtml: note(
              'К. Уилбер (3-2-1) / Р. Шварц (IFS) / К. Арджирис («Лестница умозаключений»)',
              'Выявление личных эмоциональных проекций, защитных реакций и скрытых допущений — внутренний аналог дебайесинга из UR.',
            ),
          },
          {
            text: 'Эпохе́ (Гуссерль) и Осознанность',
            methodologyFiles: ['01-ul-consciousness/09-phenomenological-epoche-mindfulness.md'],
            notesHtml: note(
              'Феноменологическая редукция и Mindfulness',
              'Временное «вынесение за скобки» готовых интерпретаций и оценок, чтобы увидеть сырые данные переживания.',
            ),
          },
        ],
      },
      {
        text: 'Мета-уровень (За пределы логики)',
        bold: true,
        notesHtml: note('Мета-уровень UL', 'Выход за пределы бинарной логики «да / нет» в пространство парадокса и полярностей.'),
        children: [
          {
            text: 'Тетралемма и Дзэнские коаны',
            methodologyFiles: ['01-ul-consciousness/10-tetralemma-zen-koans.md'],
            notesHtml: note(
              'Чатушкотика Нагарджуны и коаны',
              'Выход за рамки дихотомии «да / нет» в четырёхзначное пространство: «да», «нет», «и да, и нет», «ни да, ни нет».',
            ),
          },
          {
            key: 'ul-dialectics',
            text: 'Диалектика (Гегель / Ласке)',
            methodologyFiles: ['01-ul-consciousness/11-dialectical-thinking.md'],
            notesHtml: note(
              'Г. Гегель / О. Ласке',
              'Способность удерживать в сознании два противоречащих тезиса и развивать их до рождения качественно нового синтеза.',
            ),
          },
          {
            text: 'Картирование полярностей',
            methodologyFiles: ['01-ul-consciousness/12-polarity-thinking.md'],
            notesHtml: note(
              'Б. Джонсон (Polarity Thinking)',
              'Различение решаемой проблемы и неустранимой полярности (свобода ↔ порядок, скорость ↔ качество), которой нужно управлять в динамике.',
            ),
          },
        ],
      },
    ],
  },
];

interface NavigatorBranchSpec extends TemplateNodeSpec {
  color: string;
  side: 1 | -1;
}

const NAVIGATOR_BRANCHES: NavigatorBranchSpec[] = [
  {
    text: 'Оси AQAL: Линии и Типы',
    color: '#2526a9',
    side: 1,
    bold: true,
    methodologyFiles: ['00-center/03-aqal-lines-and-types.md'],
    notesHtml: note(
      'Достраивающие оси полного AQAL',
      'Помимо Квадрантов, Уровней и Состояний, полная матрица учитывает Линии развития и Типы/полярности мышления.',
    ),
    children: [
      {
        text: '5 Линий развития',
        kind: 'box',
        notesHtml: note(
          'Через какой интеллект я сейчас думаю?',
          'Когнитивная (логика) · Межличностная (диалог) · Соматическая (тело) · Ценностно-этическая (последствия) · Визуально-эстетическая (ясность формы).',
        ),
      },
      {
        text: '3 Полярности типов',
        kind: 'box',
        notesHtml: note(
          'В каком режиме я сейчас работаю?',
          'Дивергентное ↔ Конвергентное · Визуально-пространственное ↔ Вербально-аналитическое · Интуитивное (Система 1) ↔ Аналитическое (Система 2).',
        ),
      },
    ],
  },
  {
    text: '5-шаговый Кентавр-прогон',
    color: '#c50084',
    side: 1,
    bold: true,
    methodologyFiles: ['00-center/02-centaur-thinking-protocol.md'],
    notesHtml: note(
      'Операционный протокол «Человек + ИИ»',
      'Последовательный прогон любой сложной задачи через все 4 квадранта и возврат в действие.',
    ),
    children: [
      {
        text: '1. Калибровка (UL + Cynefin)',
        notesHtml: note(
          'Шаг 1 — Состояние и тип среды',
          'Человек фиксирует предвзятость и тип ситуации; ИИ помогает отделить факты от интерпретаций (Лестница умозаключений / E-Prime).',
        ),
      },
      {
        text: '2. Контекст (LL · Event Storming)',
        notesHtml: note(
          'Шаг 2 — События, акторы и смыслы',
          'Мини-Event Storming / JTBD: события во времени, «горячие точки», конфликты картин мира (Спиральная динамика / Steelman).',
        ),
      },
      {
        text: '3. Атака (UR · Red Team / Bayes)',
        notesHtml: note(
          'Шаг 3 — Строгий разбор и дебайесинг',
          'ИИ строит MECE, Pre-mortem, оценки Ферми и причинные графы; человек отсекает лишнее и оценивает EV / опциональность.',
        ),
      },
      {
        text: '4. Сборка (LR · TOC / ТРИЗ / Wardley)',
        notesHtml: note(
          'Шаг 4 — Системная и стратегическая проверка',
          'Узкие горлышки (TOC), противоречия (ТРИЗ), границы (DDD), петли обратной связи и зрелость компонентов (Wardley Map).',
        ),
      },
      {
        text: '5. Интеграция и шаг (Центр → UL)',
        notesHtml: note(
          'Шаг 5 — Проверка и действие',
          'Проверка на телесный и ценностный отклик (felt sense / этика), фиксация первого обратимого шага (OODA) и критерия пересмотра.',
        ),
      },
    ],
  },
  {
    text: 'Маршрутизатор Cynefin × AQAL',
    color: '#d0103a',
    side: -1,
    bold: true,
    methodologyFiles: ['00-center/04-cynefin-aqal-router.md'],
    notesHtml: note(
      'Быстрый выбор связки методов по природе ситуации',
      'Определите домен Cynefin до того, как выбирать инструмент мышления.',
    ),
    children: [
      {
        text: 'Явная → MECE, First Principles',
        notesHtml: note('Clear (Явная среда)', 'Риск: переусложнение. Связка: UR MECE, чеклисты, First Principles.'),
      },
      {
        text: 'Запутанная → Байес, ТРИЗ, DDD, Wardley',
        notesHtml: note(
          'Complicated (Запутанная / экспертная среда)',
          'Риск: слепое пятно эксперта. Связка: UR Байес, ACH, Ферми + LR ТРИЗ, TOC, DDD, Wardley.',
        ),
      },
      {
        text: 'Сложная → Event Storming, Теория U, Зонды',
        notesHtml: note(
          'Complex (Сложная адаптивная среда)',
          'Риск: иллюзия контроля и ложная точность. Связка: LL Event Storming, Диалог Бома, Теория U + LR CLD и безопасные эксперименты.',
        ),
      },
      {
        text: 'Хаотичная → Саморегуляция + OODA',
        notesHtml: note(
          'Chaotic (Кризис)',
          'Риск: паралич анализа. Связка: UL саморегуляция + LR OODA и Антихрупкость — сначала стабилизация, потом разбор.',
        ),
      },
      {
        text: 'Тупик → 3-2-1, Тетралемма, Полярности, NVC',
        notesHtml: note(
          'Парадокс или ценностный конфликт',
          'Риск: борьба не с тем слоем. Связка: UL 3-2-1, Тетралемма, Полярности + LL NVC, Steelman, Спиральная динамика.',
        ),
      },
    ],
  },
];

function attachMethodologyFilesToNode(
  doc: MapDocument,
  assetBlobs: Record<string, Uint8Array>,
  assetIdByRelPath: Map<string, string>,
  node: MindNode,
  relPaths: string[] | undefined,
): void {
  if (!relPaths || relPaths.length === 0) return;
  const encoder = new TextEncoder();
  const attached: AttachedFile[] = [...(node.attachments.attachedFiles ?? [])];

  for (const relPath of relPaths) {
    const markdown = resolveMethodologyMarkdown(relPath);
    if (!markdown) continue;

    const fileName = relPath.split('/').pop() ?? relPath;
    const mimeType = 'text/markdown;charset=utf-8';
    let assetId = assetIdByRelPath.get(relPath);

    if (!assetId) {
      assetId = createId();
      const bytes = encoder.encode(markdown);
      assetIdByRelPath.set(relPath, assetId);
      assetBlobs[assetId] = bytes;
      doc.assets[assetId] = {
        id: assetId,
        mimeType,
        byteSize: bytes.byteLength,
        originalName: fileName,
      };
    }

    const byteSize = doc.assets[assetId]!.byteSize;
    attached.push({
      id: createId(),
      assetId,
      name: fileName,
      mimeType,
      byteSize,
    });
  }

  if (attached.length > 0) {
    node.attachments.attachedFiles = attached;
  }
}

function nodeOwnHeight(node: MindNode): number {
  if (node.kind === 'box') {
    return computeBoxDimensions(node).height + 14;
  }
  return Math.max(38, node.style.fontSize * 2.0);
}

function subtreeHeight(doc: MapDocument, nodeId: string, gap: number): number {
  const node = doc.nodes[nodeId];
  if (!node) return 40;
  const own = nodeOwnHeight(node);
  if (node.collapsed || node.childrenIds.length === 0) {
    return own;
  }
  const childGap = Math.max(14, gap - 4);
  let sum = 0;
  for (let i = 0; i < node.childrenIds.length; i++) {
    sum += subtreeHeight(doc, node.childrenIds[i]!, childGap);
    if (i > 0) sum += gap;
  }
  return Math.max(own, sum);
}

function horizontalSpan(node: MindNode, depth: number): number {
  if (node.kind === 'box') {
    const dims = computeBoxDimensions(node);
    return (depth === 1 ? 155 : 92) + dims.width * 0.5;
  }
  const textW = estimateTextWidth(
    node.text,
    node.style.fontSize,
    node.style.fontFamily,
    node.style.bold,
    node.style.italic,
  );
  const pad = depth === 1 ? 86 : depth === 2 ? 56 : 42;
  const minSpan = depth === 1 ? 210 : depth === 2 ? 168 : 138;
  return Math.max(minSpan, textW + pad);
}

function layoutTreeBranch(
  doc: MapDocument,
  nodeId: string,
  anchorX: number,
  centerY: number,
  direction: 1 | -1,
  depth: number,
  gap: number,
): void {
  const node = doc.nodes[nodeId];
  if (!node) return;

  const span = horizontalSpan(node, depth);
  let outboundX = anchorX + direction * span;

  if (node.kind === 'box') {
    const dims = computeBoxDimensions(node);
    const lead = depth === 1 ? 148 : 88;
    const boxCenterX = anchorX + direction * (lead + dims.width / 2);
    node.geometry.x = boxCenterX;
    node.geometry.y = centerY;
    node.geometry.width = dims.width;
    node.geometry.height = dims.height;
    outboundX = boxCenterX + direction * (dims.width / 2);
  } else {
    node.geometry.x = anchorX + direction * span;
    node.geometry.y = centerY;
    outboundX = node.geometry.x;
  }

  if (node.collapsed || node.childrenIds.length === 0) return;

  const nextGap = Math.max(14, gap - 4);
  const childHeights = node.childrenIds.map((cid) => subtreeHeight(doc, cid, nextGap));
  const totalH =
    childHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, node.childrenIds.length - 1) * gap;

  let cursorY = centerY - totalH / 2;
  for (let i = 0; i < node.childrenIds.length; i++) {
    const cid = node.childrenIds[i]!;
    const h = childHeights[i]!;
    layoutTreeBranch(doc, cid, outboundX, cursorY + h / 2, direction, depth + 1, nextGap);
    cursorY += h + gap;
  }
}

function populateSubtree(
  doc: MapDocument,
  assetBlobs: Record<string, Uint8Array>,
  assetIdByRelPath: Map<string, string>,
  parentId: string,
  spec: TemplateNodeSpec,
  branchColor: string,
  keyMap: Record<string, string>,
): MindNode {
  const node = createChildNode({
    doc,
    parentId,
    kind: spec.kind ?? 'organic',
    text: spec.text,
    x: 0,
    y: 0,
    branchColor,
  });

  if (spec.bold !== undefined) {
    node.style.bold = spec.bold;
  }
  if (spec.notesHtml) {
    node.attachments.notesHtml = spec.notesHtml;
  }
  attachMethodologyFilesToNode(doc, assetBlobs, assetIdByRelPath, node, spec.methodologyFiles);

  doc.nodes[node.id] = node;
  doc.nodes[parentId]!.childrenIds.push(node.id);
  if (spec.key) {
    keyMap[spec.key] = node.id;
  }

  for (const childSpec of spec.children ?? []) {
    populateSubtree(doc, assetBlobs, assetIdByRelPath, node.id, childSpec, branchColor, keyMap);
  }

  return node;
}

export function createAqalThinkingMapBundle(): {
  document: MapDocument;
  assetBlobs: Record<string, Uint8Array>;
} {
  const doc = createEmptyMapDocument('Интегральная карта мышления (AQAL 2.0)');
  const assetBlobs: Record<string, Uint8Array> = {};
  const assetIdByRelPath = new Map<string, string>();

  doc.meta.author = 'AQAL 2.0 · Кентавр';
  doc.meta.titleCustomized = true;
  doc.settings.palette = [...CLEAN_V4_PALETTE];
  doc.settings.organicness = 0.25;
  doc.settings.levelFontSizes = [26, 20, 16, 14, 13, 12];

  const mainRootId = doc.rootIds[0]!;
  const mainRoot = doc.nodes[mainRootId]!;
  mainRoot.text = 'AQAL 2.0\nКентавр · Мышление';
  mainRoot.geometry = { x: 0, y: 0, width: 276, height: 132 };
  mainRoot.style.fontSize = 24;
  mainRoot.style.branchColor = '#2526a9';
  mainRoot.attachments.notesHtml = CENTER_NOTES_HTML;
  attachMethodologyFilesToNode(doc, assetBlobs, assetIdByRelPath, mainRoot, [
    '00-center/01-aqal-integral-thinking.md',
    '00-center/02-centaur-thinking-protocol.md',
    'README.md',
  ]);

  const keyMap: Record<string, string> = { center: mainRootId };

  // 1. Наполняем 4 квадранта в порядке [UR, LR, LL, UL]
  const quadrantNodeIds: Record<'ur' | 'lr' | 'll' | 'ul', string> = {
    ur: '',
    lr: '',
    ll: '',
    ul: '',
  };

  for (const q of AQAL_QUADRANTS) {
    const qNode = populateSubtree(
      doc,
      assetBlobs,
      assetIdByRelPath,
      mainRootId,
      q,
      q.color,
      keyMap,
    );
    qNode.geometry.quadrantSlot =
      q.key === 'ur' ? 'ne' : q.key === 'lr' ? 'se' : q.key === 'll' ? 'sw' : 'nw';
    qNode.pluginData = { aqal: { quadrant: q.key } };
    quadrantNodeIds[q.key] = qNode.id;
  }

  doc.pluginData = {
    aqal: {
      enabled: true,
      showCompass: true,
      showRadar: true,
      cynefinDomain: 'complex',
    },
  };

  // 2. Выкладываем 4 квадранта строго в их канонических координатах Уилбера
  const levelGap = 28;
  const quadrantGap = 96;

  const placeSideQuadrants = (topId: string, bottomId: string, direction: 1 | -1) => {
    const topH = subtreeHeight(doc, topId, levelGap);
    const bottomH = subtreeHeight(doc, bottomId, levelGap);
    const anchorX = direction * ((mainRoot.geometry.width ?? 276) / 2 - 12);

    const topCenterY = -(quadrantGap / 2 + topH / 2);
    const bottomCenterY = quadrantGap / 2 + bottomH / 2;

    layoutTreeBranch(doc, topId, anchorX, topCenterY, direction, 1, levelGap);
    layoutTreeBranch(doc, bottomId, anchorX, bottomCenterY, direction, 1, levelGap);
  };

  placeSideQuadrants(quadrantNodeIds.ur, quadrantNodeIds.lr, 1);
  placeSideQuadrants(quadrantNodeIds.ul, quadrantNodeIds.ll, -1);

  // 3. Перекрёстные мосты между квадрантами (Relationships)
  const bridges: Array<{
    sourceKey: string;
    targetKey: string;
    label: string;
    color: string;
    curvatureOffset: number;
  }> = [
    {
      sourceKey: 'll-event-storming',
      targetKey: 'lr-ddd',
      label: 'Общий язык → Архитектура',
      color: '#ff6e00',
      curvatureOffset: 75,
    },
    {
      sourceKey: 'ul-shadow',
      targetKey: 'ur-bayes',
      label: 'Внутр. ↔ Рац. дебайесинг',
      color: '#6e2585',
      curvatureOffset: -75,
    },
    {
      sourceKey: 'ul-dialectics',
      targetKey: 'll-bohm',
      label: 'Синтез: «Я» ↔ «МЫ»',
      color: '#c50084',
      curvatureOffset: 85,
    },
    {
      sourceKey: 'ur-game-theory',
      targetKey: 'lr-systems',
      label: 'Стимулы → Эмерджентность',
      color: '#0088ce',
      curvatureOffset: -85,
    },
    {
      sourceKey: 'ul-mindmap',
      targetKey: 'lr-rhizome',
      label: 'Личная сеть → Ризома',
      color: '#00af3f',
      curvatureOffset: -290,
    },
  ];

  const relationships: Relationship[] = [];
  for (const b of bridges) {
    const sourceNodeId = keyMap[b.sourceKey];
    const targetNodeId = keyMap[b.targetKey];
    if (!sourceNodeId || !targetNodeId) continue;
    relationships.push({
      id: createId(),
      sourceNodeId,
      targetNodeId,
      label: b.label,
      color: b.color,
      curvatureOffset: b.curvatureOffset,
    });
  }
  doc.relationships = relationships;

  // 4. Второй центр (MultiMap) — Операционный навигатор (Оси AQAL, Cynefin × AQAL, 5-шаговый Кентавр)
  let mainMaxY = 0;
  for (const node of Object.values(doc.nodes)) {
    const bottom = node.geometry.y + nodeOwnHeight(node) / 2;
    if (bottom > mainMaxY) mainMaxY = bottom;
  }

  const navRoot = createCentralNode({
    text: 'Навигатор AQAL\nCynefin × Кентавр',
    x: 0,
    y: Math.round(mainMaxY + 340),
    width: 268,
    height: 118,
    branchColor: '#d0103a',
  });
  navRoot.style.fontSize = 21;
  navRoot.attachments.notesHtml = NAVIGATOR_NOTES_HTML;
  attachMethodologyFilesToNode(doc, assetBlobs, assetIdByRelPath, navRoot, [
    '00-center/04-cynefin-aqal-router.md',
    '00-center/03-aqal-lines-and-types.md',
  ]);
  doc.nodes[navRoot.id] = navRoot;
  doc.rootIds.push(navRoot.id);

  const navRightIds: string[] = [];
  const navLeftIds: string[] = [];

  for (const spec of NAVIGATOR_BRANCHES) {
    const branchNode = populateSubtree(
      doc,
      assetBlobs,
      assetIdByRelPath,
      navRoot.id,
      spec,
      spec.color,
      keyMap,
    );
    if (spec.side === 1) navRightIds.push(branchNode.id);
    else navLeftIds.push(branchNode.id);
  }

  const layoutNavSide = (ids: string[], direction: 1 | -1) => {
    if (ids.length === 0) return;
    const navGap = 22;
    const heights = ids.map((id) => subtreeHeight(doc, id, navGap));
    const totalH =
      heights.reduce((acc, h) => acc + h, 0) + Math.max(0, ids.length - 1) * 48;
    const anchorX = navRoot.geometry.x + direction * ((navRoot.geometry.width ?? 268) / 2 - 12);
    let cursorY = navRoot.geometry.y - totalH / 2;

    for (let i = 0; i < ids.length; i++) {
      const h = heights[i]!;
      layoutTreeBranch(doc, ids[i]!, anchorX, cursorY + h / 2, direction, 1, navGap);
      cursorY += h + 48;
    }
  };

  layoutNavSide(navRightIds, 1);
  layoutNavSide(navLeftIds, -1);

  return { document: doc, assetBlobs };
}

export function createAqalThinkingMapDocument(): MapDocument {
  return createAqalThinkingMapBundle().document;
}
