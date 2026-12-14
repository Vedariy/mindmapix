// SPDX-License-Identifier: Apache-2.0

import { renderShore, SHORE_RATE, type ShorePhase } from './shore';
import {
  PULSE_BAND_META,
  clamp01,
  generateSpectralNoiseChannel,
  toneWarmthToCutoffHz,
} from './soundscapePresets';
import type {
  EntrainmentDeliveryMode,
  SoundscapeLayerMix,
  SpectralNoiseColor,
} from './soundscapeTypes';

export interface SoundscapeEngineApplyParams {
  isPlaying: boolean;
  masterVolume: number;
  deliveryMode: EntrainmentDeliveryMode;
  mix: SoundscapeLayerMix;
  /** Задержка перед suspend() AudioContext при остановке (например, чтобы мягкий колокольчик завершения дозвучал полностью). */
  suspendDelayMs?: number;
}

export interface SoundscapeEngineOptions {
  createAudioContext?: () => AudioContext;
  noiseBufferSeconds?: number;
}

interface ActiveNoiseVoice {
  color: SpectralNoiseColor;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface GraphNodes {
  mixBus: GainNode;
  toneFilter: BiquadFilterNode;
  masterGain: GainNode;

  rainSource: AudioBufferSourceNode;
  rainLayerGain: GainNode;

  padRootOsc: OscillatorNode;
  padFifthOsc: OscillatorNode;
  padOctaveOsc: OscillatorNode;
  padLayerGain: GainNode;

  binauralLeftOsc: OscillatorNode;
  binauralRightOsc: OscillatorNode;
  binauralSubGain: GainNode;

  isoCarrierOsc: OscillatorNode;
  isoPulseLfo: OscillatorNode;
  isochronicSubGain: GainNode;

  pulseLayerGain: GainNode;
  auxOscillators: OscillatorNode[];
}

function resolveBrowserAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function rampParam(
  param: AudioParam,
  target: number,
  now: number,
  timeConstant = 0.08,
): void {
  if (typeof param.cancelScheduledValues === 'function') {
    param.cancelScheduledValues(now);
  }
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(target, now, timeConstant);
  } else {
    param.value = target;
  }
}

/**
 * Процедурный Web Audio синтезатор звуковых режимов внимания.
 * Не требует внешних MP3/WAV-файлов ($0 серверных затрат, 100% офлайн),
 * генерирует бесшовный белый/розовый/коричневый шум, стохастический дождь,
 * консонансный гармонический дрон и бинауральные / изохронные нейро-ритмы.
 */
export class AttentionSoundscapeAudioEngine {
  private ctx: AudioContext | null = null;
  private nodes: GraphNodes | null = null;
  private activeNoise: ActiveNoiseVoice | null = null;
  private noiseBuffers = new Map<SpectralNoiseColor, AudioBuffer>();
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private cleanupTimers = new Set<ReturnType<typeof setTimeout>>();
  private readonly createAudioContextOverride?: () => AudioContext;
  private readonly noiseBufferSeconds: number;

  constructor(options?: SoundscapeEngineOptions) {
    this.createAudioContextOverride = options?.createAudioContext;
    this.noiseBufferSeconds = options?.noiseBufferSeconds ?? 8;
  }

  public isSupported(): boolean {
    return Boolean(this.createAudioContextOverride || resolveBrowserAudioContextCtor());
  }

  public getAudioContext(): AudioContext | null {
    return this.ctx;
  }

  public getActiveNoiseColor(): SpectralNoiseColor | null {
    return this.activeNoise?.color ?? null;
  }

  private clearSuspendTimer(): void {
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
  }

  private getOrCreateNoiseBuffer(ctx: AudioContext, color: SpectralNoiseColor): AudioBuffer {
    const cached = this.noiseBuffers.get(color);
    if (cached) return cached;

    const sampleRate = ctx.sampleRate || 44100;
    const frameCount = Math.max(512, Math.round(sampleRate * this.noiseBufferSeconds));
    const buffer = ctx.createBuffer(2, frameCount, sampleRate);

    const seedBase =
      color === 'brown' ? 0x243f6a88 : color === 'pink' ? 0x85a308d3 : 0x13198a2e;
    const left = generateSpectralNoiseChannel(color, frameCount, seedBase);
    const right = generateSpectralNoiseChannel(color, frameCount, seedBase ^ 0x9e3779b9);

    buffer.getChannelData(0).set(left);
    buffer.getChannelData(1).set(right);

    this.noiseBuffers.set(color, buffer);
    return buffer;
  }

