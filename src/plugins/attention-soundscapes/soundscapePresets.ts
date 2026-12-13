// SPDX-License-Identifier: Apache-2.0

import type { WorkspaceViewMode } from '../../core/model/types';
import type {
  CognitiveAttentionModeId,
  CognitiveModeDescriptor,
  PulseBandDescriptor,
  PsychoacousticPulseBandId,
  SoundCompositionPreset,
  SoundscapeLayerMix,
  SpectralNoiseColor,
} from './soundscapeTypes';

export const COGNITIVE_MODES_ORDER: CognitiveAttentionModeId[] = [
  'focused',
  'convergent',
  'divergent',
  'creative',
];

export const PULSE_BANDS_ORDER: PsychoacousticPulseBandId[] = [
  'theta-6.5',
  'schumann-7.83',
  'alpha-10',
  'smr-14',
  'beta-18',
  'gamma-40',
];

export const PULSE_BAND_META: Record<PsychoacousticPulseBandId, PulseBandDescriptor> = {
  'theta-6.5': {
    id: 'theta-6.5',
    beatHz: 6.5,
    shortLabel: '6.5 Гц Тета',
    fullLabel: 'Тета · 6.5 Гц',
    cognitiveStateHint: 'Глубокое образное воображение, инкубация неочевидных идей и синтез метафор',
  },
  'schumann-7.83': {
    id: 'schumann-7.83',
    beatHz: 7.83,
    shortLabel: '7.83 Гц Альфа-Тета',
    fullLabel: 'Альфа-Тета · 7.83 Гц',
    cognitiveStateHint: 'Спокойное панорамное созерцание карты и выход на широкую перспективу',
  },
  'alpha-10': {
    id: 'alpha-10',
    beatHz: 10,
    shortLabel: '10 Гц Альфа',
    fullLabel: 'Альфа · 10 Гц',
    cognitiveStateHint: 'Расслабленная открытость внимания, снижение самоцензуры и свободный поток ассоциаций',
  },
  'smr-14': {
    id: 'smr-14',
    beatHz: 14,
    shortLabel: '14 Гц SMR',
    fullLabel: 'SMR / Низкая Бета · 14 Гц',
    cognitiveStateHint: 'Спокойная устойчивая бдительность, чтение сложных источников и удержание фокуса',
  },
  'beta-18': {
    id: 'beta-18',
    beatHz: 18,
    shortLabel: '18 Гц Бета',
    fullLabel: 'Бета · 18 Гц',
    cognitiveStateHint: 'Активный логический анализ, декомпозиция структуры и проверка аргументов',
  },
  'gamma-40': {
    id: 'gamma-40',
    beatHz: 40,
    shortLabel: '40 Гц Гамма',
    fullLabel: 'Гамма · 40 Гц',
    cognitiveStateHint: 'Когнитивное связывание разрозненных фактов в единую непротиворечивую систему',
  },
};

export const COGNITIVE_ATTENTION_MODES: Record<
  CognitiveAttentionModeId,
  CognitiveModeDescriptor
> = {
  focused: {
    id: 'focused',
    label: 'Сфокусированный',
    shortLabel: 'Фокус',
    subtitle: 'Удержание луча внимания',
    description:
      'Плотная акустическая маскировка внешних помех и мягкая стабилизация ритма (14 Гц SMR) для глубокого чтения и проработки одной ветви.',
    accentColor: '#0284c7',
    defaultPresetId: 'deep-brown-smr',
    recommendedPresetIds: [
      'deep-brown-smr',
      'pure-brown-noise',
      'pure-pink-noise',
      'pure-white-noise',
    ],
  },
  convergent: {
    id: 'convergent',
    label: 'Конвергентный',
    shortLabel: 'Синтез',
    subtitle: 'Структура и кристаллизация',
    description:
      'Собранная звуковая среда (18–40 Гц Бета/Гамма) для сведения разрозненных заметок к решению, группировки кластеров и выверки логики.',
    accentColor: '#4f46e5',
    defaultPresetId: 'convergent-gamma-clarity',
    recommendedPresetIds: [
      'convergent-gamma-clarity',
      'analytical-beta-drive',
      'pure-pink-noise',
    ],
  },
  divergent: {
    id: 'divergent',
    label: 'Дивергентный',
    shortLabel: 'Поиск',
    subtitle: 'Веер идей и ассоциаций',
    description:
      'Просторная «дышащая» альфа-среда (10 Гц) для мозгового штурма, быстрого посева мыслей и поиска неожиданных перекрёстных связей.',
    accentColor: '#0d9488',
    defaultPresetId: 'divergent-alpha-breeze',
    recommendedPresetIds: [
      'divergent-alpha-breeze',
      'binaural-alpha-flow',
      'rain-canopy-sanctuary',
    ],
  },
  creative: {
    id: 'creative',
    label: 'Творческий',
    shortLabel: 'Творчество',
    subtitle: 'Инсайт и воображение',
    description:
      'Тёплая обволакивающая полифония на границе альфа- и тета-ритмов (6.5–7.83 Гц) с природной микродинамикой для нелинейного созерцания и инкубации идей.',
    accentColor: '#9333ea',
    defaultPresetId: 'creative-theta-garden',
    recommendedPresetIds: [
      'creative-theta-garden',
      'schumann-deep-horizon',
      'rain-canopy-sanctuary',
    ],
  },
};

