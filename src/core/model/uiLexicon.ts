// SPDX-License-Identifier: MIT

/**
 * Многослойная терминологическая система интерфейса (Clean Architecture Domain Model).
 *
 * Архитектурный принцип:
 * 1. Онтологическим источником правды (`ONTOLOGICAL_GARDEN_UI_LEXICON`, `'garden'`) выступает
 *    органическая модель «Живого сада» — она наиболее точно фиксирует физику понятий и действий
 *    (фоновое вызревание без счётчиков долга, валентности, прививка без потери живой связи, микориза `M <-> N`).
 * 2. Видимым словарём по умолчанию в базовой поставке (`DEFAULT_NEUTRAL_UI_LEXICON`, `'neutral'`)
 *    выступает культурно-нейтральный, светский / научно-когнитивный регистр.
 * 3. Третьим референсным полюсом (`FUNCTIONAL_PRAGMATIC_UI_LEXICON`, `'functional'`) служит
 *    прикладной прагматичный словарь повседневных инструментов.
 * 4. Дополнительные пользовательские словари подключаются внешними плагинами через порт `uiLexicons`,
 *    а режим автора/администратора (`Admin Workbench`) позволяет сопоставлять все регистры бок о бок
 *    и выполнять живой fine-tuning каждого термина в реальном времени.
 */
export interface UiLexiconDictionary {
  // --- 1. Режимы обзора библиотеки (Home) ---
  libraryGridLabel: string;
  libraryGridHint: string;
  libraryTopologyLabel: string;
  libraryTopologyHint: string;
  libraryListLabel: string;
  libraryListHint: string;
  opticSwitcherAria: string;
  librarySectionAllHeading: string;
  libraryLoadingLabel: string;

  // --- 2. Горизонтальная преемственность пространств (M <-> N) ---
  sourcesLabel: string;
  projectionsLabel: string;
  lineageLegendPair: string;
  hoverSourceBadge: string;
  hoverProjectionBadge: string;
  sourcesTooltip: string;
  projectionsTooltip: string;
  defaultSourceContextSurface: string;

  // --- 3. Полотно топологии / микоризы пространств ---
  topologyStageAria: string;
  topologyStageTitle: string;
  topologyExternalHint: string;
  topologyEmptyLinksHint: string;
  topologyHoverHint: string;

  // --- 4. Линзы фильтрации на домашнем экране ---
  lensHorizonLabel: string;
  lensLineageLabel: string;
  lensPulseLabel: string;
  lensPulseTooltip: string;
  pulseBadgeTooltip: string;

  // --- 5. Фоновый слой созревания идей без счётчиков долга (Почва / Импульсы) ---
  bufferName: string;
  bufferSidebarLabel: string;
  bufferDrawerAria: string;
  bufferSubtitle: string;
  bufferTriggerCalmHint: string;
  bufferTriggerResonanceHint: string;
  bufferResonanceAria: string;
  bufferDropActionShort: string;
  bufferDropActionHint: string;
  bufferAddButton: string;
  bufferAddPlaceholder: string;
  bufferSearchPlaceholder: string;
  bufferSearchHitsPrefix: string;
  bufferTabActive: string;
  bufferTabIntegrated: string;
  bufferSectionResonances: string;
  bufferSectionActive: string;
  bufferSectionIntegrated: string;
  bufferStatusIntegratedTag: string;
  bufferEmptyTitle: string;
  bufferEmptySearchTitle: string;
  bufferEmptyIntegratedTitle: string;
  bufferEmptyDesc: string;
  bufferDeleteItemTitle: string;

  // --- 6. Мгновенный сброс мысли поверх карты (`⌥⇧S`) ---
  quickDropAria: string;
  quickDropPlaceholder: string;
  /** Поддерживает плейсхолдер `{title}` */
  quickDropFromMapPlaceholder: string;
  quickDropVoiceAria: string;
  quickDropCloseAria: string;
  quickDropSavedFeedback: string;

  // --- 7. Прививка в существующую карту и проращивание в новую ---
  integrateIntoMapBtn: string;
  integrateAndLinkBridgeBtn: string;
  integratePickerLabel: string;
  /** Поддерживает плейсхолдер `{title}` */
  integrateMatchedPickerLabel: string;
  integrateOptionCta: string;
  unfoldToNewMapBtn: string;
  unfoldToNewMapHint: string;
  bridgeReactionBadge: string;
  bridgeReactionHint: string;

  // --- 8. Устье зарождения, приток (Inflow), сохранение среды (Preserve) и приветствие ---
  searchPlaceholder: string;
  emergenceMouthAria: string;
  emergencePlaceholder: string;
  emergenceIdleHint: string;
  emergenceActiveHint: string;
  emergenceWhisperSaved: string;
  /** Поддерживает плейсхолдер `{title}` */
  emergenceWhisperMatched: string;
  inflowSectionLabel: string;
  preserveSectionLabel: string;
  backupWholeLibraryLabel: string;
  dropOverlayTitle: string;
  welcomeBannerTitle: string;
  emptyLibraryTitle: string;
  emptyTerritoryTitle: string;
  emptyLibraryDesc: string;
  /** Поддерживает плейсхолдер `{count}` */
  backupRestoredBufferPart: string;
  /** Поддерживает плейсхолдер `{count}` */
  backupSavedBufferPart: string;

  // --- 9. Живые поверхности и семантические узлы шапки редактора ---
  surfaceOrganicLabel: string;
  surfaceSpeedLabel: string;
  surfaceRadialLabel: string;
  surfaceCaptureLabel: string;
  editorOpticsLabel: string;
  editorEmergenceNarrativeLabel: string;
  editorEmergenceFunctionalLabel: string;
  editorProjectionNarrativeLabel: string;
  editorProjectionFunctionalLabel: string;
}

export type UiLexiconKey = keyof UiLexiconDictionary;

export const NEUTRAL_UI_LEXICON_ID = 'neutral' as const;
export const GARDEN_UI_LEXICON_ID = 'garden' as const;
export const FUNCTIONAL_UI_LEXICON_ID = 'functional' as const;

/**
 * 1. ОНТОЛОГИЧЕСКИЙ ИСТОЧНИК ПРАВДЫ («Живой сад» / `garden`).
 * Точнее всего передаёт глубинную физику каждого понятия, состояния и действия.
 */
