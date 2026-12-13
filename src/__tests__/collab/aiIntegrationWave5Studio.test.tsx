// SPDX-License-Identifier: MIT

import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyMapDocument } from '../../core/model/document';
import {
  registerPlugin,
  resolveActiveEpistemicOptic,
  unregisterPlugin,
} from '../../core/plugins/registry';
import type {
  BranchArtifactSynthesisRequest,
  CoThinkingBeaconRequest,
  CoThinkingDialogueRequest,
  MindMapixPlugin,
} from '../../core/plugins/types';
import { resetAppSettings } from '../../core/store/appSettingsStore';
import {
  closeCoThinkingStudioModal,
  coThinkingStudioStore,
  importStudioPresetBundleJson,
  openCoThinkingStudioModal,
  resetCoThinkingStudioPresets,
  serializeStudioPresetBundleJson,
  upsertCustomArchetypePreset,
  upsertCustomLensPreset,
} from '../../core/store/coThinkingStudioStore';
import { createEditorStore } from '../../core/store/editorStore';
import { invokeLocalCoThinkerField } from '../../plugins/local-cothinker';
import {
  CollabSessionManager,
  closeContextualDialogue,
  compileBranchArtifactToSplitScreen,
  openContextualDialogue,
  p2pCollabPlugin,
  sendContextualDialogueMessage,
} from '../../plugins/p2p-collab';
import {
  CanvasSpatialAiHud,
  SingleNodeSpatialIntentFan,
} from '../../plugins/p2p-collab/ui/SpatialAiIntentBar';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEST_WAVE5_PLUGIN_ID = 'test-wave5-studio-playbook-plugin';

function setInputValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Wave 5 AI Integration: Lens & Archetype Studio, JSON Export/Import & 23rd Playbook Pack Port', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    resetAppSettings();
    resetCoThinkingStudioPresets();
    closeCoThinkingStudioModal();
    closeContextualDialogue();
    registerPlugin(p2pCollabPlugin);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    unregisterPlugin(TEST_WAVE5_PLUGIN_ID);
    resetCoThinkingStudioPresets();
    closeCoThinkingStudioModal();
    closeContextualDialogue();
  });

  it('создаёт кастомную Оптику и Архетип в UI Студии, активирует Оптику на карте и прокидывает customDirectives в веер, Диалог, сборку документа и localhost', async () => {
    const capturedBeacons: CoThinkingBeaconRequest[] = [];
    const capturedDialogues: CoThinkingDialogueRequest[] = [];
    const capturedArtifacts: BranchArtifactSynthesisRequest[] = [];

    const studioTestPlugin: MindMapixPlugin = {
      id: TEST_WAVE5_PLUGIN_ID,
      name: 'Wave 5 Test Provider',
      version: '1.0.0',
      license: 'MIT',
      description: 'Test provider capturing customDirectives',
      coThinkingAgents: [
        {
          id: 'wave5-remote-agent',
          label: 'Wave 5 Remote Agent',
          locality: 'remote',
          supportedArchetypes: [
            'synthesizer',
            'optic-holder',
            'source-scout',
            'horizon-projector',
          ],
          invokeOnField: async (req) => {
            capturedBeacons.push(req);
            const anchorId = req.focusNodeIds[0] ?? req.doc.rootIds[0]!;
            return [
              {
                id: '01JPROWAVE5AUTH00000000001',
                morphology: 'branch-sprout',
                authorId: 'agent-wave5',
                authorName: 'Edge Agent',
                authorKind: 'agent',
                authorArchetype: req.archetype,
                anchorNodeId: anchorId,
                sourceNodeIds: [anchorId],
                title: 'Инвариант отказа из первых принципов',
                rationale: 'Проверено кастомной оптикой и архетипом.',
                createdAt: '2026-12-13T05:00:00.000Z',
              },
            ];
          },
          converseOnField: async (req) => {
            capturedDialogues.push(req);
            const anchorId = req.focusNodeIds[0] ?? req.doc.rootIds[0]!;
            return {
              replyText: `Ответ от ${req.customDirectives?.customArchetypeName ?? req.archetype}`,
              referencedNodeIds: [anchorId],
              crystallizedProposals: [
                {
                  id: '01JPROWAVE5DIAL00000000002',
                  morphology: 'soil-seed',
                  authorId: 'agent-wave5',
                  authorName: 'Edge Agent',
                  authorKind: 'agent',
                  anchorNodeId: anchorId,
                  title: 'Где граница доверия контура?',
                  createdAt: '2026-12-13T05:01:00.000Z',
                },
              ],
            };
          },
        },
      ],
      artifactSynthesizers: [
        {
          id: 'wave5-remote-artifact',
          label: 'Wave 5 Artifact Compiler',
          locality: 'remote',
          synthesizeBranchArtifact: async (req) => {
            capturedArtifacts.push(req);
            return {
              id: '01JPROWAVE5FILE00000000003',
              title: 'ADR: Zero-Trust Контур',
              fileName: 'adr-zero-trust.md',
              markdown: '# ADR: Zero-Trust Контур\n',
              referencedNodeIds: req.focusNodeIds,
            };
          },
        },
      ],
    };
    registerPlugin(studioTestPlugin);

    const initialDoc = createEmptyMapDocument('Распределённое ядро');
    const editor = createEditorStore(initialDoc);
    const rootId = editor.store.state.doc.rootIds[0]!;
    const branchId = editor.addChildNode(rootId, 'organic', {
      text: 'Синхронизация ключей',
      startEdit: false,
    })!;
    editor.selectNode(branchId);
    const collab = new CollabSessionManager({ mapId: initialDoc.id, editor });

    // 1. В состоянии покоя модальное окно Студии занимает 0 px (отсутствует в DOM)
    act(() => {
      root.render(
        <CanvasSpatialAiHud
          doc={editor.store.state.doc}
          editor={editor}
          isDark={false}
        />,
      );
    });
    expect(container.querySelector('[data-testid="lens-archetype-studio-modal"]')).toBeNull();

    // 2. Открываем Студию и создаём кастомную Оптику через UI
    act(() => {
      openCoThinkingStudioModal('lenses');
    });
    expect(container.querySelector('[data-testid="lens-archetype-studio-modal"]')).not.toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="studio-new-lens-btn"]') as HTMLButtonElement).click();
    });
    act(() => {
      setInputValue(
        container.querySelector('[data-testid="studio-lens-name-input"]') as HTMLInputElement,
        'Zero-Trust Периметр',
      );
      setInputValue(
        container.querySelector('[data-testid="studio-lens-short-input"]') as HTMLInputElement,
        'Zero-Trust',
      );
      setInputValue(
        container.querySelector('[data-testid="studio-lens-emoji-input"]') as HTMLInputElement,
        '🔐',
      );
      setInputValue(
        container.querySelector('[data-testid="studio-lens-prompt-input"]') as HTMLTextAreaElement,
        'Проверяй каждую границу доверия, вектор спуфинга и утечки метаданных.',
      );
      setInputValue(
        container.querySelector('[data-testid="studio-lens-starters-input"]') as HTMLTextAreaElement,
        'Какой узел периметра можно подделать без секрета сервера?',
      );
    });
    await act(async () => {
      (container.querySelector('[data-testid="studio-save-lens-btn"]') as HTMLButtonElement).click();
    });

    expect(coThinkingStudioStore.state.lenses).toHaveLength(1);
    const createdLens = coThinkingStudioStore.state.lenses[0]!;
    expect(createdLens.name).toBe('Zero-Trust Периметр');

    // Активируем кастомную оптику на текущей карте прямо из карточки Студии
    await act(async () => {
      (
        container.querySelector(
          `[data-activate-map-lens="${createdLens.id}"]`,
        ) as HTMLButtonElement
      ).click();
    });
    expect(editor.store.state.doc.settings.activeCustomOpticId).toBe(createdLens.id);

    const resolvedOptic = resolveActiveEpistemicOptic(editor.store.state.doc);
    expect(resolvedOptic?.isCustomStudioLens).toBe(true);
    expect(resolvedOptic?.shortLabel).toBe('🔐 Zero-Trust');

    // 3. Переключаемся во вкладку Архетипов и создаём кастомного «Red-Team Аудитора»
    await act(async () => {
      (
        container.querySelector('[data-testid="studio-tab-archetypes"]') as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="studio-new-archetype-btn"]') as HTMLButtonElement
      ).click();
    });
    act(() => {
      setInputValue(
        container.querySelector('[data-testid="studio-arch-name-input"]') as HTMLInputElement,
        'Red-Team Аудитор',
      );
      setInputValue(
        container.querySelector('[data-testid="studio-arch-short-input"]') as HTMLInputElement,
        'Red-Team',
      );
      setInputValue(
        container.querySelector('[data-testid="studio-arch-optic-select"]') as HTMLSelectElement,
        createdLens.id,
      );
      setInputValue(
        container.querySelector('[data-testid="studio-arch-prompt-input"]') as HTMLTextAreaElement,
        'Ищи сценарии компрометации ключей, гонки состояния и отказ каскадов.',
      );
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="studio-save-archetype-btn"]') as HTMLButtonElement
      ).click();
    });

    expect(coThinkingStudioStore.state.archetypes).toHaveLength(1);
    const createdArch = coThinkingStudioStore.state.archetypes[0]!;

    // Приглашаем «Red-Team Аудитора» в Круг в 1 клик из карточки Студии
    await act(async () => {
      (
        container.querySelector(
          `[data-invite-studio-archetype="${createdArch.id}"]`,
        ) as HTMLButtonElement
      ).click();
    });
    expect(collab.store.state.activeAgents).toHaveLength(1);
    expect(collab.store.state.activeAgents[0]?.name).toBe('Red-Team Аудитор');
    expect(collab.store.state.activeAgents[0]?.customArchetypeId).toBe(createdArch.id);

    // 4. Проверяем, что веер узла подхватывает кастомную оптику («Слепое пятно · 🔐 Zero-Trust»)
    act(() => {
      closeCoThinkingStudioModal();
      root.render(
        <div>
          <SingleNodeSpatialIntentFan
            doc={editor.store.state.doc}
            node={editor.store.state.doc.nodes[branchId]!}
            manager={collab}
            onClosePopup={() => {}}
          />
          <CanvasSpatialAiHud
            doc={editor.store.state.doc}
            editor={editor}
            isDark={false}
          />
        </div>,
      );
    });
    const blindspotBtn = container.querySelector(
      '[data-testid="spatial-ai-optic-chip"]',
    ) as HTMLButtonElement;
    expect(blindspotBtn.textContent).toContain('Zero-Trust');

    // Вызываем агента на ветвь -> проверяем передачу customDirectives и сохранение Authority ProID при прививке!
    const proposals = await collab.invokeAgentBeacon({
      agentId: collab.store.state.activeAgents[0]!.agentId,
      focusNodeIds: [branchId],
    });
    expect(capturedBeacons).toHaveLength(1);
    expect(capturedBeacons[0]?.customDirectives).toEqual({
      customOpticId: createdLens.id,
      customOpticName: 'Zero-Trust Периметр',
      customOpticAnglePrompt:
        'Проверяй каждую границу доверия, вектор спуфинга и утечки метаданных.',
      customArchetypeId: createdArch.id,
      customArchetypeName: 'Red-Team Аудитор',
      customArchetypePersonaPrompt:
        'Ищи сценарии компрометации ключей, гонки состояния и отказ каскадов.',
    });
    expect(proposals[0]?.authorName).toBe('Red-Team Аудитор');
    expect(proposals[0]?.id).toBe('01JPROWAVE5AUTH00000000001');

    const grafted = collab.graftFieldProposal('01JPROWAVE5AUTH00000000001');
    expect(grafted?.graftedEntityId).toBe('01JPROWAVE5AUTH00000000001');
    expect(Boolean(editor.store.state.doc.nodes['01JPROWAVE5AUTH00000000001'])).toBe(true);

    // 5. Проверяем шторку «✦ Диалог у ветви»: кастомные starterPrompts и выбор кастомного архетипа
    act(() => {
      openContextualDialogue({
        mapId: editor.store.state.doc.id,
        customArchetypeId: createdArch.id,
      });
      root.render(
        <CanvasSpatialAiHud
          doc={editor.store.state.doc}
          editor={editor}
          isDark={false}
        />,
      );
    });
    expect(container.textContent).toContain(
      'Какой узел периметра можно подделать без секрета сервера?',
    );

    await act(async () => {
      await sendContextualDialogueMessage({
        editor,
        text: 'Проверь обмен ключами комнаты',
      });
    });
    expect(capturedDialogues).toHaveLength(1);
    expect(capturedDialogues[0]?.customDirectives?.customArchetypeName).toBe('Red-Team Аудитор');
    expect(capturedDialogues[0]?.customDirectives?.customOpticName).toBe('Zero-Trust Периметр');

    // 6. Проверяем передачу customDirectives в 22-й порт сборки документа (`Branch -> Document`)
    const compiledOutcome = await compileBranchArtifactToSplitScreen({
      editor,
      mode: 'ai',
      focusNodeIdsOverride: [branchId],
      formatOverride: 'adr-decision',
    });
    expect(capturedArtifacts).toHaveLength(1);
    expect(capturedArtifacts[0]?.customDirectives?.customOpticName).toBe('Zero-Trust Периметр');
    expect(compiledOutcome?.assetId).toBe('01JPROWAVE5FILE00000000003');

    // 7. Проверяем инъекцию customDirectives в локальный петлевой контур `localhost` (`local-cothinker`)
    let sentLocalSystemPrompt = '';
    await invokeLocalCoThinkerField(
      {
        doc: editor.store.state.doc,
        archetype: 'optic-holder',
        opticId: createdLens.id,
        focusNodeIds: [branchId],
        fieldPhase: 'convergence',
        intent: 'optic-challenge',
        customDirectives: capturedBeacons[0]!.customDirectives,
      },
      {
        enabled: true,
        preset: 'ollama',
        baseUrl: 'http://127.0.0.1:11434',
        model: 'qwen2.5:7b',
      },
      async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          messages?: Array<{ content?: string }>;
        };
        sentLocalSystemPrompt = body.messages?.[0]?.content ?? '';
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    proposals: [{ title: 'Локальный аудит периметра', morphology: 'soil-seed' }],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    );
    expect(sentLocalSystemPrompt).toContain('Red-Team Аудитор');
    expect(sentLocalSystemPrompt).toContain('Zero-Trust Периметр');
  });

  it('экспортирует и импортирует JSON-пакеты пресетов (merge / replace), валидирует схему и устанавливает 23-й порт CoThinkingPlaybookPackContribution, соблюдая Air-Gapped замок', async () => {
    const playbookPlugin: MindMapixPlugin = {
      id: TEST_WAVE5_PLUGIN_ID,
      name: 'Playbook Library Plugin',
      version: '1.0.0',
      license: 'MIT',
      description: 'Provides curated playbook pack via 23rd port',
      coThinkingPlaybooks: [
        {
          id: 'pack-systems-thinking',
          title: 'Системная динамика и Петли обратной связи',
          subtitle: 'Потоки, накопители, задержки и точки рычага по Донелле Медоуз.',
          categoryLabel: 'Systems',
          lenses: [
            {
              id: 'lens-meadows-leverage',
              name: 'Точки рычага Медоуз',
              shortLabel: 'Рычаги',
              badgeEmoji: '⚙️',
              accentColor: '#10b981',
              anglePrompt:
                'Найди балансирующие и усиливающие петли обратной связи, задержки контура и точку максимального рычага.',
              updatedAt: '2026-12-13T00:00:00.000Z',
            },
          ],
          archetypes: [
            {
              id: 'arch-dynamics-modeler',
              name: 'Модельер петель обратной связи',
              shortLabel: 'Системщик',
              badgeEmoji: '♾️',
              color: '#0ea5e9',
              baseArchetype: 'synthesizer',
              preferredOpticId: 'lens-meadows-leverage',
              personaPrompt:
                'Связывай разрозненные ветви в замкнутые причинно-следственные контуры с указанием знака обратной связи.',
              updatedAt: '2026-12-13T00:00:00.000Z',
            },
          ],
        },
      ],
      coThinkingAgents: [
        {
          id: 'wave5-remote-only-agent',
          label: 'Remote Agent',
          locality: 'remote',
          supportedArchetypes: ['synthesizer', 'optic-holder'],
          invokeOnField: async () => {
            throw new Error('Must never be invoked when map is air-gapped');
          },
        },
      ],
    };
    registerPlugin(playbookPlugin);

    const doc = createEmptyMapDocument('Системный контур');
    const editor = createEditorStore(doc);
    const collab = new CollabSessionManager({ mapId: doc.id, editor });

    // 1. Установка плейбука 23-го порта через UI вкладки «Плейбуки и JSON»
    act(() => {
      openCoThinkingStudioModal('playbooks');
      root.render(
        <CanvasSpatialAiHud
          doc={editor.store.state.doc}
          editor={editor}
          isDark={false}
        />,
      );
    });

    const installBtn = container.querySelector(
      '[data-install-playbook="pack-systems-thinking"]',
    ) as HTMLButtonElement;
    expect(installBtn).not.toBeNull();
    await act(async () => {
      installBtn.click();
    });

    expect(coThinkingStudioStore.state.lenses.map((l) => l.id)).toContain('lens-meadows-leverage');
    expect(coThinkingStudioStore.state.archetypes.map((a) => a.id)).toContain(
      'arch-dynamics-modeler',
    );

    // 2. Экспорт в JSON -> сброс -> импорт в режимах merge и replace
    upsertCustomLensPreset({
      id: 'lens-extra-user',
      name: 'Авторская линза',
      shortLabel: 'Автор',
      accentColor: '#f43f5e',
      anglePrompt: 'Проверяй ясность формулировки для новичка.',
    });
    const exportedJson = serializeStudioPresetBundleJson({
      bundleTitle: 'Командный стандарт R&D',
    });
    const parsedExport = JSON.parse(exportedJson);
    expect(parsedExport.schemaVersion).toBe(1);
    expect(parsedExport.lenses).toHaveLength(2);
    expect(parsedExport.archetypes).toHaveLength(1);

    resetCoThinkingStudioPresets();
    expect(coThinkingStudioStore.state.lenses).toHaveLength(0);

    upsertCustomArchetypePreset({
      id: 'arch-local-temp',
      name: 'Временный локальный архетип',
      shortLabel: 'Темп',
      color: '#64748b',
      baseArchetype: 'source-scout',
      personaPrompt: 'Временная роль.',
    });

    // Режим merge сохраняет существующий arch-local-temp и добавляет пакет
    const merged = importStudioPresetBundleJson(exportedJson, { mode: 'merge' });
    expect(merged.bundleTitle).toBe('Командный стандарт R&D');
    expect(coThinkingStudioStore.state.lenses).toHaveLength(2);
    expect(coThinkingStudioStore.state.archetypes).toHaveLength(2);

    // Режим replace заменяет коллекцию строго содержимым пакета
    importStudioPresetBundleJson(exportedJson, { mode: 'replace' });
    expect(coThinkingStudioStore.state.archetypes).toHaveLength(1);
    expect(coThinkingStudioStore.state.archetypes[0]?.id).toBe('arch-dynamics-modeler');

    // Некорректный JSON или чужая schemaVersion отклоняются без порчи стора
    expect(() => importStudioPresetBundleJson('{"schemaVersion": 99, "lenses": [], "archetypes": []}')).toThrow();
    expect(coThinkingStudioStore.state.lenses).toHaveLength(2);

    // 3. Строгое соблюдение `🔒 Air-Gapped` замка даже при активной кастомной оптике и архетипе
    editor.updateSettings({
      activeCustomOpticId: 'lens-meadows-leverage',
      aiAccessPolicy: 'air-gapped',
    });
    const airGappedRes = await collab.invokeSpatialIntent({
      intent: 'optic-challenge',
      customArchetypeId: 'arch-dynamics-modeler',
    });
    expect(airGappedRes).toEqual([]);
  });
});
