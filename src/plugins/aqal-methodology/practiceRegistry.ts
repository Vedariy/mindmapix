// SPDX-License-Identifier: Apache-2.0

import { computeRelationshipCurve } from '../../core/geometry/annotations';
import { getNodeExitDirection } from '../../core/geometry/bezier';
import { adjustOrganicBranchLengthForText, computeBoxDimensions } from '../../core/geometry/textLayout';
import { applySmartLayoutInPlace } from '../../core/layout/smartLayout';
import { createChildNode, createId } from '../../core/model/document';
import { isDarkBackgroundColor, isDarkThemeId, tintForTheme } from '../../core/model/palettes';
import type { AttachedFile, MapDocument, MindNode } from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';
import { mapRepository, registerAssetInMemoryCache } from '../../io/storage/mapRepository';
import {
  AQAL_NAMESPACE,
  type AqalNodeMeta,
  type AqalQuadrantId,
  type CynefinDomainId,
  getAqalNodeMeta,
} from './aqalModel';

const RAW_METHODOLOGY_DOCS = import.meta.glob('../../../docs/methodologies/**/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export function getRawMethodologyMarkdown(relPath: string): string | undefined {
  const suffix = `/docs/methodologies/${relPath}`;
  for (const [k, content] of Object.entries(RAW_METHODOLOGY_DOCS)) {
    if (k.endsWith(suffix) || k.endsWith(relPath)) {
      return content;
    }
  }
  return undefined;
}

export interface PracticeScaffoldStep {
  text: string;
  kind?: 'organic' | 'box';
  hotSpot?: boolean;
  notesHtml?: string;
}

export interface PracticeSeed {
  id: string;
  title: string;
  quadrant: AqalQuadrantId | 'center';
  levelLabel: string;
  relPath: string;
  cynefinDomains?: CynefinDomainId[];
  customScaffold?: PracticeScaffoldStep[];
}

export interface PracticeDefinition extends PracticeSeed {
  fileName: string;
  summary: string;
  scaffoldSteps: PracticeScaffoldStep[];
  rawPromptTemplate: string;
  markdownContent: string;
}

function extractSummaryFromMarkdown(md: string): string {
  const fnMatch = /\*\*Ключевая функция:\*\*\s*([^\n]+)/.exec(md);
  if (fnMatch?.[1]) {
    return fnMatch[1].trim();
  }
  const lines = md
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('-') && !l.startsWith('```'));
  return lines[0] ?? 'Практикум из интегральной библиотеки AQAL 2.0.';
}

function extractPromptFromMarkdown(md: string): string {
  const sectionIdx = md.indexOf('## Кентавр-практика');
  const slice = sectionIdx >= 0 ? md.slice(sectionIdx) : md;
  const fenceMatch = /```(?:markdown|text|prompt)?\s*\n([\s\S]*?)```/.exec(slice);
  if (fenceMatch?.[1]) {
    return fenceMatch[1].trim();
  }
  return 'Проведи глубокий разбор выбранного узла карты по методологии и предложи конкретные следующие шаги.';
}

function extractStepsFromMarkdown(md: string): PracticeScaffoldStep[] {
  const startIdx = md.indexOf('## Пошаговая практика');
  if (startIdx < 0) return [];
  const rest = md.slice(startIdx + 10);
  const nextHeading = rest.search(/\n##\s+/);
  const block = nextHeading >= 0 ? rest.slice(0, nextHeading) : rest;

  const steps: PracticeScaffoldStep[] = [];
  const regex = /^\s*(\d+)\.\s+\*\*([^*]+)\*\*/gm;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(block)) !== null) {
    const rawTitle = match[2]!
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/[:.—–-]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (rawTitle) {
      steps.push({ text: `${match[1]}. ${rawTitle}` });
    }
  }
  return steps.slice(0, 6);
}

