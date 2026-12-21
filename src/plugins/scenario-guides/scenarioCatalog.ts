// SPDX-License-Identifier: Apache-2.0

import { applySmartLayoutInPlace } from '../../core/layout/smartLayout';
import { createChildNode, createEmptyMapDocument, createId } from '../../core/model/document';
import { CLEAN_V4_PALETTE } from '../../core/model/palettes';
import { businessMap, businessGuide, revenueGuide } from './businessMap';
import type {
  AttachedFile,
  BoxShape,
  MapDocument,
  NodeKind,
  QuadrantSlot,
  WorkspaceViewMode,
} from '../../core/model/types';
import type {
  GeneratedTemplateBundle,
  GuideBookContribution,
  TemplateCategory,
  TemplateComplexityTier,
  TemplateContribution,
} from '../../core/plugins/types';

const RAW_GUIDE_BOOKS = import.meta.glob('../../../docs/guides/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export function getRawGuideBookMarkdown(fileName: string): string {
  const suffix = `/docs/guides/${fileName}`;
  for (const [key, content] of Object.entries(RAW_GUIDE_BOOKS)) {
    if (key.endsWith(suffix) || key.endsWith(`/${fileName}`)) {
      return content;
    }
  }
  return '';
}

export const SCENARIO_GUIDE_BOOKS: GuideBookContribution[] = [
  {
    id: 'book-overview-matrix',
    title: 'Навигатор всех сценариев (6–85+ лет)',
    subtitle: 'Матрица по возрастам, целям, профессиям и 7 направлениям ВУЗов',
    emoji: '🧭',
    category: 'quickstart',
    audienceLabel: 'Все возрасты · Обзор за 2 мин',
    fileName: 'README.md',
    markdown: getRawGuideBookMarkdown('README.md'),
  },
  {
    id: 'book-kids-and-school',
    title: '01. Детям и школьникам (1–11 класс)',
    subtitle: 'Пересказ по картинкам, проекты, сочинения, тренажёр памяти ОГЭ/ЕГЭ',
    emoji: '🎒',
    category: 'learning',
    audienceLabel: '6–17 лет и родители',
    fileName: '01-kids-and-school.md',
    markdown: getRawGuideBookMarkdown('01-kids-and-school.md'),
  },
  {
    id: 'book-everyday-and-seniors',
    title: '02. Повседневная жизнь, семья и 60+',
    subtitle: 'Покупки, отпуск, ремонт, родословная семьи и карта здоровья без паролей',
    emoji: '🏡',
    category: 'life-and-family',
    audienceLabel: 'Семья и старшее поколение 60–85+',
    fileName: '02-everyday-life-and-seniors.md',
    markdown: getRawGuideBookMarkdown('02-everyday-life-and-seniors.md'),
  },
  {
    id: 'book-crafts-garden-creativity',
    title: '03. Сад, ремёсла, навыки и творчество',
    subtitle: 'Участок и севооборот садовода, мудборды художника, сюжеты и дерево навыка',
    emoji: '🌱',
    category: 'creativity-and-crafts',
    audienceLabel: 'Садовники, мастера, авторы',
    fileName: '03-crafts-garden-and-creativity.md',
    markdown: getRawGuideBookMarkdown('03-crafts-garden-and-creativity.md'),
  },
  {
    id: 'book-work-sales-business-teaching',
    title: '04. Продажи, бизнес и преподавание',
    subtitle: 'Пульт возражений на звонке, запуск дела, узкое звено TOC, живой урок учителя',
    emoji: '💼',
    category: 'work-and-business',
    audienceLabel: 'Продавцы, бизнес, учителя',
    fileName: '04-work-sales-business-and-teaching.md',
    markdown: getRawGuideBookMarkdown('04-work-sales-business-and-teaching.md'),
  },
  {
    id: 'book-problems-conflicts-invention',
    title: '05. Сложные проблемы, конфликты и ТРИЗ',
    subtitle: 'Маршрут анти-паники, мирный синтез в споре (NVC) и формула изобретения ИКР',
    emoji: '🕊️',
    category: 'problem-and-conflict',
    audienceLabel: 'Медиация, решения, изобретатели',
    fileName: '05-problem-solving-conflicts-and-invention.md',
    markdown: getRawGuideBookMarkdown('05-problem-solving-conflicts-and-invention.md'),
  },
  {
    id: 'book-university-and-science',
    title: '06. Университеты (7 кластеров) и наука',
    subtitle: 'От лекции первокурсника и Горизонта до диссертации, права, медицины и R&D',
    emoji: '🔬',
    category: 'science-and-invention',
    audienceLabel: 'Студенты, аспиранты, профессора',
    fileName: '06-university-and-science.md',
    markdown: getRawGuideBookMarkdown('06-university-and-science.md'),
  },
  {
    id: 'book-cothinking-and-ai-centaur',
    title: '07. Со-мышление в Круге и Кентавр-ИИ',
    subtitle:
      'Мы-Намерение, Личные поляны, первоисточники в Split-Screen, голос, документы из ветви и Студия линз',
    emoji: '⚭',
    category: 'quickstart',
    audienceLabel: 'Команды, семьи, учёные и авторы',
    fileName: '07-cothinking-and-ai-centaur.md',
    markdown: getRawGuideBookMarkdown('07-cothinking-and-ai-centaur.md'),
  },
  {
    id: 'book-business-map',
    title: '08. Пространство бизнеса',
    subtitle: 'Девять областей, пять вопросов и семь ролей ИИ-сомыслителя',
    emoji: '🧭',
    category: 'work-and-business',
    audienceLabel: 'Владелец и команда',
    fileName: businessGuide,
    markdown: getRawGuideBookMarkdown(businessGuide),
  },
  {
    id: 'book-new-revenue',
    title: '09. Новый источник дохода',
    subtitle: 'От слов клиента и готовой наработки до платного пилота',
    emoji: '🌱',
    category: 'work-and-business',
    audienceLabel: 'Предприниматели и команды продаж',
    fileName: revenueGuide,
    markdown: getRawGuideBookMarkdown(revenueGuide),
  },
];

interface BranchBlueprint {
  key?: string;
  text: string;
  kind?: Exclude<NodeKind, 'central'>;
  boxShape?: BoxShape;
  color?: string;
  side: 'right' | 'left';
  quadrantSlot?: QuadrantSlot;
  collapsed?: boolean;
  notesHtml?: string;
  children?: Array<{
    key?: string;
    text: string;
    kind?: Exclude<NodeKind, 'central'>;
    boxShape?: BoxShape;
    notesHtml?: string;
  }>;
}

interface RelationshipBlueprint {
  fromKey: string;
  toKey: string;
  label: string;
  color: string;
  curvatureOffset?: number;
}

export interface ScenarioGuideSpec {
  id: string;
  label: string;
  badge: string;
  emoji: string;
  accentColor: string;
  category: TemplateCategory;
  complexity: TemplateComplexityTier;
  audienceLabel: string;
  recommendsComfortMode?: boolean;
  recommendedTrackId?: string;
  initialViewMode: WorkspaceViewMode;
  mapTitle: string;
  rootText: string;
  rootNotesHtml: string;
  horizonIntention?: string;
  companionBookFile: string;
  quickSheetFileName: string;
  quickSheetTitle: string;
  quickSheetMarkdown: string;
  largeTypography?: boolean;
  branches: BranchBlueprint[];
  relationships?: RelationshipBlueprint[];
}

export function attachMarkdownFilesToRoot(params: {
  doc: MapDocument;
  assetBlobs: Record<string, Uint8Array>;
  files: Array<{ fileName: string; markdown: string }>;
}): void {
  const { doc, assetBlobs, files } = params;
  const rootId = doc.rootIds[0];
  if (!rootId || !doc.nodes[rootId]) return;
  const root = doc.nodes[rootId]!;
  const encoder = new TextEncoder();
  const attached: AttachedFile[] = [];

  for (const item of files) {
    if (!item.markdown.trim()) continue;
    const bytes = encoder.encode(item.markdown);
    const assetId = createId();
    assetBlobs[assetId] = bytes;
    doc.assets[assetId] = {
      id: assetId,
      mimeType: 'text/markdown;charset=utf-8',
      byteSize: bytes.byteLength,
      originalName: item.fileName,
    };
    attached.push({
      id: createId(),
      assetId,
      name: item.fileName,
      mimeType: 'text/markdown;charset=utf-8',
      byteSize: bytes.byteLength,
    });
  }

  if (attached.length > 0) {
    root.attachments.attachedFiles = [...attached, ...(root.attachments.attachedFiles ?? [])];
  }
}

