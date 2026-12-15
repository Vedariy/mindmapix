// SPDX-License-Identifier: MIT

import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FastCaptureView } from '../../components/views/FastCaptureView';
import { createEmptyMapDocument } from '../../core/model/document';
import {
  collectUngroupedCaptureBubbleIds,
  splitSpeechTranscriptIntoAtomicSeeds,
} from '../../core/model/horizon';
import {
  registerPlugin,
  resolveAllowedVoiceTranscribers,
  unregisterPlugin,
} from '../../core/plugins/registry';
import type {
  CoThinkingBeaconRequest,
  MindMapixPlugin,
  VoiceTranscriberRequest,
} from '../../core/plugins/types';
import { resetAppSettings } from '../../core/store/appSettingsStore';
import { createEditorStore } from '../../core/store/editorStore';
import {
  type BrowserSpeechRecognitionLike,
  CollabSessionManager,
  clearFastCaptureWave3ForMap,
  p2pCollabPlugin,
} from '../../plugins/p2p-collab';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEST_WAVE3_AI_PLUGIN_ID = 'test-wave3-constellations-ai';
const TEST_WAVE3_REMOTE_VOICE_ID = 'test-wave3-remote-voice';
const TEST_WAVE3_LOCAL_VOICE_ID = 'test-wave3-local-voice';

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Wave 3 AI Integration: FastCaptureView Ethereal Constellations & Voice Fast Capture', () => {
  let container: HTMLDivElement;
  let root: Root;
  const origSpeechRecognition = (window as unknown as { SpeechRecognition?: unknown })
    .SpeechRecognition;

  beforeEach(() => {
    resetAppSettings();
    registerPlugin(p2pCollabPlugin);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition =
      origSpeechRecognition;
    unregisterPlugin(TEST_WAVE3_AI_PLUGIN_ID);
    unregisterPlugin(TEST_WAVE3_REMOTE_VOICE_ID);
    unregisterPlugin(TEST_WAVE3_LOCAL_VOICE_ID);
    unregisterPlugin(p2pCollabPlugin.id);
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('нарезает устный поток на атомарные пузыри без слов-паразитов за 0 токенов и находит негруппированные пузыри', () => {
    const seeds = splitSpeechTranscriptIntoAtomicSeeds(
      'Эм, сначала офлайн-хранилище ключей. Короче говоря, быстрый поиск по ветвям, а также голосовой посев идей — и отмена кластеризации одним шагом!',
    );
    expect(seeds).toEqual([
      'Сначала офлайн-хранилище ключей',
      'Быстрый поиск по ветвям',
      'Голосовой посев идей',
      'И отмена кластеризации одним шагом',
    ]);

    const doc = createEmptyMapDocument('Мозговой штурм');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const b1 = editor.addChildNode(rootId, 'organic', { text: 'Пузырь 1', startEdit: false })!;
    const b2 = editor.addChildNode(rootId, 'organic', { text: 'Пузырь 2', startEdit: false })!;
    const groupedParent = editor.addChildNode(rootId, 'organic', {
      text: 'Уже оформленная группа',
      startEdit: false,
    })!;
    editor.addChildNode(groupedParent, 'organic', {
      text: 'Вложенный пузырь',
      startEdit: false,
    });
    const freeSeed = editor.addFreeNode({
      position: { x: 420, y: -120 },
      text: 'Семя из личной поляны',
      presentation: 'sticky-note',
      startEdit: false,
    });

    // Даже если прицел стоял на листовом пузыре b1, сборщик поднимается к родителю rootId и берёт только сырые пузыри + свободные семена
    const collected = collectUngroupedCaptureBubbleIds(editor.store.state.doc, b1);
    expect(collected.anchorParentId).toBe(rootId);
    expect(collected.bubbleIds).toEqual([b1, b2, freeSeed]);
  });

  it('намечает Эфирные созвездия в SVG без авто-перемещения пузырей, поддерживает Edit-before-Graft с сохранением ID кластеров и откатывается одним Undo', async () => {
    const capturedBeacons: CoThinkingBeaconRequest[] = [];

    const editor = createEditorStore(createEmptyMapDocument('Сессия потока'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const b1 = editor.addChildNode(rootId, 'organic', {
      text: 'WebRTC транспорт',
      startEdit: false,
    })!;
    const b2 = editor.addChildNode(rootId, 'organic', {
      text: 'AES-256-GCM шифрование',
      startEdit: false,
    })!;
    const b3 = editor.addChildNode(rootId, 'organic', {
      text: 'Акварельные пузыри',
      startEdit: false,
    })!;
    const b4 = editor.addChildNode(rootId, 'organic', {
      text: 'Плавный зум холста',
      startEdit: false,
    })!;
    const freeSeed = editor.addFreeNode({
      position: { x: 500, y: 160 },
      text: 'Отдельная заметка на поляне',
      presentation: 'sticky-note',
      startEdit: false,
    });
    editor.setNodeCapturePosition(freeSeed, { x: 500, y: 160 });

    const mockConstellationPlugin: MindMapixPlugin = {
      id: TEST_WAVE3_AI_PLUGIN_ID,
      name: 'Test Wave 3 Constellation Synthesizer',
      version: '0.1.0',
      license: 'MIT',
      description: 'Тестовый синтезатор эфирных созвездий',
      coThinkingAgents: [
        {
          id: 'wave3-constellation-agent',
          label: 'Синтезатор созвездий',
          locality: 'loopback',
          supportedArchetypes: ['synthesizer', 'optic-holder'],
          isConfigured: () => true,
          invokeOnField: async (req) => {
            capturedBeacons.push(req);
            return [
              {
                id: 'pro-minted-constellation-net',
                morphology: 'branch-sprout',
                authorId: 'ai:synthesizer',
                authorName: 'Синтезатор',
                authorKind: 'agent',
                anchorNodeId: rootId,
                sourceNodeIds: [b1, b2, freeSeed],
                title: 'Защищённая сеть',
                rationale: 'Транспорт и криптография',
                createdAt: new Date().toISOString(),
              },
              {
                id: 'pro-minted-constellation-ux',
                morphology: 'branch-sprout',
                authorId: 'ai:synthesizer',
                authorName: 'Синтезатор',
                authorKind: 'agent',
                anchorNodeId: rootId,
                sourceNodeIds: [b3, b4],
                title: 'Визуальная эргономика',
                rationale: 'Тактильность интерфейса',
                createdAt: new Date().toISOString(),
              },
            ];
          },
        },
      ],
    };
    registerPlugin(mockConstellationPlugin);
    new CollabSessionManager({ mapId: editor.store.state.doc.id, editor });

    const TestHarness = () => <FastCaptureView editor={editor} />;
    await act(async () => {
      root.render(<TestHarness />);
    });

    const tools = container.querySelector<HTMLButtonElement>('.capture-tools-trigger')!;
    await act(async () => { tools.click(); });
    const constellationsBtn = container.querySelector(
      '[data-testid="fast-capture-constellations-btn"]',
    ) as HTMLButtonElement;
    expect(constellationsBtn).not.toBeNull();
    expect(constellationsBtn.closest('.capture-tools-panel')?.hasAttribute('hidden')).toBe(false);
    expect(constellationsBtn.disabled).toBe(false);

    await act(async () => {
      constellationsBtn.click();
    });

    expect(capturedBeacons).toHaveLength(1);
    expect(capturedBeacons[0]!.intent).toBe('fast-capture-constellations');
    expect(capturedBeacons[0]!.focusNodeIds).toEqual([b1, b2, b3, b4, freeSeed]);

    // КРИТИЧЕСКИЙ ИНВАРИАНТ: до нажатия «Привить кластеры» ни один пузырь не перемещён и не переподвешен!
    const docBeforeGraft = editor.store.state.doc;
    expect(docBeforeGraft.nodes['pro-minted-constellation-net']).toBeUndefined();
    expect(docBeforeGraft.nodes[b1]!.parentId).toBe(rootId);
    expect(docBeforeGraft.nodes[b3]!.parentId).toBe(rootId);
    expect(docBeforeGraft.nodes[freeSeed]!.parentId).toBeNull();
    expect(docBeforeGraft.nodes[freeSeed]!.geometry.capturePos).toEqual({ x: 500, y: 160 });

    // Эфирные созвездия отрисованы в SVG-сцене и в плавающем лотке предпросмотра
    expect(
      container.querySelector('[data-constellation-svg-id="pro-minted-constellation-net"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-constellation-svg-id="pro-minted-constellation-ux"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="fast-capture-constellations-tray"]'),
    ).not.toBeNull();

    // Edit-before-Graft: переименовываем первый кластер и отцепляем от него freeSeed кликом по чипу
    const firstCard = container.querySelector(
      '[data-constellation-id="pro-minted-constellation-net"]',
    ) as HTMLDivElement;
    const titleInput = firstCard.querySelector(
      '[data-testid="constellation-title-input"]',
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(titleInput, 'Сетевое ядро и E2EE');
    });

    const freeSeedChip = firstCard.querySelector(
      `[data-bubble-id="${freeSeed}"]`,
    ) as HTMLButtonElement;
    expect(freeSeedChip).not.toBeNull();
    await act(async () => {
      freeSeedChip.click();
    });

    // Прививаем оба кластера одной транзакцией
    const graftBtn = container.querySelector(
      '[data-testid="fast-capture-graft-constellations-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      graftBtn.click();
    });

    const docAfterGraft = editor.store.state.doc;
    // Исходные ID кластеров (включая Authority ProID) строго сохранены!
    const netCluster = docAfterGraft.nodes['pro-minted-constellation-net']!;
    const uxCluster = docAfterGraft.nodes['pro-minted-constellation-ux']!;
    expect(netCluster).toBeDefined();
    expect(netCluster.text).toBe('Сетевое ядро и E2EE');
    expect(netCluster.parentId).toBe(rootId);
    expect(netCluster.childrenIds).toEqual([b1, b2]);
    expect(uxCluster).toBeDefined();
    expect(uxCluster.childrenIds).toEqual([b3, b4]);
    // Отключённый пользователем freeSeed остался свободным на своей поляне!
    expect(docAfterGraft.nodes[freeSeed]!.parentId).toBeNull();

    // Один шаг Undo (⌘Z) атомарно возвращает все пузыри обратно к корню и удаляет оба кластера!
    await act(async () => {
      editor.undo();
    });
    const docAfterUndo = editor.store.state.doc;
    expect(docAfterUndo.nodes['pro-minted-constellation-net']).toBeUndefined();
    expect(docAfterUndo.nodes['pro-minted-constellation-ux']).toBeUndefined();
    expect(docAfterUndo.nodes[b1]!.parentId).toBe(rootId);
    expect(docAfterUndo.nodes[b2]!.parentId).toBe(rootId);
    expect(docAfterUndo.nodes[b3]!.parentId).toBe(rootId);
    expect(docAfterUndo.nodes[b4]!.parentId).toBe(rootId);

    clearFastCaptureWave3ForMap(docAfterUndo.id);
  });

  it('выполняет голосовой посев (Web Speech API + AI-огранка через VoiceTranscriberContribution + live-pop) и соблюдает политику приватности карты', async () => {
    let activeRecognition: BrowserSpeechRecognitionLike | null = null;

    class MockBrowserSpeechRecognition implements BrowserSpeechRecognitionLike {
      public continuous = false;
      public interimResults = false;
      public lang = 'ru-RU';
      public onresult: BrowserSpeechRecognitionLike['onresult'] = null;
      public onerror: BrowserSpeechRecognitionLike['onerror'] = null;
      public onend: BrowserSpeechRecognitionLike['onend'] = null;
      public start(): void {
        activeRecognition = this;
      }
      public stop(): void {
        this.onend?.();
      }
    }

    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition =
      MockBrowserSpeechRecognition;

    const capturedVoiceRequests: VoiceTranscriberRequest[] = [];

    registerPlugin({
      id: TEST_WAVE3_REMOTE_VOICE_ID,
      name: 'Test Remote Voice STT',
      version: '0.1.0',
      license: 'MIT',
      description: 'Remote voice transcriber mock',
      voiceTranscribers: [
        {
          id: 'remote-voice-stt',
          label: 'Remote Edge STT',
          locality: 'remote',
          acceptsAudioBytes: true,
          isConfigured: () => true,
          transcribeAndAtomize: async (req) => {
            capturedVoiceRequests.push(req);
            return {
              transcript: req.rawTranscript ?? '',
              seeds: [
                { id: 'voice-minted-seed-1', text: 'Офлайн-хранение ключей' },
                { id: 'voice-minted-seed-2', text: 'Мгновенный поиск по графу' },
              ],
            };
          },
        },
      ],
    });

    registerPlugin({
      id: TEST_WAVE3_LOCAL_VOICE_ID,
      name: 'Test Loopback Voice Atomizer',
      version: '0.1.0',
      license: 'MIT',
      description: 'Local loopback voice atomizer mock',
      voiceTranscribers: [
        {
          id: 'local-voice-atomizer',
          label: 'Localhost Voice Atomizer',
          locality: 'loopback',
          acceptsAudioBytes: false,
          isConfigured: () => true,
          transcribeAndAtomize: async (req) => ({
            transcript: req.rawTranscript ?? '',
            seeds: [{ id: 'local-voice-seed-1', text: 'Локально огранённая мысль' }],
          }),
        },
      ],
    });

    const editor = createEditorStore(createEmptyMapDocument('Голосовой штурм'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    new CollabSessionManager({ mapId: editor.store.state.doc.id, editor });

    await act(async () => {
      root.render(<FastCaptureView editor={editor} />);
    });

    // 1. Кликаем «🎙 Голос» -> стартует браузерное распознавание речи
    const voiceBtn = container.querySelector(
      '.fast-capture-input-row [data-testid="fast-capture-voice-btn"]',
    ) as HTMLButtonElement;
    expect(voiceBtn).not.toBeNull();
    await act(async () => {
      voiceBtn.click();
    });
    expect(activeRecognition).not.toBeNull();
    expect(container.querySelector('.fast-capture-dock .capture-voice')).not.toBeNull();
    expect(container.querySelector('[data-testid="fast-capture-voice-slice-btn"]')).toBeNull();

    // 2. Промежуточная фраза отображается в живой бегущей строке
    await act(async () => {
      activeRecognition!.onresult?.({
        resultIndex: 0,
        results: [
          Object.assign([{ transcript: 'ну значит офлайн хранение' }], {
            isFinal: false,
            length: 1,
          }),
        ],
      });
    });
    expect(container.querySelector('[data-testid="voice-interim-ticker"]')?.textContent).toContain(
      'ну значит офлайн хранение',
    );

    // 3. Финальная фраза нарезается в корзину предпросмотра на 2 семени
    await act(async () => {
      activeRecognition!.onresult?.({
        resultIndex: 0,
        results: [
          Object.assign(
            [{ transcript: 'Ну, офлайн хранение ключей. А также мгновенный поиск по графу' }],
            { isFinal: true, length: 1 },
          ),
        ],
      });
    });
    expect(container.querySelectorAll('[data-testid="voice-pending-seed-pill"]')).toHaveLength(2);

    // 4. Нажимаем «✦ Огранить с AI» -> вызывается VoiceTranscriberContribution и сохраняются выданные ID семян
    const aiAtomizeBtn = container.querySelector(
      '[data-testid="fast-capture-voice-ai-atomize-btn"]',
    ) as HTMLButtonElement;
    expect(aiAtomizeBtn).not.toBeNull();
    await act(async () => {
      aiAtomizeBtn.click();
    });
    expect(capturedVoiceRequests).toHaveLength(1);

    const plantBtn = container.querySelector(
      '[data-testid="fast-capture-voice-plant-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      plantBtn.click();
    });
    expect(editor.store.state.doc.nodes['voice-minted-seed-1']?.text).toBe(
      'Офлайн-хранение ключей',
    );
    expect(editor.store.state.doc.nodes['voice-minted-seed-2']?.parentId).toBe(rootId);

    expect(container.querySelector('.capture-voice')).toBeNull();
    await act(async () => {
      voiceBtn.click();
    });
    // 5. Режим «⚡ Сразу в пузыри» (live-pop) мгновенно выстреливает распознанную фразу на холст
    const liveModeBtn = container.querySelector(
      '[data-testid="voice-mode-live-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      liveModeBtn.click();
      activeRecognition!.onresult?.({
        resultIndex: 0,
        results: [
          Object.assign([{ transcript: 'Живой голосовой пузырь без задержки' }], {
            isFinal: true,
            length: 1,
          }),
        ],
      });
    });
    expect(
      Object.values(editor.store.state.doc.nodes).some(
        (n) => n.text === 'Живой голосовой пузырь без задержки',
      ),
    ).toBe(true);

    // 6. Проверяем политику приватности карты для VoiceTranscriberContribution:
    // 'local-only' отсекает remote STT, оставляя только loopback; 'air-gapped' блокирует все AI-транскрайберы
    editor.updateSettings({ aiAccessPolicy: 'local-only' });
    expect(
      resolveAllowedVoiceTranscribers(editor.store.state.doc).map((t) => t.id),
    ).toEqual(['local-voice-atomizer']);

    await act(async () => {
      editor.updateSettings({ aiAccessPolicy: 'air-gapped' });
    });
    expect(resolveAllowedVoiceTranscribers(editor.store.state.doc)).toEqual([]);
    expect(
      container.querySelector('[data-testid="fast-capture-voice-ai-atomize-btn"]'),
    ).toBeNull();

    clearFastCaptureWave3ForMap(editor.store.state.doc.id);
  });
});