const PRACTICE_SEEDS: PracticeSeed[] = [
  // ======================== 0. ЦЕНТР И НАВИГАТОР (4) ========================
  {
    id: 'center-aqal-integral',
    title: 'Интегральное мышление (AQAL Уилбера)',
    quadrant: 'center',
    levelLabel: 'Мета-дирижёр',
    relPath: '00-center/01-aqal-integral-thinking.md',
    cynefinDomains: ['complex', 'aporetic'],
    customScaffold: [
      { text: 'UL «Я»: Моё состояние и скрытые защиты' },
      { text: 'UR «ОНО»: Факты, метрики и риски' },
      { text: 'LL «МЫ»: Смыслы, люди и договорённости' },
      { text: 'LR «ОНИ»: Архитектура, потоки и среда' },
    ],
  },
  {
    id: 'center-centaur-protocol',
    title: '5-шаговый Кентавр-прогон (Человек + ИИ)',
    quadrant: 'center',
    levelLabel: 'Операционный протокол',
    relPath: '00-center/02-centaur-thinking-protocol.md',
    cynefinDomains: ['complicated', 'complex', 'aporetic'],
    customScaffold: [
      { text: '1. Калибровка (UL + Cynefin)' },
      { text: '2. Контекст и акторы (LL · Event Storming)' },
      { text: '3. Атака на гипотезу (UR · Red Team / Pre-mortem)' },
      { text: '4. Системная сборка (LR · TOC / DDD / Wardley)' },
      { text: '5. Интеграция и первый обратимый шаг (OODA)', kind: 'box' },
    ],
  },
  {
    id: 'center-lines-and-types',
    title: 'Оси AQAL: 5 Линий и 3 Полярности типов',
    quadrant: 'center',
    levelLabel: 'Сквозные линзы',
    relPath: '00-center/03-aqal-lines-and-types.md',
  },
  {
    id: 'center-cynefin-router',
    title: 'Маршрутизатор Cynefin × AQAL',
    quadrant: 'center',
    levelLabel: 'Выбор среды',
    relPath: '00-center/04-cynefin-aqal-router.md',
    cynefinDomains: ['clear', 'complicated', 'complex', 'chaotic', 'aporetic'],
  },

  // ======================== 1. UL «Я» (12) ========================
  {
    id: 'ul-lateral-random',
    title: 'Латеральное мышление и Случайный стимул',
    quadrant: 'ul',
    levelLabel: 'Инструментальный',
    relPath: '01-ul-consciousness/01-lateral-thinking-random-stimulus.md',
    cynefinDomains: ['complex', 'aporetic'],
    customScaffold: [
      { text: 'Привычный шаблон (колея)' },
      { text: 'Провокация Po / Случайный стимул' },
      { text: 'Новый принцип / сдвиг фокуса', kind: 'box' },
    ],
  },
  {
    id: 'ul-mindmaps-zettelkasten',
    title: 'Карты ума и Zettelkasten (Evergreen Notes)',
    quadrant: 'ul',
    levelLabel: 'Инструментальный',
    relPath: '01-ul-consciousness/02-mind-maps-zettelkasten.md',
  },
  {
    id: 'ul-e-prime',
    title: 'E-Prime и Общая семантика',
    quadrant: 'ul',
    levelLabel: 'Инструментальный',
    relPath: '01-ul-consciousness/03-e-prime-general-semantics.md',
    customScaffold: [
      { text: 'Жёсткий ярлык («это есть…»)' },
      { text: 'Наблюдаемый факт с индексом и датой' },
      { text: 'Переформулировка в E-Prime', kind: 'box' },
    ],
  },
  {
    id: 'ul-feynman-metacognition',
    title: 'Техника Фейнмана и Метапознание',
    quadrant: 'ul',
    levelLabel: 'Инструментальный',
    relPath: '01-ul-consciousness/04-feynman-technique-metacognition.md',
    customScaffold: [
      { text: 'Объяснение без жаргона (как 12-летнему)' },
      { text: '🔥 Разрыв понимания (где споткнулся)', hotSpot: true },
      { text: 'Упрощённая аналогия и проверка' },
    ],
  },
  {
    id: 'ul-visual-sketchnoting',
    title: 'Визуальное мышление и Скетчноутинг',
    quadrant: 'ul',
    levelLabel: 'Инструментальный',
    relPath: '01-ul-consciousness/05-visual-thinking-sketchnoting.md',
  },
  {
    id: 'ul-flow-diffuse',
    title: 'Потоковое и Диффузное мышление',
    quadrant: 'ul',
    levelLabel: 'Состояния (States)',
    relPath: '01-ul-consciousness/06-flow-and-diffuse-thinking.md',
  },
  {
    id: 'ul-focusing-enactivism',
    title: 'Фокусирование (Felt Sense) и Энактивизм',
    quadrant: 'ul',
    levelLabel: 'Состояния (States)',
    relPath: '01-ul-consciousness/07-focusing-and-enactivism.md',
    cynefinDomains: ['complex', 'aporetic'],
  },
  {
    id: 'ul-shadow-321',
    title: 'Работа с «Тенью» (3-2-1, IFS, Лестница умозаключений)',
    quadrant: 'ul',
    levelLabel: 'Состояния и Тень',
    relPath: '01-ul-consciousness/08-shadow-work-321-ifs-ladder.md',
    cynefinDomains: ['aporetic', 'complex'],
    customScaffold: [
      { text: '3-е лицо («Оно»): что именно раздражает или пугает?' },
      { text: '2-е лицо («Ты»): какую функцию защищает эта часть?' },
      { text: '1-е лицо («Я»): возврат проекции и чистый факт', kind: 'box' },
    ],
  },
  {
    id: 'ul-epoche-mindfulness',
    title: 'Феноменологическое «Эпохе́» и Осознанность',
    quadrant: 'ul',
    levelLabel: 'Состояния (States)',
    relPath: '01-ul-consciousness/09-phenomenological-epoche-mindfulness.md',
    cynefinDomains: ['chaotic', 'aporetic'],
  },
  {
    id: 'ul-tetralemma',
    title: 'Чатушкотика / Тетралемма и Коаны',
    quadrant: 'ul',
    levelLabel: 'Мета-уровень',
    relPath: '01-ul-consciousness/10-tetralemma-zen-koans.md',
    cynefinDomains: ['aporetic'],
    customScaffold: [
      { text: '1. Позиция А (Да)' },
      { text: '2. Позиция Б (Нет)' },
      { text: '3. И А, и Б одновременно (Синтез контекстов)' },
      { text: '4. Ни А, ни Б (Смена самой рамки вопроса)', kind: 'box' },
    ],
  },
  {
    id: 'ul-dialectics',
    title: 'Диалектическое мышление (Гегель / Ласке)',
    quadrant: 'ul',
    levelLabel: 'Мета-уровень',
    relPath: '01-ul-consciousness/11-dialectical-thinking.md',
    cynefinDomains: ['aporetic', 'complex'],
    customScaffold: [
      { text: 'Тезис и его граница истинности' },
      { text: 'Антитезис (внутреннее отрицание)' },
      { text: 'Снятие (Aufhebung): синтез выше уровнем', kind: 'box' },
    ],
  },
  {
    id: 'ul-polarity-thinking',
    title: 'Картирование полярностей (Polarity Thinking)',
    quadrant: 'ul',
    levelLabel: 'Мета-уровень',
    relPath: '01-ul-consciousness/12-polarity-thinking.md',
    cynefinDomains: ['aporetic', 'complex'],
    customScaffold: [
      { text: '➕ Плюсы полюса А' },
      { text: '⚠️ Перегиб полюса А (ранний сигнал)' },
      { text: '➕ Плюсы полюса Б' },
      { text: '⚠️ Перегиб полюса Б (ранний сигнал)' },
      { text: '🎯 Высшая общая цель обоих полюсов', kind: 'box' },
    ],
  },

  // ======================== 2. UR «ОНО» (16) ========================
  {
    id: 'ur-six-hats-disney',
    title: '6 шляп мышления и Метод Уолта Диснея',
    quadrant: 'ur',
    levelLabel: 'Инструментальный',
    relPath: '02-ur-logic/01-six-hats-disney-method.md',
    customScaffold: [
      { text: '⬜ Белая шляпа (Чистые факты и пробелы)' },
      { text: '🟩 Зелёная / Мечтатель (Смелые варианты)' },
      { text: '🟨 Жёлтая / Реалист (Выгоды и план шагов)' },
      { text: '⬛ Чёрная / Критик (Риски и уязвимости)' },
      { text: '🟥 Красная (Интуитивный отклик)' },
    ],
  },
  {
    id: 'ur-scamper-focal',
    title: 'SCAMPER и Метод фокальных объектов',
    quadrant: 'ur',
    levelLabel: 'Инструментальный',
    relPath: '02-ur-logic/02-scamper-focal-objects.md',
  },
  {
    id: 'ur-first-principles',
    title: 'Мышление первыми принципами (First Principles)',
    quadrant: 'ur',
    levelLabel: 'Инструментальный',
    relPath: '02-ur-logic/03-first-principles.md',
    cynefinDomains: ['clear', 'complicated'],
    customScaffold: [
      { text: 'Принятые допущения «по аналогии»' },
      { text: 'Фундаментальные аксиомы / физика / экономика' },
      { text: 'Пересборка решения с чистого листа', kind: 'box' },
    ],
  },
  {
    id: 'ur-minto-mece',
    title: 'Пирамида Минто (MECE) и Issue Trees',
    quadrant: 'ur',
    levelLabel: 'Инструментальный',
    relPath: '02-ur-logic/04-minto-mece-issue-trees.md',
    cynefinDomains: ['clear', 'complicated'],
    customScaffold: [
      { text: 'Ветка 1 (взаимоисключающий сегмент)' },
      { text: 'Ветка 2 (взаимоисключающий сегмент)' },
      { text: 'Ветка 3 (остальное без пробелов)' },
    ],
  },
  {
    id: 'ur-structural-analogies',
    title: 'Структурные аналогии (Structural Mapping)',
    quadrant: 'ur',
    levelLabel: 'Инструментальный',
    relPath: '02-ur-logic/05-structural-analogies.md',
  },
  {
    id: 'ur-computational-thinking',
    title: 'Вычислительное мышление',
    quadrant: 'ur',
    levelLabel: 'Инструментальный',
    relPath: '02-ur-logic/06-computational-thinking.md',
    cynefinDomains: ['clear', 'complicated'],
  },
  {
    id: 'ur-bayesian-superforecasting',
    title: 'Байесовское мышление и Суперпрогнозирование',
    quadrant: 'ur',
    levelLabel: 'Аналитический',
    relPath: '02-ur-logic/07-bayesian-superforecasting.md',
    cynefinDomains: ['complicated'],
    customScaffold: [
      { text: 'Базовая частота (Outside View, P₀ %)' },
      { text: 'Новая улика и коэффициент правдоподобия' },
      { text: 'Обновлённая вероятность и дата ревизии', kind: 'box' },
    ],
  },
  {
    id: 'ur-inversion-premortem',
    title: 'Инверсия и Pre-mortem',
    quadrant: 'ur',
    levelLabel: 'Аналитический',
    relPath: '02-ur-logic/08-inversion-premortem.md',
    cynefinDomains: ['complicated', 'complex'],
    customScaffold: [
      { text: '🔥 Причина провала («прошёл год — проект рухнул»)', hotSpot: true },
      { text: 'Ранний индикатор надвигающегося сбоя' },
      { text: 'Превентивный барьер в плане сегодня', kind: 'box' },
    ],
  },
  {
    id: 'ur-ach-red-teaming',
    title: 'Анализ конкурирующих гипотез (ACH) и Red Teaming',
    quadrant: 'ur',
    levelLabel: 'Аналитический',
    relPath: '02-ur-logic/09-ach-red-teaming.md',
    cynefinDomains: ['complicated'],
    customScaffold: [
      { text: 'Гипотеза H1 (основная)' },
      { text: 'Гипотеза H2 (альтернативная)' },
      { text: 'Диагностичная улика, способная убить H1', kind: 'box' },
    ],
  },
  {
    id: 'ur-fermi-sensitivity',
    title: 'Оценки Ферми и Анализ чувствительности',
    quadrant: 'ur',
    levelLabel: 'Аналитический',
    relPath: '02-ur-logic/10-fermi-sensitivity-analysis.md',
  },
  {
    id: 'ur-ev-real-options',
    title: 'Ожидаемая ценность (EV) и Реальные опционы',
    quadrant: 'ur',
    levelLabel: 'Аналитический',
    relPath: '02-ur-logic/11-expected-value-decision-theory-real-options.md',
  },
  {
    id: 'ur-abductive',
    title: 'Абдуктивное мышление (Пирс)',
    quadrant: 'ur',
    levelLabel: 'Мета-уровень',
    relPath: '02-ur-logic/12-abductive-thinking.md',
  },
  {
    id: 'ur-causal-graphs-pearl',
    title: 'Контрфактическое мышление и графы Перла',
    quadrant: 'ur',
    levelLabel: 'Мета-уровень',
    relPath: '02-ur-logic/13-counterfactual-causal-graphs.md',
  },
  {
    id: 'ur-quantum-cognition',
    title: 'Квантовоподобное мышление (Бузмайер)',
    quadrant: 'ur',
    levelLabel: 'Мета-уровень',
    relPath: '02-ur-logic/14-quantum-like-cognition.md',
  },
  {
    id: 'ur-critical-rationalism',
    title: 'Критический рационализм и Фальсифицируемость',
    quadrant: 'ur',
    levelLabel: 'Мета-уровень',
    relPath: '02-ur-logic/15-critical-rationalism-falsifiability.md',
  },
  {
    id: 'ur-game-theory-mechanism',
    title: 'Теория игр и Механизм-дизайн',
    quadrant: 'ur',
    levelLabel: 'Мета-уровень',
    relPath: '02-ur-logic/16-game-theory-mechanism-design.md',
  },

  // ======================== 3. LR «ОНИ» (16) ========================
  {
    id: 'lr-triz-ikr',
    title: 'ТРИЗ и Идеальный Конечный Результат (ИКР)',
    quadrant: 'lr',
    levelLabel: 'Инженерно-архитектурный',
    relPath: '03-lr-systems/01-triz-ikr.md',
    cynefinDomains: ['complicated', 'aporetic'],
    customScaffold: [
      { text: '🔥 Противоречие: улучшая А, ухудшаем Б', hotSpot: true },
      { text: 'ИКР: Икс-элемент САМ выполняет функцию без усложнения' },
      { text: 'Внутренние ресурсы (время, пространство, структура)', kind: 'box' },
    ],
  },
  {
    id: 'lr-toc',
    title: 'Теория ограничений (TOC) и Грозовая туча',
    quadrant: 'lr',
    levelLabel: 'Инженерно-архитектурный',
    relPath: '03-lr-systems/02-theory-of-constraints-toc.md',
    cynefinDomains: ['complicated'],
    customScaffold: [
      { text: '1. Найти главное узкое горлышко системы' },
      { text: '2. Максимально разгрузить и использовать горлышко' },
      { text: '3. Подчинить все остальные звенья ритму ограничения' },
      { text: '4. Расширить горлышко и проверить сдвиг', kind: 'box' },
    ],
  },
  {
    id: 'lr-morphological',
    title: 'Морфологический анализ (Цвикки)',
    quadrant: 'lr',
    levelLabel: 'Инженерно-архитектурный',
    relPath: '03-lr-systems/03-morphological-analysis.md',
  },
  {
    id: 'lr-ddd-context-mapping',
    title: 'Domain-Driven Design (DDD) и Context Mapping',
    quadrant: 'lr',
    levelLabel: 'Инженерно-архитектурный',
    relPath: '03-lr-systems/04-ddd-context-mapping.md',
    cynefinDomains: ['complicated', 'complex'],
    customScaffold: [
      { text: 'Core Domain (главное конкурентное ядро)' },
      { text: 'Ограниченные контексты (Bounded Contexts) и словарь' },
      { text: 'Контракты стыков (ACL / OHS / События)', kind: 'box' },
    ],
  },
  {
    id: 'lr-vsm-conway-topologies',
    title: 'VSM, Закон Конвея и Team Topologies',
    quadrant: 'lr',
    levelLabel: 'Инженерно-архитектурный',
    relPath: '03-lr-systems/05-vsm-conway-team-topologies.md',
  },
  {
    id: 'lr-systems-cld-meadows',
    title: 'Системное мышление, петли CLD и рычаги Медоуз',
    quadrant: 'lr',
    levelLabel: 'Динамический',
    relPath: '03-lr-systems/06-systems-thinking-cld-meadows.md',
    cynefinDomains: ['complex'],
    customScaffold: [
      { text: 'Запасы, потоки и задержки (Delays)' },
      { text: 'Усиливающая петля (+R) и Балансирующая петля (−B)' },
      { text: 'Эффекты 2–3 порядка и точка рычага Медоуз', kind: 'box' },
    ],
  },
  {
    id: 'lr-ooda-loop',
    title: 'Цикл OODA (Бойд)',
    quadrant: 'lr',
    levelLabel: 'Динамический',
    relPath: '03-lr-systems/07-ooda-loop.md',
    cynefinDomains: ['chaotic', 'complex'],
    customScaffold: [
      { text: 'Observe (Сырые сигналы среды и аномалии)' },
      { text: 'Orient (Пересборка ментальной модели)' },
      { text: 'Decide (Рабочая гипотеза манёвра)' },
      { text: 'Act (Быстрый обратимый ход и замер отклика)', kind: 'box' },
    ],
  },
  {
    id: 'lr-antifragility',
    title: 'Антихрупкость и стратегия штанги (Талеб)',
    quadrant: 'lr',
    levelLabel: 'Динамический',
    relPath: '03-lr-systems/08-antifragility.md',
    cynefinDomains: ['chaotic', 'complex'],
  },
  {
    id: 'lr-wardley-mapping',
    title: 'Карты Уордли (Wardley Mapping)',
    quadrant: 'lr',
    levelLabel: 'Динамический',
    relPath: '03-lr-systems/09-wardley-mapping.md',
    cynefinDomains: ['complicated', 'complex'],
    customScaffold: [
      { text: 'Якорь: видимая потребность пользователя' },
      { text: 'Генезис / Кастом (строим сами как преимущество)' },
      { text: 'Продукт / Коммодити (покупаем или берём готовое)', kind: 'box' },
    ],
  },
  {
    id: 'lr-cynefin',
    title: 'Фреймворк Cynefin (Сноуден)',
    quadrant: 'lr',
    levelLabel: 'Динамический',
    relPath: '03-lr-systems/10-cynefin-framework.md',
    cynefinDomains: ['clear', 'complicated', 'complex', 'chaotic', 'aporetic'],
  },
  {
    id: 'lr-scenario-backcasting',
    title: 'Сценарное планирование и Бэккастинг',
    quadrant: 'lr',
    levelLabel: 'Динамический',
    relPath: '03-lr-systems/11-scenario-planning-backcasting.md',
  },
  {
    id: 'lr-agent-emergence',
    title: 'Агентное моделирование и Эмерджентность',
    quadrant: 'lr',
    levelLabel: 'Динамический',
    relPath: '03-lr-systems/12-agent-based-modeling-emergence.md',
  },
  {
    id: 'lr-metasystemic-transspective',
    title: 'Метасистемное и Трансспективное мышление',
    quadrant: 'lr',
    levelLabel: 'Метасистемный',
    relPath: '03-lr-systems/13-metasystemic-transspective.md',
  },
  {
    id: 'lr-ecological-regenerative',
    title: 'Экологическое, Биомиметическое и Регенеративное',
    quadrant: 'lr',
    levelLabel: 'Метасистемный',
    relPath: '03-lr-systems/14-ecological-biomimetic-regenerative.md',
  },
  {
    id: 'lr-rhizomatic',
    title: 'Ризоматическое мышление (Делёз)',
    quadrant: 'lr',
    levelLabel: 'Метасистемный',
    relPath: '03-lr-systems/15-rhizomatic-thinking.md',
  },
  {
    id: 'lr-second-order-cybernetics',
    title: 'Кибернетика второго порядка (фон Фёрстер)',
    quadrant: 'lr',
    levelLabel: 'Метасистемный',
    relPath: '03-lr-systems/16-second-order-cybernetics.md',
  },

  // ======================== 4. LL «МЫ» (15) ========================
  {
    id: 'll-design-thinking-jtbd',
    title: 'Дизайн-мышление и Jobs To Be Done (JTBD)',
    quadrant: 'll',
    levelLabel: 'Инструментальный',
    relPath: '04-ll-culture/01-design-thinking-jtbd.md',
    cynefinDomains: ['complex'],
    customScaffold: [
      { text: 'Контекст и триггер («Когда я оказываюсь в…»)' },
      { text: 'Push & Pull (боль старого и тяга нового)' },
      { text: 'Anxiety & Habit (тревоги перехода и инерция)', hotSpot: true },
      { text: 'Желаемый прогресс (на какую работу нанят продукт)', kind: 'box' },
    ],
  },
  {
    id: 'll-narrative-reframing',
    title: 'Нарративное мышление и Рефрейминг',
    quadrant: 'll',
    levelLabel: 'Инструментальный',
    relPath: '04-ll-culture/02-narrative-thinking-reframing.md',
  },
  {
    id: 'll-event-storming',
    title: 'Event Storming (Альберто Брандолини)',
    quadrant: 'll',
    levelLabel: 'Инструментальный',
    relPath: '04-ll-culture/03-event-storming.md',
    cynefinDomains: ['complex', 'complicated'],
    customScaffold: [
      { text: '👤 Актор и Зелёная Read Model (что видит)' },
      { text: '🟦 Команда (намерение действия)' },
      { text: '🟧 Доменное событие (факт в прош. времени)', kind: 'box' },
      { text: '🟪 Политика (Когда событие X → команда Y)' },
      { text: '🔥 Hot Spot (конфликт словарей / открытый вопрос)', hotSpot: true },
    ],
  },
  {
    id: 'll-impact-story-example',
    title: 'Impact, User Story и Example Mapping',
    quadrant: 'll',
    levelLabel: 'Инструментальный',
    relPath: '04-ll-culture/04-impact-story-example-mapping.md',
    customScaffold: [
      { text: '🎯 Измеримая цель (Why)' },
      { text: '👥 Акторы (Who) и изменение поведения (How)' },
      { text: '📏 Бизнес-правила и конкретные примеры (Examples)', kind: 'box' },
      { text: '🔥 Вопросы без ответа (Красные карточки)', hotSpot: true },
    ],
  },
  {
    id: 'll-steelmanning-nvc',
    title: 'Steelmanning и Ненасильственное общение (NVC)',
    quadrant: 'll',
    levelLabel: 'Инструментальный',
    relPath: '04-ll-culture/05-steelmanning-nvc.md',
    cynefinDomains: ['aporetic', 'complex'],
    customScaffold: [
      { text: 'Сильнейшая версия аргумента другой стороны (Steelman)' },
      { text: 'Наблюдение без оценки + Чувство' },
      { text: 'Стоящая за позицией потребность и конкретная просьба', kind: 'box' },
    ],
  },
  {
    id: 'll-liberating-sociocracy',
    title: 'Liberating Structures и Социократия 3.0 (Consent)',
    quadrant: 'll',
    levelLabel: 'Инструментальный',
    relPath: '04-ll-culture/06-liberating-structures-sociocracy.md',
  },
  {
    id: 'll-spiral-dynamics',
    title: 'Спиральная динамика (Грейвз / Бек и Кован)',
    quadrant: 'll',
    levelLabel: 'Парадигмальный',
    relPath: '04-ll-culture/07-spiral-dynamics.md',
    cynefinDomains: ['aporetic', 'complex'],
    customScaffold: [
      { text: 'Порядок и правила (Синий): гарантии и регламент' },
      { text: 'Результат и выгода (Оранжевый): метрики и ROI' },
      { text: 'Согласие и люди (Зелёный): вовлечённость и справедливость' },
      { text: 'Системная автономия (Жёлтый): гибкость архитектуры', kind: 'box' },
    ],
  },
  {
    id: 'll-adult-development-kegan',
    title: 'Развитие взрослых и Иммунитет к изменениям (Киган)',
    quadrant: 'll',
    levelLabel: 'Парадигмальный',
    relPath: '04-ll-culture/08-adult-development-kegan.md',
    customScaffold: [
      { text: 'Декларируемая цель изменений' },
      { text: 'Что мы делаем наоборот (самосаботаж)' },
      { text: '🔥 Скрытое конкурирующее обязательство и страх', hotSpot: true },
      { text: 'Безопасный микротест большого допущения', kind: 'box' },
    ],
  },
  {
    id: 'll-hermeneutics-ethnography',
    title: 'Герменевтика и Этнографический взгляд',
    quadrant: 'll',
    levelLabel: 'Парадигмальный',
    relPath: '04-ll-culture/09-hermeneutics-ethnography.md',
  },
  {
    id: 'll-cultural-mapping',
    title: 'Культурное картирование (Шейн / Мейер)',
    quadrant: 'll',
    levelLabel: 'Парадигмальный',
    relPath: '04-ll-culture/10-cultural-mapping-schein-meyer.md',
  },
  {
    id: 'll-bohm-dialogue',
    title: 'Диалог Бома',
    quadrant: 'll',
    levelLabel: 'Мета-уровень',
    relPath: '04-ll-culture/11-bohm-dialogue.md',
    cynefinDomains: ['complex', 'aporetic'],
  },
  {
    id: 'll-theory-u',
    title: 'Теория U и Presencing (Отто Шармер)',
    quadrant: 'll',
    levelLabel: 'Мета-уровень',
    relPath: '04-ll-culture/12-theory-u.md',
    cynefinDomains: ['complex'],
  },
  {
    id: 'll-generative-thinking',
    title: 'Генеративное мышление (Чейт)',
    quadrant: 'll',
    levelLabel: 'Мета-уровень',
    relPath: '04-ll-culture/13-generative-thinking.md',
  },
  {
    id: 'll-collective-intelligence',
    title: 'Коллективный интеллект и Делиберация (Пейдж)',
    quadrant: 'll',
    levelLabel: 'Мета-уровень',
    relPath: '04-ll-culture/14-collective-intelligence-deliberation.md',
  },
  {
    id: 'll-metamodern-oscillation',
    title: 'Метамодернистский синтез (Осцилляция)',
    quadrant: 'll',
    levelLabel: 'Мета-уровень',
    relPath: '04-ll-culture/15-metamodern-oscillation.md',
  },
];