export const ONTOLOGICAL_GARDEN_UI_LEXICON: UiLexiconDictionary = {
  // 1. Режимы обзора библиотеки
  libraryGridLabel: 'Сад',
  libraryGridHint: 'Сад (живые карточки пространств)',
  libraryTopologyLabel: 'Микориза',
  libraryTopologyHint: 'Микориза (карта корневых связей и вложенных подкарт)',
  libraryListLabel: 'Список',
  libraryListHint: 'Компактный индекс сада',
  opticSwitcherAria: 'Оптика обзора сада',
  librarySectionAllHeading: 'Пространства сада',
  libraryLoadingLabel: 'Загрузка локального сада…',

  // 2. Горизонтальная преемственность пространств (M <-> N)
  sourcesLabel: 'Корни',
  projectionsLabel: 'Ростки',
  lineageLegendPair: 'Корни ↔ Ростки',
  hoverSourceBadge: '🌱 Питающий корень',
  hoverProjectionBadge: '✧ Проросший росток',
  sourcesTooltip: 'Питающие корни из других интеллектуальных пространств',
  projectionsTooltip: 'Отпочкованные пространства-ростки из Горизонта этой карты',
  defaultSourceContextSurface: 'Почва · Смысловой резонанс',

  // 3. Полотно топологии / микоризы
  topologyStageAria: 'Микориза и связи пространств',
  topologyStageTitle: 'Экосистема и корневая микориза сада',
  topologyExternalHint: 'Показаны также внешние корни из соседних пространств',
  topologyEmptyLinksHint:
    'Чтобы между картами проросла корневая микориза, откройте в любой карте компас ✧ Горизонт и прорастите выбранную возможность в связанное пространство.',
  topologyHoverHint:
    'Наведите курсор на любое пространство, чтобы подсветить его питающие корни, ростки и вложенные подкарты.',

  // 4. Линзы фильтрации
  lensHorizonLabel: '✧ С Горизонтом',
  lensLineageLabel: '🌱 В микоризе',
  lensPulseLabel: '⚡ Точки роста',
  lensPulseTooltip: 'Пространства с открытыми вопросами, трениями или проверяемыми опорами',
  pulseBadgeTooltip: 'Открытые вопросы и трения (Пульс сада)',

  // 5. Фоновый слой Почвы
  bufferName: 'Почва',
  bufferSidebarLabel: 'Почва и семена',
  bufferDrawerAria: 'Почва — семена мыслей и открытые валентности',
  bufferSubtitle:
    'Семена мыслей и вопросов зреют без сроков и сами откликаются живым картам',
  bufferTriggerCalmHint: 'Почва: тихий слой семян мыслей без счётчиков долга (⌥⇧S)',
  bufferTriggerResonanceHint: 'Почва: назрел резонанс семян с живыми картами (⌥⇧S)',
  bufferResonanceAria: 'Назрел резонанс в Почве',
  bufferDropActionShort: 'В Почву ↵',
  bufferDropActionHint: 'Уложить мысль в Почву без смены экрана (Enter)',
  bufferAddButton: 'Бросить',
  bufferAddPlaceholder: 'Бросить мысль, наблюдение или вопрос в Почву…',
  bufferSearchPlaceholder: 'Найти семя по смыслу или слову…',
  bufferSearchHitsPrefix: 'В Почве',
  bufferTabActive: 'В почве',
  bufferTabIntegrated: 'Привитые',
  bufferSectionResonances: 'Назрел резонанс с живыми картами',
  bufferSectionActive: 'Тихий слой Почвы',
  bufferSectionIntegrated: 'Укоренённые и проросшие семена',
  bufferStatusIntegratedTag: '✓ Укоренено',
  bufferEmptyTitle: 'Почва спокойна и открыта',
  bufferEmptySearchTitle: 'В Почве не нашлось таких семян',
  bufferEmptyIntegratedTitle: 'Пока нет привитых семян',
  bufferEmptyDesc:
    'Сбрасывайте сюда сырые идеи и вопросы прямо из Устья на домашнем экране или по ⌥⇧S внутри любой карты — без необходимости сразу искать им папку.',
  bufferDeleteItemTitle: 'Удалить семя из Почвы',

  // 6. Быстрый сброс `⌥⇧S`
  quickDropAria: 'Быстрый сброс семени в Почву',
  quickDropPlaceholder: 'Бросить семя мысли или вопрос в Почву…',
  quickDropFromMapPlaceholder: 'Бросить семя в Почву (из «{title}»)…',
  quickDropVoiceAria: 'Голосовой ввод семени',
  quickDropCloseAria: 'Закрыть быстрый сброс семени',
  quickDropSavedFeedback: 'Семя уложено в Почву',

  // 7. Прививка и проращивание
  integrateIntoMapBtn: 'Привить в карту',
  integrateAndLinkBridgeBtn: 'Привить и связать 🌱 Корнями',
  integratePickerLabel: 'Привить в карту…',
  integrateMatchedPickerLabel: 'Привить («{title}»…)',
  integrateOptionCta: 'Привить →',
  unfoldToNewMapBtn: 'Прорастить в карту',
  unfoldToNewMapHint:
    'Создать новую органическую карту с этим семенем в центре и в ориентире Намерения',
  bridgeReactionBadge: '✧ Межкартовый мост',
  bridgeReactionHint: 'Сшивает два пространства корневой нитью 🌱 Корни',

  // 8. Устье зарождения, Inflow / Preserve и приветствие
  searchPlaceholder: 'Найти карту, цель или семя…',
  emergenceMouthAria: 'Устье зарождения карты и сброса семени в Почву',
  emergencePlaceholder:
    'Записать мысль, вопрос для новой карты или бросить семя в Почву…',
  emergenceIdleHint:
    'Клик «Новая карта» — чистый холст · Текст + Enter — семя в Почву',
  emergenceActiveHint:
    'Enter — сохранить в Почву · ⌘Enter — сразу раскрыть в карту',
  emergenceWhisperSaved: 'Семя тихо уложено в Почву →',
  emergenceWhisperMatched: 'Семя в Почве · откликнулось карте «{title}» →',
  inflowSectionLabel: 'Привнести в сад (Inflow)',
  preserveSectionLabel: 'Сохранить среду (Preserve)',
  backupWholeLibraryLabel: 'Скачать резервную копию всего сада (.zip)',
  dropOverlayTitle: 'Отпустите файл, чтобы привнести его в сад',
  welcomeBannerTitle:
    'Добро пожаловать в живой сад мыслей (локально, без аккаунтов и облаков)',
  emptyLibraryTitle: 'Живое интеллектуальное пространство',
  emptyTerritoryTitle: 'На этой территории пока пусто',
  emptyLibraryDesc:
    'Карты и Почва хранятся локально прямо в этом браузере без отправки на сервер. Начните с мысли в Устье выше, чистого холста или готового путеводителя.',
  backupRestoredBufferPart: ', семян Почвы — {count}',
  backupSavedBufferPart: ', семян Почвы: {count}',

  // 9. Живые поверхности и узлы шапки редактора
  surfaceOrganicLabel: 'Органика',
  surfaceSpeedLabel: 'Капсулы',
  surfaceRadialLabel: 'Радиус',
  surfaceCaptureLabel: 'Поток',
  editorOpticsLabel: 'Оптика',
  editorEmergenceNarrativeLabel: 'Исток',
  editorEmergenceFunctionalLabel: 'Карта',
  editorProjectionNarrativeLabel: 'Проекция',
  editorProjectionFunctionalLabel: 'Экспорт',
};

/**
 * 2. КУЛЬТУРНО-НЕЙТРАЛЬНЫЙ СВЕТСКИЙ / НАУЧНО-КОГНИТИВНЫЙ СЛОВАРЬ ПО УМОЛЧАНИЮ (`neutral`).
 * Бережно переводит физику садовой онтологии в универсальные когнитивные понятия без ботанических слов.
 */