export function buildScenarioGuideBundle(
  spec: ScenarioGuideSpec,
  fullBookMd = getRawGuideBookMarkdown(spec.companionBookFile),
): GeneratedTemplateBundle {
  const doc = createEmptyMapDocument(spec.mapTitle);
  const assetBlobs: Record<string, Uint8Array> = {};

  doc.settings.viewMode = spec.initialViewMode;
  doc.settings.palette = [...CLEAN_V4_PALETTE];
  if (spec.largeTypography) {
    doc.settings.levelFontSizes = [28, 20, 17, 15, 14];
  }
  if (spec.horizonIntention) {
    doc.meta.horizon = {
      intention: spec.horizonIntention,
      possibilities: [],
    };
  }

  const rootId = doc.rootIds[0]!;
  const root = doc.nodes[rootId]!;
  root.text = spec.rootText;
  root.style.branchColor = spec.accentColor;
  root.style.fontSize = spec.largeTypography ? 28 : 24;
  root.geometry = {
    x: 0,
    y: 0,
    width: spec.largeTypography ? 280 : 250,
    height: spec.largeTypography ? 132 : 118,
  };
  root.attachments.notesHtml = spec.rootNotesHtml;

  const keyToNodeId = new Map<string, string>();
  keyToNodeId.set('root', rootId);

  const rightBranches = spec.branches.filter((b) => b.side === 'right');
  const leftBranches = spec.branches.filter((b) => b.side === 'left');

  const mountSide = (items: BranchBlueprint[], signX: 1 | -1) => {
    const stepY = 128;
    const startY = -((items.length - 1) * stepY) / 2;
    items.forEach((bp, idx) => {
      const y = Math.round(startY + idx * stepY);
      const x = signX * 265;
      const node = createChildNode({
        doc,
        parentId: rootId,
        kind: bp.kind ?? 'organic',
        boxShape: bp.boxShape,
        text: bp.text,
        x,
        y,
        branchColor: bp.color,
      });
      node.style.bold = true;
      if (bp.quadrantSlot) node.geometry.quadrantSlot = bp.quadrantSlot;
      if (bp.notesHtml) {
        node.attachments.notesHtml = bp.notesHtml;
      }
      doc.nodes[node.id] = node;
      root.childrenIds.push(node.id);
      if (bp.key) {
        keyToNodeId.set(bp.key, node.id);
      }

      const children = bp.children ?? [];
      const childStepY = 56;
      const childStartY = y - ((children.length - 1) * childStepY) / 2;
      children.forEach((sub, cIdx) => {
        const leaf = createChildNode({
          doc,
          parentId: node.id,
          kind: sub.kind ?? 'organic',
          boxShape: sub.boxShape,
          text: sub.text,
          x: x + signX * 225,
          y: Math.round(childStartY + cIdx * childStepY),
          branchColor: node.style.branchColor,
        });
        if (sub.notesHtml) {
          leaf.attachments.notesHtml = sub.notesHtml;
        }
        doc.nodes[leaf.id] = leaf;
        node.childrenIds.push(leaf.id);
        if (sub.key) {
          keyToNodeId.set(sub.key, leaf.id);
        }
      });

      if (bp.collapsed && node.childrenIds.length > 0) {
        node.collapsed = true;
      }
    });
  };

  mountSide(rightBranches, 1);
  mountSide(leftBranches, -1);

  applySmartLayoutInPlace(doc);

  for (const relBp of spec.relationships ?? []) {
    const sourceNodeId = keyToNodeId.get(relBp.fromKey);
    const targetNodeId = keyToNodeId.get(relBp.toKey);
    if (!sourceNodeId || !targetNodeId) continue;
    if (!doc.relationships) {
      doc.relationships = [];
    }
    doc.relationships.push({
      id: createId(),
      sourceNodeId,
      targetNodeId,
      label: relBp.label,
      color: relBp.color,
      curvatureOffset: relBp.curvatureOffset ?? 44,
    });
  }

  attachMarkdownFilesToRoot({
    doc,
    assetBlobs,
    files: [
      {
        fileName: spec.quickSheetFileName,
        markdown: spec.quickSheetMarkdown,
      },
      ...(fullBookMd
        ? [
            {
              fileName: spec.companionBookFile,
              markdown: fullBookMd,
            },
          ]
        : []),
    ],
  });

  return { document: doc, assetBlobs };
}