export const VIEW_MODE_TO_COGNITIVE_MODE: Record<
  WorkspaceViewMode,
  CognitiveAttentionModeId
> = {
  organic: 'focused',
  speed: 'convergent',
  capture: 'divergent',
  radial: 'creative',
};

export const SOUND_COMPOSITION_PRESETS: SoundCompositionPreset[] = [
  // 1. Дефолтные когнитивные композиции для 4 режимов внимания
  {
    id: 'deep-brown-smr',
    title: 'Глубокий кокон',
    shortLabel: 'Глубокий кокон',
    description: 'Бархатный коричневый шум с лёгким дыханием листвы и стабилизацией фокуса 14 Гц',
    category: 'cognitive',
    recommendedMode: 'focused',
    badge: '14 Гц SMR',
    mix: {
      noiseColor: 'brown',
      noiseLevel: 0.68,
      rainCanopyLevel: 0.16,
      harmonicPadLevel: 0.12,
      pulseBand: 'smr-14',
      pulseLevel: 0.24,
      carrierHz: 196,
      toneWarmth: 0.56,
    },
  },
  {
    id: 'convergent-gamma-clarity',
    title: 'Кристаллизация',
    shortLabel: 'Кристаллизация',
    description: 'Сбалансированный розовый спектр и мягкий 40 Гц гамма-резонанс когнитивной сборки',
    category: 'cognitive',
    recommendedMode: 'convergent',
    badge: '40 Гц Гамма',
    mix: {
      noiseColor: 'pink',
      noiseLevel: 0.52,
      rainCanopyLevel: 0,
      harmonicPadLevel: 0.18,
      pulseBand: 'gamma-40',
      pulseLevel: 0.28,
      carrierHz: 216,
      toneWarmth: 0.36,
    },
  },
  {
    id: 'divergent-alpha-breeze',
    title: 'Веер ассоциаций',
    shortLabel: 'Веер ассоциаций',
    description: 'Дышащий розовый бриз, шелест кроны и 10 Гц альфа-ритм свободного поиска',
    category: 'cognitive',
    recommendedMode: 'divergent',
    badge: '10 Гц Альфа',
    mix: {
      noiseColor: 'pink',
      noiseLevel: 0.38,
      rainCanopyLevel: 0.34,
      harmonicPadLevel: 0.26,
      pulseBand: 'alpha-10',
      pulseLevel: 0.28,
      carrierHz: 174,
      toneWarmth: 0.42,
    },
  },
  {
    id: 'creative-theta-garden',
    title: 'Ночной сад',
    shortLabel: 'Ночной сад',
    description: 'Тёплый коричневый бархат, органический дождь, квинтовый дрон и 6.5 Гц тета-волна',
    category: 'cognitive',
    recommendedMode: 'creative',
    badge: '6.5 Гц Тета',
    mix: {
      noiseColor: 'brown',
      noiseLevel: 0.36,
      rainCanopyLevel: 0.44,
      harmonicPadLevel: 0.42,
      pulseBand: 'theta-6.5',
      pulseLevel: 0.26,
      carrierHz: 136.1,
      toneWarmth: 0.64,
    },
  },

  // 2. Эталонные спектральные шумы (Белый, Розовый, Коричневый)
  {
    id: 'pure-brown-noise',
    title: 'Коричневый шум',
    shortLabel: 'Коричневый',
    description: 'Глубокий низкочастотный спектр 1/f² (-6 дБ/окт), успокаивающий внутренний монолог',
    category: 'noise',
    recommendedMode: 'focused',
    badge: '1/f²',
    mix: {
      noiseColor: 'brown',
      noiseLevel: 0.82,
      rainCanopyLevel: 0,
      harmonicPadLevel: 0,
      pulseBand: 'smr-14',
      pulseLevel: 0,
      carrierHz: 180,
      toneWarmth: 0.58,
    },
  },
  {
    id: 'pure-pink-noise',
    title: 'Розовый шум',
    shortLabel: 'Розовый',
    description: 'Естественный природный спектр 1/f (-3 дБ/окт) с равной энергией по октавам',
    category: 'noise',
    recommendedMode: 'focused',
    badge: '1/f',
    mix: {
      noiseColor: 'pink',
      noiseLevel: 0.72,
      rainCanopyLevel: 0,
      harmonicPadLevel: 0,
      pulseBand: 'smr-14',
      pulseLevel: 0,
      carrierHz: 180,
      toneWarmth: 0.4,
    },
  },
  {
    id: 'pure-white-noise',
    title: 'Белый шум',
    shortLabel: 'Белый',
    description: 'Смягчённый широкополосный спектр для максимальной маскировки внешних голосов',
    category: 'noise',
    recommendedMode: 'focused',
    badge: 'Спектр',
    mix: {
      noiseColor: 'white',
      noiseLevel: 0.58,
      rainCanopyLevel: 0,
      harmonicPadLevel: 0,
      pulseBand: 'smr-14',
      pulseLevel: 0,
      carrierHz: 180,
      toneWarmth: 0.42,
    },
  },

  // 3. Психоактивные и природные звуковые композиции
  {
    id: 'analytical-beta-drive',
    title: 'Логический вектор',
    shortLabel: 'Логический вектор',
    description: 'Ясный акустический контур с 18 Гц бета-пульсацией для сложных расчётов и решений',
    category: 'psychoactive',
    recommendedMode: 'convergent',
    badge: '18 Гц Бета',
    mix: {
      noiseColor: 'pink',
      noiseLevel: 0.46,
      rainCanopyLevel: 0,
      harmonicPadLevel: 0.22,
      pulseBand: 'beta-18',
      pulseLevel: 0.32,
      carrierHz: 208,
      toneWarmth: 0.3,
    },
  },
  {
    id: 'binaural-alpha-flow',
    title: 'Альфа-резонанс',
    shortLabel: 'Альфа-резонанс',
    description: 'Тёплый консонансный аккорд 174 Гц и чистые альфа-биения 10 Гц для состояния потока',
    category: 'psychoactive',
    recommendedMode: 'divergent',
    badge: '10 Гц Поток',
    mix: {
      noiseColor: 'brown',
      noiseLevel: 0.18,
      rainCanopyLevel: 0.14,
      harmonicPadLevel: 0.52,
      pulseBand: 'alpha-10',
      pulseLevel: 0.36,
      carrierHz: 174,
      toneWarmth: 0.52,
    },
  },
  {
    id: 'schumann-deep-horizon',
    title: 'Горизонт 7.83 Гц',
    shortLabel: 'Горизонт 7.83',
    description: 'Пространственная альфа-тета медитативная среда 7.83 Гц для панорамного видения',
    category: 'psychoactive',
    recommendedMode: 'creative',
    badge: '7.83 Гц',
    mix: {
      noiseColor: 'brown',
      noiseLevel: 0.24,
      rainCanopyLevel: 0.2,
      harmonicPadLevel: 0.56,
      pulseBand: 'schumann-7.83',
      pulseLevel: 0.34,
      carrierHz: 144,
      toneWarmth: 0.62,
    },
  },
  {
    id: 'rain-canopy-sanctuary',
    title: 'Дождь в кроне сада',
    shortLabel: 'Дождь в саду',
    description: 'Живая нецикличная текстура дождя и ветра на тёплой подложке без нейро-пульсаций',
    category: 'psychoactive',
    recommendedMode: 'creative',
    badge: 'Природа',
    mix: {
      noiseColor: 'brown',
      noiseLevel: 0.34,
      rainCanopyLevel: 0.74,
      harmonicPadLevel: 0.16,
      pulseBand: 'alpha-10',
      pulseLevel: 0,
      carrierHz: 152,
      toneWarmth: 0.48,
    },
  },
];

