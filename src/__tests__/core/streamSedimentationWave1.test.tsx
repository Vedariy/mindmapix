// SPDX-License-Identifier: MIT

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { NodeInspector } from '../../components/inspector/NodeInspector';
import { FastCaptureView } from '../../components/views/FastCaptureView';
import {
  createCentralNode,
  createChildNode,
  createEmptyMapDocument,
  isFreeRootNode,
} from '../../core/model/document';
import {
  getNodeStreamOriginMeta,
  graftStreamSedimentIntoDocument,
  sedimentThoughtStreamDeterministic,
  shouldTreatAsContinuousStream,
} from '../../core/model/streamSedimentation';
import {
  registerPlugin,
  resolveAllowedSystemOneProviders,
  unregisterPlugin,
} from '../../core/plugins/registry';
import type { CollabSessionPort, MindMapixPlugin } from '../../core/plugins/types';
import { createEditorStore } from '../../core/store/editorStore';
import {
  DEFAULT_LOCAL_COTHINKER_CONFIG,
  sedimentLocalThoughtStream,
  updateLocalCoThinkerConfig,
} from '../../plugins/local-cothinker/localLlmClient';

const TEST_SYSTEM_ONE_PLUGIN_IDS: string[] = [];

afterEach(() => {
  while (TEST_SYSTEM_ONE_PLUGIN_IDS.length > 0) {
    const id = TEST_SYSTEM_ONE_PLUGIN_IDS.pop()!;
    unregisterPlugin(id);
  }
  updateLocalCoThinkerConfig({ ...DEFAULT_LOCAL_COTHINKER_CONFIG });
});