  private ensureGraph(): { ctx: AudioContext; nodes: GraphNodes } | null {
    if (this.ctx && this.nodes) {
      return { ctx: this.ctx, nodes: this.nodes };
    }

    let ctx: AudioContext | null = null;
    if (this.createAudioContextOverride) {
      ctx = this.createAudioContextOverride();
    } else {
      const Ctor = resolveBrowserAudioContextCtor();
      if (!Ctor) return null;
      ctx = new Ctor();
    }

    const now = ctx.currentTime || 0;
    const mixBus = ctx.createGain();
    mixBus.gain.value = 1;

    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.frequency.value = 4200;
    toneFilter.Q.value = 0.55;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;

    if (typeof ctx.createDynamicsCompressor === 'function') {
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 18;
      limiter.ratio.value = 4;
      limiter.attack.value = 0.01;
      limiter.release.value = 0.22;
      mixBus.connect(toneFilter);
      toneFilter.connect(limiter);
      limiter.connect(masterGain);
    } else {
      mixBus.connect(toneFilter);
      toneFilter.connect(masterGain);
    }
    masterGain.connect(ctx.destination);

    const auxOscillators: OscillatorNode[] = [];

    // Слой 2: Органический дождь и дыхание листвы (декоррелированный розовый шум + 2 несоизмеримых LFO)
    const rainBuffer = this.getOrCreateNoiseBuffer(ctx, 'pink');
    const rainSource = ctx.createBufferSource();
    rainSource.buffer = rainBuffer;
    rainSource.loop = true;

    const rainHighpass = ctx.createBiquadFilter();
    rainHighpass.type = 'highpass';
    rainHighpass.frequency.value = 410;

    const rainBandpass = ctx.createBiquadFilter();
    rainBandpass.type = 'bandpass';
    rainBandpass.frequency.value = 1520;
    rainBandpass.Q.value = 0.68;

    const rainBreathGain = ctx.createGain();
    rainBreathGain.gain.value = 0.78;

    const rainLayerGain = ctx.createGain();
    rainLayerGain.gain.value = 0;

    const rainFilterLfo = ctx.createOscillator();
    rainFilterLfo.type = 'sine';
    rainFilterLfo.frequency.value = 0.073;
    const rainFilterLfoDepth = ctx.createGain();
    rainFilterLfoDepth.gain.value = 410;
    rainFilterLfo.connect(rainFilterLfoDepth);
    rainFilterLfoDepth.connect(rainBandpass.frequency);

    const rainAmpLfo = ctx.createOscillator();
    rainAmpLfo.type = 'sine';
    rainAmpLfo.frequency.value = 0.137;
    const rainAmpLfoDepth = ctx.createGain();
    rainAmpLfoDepth.gain.value = 0.2;
    rainAmpLfo.connect(rainAmpLfoDepth);
    rainAmpLfoDepth.connect(rainBreathGain.gain);

    rainSource.connect(rainHighpass);
    rainHighpass.connect(rainBandpass);
    rainBandpass.connect(rainBreathGain);
    rainBreathGain.connect(rainLayerGain);
    rainLayerGain.connect(mixBus);

    const phaseOffset = Math.min(2.3, (rainBuffer.duration || 1) * 0.37);
    rainSource.start(now, phaseOffset);
    rainFilterLfo.start(now);
    rainAmpLfo.start(now);
    auxOscillators.push(rainFilterLfo, rainAmpLfo);

    // Слой 3: Тёплый консонансный гармонический дрон (тоника + чистая квинта + мягкая октава)
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 500;
    padFilter.Q.value = 0.5;

    const padLayerGain = ctx.createGain();
    padLayerGain.gain.value = 0;

    const padRootOsc = ctx.createOscillator();
    padRootOsc.type = 'sine';
    padRootOsc.frequency.value = 174;
    const padRootGain = ctx.createGain();
    padRootGain.gain.value = 0.56;

    const padFifthOsc = ctx.createOscillator();
    padFifthOsc.type = 'triangle';
    padFifthOsc.frequency.value = 174 * 1.4985;
    const padFifthGain = ctx.createGain();
    padFifthGain.gain.value = 0.25;

    const padOctaveOsc = ctx.createOscillator();
    padOctaveOsc.type = 'sine';
    padOctaveOsc.frequency.value = 174 * 2.001;
    const padOctaveGain = ctx.createGain();
    padOctaveGain.gain.value = 0.14;

    const padBreathLfo = ctx.createOscillator();
    padBreathLfo.type = 'sine';
    padBreathLfo.frequency.value = 0.055;
    const padBreathDepth = ctx.createGain();
    padBreathDepth.gain.value = 115;
    padBreathLfo.connect(padBreathDepth);
    padBreathDepth.connect(padFilter.frequency);

    padRootOsc.connect(padRootGain);
    padFifthOsc.connect(padFifthGain);
    padOctaveOsc.connect(padOctaveGain);
    padRootGain.connect(padFilter);
    padFifthGain.connect(padFilter);
    padOctaveGain.connect(padFilter);
    padFilter.connect(padLayerGain);
    padLayerGain.connect(mixBus);

    padRootOsc.start(now);
    padFifthOsc.start(now);
    padOctaveOsc.start(now);
    padBreathLfo.start(now);
    auxOscillators.push(padBreathLfo);

    // Слой 4: Психоакустический нейро-ритм (стерео бинауральная пара + изохронная AM-огибающая)
    const pulseLayerGain = ctx.createGain();
    pulseLayerGain.gain.value = 0;

    const binauralMerger = ctx.createChannelMerger(2);
    const binauralLeftOsc = ctx.createOscillator();
    binauralLeftOsc.type = 'sine';
    binauralLeftOsc.frequency.value = 189;
    const binauralRightOsc = ctx.createOscillator();
    binauralRightOsc.type = 'sine';
    binauralRightOsc.frequency.value = 203;
    const binauralSubGain = ctx.createGain();
    binauralSubGain.gain.value = 1;

    binauralLeftOsc.connect(binauralMerger, 0, 0);
    binauralRightOsc.connect(binauralMerger, 0, 1);
    binauralMerger.connect(binauralSubGain);
    binauralSubGain.connect(pulseLayerGain);

    const isoCarrierOsc = ctx.createOscillator();
    isoCarrierOsc.type = 'sine';
    isoCarrierOsc.frequency.value = 196;
    const isoModGain = ctx.createGain();
    isoModGain.gain.value = 0.55;
    const isoPulseLfo = ctx.createOscillator();
    isoPulseLfo.type = 'sine';
    isoPulseLfo.frequency.value = 14;
    const isoPulseDepth = ctx.createGain();
    isoPulseDepth.gain.value = 0.45;
    const isochronicSubGain = ctx.createGain();
    isochronicSubGain.gain.value = 0;

    isoPulseLfo.connect(isoPulseDepth);
    isoPulseDepth.connect(isoModGain.gain);
    isoCarrierOsc.connect(isoModGain);
    isoModGain.connect(isochronicSubGain);
    isochronicSubGain.connect(pulseLayerGain);

    pulseLayerGain.connect(mixBus);

    binauralLeftOsc.start(now);
    binauralRightOsc.start(now);
    isoCarrierOsc.start(now);
    isoPulseLfo.start(now);

    this.ctx = ctx;
    this.nodes = {
      mixBus,
      toneFilter,
      masterGain,
      rainSource,
      rainLayerGain,
      padRootOsc,
      padFifthOsc,
      padOctaveOsc,
      padLayerGain,
      binauralLeftOsc,
      binauralRightOsc,
      binauralSubGain,
      isoCarrierOsc,
      isoPulseLfo,
      isochronicSubGain,
      pulseLayerGain,
      auxOscillators,
    };

    return { ctx, nodes: this.nodes };
  }