export const AQAL_PRACTICE_CATALOG: PracticeDefinition[] = PRACTICE_SEEDS.map((seed) => {
  const md = getRawMethodologyMarkdown(seed.relPath) ?? '';
  const fileName = seed.relPath.split('/').pop() ?? `${seed.id}.md`;
  const parsedSteps = extractStepsFromMarkdown(md);
  const scaffoldSteps: PracticeScaffoldStep[] =
    seed.customScaffold && seed.customScaffold.length > 0
      ? seed.customScaffold
      : parsedSteps.length > 0
        ? parsedSteps
        : [
            { text: '1. Исходный контекст и факты' },
            { text: '2. Ключевой ход практики' },
            { text: '3. Вывод и следующее действие', kind: 'box' },
          ];

  return {
    ...seed,
    fileName,
    summary: extractSummaryFromMarkdown(md),
    scaffoldSteps,
    rawPromptTemplate: extractPromptFromMarkdown(md),
    markdownContent: md,
  };
});

const PRACTICE_BY_ID = new Map<string, PracticeDefinition>(
  AQAL_PRACTICE_CATALOG.map((p) => [p.id, p]),
);

export function getPracticeById(id: string): PracticeDefinition | undefined {
  return PRACTICE_BY_ID.get(id);
}

function registerMarkdownAssetInDoc(
  draft: MapDocument,
  relPath: string,
): { assetId: string; fileName: string; mimeType: string; byteSize: number } | null {
  const md = getRawMethodologyMarkdown(relPath);
  if (!md) return null;

  const fileName = relPath.split('/').pop() ?? relPath;
  const mimeType = 'text/markdown;charset=utf-8';

  // Переиспользуем уже зарегистрированный ассет с тем же именем файла в рамках карты
  for (const existing of Object.values(draft.assets)) {
    if (existing.originalName === fileName && existing.byteSize > 0) {
      const bytes = new TextEncoder().encode(md);
      registerAssetInMemoryCache(draft.id, existing.id, bytes, mimeType);
      void mapRepository.saveSingleAsset(draft.id, existing.id, bytes, mimeType);
      return {
        assetId: existing.id,
        fileName,
        mimeType,
        byteSize: existing.byteSize,
      };
    }
  }

  const assetId = createId();
  const bytes = new TextEncoder().encode(md);
  draft.assets[assetId] = {
    id: assetId,
    mimeType,
    byteSize: bytes.byteLength,
    originalName: fileName,
  };
  registerAssetInMemoryCache(draft.id, assetId, bytes, mimeType);
  void mapRepository.saveSingleAsset(draft.id, assetId, bytes, mimeType);

  return {
    assetId,
    fileName,
    mimeType,
    byteSize: bytes.byteLength,
  };
}

