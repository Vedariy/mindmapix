import { AttentionHomeControl } from '../../plugins/attention-soundscapes/ui/AttentionSoundscapeControl';
import { renderShore, SHORE_RATE } from '../../plugins/attention-soundscapes/shore';
import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { createChildNode, createEmptyMapDocument } from '../../core/model/document';
import { setPluginEnabled } from '../../core/plugins/registry';
import { createEditorStore } from '../../core/store/editorStore';
import { registerBuiltinPlugins } from '../../plugins';
import {
  ATTENTION_SOUNDSCAPES_PLUGIN_ID,
  AttentionFastCaptureDockChip,
  AttentionSoundscapeAudioEngine,
  AttentionToolbarControl,
  COGNITIVE_ATTENTION_MODES,
  COGNITIVE_MODES_ORDER,
  PULSE_BAND_META,
  SOUND_COMPOSITION_PRESETS,
  attentionSoundscapeStore,
  generateSpectralNoiseChannel,
  getValidIntentionAnchorIds,
  pauseAttentionSoundscape,
  replaceSoundscapeEngineForTests,
  resolveCognitiveAttentionMask,
  selectCognitiveAttentionMode,
  selectSoundCompositionPreset,
  setAttentionSpotlightEnabled,
  setAutoAdaptToViewMode,
  setCoupleSpotlightWithAudio,
  setEntrainmentDeliveryMode,
  setIntentionAnchorNodes,
  setMapIntentionNote,
  setSpotlightTargetMode,
  startAttentionSoundscape,
  syncAttentionModeWithWorkspaceView,
  toneWarmthToCutoffHz,
  updateAttentionLayerMix,
} from '../../plugins/attention-soundscapes';
import { createStickyLeaflet } from '../../plugins/sticky-clusters';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface MockAudioParam {
  value: number;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
}

function createMockAudioParam(initial = 0): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    setTargetAtTime: vi.fn((target: number) => {
      param.value = target;
    }),
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    linearRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    exponentialRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
  };
  return param;
}

function createMockAudioContext() {
  const oscillators: Array<{
    type: string;
    frequency: MockAudioParam;
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  const gains: Array<{
    gain: MockAudioParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  const filters: Array<{
    type: string;
    frequency: MockAudioParam;
    Q: MockAudioParam;
    connect: ReturnType<typeof vi.fn>;
  }> = [];

  const bufferSources: Array<{
    buffer: unknown;
    loop: boolean;
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    state: 'running' as AudioContextState,
    destination: {},
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    suspend: vi.fn(async () => {
      ctx.state = 'suspended';
    }),
    close: vi.fn(async () => {
      ctx.state = 'closed';
    }),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const channelData = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (ch: number) => channelData[ch]!,
      };
    }),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null as unknown,
        loop: false,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
      };
      bufferSources.push(src);
      return src;
    }),
    createGain: vi.fn(() => {
      const g = {
        gain: createMockAudioParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(g);
      return g;
    }),
    createBiquadFilter: vi.fn(() => {
      const f = {
        type: 'lowpass',
        frequency: createMockAudioParam(1000),
        Q: createMockAudioParam(1),
        connect: vi.fn(),
      };
      filters.push(f);
      return f;
    }),
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'sine',
        frequency: createMockAudioParam(440),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    }),
    createChannelMerger: vi.fn(() => ({
      connect: vi.fn(),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: createMockAudioParam(-10),
      knee: createMockAudioParam(18),
      ratio: createMockAudioParam(4),
      attack: createMockAudioParam(0.01),
      release: createMockAudioParam(0.2),
      connect: vi.fn(),
    })),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    oscillators,
    gains,
    filters,
    bufferSources,
  };
}

function computeHighFrequencyEnergyRatio(samples: Float32Array): number {
  let totalEnergy = 0;
  let diffEnergy = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const s = samples[i]!;
    const d = s - samples[i - 1]!;
    totalEnergy += s * s;
    diffEnergy += d * d;
  }
  return diffEnergy / (totalEnergy || 1);
}

