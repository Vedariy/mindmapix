// SPDX-License-Identifier: Apache-2.0

export type CognitiveAttentionModeId = 'focused' | 'convergent' | 'divergent' | 'creative';

export type SpectralNoiseColor = 'brown' | 'pink' | 'white';

export type PsychoacousticPulseBandId =
  | 'theta-6.5'
  | 'schumann-7.83'
  | 'alpha-10'
  | 'smr-14'
  | 'beta-18'
  | 'gamma-40';

/**
 * Способ подачи нейро-ритма:
 * - `'binaural'` — фазовое биение между левым и правым каналами (требуются стереонаушники)
 * - `'isochronic'` — мягкая амплитудная пульсация (работает и в наушниках, и на динамиках)
 */
export type EntrainmentDeliveryMode = 'binaural' | 'isochronic';

export type FocusTimerDurationMinutes = 0 | 15 | 25 | 45 | 90;

export type SoundCompositionCategory = 'cognitive' | 'noise' | 'psychoactive';

/**
 * Целевой источник луча визуальной фокусировки (Spotlight):
 * - `'selection'` — следует только за текущим выделением на холсте
 * - `'hybrid'` — удерживает Якорь намерения карты + подсвечивает текущую выделенную ветвь
 * - `'anchor'` — жёстко фиксирует луч только на Якоре намерения карты
 */
export type SpotlightTargetMode = 'selection' | 'hybrid' | 'anchor';

/**
 * Глубина охвата дочерних ветвей от корня фокуса:
 * - `'subtree'` — всё развёрнутое поддерево выбранной ветви
 * - `'immediate'` — только сама фокусная ветвь и её ближайший 1-й уровень дочерних узлов
 */
export type SpotlightSubtreeScope = 'subtree' | 'immediate';

/**
 * Персистентные метаданные якоря намерения внутри документа карты (`doc.pluginData.attentionFocus`).
 */
export interface AttentionFocusDocData {
  /** ID узлов-якорей текущего намерения карты */
  anchorNodeIds?: string[];
  /** Краткая необязательная формулировка текущего намерения или вопроса */
  intentionNote?: string;
}

export interface CognitiveVisualOpticsProfile {
  modeId: CognitiveAttentionModeId;
  opticsLabel: string;
  opticsSummary: string;
  /** Базовая прозрачность дальней периферии при стандартной интенсивности 0.75 */
  basePeripheralOpacity: number;
  /** Прозрачность цепочки предков от фокусной ветви к центральному ядру */
  ancestorLineageOpacity: number;
  /** Прозрачность соседних альтернативных ветвей того же родителя (siblings) */
  siblingOpacity: number;
  /** Прозрачность перекрёстных связей (`Relationships`), выходящих из активного поддерева */
  crossRelationshipOpacity: number;
  /** Прозрачность далёких узлов-контрагентов на другом конце перекрёстной связи */
  crossTargetNodeOpacity: number;
  /** Прозрачность свободных непривязанных листков-семян на холсте */
  unanchoredFreeNotesOpacity: number;
  /** Плавный топологический градиент затухания по шагам графа (для Творческого режима) */
  useTopologicalGradient: boolean;
  /** Интенсивность мягкого фонового ореола под ядром фокуса */
  haloOpacity: number;
}

export interface SoundscapeLayerMix {
  noiseColor: SpectralNoiseColor;
  /** 0..1 уровень базового спектрального шума */
  noiseLevel: number;
  /** 0..1 уровень органической текстуры дождя и дыхания листвы */
  rainCanopyLevel: number;
  /** 0..1 уровень тёплого консонансного гармонического дрона */
  harmonicPadLevel: number;
  /** Диапазон ритмической психоакустической модуляции */
  pulseBand: PsychoacousticPulseBandId;
  /** 0..1 уровень психоактивного биения / пульса */
  pulseLevel: number;
  /** Базовая несущая частота в Гц (110..260) */
  carrierHz: number;
  /** 0..1 мягкость спектрального фильтра (0 = воздушный/ясный, 1 = тёмный бархатный) */
  toneWarmth: number;
}

export interface CognitiveModeDescriptor {
  id: CognitiveAttentionModeId;
  label: string;
  shortLabel: string;
  subtitle: string;
  description: string;
  accentColor: string;
  defaultPresetId: string;
  recommendedPresetIds: string[];
}

export interface PulseBandDescriptor {
  id: PsychoacousticPulseBandId;
  beatHz: number;
  shortLabel: string;
  fullLabel: string;
  cognitiveStateHint: string;
}

export interface SoundCompositionPreset {
  id: string;
  title: string;
  shortLabel: string;
  description: string;
  category: SoundCompositionCategory;
  recommendedMode: CognitiveAttentionModeId;
  badge: string;
  mix: SoundscapeLayerMix;
}

export interface AttentionSoundscapeState {
  isPlaying: boolean;
  activeMode: CognitiveAttentionModeId;
  activePresetId: string;
  isCustomMix: boolean;
  masterVolume: number;
  deliveryMode: EntrainmentDeliveryMode;
  mix: SoundscapeLayerMix;
  /** Плавно адаптировать когнитивный режим при переключении вида карты (Органика / Speed / Радиус / Пузыри) */
  autoAdaptToViewMode: boolean;
  timerDurationMinutes: FocusTimerDurationMinutes;
  timerEndsAtMs: number | null;
  timerRemainingSeconds: number | null;
  mixerExpanded: boolean;

  /** Включена ли визуальная фокусировка внимания на холсте (Spotlight / Subtree Dimming) */
  spotlightEnabled: boolean;
  /** Что удерживает луч фокуса: выделение, якорь намерения или оба вместе */
  spotlightTargetMode: SpotlightTargetMode;
  /** Глубина подсветки поддерева ('subtree' | 'immediate') */
  spotlightScope: SpotlightSubtreeScope;
  /** Глубина приглушения периферии (0.2 = лёгкая дымка, 0.75 = эталон режима, 1.0 = глубокое затемнение) */
  spotlightIntensity: number;
  /** Мягко проявлять приглушённую ветвь при наведении курсора (Hover Peek) */
  hoverPeekEnabled: boolean;
  /** Автоматически включать и выключать визуальный луч Spotlight синхронно со звуком */
  coupleSpotlightWithAudio: boolean;
}