function attachFileRecordOnNode(
  node: MindNode,
  assetInfo: { assetId: string; fileName: string; mimeType: string; byteSize: number },
): AttachedFile {
  const existing = (node.attachments.attachedFiles ?? []).find(
    (f) => f.assetId === assetInfo.assetId || f.name === assetInfo.fileName,
  );
  if (existing) return existing;

  const item: AttachedFile = {
    id: createId(),
    assetId: assetInfo.assetId,
    name: assetInfo.fileName,
    mimeType: assetInfo.mimeType,
    byteSize: assetInfo.byteSize,
  };
  node.attachments.attachedFiles = [...(node.attachments.attachedFiles ?? []), item];
  return item;
}

/**
 * Прикрепляет .md-практикум к узлу (если ещё не прикреплён) и возвращает его запись для открытия в Split-Screen.
 */
export function ensurePracticeFileAttached(params: {
  editor: EditorController;
  nodeId: string;
  practiceId: string;
}): AttachedFile | null {
  const practice = getPracticeById(params.practiceId);
  if (!practice) return null;

  let attached: AttachedFile | null = null;
  params.editor.applyDocMutation(`Прикрепление практикума «${practice.title}»`, (draft) => {
    const node = draft.nodes[params.nodeId];
    if (!node || node.locked) return;
    const assetInfo = registerMarkdownAssetInDoc(draft, practice.relPath);
    if (!assetInfo) return;
    attached = attachFileRecordOnNode(node, assetInfo);
  });

  return attached;
}