export const DEFAULT_NEUTRAL_UI_LEXICON: UiLexiconDictionary = {
  // 1. Режимы обзора библиотеки
  libraryGridLabel: 'Карты',
  libraryGridHint: 'Карточки пространств и карт',
  libraryTopologyLabel: 'Топология',
  libraryTopologyHint: 'Топология связей, источников и вложенных подкарт',
  libraryListLabel: 'Список',
  libraryListHint: 'Компактный табличный индекс',
  opticSwitcherAria: 'Режим обзора библиотеки',
  librarySectionAllHeading: 'Пространства и карты',
  libraryLoadingLabel: 'Загрузка локальной библиотеки…',

  // 2. Горизонтальная преемственность пространств
  sourcesLabel: 'Источники',
  projectionsLabel: 'Проекции',
  lineageLegendPair: 'Источники ↔ Проекции',
  hoverSourceBadge: '↗ Исходная модель',
  hoverProjectionBadge: '✧ Связанная проекция',
  sourcesTooltip: 'Исходные карты знаний, на которые опирается данное пространство',
  projectionsTooltip: 'Связанные пространства, развёрнутые из Горизонта этой карты',
  defaultSourceContextSurface: 'Импульсы · Смысловой резонанс',

  // 3. Полотно топологии / связей
  topologyStageAria: 'Топология и связи пространств',
  topologyStageTitle: 'Топология и связи интеллектуальных пространств',
  topologyExternalHint: 'Показаны также связанные источники из соседних пространств',
  topologyEmptyLinksHint:
    'Чтобы связать карты горизонтальной преемственностью, откройте в любой карте компас ✧ Горизонт и разверните выбранную возможность в связанное пространство.',
  topologyHoverHint:
    'Наведите курсор на любое пространство, чтобы подсветить его источники, связанные проекции и вложенные подкарты.',

  // 4. Линзы фильтрации
  lensHorizonLabel: '✧ С Горизонтом',
  lensLineageLabel: 'Связанные',
  lensPulseLabel: '⚡ Вопросы и опоры',
  lensPulseTooltip: 'Карты с открытыми вопросами, противоречиями или проверяемыми допущениями',
  pulseBadgeTooltip: 'Открытые вопросы и противоречия (эпистемический пульс)',

  // 5. Фоновый буфер импульсов (Zero-Guilt)
  bufferName: 'Импульсы',
  bufferSidebarLabel: 'Импульсы и идеи',
  bufferDrawerAria: 'Импульсы — буфер идей, вопросов и смысловых резонансов',
  bufferSubtitle:
    'Буфер идей, наблюдений и вопросов — без сроков и счётчиков, с авто-резонансом к живым картам',
  bufferTriggerCalmHint:
    'Импульсы: фоновый буфер идей и вопросов без счётчиков долга (⌥⇧S)',
  bufferTriggerResonanceHint:
    'Импульсы: найден смысловой резонанс с открытыми вопросами и целями карт (⌥⇧S)',
  bufferResonanceAria: 'Найден смысловой резонанс в Импульсах',
  bufferDropActionShort: 'В импульсы ↵',
  bufferDropActionHint: 'Сохранить мысль в буфер импульсов без смены экрана (Enter)',
  bufferAddButton: 'Сохранить',
  bufferAddPlaceholder: 'Зафиксировать идею, наблюдение или вопрос…',
  bufferSearchPlaceholder: 'Найти импульс по смыслу или слову…',
  bufferSearchHitsPrefix: 'В импульсах',
  bufferTabActive: 'Активные',
  bufferTabIntegrated: 'Встроенные',
  bufferSectionResonances: 'Смысловой резонанс с картами',
  bufferSectionActive: 'Накопленные импульсы',
  bufferSectionIntegrated: 'Встроенные и развёрнутые импульсы',
  bufferStatusIntegratedTag: '✓ Встроено',
  bufferEmptyTitle: 'Буфер импульсов чист',
  bufferEmptySearchTitle: 'Совпадений среди импульсов не найдено',
  bufferEmptyIntegratedTitle: 'Пока нет встроенных импульсов',
  bufferEmptyDesc:
    'Фиксируйте здесь быстрые гипотезы, наблюдения и вопросы со стартового экрана или по ⌥⇧S внутри любой карты — без необходимости сразу выбирать им папку или структуру.',
  bufferDeleteItemTitle: 'Удалить импульс',

  // 6. Быстрый сброс `⌥⇧S`
  quickDropAria: 'Быстрая фиксация мысли в Импульсы',
  quickDropPlaceholder: 'Зафиксировать мысль, гипотезу или вопрос в Импульсы…',
  quickDropFromMapPlaceholder: 'Зафиксировать импульс (из «{title}»)…',
  quickDropVoiceAria: 'Голосовой ввод импульса',
  quickDropCloseAria: 'Закрыть окно фиксации импульса',
  quickDropSavedFeedback: 'Импульс сохранён',

  // 7. Интеграция и разворачивание
  integrateIntoMapBtn: 'Встроить в карту',
  integrateAndLinkBridgeBtn: 'Встроить и связать с источником',
  integratePickerLabel: 'Встроить в карту…',
  integrateMatchedPickerLabel: 'Встроить («{title}»…)',
  integrateOptionCta: 'Встроить →',
  unfoldToNewMapBtn: 'Развернуть в карту',
  unfoldToNewMapHint: 'Создать новую карту с этой мыслью в центре и в ориентире Намерения',
  bridgeReactionBadge: '✧ Межкартовый мост',
  bridgeReactionHint: 'Связывает два пространства ссылкой на исходную карту',

  // 8. Строка быстрого старта, импорт/бэкап и приветствие
  searchPlaceholder: 'Найти карту, цель или импульс…',
  emergenceMouthAria: 'Быстрое создание карты и фиксация импульсов',
  emergencePlaceholder:
    'Сформулировать тему, вопрос для новой карты или зафиксировать импульс…',
  emergenceIdleHint:
    'Клик «Новая карта» — чистый холст · Текст + Enter — сохранить в Импульсы',
  emergenceActiveHint:
    'Enter — сохранить в Импульсы · ⌘Enter — сразу раскрыть в карту',
  emergenceWhisperSaved: 'Импульс сохранён в буфере →',
  emergenceWhisperMatched: 'Импульс сохранён · найден резонанс с «{title}» →',
  inflowSectionLabel: 'Импорт и открытие (Inflow)',
  preserveSectionLabel: 'Резервная копия среды (Preserve)',
  backupWholeLibraryLabel: 'Скачать резервную копию всех карт (.zip)',
  dropOverlayTitle: 'Отпустите файл, чтобы импортировать в библиотеку',
  welcomeBannerTitle:
    'Добро пожаловать в локальное пространство мышления (без аккаунтов и облаков)',
  emptyLibraryTitle: 'Локальное интеллектуальное пространство',
  emptyTerritoryTitle: 'В этом пространстве пока нет карт',
  emptyLibraryDesc:
    'Все карты и импульсы хранятся локально прямо в этом браузере без отправки на сервер. Начните с темы в строке выше, чистого холста или готового путеводителя.',
  backupRestoredBufferPart: ', импульсов — {count}',
  backupSavedBufferPart: ', импульсов: {count}',

  // 9. Живые поверхности и узлы шапки редактора
  surfaceOrganicLabel: 'Органика',
  surfaceSpeedLabel: 'Капсулы',
  surfaceRadialLabel: 'Радиус',
  surfaceCaptureLabel: 'Поток',
  editorOpticsLabel: 'Оптика',
  editorEmergenceNarrativeLabel: 'Исток',
  editorEmergenceFunctionalLabel: 'Карта',
  editorProjectionNarrativeLabel: 'Проекция',
  editorProjectionFunctionalLabel: 'Экспорт',
};

/**
 * 3. ПРИКЛАДНОЙ / ПРАГМАТИЧНЫЙ СЛОВАРЬ (`functional`).
 * Максимально привычный бытовой язык рабочих инструментов без философских и когнитивных терминов.
 */
