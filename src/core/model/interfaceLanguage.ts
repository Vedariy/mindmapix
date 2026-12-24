// SPDX-License-Identifier: MIT
import { useSyncExternalStore } from 'react';
import { dashboardMessages } from './translations/dashboard';
import { dialogMessages } from './translations/dialogs';
import { editorMessages } from './translations/editor';
import { editorPanelsMessages } from './translations/editorPanels';
import { lexiconMessages, type TranslationPair } from './translations/lexicon';
import { settingsMessages } from './translations/settings';

export const languages = {
  ru: '🇷🇺 Русский',
  en: '🇬🇧 English',
  'zh-CN': '🇨🇳 简体中文',
} as const;

export type Language = keyof typeof languages;
export type { TranslationPair };

const STORAGE_KEY = 'mindmapix:ui-language';

const valid = (value: string | null | undefined): value is Language =>
  value === 'ru' || value === 'en' || value === 'zh-CN';

function readStoredLanguage(): Language {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (valid(value)) return value;
  } catch { /* localStorage unavailable */ }
  try {
    const fallback = sessionStorage.getItem(STORAGE_KEY);
    if (valid(fallback)) return fallback;
  } catch { /* sessionStorage unavailable */ }
  return 'ru';
}

let language: Language = readStoredLanguage();

function applyDocumentLanguage(next: Language): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next;
  }
}

applyDocumentLanguage(language);

const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// Keep language synchronized across tabs/windows and after browser back/forward cache restore.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = valid(event.newValue) ? event.newValue : readStoredLanguage();
    if (next !== language) {
      language = next;
      applyDocumentLanguage(next);
      notify();
    }
  });
}

export function getLanguage(): Language {
  return language;
}

export function getLocaleTag(lang: Language = language): string {
  if (lang === 'en') return 'en-US';
  if (lang === 'zh-CN') return 'zh-CN';
  return 'ru-RU';
}

export function setLanguage(value: string) {
  if (!valid(value)) return;
  language = value;
  applyDocumentLanguage(value);
  let persistedToLocal = false;
  try {
    localStorage.setItem(STORAGE_KEY, value);
    persistedToLocal = true;
  } catch { /* fallback below */ }
  if (!persistedToLocal) {
    try {
      sessionStorage.setItem(STORAGE_KEY, value);
    } catch { /* session memory only */ }
  }
  notify();
}