/**
 * Применяет практику AQAL к выбранному узлу в ОДНОЙ атомарной Undo-транзакции:
 * прикрепляет .md-файл методики, записывает отметку применения и создаёт подветки-шаги каркаса.
 */
export function applyPracticeToNode(params: {
  editor: EditorController;
  nodeId: string;
  practiceId: string;
  createScaffold?: boolean;
}): { createdChildIds: string[]; attachedFile: AttachedFile | null } {
  const practice = getPracticeById(params.practiceId);
  if (!practice) return { createdChildIds: [], attachedFile: null };

  const createdChildIds: string[] = [];
  let attachedFile: AttachedFile | null = null;

  params.editor.applyDocMutation(`Практика AQAL: ${practice.title}`, (draft) => {
    const parent = draft.nodes[params.nodeId];
    if (!parent || parent.locked) return;

    parent.collapsed = false;

    const assetInfo = registerMarkdownAssetInDoc(draft, practice.relPath);
    if (assetInfo) {
      attachedFile = attachFileRecordOnNode(parent, assetInfo);
    }

    const prevMeta = getAqalNodeMeta(parent);
    const applied = Array.from(new Set([...(prevMeta.appliedPracticeIds ?? []), practice.id]));
    parent.pluginData = {
      ...(parent.pluginData ?? {}),
      [AQAL_NAMESPACE]: {
        ...prevMeta,
        appliedPracticeIds: applied,
      } satisfies AqalNodeMeta,
    };

    if (params.createScaffold !== false) {
      const exitDir: 1 | -1 =
        parent.kind === 'central' ? 1 : getNodeExitDirection(draft, parent.id);
      const anchorX =
        parent.kind === 'box'
          ? parent.geometry.x + exitDir * ((parent.geometry.width ?? 164) / 2)
          : parent.kind === 'central'
            ? parent.geometry.x + exitDir * ((parent.geometry.width ?? 220) / 2)
            : parent.geometry.x;

      const steps = practice.scaffoldSteps;
      const stepPitch = 58;
      const existingMaxY =
        parent.childrenIds.length > 0
          ? Math.max(
              ...parent.childrenIds.map((cid) => draft.nodes[cid]?.geometry.y ?? parent.geometry.y),
            ) + 68
          : null;
      const startY =
        existingMaxY ?? parent.geometry.y - ((steps.length - 1) * stepPitch) / 2;

      steps.forEach((step, idx) => {
        const kind = step.kind ?? 'organic';
        const dist = kind === 'box' ? 210 : 175;
        const child = createChildNode({
          doc: draft,
          parentId: parent.id,
          kind,
          text: step.text,
          x: anchorX + exitDir * dist,
          y: startY + idx * stepPitch,
          branchColor:
            parent.kind === 'central' && practice.quadrant !== 'center'
              ? undefined
              : parent.style.branchColor,
        });

        if (step.notesHtml) {
          child.attachments.notesHtml = step.notesHtml;
        }
        if (step.hotSpot) {
          child.style.branchColor = '#dc2626';
          child.attachments.icons = ['🔥'];
          child.pluginData = {
            [AQAL_NAMESPACE]: { hotSpot: true } satisfies AqalNodeMeta,
          };
        }

        draft.nodes[child.id] = child;
        parent.childrenIds.push(child.id);
        createdChildIds.push(child.id);

        if (child.kind === 'organic') {
          adjustOrganicBranchLengthForText(draft, child.id);
        } else {
          const dims = computeBoxDimensions(child);
          child.geometry.width = dims.width;
          child.geometry.height = dims.height;
        }
      });

      // Если на карте есть декартовы слоты квадрантов — мягко расправляем дерево без пересечений
      const root = draft.nodes[draft.rootIds[0] ?? ''];
      if (root?.childrenIds.some((cid) => draft.nodes[cid]?.geometry.quadrantSlot !== undefined)) {
        applySmartLayoutInPlace(draft);
      }
    }
  });

  return { createdChildIds, attachedFile };
}