export const FUNCTIONAL_PRAGMATIC_UI_LEXICON: UiLexiconDictionary = {
  // 1. Режимы обзора библиотеки
  libraryGridLabel: 'Плитка',
  libraryGridHint: 'Карточки карт с превью',
  libraryTopologyLabel: 'Связи',
  libraryTopologyHint: 'Схема связей между картами и подкартами',
  libraryListLabel: 'Список',
  libraryListHint: 'Компактный список карт',
  opticSwitcherAria: 'Вид списка карт',
  librarySectionAllHeading: 'Все карты',
  libraryLoadingLabel: 'Загрузка карт…',

  // 2. Горизонтальная преемственность
  sourcesLabel: 'Основано на',
  projectionsLabel: 'Продолжения',
  lineageLegendPair: 'Исходные ↔ Связанные',
  hoverSourceBadge: '↗ Исходная карта',
  hoverProjectionBadge: '✧ Связанная карта',
  sourcesTooltip: 'Исходные карты, на материале которых создана эта карта',
  projectionsTooltip: 'Новые карты, выделенные из целей этой карты',
  defaultSourceContextSurface: 'Заметки · Автоподбор',

  // 3. Полотно связей
  topologyStageAria: 'Схема связей карт',
  topologyStageTitle: 'Схема связей между картами и подкартами',
  topologyExternalHint: 'Показаны также связанные карты из других разделов',
  topologyEmptyLinksHint:
    'Чтобы связать карты между собой, откройте панель ✧ Горизонт в любой карте и выделите направление в отдельную связанную карту.',
  topologyHoverHint:
    'Наведите курсор на карту, чтобы подсветить связанные с ней карты и вложенные подкарты.',

  // 4. Линзы фильтрации
  lensHorizonLabel: '✧ С целями',
  lensLineageLabel: 'Со связями',
  lensPulseLabel: '⚡ С вопросами',
  lensPulseTooltip: 'Карты, в которых есть открытые вопросы или непроверенные допущения',
  pulseBadgeTooltip: 'Открытые вопросы и спорные места на карте',

  // 5. Буфер быстрых заметок
  bufferName: 'Заметки',
  bufferSidebarLabel: 'Быстрые заметки',
  bufferDrawerAria: 'Быстрые заметки и идеи к картам',
  bufferSubtitle:
    'Черновик быстрых мыслей и вопросов с автоматическим подбором подходящих карт',
  bufferTriggerCalmHint: 'Быстрые заметки и черновые идеи (⌥⇧S)',
  bufferTriggerResonanceHint: 'Заметки: найдены подходящие карты для ваших идей (⌥⇧S)',
  bufferResonanceAria: 'Найдены подходящие карты для заметок',
  bufferDropActionShort: 'В заметки ↵',
  bufferDropActionHint: 'Сохранить в быстрые заметки без перехода на холст (Enter)',
  bufferAddButton: 'Добавить',
  bufferAddPlaceholder: 'Записать быструю идею или вопрос…',
  bufferSearchPlaceholder: 'Поиск по заметкам…',
  bufferSearchHitsPrefix: 'В заметках',
  bufferTabActive: 'Черновики',
  bufferTabIntegrated: 'Добавленные',
  bufferSectionResonances: 'Подходящие по смыслу карты',
  bufferSectionActive: 'Сохранённые заметки',
  bufferSectionIntegrated: 'Добавленные на карты',
  bufferStatusIntegratedTag: '✓ На карте',
  bufferEmptyTitle: 'Пока нет быстрых заметок',
  bufferEmptySearchTitle: 'Заметок по запросу не найдено',
  bufferEmptyIntegratedTitle: 'Пока нет добавленных на карты заметок',
  bufferEmptyDesc:
    'Сохраняйте сюда быстрые мысли со стартового экрана или по ⌥⇧S из любой карты, чтобы позже добавить их на нужную карту.',
  bufferDeleteItemTitle: 'Удалить заметку',

  // 6. Быстрый сброс `⌥⇧S`
  quickDropAria: 'Быстрая заметка',
  quickDropPlaceholder: 'Записать быструю мысль или вопрос…',
  quickDropFromMapPlaceholder: 'Быстрая заметка (из «{title}»)…',
  quickDropVoiceAria: 'Надиктовать заметку голосом',
  quickDropCloseAria: 'Закрыть окно быстрой заметки',
  quickDropSavedFeedback: 'Заметка сохранена',

  // 7. Добавление на карту
  integrateIntoMapBtn: 'Добавить на карту',
  integrateAndLinkBridgeBtn: 'Добавить и связать карты',
  integratePickerLabel: 'Добавить на карту…',
  integrateMatchedPickerLabel: 'Добавить («{title}»…)',
  integrateOptionCta: 'Добавить →',
  unfoldToNewMapBtn: 'Создать карту',
  unfoldToNewMapHint: 'Создать новую карту из текста этой заметки',
  bridgeReactionBadge: '✧ Связь двух карт',
  bridgeReactionHint: 'Добавляет ссылку между исходной и целевой картой',

  // 8. Строка быстрого старта и архив
  searchPlaceholder: 'Найти карту, цель или заметку…',
  emergenceMouthAria: 'Создание новой карты или быстрой заметки',
  emergencePlaceholder: 'Введите тему новой карты или текст быстрой заметки…',
  emergenceIdleHint:
    'Клик «Новая карта» — пустой холст · Текст + Enter — сохранить в заметки',
  emergenceActiveHint:
    'Enter — сохранить в заметки · ⌘Enter — сразу открыть новую карту',
  emergenceWhisperSaved: 'Сохранено в быстрые заметки →',
  emergenceWhisperMatched: 'Сохранено · подходит к карте «{title}» →',
  inflowSectionLabel: 'Открыть / Импортировать файл',
  preserveSectionLabel: 'Резервное копирование',
  backupWholeLibraryLabel: 'Скачать архив всех карт (.zip)',
  dropOverlayTitle: 'Отпустите файл для импорта карты или архива',
  welcomeBannerTitle: 'Локальный редактор интеллект-карт (без регистрации и облаков)',
  emptyLibraryTitle: 'У вас пока нет сохранённых карт',
  emptyTerritoryTitle: 'В этом разделе пока нет карт',
  emptyLibraryDesc:
    'Все карты хранятся локально в браузере. Введите тему выше, создайте чистую карту или выберите готовый шаблон.',
  backupRestoredBufferPart: ', заметок — {count}',
  backupSavedBufferPart: ', заметок: {count}',

  // 9. Поверхности и узлы шапки редактора
  surfaceOrganicLabel: 'Органика',
  surfaceSpeedLabel: 'Схема',
  surfaceRadialLabel: 'Круг 360°',
  surfaceCaptureLabel: 'Набросок',
  editorOpticsLabel: 'Методики',
  editorEmergenceNarrativeLabel: 'Файл',
  editorEmergenceFunctionalLabel: 'Карта',
  editorProjectionNarrativeLabel: 'Поделиться',
  editorProjectionFunctionalLabel: 'Экспорт',
};

export type UiLexiconCategoryId =
  | 'library'
  | 'lineage'
  | 'topology'
  | 'lenses'
  | 'buffer'
  | 'quick-drop'
  | 'integration'
  | 'emergence'
  | 'editor-header';