const baseMessages: Record<string, TranslationPair> = {
  "Резервные копии": ["Backups", "备份"],
  "Пространство": ["Space", "空间"],
  "Открыть все пространства": ["Open all spaces", "打开所有空间"],
  "Все пространства": ["All spaces", "所有空间"],
  "Новое пространство": ["New space", "新建空间"],
  "Создать пространство": ["Create space", "创建空间"],
  "Название пространства": ["Space name", "空间名称"],
  "Название пространства (Исследования, Работа, Идеи)…": ["Space name (Research, Work, Ideas)…", "空间名称（研究、工作、想法）…"],
  "Отмена": ["Cancel", "取消"],
  "Показать в…": ["Show in…", "显示在…"],
  "Готово": ["Done", "完成"],
  "Выберите хотя бы одно пространство.": ["Select at least one space.", "请至少选择一个空间。"],
  "Не удалось сохранить изменения.": ["Could not save changes.", "无法保存更改。"],
  "Изменения карты будут видны во всех выбранных пространствах.": ["Changes to this map will appear in every selected space.", "所有选中的空间都会显示此导图的更改。"],
  "Язык интерфейса": ["Interface language", "界面语言"],
  "Начало": ["Home", "首页"],
  "Версия MindMapix": ["MindMapix version", "MindMapix 版本"],
  "К началу": ["Back to start", "返回首页"],
  "Открыть файл": ["Open file", "打开文件"],
  "Мои карты": ["My maps", "我的导图"],
  "Мои записи": ["My notes", "我的笔记"],
  "Записи": ["Notes", "笔记"],
  "Поиск по картам": ["Search maps", "搜索导图"],
  "Поиск (/)": ["Search (/)", "搜索 (/)"],
  "Настройки": ["Settings", "设置"],
  "Обновить приложение": ["Update app", "更新应用"],
  "Обновить": ["Update", "更新"],
  "Доступна новая версия MindMapix": ["A new version of MindMapix is available", "MindMapix 有新版本可用"],
  "Что занимает ": ["What’s on ", "你在"],
  "ваши мысли?": ["your mind?", "想什么？"],
  "Разобраться в сложном, найти решение, развить идею или просто привести мысли в порядок.": ["Make sense of a problem, find a solution, develop an idea or simply sort out your thoughts.", "理清复杂的问题，找到解决办法，拓展一个想法，或只是整理思绪。"],
  "Пространство ": ["A space ", "给思绪"],
  "для мысли": ["to think", "一点空间"],
  "Разобраться в сложном. Увидеть связи. Создать новое.": ["Untangle complexity. See connections. Create something new.", "理清思路。发现联系。创造新事物。"],
  "О чём вы ": ["What are you ", "你此刻"],
  "сейчас думаете?": ["thinking about?", "在想什么？"],
  "Напишите всё, что приходит в голову…": ["Write whatever comes to mind…", "想到什么就写什么…"],
  "Начните с любой мысли…": ["Start with any thought…", "从任意一个想法开始…"],
  "Что занимает ваши мысли?": ["What’s on your mind?", "你在想什么？"],
  "Следующая мысль…": ["Next thought…", "下一个想法…"],
  "Своя мысль или задача…": ["A thought or task…", "想法或任务…"],
  "Тема карты или текст заметки": ["Map topic or note", "导图主题或笔记内容"],
  "Голосовой ввод мысли": ["Voice input", "语音输入"],
  "Надиктовать мысль или импульс голосом": ["Dictate a thought", "口述想法"],
  "Остановить голосовой ввод": ["Stop dictation", "停止听写"],
  "Сохранить в записи": ["Save as a note", "保存为笔记"],
  "Сохранить в записи (Alt+Enter)": ["Save as a note (Alt+Enter)", "保存为笔记 (Alt+Enter)"],
  "В записи": ["Save note", "存为笔记"],
  "Запись сохранена": ["Note saved", "笔记已保存"],
  "Раскрыть в карту →": ["Make a map →", "生成导图 →"],
  "Новая карта": ["New map", "新建导图"],
  "Раскрыть в Поток →": ["Open in Flow →", "打开思绪流 →"],
  "Вид карты": ["Map view", "导图视图"],
  "Поверхность:": ["View", "视图"],
  "Стартовая живая поверхность новой карты": ["Initial map view", "新导图的初始视图"],
  "Органика": ["Organic", "自然"],
  "Капсулы": ["Capsules", "胶囊"],
  "Радиус": ["Radial", "放射"],
  "Радиус 360°": ["Radial 360°", "360° 放射"],
  "Поток": ["Flow", "思绪流"],
  "Enter — новая карта": ["Enter — new map", "Enter 新建导图"],
  "Enter — создать карту · Alt+Enter — в записи": ["Enter — create map · Alt+Enter — save note", "Enter 创建导图 · Alt+Enter 保存笔记"],
  "Раскрыть все заметки в карту (Enter)": ["Turn all notes into a map (Enter)", "将所有笔记转为导图 (Enter)"],
  "Раскрыть поток мыслей в новой карте (Enter)": ["Open thoughts in a new map (Enter)", "将思绪展开为新导图 (Enter)"],
  "Создать карту с этой темой и намерением (Enter)": ["Create a map with this topic (Enter)", "用此主题创建导图 (Enter)"],
  "Поляна": ["Clearing", "林间空地"],
  "Моё пространство": ["My space", "我的空间"],
  "Просто исследовать": ["Explore freely", "自由探索"],
  "Шаблоны": ["Templates", "模板"],
  "Продолжить ": ["Continue ", "继续"],
  "Не знаете, с чего начать?": ["Not sure where to start?", "不知道从哪里开始？"],
  "Выбрать другой вопрос": ["Choose another question", "换个问题"],
  "Что вам сейчас ближе?": ["What feels right for you now?", "此刻你想做什么？"],
  "Покажите, как это работает": ["Show me how it works", "看看如何使用"],
  "К своей мысли": ["Back to my thought", "回到我的想法"],
  "Как из мыслей рождается смысл": ["How thoughts take shape", "想法如何逐渐成形"],
  "Выберите пример, чтобы добавить первую мысль, связать идеи или найти общее.": ["Choose an example to add a thought, connect ideas or find common ground.", "选择一个示例，添加想法、建立联系或寻找共性。"],
  "Гид": ["Guide", "指南"],
  "Закрыть гид": ["Close guide", "关闭指南"],
  "Как начать?": ["Getting started", "如何开始？"],
  "В MindMapix мысль становится центром карты. Дайте ей имя и нажмите Enter. От центра можно провести ветки к идеям, вопросам и планам.": ["A thought becomes the center of your map. Give it a name and press Enter. Add branches for ideas, questions and plans.", "在 MindMapix 中，一个想法就是导图的中心。输入主题并按 Enter，然后添加分支，记录想法、问题和计划。"],
  "Сформулировать мысль": ["Put a thought into words", "表达想法"],
  "Выберите вопрос, на который хочется ответить.": ["Choose a question you’d like to answer.", "选一个你想回答的问题。"],
  "Попробовать на примере": ["Try an example", "试试示例"],
  "Соедините музыку и море. Что у них общего?": ["Connect music and the sea. What do they share?", "把音乐和大海联系起来。它们有什么共同点？"],
  "Добавить первую ветку": ["Add your first branch", "添加第一个分支"],
  "Назовите тему и добавьте к ней одну деталь.": ["Name a topic and add one detail.", "输入主题，再补充一个细节。"],
  "Как рождаются связи": ["Discover connections", "发现联系"],
  "Три упражнения с мыслями, образами и словами.": ["Three exercises with thoughts, images and words.", "通过三个练习探索想法、图像和词语。"],
  "Звуки": ["Sounds", "声音"],
  "Звук недоступен": ["Sound unavailable", "声音不可用"],
  "Включить звук": ["Play sound", "播放声音"],
  "Остановить звук": ["Stop sound", "停止播放"],
  "Послушать море": ["Listen to the sea", "听海"],
  "Слушать": ["Listen", "聆听"],
  "Громкость": ["Volume", "音量"],
  "Звуковая среда": ["Soundscape", "声景"],
  "Разобраться": ["Understand", "理清思路"],
  "В чём хочется разобраться?": ["What would you like to understand?", "你想弄明白什么？"],
  "Например, почему мне не хватает времени на важное?": ["For example, why do I run out of time for what matters?", "比如，为什么我总没时间做重要的事？"],
  "Найти решение": ["Solve a problem", "解决问题"],
  "Какую задачу хочется решить?": ["What problem would you like to solve?", "你想解决什么问题？"],
  "Например, как найти первых клиентов?": ["For example, how can I find my first clients?", "比如，怎样找到第一批客户？"],
  "Развить идею": ["Develop an idea", "拓展想法"],
  "Какая идея у вас уже есть?": ["What idea do you have in mind?", "你有什么初步想法？"],
  "Можно начать с черновика в пару строк.": ["A couple of rough lines will do.", "先写两句草稿就好。"],
  "Создать": ["Create", "创造"],
  "Что хочется создать?": ["What would you like to create?", "你想创造什么？"],
  "Например, подкаст о своём городе.": ["For example, a podcast about your city.", "比如，一档关于家乡的播客。"],
  "Определиться": ["Decide", "做决定"],
  "Между чем вы выбираете?": ["What are you choosing between?", "你在权衡哪些选项？"],
  "Запишите варианты, даже если пока сомневаетесь.": ["List your options, even if you’re unsure.", "即使还没想好，也可以先列出选项。"],
  "Разгрузить голову": ["Clear my head", "清空思绪"],
  "Что накопилось?": ["What’s been on your mind?", "心里积攒了哪些事？"],
  "Пишите в любом порядке, по одной мысли на строку.": ["Write in any order, one thought per line.", "顺序不限，每行写一个想法。"],
  "Исследовать": ["Explore", "探索"],
  "Что вызывает у вас любопытство?": ["What are you curious about?", "什么让你好奇？"],
  "Например, как птицы находят дорогу домой?": ["For example, how do birds find their way home?", "比如，鸟儿怎样找到回家的路？"],
  "Просто начать": ["Just start", "直接开始"],
  "Море": ["Sea", "大海"],
  "Пауза": ["Pause", "暂停"],
  "Накат": ["Incoming waves", "涌浪"],
  "Отлив": ["Ebb tide", "退潮"],
  "Партитура": ["Score", "乐谱"],
  "Слушать море": ["Listen to the sea", "听海"],
  "Глубокий кокон": ["Deep cocoon", "深层包裹"],
  "Кристаллизация": ["Crystallization", "结晶"],
  "Веер ассоциаций": ["Free associations", "自由联想"],
  "Ночной сад": ["Night garden", "夜晚花园"],
  "Коричневый шум": ["Brown noise", "棕色噪声"],
  "Розовый шум": ["Pink noise", "粉红噪声"],
  "Белый шум": ["White noise", "白噪声"],
  "Логический вектор": ["Logical vector", "逻辑向量"],
  "Альфа-резонанс": ["Alpha resonance", "阿尔法共振"],
  "Горизонт 7.83 Гц": ["Horizon 7.83 Hz", "地平线 7.83 Hz"],
  "Дождь в кроне сада": ["Rain in the treetops", "树梢雨声"],
};