/**
 * Диалектический оператор для связей-полярностей (↔):
 * в одной Undo-транзакции рождает узел синтеза между полюсами A и B, прикрепляет практикумы
 * диалектики/полярностей и проводит к нему входящие стрелки от обоих полюсов.
 */
export function spawnPolaritySynthesisNode(params: {
  editor: EditorController;
  relId: string;
}): string | null {
  let synthesisNodeId: string | null = null;

  params.editor.applyDocMutation('Рождение узла диалектического синтеза', (draft) => {
    const rel = draft.relationships?.find((r) => r.id === params.relId);
    if (!rel) return;
    const poleA = draft.nodes[rel.sourceNodeId];
    const poleB = draft.nodes[rel.targetNodeId];
    if (!poleA || !poleB) return;

    const { midPoint } = computeRelationshipCurve(poleA, poleB, rel.curvatureOffset ?? -60);
    const parentId = draft.rootIds[0] ?? poleA.parentId ?? poleA.id;
    const parent = draft.nodes[parentId];
    if (!parent) return;

    const cleanA = poleA.text.replace(/\s+/g, ' ').trim().slice(0, 28);
    const cleanB = poleB.text.replace(/\s+/g, ' ').trim().slice(0, 28);
    const isDark =
      isDarkThemeId(draft.settings.themeId) ||
      isDarkBackgroundColor(draft.settings.backgroundColor);

    const synthColor = '#c50084';
    const synthNode = createChildNode({
      doc: draft,
      parentId: parent.id,
      kind: 'box',
      text: `✨ Синтез: ${cleanA} × ${cleanB}`,
      x: Math.round(midPoint.x),
      y: Math.round(midPoint.y - 54),
      branchColor: synthColor,
      boxShape: 'hexagon',
    });
    synthNode.pinned = true;
    synthNode.style.bold = true;
    synthNode.style.fillColor = tintForTheme(synthColor, isDark);
    synthNode.attachments.notesHtml = [
      '<p><strong>Узел диалектического синтеза / разрешения противоречия</strong></p>',
      `<p>Полюс А: <em>${cleanA}</em><br/>Полюс Б: <em>${cleanB}</em></p>`,
      '<ul>',
      '<li>Какую позитивную ценность полюса А нельзя потерять?</li>',
      '<li>Какую позитивную ценность полюса Б нельзя потерять?</li>',
      '<li>Как развести полюса во времени, пространстве, масштабе (ТРИЗ) или удерживать в динамике (Карта полярностей)?</li>',
      '</ul>',
    ].join('');

    const dialecticsAsset = registerMarkdownAssetInDoc(
      draft,
      '01-ul-consciousness/11-dialectical-thinking.md',
    );
    const polarityAsset = registerMarkdownAssetInDoc(
      draft,
      '01-ul-consciousness/12-polarity-thinking.md',
    );
    if (dialecticsAsset) attachFileRecordOnNode(synthNode, dialecticsAsset);
    if (polarityAsset) attachFileRecordOnNode(synthNode, polarityAsset);

    const dims = computeBoxDimensions(synthNode);
    synthNode.geometry.width = dims.width;
    synthNode.geometry.height = dims.height;

    draft.nodes[synthNode.id] = synthNode;
    parent.childrenIds.push(synthNode.id);
    synthesisNodeId = synthNode.id;

    draft.relationships = draft.relationships ?? [];
    draft.relationships.push(
      {
        id: createId(),
        sourceNodeId: poleA.id,
        targetNodeId: synthNode.id,
        label: 'Тезис → Синтез',
        color: synthColor,
        curvatureOffset: -35,
        style: { lineStyle: 'dotted', arrowEnds: 'end', strokeWidth: 2.2 },
      },
      {
        id: createId(),
        sourceNodeId: poleB.id,
        targetNodeId: synthNode.id,
        label: 'Антитезис → Синтез',
        color: synthColor,
        curvatureOffset: 35,
        style: { lineStyle: 'dotted', arrowEnds: 'end', strokeWidth: 2.2 },
      },
    );
  });

  if (synthesisNodeId) {
    params.editor.selectNode(synthesisNodeId);
  }
  return synthesisNodeId;
}