export interface UiLexiconCategoryMeta {
  id: UiLexiconCategoryId;
  label: string;
  description: string;
}

export const UI_LEXICON_CATEGORIES: ReadonlyArray<UiLexiconCategoryMeta> = [
  {
    id: 'library',
    label: '1. Обзор пространства (Home)',
    description: 'Три режима взгляда на библиотеку карт, заголовки и состояния загрузки.',
  },
  {
    id: 'lineage',
    label: '2. Преемственность M ↔ N (Корни и Ростки)',
    description: 'Горизонтальное родство пространств без иерархического подчинения.',
  },
  {
    id: 'topology',
    label: '3. Полотно Микоризы / Топологии',
    description: 'Интерактивный SVG-граф связей между территориями, корнями и подкартами.',
  },
  {
    id: 'lenses',
    label: '4. Линзы фокусировки и Пульс',
    description: 'Фильтры внимания к Горизонту, межкартовым связям и точкам эпистемического роста.',
  },
  {
    id: 'buffer',
    label: '5. Почва / Буфер импульсов (Zero-Guilt)',
    description: 'Фоновая среда созревания сырых идей и вопросов без счётчиков долга и дедлайнов.',
  },
  {
    id: 'quick-drop',
    label: '6. Мгновенный сброс мысли (⌥⇧S)',
    description: 'Невесомая капсула фиксации идеи поверх открытой карты без потери потока.',
  },
  {
    id: 'integration',
    label: '7. Прививка и Проращивание',
    description: 'Органическое вживление созревшей мысли в живую карту либо рождение новой карты.',
  },
  {
    id: 'emergence',
    label: '8. Устье зарождения, Приток и Среда',
    description: 'Точка входа мысли на Home, разделение Inflow и Preserve (.mindmapix.zip).',
  },
  {
    id: 'editor-header',
    label: '9. Поверхности и шапка холста',
    description: 'Четыре синхронизированные поверхности графа и опорные узлы верхней среды редактора.',
  },
];

export interface UiLexiconConceptSpec {
  key: UiLexiconKey;
  category: UiLexiconCategoryId;
  conceptTitle: string;
  /** Какую точную физику и смысл удерживает исходный садовый термин (Источник правды) */
  ontologicalEssence: string;
  /** Обязательные шаблонные переменные, если строка параметризована */
  placeholders?: ReadonlyArray<string>;
}

/**
 * Полный онтологический реестр терминов: связывает каждый ключ интерфейса с его смысловым ядром
 * из исходного садового канона (`ONTOLOGICAL_GARDEN_UI_LEXICON`).
 */