export function findSoundCompositionPreset(presetId: string): SoundCompositionPreset {
  return (
    SOUND_COMPOSITION_PRESETS.find((p) => p.id === presetId) ??
    SOUND_COMPOSITION_PRESETS[0]!
  );
}

export function clamp01(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

export function sanitizeLayerMix(
  raw: Partial<SoundscapeLayerMix> | null | undefined,
  fallback: SoundscapeLayerMix = SOUND_COMPOSITION_PRESETS[0]!.mix,
): SoundscapeLayerMix {
  const src = raw ?? {};
  const noiseColor: SpectralNoiseColor =
    src.noiseColor === 'brown' || src.noiseColor === 'pink' || src.noiseColor === 'white'
      ? src.noiseColor
      : fallback.noiseColor;
  const pulseBand: PsychoacousticPulseBandId =
    src.pulseBand && src.pulseBand in PULSE_BAND_META ? src.pulseBand : fallback.pulseBand;
  const carrierRaw = Number(src.carrierHz);
  const carrierHz = Number.isFinite(carrierRaw)
    ? Math.max(110, Math.min(260, carrierRaw))
    : fallback.carrierHz;

  return {
    noiseColor,
    noiseLevel: Math.round(clamp01(Number(src.noiseLevel), fallback.noiseLevel) * 100) / 100,
    rainCanopyLevel:
      Math.round(clamp01(Number(src.rainCanopyLevel), fallback.rainCanopyLevel) * 100) / 100,
    harmonicPadLevel:
      Math.round(clamp01(Number(src.harmonicPadLevel), fallback.harmonicPadLevel) * 100) / 100,
    pulseBand,
    pulseLevel: Math.round(clamp01(Number(src.pulseLevel), fallback.pulseLevel) * 100) / 100,
    carrierHz: Math.round(carrierHz * 10) / 10,
    toneWarmth: Math.round(clamp01(Number(src.toneWarmth), fallback.toneWarmth) * 100) / 100,
  };
}

/**
 * Перцептивное экспоненциальное отображение мягкости спектра (0..1) в частоту среза ФНЧ:
 * 0.0 -> 15 000 Гц (воздушный полный спектр), 0.5 -> ~3 420 Гц, 1.0 -> 780 Гц (глубокий бархат).
 */
export function toneWarmthToCutoffHz(warmth: number): number {
  const w = clamp01(warmth, 0.45);
  const maxHz = 15000;
  const minHz = 780;
  return Math.round(maxHz * Math.pow(minHz / maxHz, w));
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Генерирует бесшовно зацикливаемый моно-канал спектрального шума (`white` | `pink` | `brown`)
 * с прогревом IIR-фильтров, удалением постоянной составляющей, RMS-нормализацией
 * и равномощностным круговым кроссфейдом на границе петли (нулевой щелчок при loop).
 */
export function generateSpectralNoiseChannel(
  color: SpectralNoiseColor,
  length: number,
  seed = 0x517cc1b7,
): Float32Array {
  const safeLen = Math.max(256, Math.floor(length));
  const crossfadeLen = Math.max(64, Math.min(4096, Math.floor(safeLen / 8)));
  const warmupLen = 2048;
  const totalGen = safeLen + crossfadeLen;
  const raw = new Float32Array(totalGen);
  const rand = createMulberry32(seed);

  // Регистры 7-полюсного фильтра Пола Келлета (1/f розовый шум, точность ±0.05 дБ)
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  // Регистры интегратора с утечкой и ФВЧ блокировки суб-инфранизкого дрейфа (1/f² коричневый шум)
  let brownAcc = 0;
  let prevBrownIn = 0;
  let prevBrownDcOut = 0;

  const nextSample = (): number => {
    // 3-точечная гауссово-подобная выборка [-1..1] без резких прямоугольных выбросов
    const white = ((rand() + rand() + rand()) / 1.5) - 1;

    if (color === 'white') {
      return white;
    }

    if (color === 'pink') {
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      return pink * 0.11;
    }

    // Коричневый шум (1/f²): leaky integrator + DC-blocker (~25 Гц при 44.1 кГц)
    brownAcc = 0.985 * brownAcc + white * 0.16;
    const dcOut = brownAcc - prevBrownIn + 0.9965 * prevBrownDcOut;
    prevBrownIn = brownAcc;
    prevBrownDcOut = dcOut;
    return dcOut;
  };

  for (let i = 0; i < warmupLen; i += 1) {
    nextSample();
  }

  for (let i = 0; i < totalGen; i += 1) {
    raw[i] = nextSample();
  }

  const out = new Float32Array(safeLen);
  out.set(raw.subarray(0, safeLen));

  // Равномощностный круговой кроссфейд: out[N-1] = raw[N-1] плавно переходит в out[0] = raw[N]
  const halfPi = Math.PI * 0.5;
  for (let k = 0; k < crossfadeLen; k += 1) {
    const theta = (k / crossfadeLen) * halfPi;
    out[k] = Math.cos(theta) * raw[safeLen + k]! + Math.sin(theta) * raw[k]!;
  }

  // Удаление остаточного DC-смещения и выравнивание RMS-энергии между цветами шума
  let mean = 0;
  for (let i = 0; i < safeLen; i += 1) {
    mean += out[i]!;
  }
  mean /= safeLen;

  let sumSq = 0;
  for (let i = 0; i < safeLen; i += 1) {
    const centered = out[i]! - mean;
    out[i] = centered;
    sumSq += centered * centered;
  }

  const rms = Math.sqrt(sumSq / safeLen) || 1;
  const targetRms = color === 'white' ? 0.17 : color === 'pink' ? 0.21 : 0.24;
  const scale = targetRms / rms;

  for (let i = 0; i < safeLen; i += 1) {
    const v = out[i]! * scale;
    // Мягкое насыщение пиков без цифрового клиппинга
    out[i] = v > 0.95 ? 0.95 : v < -0.95 ? -0.95 : v;
  }

  return out;
}