export const SCENARIO_GUIDE_SPECS: ScenarioGuideSpec[] = [
  {
    id: 'guide-kids-homework',
    label: 'Домашняя работа и пересказ',
    badge: 'Школа · Картинки и самопроверка +N',
    emoji: '🎒',
    accentColor: '#f59e0b',
    category: 'learning',
    complexity: 'beginner',
    audienceLabel: '1–6 класс · 10 мин',
    recommendsComfortMode: true,
    recommendedTrackId: 'core-basics-60s',
    initialViewMode: 'organic',
    largeTypography: true,
    mapTitle: 'Домашняя работа: Пересказ и проект',
    rootText: '📖 Название рассказа или темы',
    rootNotesHtml:
      '<p><strong>Привет!</strong> Дважды щёлкни по центральной теме, напиши название параграфа или сказки и заполни цветные веточки по 1–2 слова.</p>',
    companionBookFile: '01-kids-and-school.md',
    quickSheetFileName: '01-шпаргалка-домашка-и-пересказ.md',
    quickSheetTitle: 'Шпаргалка: Домашняя работа и пересказ за 10 минут',
    quickSheetMarkdown: `# 🎒 Домашняя работа и пересказ без зубрёжки

> 💡 **Совет для родителей и младших школьников:** нажмите кнопку **«👓 Крупный режим»** сверху — все кружки и кнопки станут большими и с понятными подписями!

## Три простых шага на холсте слева:

1. **Поменяйте серединку:** дважды кликните по центральному овалу (или нажмите \`F2\`) и напишите название сказки, рассказа или темы по «Окружающему миру».
2. **Пишите коротко — по 1–2 слова на веточке:**
   - не переписывайте длинные предложения из учебника!
   - нажмите **\`Tab\`**, чтобы вырастить маленькую веточку-деталь, и перетащите на ветку весёлую картинку или эмодзи (\`••• → Вложения\`).
3. **Секрет быстрого запоминания:**
   - нажмите кружочек **\`−\`** у главных веток, чтобы спрятать подсказки в кружки **\`+2\`**;
   - перескажите историю своими словами, глядя только на главные ветки, и открывайте \`+2\` для проверки!
   - для красивого показа в классе нажмите **\`F5\` (Слайд-шоу)**.

*(Во второй вкладке сверху открыта полная книга рецептов для школы и экзаменов.)*
`,
    branches: [
      {
        text: '🌟 1. С чего всё началось',
        color: '#ea580c',
        side: 'right',
        children: [
          { text: 'Кто главный герой?' },
          { text: 'Где и когда?' },
        ],
      },
      {
        text: '⚡ 2. Главное событие',
        color: '#0284c7',
        side: 'right',
        children: [
          { text: 'Что случилось?' },
          { text: 'Трудность или загадка' },
        ],
      },
      {
        text: '🏆 3. Чем закончилось',
        color: '#059669',
        side: 'left',
        children: [
          { text: 'Как решили задачу' },
          { text: 'Главный вывод / мораль' },
        ],
      },
      {
        text: '💡 4. Удивительный факт',
        kind: 'box',
        boxShape: 'rounded',
        color: '#7c3aed',
        side: 'left',
        children: [{ text: 'Что запомнилось больше всего' }],
      },
    ],
  },
  {
    id: 'guide-exam-and-feynman',
    label: 'Экзамен, лекция и новая тема',
    badge: 'ОГЭ / ЕГЭ / Сессия · Метод Фейнмана',
    emoji: '🎓',
    accentColor: '#0284c7',
    category: 'learning',
    complexity: 'professional',
    audienceLabel: '8–11 класс и ВУЗ · 25 мин',
    initialViewMode: 'speed',
    mapTitle: 'Разбор темы к экзамену (Метод Фейнмана)',
    rootText: '🎓 Тема билета или лекции',
    horizonIntention: 'Понять тему до сути без зубрёжки и увидеть, где её применить',
    rootNotesHtml:
      '<p>Объясните тему простыми словами (Метод Фейнмана), прикрепите PDF учебника через 📎 и проверьте память сворачиванием <code>Alt + 1</code>.</p>',
    companionBookFile: '01-kids-and-school.md',
    quickSheetFileName: '02-шпаргалка-экзамен-и-фейнман.md',
    quickSheetTitle: 'Шпаргалка: Выучить сложную тему по методу Фейнмана',
    quickSheetMarkdown: `# 🎓 Экзамен, лекция и новая тема в 3 раза быстрее

1. **Прикрепите учебник или статью рядом (\`📎\`):** откройте правый **Инспектор → Контент** и добавьте \`.pdf\` или \`.md\` конспект — выделяйте важные определения справа и нажимайте **\`В побег\`**, чтобы перенести их на карту с точным якорем источника!
2. **Правило Ричарда Фейнмана (и «Сократовский наставник»):** формулируйте каждую капсулу своими словами так, чтобы её понял десятилетний школьник. Если подключён локальный помощник (\`Ollama\`), включите в **\`⚭ Круг → 🎛 Студия\`** архетип **«Сократовский наставник»** — он не выдаёт шпаргалку, а тренирует понимание вопросами в \`✦ Диалоге у ветви\`.
3. **Тренажёр активного припоминания:**
   - нажмите **\`Alt + 1\`**, чтобы свернуть все ответы в счётчики \`+2\`;
   - назовите содержимое каждой ветки вслух по памяти и раскройте для проверки;
   - переключитесь сверху в режим **\`Радиус\`**, чтобы увидеть общее колесо готовности к экзамену.
4. **Загляните за экзамен (\`✧ Горизонт\`):** нажмите на компас Горизонта в шапке и запишите 1–2 идеи, где это знание пригодится вам в реальном проекте.
`,
    branches: [
      {
        text: '💡 Суть простыми словами',
        color: '#0284c7',
        side: 'right',
        children: [
          { text: 'Зачем это вообще нужно?' },
          { text: 'Жизненная аналогия / образ' },
        ],
      },
      {
        text: '⚙️ Ключевые законы и формулы',
        color: '#7c3aed',
        side: 'right',
        children: [
          { text: 'Определение / Формула 1' },
          { text: 'Условия применимости' },
        ],
      },
      {
        text: '🧪 Типовая задача / Кейс',
        color: '#059669',
        side: 'left',
        children: [
          { text: 'Пример разбора шаг за шагом' },
          { text: 'Частая ловушка на экзамене' },
        ],
      },
      {
        text: '🔥 Что ещё путаю (повторить)',
        kind: 'box',
        boxShape: 'callout',
        color: '#dc2626',
        side: 'left',
        children: [{ text: 'Проверить по учебнику в 📎' }],
      },
    ],
  },
  {
    id: 'guide-trip-and-shopping',
    label: 'Покупки, бюджет или поездка',
    badge: 'Быт без суеты · Пузыри → Чеклист 1.2.3.',
    emoji: '🧳',
    accentColor: '#059669',
    category: 'life-and-family',
    complexity: 'everyday',
    audienceLabel: 'Дом и путешествия · 5–10 мин',
    initialViewMode: 'organic',
    mapTitle: 'План поездки и покупок без забытых мелочей',
    rootText: '✈️ Поездка / Большие сборы',
    rootNotesHtml:
      '<p>Переключитесь в <strong>Пузыри</strong> для быстрой выгрузки всего что вспомнилось, прикрепите PDF-билеты в 📎 и сворачивайте готовые ветки кнопкой <code>−</code>.</p>',
    companionBookFile: '02-everyday-life-and-seniors.md',
    quickSheetFileName: '03-шпаргалка-покупки-и-поездка.md',
    quickSheetTitle: 'Шпаргалка: Сборы, покупки и поездка за 10 минут',
    quickSheetMarkdown: `# 🧳 Покупки, бюджет или поездка без забытых мелочей

1. **Выгрузите мелочи из головы (или голосом):** переключите верхний ряд в режим **\`Пузыри\` (\`Поток\`)**, накидайте через \`Enter\` всё, что нельзя забыть — или нажмите внизу **\`🎙 Голос → ✂ Нарезать\`**, просто продиктовав список вслух, — и вернитесь **\`В карту →\`**.
2. **Держите билеты и брони офлайн (\`📎\`):** прикрепите PDF билетов, страховки или список покупок к ветке *«Документы и билеты»* — они сохранятся внутри файла \`.omx\` и откроются без интернета.
3. **Порядок обхода \`1. 2. 3.\` и готовый чеклист:** выделите ветки с зажатым \`Shift\` и нажмите **\`1. 2. 3.\`** в нижней панели, а через **\`••• → 📄 В документ → План действий\`** соберите чистый список с галочками за 1 секунду.
4. **Сворачивайте готовое:** собрали чемодан — нажмите \`−\` на ветке, чтобы на экране оставались только невыполненные дела. Для совместных сборов с семьёй откройте **\`⚭ Круг\`**.
`,
    branches: [
      {
        text: '📄 1. Документы и билеты',
        color: '#0284c7',
        side: 'right',
        children: [
          { text: 'Паспорта и страховка' },
          { text: 'Билеты и бронь (прикрепить 📎)' },
        ],
      },
      {
        text: '🛒 2. Докупить заранее',
        color: '#059669',
        side: 'right',
        children: [
          { text: 'Аптечка в дорогу' },
          { text: 'Продукты / подарки' },
        ],
      },
      {
        text: '🎒 3. Собрать в чемодан',
        color: '#ea580c',
        side: 'left',
        children: [
          { text: 'Одежда по погоде' },
          { text: 'Зарядки и пауэрбанк' },
        ],
      },
      {
        text: '🏠 4. Перед выходом из дома',
        kind: 'box',
        boxShape: 'rounded',
        color: '#7c3aed',
        side: 'left',
        children: [
          { text: 'Перекрыть воду и окна' },
          { text: 'Полить цветы' },
        ],
      },
    ],
  },
  {
    id: 'guide-seniors-family-health',
    label: 'Родословная, память семьи и здоровье',
    badge: '60+ · Крупно, без паролей и облаков',
    emoji: '🌳',
    accentColor: '#0f766e',
    category: 'life-and-family',
    complexity: 'beginner',
    audienceLabel: '60–85+ и вся семья · Спокойный ритм',
    recommendsComfortMode: true,
    initialViewMode: 'organic',
    largeTypography: true,
    mapTitle: 'Книга памяти нашей семьи и важные записи',
    rootText: '🌳 Наша семья: история и забота',
    rootNotesHtml:
      '<p>Крупная спокойная карта без паролей и интернета. Нажмите <strong>Ctrl+Z</strong>, чтобы отменить любое случайное действие, и <strong>Ctrl+S</strong>, чтобы сохранить семейный архив на компьютер.</p>',
    companionBookFile: '02-everyday-life-and-seniors.md',
    quickSheetFileName: '04-шпаргалка-родословная-и-здоровье-60+.md',
    quickSheetTitle: 'Путеводитель: Книга семьи и памятка здоровья (60+)',
    quickSheetMarkdown: `# 🌳 Семейная книга памяти и памятка здоровья (60+)

> 👓 **Для комфорта глаз:** нажмите кнопку **«👓 Крупный режим»** сверху (или в меню \`🎨 Вид\`) — все кнопки станут большими и с русскими подписями.

## Главное, чтобы чувствовать себя спокойно:
- **Никаких паролей и регистраций:** всё, что вы пишете, автоматически сохраняется прямо на вашем компьютере.
- **Ничего нельзя случайно сломать:** если нажали не туда, нажмите **\`Ctrl + Z\`** — программа отменит до 150 шагов назад!

## Как заполнять карту слева:
1. **Ветви рода (можно надиктовать голосом!):** дважды щёлкните по ветке, напишите имя, годы жизни, а во вкладке **Инспектор → Контент** справа прикрепите старую фотографию и запишите историю жизни для внуков (или надиктуйте рассказ в режиме **\`Пузыри → 🎙 Голос\`**).
2. **Блок здоровья и визита к врачу (\`🔒 Без AI\`):** записывайте ежедневные препараты и вопросы к следующему приёму — через **\`••• → 📄 В документ → Резюме\`** можно за секунду собрать чистую текстовую памятку или распечатать карту на 1 листе (**Экспорт → Печать / PDF**).
3. **Сохранить подарок семье:** нажмите **\`Ctrl + S\`** — скачается один файл \`.omx\` со всеми фото и рассказами.
`,
    branches: [
      {
        text: '👵 Ветвь маминой семьи',
        kind: 'box',
        boxShape: 'rounded',
        color: '#0f766e',
        side: 'right',
        children: [
          { text: 'Имена, годы и родной край' },
          { text: 'Любимая семейная история' },
        ],
      },
      {
        text: '👴 Ветвь папиной семьи',
        kind: 'box',
        boxShape: 'rounded',
        color: '#0284c7',
        side: 'right',
        children: [
          { text: 'Профессии и судьбы предков' },
          { text: 'Старые фотографии' },
        ],
      },
      {
        text: '🍲 Традиции и рецепты дома',
        kind: 'box',
        boxShape: 'note',
        color: '#d97706',
        side: 'left',
        children: [{ text: 'Что передать детям и внукам' }],
      },
      {
        text: '💊 Памятка здоровья и врачу',
        kind: 'box',
        boxShape: 'rounded',
        color: '#dc2626',
        side: 'left',
        children: [
          { text: 'Утро / Вечер: что принимаю' },
          { text: 'Вопросы на ближайший приём' },
        ],
      },
    ],
  },
  {
    id: 'guide-garden-season',
    label: 'Сад, участок и календарь сезона',
    badge: 'Садовнику · Севооборот и соседство культур',
    emoji: '🌱',
    accentColor: '#16a34a',
    category: 'creativity-and-crafts',
    complexity: 'everyday',
    audienceLabel: 'Садовники и дачники · 15 мин',
    initialViewMode: 'organic',
    mapTitle: 'План сада, грядок и сезонных работ',
    rootText: '🌱 Мой участок и сезон',
    horizonIntention: 'Здоровый сад без лишней химии и учёт лучших сортов по годам',
    rootNotesHtml:
      '<p>Записывайте сорта и историю грядок, соединяйте дружественные культуры зелёными стрелками и смотрите годовой круг в режиме <strong>Радиус</strong>.</p>',
    companionBookFile: '03-crafts-garden-and-creativity.md',
    quickSheetFileName: '05-шпаргалка-садовнику-и-фермеру.md',
    quickSheetTitle: 'Шпаргалка садовника: участок, севооборот и сезон',
    quickSheetMarkdown: `# 🌱 План участка, севооборот и календарь садовода

1. **Зоны и история грядок:** под каждой грядкой записывайте, что росло в прошлом году и какой сорт показал лучший вкус/урожай (можно прикрепить фото пакетика семян прямо на ветку!).
2. **Зелёные и красные стрелки соседства:** на карте уже проведена зелёная дуга дружбы *«Морковь ↔ Лук»*. Чтобы провести свою связь, откройте серый кружок **\`•••\` → лаймовая плитка связи**.
3. **Круг четырёх сезонов:** переключите вид сверху на **\`Радиус\`** — ваши грядки и сезонные работы развернутся в наглядное годовое колесо!
`,
    branches: [
      {
        text: '🍅 Теплица и тёплые грядки',
        color: '#dc2626',
        side: 'right',
        children: [
          { key: 'tomato', text: 'Томаты и базилик (лучшие сорта)' },
          { text: 'Перцы · полив и мульча' },
        ],
      },
      {
        text: '🥕 Открытые грядки (Севооборот)',
        color: '#ea580c',
        side: 'right',
        children: [
          { key: 'carrot', text: 'Грядка 1: Морковь (после бобовых)' },
          { key: 'onion', text: 'Грядка 2: Лук и чеснок' },
        ],
      },
      {
        text: '🍎 Сад и ягодные кустарники',
        color: '#16a34a',
        side: 'left',
        children: [
          { text: 'Весенняя обрезка и прививка' },
          { text: 'Смородина, малина, клубника' },
        ],
      },
      {
        text: '🗓️ Календарь работ по сезонам',
        color: '#0284c7',
        side: 'left',
        children: [
          { text: 'Весна: рассада и почва' },
          { text: 'Осень: сидераты и укрытие' },
        ],
      },
    ],
    relationships: [
      {
        fromKey: 'carrot',
        toKey: 'onion',
        label: 'Дружат: защищают от вредителей',
        color: '#16a34a',
        curvatureOffset: 52,
      },
    ],
  },
  {
    id: 'guide-creative-worldbuilding',
    label: 'Мудборд, сюжет и мир произведения',
    badge: 'Художнику и автору · Образы, герои и арки',
    emoji: '🎨',
    accentColor: '#db2777',
    category: 'creativity-and-crafts',
    complexity: 'professional',
    audienceLabel: 'Художники, писатели, геймдизайн',
    initialViewMode: 'organic',
    mapTitle: 'Творческий замысел: Стиль, Мир и Сюжет',
    rootText: '🎨 Замысел картины / книги / игры',
    rootNotesHtml:
      '<p>Вставляйте референсы картинок через <code>Cmd/Ctrl+V</code>, набрасывайте свободные образы через <code>Alt + двойной клик</code> (листки-кластеры) и соединяйте героев линиями конфликтов.</p>',
    companionBookFile: '03-crafts-garden-and-creativity.md',
    quickSheetFileName: '06-шпаргалка-художнику-и-автору.md',
    quickSheetTitle: 'Шпаргалка творца: мудборд, персонажи и композиция',
    quickSheetMarkdown: `# 🎨 Живой мудборд, «Библия мира» и драматургия

1. **Раскладывайте визуальные референсы прямо на холсте:** скопируйте любую картинку и нажмите **\`Cmd/Ctrl + V\`** — у иллюстрации на холсте есть угловые ручки масштаба и верхняя ручка свободного поворота!
2. **Свободные листки вдохновения (\`🗒\`):** сделайте **\`Alt + двойной клик\`** в пустом поле холста, чтобы записать мимолётную метафору или диалог без привязки к дереву. Сближенные листки сами соберутся в живое облако-кластер.
3. **Несколько центров (\`MultiMaps\`):** нажмите значок мишени в шапке, чтобы поставить рядом второй центр (например, отдельно *«Визуальный мир»* и отдельно *«Паутина героев»*).
`,
    branches: [
      {
        text: '✨ Атмосфера и палитра (Мудборд)',
        color: '#db2777',
        side: 'right',
        children: [
          { text: 'Свет, цвет и фактура (вставьте фото)' },
          { text: 'Главное чувство зрителя' },
        ],
      },
      {
        text: '🌍 Законы и детали мира',
        color: '#7c3aed',
        side: 'right',
        children: [
          { text: 'Ключевая локация' },
          { text: 'Тайна или правило среды' },
        ],
      },
      {
        text: '🎭 Герои и внутренний конфликт',
        color: '#ea580c',
        side: 'left',
        children: [
          { key: 'hero', text: 'Протагонист: чего хочет vs чего боится' },
          { key: 'antagonist', text: 'Антагонист / Тень: его своя правда' },
        ],
      },
      {
        text: '🎬 Композиция / Сюжетная арка',
        color: '#0284c7',
        side: 'left',
        children: [
          { text: 'Завязка и точка невозврата', kind: 'box', boxShape: 'diamond' },
          { text: 'Кульминация и послевкусие' },
        ],
      },
    ],
    relationships: [
      {
        fromKey: 'hero',
        toKey: 'antagonist',
        label: 'Столкновение ценностей',
        color: '#db2777',
        curvatureOffset: -54,
      },
    ],
  },
  {
    id: 'guide-sales-objections',
    label: 'Живые переговоры и возражения',
    badge: 'Продавцу · Ответ на звонке в 1 клик (+N)',
    emoji: '📞',
    accentColor: '#0284c7',
    category: 'work-and-business',
    complexity: 'professional',
    audienceLabel: 'Продажи, риелторы, B2B · На звонке',
    initialViewMode: 'speed',
    mapTitle: 'Пульт переговоров и отработки возражений',
    rootText: '📞 Переговоры с клиентом',
    rootNotesHtml:
      '<p>Ветки возражений справа специально <strong>свёрнуты в +3</strong>: кликните по нужному возражению прямо во время разговора, чтобы за 0.5 секунды увидеть точный вопрос и аргумент!</p>',
    companionBookFile: '04-work-sales-business-and-teaching.md',
    quickSheetFileName: '07-шпаргалка-продавцу-и-переговорщику.md',
    quickSheetTitle: 'Шпаргалка продавца: живой пульт звонка и возражений',
    quickSheetMarkdown: `# 📞 Живая приборная панель переговоров (вместо 10 страниц скрипта)

Обратите внимание на правую сторону карты: ветки частых возражений уже аккуратно **свёрнуты в пилюли \`+3\`**!

1. **Мгновенная реакция на звонке:** клиент произносит *«Дорого»* или *«Нам нужно подумать»* — вы делаете **один клик по \`+3\`** у этой фразы и сразу видите 3 короткие опоры: *Присоединение → Уточняющий вопрос → Факт/Кейс*.
2. **Свернуть всё обратно перед следующим звонком:** нажмите **\`Alt + 1\`** (или \`Alt + 2\`).
3. **Карта конкретной сделки:** записывайте ответы клиента прямо в левые ветки *«Диагностика задачи»*, а после встречи выгрузите готовое резюме договорённостей в **Markdown / PDF**!
`,
    branches: [
      {
        text: '💰 Возражение: «Дорого / Нет бюджета»',
        color: '#dc2626',
        side: 'right',
        collapsed: true,
        children: [
          { text: '1. Понимаю, бюджет важно защитить' },
          { text: '2. С чем именно сравниваете: с ценой или ценой простоя?' },
          { text: '3. Кейс окупаемости за 2 месяца' },
        ],
      },
      {
        text: '⏳ Возражение: «Нам надо подумать»',
        color: '#ea580c',
        side: 'right',
        collapsed: true,
        children: [
          { text: '1. Конечно, решение серьёзное' },
          { text: '2. Какой один вопрос остался не до конца ясным?' },
          { text: '3. Короткий пилот без риска на 7 дней' },
        ],
      },
      {
        text: '🔄 Возражение: «Уже есть поставщик»',
        color: '#7c3aed',
        side: 'right',
        collapsed: true,
        children: [
          { text: '1. Отлично, не предлагаем ломать то, что работает' },
          { text: '2. Чего не хватает текущему решению в пиковые дни?' },
          { text: '3. Подстрахуем как резервный контур на 1 задаче' },
        ],
      },
      {
        text: '🎯 1. Диагностика боли клиента',
        color: '#0284c7',
        side: 'left',
        children: [
          { text: 'Главная цель клиента сейчас' },
          { text: 'Сколько стоит нерешённая проблема?' },
        ],
      },
      {
        text: '🤝 2. Следующий твёрдый шаг',
        kind: 'box',
        boxShape: 'rounded',
        color: '#059669',
        side: 'left',
        children: [{ text: 'Дата, ответственный и артефакт' }],
      },
    ],
  },
  { ...businessMap, quickSheetMarkdown: getRawGuideBookMarkdown(revenueGuide) },
  {
    id: 'guide-business-launch-toc',
    label: 'Запуск дела, узкое звено и риски',
    badge: 'Бизнесмену · Узкое горлышко TOC и Pre-mortem',
    emoji: '🚀',
    accentColor: '#7c3aed',
    category: 'work-and-business',
    complexity: 'professional',
    audienceLabel: 'Предприниматели и лидеры · 25 мин',
    recommendedTrackId: 'aqal-2min',
    initialViewMode: 'organic',
    mapTitle: 'Стратегия запуска, узкое звено и краш-тест рисков',
    rootText: '🚀 Наш продукт / Бизнес-решение',
    horizonIntention: 'Устойчивая прибыль и ясный фокус на главном ограничении роста',
    rootNotesHtml:
      '<p>Найдите одно узкое горлышко прибыли (TOC), проведите честный Pre-mortem рисков до вложения денег и включите оптику <strong>🧭 AQAL</strong> для проверки слепых пятен.</p>',
    companionBookFile: '04-work-sales-business-and-teaching.md',
    quickSheetFileName: '08-шпаргалка-бизнесмену-запуск-и-риски.md',
    quickSheetTitle: 'Шпаргалка предпринимателя: Ценность, Узкое звено и Pre-mortem',
    quickSheetMarkdown: `# 🚀 Запуск дела, поиск узкого горлышка и защита от провала

1. **За какую работу платит клиент (\`JTBD\`):** сформулируйте на первой ветке не функции товара, а реальную жизненную задачу и экономию нервов покупателя.
2. **Одно «Узкое звено» по Голдратту (\`TOC\`):** скорость всего бизнеса равна самому узкому месту в цепочке *Трафик → Продажа → Исполнение → Повторная покупка*. Найдите это **одно** звено и направьте туда 80% ресурса недели.
3. **Прививка от розовых очков (\`Pre-mortem\`):** честно допишите ветку *«Прошёл год, проект провалился — 3 главные причины»* и рядом добавьте дешёвую страховку уже сегодня.
4. **Проверка на слепые пятна:** включите в центральном меню **\`🧭 Оптика → AQAL\`**, а для защиты перед партнёрами запустите **\`Слайд-шоу (F5)\`**.
`,
    branches: [
      {
        text: '💎 Ценность и экономика единицы',
        color: '#059669',
        side: 'right',
        children: [
          { text: 'Какую острую боль снимаем (JTBD)' },
          { text: 'Чек, себестоимость и маржа' },
        ],
      },
      {
        text: '🔥 Узкое горлышко потока (TOC)',
        kind: 'box',
        boxShape: 'hexagon',
        color: '#ea580c',
        side: 'right',
        children: [
          { text: 'Что сильнее всего тормозит рост прямо сейчас?' },
          { text: '1 рычаг расшивки на этой неделе' },
        ],
      },
      {
        text: '🛡️ Краш-тест Pre-mortem (Риски)',
        kind: 'box',
        boxShape: 'callout',
        color: '#dc2626',
        side: 'left',
        children: [
          { text: 'Почему проект мог бы закрыться через 6 мес?' },
          { text: 'Дешёвый тест гипотезы за 3 дня' },
        ],
      },
      {
        text: '🤝 Команда и первые 10 клиентов',
        color: '#7c3aed',
        side: 'left',
        children: [
          { text: 'Где возьмём первых платящих клиентов' },
          { text: 'Зоны ответственности партнёров' },
        ],
      },
    ],
  },
  {
    id: 'guide-teacher-live-lesson',
    label: 'Живой урок за 10 минут',
    badge: 'Учителю · Раскрытие на доске и Spotlight',
    emoji: '🧑‍🏫',
    accentColor: '#0d9488',
    category: 'work-and-business',
    complexity: 'everyday',
    audienceLabel: 'Учителя, репетиторы, лекторы',
    initialViewMode: 'organic',
    largeTypography: true,
    mapTitle: 'План и живая доска урока',
    rootText: '🧑‍🏫 Тема сегодняшнего урока',
    rootNotesHtml:
      '<p>Перед классом нажмите <code>Alt + 1</code> (свернуть до главных вопросов) и открывайте ветки <code>+N</code> вместе с учениками, подсвечивая текущий блок лучом <code>Alt + F</code>!</p>',
    companionBookFile: '04-work-sales-business-and-teaching.md',
    quickSheetFileName: '09-шпаргалка-учителю-живой-урок.md',
    quickSheetTitle: 'Шпаргалка учителя: живая доска вместо скучных слайдов',
    quickSheetMarkdown: `# 🧑‍🏫 Живой урок на экране проектора или онлайн-звонке

В отличие от PowerPoint, где на 7-м слайде класс уже забыл 2-й, на карте ученики **всегда видят целую картину темы**!

1. **Интрига перед началом урока:** нажмите **\`Alt + 1\`** — все подпункты спрячутся в кружки **\`+2\`**. Сначала задайте вопрос классу, выслушайте гипотезы и только потом кликните на \`+2\`, раскрывая ветку!
2. **Удержание внимания класса (\`Alt + F\`):** включите в правом верхнем углу **«Кокон внимания → Луч фокуса (Spotlight)»** — объясняемая ветвь будет ярко подсвечена, а остальные мягко приглушены.
3. **Готовый конспект в чат класса:** в конце урока нажмите \`Alt + 0\` (развернуть всё) и выгрузите **\`PNG (HiDPI)\` или \`PDF\`**.
`,
    branches: [
      {
        text: '❓ 1. Загадка-крючок на старт (5 мин)',
        color: '#ea580c',
        side: 'right',
        children: [
          { text: 'Парадоксальный вопрос классу' },
          { text: 'Связь с жизнью учеников' },
        ],
      },
      {
        text: '🧭 2. Новое понятие и закон (15 мин)',
        color: '#0284c7',
        side: 'right',
        children: [
          { text: 'Главный принцип на пальцах' },
          { text: 'Наглядный пример / опыт' },
        ],
      },
      {
        text: '✍️ 3. Практика вместе (15 мин)',
        color: '#059669',
        side: 'left',
        children: [
          { text: 'Разбор задачи у доски' },
          { text: 'Типичная ошибка и как не попасться' },
        ],
      },
      {
        text: '🏁 4. Итог и задание домой (5 мин)',
        kind: 'box',
        boxShape: 'rounded',
        color: '#7c3aed',
        side: 'left',
        children: [{ text: 'Что мы сегодня открыли одним предложением' }],
      },
    ],
  },
  {
    id: 'guide-conflict-resolution',
    label: 'Мирное решение конфликта',
    badge: 'Семья и работа · Две правды → Узел синтеза',
    emoji: '🕊️',
    accentColor: '#0891b2',
    category: 'problem-and-conflict',
    complexity: 'professional',
    audienceLabel: 'Супруги, партнёры, команды · 20 мин',
    recommendedTrackId: 'cothinking-circle-quest',
    initialViewMode: 'organic',
    mapTitle: 'Разбор разногласия: от спора позиций к общему решению',
    rootText: '🕊️ Спорный вопрос (найти 3-й путь)',
    horizonIntention: 'Понять настоящие потребности обеих сторон и найти решение без проигравших',
    rootNotesHtml:
      '<p>Вместо борьбы «кто прав» отделите чистые факты от обид, назовите глубинные потребности обеих сторон и сформулируйте решение в гексагоне <strong>✨ Узел синтеза</strong>.</p>',
    companionBookFile: '05-problem-solving-conflicts-and-invention.md',
    quickSheetFileName: '10-шпаргалка-мирное-решение-конфликта.md',
    quickSheetTitle: 'Шпаргалка: Как разрешить острый конфликт без крика и обид',
    quickSheetMarkdown: `# 🕊️ Мирное решение конфликта (NVC + Великодушие + Узел синтеза)

Когда спор вынесен на общий холст, вы больше не стоите «стенка на стенку» — вы сидите **по одну сторону экрана напротив общей задачи**.

1. **Снимите карикатуру со второй стороны (*Steelmanning*):** запишите справа самую достойную, понятную причину, почему другой человек настаивает на своём.
2. **Спуститесь от требований к Потребностям:**
   - *Чистый факт* (без слов «ты вечно / ты никогда»);
   - *Живое чувство* (усталость, тревога, страх подвести);
   - *Настоящая потребность* (безопасность, отдых, уважение, предсказуемость).
3. **Заполните гексагон «✨ Узел синтеза»:** на уровне потребностей вражды почти не бывает! Сформулируйте решение 3-го пути, которое защищает **обе** потребности одновременно.
4. **Если разбираете вдвоём онлайн в \`⚭ Круге\`:** включите в **\`🎛 Студии\`** линзу **«Бережный медиатор»**, кристаллизуйте общее \`Мы-Намерение\` на **\`✧ Горизонте\`**, начните с 5–12 минут тишины на *Личных полянах* и предлагайте идеи через бережные **Эфирные побеги** (\`••• → 🌱 Предложить побег\`).
`,
    branches: [
      {
        text: '💙 Сторона А: Моё видение',
        color: '#0284c7',
        side: 'left',
        children: [
          { text: '1. Чистый факт (что произошло)' },
          { text: '2. Что я чувствую на самом деле' },
          { key: 'needA', text: '3. Моя настоящая потребность' },
        ],
      },
      {
        text: '🧡 Сторона Б: Правда собеседника',
        color: '#ea580c',
        side: 'right',
        children: [
          { text: '1. На какие факты опирается он(а)' },
          { text: '2. О чём он(а) тревожится' },
          { key: 'needB', text: '3. Его / её настоящая потребность' },
        ],
      },
      {
        key: 'synthesis',
        text: '✨ Узел синтеза: Решение 3-го пути',
        kind: 'box',
        boxShape: 'hexagon',
        color: '#059669',
        side: 'right',
        children: [
          { text: 'Как защитить ОБЕ потребности одновременно?' },
          { text: 'Простой договор и шаг проверки на 7 дней' },
        ],
      },
    ],
    relationships: [
      {
        fromKey: 'needA',
        toKey: 'synthesis',
        label: 'Учитывает потребность А',
        color: '#0284c7',
        curvatureOffset: 48,
      },
      {
        fromKey: 'needB',
        toKey: 'synthesis',
        label: 'Учитывает потребность Б',
        color: '#ea580c',
        curvatureOffset: -36,
      },
    ],
  },
  {
    id: 'guide-simple-solution-complex',
    label: 'Простое решение сложной проблемы',
    badge: 'Анти-паника · Выгрузка → 1 корневой узел',
    emoji: '✂️',
    accentColor: '#ea580c',
    category: 'problem-and-conflict',
    complexity: 'everyday',
    audienceLabel: 'Когда «навалилось всё сразу» · 15 мин',
    initialViewMode: 'organic',
    mapTitle: 'Распутывание клубка: от 20 тревог к 1 простому шагу',
    rootText: '✂️ Сложная ситуация (распутать клубок)',
    horizonIntention: 'Отсечь 80% вторичного шума и сделать один рычаговый шаг сегодня',
    rootNotesHtml:
      '<p>Выгрузите все тревоги из головы, отделите симптомы от единственной первопричины и подсветите 1 простой шаг лучом <strong>Spotlight (Alt+F)</strong>.</p>',
    companionBookFile: '05-problem-solving-conflicts-and-invention.md',
    quickSheetFileName: '11-шпаргалка-простое-решение-сложной-проблемы.md',
    quickSheetTitle: 'Шпаргалка анти-паники: простое решение запутанной проблемы',
    quickSheetMarkdown: `# ✂️ Как найти простое решение, когда «всё сложно и руки опускаются»

1. **Успокойте шум (1 мин):** включите в правом верхнем углу **\`👁 · 🎧\` (Кокон внимания → Коричневый шум)**.
2. **Выгрузите всё на экран (4 мин):** запишите в первую ветку (или в режиме \`Пузыри\`) все проблемы, которые давят. Когда они перед глазами, мозг перестаёт тратить силы на тревожное удержание списка в памяти.
3. **Отделите симптомы от одного корня (5 мин):** посмотрите на список и спросите: *«Какая ОДНА причина внизу порождает половину остальных неприятностей?»* Перенесите её в гексагон **«🎯 Единственный корень»**.
4. **Луч на 15-минутном шаге:** выделите ветку **«⚡ Один простой шаг сегодня»** и нажмите **\`Alt + F\` (Spotlight)** — весь остальной клубок погаснет, и вы спокойно сделаете первое реальное действие.
`,
    branches: [
      {
        text: '🌪️ 1. Всё, что сейчас давит (выгрузить)',
        color: '#64748b',
        side: 'left',
        children: [
          { text: 'Тревога / симптом 1' },
          { text: 'Тревога / симптом 2' },
          { text: 'Что отнимает больше всего сил' },
        ],
      },
      {
        text: '🧱 2. Что является твёрдым фактом?',
        color: '#0284c7',
        side: 'left',
        children: [
          { text: 'На что я реально влияю' },
          { text: 'Что можно смело отложить / отменить' },
        ],
      },
      {
        key: 'rootCause',
        text: '🎯 3. Единственный корень проблемы',
        kind: 'box',
        boxShape: 'hexagon',
        color: '#ea580c',
        side: 'right',
        children: [{ text: 'Устранив что, снимется половина симптомов?' }],
      },
      {
        key: 'firstStep',
        text: '⚡ 4. Один простой шаг сегодня (15 мин)',
        kind: 'box',
        boxShape: 'rounded',
        color: '#059669',
        side: 'right',
        children: [{ text: 'Конкретное действие без перфекционизма' }],
      },
    ],
    relationships: [
      {
        fromKey: 'rootCause',
        toKey: 'firstStep',
        label: 'Прямой рычаг',
        color: '#059669',
        curvatureOffset: 36,
      },
    ],
  },
  {
    id: 'guide-invention-and-science',
    label: 'Изобретение и научное исследование',
    badge: 'ТРИЗ (ИКР), гипотезы ВУЗа и R&D · Приватно',
    emoji: '🔬',
    accentColor: '#4f46e5',
    category: 'science-and-invention',
    complexity: 'research',
    audienceLabel: 'Инженеры, студенты ВУЗов, учёные',
    recommendedTrackId: 'studio-lenses-and-privacy',
    initialViewMode: 'organic',
    mapTitle: 'Изобретательский и исследовательский поиск (ТРИЗ + Гипотезы)',
    rootText: '🔬 Исследовательский вопрос / Изобретение',
    horizonIntention: 'Разрешить ключевое противоречие и получить проверяемое открытие / прототип',
    rootNotesHtml:
      '<p>Сформулируйте противоречие и Идеальный Конечный Результат (ТРИЗ), сопоставьте конкурирующие гипотезы с первоисточниками в 📎 и защитите ноу-хау режимом <code>🏠 Локально / 🔒 Без AI</code>.</p>',
    companionBookFile: '06-university-and-science.md',
    quickSheetFileName: '12-шпаргалка-изобретателю-и-учёному.md',
    quickSheetTitle: 'Шпаргалка изобретателя и учёного: ИКР ТРИЗ, гипотезы и ВУЗы',
    quickSheetMarkdown: `# 🔬 Новое изобретение, курсовая, диссертация и R&D-поиск

1. **Формула изобретения (\`ИКР ТРИЗ\`):** запишите острое противоречие (*нужно улучшить А, не ухудшив Б*) и сформулируйте **Идеальный Конечный Результат**: *«Система САМА выполняет функцию за счёт уже имеющихся в среде ресурсов (формы, импульса, тепла, фазового перехода) без новой детали»*.
2. **Конкурирующие гипотезы (\`ACH\`) и Поппер:** не влюбляйтесь в единственную гипотезу — выпишите 2–3 альтернативы и укажите **решающий эксперимент**, способный её опровергнуть.
3. **Первоисточники в \`Split-Screen\` (\`📎\`):** прикрепляйте PDF научных статей, патентов и протоколов непосредственно к ветвям аргументации, поднимайте цитаты **\`В побег\`** с якорем источника и разворачивайте крупные статьи **\`🗺 В подкарту\`**.
4. **Суверенитет неопубликованных открытий и \`RFC / ADR\`:** в \`Настройках → Холст текущей карты\` переключите доступ ИИ в **\`🏠 Только локально\`** (\`Ollama\` на вашей машине) или **\`🔒 Без AI\`**, а инженерную спецификацию выпускайте через **\`••• → 📄 В документ → 🏗 RFC\`**.

*(Во второй вкладке сверху открыт полный путеводитель по всем 7 направлениям ВУЗов — от физмата и инженерии до медицины, филологии и судебного права.)*
`,
    branches: [
      {
        text: '⚡ Техническое / научное противоречие',
        kind: 'box',
        boxShape: 'diamond',
        color: '#dc2626',
        side: 'left',
        children: [
          { text: 'Требование А (что нужно усилить)' },
          { text: 'Расплата Б (что при этом портится)' },
        ],
      },
      {
        text: '📚 Первоисточники и факты (📎 PDF)',
        color: '#0284c7',
        side: 'left',
        children: [
          { text: 'Что уже известно в литературе / патентах' },
          { text: 'Аномалия или белое пятно' },
        ],
      },
      {
        text: '✨ Формула ИКР (ТРИЗ) / Синтез',
        kind: 'box',
        boxShape: 'hexagon',
        color: '#4f46e5',
        side: 'right',
        children: [
          { text: 'ИКС-ресурс среды САМ делает функцию' },
          { text: 'Разделение во времени / пространстве / масштабе' },
        ],
      },
      {
        text: '🧪 Конкурирующие гипотезы и проверка',
        color: '#059669',
        side: 'right',
        children: [
          { text: 'Гипотеза H1 vs Альтернатива H2' },
          { text: 'Критический эксперимент / Прототип за 48ч' },
        ],
      },
    ],
  },
  {
    id: 'guide-cothinking-circle-session',
    label: 'Сессия со-мышления в Круге (⚭)',
    badge: 'Мы-Намерение → Поляны тишины → Эфирные побеги',
    emoji: '⚭',
    accentColor: '#7c3aed',
    category: 'work-and-business',
    complexity: 'professional',
    audienceLabel: 'Команды, семьи и семинары · 25 мин',
    recommendedTrackId: 'cothinking-circle-quest',
    initialViewMode: 'organic',
    mapTitle: 'Сессия Круга со-мышления: от разных взглядов к общему решению',
    rootText: '⚭ Общий вопрос Круга',
    horizonIntention: 'Услышать каждую грань без перебивания и вырастить общее решение',
    rootNotesHtml:
      '<p>Соберите грани участников на <strong>✧ Горизонте → ✦ Кристаллизовать</strong>, проведите 12 минут тихого расхождения на <strong>Личных полянах</strong> в <code>⚭ Круге</code> и выпустите итоговый протокол через <code>••• → 📄 В документ</code>.</p>',
    companionBookFile: '07-cothinking-and-ai-centaur.md',
    quickSheetFileName: '13-шпаргалка-сессия-сомышления-в-круге.md',
    quickSheetTitle: 'Шпаргалка: Живая сессия Круга со-мышления за 4 такта',
    quickSheetMarkdown: `# ⚭ Живая сессия Круга со-мышления (без группового давления и перебивания)

1. **Такт 1 — Призма \`Мы-Намерения\` (\`✧ Горизонт\`, 3 мин):** откройте компас \`✧\` у названия карты, запишите короткую грань каждого участника и нажмите **\`✦ Кристаллизовать\`**, чтобы собрать общий фокус встречи.
2. **Такт 2 — Тихое расхождение (\`⚭ Круг → Поляны · 12м\`):** запустите спринт на орбитальных **Личных полянах под мягкой завесой черновика**. Каждый спокойно выгружает свои аргументы и риски, не подстраиваясь под первого высказавшегося.
3. **Такт 3 — Бережные Эфирные побеги и Общий луч:** переключите поле в **\`Общий круг\`**. Чтобы дополнить чужую ветвь без её ломки, откройте **\`••• → 🌱 Предложить побег\`** (автор сам огранит текст \`Edit-before-Graft\` и нажмёт **«Привить»**!).
4. **Такт 4 — Протокол встречи за 5 секунд:** на ветке решения откройте **\`••• → 📄 В документ → Резюме / План действий\`** — чистовой документ сразу откроется справа в \`Split-Screen\`.
`,
    branches: [
      {
        text: '✧ 1. Грани участников и критерии успеха',
        color: '#7c3aed',
        side: 'left',
        children: [
          { text: 'Что важно защитить каждому участнику' },
          { text: 'Ограничения по времени и ресурсам' },
        ],
      },
      {
        text: '🌿 2. Находки с Личных полян (Расхождение)',
        color: '#0284c7',
        side: 'left',
        children: [
          { key: 'insightA', text: 'Неочевидный ракурс / наблюдение А' },
          { key: 'riskB', text: 'Скрытый риск или слепое пятно Б' },
        ],
      },
      {
        key: 'weDecision',
        text: '✨ 3. Узел синтеза (Общее решение Круга)',
        kind: 'box',
        boxShape: 'hexagon',
        color: '#059669',
        side: 'right',
        children: [
          { text: 'Решение, удерживающее ключевые грани' },
          { text: 'Какое допущение проверяем первым' },
        ],
      },
      {
        text: '📄 4. Протокол и план действий (В документ)',
        kind: 'box',
        boxShape: 'rounded',
        color: '#ea580c',
        side: 'right',
        children: [
          { text: 'Ответственные и ритм следующей сверки' },
          { text: 'Выпустить Резюме / ADR через ••• → В документ' },
        ],
      },
    ],
    relationships: [
      {
        fromKey: 'insightA',
        toKey: 'weDecision',
        label: 'Питает синтез',
        color: '#0284c7',
        curvatureOffset: 40,
      },
      {
        fromKey: 'riskB',
        toKey: 'weDecision',
        label: 'Учтён страховкой',
        color: '#ea580c',
        curvatureOffset: -36,
      },
    ],
  },
  {
    id: 'guide-document-deep-reading',
    label: 'Глубокий разбор книги, PDF или договора',
    badge: 'Split-Screen · Цитаты с якорем → Подкарта и сверка',
    emoji: '📚',
    accentColor: '#0284c7',
    category: 'science-and-invention',
    complexity: 'professional',
    audienceLabel: 'Исследователи, юристы, аналитики · 20 мин',
    recommendedTrackId: 'centaur-documents-voice-artifacts',
    initialViewMode: 'organic',
    mapTitle: 'Аналитический разбор первоисточника (Split-Screen)',
    rootText: '📚 Первоисточник: статья / книга / договор',
    horizonIntention: 'Извлечь проверяемую структуру смыслов без потери точных ссылок на текст',
    rootNotesHtml:
      '<p>Прикрепите <code>.pdf</code>, <code>.docx</code> или <code>.md</code> через 📎 (0 бинарных байт в сеть!), выделяйте цитаты справа кнопкой <strong>«В побег»</strong> и разворачивайте крупные разделы <strong>«🗺 В подкарту»</strong>.</p>',
    companionBookFile: '07-cothinking-and-ai-centaur.md',
    quickSheetFileName: '14-шпаргалка-разбор-книги-pdf-договора.md',
    quickSheetTitle: 'Шпаргалка: Медленное чтение и разбор документа в Split-Screen',
    quickSheetMarkdown: `# 📚 Глубокий разбор книги, статьи, ТЗ или договора (0 бинарных байт в сеть)

Попробуйте прямо сейчас на этом открытом справа тексте!

1. **Поднимите точную цитату с якорем источника (\`0\` токенов, работает офлайн):**
   - выделите мышкой любую важную фразу прямо в этой правой панели;
   - сверху появится полоска цитаты — нажмите **\`Цитату в побег\`**: мысль перелетит на холст как Эфирный побег с сохранённым якорем файла!
2. **Подключите свой \`.pdf\`, \`.docx\` или \`.md\`:** перетащите файл на любую ветку слева и кликните по фиолетовому значку **\`📎\`** (весь разбор текста выполняется локально в оперативной памяти браузера).
3. **Кентавр-инструменты локального сомыслителя (\`Ollama / LM Studio\`):**
   - включите в **\`⚭ (Круг) → 🎛 Студия\`** линзу **«Медленное чтение первоисточника»**;
   - нажмите **\`✦ В побеги\`** для извлечения скелета аргументов, **\`🗺 В подкарту\`** для создания связанной подкарты главы с родословной \`🌱 Корни\` и **\`⚖ Сверить ветвь\`** для проверки ваших выводов против текста автора!
`,
    branches: [
      {
        text: '🎯 Главный тезис и вопрос автора',
        color: '#0284c7',
        side: 'right',
        children: [
          { text: 'Какую проблему решает документ?' },
          { text: 'Ключевые понятия и определения' },
        ],
      },
      {
        text: '📎 Опорные цитаты и факты (с якорем файла)',
        color: '#7c3aed',
        side: 'right',
        children: [
          { text: 'Выделите фразу справа → нажмите «В побег»' },
          { text: 'Числа, условия или доказательства' },
        ],
      },
      {
        text: '⚖️ Скрытые допущения и проверка (Сверить ветвь)',
        kind: 'box',
        boxShape: 'callout',
        color: '#ea580c',
        side: 'left',
        children: [
          { text: 'Где аргументация уязвима или неполна?' },
          { text: 'Оговорки мелким шрифтом / граничные условия' },
        ],
      },
      {
        text: '🌱 Выводы и применение в моём проекте',
        kind: 'box',
        boxShape: 'rounded',
        color: '#059669',
        side: 'left',
        children: [
          { text: 'Что берём в работу уже сегодня' },
          { text: 'Собрать конспект через ••• → В документ' },
        ],
      },
    ],
  },
  {
    id: 'guide-voice-and-constellations',
    label: 'Голосовой поток и Эфирные созвездия',
    badge: 'Пузыри · Речь без слов-паразитов → Кластеры и текст',
    emoji: '🎙️',
    accentColor: '#db2777',
    category: 'creativity-and-crafts',
    complexity: 'everyday',
    audienceLabel: 'Авторы, руководители, на ходу · 10 мин',
    recommendedTrackId: 'centaur-documents-voice-artifacts',
    initialViewMode: 'organic',
    mapTitle: 'Из живого голоса — в созвездия смыслов и чистый документ',
    rootText: '🎙️ Голосовой посев и структура идеи',
    horizonIntention: 'Поймать живой устный поток мыслей без потери скорости и превратить в ясную структуру',
    rootNotesHtml:
      '<p>Переключитесь в <strong>Пузыри → 🎙 Голос</strong>, нарежьте устный поток на чистые мысли кнопкой <code>✂ Нарезать</code>, наметьте <strong>✦ Созвездия</strong> и выпустите чистовой текст через <code>••• → 📄 В документ</code>.</p>',
    companionBookFile: '07-cothinking-and-ai-centaur.md',
    quickSheetFileName: '15-шпаргалка-голосовой-поток-и-созвездия.md',
    quickSheetTitle: 'Шпаргалка: От устного потока речи — к созвездиям и чистовому тексту',
    quickSheetMarkdown: `# 🎙️ Голосовой посев, Эфирные созвездия и сборка текста

Когда пальцы не успевают за мыслью — говорите вслух, а структуру доверьте бережной огранке:

1. **Откройте \`Пузыри → 🎙 Голос\`:** нажмите кнопку **\`Пузыри\`** в верхнем меню, затем **\`🎙 Голос\`** в нижней панели. Наговорите идеи в микрофон (или вставьте черновую расшифровку) и нажмите **\`✂ Нарезать\`** — офлайн-алгоритм сам уберёт слова-паразиты (*«эм», «короче говоря», «как бы»*) и разложит речь на отдельные атомарные пузыри!
2. **Мягкие \`✦ Созвездия\` без потери пространственной памяти:** при активном локальном сомыслителе нажмите **\`✦ Созвездия\`** — ваши пузыри **не прыгают сами по экрану**, поверх них загораются цветные пунктирные ореолы групп. Подправьте названия групп и нажмите **\`✓ Привить кластеры\`**.
3. **Вернитесь \`В карту →\` и выпустите текст:** нажмите **\`••• → 📄 В документ\`** на выросшей ветви, чтобы за секунду получить готовое Резюме, План действий или черновик статьи!
`,
    branches: [
      {
        text: '🎙️ 1. Сырой устный выплеск (Пузыри → Голос)',
        color: '#db2777',
        side: 'left',
        children: [
          { text: 'Главная искра: что хочу создать или сказать' },
          { text: 'Живые примеры и образы с языка' },
        ],
      },
      {
        text: '✦ 2. Смысловые созвездия (Группировка)',
        color: '#7c3aed',
        side: 'left',
        children: [
          { text: 'Опора 1: Ключевая мысль' },
          { text: 'Опора 2: Неожиданный поворот' },
        ],
      },
      {
        text: '🧭 3. Проверка оптикой Студии линз',
        color: '#0284c7',
        side: 'right',
        children: [
          { text: 'Включить «Адвокат ясности» в ⚭ Круг → Студия' },
          { text: 'Отсечь лишнее и усилить суть' },
        ],
      },
      {
        text: '📄 4. Кристаллизация в чистовой документ',
        kind: 'box',
        boxShape: 'rounded',
        color: '#059669',
        side: 'right',
        children: [{ text: 'Выпустить Резюме или План через ••• → В документ' }],
      },
    ],
  },
];

export const SCENARIO_GUIDE_TEMPLATES: TemplateContribution[] = SCENARIO_GUIDE_SPECS.map(
  (spec) => ({
    id: spec.id,
    label: spec.label,
    badge: spec.badge,
    accentColor: spec.accentColor,
    icon: 'sparkles',
    emoji: spec.emoji,
    category: spec.category,
    complexity: spec.complexity,
    audienceLabel: spec.audienceLabel,
    recommendsComfortMode: spec.recommendsComfortMode,
    companionBookFile: spec.companionBookFile,
    recommendedTrackId: spec.recommendedTrackId,
    guideTitle: spec.quickSheetTitle,
    guideMarkdown: spec.quickSheetMarkdown,
    autoOpenRootAttachmentInSplit: true,
    initialViewMode: spec.initialViewMode,
    preserveTemplateTheme: true,
    createBundle: () => buildScenarioGuideBundle(spec),
  }),
);