describe('Attention & Psychoacoustic Soundscapes + Visual Spotlight Plugin', () => {
  let mockAudio = createMockAudioContext();

  beforeEach(() => {
    registerBuiltinPlugins();
    window.localStorage.clear();
    mockAudio = createMockAudioContext();
    replaceSoundscapeEngineForTests(
      new AttentionSoundscapeAudioEngine({
        createAudioContext: () => mockAudio.ctx,
        noiseBufferSeconds: 0.25,
      }),
    );
  });

  afterEach(() => {
    pauseAttentionSoundscape();
    setAttentionSpotlightEnabled(false);
    setPluginEnabled(ATTENTION_SOUNDSCAPES_PLUGIN_ID, true);
  });

  it('оставляет тишину между накатами и добавляет ноты только в партитуре', () => {
    const rhythm = renderShore('rhythm', 0);
    const rest = renderShore('rest', 0);
    const score = renderShore('score', 0);
    const energy = (pcm: Float32Array) =>
      pcm.subarray(6 * SHORE_RATE, 10 * SHORE_RATE).reduce((sum, x) => sum + x * x, 0);
    expect(energy(rest)).toBeLessThan(energy(rhythm) / 20);
    expect(score[SHORE_RATE]).not.toEqual(rhythm[SHORE_RATE]);
    for (const pcm of [rhythm, rest, score, renderShore('score', 1)]) {
      expect(Math.abs(pcm[0])).toBe(0);
      expect(Math.abs(pcm[pcm.length - 1])).toBe(0);
      expect(pcm.reduce((peak, x) => Math.max(peak, Math.abs(x)), 0)).toBeLessThan(1);
    }
  });

  it('запускает море по запросу, меняет фазу и останавливает при выходе', async () => {
    const host = document.createElement('div');
    const root = ReactDOM.createRoot(host);
    const show = (phase: 'rhythm' | 'rest' | null) =>
      act(async () => root.render(<AttentionHomeControl shorePhase={phase} />));
    try {
      await show('rhythm');
      expect(mockAudio.bufferSources).toHaveLength(0);
      await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Послушать море"]')!.click());
      const first = mockAudio.bufferSources.find(
        source => (source.buffer as AudioBuffer)?.sampleRate === SHORE_RATE,
      )!;
      expect(first.buffer).toMatchObject({ numberOfChannels: 2, sampleRate: SHORE_RATE });
      await show('rest');
      expect(first.stop).toHaveBeenCalled();
      expect(mockAudio.bufferSources.at(-1)!.buffer).not.toBe(first.buffer);
      await show('rhythm');
      expect(mockAudio.bufferSources.at(-1)!.buffer).toBe(first.buffer);
      await show(null);
      expect(attentionSoundscapeStore.state.isPlaying).toBe(false);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it('синтезирует бесшовные буферы белого, розового (1/f) и коричневого (1/f²) шума с корректным спектральным наклоном', () => {
    const len = 16384;
    const white = generateSpectralNoiseChannel('white', len, 101);
    const pink = generateSpectralNoiseChannel('pink', len, 101);
    const brown = generateSpectralNoiseChannel('brown', len, 101);

    for (const buf of [white, pink, brown]) {
      expect(buf.length).toBe(len);
      let sum = 0;
      let maxAbs = 0;
      for (let i = 0; i < len; i += 1) {
        const v = buf[i]!;
        expect(Number.isFinite(v)).toBe(true);
        sum += v;
        if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
      }
      expect(Math.abs(sum / len)).toBeLessThan(1e-4);
      expect(maxAbs).toBeGreaterThan(0.15);
      expect(maxAbs).toBeLessThanOrEqual(0.951);
    }

    const hfBrown = computeHighFrequencyEnergyRatio(brown);
    const hfPink = computeHighFrequencyEnergyRatio(pink);
    const hfWhite = computeHighFrequencyEnergyRatio(white);

    expect(hfBrown).toBeLessThan(0.05);
    expect(hfPink).toBeGreaterThan(hfBrown * 4);
    expect(hfWhite).toBeGreaterThan(hfPink * 2.5);

    const seamStepBrown = Math.abs(brown[0]! - brown[len - 1]!);
    expect(seamStepBrown).toBeLessThan(0.12);
  });

  it('содержит 4 когнитивных режима (фокус, конвергентный, дивергентный, творческий), эталонные шумы и психоактивные композиции', () => {
    expect(COGNITIVE_MODES_ORDER).toEqual([
      'focused',
      'convergent',
      'divergent',
      'creative',
    ]);

    for (const modeId of COGNITIVE_MODES_ORDER) {
      const mode = COGNITIVE_ATTENTION_MODES[modeId];
      expect(mode.label.length).toBeGreaterThan(3);
      const preset = SOUND_COMPOSITION_PRESETS.find((p) => p.id === mode.defaultPresetId);
      expect(preset).toBeDefined();
    }

    const noiseIds = SOUND_COMPOSITION_PRESETS.filter((p) => p.category === 'noise').map(
      (p) => p.id,
    );
    expect(noiseIds).toEqual(
      expect.arrayContaining(['pure-brown-noise', 'pure-pink-noise', 'pure-white-noise']),
    );

    expect(toneWarmthToCutoffHz(0)).toBe(15000);
    expect(toneWarmthToCutoffHz(1)).toBe(780);
    expect(toneWarmthToCutoffHz(0.5)).toBeGreaterThan(2500);
    expect(toneWarmthToCutoffHz(0.5)).toBeLessThan(4500);
  });

  it('лениво поднимает Web Audio граф, точно вычисляет бинауральный сдвиг частот L/R и переключает цвета шума', () => {
    expect(mockAudio.ctx.createGain).not.toHaveBeenCalled();

    selectCognitiveAttentionMode('convergent', { autoPlay: true });
    expect(attentionSoundscapeStore.state.isPlaying).toBe(true);
    expect(attentionSoundscapeStore.state.activeMode).toBe('convergent');
    expect(mockAudio.ctx.createGain).toHaveBeenCalled();

    const expectedBeat = PULSE_BAND_META['gamma-40'].beatHz;
    const oscFreqs = mockAudio.oscillators.map((o) => o.frequency.value);
    expect(oscFreqs).toContain(216 - expectedBeat / 2);
    expect(oscFreqs).toContain(216 + expectedBeat / 2);

    selectCognitiveAttentionMode('divergent', { autoPlay: true });
    const updatedFreqs = mockAudio.oscillators.map((o) => o.frequency.value);
    expect(updatedFreqs).toContain(169);
    expect(updatedFreqs).toContain(179);

    const sourcesBefore = mockAudio.bufferSources.length;
    setEntrainmentDeliveryMode('isochronic');
    updateAttentionLayerMix({ noiseColor: 'white', noiseLevel: 0.65 });
    expect(attentionSoundscapeStore.state.isCustomMix).toBe(true);
    expect(mockAudio.bufferSources.length).toBe(sourcesBefore + 1);
  });

  it('адаптирует когнитивный режим под вид карты (для звука и визуального Spotlight) и выключает оба при отключении плагина', () => {
    setAttentionSpotlightEnabled(true);
    setAutoAdaptToViewMode(true);

    // Работает даже в тихом режиме, когда включён только визуальный луч Spotlight!
    syncAttentionModeWithWorkspaceView('capture');
    expect(attentionSoundscapeStore.state.activeMode).toBe('divergent');
    expect(attentionSoundscapeStore.state.isPlaying).toBe(false);

    startAttentionSoundscape();
    syncAttentionModeWithWorkspaceView('speed');
    expect(attentionSoundscapeStore.state.activeMode).toBe('convergent');

    syncAttentionModeWithWorkspaceView('radial');
    expect(attentionSoundscapeStore.state.activeMode).toBe('creative');

    syncAttentionModeWithWorkspaceView('organic');
    expect(attentionSoundscapeStore.state.activeMode).toBe('focused');

    // Связка Couple Spotlight With Audio
    setAttentionSpotlightEnabled(false);
    pauseAttentionSoundscape();
    setCoupleSpotlightWithAudio(true);
    startAttentionSoundscape();
    expect(attentionSoundscapeStore.state.spotlightEnabled).toBe(true);

    setPluginEnabled(ATTENTION_SOUNDSCAPES_PLUGIN_ID, false);
    expect(attentionSoundscapeStore.state.isPlaying).toBe(false);
    expect(attentionSoundscapeStore.state.spotlightEnabled).toBe(false);
  });

  it('дифференцирует визуальную оптику Spotlight по 4 когнитивным режимам, поддереву и Якорю намерения', () => {
    const editor = createEditorStore();
    const initDoc = createEmptyMapDocument('Оптика внимания');
    const rootId = initDoc.rootIds[0]!;
    const root = initDoc.nodes[rootId]!;

    const focusBranch = createChildNode({
      doc: initDoc,
      parentId: rootId,
      kind: 'organic',
      text: 'Целевая ветвь',
      x: 240,
      y: -80,
    });
    initDoc.nodes[focusBranch.id] = focusBranch;
    root.childrenIds.push(focusBranch.id);

    const focusChild = createChildNode({
      doc: initDoc,
      parentId: focusBranch.id,
      kind: 'organic',
      text: 'Дочерний шаг',
      x: 420,
      y: -100,
    });
    initDoc.nodes[focusChild.id] = focusChild;
    focusBranch.childrenIds.push(focusChild.id);

    const siblingBranch = createChildNode({
      doc: initDoc,
      parentId: rootId,
      kind: 'organic',
      text: 'Соседняя альтернатива',
      x: 240,
      y: 90,
    });
    initDoc.nodes[siblingBranch.id] = siblingBranch;
    root.childrenIds.push(siblingBranch.id);

    const unlinkedLeaf = createChildNode({
      doc: initDoc,
      parentId: siblingBranch.id,
      kind: 'organic',
      text: 'Дальний несвязанный лист',
      x: 430,
      y: 60,
    });
    initDoc.nodes[unlinkedLeaf.id] = unlinkedLeaf;
    siblingBranch.childrenIds.push(unlinkedLeaf.id);

    const crossLinkedLeaf = createChildNode({
      doc: initDoc,
      parentId: siblingBranch.id,
      kind: 'organic',
      text: 'Дальний резонатор по связи',
      x: 430,
      y: 130,
    });
    initDoc.nodes[crossLinkedLeaf.id] = crossLinkedLeaf;
    siblingBranch.childrenIds.push(crossLinkedLeaf.id);

    initDoc.relationships = [
      {
        id: 'rel-bridge',
        sourceNodeId: focusChild.id,
        targetNodeId: crossLinkedLeaf.id,
        label: 'Мост',
        color: '#0d9488',
      },
    ];

    editor.loadDocument(initDoc);

    // Свободный листок около фокусной ветви и свободный листок около дальнего несвязанного листа
    const attachedNoteId = createStickyLeaflet(editor, {
      worldPos: { x: 245, y: -85 },
      text: 'Привязанная заметка',
      startEdit: false,
    });
    const distantNoteId = createStickyLeaflet(editor, {
      worldPos: { x: 435, y: 55 },
      text: 'Дальнее семя идеи',
      startEdit: false,
    });

    const doc = editor.store.state.doc;
    const bridgeRel = doc.relationships![0]!;

    // 1. Сфокусированный режим (Узкий луч): поддерево = 1.0, предок = 0.74, сиблинг/дальние/мосты = глубокая тень 0.16..0.22
    const focusedMask = resolveCognitiveAttentionMask({
      doc,
      selectedNodeIds: [focusBranch.id],
      viewMode: 'organic',
      spotlightEnabled: true,
      cognitiveMode: 'focused',
      targetMode: 'selection',
      scope: 'subtree',
      intensity: 0.75,
      hoverPeekEnabled: true,
    })!;
    expect(focusedMask.getNodeOpacity(focusBranch.id)).toBe(1);
    expect(focusedMask.getNodeOpacity(focusChild.id)).toBe(1);
    expect(focusedMask.getNodeOpacity(attachedNoteId)).toBe(1);
    expect(focusedMask.getNodeOpacity(rootId)).toBe(0.74);
    expect(focusedMask.getNodeOpacity(siblingBranch.id)).toBe(0.16);
    expect(focusedMask.getNodeOpacity(unlinkedLeaf.id)).toBe(0.16);
    expect(focusedMask.getNodeOpacity(distantNoteId)).toBe(0.16);
    expect(focusedMask.getRelationshipOpacity(bridgeRel)).toBe(0.22);

    // 2. Конвергентный режим (Контур синтеза): сиблинги в полутоне (0.54) для сравнения, прямые мосты и контрагенты видны (0.9 / 0.74)
    const convergentMask = resolveCognitiveAttentionMask({
      doc,
      selectedNodeIds: [focusBranch.id],
      viewMode: 'organic',
      spotlightEnabled: true,
      cognitiveMode: 'convergent',
      targetMode: 'selection',
      scope: 'subtree',
      intensity: 0.75,
      hoverPeekEnabled: true,
    })!;
    expect(convergentMask.getNodeOpacity(siblingBranch.id)).toBe(0.54);
    expect(convergentMask.getNodeOpacity(unlinkedLeaf.id)).toBe(0.24);
    expect(convergentMask.getRelationshipOpacity(bridgeRel)).toBe(0.9);
    expect(convergentMask.getNodeOpacity(crossLinkedLeaf.id)).toBe(0.74);

    // 3. Дивергентный режим (Ассоциативное поле): мост = 1.0, резонатор = 0.88, все свободные листки-семена открыты = 0.82
    const divergentMask = resolveCognitiveAttentionMask({
      doc,
      selectedNodeIds: [focusBranch.id],
      viewMode: 'organic',
      spotlightEnabled: true,
      cognitiveMode: 'divergent',
      targetMode: 'selection',
      scope: 'subtree',
      intensity: 0.75,
      hoverPeekEnabled: true,
    })!;
    expect(divergentMask.getRelationshipOpacity(bridgeRel)).toBe(1);
    expect(divergentMask.getNodeOpacity(crossLinkedLeaf.id)).toBe(0.88);
    expect(divergentMask.getNodeOpacity(distantNoteId)).toBe(0.82);

    // 4. Творческий режим (Градиентный ореол): плавный распад по шагам графа без резкого обрыва
    const creativeMask = resolveCognitiveAttentionMask({
      doc,
      selectedNodeIds: [focusBranch.id],
      viewMode: 'organic',
      spotlightEnabled: true,
      cognitiveMode: 'creative',
      targetMode: 'selection',
      scope: 'subtree',
      intensity: 0.75,
      hoverPeekEnabled: true,
    })!;
    expect(creativeMask.getNodeOpacity(focusBranch.id)).toBe(1);
    expect(creativeMask.getNodeOpacity(siblingBranch.id)).toBeGreaterThanOrEqual(0.58);
    expect(creativeMask.getNodeOpacity(unlinkedLeaf.id)).toBe(0.36);

    // 5. Якорь намерения карты (anchor vs hybrid) + Undo/Redo
    setIntentionAnchorNodes(editor, [focusBranch.id]);
    setMapIntentionNote(editor, 'Ключевая гипотеза архитектуры');
    const anchoredDoc = editor.store.state.doc;
    expect(getValidIntentionAnchorIds(anchoredDoc)).toEqual([focusBranch.id]);

    // В режиме 'anchor' клик по соседней ветви НЕ уводит луч с Якоря намерения
    const anchorLockedMask = resolveCognitiveAttentionMask({
      doc: anchoredDoc,
      selectedNodeIds: [siblingBranch.id],
      viewMode: 'organic',
      spotlightEnabled: true,
      cognitiveMode: 'focused',
      targetMode: 'anchor',
      scope: 'subtree',
      intensity: 0.75,
      hoverPeekEnabled: true,
    })!;
    expect(anchorLockedMask.getNodeOpacity(focusBranch.id)).toBe(1);
    expect(anchorLockedMask.getNodeOpacity(siblingBranch.id)).toBe(0.16);

    // В режиме 'hybrid' одновременно подсвечены И Якорь намерения, И выбранная ветвь
    const hybridMask = resolveCognitiveAttentionMask({
      doc: anchoredDoc,
      selectedNodeIds: [siblingBranch.id],
      viewMode: 'organic',
      spotlightEnabled: true,
      cognitiveMode: 'focused',
      targetMode: 'hybrid',
      scope: 'subtree',
      intensity: 0.75,
      hoverPeekEnabled: true,
    })!;
    expect(hybridMask.getNodeOpacity(focusBranch.id)).toBe(1);
    expect(hybridMask.getNodeOpacity(siblingBranch.id)).toBe(1);

    // Hover Peek и защита inline-редактирования
    const peekMask = resolveCognitiveAttentionMask({
      doc: anchoredDoc,
      selectedNodeIds: [],
      hoveredNodeId: unlinkedLeaf.id,
      editingNodeId: siblingBranch.id,
      viewMode: 'organic',
      spotlightEnabled: true,
      cognitiveMode: 'focused',
      targetMode: 'anchor',
      scope: 'subtree',
      intensity: 0.75,
      hoverPeekEnabled: true,
    })!;
    expect(peekMask.getNodeOpacity(unlinkedLeaf.id)).toBe(0.66);
    expect(peekMask.getNodeOpacity(siblingBranch.id)).toBe(1);
  });

  it('применяет приглушение Spotlight, ореол, кольцо Якоря намерения и хоткеи ⌥F / ⌥⇧F на живом SVG-холсте MindMapCanvas', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    const editor = createEditorStore();
    const initDoc = createEmptyMapDocument('Живой холст Spotlight');
    const rootId = initDoc.rootIds[0]!;
    const b1 = createChildNode({
      doc: initDoc,
      parentId: rootId,
      kind: 'organic',
      text: 'Фокусная ветка',
      x: 240,
      y: -60,
    });
    const b2 = createChildNode({
      doc: initDoc,
      parentId: rootId,
      kind: 'organic',
      text: 'Периферийная ветка',
      x: 240,
      y: 80,
    });
    initDoc.nodes[b1.id] = b1;
    initDoc.nodes[b2.id] = b2;
    initDoc.nodes[rootId]!.childrenIds.push(b1.id, b2.id);
    editor.loadDocument(initDoc);
    editor.selectNode(b1.id);

    const Harness = () => {
      const liveDoc = editor.store.state.doc;
      return (
        <div style={{ width: 900, height: 600, position: 'relative' }}>
          <AttentionToolbarControl doc={liveDoc} editor={editor} isDark={false} />
          <MindMapCanvas
            editor={editor}
            spacePressed={false}
            onOpenInspectorTab={() => {}}
          />
          <AttentionFastCaptureDockChip />
        </div>
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    // Включаем визуальный фокус кнопкой в шапке
    const spotlightBtn = container.querySelector(
      'button[aria-label="Визуальный фокус на холсте"]',
    ) as HTMLButtonElement;
    expect(spotlightBtn).toBeTruthy();
    act(() => {
      spotlightBtn.click();
    });

    expect(attentionSoundscapeStore.state.spotlightEnabled).toBe(true);
    const svg = container.querySelector('svg.canvas-stage')!;
    expect(svg.getAttribute('data-spotlight-active')).toBe('true');
    expect(svg.getAttribute('data-spotlight-profile')).toBe('focused');

    const branch1El = container.querySelector(`g[data-branch-node-id="${b1.id}"]`)!;
    const branch2El = container.querySelector(`g[data-branch-node-id="${b2.id}"]`)!;
    expect(Number(branch1El.getAttribute('opacity'))).toBe(1);
    expect(Number(branch2El.getAttribute('opacity'))).toBeCloseTo(0.16, 2);
    expect(container.querySelector(`ellipse[data-spotlight-halo="${b1.id}"]`)).toBeTruthy();
    expect(container.querySelector('[data-testid="attention-spotlight-hud"]')).toBeTruthy();

    // Закрепляем Якорь намерения через ⌥⇧F (Alt+Shift+F)
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'KeyF',
          key: 'F',
          altKey: true,
          shiftKey: true,
          bubbles: true,
        }),
      );
      root.render(<Harness />);
    });

    expect(getValidIntentionAnchorIds(editor.store.state.doc)).toEqual([b1.id]);
    expect(
      container.querySelector(`g[data-intention-anchor-ring="${b1.id}"]`),
    ).toBeTruthy();

    // Открываем поповер: переключение когнитивного режима при активном Spotlight в тишине меняет оптику БЕЗ автозапуска звука
    const trigger = container.querySelector(
      'button[aria-label="Звуковые режимы внимания"]',
    ) as HTMLButtonElement;
    act(() => {
      trigger.click();
    });

    const convergentBtn = container.querySelector(
      'button[data-attention-mode="convergent"]',
    ) as HTMLButtonElement;
    act(() => {
      convergentBtn.click();
    });
    expect(attentionSoundscapeStore.state.activeMode).toBe('convergent');
    expect(attentionSoundscapeStore.state.isPlaying).toBe(false);
    expect(svg.getAttribute('data-spotlight-profile')).toBe('convergent');
    // В конвергентном режиме соседняя альтернатива приподнимается до полутона 0.54!
    setSpotlightTargetMode('selection');
    act(() => {
      root.render(<Harness />);
    });
    expect(
      Number(container.querySelector(`g[data-branch-node-id="${b2.id}"]`)!.getAttribute('opacity')),
    ).toBeCloseTo(0.54, 2);

    // Если Spotlight выключен, клик по когнитивному режиму в поповере включает звук, как и прежде
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'KeyF',
          key: 'f',
          altKey: true,
          bubbles: true,
        }),
      );
    });
    expect(attentionSoundscapeStore.state.spotlightEnabled).toBe(false);

    const creativeBtn = container.querySelector(
      'button[data-attention-mode="creative"]',
    ) as HTMLButtonElement;
    act(() => {
      creativeBtn.click();
    });
    expect(attentionSoundscapeStore.state.isPlaying).toBe(true);
    expect(attentionSoundscapeStore.state.activeMode).toBe('creative');

    // Выбор чистого Розового шума и раскрытие микшера
    const pinkBtn = container.querySelector(
      'button[data-sound-preset="pure-pink-noise"]',
    ) as HTMLButtonElement;
    act(() => {
      pinkBtn.click();
    });
    expect(attentionSoundscapeStore.state.activePresetId).toBe('pure-pink-noise');

    const mixerToggle = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Микшер слоёв и тембр'),
    )!;
    act(() => {
      mixerToggle.click();
    });
    expect(container.querySelector('input[aria-label="Мягкость тембра"]')).toBeTruthy();

    // 1-клик пауза звука из шапки и повторный запуск из чипа Fast Capture
    const quickPauseBtn = container.querySelector(
      'button[aria-label="Приостановить звуковую среду"]',
    ) as HTMLButtonElement;
    act(() => {
      quickPauseBtn.click();
    });
    expect(attentionSoundscapeStore.state.isPlaying).toBe(false);

    selectSoundCompositionPreset('divergent-alpha-breeze', { autoPlay: false });
    const fastChip = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Звук потока'),
    )!;
    act(() => {
      fastChip.click();
    });
    expect(attentionSoundscapeStore.state.isPlaying).toBe(true);

    act(() => {
      root.unmount();
    });
    container.remove();
  });
});
