// SPDX-License-Identifier: MIT

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { HorizonSurfaceSheet } from '../../components/horizon/HorizonSurfaceSheet';
import { createEmptyMapDocument, registerIdGenerator, resetIdGenerator } from '../../core/model/document';
import type { EntityIdHint } from '../../core/model/idGenerator';
import { createSubmapFromNode } from '../../core/model/submap';
import {
  resolveAllowedArtifactSynthesizers,
  resolveAllowedHorizonProjectors,
  resolveAllowedSystemOneProviders,
  resolveAllowedVoiceTranscribers,
  resolveCanvasAttentionMaskFromLenses,
} from '../../core/plugins/registry';
import type { CanvasAttentionLensContribution, MindMapixPlugin } from '../../core/plugins/types';
import { createEditorStore } from '../../core/store/editorStore';
import { extractDocumentPlainText, parsePdfToUnicodeCMap } from '../../io/documents/documentTextExtractor';
import { decodeOmxArchive } from '../../io/omx/omxCodec';
import { attentionSoundscapesPlugin } from '../../plugins/attention-soundscapes';
import { AttentionSoundscapeAudioEngine } from '../../plugins/attention-soundscapes/soundscapeEngine';
import { SOUND_COMPOSITION_PRESETS } from '../../plugins/attention-soundscapes/soundscapePresets';
import { cognitivePhysicsPlugin } from '../../plugins/cognitive-physics';
import { renderMarkdownToSafeHtml } from '../../plugins/file-viewers/markdownRenderer';
import {
  DEFAULT_LOCAL_COTHINKER_CONFIG,
  invokeLocalCoThinkerField,
} from '../../plugins/local-cothinker/localLlmClient';
import { CollabSessionManager } from '../../plugins/p2p-collab/collabSession';
import {
  fastCaptureWave3Store,
  startVoiceFastCapture,
} from '../../plugins/p2p-collab/fastCaptureWave3Store';
import { SplitDocumentAiBar } from '../../plugins/p2p-collab/ui/SplitDocumentAiBar';

afterEach(() => {
  resetIdGenerator();
  vi.useRealTimers();
});