  private syncNoiseVoice(
    ctx: AudioContext,
    nodes: GraphNodes,
    color: SpectralNoiseColor,
    level: number,
  ): void {
    const now = ctx.currentTime || 0;
    const targetGain = clamp01(level) * 0.72;

    if (this.activeNoise && this.activeNoise.color === color) {
      rampParam(this.activeNoise.gain.gain, targetGain, now, 0.08);
      return;
    }

    if (this.activeNoise) {
      const retiring = this.activeNoise;
      rampParam(retiring.gain.gain, 0, now, 0.07);
      const timer = setTimeout(() => {
        this.cleanupTimers.delete(timer);
        try {
          retiring.source.stop();
        } catch {
          // Игнорируем повторную остановку при закрытом контексте
        }
        try {
          retiring.source.disconnect();
          retiring.gain.disconnect();
        } catch {
          // ignore
        }
      }, 360);
      this.cleanupTimers.add(timer);
      this.activeNoise = null;
    }

    const buffer = this.getOrCreateNoiseBuffer(ctx, color);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    source.connect(gain);
    gain.connect(nodes.mixBus);
    source.start(now);
    rampParam(gain.gain, targetGain, now, 0.09);

    this.activeNoise = { color, source, gain };
  }

  private shore: {phase: ShorePhase; source: AudioBufferSourceNode; gain: GainNode} | null = null;
  private shoreBuffers = new Map<ShorePhase, AudioBuffer>();

