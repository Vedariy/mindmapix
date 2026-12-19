// SPDX-License-Identifier: MIT

import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyMapDocument } from '../../core/model/document';
import {
  registerPlugin,
  resolveActiveEpistemicOptic,
  resolveAllowedCoThinkingProviders,
  unregisterPlugin,
} from '../../core/plugins/registry';
import type {
  CoThinkingBeaconRequest,
  CoThinkingDialogueRequest,
  MindMapixPlugin,
} from '../../core/plugins/types';
import { resetAppSettings, updateAppSettings } from '../../core/store/appSettingsStore';
import { createEditorStore } from '../../core/store/editorStore';
import { aqalMethodologyPlugin } from '../../plugins/aqal-methodology';
import { toggleAqalWorkspaceMode } from '../../plugins/aqal-methodology/aqalModel';
import {
  assertLoopbackHttpUrl,
  converseLocalCoThinkerField,
  discoverLocalLoopbackModels,
  invokeLocalCoThinkerField,
  isLoopbackHttpUrl,
} from '../../plugins/local-cothinker';
import {
  CollabSessionManager,
  clearContextualDialogueThread,
  closeContextualDialogue,
  sendContextualDialogueMessage,
  openContextualDialogue,
} from '../../plugins/p2p-collab';
import { PeerCursorsOverlay } from '../../plugins/p2p-collab/ui/PeerCursorsOverlay';
import { CanvasSpatialAiHud } from '../../plugins/p2p-collab/ui/SpatialAiIntentBar';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEST_LOOPBACK_PLUGIN_ID = 'test-wave1-loopback';
const TEST_REMOTE_PLUGIN_ID = 'test-wave1-remote';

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