describe('Scenario Audit Remediation Regressions', () => {
  it('1. Assumption Stress Test lens (120) overrides Cognitive Spotlight (100), and Glade Veil (150) composes with Horizon Spotlight', () => {
    const doc = createEmptyMapDocument('Test');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    const childA = editor.addChildNode(rootId, 'organic', { text: 'Branch A', startEdit: false });
    const childB = editor.addChildNode(rootId, 'organic', { text: 'Hidden Glade Node', startEdit: false });
    const curDoc = editor.store.state.doc;

    const stressLens = cognitivePhysicsPlugin.attentionLenses?.find(
      (l) => l.id === 'assumption-stress-test-lens',
    );
    const spotlightLens = attentionSoundscapesPlugin.attentionLenses?.find(
      (l) => l.id === 'attention-cognitive-spotlight-lens',
    );
    expect(stressLens?.priority).toBeGreaterThan(spotlightLens?.priority ?? 0);

    const gladeVeilLens: CanvasAttentionLensContribution = {
      id: 'cothinking-glade-veil',
      priority: 150,
      subscribe: () => () => {},
      getRevision: () => 1,
      resolveAttentionMask: () => ({
        profileId: 'cothinking-glade-veil',
        accentColor: '#8b5cf6',
        peripheralOpacity: 0.04,
        composeWithLowerPriority: true,
        anchorNodeIds: new Set([rootId]),
        focusRootIds: new Set([rootId]),
        getNodeOpacity: (nid) => (nid === childB ? 0.04 : 1),
        getBranchOpacity: (nid) => (nid === childB ? 0.04 : 1),
        getRelationshipOpacity: () => 1,
        getBoundaryOpacity: () => 1,
      }),
    };

    const mask = resolveCanvasAttentionMaskFromLenses(
      {
        doc: curDoc,
        selectedNodeIds: [childA!],
        hoveredNodeId: null,
        editingNodeId: null,
        viewMode: 'organic',
      },
      [gladeVeilLens],
      [childA!],
    );

    expect(mask).not.toBeNull();
    expect(mask!.getNodeOpacity(childA!)).toBe(1);
    expect(mask!.getNodeOpacity(childB!)).toBe(0.04);
  });

  it('2. preferredAiProviderId propagates across Voice, Horizon, Artifact, and System 1 ports', () => {
    const doc = createEmptyMapDocument('AI Routing');
    const localPlugin: MindMapixPlugin = {
      id: 'local-cothinker',
      name: 'Local',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'Local test plugin',
      coThinkingAgents: [
        {
          id: 'local-loopback-cothinker',
          label: 'Local',
          locality: 'loopback',
          supportedArchetypes: ['synthesizer'],
          invokeOnField: async () => [],
        },
      ],
      voiceTranscribers: [
        {
          id: 'local-loopback-voice',
          label: 'Local Voice',
          locality: 'loopback',
          transcribeAndAtomize: async () => ({ transcript: '', seeds: [] }),
        },
      ],
      horizonProjectors: [
        {
          id: 'local-loopback-horizon',
          label: 'Local Horizon',
          locality: 'loopback',
          projectKnowledgeToContext: async () => [],
        },
      ],
      artifactSynthesizers: [
        {
          id: 'local-loopback-artifact',
          label: 'Local Artifact',
          locality: 'loopback',
          synthesizeBranchArtifact: async () => ({
            id: 'a1',
            format: 'rfc',
            title: 'T',
            fileName: 't.md',
            markdown: '# T',
            referencedNodeIds: [],
          }),
        },
      ],
      systemOne: [
        {
          id: 'local-loopback-system-one',
          label: 'Local Sys1',
          locality: 'loopback',
        },
      ],
    };

    const remotePlugin: MindMapixPlugin = {
      id: 'remote-ai-cothinker',
      name: 'Remote Endpoint',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'Remote endpoint test plugin',
      coThinkingAgents: [
        {
          id: 'ext-remote-cothinker',
          label: 'Remote',
          locality: 'remote',
          supportedArchetypes: ['synthesizer'],
          invokeOnField: async () => [],
        },
      ],
      voiceTranscribers: [
        {
          id: 'ext-remote-voice',
          label: 'Remote Voice',
          locality: 'remote',
          transcribeAndAtomize: async () => ({ transcript: '', seeds: [] }),
        },
      ],
      horizonProjectors: [
        {
          id: 'ext-remote-horizon',
          label: 'Remote Horizon',
          locality: 'remote',
          projectKnowledgeToContext: async () => [],
        },
      ],
      artifactSynthesizers: [
        {
          id: 'ext-remote-artifact',
          label: 'Remote Artifact',
          locality: 'remote',
          synthesizeBranchArtifact: async () => ({
            id: 'a2',
            format: 'rfc',
            title: 'T',
            fileName: 't2.md',
            markdown: '# T',
            referencedNodeIds: [],
          }),
        },
      ],
      systemOne: [
        {
          id: 'ext-remote-system-one',
          label: 'Remote Sys1',
          locality: 'remote',
        },
      ],
    };

    const state = {
      plugins: [remotePlugin, localPlugin],
      disabledPluginIds: [],
      configRevision: 1,
    };

    expect(resolveAllowedVoiceTranscribers(doc, state, 'local-loopback-cothinker')[0]?.id).toBe(
      'local-loopback-voice',
    );
    expect(resolveAllowedHorizonProjectors(doc, state, 'local-loopback-cothinker')[0]?.id).toBe(
      'local-loopback-horizon',
    );
    expect(resolveAllowedArtifactSynthesizers(doc, state, 'local-loopback-cothinker')[0]?.id).toBe(
      'local-loopback-artifact',
    );
    expect(resolveAllowedSystemOneProviders(doc, state, 'local-loopback-cothinker')[0]?.id).toBe(
      'local-loopback-system-one',
    );
  });

  it('3. Local LLM client omits response_format for LM Studio and retries without it on HTTP 400', async () => {
    const doc = createEmptyMapDocument('LLM Compat');
    const rootId = doc.rootIds[0]!;

    const lmStudioBodies: Array<Record<string, unknown>> = [];
    const lmStudioFetch: typeof fetch = async (_url, init) => {
      lmStudioBodies.push(JSON.parse(String(init?.body ?? '{}')));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ proposals: [] }) } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    await invokeLocalCoThinkerField(
      {
        doc,
        archetype: 'synthesizer',
        focusNodeIds: [rootId],
        fieldPhase: 'divergence',
      },
      {
        ...DEFAULT_LOCAL_COTHINKER_CONFIG,
        enabled: true,
        preset: 'lm-studio',
        baseUrl: 'http://127.0.0.1:1234',
        model: 'qwen2.5-7b',
      },
      lmStudioFetch,
    );

    expect(lmStudioBodies).toHaveLength(1);
    expect(lmStudioBodies[0]?.response_format).toBeUndefined();

    const retryBodies: Array<Record<string, unknown>> = [];
    const retryFetch: typeof fetch = async (_url, init) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      retryBodies.push(parsed);
      if (retryBodies.length === 1) {
        return new Response('{"error":"response_format not supported"}', { status: 400 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ proposals: [] }) } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    await invokeLocalCoThinkerField(
      {
        doc,
        archetype: 'synthesizer',
        focusNodeIds: [rootId],
        fieldPhase: 'divergence',
      },
      {
        ...DEFAULT_LOCAL_COTHINKER_CONFIG,
        enabled: true,
        preset: 'ollama',
        baseUrl: 'http://127.0.0.1:11434',
        model: 'llama3.2',
      },
      retryFetch,
    );

    expect(retryBodies).toHaveLength(2);
    expect(retryBodies[0]?.response_format).toEqual({ type: 'json_object' });
    expect(retryBodies[1]?.response_format).toBeUndefined();
  });

  it('4. Soundscape audio engine respects suspendDelayMs (2650ms) so completion chime is not cut off at 420ms', () => {
    vi.useFakeTimers();
    const suspendSpy = vi.fn(async () => {});
    const resumeSpy = vi.fn(async () => {});
    const fakeParam = () => ({
      value: 0,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    });
    const fakeNode = () => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      gain: fakeParam(),
      frequency: fakeParam(),
      Q: fakeParam(),
      pan: fakeParam(),
      type: 'sine',
      buffer: null,
      loop: false,
    });
    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      sampleRate: 44100,
      destination: {},
      suspend: suspendSpy,
      resume: resumeSpy,
      close: vi.fn(async () => {}),
      createGain: vi.fn(fakeNode),
      createOscillator: vi.fn(fakeNode),
      createBiquadFilter: vi.fn(fakeNode),
      createStereoPanner: vi.fn(fakeNode),
      createChannelMerger: vi.fn(fakeNode),
      createBufferSource: vi.fn(fakeNode),
      createBuffer: vi.fn((_channels: number, frameCount: number) => ({
        getChannelData: () => new Float32Array(frameCount),
      })),
    } as unknown as AudioContext;

    const engine = new AttentionSoundscapeAudioEngine({
      createAudioContext: () => fakeCtx,
      noiseBufferSeconds: 1,
    });

    const baseMix = SOUND_COMPOSITION_PRESETS[0]!.mix;
    engine.applyState({
      isPlaying: true,
      masterVolume: 0.5,
      deliveryMode: 'binaural',
      mix: baseMix,
    });

    engine.playGentleCompletionChime(0.5);
    engine.applyState({
      isPlaying: false,
      masterVolume: 0.5,
      deliveryMode: 'binaural',
      mix: baseMix,
      suspendDelayMs: 2650,
    });

    vi.advanceTimersByTime(1000);
    expect(suspendSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1700);
    expect(suspendSpy).toHaveBeenCalledTimes(1);
    engine.dispose();
  });

  it('5. PDF /ToUnicode CMap extracts Cyrillic text cleanly from Type0 hex strings', () => {
    const cmap = `
      beginbfchar
      <0001> <041F>
      <0002> <0440>
      <0003> <0438>
      <0004> <0432>
      <0005> <0435>
      <0006> <0442>
      endbfchar
    `;
    const map = new Map<string, string>();
    parsePdfToUnicodeCMap(cmap, map);
    expect(map.get('0001')).toBe('П');
    expect(map.get('0006')).toBe('т');

    const fakePdf = [
      '%PDF-1.4',
      '1 0 obj << /Length 120 >> stream',
      cmap,
      'endstream endobj',
      '2 0 obj << /Length 40 >> stream',
      'BT <000100020003000400050006> Tj ET',
      'endstream endobj',
      '%%EOF',
    ].join('\n');

    const bytes = new TextEncoder().encode(fakePdf);
    const extracted = extractDocumentPlainText('notes.pdf', 'application/pdf', bytes);
    expect(extracted.plainText).toContain('Привет');
  });

  it('6. editorStore.startEditing preserves Type-to-Edit initial seedText and clears it on stop', () => {
    const doc = createEmptyMapDocument('TypeToEdit');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    editor.startEditing(rootId, false, 'К');
    expect(editor.store.state.editingNodeId).toBe(rootId);
    expect(editor.store.state.editingSeedText).toBe('К');

    editor.stopEditing();
    expect(editor.store.state.editingNodeId).toBeNull();
    expect(editor.store.state.editingSeedText).toBeNull();
  });

  it('7. Air-Gapped mode blocks cloud browser SpeechRecognition in startVoiceFastCapture', async () => {
    const doc = createEmptyMapDocument('Secret Map');
    doc.settings.aiAccessPolicy = 'air-gapped';
    const editor = createEditorStore(doc);
    const ctorSpy = vi.fn();
    (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition = ctorSpy;

    try {
      await startVoiceFastCapture({ editor, targetParentId: doc.rootIds[0]! });
      expect(ctorSpy).not.toHaveBeenCalled();
      const voiceState = fastCaptureWave3Store.state.voiceByMapId[doc.id];
      expect(voiceState?.error).toContain('Air-Gapped');
    } finally {
      delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    }
  });

  it('8. P2P startSession migrates pre-session personal glades and field phase into YDoc', async () => {
    const doc = createEmptyMapDocument('Solo To P2P');
    const editor = createEditorStore(doc);
    const collab = new CollabSessionManager({
      mapId: doc.id,
      editor,
      transportFactory: async () => ({
        kind: 'loopback' as const,
        localPeerId: 'local-test-peer',
        getConnectedPeerIds: () => [],
        sendToPeer: () => {},
        broadcast: () => {},
        destroy: () => {},
      }),
    });

    collab.ensurePersonalGlade({ veiled: true });
    collab.setFieldPhase('convergence', 120);
    expect(Object.keys(collab.store.state.fieldState.glades).length).toBe(1);
    expect(collab.store.state.fieldState.phase).toBe('convergence');

    await collab.startSession({ hasLocalMap: true });
    try {
      expect(collab.store.state.fieldState.phase).toBe('convergence');
      expect(Object.keys(collab.store.state.fieldState.glades).length).toBe(1);
    } finally {
      collab.stopSession();
    }
  });

  it('9. omxCodec & submap pass typed EntityIdHint (map / relationship) to registered ID generator', async () => {
    const hints: Array<EntityIdHint | undefined> = [];
    let seq = 1;
    registerIdGenerator((hint) => {
      hints.push(hint);
      return `typed-${hint?.entity ?? 'unknown'}-${seq++}`;
    });

    const doc = createEmptyMapDocument('Typed Hints');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    const a = editor.addChildNode(rootId, 'organic', { text: 'A', startEdit: false })!;
    const b = editor.addChildNode(a, 'organic', { text: 'B', startEdit: false })!;
    const c = editor.addChildNode(a, 'organic', { text: 'C', startEdit: false })!;
    editor.addRelationship(b, c, 'depends');

    hints.length = 0;
    const { document: subDoc } = createSubmapFromNode({
      sourceDoc: editor.store.state.doc,
      nodeId: a,
    });
    expect(subDoc.relationships ?? []).toHaveLength(1);
    expect(subDoc.relationships?.[0]?.id).toMatch(/^typed-relationship-/);
    expect(hints.some((h) => h?.entity === 'relationship')).toBe(true);

    hints.length = 0;
    const rawJsonBytes = new TextEncoder().encode(JSON.stringify(editor.store.state.doc));
    const imported = decodeOmxArchive(rawJsonBytes, true);
    expect(imported.document.id).toMatch(/^typed-map-/);
    expect(hints.some((h) => h?.entity === 'map' && h?.origin === 'import')).toBe(true);
  });

  it('10. Markdown renderer formats relative .md links safely instead of raw bracket text', () => {
    const html = renderMarkdownToSafeHtml('Смотрите [План](./roadmap.md) и [Док](../spec.md#s1)');
    expect(html).not.toContain('[План](./roadmap.md)');
    expect(html).toContain('data-relative-href="./roadmap.md"');
    expect(html).toContain('data-relative-href="../spec.md#s1"');
  });

  it('10b. Markdown renderer preserves ordered list numbering across nested bullet sublists and start attributes', () => {
    const md = [
      '1. **Поднимите точную цитату:**',
      '   - выделите фразу мышкой;',
      '   - нажмите `Цитату в побег`.',
      '2. **Подключите свой `.pdf` или `.md`.**',
      '3. **Кентавр-инструменты:**',
      '   - включите линзу;',
      '   - [x] проверьте ветвь.',
      '',
      'Разделительный абзац.',
      '',
      '4. Продолжение со стартовым номером 4.',
    ].join('\n');

    const html = renderMarkdownToSafeHtml(md);
    const wrap = document.createElement('div');
    wrap.innerHTML = html;

    const topOls = Array.from(wrap.children).filter((el) => el.tagName === 'OL');
    expect(topOls).toHaveLength(2);

    // Первый <ol> единый и содержит ровно 3 верхнеуровневых <li> (1, 2, 3), не распадаясь на 1, 1, 2
    const firstOlItems = Array.from(topOls[0]!.children).filter((el) => el.tagName === 'LI');
    expect(firstOlItems).toHaveLength(3);
    expect(firstOlItems[0]!.querySelectorAll(':scope > ul > li')).toHaveLength(2);
    expect(firstOlItems[2]!.querySelectorAll(':scope > ul > li')).toHaveLength(2);
    expect(firstOlItems[2]!.querySelector('.fp-task-box.checked')).not.toBeNull();

    // Второй <ol>, начинающийся с 4., сохраняет атрибут start="4" после DOMPurify
    expect(topOls[1]!.getAttribute('start')).toBe('4');
  });

  it('11. Offline 0-token Horizon Crystallize & SplitReader PDF Quote Fragment work without AI providers', async () => {
    const doc = createEmptyMapDocument('Offline Tools');
    doc.settings.aiAccessPolicy = 'air-gapped';
    const editor = createEditorStore(doc);
    editor.addChildNode(doc.rootIds[0]!, 'organic', { text: 'Опора 1', startEdit: false });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <HorizonSurfaceSheet
            editor={editor}
            workspaces={[]}
            currentWorkspaceId="default"
            pickedNodeIds={[]}
            pickingRootNodes={false}
            onTogglePickingRootNodes={() => {}}
            onChangePickedNodeIds={() => {}}
            onSproutPossibility={() => {}}
            onOpenSpawnedMap={() => {}}
            onClose={() => {}}
          />,
        );
      });

      // AI-кнопка скрыта при Air-Gapped, но офлайн 0-token кнопка «Собрать из карты» доступна
      expect(
        container.querySelector('[data-testid="horizon-crystallize-intention-btn"]'),
      ).toBeNull();
      const offlineBtn = container.querySelector(
        '[data-testid="horizon-crystallize-offline-btn"]',
      ) as HTMLButtonElement;
      expect(offlineBtn).not.toBeNull();

      await act(async () => {
        offlineBtn.click();
      });

      expect(
        container.querySelector('[data-testid="horizon-intention-candidates"]'),
      ).not.toBeNull();

      await act(async () => {
        root.render(
          <SplitDocumentAiBar
            doc={editor.store.state.doc}
            editor={editor}
            file={{
              id: 'f1',
              assetId: 'asset-1',
              name: 'spec.pdf',
              mimeType: 'application/pdf',
              byteSize: 120,
            }}
            ownerNodeId={doc.rootIds[0]!}
            extractedText=""
            hasTextLayer={false}
            selectedQuote=""
            onChangeSelectedQuote={() => {}}
            isDark={false}
          />,
        );
      });

      expect(
        container.querySelector('[data-testid="split-doc-ai-bar"]'),
      ).toBeNull();
      expect(
        container.querySelector('[data-testid="split-doc-manual-quote-toggle"]'),
      ).not.toBeNull();
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