describe('Волна I Когнитивной физики: 24-й порт SystemOneContribution и Седиментация потока', () => {
  it('распознаёт непрерывный поток со сдвигами русской речи (ценой / но / потому что / значит) и не мешает коротким ярлыкам', () => {
    expect(shouldTreatAsContinuousStream('Онбординг')).toBe(false);
    expect(shouldTreatAsContinuousStream('Быстрый старт карты')).toBe(false);
    expect(
      shouldTreatAsContinuousStream(
        'Клиенты уходят на третий день, потому что мы просим логин, но без защиты боты сожрут облако, значит нужен локальный старт',
      ),
    ).toBe(true);
    expect(
      shouldTreatAsContinuousStream('Быстрый вход ценой отказа от регистрации'),
    ).toBe(true);
  });

  it('разбирает русскую речь на ядра, полевые связки (cause / tension / conclusion), повторы (×2) и шелуху (ambient)', () => {
    const doc = createEmptyMapDocument('Продукт');
    const rootId = doc.rootIds[0]!;
    const existing = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Локальный старт в браузере',
      x: 220,
      y: 0,
    });
    doc.nodes[existing.id] = existing;
    doc.nodes[rootId]!.childrenIds.push(existing.id);

    const stream =
      'Клиенты уходят при входе, потому что мы требуем аккаунт, но облако без аккаунта положат боты, значит делаем локальный старт в браузере. Кстати завтра созвон по баннеру.';
    const draft = sedimentThoughtStreamDeterministic(stream, doc, { targetParentId: rootId });

    expect(draft.seeds.length).toBeGreaterThanOrEqual(4);
    expect(draft.links.some((l) => l.kind === 'cause')).toBe(true);
    expect(draft.links.some((l) => l.kind === 'tension')).toBe(true);
    expect(draft.links.some((l) => l.kind === 'conclusion')).toBe(true);

    // Смысловой повтор существующего узла карты подхватывается вместо дубля
    const matched = draft.seeds.find((s) => s.matchedExistingNodeId === existing.id);
    expect(matched).toBeDefined();

    // Одиночный несвязанный обрывок без массы уходит в слой ambient (почва FreeNode)
    const ambient = draft.seeds.find((s) => s.text.toLowerCase().includes('баннер'));
    expect(ambient?.tier).toBe('ambient');
  });

  it('атомарно укореняет осадок за 1 Undo: ядра в крону, шелуху в FreeNode, повторы в mass/facets, связки в relationships и чистый notesHtml', () => {
    const doc = createEmptyMapDocument('Архитектура');
    const rootId = doc.rootIds[0]!;
    const existing = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Локальный старт в браузере',
      x: 240,
      y: 0,
    });
    doc.nodes[existing.id] = existing;
    doc.nodes[rootId]!.childrenIds.push(existing.id);

    // Второй корень (MultiMap) для проверки обхода соседних деревьев
    const root2 = createCentralNode({ text: 'Соседняя карта', x: 520, y: 0 });
    doc.rootIds.push(root2.id);
    doc.nodes[root2.id] = root2;

    const editor = createEditorStore(doc);
    const beforeNodeCount = Object.keys(editor.store.state.doc.nodes).length;

    const draft = sedimentThoughtStreamDeterministic(
      'Холодный вход давит на ретеншн, но облако упирается в лимиты, значит нужен локальный старт в браузере. Мелкая заметка про шрифт.',
      editor.store.state.doc,
      { targetParentId: rootId },
    );

    const outcome = editor.graftStreamSediment({
      draft,
      targetParentId: rootId,
    });

    const afterDoc = editor.store.state.doc;
    expect(outcome.createdCoreNodeIds.length).toBeGreaterThanOrEqual(2);
    expect(outcome.createdAmbientNodeIds.length).toBe(1);
    expect(outcome.reinforcedNodeIds).toContain(existing.id);
    expect(outcome.createdRelationshipIds.length).toBeGreaterThanOrEqual(2);

    // Повтор усилил массу существующего узла, а notesHtml остался нетронутым
    const reinforcedMeta = getNodeStreamOriginMeta(afterDoc.nodes[existing.id]);
    expect(reinforcedMeta?.mass).toBeGreaterThanOrEqual(2);
    expect(afterDoc.nodes[existing.id]?.attachments.notesHtml).toBeUndefined();

    // Шелуха сразу стала FreeNode с привязкой к первому корню, а не веткой кроны
    const ambientId = outcome.createdAmbientNodeIds[0]!;
    expect(isFreeRootNode(afterDoc, ambientId)).toBe(true);
    expect(afterDoc.nodes[ambientId]?.projection?.anchorNodeId).toBe(rootId);
    expect(getNodeStreamOriginMeta(afterDoc.nodes[ambientId])?.tier).toBe('ambient');

    // Связь ⚡ но сразу помечена семантикой AQAL polarity + hotSpot
    const tensionRel = (afterDoc.relationships ?? []).find(
      (r) => (r.pluginData?.streamShift as { kind?: string } | undefined)?.kind === 'tension',
    );
    expect(tensionRel).toBeDefined();
    expect((tensionRel?.pluginData?.aqal as { semanticKind?: string } | undefined)?.semanticKind).toBe(
      'polarity',
    );

    // Откат всего пакета строго за 1 Undo
    editor.undo();
    expect(Object.keys(editor.store.state.doc.nodes).length).toBe(beforeNodeCount);
    expect(editor.store.state.doc.relationships?.length ?? 0).toBe(0);
  });

  it('защищает Завесу черновика Личной поляны: возвращает ВСЕ новые узлы (включая ambient FreeNode) в gladeMemberIds', () => {
    const doc = createEmptyMapDocument('Круг');
    const rootId = doc.rootIds[0]!;
    const draft = sedimentThoughtStreamDeterministic(
      'Хотим быстрый вход, но боимся спама, значит ограничиваем гостей. Мимолётный штрих отдельно.',
      doc,
      { targetParentId: rootId },
    );

    const outcome = graftStreamSedimentIntoDocument(doc, draft, {
      targetParentId: rootId,
      activeGlade: {
        participantId: 'user-a',
        participantName: 'Аня',
        color: '#10b981',
        sectorAngleRad: 0.9,
        veiled: true,
        memberNodeIds: [],
        updatedAt: new Date().toISOString(),
      },
    });

    const allCreated = [...outcome.createdCoreNodeIds, ...outcome.createdAmbientNodeIds];
    expect(allCreated.length).toBeGreaterThanOrEqual(3);
    expect(outcome.gladeMemberIds).toEqual(expect.arrayContaining(allCreated));
    // В режиме Личной поляны шелуха не привязана projection к общему центру
    for (const ambId of outcome.createdAmbientNodeIds) {
      expect(doc.nodes[ambId]?.projection).toBeUndefined();
    }
  });

  it('строго фильтрует 24-й порт SystemOneContribution по политике приватности aiAccessPolicy', () => {
    const loopbackPlugin: MindMapixPlugin = {
      id: 'test-s1-loopback',
      name: 'Test Loopback S1',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'test',
      systemOne: [
        {
          id: 's1-loop',
          label: 'Loopback S1',
          locality: 'loopback',
          isConfigured: () => true,
        },
      ],
    };
    const inBrowserPlugin: MindMapixPlugin = {
      id: 'test-s1-browser',
      name: 'Test Browser S1',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'test',
      systemOne: [
        {
          id: 's1-browser',
          label: 'Browser S1',
          locality: 'in-browser',
          isConfigured: () => true,
        },
      ],
    };
    const remotePlugin: MindMapixPlugin = {
      id: 'test-s1-remote',
      name: 'Test Remote S1',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'test',
      systemOne: [
        {
          id: 's1-remote',
          label: 'Remote S1',
          locality: 'remote',
          isConfigured: () => true,
        },
      ],
    };

    registerPlugin(loopbackPlugin);
    registerPlugin(inBrowserPlugin);
    registerPlugin(remotePlugin);
    TEST_SYSTEM_ONE_PLUGIN_IDS.push(loopbackPlugin.id, inBrowserPlugin.id, remotePlugin.id);

    const doc = createEmptyMapDocument('Приватность');

    doc.settings.aiAccessPolicy = 'air-gapped';
    expect(resolveAllowedSystemOneProviders(doc)).toEqual([]);

    doc.settings.aiAccessPolicy = 'local-only';
    const localOnlyIds = resolveAllowedSystemOneProviders(doc).map((p) => p.id);
    expect(localOnlyIds).toContain('s1-loop');
    expect(localOnlyIds).toContain('s1-browser');
    expect(localOnlyIds).not.toContain('s1-remote');

    doc.settings.aiAccessPolicy = 'enabled';
    const enabledIds = resolveAllowedSystemOneProviders(doc).map((p) => p.id);
    expect(enabledIds[0]).toBe('s1-remote');
    expect(enabledIds).toContain('s1-loop');
    expect(enabledIds).toContain('s1-browser');
  });

  it('использует выделенную systemOneModel в local-cothinker вместо тяжёлой System 2 модели', async () => {
    const doc = createEmptyMapDocument('Локальный тест');
    const capturedBodies: Array<{ model?: string }> = [];

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (typeof init?.body === 'string') {
        capturedBodies.push(JSON.parse(init.body) as { model?: string });
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  seeds: [
                    {
                      tempId: 's1',
                      text: 'Мгновенный старт без аккаунта',
                      excerpt: 'Бесплатно-то бесплатно, да только кто оплатит TURN?',
                      tier: 'core',
                    },
                    {
                      tempId: 's2',
                      text: 'Оплата нагрузки TURN-серверов',
                      excerpt: 'Бесплатно-то бесплатно, да только кто оплатит TURN?',
                      tier: 'core',
                      isQuestion: true,
                    },
                  ],
                  links: [
                    {
                      fromTempId: 's1',
                      toTempId: 's2',
                      kind: 'tension',
                      operatorLabel: '⚡ да только',
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const result = await sedimentLocalThoughtStream(
      {
        doc,
        rawStream: 'Бесплатно-то бесплатно, да только кто оплатит TURN?',
      },
      {
        enabled: true,
        preset: 'ollama',
        baseUrl: 'http://127.0.0.1:11434',
        model: 'qwen2.5:32b',
        systemOneModel: 'qwen2.5:1.5b',
      },
      mockFetch,
    );

    expect(capturedBodies[0]?.model).toBe('qwen2.5:1.5b');
    expect(result.assistedBy).toBe('system1');
    expect(result.seeds).toHaveLength(2);
    expect(result.links[0]?.kind).toBe('tension');
  });

  it('UI FastCaptureView + NodeInspector: открывает Эфирный осадок, регистрирует Личную поляну и показывает «Исток фразы»', async () => {
    const doc = createEmptyMapDocument('Сессия');
    const editor = createEditorStore(doc);
    const upsertGladeSpy = vi.fn();

    const mockCollab = {
      subscribe: () => () => {},
      getSnapshot: () => ({
        status: 'connected',
        syncedInitialDoc: true,
        localParticipant: { participantId: 'me', name: 'Виктор', color: '#7c3aed' },
        fieldState: {
          phase: 'divergence',
          glades: {},
        },
      }),
      upsertPersonalGlade: upsertGladeSpy,
    } as unknown as CollabSessionPort;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    try {
      await act(async () => {
        root.render(<FastCaptureView editor={editor} collabSession={mockCollab} />);
      });

      const input = container.querySelector('.fast-capture-input') as HTMLInputElement;
      expect(input).toBeTruthy();

      const nativeSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      await act(async () => {
        nativeSetter?.call(
          input,
          'Старт должен быть локальным, но без облака нет синка между устройствами, значит делаем E2EE в Pro. Отдельная мысль про иконки.',
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });

      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });

      // Появился Эфирный осадок потока до укоренения
      const hud = container.querySelector('[data-testid="stream-sediment-hud"]');
      expect(hud).toBeTruthy();

      const commitBtn = container.querySelector(
        '[data-testid="stream-sediment-commit-btn"]',
      ) as HTMLButtonElement;
      expect(commitBtn).toBeTruthy();

      await act(async () => {
        commitBtn.click();
      });

      expect(container.querySelector('[data-testid="stream-sediment-hud"]')).toBeNull();
      expect(upsertGladeSpy).toHaveBeenCalledTimes(1);
      const gladeArg = upsertGladeSpy.mock.calls[0]?.[0] as {
        veiled: boolean;
        memberNodeIds: string[];
      };
      expect(gladeArg.veiled).toBe(true);
      expect(gladeArg.memberNodeIds.length).toBeGreaterThanOrEqual(3);

      // Проверяем блок «Исток фразы» в NodeInspector и кнопку «В заметку»
      const firstCreatedId = gladeArg.memberNodeIds[0]!;
      editor.selectNode(firstCreatedId);
      await act(async () => {
        root.render(
          <NodeInspector
            editor={editor}
            activeTab="content"
            onTabChange={() => {}}
            onClose={() => {}}
          />,
        );
      });

      const originSection = container.querySelector('[data-testid="node-stream-origin-section"]');
      expect(originSection).toBeTruthy();

      const copyBtn = container.querySelector(
        '[data-testid="copy-stream-origin-to-notes-btn"]',
      ) as HTMLButtonElement;
      await act(async () => {
        copyBtn.click();
      });
      expect(editor.store.state.doc.nodes[firstCreatedId]?.attachments.notesHtml).toContain(
        'Исток фразы',
      );
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