  /** An ephemeral Home perspective. Keep the user's mixer, timer and master intact. */
  public setShore(phase: ShorePhase | null, fromSilence = false): void {
    if (phase && fromSilence && !this.ensureGraph()) return;
    if ((this.shore?.phase ?? null) === phase || !this.ctx || !this.nodes) return;
    const ctx = this.ctx;
    let buffer: AudioBuffer | undefined;
    if (phase) {
      buffer = this.shoreBuffers.get(phase);
      if (!buffer) {
        const left = renderShore(phase,0);
        buffer = ctx.createBuffer(2,left.length,SHORE_RATE);
        buffer.getChannelData(0).set(left);
        buffer.getChannelData(1).set(renderShore(phase,1));
        this.shoreBuffers.set(phase,buffer);
      }
    }
    const now = ctx.currentTime;
    const old = this.shore;
    if (old) {
      rampParam(old.gain.gain,0,now,.18);
      old.source.onended = () => { old.source.disconnect(); old.gain.disconnect(); };
      old.source.stop(now+1.4);
      this.shore = null;
    }
    if (fromSilence && phase) {
      this.nodes.mixBus.gain.cancelScheduledValues(now);
      this.nodes.mixBus.gain.setValueAtTime(0, now);
    } else {
      rampParam(this.nodes.mixBus.gain, phase ? 0 : 1, now, .18);
    }
    if (!phase || !buffer) return;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    gain.connect(this.nodes.masterGain);
    source.start(now);
    rampParam(gain.gain, .96, now, .18);
    this.shore = { phase, source, gain };
  }

  public applyState(params: SoundscapeEngineApplyParams): void {
    const { isPlaying, masterVolume, deliveryMode, mix, suspendDelayMs = 420 } = params;

    if (!isPlaying && !this.ctx) {
      // Ленивая инициализация: не создаём AudioContext до первого включения пользователем
      return;
    }

    const ensured = this.ensureGraph();
    if (!ensured) return;
    const { ctx, nodes } = ensured;

    if (isPlaying) {
      this.clearSuspendTimer();
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        void ctx.resume().catch(() => {
          // Браузер может блокировать autoplay до прямого пользовательского жеста —
          // вешаем одноразовый unlock на следующий pointerdown/keydown.
          if (typeof window !== 'undefined') {
            const unlock = () => {
              window.removeEventListener('pointerdown', unlock, true);
              window.removeEventListener('keydown', unlock, true);
              if (this.ctx && this.ctx.state === 'suspended') {
                void this.ctx.resume().catch(() => {});
              }
            };
            window.addEventListener('pointerdown', unlock, { capture: true, once: true });
            window.addEventListener('keydown', unlock, { capture: true, once: true });
          }
        });
      }
    }

    const now = ctx.currentTime || 0;

    // 1. Обновление спектрального фильтра мягкости
    const cutoffHz = toneWarmthToCutoffHz(mix.toneWarmth);
    rampParam(nodes.toneFilter.frequency, cutoffHz, now, 0.09);

    // 2. Обновление слоя шума (с бесшовным кроссфейдом между Белым / Розовым / Коричневым)
    this.syncNoiseVoice(ctx, nodes, mix.noiseColor, mix.noiseLevel);

    // 3. Обновление природного слоя дождя и листвы
    rampParam(nodes.rainLayerGain.gain, clamp01(mix.rainCanopyLevel) * 0.62, now, 0.1);

    // 4. Обновление консонансного гармонического дрона
    const carrier = Math.max(110, Math.min(260, mix.carrierHz || 180));
    rampParam(nodes.padRootOsc.frequency, carrier, now, 0.12);
    rampParam(nodes.padFifthOsc.frequency, carrier * 1.4985, now, 0.12);
    rampParam(nodes.padOctaveOsc.frequency, carrier * 2.001, now, 0.12);
    rampParam(nodes.padLayerGain.gain, clamp01(mix.harmonicPadLevel) * 0.24, now, 0.11);