describe('Wave 1 AI Integration: Loopback Guard, Map Privacy Policy, Spatial Fan, Edit-before-Graft & Contextual Dialogue', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    resetAppSettings();
    closeContextualDialogue();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    unregisterPlugin(TEST_LOOPBACK_PLUGIN_ID);
    unregisterPlugin(TEST_REMOTE_PLUGIN_ID);
    unregisterPlugin(aqalMethodologyPlugin.id);
    closeContextualDialogue();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('жёстко пропускает только петлевые адреса localhost / 127.0.0.1 / [::1] в OSS local-cothinker', async () => {
    expect(isLoopbackHttpUrl('http://127.0.0.1:11434')).toBe(true);
    expect(isLoopbackHttpUrl('http://localhost:1234')).toBe(true);
    expect(isLoopbackHttpUrl('http://[::1]:11434')).toBe(true);

    expect(isLoopbackHttpUrl('https://api.openai.com/v1')).toBe(false);
    expect(isLoopbackHttpUrl('http://192.168.1.25:11434')).toBe(false);
    expect(isLoopbackHttpUrl('http://10.0.0.8:11434')).toBe(false);
    expect(isLoopbackHttpUrl('http://user:pass@127.0.0.1:11434')).toBe(false);
    expect(isLoopbackHttpUrl('file:///etc/passwd')).toBe(false);
    expect(() => assertLoopbackHttpUrl('https://evil.example.com')).toThrow();

    const baseDoc = createEmptyMapDocument('Локальный тест');
    const rootId = baseDoc.rootIds[0]!;

    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/v1/models')) {
        return new Response(
          JSON.stringify({ data: [{ id: 'qwen2.5:14b' }, { id: 'llama3.2:latest' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  replyText: 'Локальный разбор ветви без выхода в интернет.',
                  referencedNodeIds: [rootId, 'hallucinated-id-999'],
                  proposals: [
                    {
                      morphology: 'branch-sprout',
                      anchorNodeId: 'hallucinated-anchor',
                      sourceNodeIds: [rootId, 'hallucinated-src'],
                      title: 'Локальный побег Ollama',
                      rationale: 'Проверено на 127.0.0.1',
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const models = await discoverLocalLoopbackModels(
      { baseUrl: 'http://127.0.0.1:11434' },
      mockFetch,
    );
    expect(models).toEqual(['qwen2.5:14b', 'llama3.2:latest']);

    const localConfig = {
      enabled: true,
      preset: 'ollama' as const,
      baseUrl: 'http://127.0.0.1:11434',
      model: 'qwen2.5:14b',
    };

    const sprouts = await invokeLocalCoThinkerField(
      {
        doc: baseDoc,
        archetype: 'optic-holder',
        focusNodeIds: [rootId],
        fieldPhase: 'convergence',
        intent: 'unfold',
      },
      localConfig,
      mockFetch,
    );
    expect(sprouts).toHaveLength(1);
    expect(sprouts[0]?.anchorNodeId).toBe(rootId);
    expect(sprouts[0]?.sourceNodeIds).toEqual([rootId]);

    const dialogue = await converseLocalCoThinkerField(
      {
        doc: baseDoc,
        archetype: 'synthesizer',
        focusNodeIds: [rootId],
        messages: [{ role: 'user', content: 'Какие здесь риски?' }],
      },
      localConfig,
      mockFetch,
    );
    expect(dialogue.referencedNodeIds).toEqual([rootId]);
    expect(dialogue.crystallizedProposals).toHaveLength(1);
    expect(dialogue.crystallizedProposals[0]?.title).toBe('Локальный побег Ollama');
  });

  it('строго фильтрует провайдеров по политике приватности карты (enabled / local-only / air-gapped)', async () => {
    let remoteCalls = 0;
    let localCalls = 0;

    const loopbackPlugin: MindMapixPlugin = {
      id: TEST_LOOPBACK_PLUGIN_ID,
      name: 'Test Loopback',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'Test loopback provider',
      coThinkingAgents: [
        {
          id: 'loopback-agent',
          label: 'Loopback Ollama',
          locality: 'loopback',
          isConfigured: () => true,
          supportedArchetypes: ['optic-holder', 'synthesizer'],
          invokeOnField: async (req) => {
            localCalls += 1;
            return [
              {
                id: 'local-prop-1',
                morphology: 'branch-sprout',
                authorId: 'local',
                authorName: 'Local',
                authorKind: 'agent',
                anchorNodeId: req.focusNodeIds[0],
                title: 'Локальный тезис',
                createdAt: new Date().toISOString(),
              },
            ];
          },
        },
      ],
    };

    const remotePlugin: MindMapixPlugin = {
      id: TEST_REMOTE_PLUGIN_ID,
      name: 'Test Remote Provider',
      version: '1.0.0',
      license: 'MIT',
      description: 'Test remote provider',
      coThinkingAgents: [
        {
          id: 'remote-edge-agent',
          label: 'Remote Provider',
          locality: 'remote',
          isConfigured: () => true,
          supportedArchetypes: ['optic-holder', 'synthesizer'],
          invokeOnField: async (req) => {
            remoteCalls += 1;
            return [
              {
                id: 'authority-prop-1',
                morphology: 'branch-sprout',
                authorId: 'edge',
                authorName: 'Edge',
                authorKind: 'agent',
                anchorNodeId: req.focusNodeIds[0],
                title: 'Edge тезис',
                createdAt: new Date().toISOString(),
              },
            ];
          },
        },
      ],
    };

    registerPlugin(loopbackPlugin);
    registerPlugin(remotePlugin);

    const editor = createEditorStore(createEmptyMapDocument('Секретная карта'));
    const collab = new CollabSessionManager({
      mapId: editor.store.state.doc.id,
      editor,
    });

    // 1. По умолчанию ('enabled') приоритет у активного remote-контура
    expect(resolveAllowedCoThinkingProviders(editor.store.state.doc)[0]?.id).toBe(
      'remote-edge-agent',
    );

    // 2. Переключаем карту в 'local-only' -> облачный контур физически отсекается!
    editor.updateSettings({ aiAccessPolicy: 'local-only' });
    const localOnlyAllowed = resolveAllowedCoThinkingProviders(editor.store.state.doc);
    expect(localOnlyAllowed.map((p) => p.id)).toEqual(['loopback-agent']);

    await collab.invokeSpatialIntent({ intent: 'unfold' });
    expect(remoteCalls).toBe(0);
    expect(localCalls).toBe(1);

    updateAppSettings({ aiIncludeDocumentExcerpts: false, aiContextScope: 'focus-subtree' });
    await expect(collab.invokeSpatialIntent({ intent: 'document-verify' })).rejects.toThrow('выдержки документов');
    openContextualDialogue({
      mapId: editor.store.state.doc.id,
      focusNodeIds: ['deleted-node'],
      pinFocus: true,
    });
    expect(await sendContextualDialogueMessage({ editor, text: 'Что на этой ветви?' })).toBeNull();
    expect(localCalls).toBe(1);

    // 3. Переключаем карту в 'air-gapped' -> 0 провайдеров, 0 вызовов!
    editor.updateSettings({ aiAccessPolicy: 'air-gapped' });
    expect(resolveAllowedCoThinkingProviders(editor.store.state.doc)).toHaveLength(0);
    const blocked = await collab.invokeSpatialIntent({ intent: 'unfold' });
    expect(blocked).toHaveLength(0);
    expect(localCalls).toBe(1);
    expect(remoteCalls).toBe(0);
  });

  it('автоматически сцепляет пространственный веер с активной Оптикой (AQAL) и сохраняет ID побега при Edit-before-Graft', async () => {
    const capturedRequests: CoThinkingBeaconRequest[] = [];
    const PRESERVED_AUTHORITY_ID = '01JAUTH999PRESERVEDPROID26';

    registerPlugin(aqalMethodologyPlugin);
    registerPlugin({
      id: TEST_REMOTE_PLUGIN_ID,
      name: 'Test Remote Optic',
      version: '1.0.0',
      license: 'MIT',
      description: 'Test Remote Optic',
      coThinkingAgents: [
        {
          id: 'edge-optic-provider',
          label: 'Edge Optic',
          locality: 'remote',
          supportedArchetypes: ['optic-holder', 'synthesizer'],
          invokeOnField: async (req) => {
            capturedRequests.push(req);
            return [
              {
                id: PRESERVED_AUTHORITY_ID,
                morphology: 'branch-sprout',
                authorId: 'agent-aqal',
                authorName: 'Держатель Оптики (AQAL)',
                authorKind: 'agent',
                anchorNodeId: req.focusNodeIds[0],
                title: 'Исходная формулировка ИИ',
                childSeeds: ['Под-семя А', 'Под-семя Б'],
                createdAt: new Date().toISOString(),
              },
            ];
          },
        },
      ],
    });

    const baseDoc = createEmptyMapDocument('Карта с AQAL');
    const editor = createEditorStore(baseDoc);
    const rootId = baseDoc.rootIds[0]!;
    const branchId = editor.addChildNode(rootId, 'organic', {
      text: 'Архитектура узла',
      startEdit: false,
    })!;
    toggleAqalWorkspaceMode(editor);

    expect(resolveActiveEpistemicOptic(editor.store.state.doc)?.opticId).toBe('aqal');

    updateAppSettings({
      aiContextScope: 'focus-subtree',
      aiResponseLanguage: 'ru',
      aiNodeDensity: 'concise',
    });

    const collab = new CollabSessionManager({
      mapId: baseDoc.id,
      editor,
    });

    await act(async () => {
      await collab.invokeSpatialIntent({
        intent: 'optic-challenge',
        focusNodeIds: [branchId],
      });
    });

    expect(capturedRequests).toHaveLength(1);
    expect(capturedRequests[0]?.opticId).toBe('aqal');
    expect(capturedRequests[0]?.intent).toBe('optic-challenge');
    expect(capturedRequests[0]?.contextPolicy?.scope).toBe('focus-subtree');
    expect(capturedRequests[0]?.stylePolicy?.language).toBe('ru');

    // Проверяем UI Edit-before-Graft на холсте
    await act(async () => {
      root.render(<PeerCursorsOverlay collab={collab} doc={editor.store.state.doc} />);
    });

    const editBtn = container.querySelector(
      '[data-proposal-action="edit"]',
    ) as HTMLButtonElement;
    expect(editBtn).not.toBeNull();
    await act(async () => {
      editBtn.click();
    });

    const input = container.querySelector(
      '[data-testid="ghost-proposal-edit-input"]',
    ) as HTMLInputElement;
    expect(input).not.toBeNull();
    await act(async () => {
      setInputValue(input, 'Авторская уточнённая формулировка');
    });

    // Отключаем второе под-семя
    const checkboxes = container.querySelectorAll(
      '[data-ghost-proposal-id] input[type="checkbox"]',
    );
    expect(checkboxes.length).toBe(2);
    await act(async () => {
      (checkboxes[1] as HTMLInputElement).click();
    });

    const saveBtn = container.querySelector(
      '[data-proposal-action="save-edit"]',
    ) as HTMLButtonElement;
    await act(async () => {
      saveBtn.click();
    });

    expect(collab.store.state.proposals[0]?.id).toBe(PRESERVED_AUTHORITY_ID);
    expect(collab.store.state.proposals[0]?.title).toBe(
      'Авторская уточнённая формулировка',
    );
    expect(collab.store.state.proposals[0]?.childSeeds).toEqual(['Под-семя А']);

    // Прививаем побег и убеждаемся, что исходный Authority ProID перешёл в doc.nodes байт-в-байт!
    await act(async () => {
      collab.graftFieldProposal(PRESERVED_AUTHORITY_ID);
    });
    const graftedNode = editor.store.state.doc.nodes[PRESERVED_AUTHORITY_ID];
    expect(graftedNode).toBeDefined();
    expect(graftedNode?.text).toBe('Авторская уточнённая формулировка');
    expect(graftedNode?.childrenIds).toHaveLength(1);
  });

  it('открывает опциональную шторку «✦ Диалог у ветви», удерживает закреплённый фокус, не засоряет документ перепиской и высаживает тезисы в 1 клик', async () => {
    const DIALOGUE_MINTED_PRO_ID = '01JCHATMINTEDAUTHORITYID26';
    const dialogueCalls: CoThinkingDialogueRequest[] = [];

    registerPlugin({
      id: TEST_REMOTE_PLUGIN_ID,
      name: 'Dialogue Test Provider',
      version: '1.0.0',
      license: 'MIT',
      description: 'Dialogue Test Provider',
      coThinkingAgents: [
        {
          id: 'dialogue-provider',
          label: 'Remote Dialogue Provider',
          locality: 'remote',
          supportedArchetypes: ['optic-holder', 'synthesizer'],
          invokeOnField: async () => [],
          converseOnField: async (req) => {
            dialogueCalls.push(req);
            return {
              replyText: 'Главный риск здесь — потеря идемпотентности при повторной доставке.',
              referencedNodeIds: req.focusNodeIds,
              crystallizedProposals: [
                {
                  id: DIALOGUE_MINTED_PRO_ID,
                  morphology: 'branch-sprout',
                  authorId: 'pro-agent-synthesizer',
                  authorName: 'Синтезатор связей',
                  authorKind: 'agent',
                  anchorNodeId: req.focusNodeIds[0],
                  title: 'Ввести ключ идемпотентности операций',
                  rationale: 'Гарантирует безопасность повторов при разрыве канала',
                  createdAt: new Date().toISOString(),
                },
              ],
            };
          },
        },
      ],
    });

    const doc = createEmptyMapDocument('Протокол доставки');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const nodeAId = editor.addChildNode(rootId, 'organic', {
      text: 'Очередь сообщений',
      startEdit: false,
    })!;
    const nodeBId = editor.addChildNode(rootId, 'organic', {
      text: 'Мониторинг метрик',
      startEdit: false,
    })!;

    new CollabSessionManager({ mapId: doc.id, editor });
    clearContextualDialogueThread(doc.id);

    await act(async () => {
      root.render(
        <CanvasSpatialAiHud doc={editor.store.state.doc} editor={editor} isDark={false} />,
      );
    });

    // В состоянии покоя шторка занимает 0 px (отсутствует в DOM)
    expect(container.querySelector('[data-testid="contextual-dialogue-drawer"]')).toBeNull();

    // Выбираем nodeA и открываем шторку
    await act(async () => {
      editor.selectNode(nodeAId);
      openContextualDialogue({ mapId: doc.id, focusNodeIds: [nodeAId] });
      root.render(
        <CanvasSpatialAiHud doc={editor.store.state.doc} editor={editor} isDark={false} />,
      );
    });

    expect(
      container.querySelector('[data-testid="contextual-dialogue-drawer"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="dialogue-focus-badge"]')?.textContent,
    ).toContain('Очередь сообщений');

    // Закрепляем фокус на nodeA и кликаем другой узел nodeB на холсте -> фокус диалога остаётся на nodeA!
    await act(async () => {
      (
        container.querySelector('[data-testid="dialogue-pin-focus-btn"]') as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      editor.selectNode(nodeBId);
      root.render(
        <CanvasSpatialAiHud doc={editor.store.state.doc} editor={editor} isDark={false} />,
      );
    });
    expect(
      container.querySelector('[data-testid="dialogue-focus-badge"]')?.textContent,
    ).toContain('Очередь сообщений');

    // Отправляем вопрос в личный кокон
    const textarea = container.querySelector(
      '[data-testid="dialogue-input"]',
    ) as HTMLTextAreaElement;
    await act(async () => {
      setInputValue(textarea, 'Где здесь узкое место при обрыве связи?');
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="dialogue-send-btn"]') as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      root.render(
        <CanvasSpatialAiHud doc={editor.store.state.doc} editor={editor} isDark={false} />,
      );
    });

    expect(dialogueCalls).toHaveLength(1);
    expect(dialogueCalls[0]?.focusNodeIds).toEqual([nodeAId]);

    // Сам документ карты НЕ загрязнён перепиской (ни новых узлов, ни pluginData чата до явного клика!)
    expect(Object.keys(editor.store.state.doc.nodes)).toHaveLength(3);
    expect(JSON.stringify(editor.store.state.doc)).not.toContain('потеря идемпотентности');

    // Нажимаем «В заметку» -> выжимка дописывается в заметку закреплённого узла nodeA
    await act(async () => {
      (
        container.querySelector('[data-testid="dialogue-append-note-btn"]') as HTMLButtonElement
      ).click();
    });
    expect(editor.store.state.doc.nodes[nodeAId]?.attachments.notesHtml).toContain(
      'Ввести ключ идемпотентности операций',
    );

    // Нажимаем «Привить» -> тезис входит в doc.nodes под своим неизменным Authority ProID!
    await act(async () => {
      (
        container.querySelector('[data-testid="dialogue-graft-proposal-btn"]') as HTMLButtonElement
      ).click();
    });
    expect(editor.store.state.doc.nodes[DIALOGUE_MINTED_PRO_ID]?.text).toBe(
      'Ввести ключ идемпотентности операций',
    );
    expect(editor.store.state.doc.nodes[DIALOGUE_MINTED_PRO_ID]?.parentId).toBe(nodeAId);
  });
});