export const UI_LEXICON_ONTOLOGY_CATALOG: ReadonlyArray<UiLexiconConceptSpec> = [
  // --- 1. library ---
  {
    key: 'libraryGridLabel',
    category: 'library',
    conceptTitle: 'Основной вид живых пространств',
    ontologicalEssence:
      'В садовом каноне («Сад») подчёркивает, что перед человеком не мёртвый склад файлов, а культивируемая среда живых тем.',
  },
  {
    key: 'libraryGridHint',
    category: 'library',
    conceptTitle: 'Подсказка основного вида карточек',
    ontologicalEssence: 'Поясняет визуальный обзор пространств с их живыми контурами и ориентирами.',
  },
  {
    key: 'libraryTopologyLabel',
    category: 'library',
    conceptTitle: 'Оптика межкартовых связей',
    ontologicalEssence:
      '«Микориза» точно передаёт подземную симбиотическую сеть обмена питанием между самостоятельными деревьями (а не жёсткую блок-схему).',
  },
  {
    key: 'libraryTopologyHint',
    category: 'library',
    conceptTitle: 'Подсказка оптики межкартовых связей',
    ontologicalEssence: 'Раскрывает сочетание горизонтальных связей M↔N и вертикальных вложенных подкарт.',
  },
  {
    key: 'libraryListLabel',
    category: 'library',
    conceptTitle: 'Компактный индексный вид',
    ontologicalEssence: 'Спокойный линейный реестр для быстрого сканирования больших библиотек.',
  },
  {
    key: 'libraryListHint',
    category: 'library',
    conceptTitle: 'Подсказка компактного списка',
    ontologicalEssence: 'Поясняет назначение табличного индекса без визуального шума.',
  },
  {
    key: 'opticSwitcherAria',
    category: 'library',
    conceptTitle: 'Aria-описание переключателя оптик Home',
    ontologicalEssence: 'Определяет переключатель как смену оптики взгляда на одно и то же пространство.',
  },
  {
    key: 'librarySectionAllHeading',
    category: 'library',
    conceptTitle: 'Заголовок сетки пространств под карточкой «В потоке»',
    ontologicalEssence: 'Отделяет текущую фокусную карту («В потоке») от остального ландшафта пространств.',
  },
  {
    key: 'libraryLoadingLabel',
    category: 'library',
    conceptTitle: 'Индикатор пробуждения локальной базы',
    ontologicalEssence: 'Напоминает о локальной природе среды прямо в браузере пользователя.',
  },

  // --- 2. lineage ---
  {
    key: 'sourcesLabel',
    category: 'lineage',
    conceptTitle: 'Питающие карты-предшественники',
    ontologicalEssence:
      '«Корни» передают живое питание смыслом из прошлых исследований — в отличие от сухой библиографической сноски.',
  },
  {
    key: 'projectionsLabel',
    category: 'lineage',
    conceptTitle: 'Отпочкованные карты будущего',
    ontologicalEssence:
      '«Ростки» передают рождение самостоятельного нового организма из созревшей возможности Горизонта без разрушения материнской карты.',
  },
  {
    key: 'lineageLegendPair',
    category: 'lineage',
    conceptTitle: 'Парная формула горизонтальной преемственности',
    ontologicalEssence: 'Показывает двунаправленный поток смысла из прошлого опыта в новые начинания (M ↔ N).',
  },
  {
    key: 'hoverSourceBadge',
    category: 'lineage',
    conceptTitle: 'Отклик карточки-источника при наведении на потомка',
    ontologicalEssence: 'Мгновенно проявляет, откуда выросла рассматриваемая карта, через тихий периферический резонанс.',
  },
  {
    key: 'hoverProjectionBadge',
    category: 'lineage',
    conceptTitle: 'Отклик карточки-потомка при наведении на источник',
    ontologicalEssence: 'Показывает, какие живые продолжения дала рассматриваемая карта.',
  },
  {
    key: 'sourcesTooltip',
    category: 'lineage',
    conceptTitle: 'Пояснение связи с картами-источниками',
    ontologicalEssence: 'Объясняет горизонтальное наследование опорных узлов (`rootOrigins`).',
  },
  {
    key: 'projectionsTooltip',
    category: 'lineage',
    conceptTitle: 'Пояснение связи с отпочкованными пространствами',
    ontologicalEssence: 'Объясняет происхождение новых пространств из поверхности `✧ Горизонт`.',
  },
  {
    key: 'defaultSourceContextSurface',
    category: 'lineage',
    conceptTitle: 'Метка контекста при авто-сшивке карт через семя/импульс',
    ontologicalEssence: 'Фиксирует в родословной карты, что мост возник через смысловой резонанс в Почве/буфере.',
  },

  // --- 3. topology ---
  {
    key: 'topologyStageAria',
    category: 'topology',
    conceptTitle: 'Aria-метка холста межкартовой топологии',
    ontologicalEssence: 'Описывает интерактивное полотно связей между пространствами.',
  },
  {
    key: 'topologyStageTitle',
    category: 'topology',
    conceptTitle: 'Заголовок полотна межкартовых связей',
    ontologicalEssence: 'Задаёт масштаб взгляда с высоты экосистемы всех территорий и их переплетений.',
  },
  {
    key: 'topologyExternalHint',
    category: 'topology',
    conceptTitle: 'Пояснение о внешних корнях из соседних территорий',
    ontologicalEssence: 'Объясняет пунктирные «призрачные» узлы карт из других пространств, питающие текущую территорию.',
  },
  {
    key: 'topologyEmptyLinksHint',
    category: 'topology',
    conceptTitle: 'Обучающая подсказка при отсутствии межкартовых связей',
    ontologicalEssence: 'Ненавязчиво учит механике проращивания пространств через компас `✧ Горизонт`.',
  },
  {
    key: 'topologyHoverHint',
    category: 'topology',
    conceptTitle: 'Подсказка интерактивного исследования графа связей',
    ontologicalEssence: 'Приглашает навести курсор для подсветки живого соседства карты.',
  },

  // --- 4. lenses ---
  {
    key: 'lensHorizonLabel',
    category: 'lenses',
    conceptTitle: 'Линза карт с намерением и Горизонтом',
    ontologicalEssence: 'Выделяет пространства, в которых сформулирован вектор будущего (`Намерение` / `✧ Цель`).',
  },
  {
    key: 'lensLineageLabel',
    category: 'lenses',
    conceptTitle: 'Линза карт, вплетённых в межкартовую сеть',
    ontologicalEssence: 'В садовом каноне («🌱 В микоризе») выделяет карты, уже соединённые корнями, ростками или подкартами.',
  },
  {
    key: 'lensPulseLabel',
    category: 'lenses',
    conceptTitle: 'Линза активного эпистемического пульса',
    ontologicalEssence:
      '«⚡ Точки роста» в садовой онтологии превращают вопросы и противоречия из «ошибок/долгов» в места живого развития мысли!',
  },
  {
    key: 'lensPulseTooltip',
    category: 'lenses',
    conceptTitle: 'Подсказка линзы эпистемического пульса',
    ontologicalEssence: 'Раскрывает три сигнала пульса: открытые вопросы `?`, трения `⚡` и проверяемые опоры/допущения.',
  },
  {
    key: 'pulseBadgeTooltip',
    category: 'lenses',
    conceptTitle: 'Подсказка индикатора пульса на карточке карты',
    ontologicalEssence: 'Поясняет восходящий сигнал вопросов и трений из самой карты и её вложенных подкарт.',
  },

  // --- 5. buffer ---
  {
    key: 'bufferName',
    category: 'buffer',
    conceptTitle: 'Имя фонового слоя вызревания мыслей',
    ontologicalEssence:
      '«Почва» — ключевой онтологический концепт: в отличие от «Инбокса» (требующего разбора и рождающего вину), в почве семя может спокойно лежать до момента естественного резонанса.',
  },
  {
    key: 'bufferSidebarLabel',
    category: 'buffer',
    conceptTitle: 'Пункт фонового слоя в боковой панели Classic',
    ontologicalEssence: 'Развёрнутое имя слоя вместе с его единицами хранения (семенами / идеями).',
  },
  {
    key: 'bufferDrawerAria',
    category: 'buffer',
    conceptTitle: 'Aria-описание выезжающей панели Почвы / Импульсов',
    ontologicalEssence: 'Связывает хранение сырых мыслей и механизм открытых валентностей.',
  },
  {
    key: 'bufferSubtitle',
    category: 'buffer',
    conceptTitle: 'Подзаголовок философии Zero-Guilt внутри панели',
    ontologicalEssence: 'Прямо снимает тревогу дедлайнов и объясняет самопроизвольный отклик мыслей живым картам.',
  },
  {
    key: 'bufferTriggerCalmHint',
    category: 'buffer',
    conceptTitle: 'Тултип кнопки слоя в состоянии покоя',
    ontologicalEssence: 'Сообщает о тихом хранении без счётчиков долга и напоминает глобальный хоткей `⌥⇧S`.',
  },
  {
    key: 'bufferTriggerResonanceHint',
    category: 'buffer',
    conceptTitle: 'Тултип кнопки слоя при возникшем резонансе',
    ontologicalEssence: 'Объясняет мягкую светящуюся точку: мысль из запаса созвучна открытому вопросу или цели карты.',
  },
  {
    key: 'bufferResonanceAria',
    category: 'buffer',
    conceptTitle: 'Aria-метка индикатора резонанса',
    ontologicalEssence: 'Доступное описание биоморфного маяка без тревожных чисел.',
  },
  {
    key: 'bufferDropActionShort',
    category: 'buffer',
    conceptTitle: 'Короткий глагол/действие быстрого сброса (Enter)',
    ontologicalEssence: 'Короткая формула мгновенного отпускания мысли без ухода с текущего экрана.',
  },
  {
    key: 'bufferDropActionHint',
    category: 'buffer',
    conceptTitle: 'Подсказка кнопки быстрого сброса в Устье',
    ontologicalEssence: 'Подчёркивает сохранение фокуса: мысль уложена за 1 нажатие без смены контекста.',
  },
  {
    key: 'bufferAddButton',
    category: 'buffer',
    conceptTitle: 'Кнопка добавления внутри открытой панели',
    ontologicalEssence: 'В садовом каноне «Бросить» передаёт лёгкость жеста без формального заполнения полей.',
  },
  {
    key: 'bufferAddPlaceholder',
    category: 'buffer',
    conceptTitle: 'Плейсхолдер ввода новой мысли в панели',
    ontologicalEssence: 'Приглашает фиксировать сырые наблюдения, гипотезы и вопросы в свободной форме.',
  },
  {
    key: 'bufferSearchPlaceholder',
    category: 'buffer',
    conceptTitle: 'Плейсхолдер поиска внутри слоя',
    ontologicalEssence: 'Ориентирует на поиск по смыслу и ключевым словам.',
  },
  {
    key: 'bufferSearchHitsPrefix',
    category: 'buffer',
    conceptTitle: 'Префикс найденных мыслей при поиске `/` на Home',
    ontologicalEssence: 'Показывает, что глобальный поиск ищет не только по готовым картам, но и в слое вызревающих мыслей.',
  },
  {
    key: 'bufferTabActive',
    category: 'buffer',
    conceptTitle: 'Вкладка ожидающих / зреющих мыслей',
    ontologicalEssence: 'Обозначает живой запас идей, ещё не встроенных в конкретное дерево.',
  },
  {
    key: 'bufferTabIntegrated',
    category: 'buffer',
    conceptTitle: 'Вкладка уже укоренённых / встроенных мыслей',
    ontologicalEssence: 'Хранит спокойную историю идей, которые уже стали частью карт или выросли в отдельные карты.',
  },
  {
    key: 'bufferSectionResonances',
    category: 'buffer',
    conceptTitle: 'Заголовок секции открытых валентностей',
    ontologicalEssence: 'Показывает момент «химического/смыслового сродства» между сырой мыслью и живой картой.',
  },
  {
    key: 'bufferSectionActive',
    category: 'buffer',
    conceptTitle: 'Заголовок потока активных мыслей',
    ontologicalEssence: 'Спокойный тон фонового пространства без давления срочности.',
  },
  {
    key: 'bufferSectionIntegrated',
    category: 'buffer',
    conceptTitle: 'Заголовок истории воплощённых мыслей',
    ontologicalEssence: 'Объединяет оба пути воплощения: прививку в существующую карту и проращивание в новую.',
  },
  {
    key: 'bufferStatusIntegratedTag',
    category: 'buffer',
    conceptTitle: 'Бейдж воплощённой мысли на карточке',
    ontologicalEssence: 'В садовом каноне «✓ Укоренено» означает, что мысль обрела своё место в живой структуре.',
  },
  {
    key: 'bufferEmptyTitle',
    category: 'buffer',
    conceptTitle: 'Заголовок пустого состояния слоя',
    ontologicalEssence: 'Звучит как покой и готовность принять мысль, а не как «пустой список задач».',
  },
  {
    key: 'bufferEmptySearchTitle',
    category: 'buffer',
    conceptTitle: 'Заголовок отсутствия совпадений при поиске в слое',
    ontologicalEssence: 'Нейтральный ответ при фильтрации.',
  },
  {
    key: 'bufferEmptyIntegratedTitle',
    category: 'buffer',
    conceptTitle: 'Заголовок пустой вкладки воплощённых мыслей',
    ontologicalEssence: 'Спокойно сообщает, что прививок пока не было.',
  },
  {
    key: 'bufferEmptyDesc',
    category: 'buffer',
    conceptTitle: 'Обучающее описание пустого слоя',
    ontologicalEssence: 'Раскрывает связку Home + `⌥⇧S` внутри любой карты и свободу от преждевременной классификации по папкам.',
  },
  {
    key: 'bufferDeleteItemTitle',
    category: 'buffer',
    conceptTitle: 'Подсказка удаления записи из слоя',
    ontologicalEssence: 'Тихая уборка неактуальной мысли.',
  },

  // --- 6. quick-drop ---
  {
    key: 'quickDropAria',
    category: 'quick-drop',
    conceptTitle: 'Aria-метка капсулы `⌥⇧S` поверх карты',
    ontologicalEssence: 'Определяет оверлей как мгновенный боковой сброс мысли без разрушения потока в текущей карте.',
  },
  {
    key: 'quickDropPlaceholder',
    category: 'quick-drop',
    conceptTitle: 'Плейсхолдер капсулы `⌥⇧S` (без контекста карты)',
    ontologicalEssence: 'Приглашает за 2 секунды отпустить побочную мысль в фоновый слой.',
  },
  {
    key: 'quickDropFromMapPlaceholder',
    category: 'quick-drop',
    conceptTitle: 'Плейсхолдер капсулы `⌥⇧S` (с именем текущей карты)',
    ontologicalEssence:
      'Показывает, что мысль запомнит карту своего рождения (`originMapId`), чтобы в будущем сшить межкартовый мост!',
    placeholders: ['{title}'],
  },
  {
    key: 'quickDropVoiceAria',
    category: 'quick-drop',
    conceptTitle: 'Подсказка голосового ввода в капсуле `⌥⇧S`',
    ontologicalEssence: 'Фиксация живой речи до её редактирования внутренним цензором.',
  },
  {
    key: 'quickDropCloseAria',
    category: 'quick-drop',
    conceptTitle: 'Aria-метка закрытия капсулы `⌥⇧S`',
    ontologicalEssence: 'Мгновенный возврат на холст по `Esc`.',
  },
  {
    key: 'quickDropSavedFeedback',
    category: 'quick-drop',
    conceptTitle: 'Тихое подтверждение после сброса по `⌥⇧S`',
    ontologicalEssence: 'Короткий успокаивающий сигнал: мысль надёжно сохранена, можно продолжать работу на карте.',
  },

  // --- 7. integration ---
  {
    key: 'integrateIntoMapBtn',
    category: 'integration',
    conceptTitle: 'Действие вживления мысли в существующую карту',
    ontologicalEssence:
      '«Привить в карту» точнее, чем «вставить»: мысль входит как живой свободный листок рядом с резонирующей веткой, не ломая её крону.',
  },
  {
    key: 'integrateAndLinkBridgeBtn',
    category: 'integration',
    conceptTitle: 'Действие прививки межкартового моста',
    ontologicalEssence:
      'Особый акт: мысль родилась в карте A, а пригодилась в карте B — при прививке между A и B автоматически прорастает связь преемственности!',
  },
  {
    key: 'integratePickerLabel',
    category: 'integration',
    conceptTitle: 'Кнопка ручного выбора карты для прививки',
    ontologicalEssence: 'Позволяет вручную направить мысль в любую карту библиотеки.',
  },
  {
    key: 'integrateMatchedPickerLabel',
    category: 'integration',
    conceptTitle: 'Кнопка прививки с подсказкой лучшего резонанса',
    ontologicalEssence: 'Подсвечивает наиболее созвучную карту прямо на чипе действия.',
    placeholders: ['{title}'],
  },
  {
    key: 'integrateOptionCta',
    category: 'integration',
    conceptTitle: 'Глагол подтверждения в выпадающем списке карт',
    ontologicalEssence: 'Короткий призыв к действию напротив выбранной карты.',
  },
  {
    key: 'unfoldToNewMapBtn',
    category: 'integration',
    conceptTitle: 'Действие рождения новой самостоятельной карты из семени',
    ontologicalEssence:
      '«Прорастить в карту» передаёт фазовый переход: малая мысль становится центральным ядром и Намерением нового пространства.',
  },
  {
    key: 'unfoldToNewMapHint',
    category: 'integration',
    conceptTitle: 'Подсказка рождения новой карты из семени/импульса',
    ontologicalEssence: 'Поясняет, что текст мысли одновременно станет центром карты и ориентиром её Намерения.',
  },
  {
    key: 'bridgeReactionBadge',
    category: 'integration',
    conceptTitle: 'Бейдж межкартовой валентности',
    ontologicalEssence: 'Обозначает третий тип резонанса (помимо `+ Подкрепляет` и `⚡ Проверка опоры`) — сшивку двух разных карт.',
  },
  {
    key: 'bridgeReactionHint',
    category: 'integration',
    conceptTitle: 'Подсказка бейджа межкартового моста',
    ontologicalEssence: 'Объясняет автоматическое появление горизонтальной связи с картой-источником.',
  },

  // --- 8. emergence ---
  {
    key: 'searchPlaceholder',
    category: 'emergence',
    conceptTitle: 'Плейсхолдер глобального поиска `/` в центральном острове',
    ontologicalEssence: 'Единый вход поиска по трём измерениям: картам, целям Горизонта и фоновому слою семян/импульсов.',
  },
  {
    key: 'emergenceMouthAria',
    category: 'emergence',
    conceptTitle: 'Aria-описание центральной строки зарождения на Home',
    ontologicalEssence: '«Устье» — место, где неструктурированный поток мысли впервые входит в среду (либо в карту, либо в Почву).',
  },
  {
    key: 'emergencePlaceholder',
    category: 'emergence',
    conceptTitle: 'Главный приглашающий плейсхолдер на домашнем экране',
    ontologicalEssence: 'Снимает страх белого листа: можно написать тему, задать вопрос или просто сбросить сырую мысль.',
  },
  {
    key: 'emergenceIdleHint',
    category: 'emergence',
    conceptTitle: 'Спокойная подсказка под пустой строкой Устья',
    ontologicalEssence: 'Разводит два базовых ритма: 1 клик в чистый холст или быстрый текстовый сброс по `Enter`.',
  },
  {
    key: 'emergenceActiveHint',
    category: 'emergence',
    conceptTitle: 'Подсказка развилки клавиш при наборе текста (`Enter` vs `⌘Enter`)',
    ontologicalEssence: 'Даёт пальцам мгновенный выбор: отложить в фоновый слой (`Enter`) или сразу войти в глубокую карту (`⌘Enter`).',
  },
  {
    key: 'emergenceWhisperSaved',
    category: 'emergence',
    conceptTitle: 'Тихий отклик («шёпот») после сброса мысли без резонанса',
    ontologicalEssence: 'Ненавязчивая обратная связь вместо всплывающих тостов, перекрывающих экран.',
  },
  {
    key: 'emergenceWhisperMatched',
    category: 'emergence',
    conceptTitle: 'Тихий отклик («шёпот») при мгновенном резонансе с картой',
    ontologicalEssence: 'Волшебный момент живой среды: только что брошенная мысль сразу откликнулась существующей карте!',
    placeholders: ['{title}'],
  },
  {
    key: 'inflowSectionLabel',
    category: 'emergence',
    conceptTitle: 'Секция привнесения внешних файлов в меню Среды',
    ontologicalEssence: 'Онтологическая ось `Inflow` — всё, что входит в среду извне (`.omx`, `.imx`, `.mmap`, `.mytx`).',
  },
  {
    key: 'preserveSectionLabel',
    category: 'emergence',
    conceptTitle: 'Секция сохранения самой среды в меню Среды',
    ontologicalEssence: 'Онтологическая ось `Preserve` (в отличие от конечного экспорта-проекции `PDF/PNG`) — сохранение жизни всей среды.',
  },
  {
    key: 'backupWholeLibraryLabel',
    category: 'emergence',
    conceptTitle: 'Команда полного резервного архива `.mindmapix.zip`',
    ontologicalEssence: 'Сохраняет целиком все территории, карты, подкарты, корни и семена Почвы одним автономным файлом.',
  },
  {
    key: 'dropOverlayTitle',
    category: 'emergence',
    conceptTitle: 'Приветствие полноэкранного Drag & Drop оверлея',
    ontologicalEssence: 'Дружелюбный приём любого перетаскиваемого архива или карты.',
  },
  {
    key: 'welcomeBannerTitle',
    category: 'emergence',
    conceptTitle: 'Приветственный заголовок при самом первом открытии',
    ontologicalEssence: 'С первой секунды задаёт ощущение приватного, суверенного пространства мышления без облачной слежки.',
  },
  {
    key: 'emptyLibraryTitle',
    category: 'emergence',
    conceptTitle: 'Заголовок пустой библиотеки',
    ontologicalEssence: 'Представляет пустой экран не как «отсутствие файлов», а как открытое интеллектуальное пространство.',
  },
  {
    key: 'emptyTerritoryTitle',
    category: 'emergence',
    conceptTitle: 'Заголовок пустого выбранного пространства (Workspace)',
    ontologicalEssence: 'Спокойно обозначает новую незаселённую территорию.',
  },
  {
    key: 'emptyLibraryDesc',
    category: 'emergence',
    conceptTitle: 'Пояснение local-first природы на пустом экране',
    ontologicalEssence: 'Укрепляет доверие к локальному хранению и подсказывает три естественные точки старта.',
  },
  {
    key: 'backupRestoredBufferPart',
    category: 'emergence',
    conceptTitle: 'Фрагмент отчёта о восстановлении архива (счётчик семян/импульсов)',
    ontologicalEssence: 'Подтверждает, что фоновый слой мыслей восстановлен из `.mindmapix.zip` без потерь.',
    placeholders: ['{count}'],
  },
  {
    key: 'backupSavedBufferPart',
    category: 'emergence',
    conceptTitle: 'Фрагмент отчёта о сохранении архива (счётчик семян/импульсов)',
    ontologicalEssence: 'Подтверждает, что фоновый слой мыслей включён в резервную копию.',
    placeholders: ['{count}'],
  },

  // --- 9. editor-header ---
  {
    key: 'surfaceOrganicLabel',
    category: 'editor-header',
    conceptTitle: 'Поверхность 1: Живая органическая карта',
    ontologicalEssence: 'Пластичные ветви Безье с природным сужением для глубокого выращивания смысловой кроны.',
  },
  {
    key: 'surfaceSpeedLabel',
    category: 'editor-header',
    conceptTitle: 'Поверхность 2: Компактная структурная сборка',
    ontologicalEssence: 'Чёткие капсулы для инженерной декомпозиции и быстрой упаковки длинных формулировок.',
  },
  {
    key: 'surfaceRadialLabel',
    category: 'editor-header',
    conceptTitle: 'Поверхность 3: Кольцевой обзор баланса 360°',
    ontologicalEssence: 'Взгляд на пропорции и вес всех ветвей системы сверху (Sunburst).',
  },
  {
    key: 'surfaceCaptureLabel',
    category: 'editor-header',
    conceptTitle: 'Поверхность 4: Скоростной поток до иерархии',
    ontologicalEssence: 'Свободный выплеск речи и пузырей без преждевременной структурной критики с последующей седиментацией.',
  },
  {
    key: 'editorOpticsLabel',
    category: 'editor-header',
    conceptTitle: 'Мультиплексор эпистемических линз (`🧭 Оптика ▾`)',
    ontologicalEssence: 'Сменные методологические линзы (AQAL, Полюса компромиссов, ТРИЗ), не ломающие сам граф.',
  },
  {
    key: 'editorEmergenceNarrativeLabel',
    category: 'editor-header',
    conceptTitle: 'Левый глиф намерения (нарративный режим подписи)',
    ontologicalEssence: '«Исток» — точка зарождения нового пространства или привнесения материала извне.',
  },
  {
    key: 'editorEmergenceFunctionalLabel',
    category: 'editor-header',
    conceptTitle: 'Левый глиф намерения (функциональный режим подписи)',
    ontologicalEssence: 'Привычный ориентир меню операций с картой.',
  },
  {
    key: 'editorProjectionNarrativeLabel',
    category: 'editor-header',
    conceptTitle: 'Правый глиф намерения (нарративный режим подписи)',
    ontologicalEssence: '«Проекция» объединяет живой показ (F5), маршруты рассказа и отчуждаемые слепки на внешние носители.',
  },
  {
    key: 'editorProjectionFunctionalLabel',
    category: 'editor-header',
    conceptTitle: 'Правый глиф намерения (функциональный режим подписи)',
    ontologicalEssence: 'Привычное обозначение вывода и сохранения результатов.',
  },
];

export function formatLexiconString(
  template: string,
  vars: Record<string, string | number>,
): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{${k}}`, String(v));
  }
  return out;
}

/**
 * Проверяет, не потеряны ли при ручном fine-tuning обязательные плейсхолдеры (`{title}`, `{count}`).
 */
export function validateLexiconTemplatePlaceholders(
  key: UiLexiconKey,
  candidateValue: string,
): string[] {
  const spec = UI_LEXICON_ONTOLOGY_CATALOG.find((item) => item.key === key);
  if (!spec?.placeholders || spec.placeholders.length === 0) return [];
  return spec.placeholders.filter((ph) => !candidateValue.includes(ph));
}