    // 5. Обновление психоакустического нейро-ритма (бинауральное разведение L/R vs изохронный пульс)
    const band = PULSE_BAND_META[mix.pulseBand] ?? PULSE_BAND_META['smr-14'];
    const halfBeat = band.beatHz * 0.5;
    // Гарантируем положительную нижнюю частоту в левом ухе даже для широкой Гаммы 40 Гц
    const safeCarrier = Math.max(carrier, band.beatHz + 80);

    rampParam(nodes.binauralLeftOsc.frequency, safeCarrier - halfBeat, now, 0.08);
    rampParam(nodes.binauralRightOsc.frequency, safeCarrier + halfBeat, now, 0.08);
    rampParam(nodes.isoCarrierOsc.frequency, safeCarrier, now, 0.08);
    rampParam(nodes.isoPulseLfo.frequency, band.beatHz, now, 0.08);

    rampParam(nodes.binauralSubGain.gain, deliveryMode === 'binaural' ? 1 : 0, now, 0.07);
    rampParam(nodes.isochronicSubGain.gain, deliveryMode === 'isochronic' ? 1 : 0, now, 0.07);
    rampParam(nodes.pulseLayerGain.gain, clamp01(mix.pulseLevel) * 0.16, now, 0.09);

    // 6. Плавная огибающая мастер-громкости без щелчков
    if (isPlaying) {
      const targetMaster = clamp01(masterVolume) * 0.88;
      rampParam(nodes.masterGain.gain, targetMaster, now, 0.11);
    } else {
      rampParam(nodes.masterGain.gain, 0, now, 0.08);
      this.clearSuspendTimer();
      this.suspendTimer = setTimeout(() => {
        this.suspendTimer = null;
        if (this.ctx && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
          void this.ctx.suspend().catch(() => {
            // ignore
          });
        }
      }, Math.max(420, suspendDelayMs));
    }
  }

  /**
   * Мягкий консонансный колокольчик завершения фокус-цикла (квинта 528 Гц + 792 Гц с плавным затуханием).
   */
  public playGentleCompletionChime(masterVolume = 0.45): void {
    const ensured = this.ensureGraph();
    if (!ensured) return;
    const { ctx } = ensured;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime || 0;
    const peak = Math.max(0.05, Math.min(0.28, clamp01(masterVolume) * 0.34));

    const freqs = [528, 792];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const startAt = now + idx * 0.14;
      env.gain.value = 0.0001;
      if (typeof env.gain.setValueAtTime === 'function') {
        env.gain.setValueAtTime(0.0001, startAt);
      }
      if (typeof env.gain.linearRampToValueAtTime === 'function') {
        env.gain.linearRampToValueAtTime(peak * (idx === 0 ? 1 : 0.65), startAt + 0.04);
      }
      if (typeof env.gain.exponentialRampToValueAtTime === 'function') {
        env.gain.exponentialRampToValueAtTime(0.0001, startAt + 2.2);
      }

      osc.connect(env);
      env.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + 2.3);
    });
  }

  public dispose(): void {
    this.shoreBuffers.clear();
    this.shore?.source.stop();
    this.shore?.source.disconnect();
    this.shore?.gain.disconnect();
    this.shore = null;
    this.clearSuspendTimer();
    for (const timer of this.cleanupTimers) {
      clearTimeout(timer);
    }
    this.cleanupTimers.clear();

    if (this.activeNoise) {
      try {
        this.activeNoise.source.stop();
        this.activeNoise.source.disconnect();
        this.activeNoise.gain.disconnect();
      } catch {
        // ignore
      }
      this.activeNoise = null;
    }

    if (this.nodes) {
      const allOscs = [
        this.nodes.padRootOsc,
        this.nodes.padFifthOsc,
        this.nodes.padOctaveOsc,
        this.nodes.binauralLeftOsc,
        this.nodes.binauralRightOsc,
        this.nodes.isoCarrierOsc,
        this.nodes.isoPulseLfo,
        ...this.nodes.auxOscillators,
      ];
      for (const osc of allOscs) {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore
        }
      }
      try {
        this.nodes.rainSource.stop();
        this.nodes.rainSource.disconnect();
      } catch {
        // ignore
      }
      this.nodes = null;
    }

    if (this.ctx) {
      const closing = this.ctx;
      this.ctx = null;
      this.noiseBuffers.clear();
      if (typeof closing.close === 'function') {
        void closing.close().catch(() => {});
      }
    }
  }
}