const messages: Record<string, TranslationPair> = {
  ...lexiconMessages,
  ...dashboardMessages,
  ...dialogMessages,
  ...settingsMessages,
  ...editorMessages,
  ...editorPanelsMessages,
  ...baseMessages,
};

export function registerTranslations(bundle: Record<string, TranslationPair>): void {
  Object.assign(messages, bundle);
}

export function getAllTranslationKeys(): string[] {
  return Object.keys(messages);
}

export function hasTranslation(label: string): boolean {
  return Object.prototype.hasOwnProperty.call(messages, label);
}

export function translate(label: string, lang: Language = language): string {
  if (lang === 'ru') return label;
  const entry = messages[label];
  if (!entry) return label;
  return entry[lang === 'en' ? 0 : 1] ?? label;
}

export function formatMessage(
  label: string,
  params: Record<string, string | number>,
  lang: Language = language,
): string {
  return translate(label, lang).replace(/\{(\w+)\}/g, (_, k: string) =>
    Object.prototype.hasOwnProperty.call(params, k) ? String(params[k]) : `{${k}}`,
  );
}

export function useLanguage() {
  const lang = useSyncExternalStore(subscribe, () => language, () => language);
  const t = (label: string) => translate(label, lang);
  const format = (label: string, params: Record<string, string | number>) =>
    formatMessage(label, params, lang);
  const locale = getLocaleTag(lang);
  return { lang, t, format, locale };
}
