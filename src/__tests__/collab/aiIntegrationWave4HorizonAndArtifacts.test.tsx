// SPDX-License-Identifier: MIT

import React, { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HorizonSurfaceSheet } from '../../components/horizon/HorizonSurfaceSheet';
import { FilePreviewSplitPane } from '../../components/viewer/FilePreviewSplitPane';
import { createEmptyMapDocument } from '../../core/model/document';
import {
  buildDeterministicWeIntentionCandidates,
  compileSubtreeDeterministicMarkdown,
} from '../../core/model/horizon';
import type { AttachedFile } from '../../core/model/types';
import {
  registerPlugin,
  resolveAllowedArtifactSynthesizers,
  resolveAllowedHorizonProjectors,
  unregisterPlugin,
} from '../../core/plugins/registry';
import type {
  BranchArtifactSynthesisRequest,
  MindMapixPlugin,
} from '../../core/plugins/types';
import { resetAppSettings } from '../../core/store/appSettingsStore';
import { clearDocumentTextCacheForMap } from '../../core/store/documentTextCache';
import { createEditorStore } from '../../core/store/editorStore';
import { createDefaultWorkspace, getCachedAssetBytes } from '../../io/storage/mapRepository';
import { fileViewersPlugin } from '../../plugins/file-viewers';
import {
  CollabSessionManager,
  closeBranchArtifactComposer,
  p2pCollabPlugin,
} from '../../plugins/p2p-collab';
import {
  CanvasSpatialAiHud,
  SingleNodeSpatialIntentFan,
} from '../../plugins/p2p-collab/ui/SpatialAiIntentBar';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEST_WAVE4_REMOTE_PLUGIN_ID = 'test-wave4-remote-horizon-artifact';
const TEST_WAVE4_LOCAL_PLUGIN_ID = 'test-wave4-local-horizon-artifact';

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

describe('Wave 4 AI Integration: Horizon We-Intention Crystallization & Branch -> Document Artifact Synthesis', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    resetAppSettings();
    closeBranchArtifactComposer();
    registerPlugin(fileViewersPlugin);
    registerPlugin(p2pCollabPlugin);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    closeBranchArtifactComposer();
    unregisterPlugin(TEST_WAVE4_REMOTE_PLUGIN_ID);
    unregisterPlugin(TEST_WAVE4_LOCAL_PLUGIN_ID);
    unregisterPlugin(p2pCollabPlugin.id);
    unregisterPlugin(fileViewersPlugin.id);
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('детерминированно собирает ADR / RFC / План действий из ветви со связями и заметками за 0 токенов и синтезирует кандидатов Мы-Намерения', () => {
    const editor = createEditorStore(createEmptyMapDocument('Суверенная платформа'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    editor.setMapIntention('Создать спокойную среду совместного мышления');
    editor.upsertHorizonFacet({
      participantId: 'u-viktor',
      participantName: 'Виктор',
      participantKind: 'human',
      color: '#0284c7',
      lensNote: 'Локальная криптография без облачной привязки',
    });
    editor.upsertHorizonFacet({
      participantId: 'u-anna',
      participantName: 'Анна',
      participantKind: 'human',
      color: '#10b981',
      lensNote: 'Бережный онбординг без визуального шума',
    });

    const archBranch = editor.addChildNode(rootId, 'organic', {
      text: 'Слой синхронизации',
      notesHtml: '<p>Хранить ключи строго на клиенте.</p>',
      startEdit: false,
    })!;
    const stepA = editor.addChildNode(archBranch, 'organic', {
      text: 'Шифрование AES-256-GCM',
      startEdit: false,
    })!;
    const uxBranch = editor.addChildNode(rootId, 'organic', {
      text: 'Спокойный интерфейс',
      startEdit: false,
    })!;
    editor.addRelationship(stepA, uxBranch, 'Не блокирует кадр рендера');

    const adrCompiled = compileSubtreeDeterministicMarkdown({
      doc: editor.store.state.doc,
      focusNodeIds: [archBranch],
      format: 'adr-decision',
      customInstruction: 'Для ревью безопасности',
    });
    expect(adrCompiled.fileName).toBe('ADR_Слой_синхронизации.md');
    expect(adrCompiled.markdown).toContain('# ADR: Слой синхронизации');
    expect(adrCompiled.markdown).toContain('**Виктор:** Локальная криптография');
    expect(adrCompiled.markdown).toContain('Хранить ключи строго на клиенте.');
    expect(adrCompiled.markdown).toContain(
      '**Шифрование AES-256-GCM** → **Спокойный интерфейс** — *Не блокирует кадр рендера*',
    );

    const planCompiled = compileSubtreeDeterministicMarkdown({
      doc: editor.store.state.doc,
      focusNodeIds: [archBranch],
      format: 'action-plan',
    });
    expect(planCompiled.markdown).toContain('- [ ] **Шифрование AES-256-GCM**');

    const candidates = buildDeterministicWeIntentionCandidates(editor.store.state.doc);
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    expect(candidates[0]!.intention).toContain('Локальная криптография');
  });

  it('кристаллизует Мы-Намерение в HorizonSurfaceSheet из личных граней участников без авто-перезаписи до подтверждения и соблюдает aiAccessPolicy', async () => {
    const editor = createEditorStore(createEmptyMapDocument('Кооперативный сад'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const branchId = editor.addChildNode(rootId, 'organic', {
      text: 'Децентрализованная память',
      startEdit: false,
    })!;
    editor.setMapIntention('Черновой вектор автора');
    editor.upsertHorizonFacet({
      participantId: 'p-1',
      participantName: 'Виктор',
      participantKind: 'human',
      color: '#38bdf8',
      lensNote: 'Криптографическая верификация',
    });
    editor.upsertHorizonFacet({
      participantId: 'p-2',
      participantName: 'Анна',
      participantKind: 'human',
      color: '#a78bfa',
      lensNote: 'Органическая метафора сада',
    });

    let remoteCrystallizeCalls = 0;
    const remotePlugin: MindMapixPlugin = {
      id: TEST_WAVE4_REMOTE_PLUGIN_ID,
      name: 'Test Wave 4 Remote Horizon',
      version: '0.1.0',
      license: 'MIT',
      description: 'Remote horizon crystallizer mock',
      horizonProjectors: [
        {
          id: 'remote-horizon-crystallizer',
          label: 'Remote Horizon Projector',
          locality: 'remote',
          isConfigured: () => true,
          projectKnowledgeToContext: async () => [],
          crystallizeWeIntention: async ({ facets }) => {
            remoteCrystallizeCalls += 1;
            return [
              {
                id: 'pro-minted-intention-1',
                intention: `Соединить (${(facets ?? []).map((f) => f.participantName).join(' + ')}) в живом крипто-саду`,
                rationale: 'Синтез двух личных граней и ветви памяти',
                sourceNodeIds: [branchId],
              },
            ];
          },
        },
      ],
    };
    registerPlugin(remotePlugin);

    const defaultWs = createDefaultWorkspace();
    await act(async () => {
      root.render(
        <HorizonSurfaceSheet
          editor={editor}
          workspaces={[defaultWs]}
          currentWorkspaceId={defaultWs.id}
          pickingRootNodes={false}
          pickedNodeIds={[]}
          onTogglePickingRootNodes={() => {}}
          onChangePickedNodeIds={() => {}}
          onSproutPossibility={() => {}}
          onOpenSpawnedMap={() => {}}
          onClose={() => {}}
        />,
      );
    });

    const crystallizeBtn = container.querySelector(
      '[data-testid="horizon-crystallize-intention-btn"]',
    ) as HTMLButtonElement;
    expect(crystallizeBtn).not.toBeNull();

    await act(async () => {
      crystallizeBtn.click();
    });
    expect(remoteCrystallizeCalls).toBe(1);

    // КРИТИЧЕСКИЙ ИНВАРИАНТ: исходное намерение автора НЕ перезаписано до явного клика «Принять»!
    expect(editor.store.state.doc.meta.horizon?.intention).toBe('Черновой вектор автора');
    expect(
      container.querySelector('[data-testid="horizon-intention-candidates"]'),
    ).not.toBeNull();

    const acceptBtn = container.querySelector(
      '[data-testid="horizon-accept-intention-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      acceptBtn.click();
    });

    expect(editor.store.state.doc.meta.horizon?.intention).toBe(
      'Соединить (Виктор + Анна) в живом крипто-саду',
    );

    // Откат одним шагом Undo возвращает прежнюю формулировку автора
    await act(async () => {
      editor.undo();
    });
    expect(editor.store.state.doc.meta.horizon?.intention).toBe('Черновой вектор автора');

    // Политика приватности: local-only и air-gapped отсекают remote-проектор
    await act(async () => {
      editor.updateSettings({ aiAccessPolicy: 'local-only' });
    });
    expect(resolveAllowedHorizonProjectors(editor.store.state.doc)).toEqual([]);
    expect(
      container.querySelector('[data-testid="horizon-crystallize-intention-btn"]'),
    ).toBeNull();
  });

  it('собирает ветвь в чистовой Markdown-документ (Branch -> Document) с сохранением ID артефакта и открывает в Split-Screen (включая офлайн Air-Gapped режим)', async () => {
    const capturedArtifactRequests: BranchArtifactSynthesisRequest[] = [];

    registerPlugin({
      id: TEST_WAVE4_LOCAL_PLUGIN_ID,
      name: 'Test Wave 4 Artifact Synthesizer',
      version: '0.1.0',
      license: 'MIT',
      description: 'Artifact synthesizer mock',
      coThinkingAgents: [
        {
          id: 'wave4-dummy-cothinker',
          label: 'Wave 4 CoThinker',
          locality: 'loopback',
          supportedArchetypes: ['synthesizer'],
          isConfigured: () => true,
          invokeOnField: async () => [],
        },
      ],
      artifactSynthesizers: [
        {
          id: 'wave4-artifact-synth',
          label: 'Wave 4 Artifact Compiler',
          locality: 'loopback',
          isConfigured: () => true,
          synthesizeBranchArtifact: async (req) => {
            capturedArtifactRequests.push(req);
            return {
              id: 'pro-minted-artifact-adr-777',
              title: 'ADR: Архитектура нулевого хранения',
              fileName: 'ADR_Zero_Retention.md',
              markdown:
                '# ADR: Архитектура нулевого хранения\n\n## Принятое решение\n\nОбрабатывать топологию строго в RAM без записи на диск.\n',
              referencedNodeIds: req.focusNodeIds,
            };
          },
        },
      ],
    });

    const editor = createEditorStore(createEmptyMapDocument('Инженерный контур'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const targetBranchId = editor.addChildNode(rootId, 'organic', {
      text: 'Zero-Data-Retention шлюз',
      notesHtml: '<p>Никаких логов полезной нагрузки.</p>',
      startEdit: false,
    })!;
    const manager = new CollabSessionManager({ mapId: editor.store.state.doc.id, editor });

    let openedSplitFiles: AttachedFile[] | null = null;
    let openedSplitIndex = -1;

    const TestWorkspaceHarness = () => {
      const liveDoc = React.useSyncExternalStore(
        (cb) => editor.store.subscribe(cb),
        () => editor.store.state.doc,
      );
      const [previewReq, setPreviewReq] = React.useState<{
        files: AttachedFile[];
        activeIndex: number;
      } | null>(null);

      return (
        <div>
          <SingleNodeSpatialIntentFan
            doc={liveDoc}
            node={liveDoc.nodes[targetBranchId]!}
            manager={manager}
            onClosePopup={() => {}}
          />
          <CanvasSpatialAiHud
            doc={liveDoc}
            editor={editor}
            isDark={false}
            onOpenAttachedFiles={(files, activeIndex) => {
              openedSplitFiles = files;
              openedSplitIndex = activeIndex;
              setPreviewReq({ files, activeIndex });
            }}
          />
          {previewReq && (
            <FilePreviewSplitPane
              docId={liveDoc.id}
              request={previewReq}
              isDark={false}
              widthPercent={46}
              onSelectIndex={() => {}}
              onClose={() => setPreviewReq(null)}
              editor={editor}
            />
          )}
        </div>
      );
    };

    await act(async () => {
      root.render(<TestWorkspaceHarness />);
    });

    // 1. Кликаем «📄 В документ» в пространственном веере ветви
    const artifactChip = container.querySelector(
      '[data-testid="spatial-ai-artifact-chip"]',
    ) as HTMLButtonElement;
    expect(artifactChip).not.toBeNull();
    await act(async () => {
      artifactChip.click();
    });

    const modal = container.querySelector('[data-testid="branch-artifact-composer-modal"]');
    expect(modal).not.toBeNull();

    // 2. Выбираем формат ADR + инструкцию и запускаем «Собрать с AI → Split»
    const adrFormatBtn = container.querySelector(
      '[data-testid="artifact-format-adr-decision"]',
    ) as HTMLButtonElement;
    const instructionInput = container.querySelector(
      '[data-testid="branch-artifact-instruction-input"]',
    ) as HTMLInputElement;
    await act(async () => {
      adrFormatBtn.click();
      setInputValue(instructionInput, 'Акцент на RAM-изоляции');
    });

    const aiCompileBtn = container.querySelector(
      '[data-testid="branch-artifact-ai-btn"]',
    ) as HTMLButtonElement;
    expect(aiCompileBtn).not.toBeNull();
    await act(async () => {
      aiCompileBtn.click();
    });

    expect(capturedArtifactRequests).toHaveLength(1);
    expect(capturedArtifactRequests[0]!.format).toBe('adr-decision');
    expect(capturedArtifactRequests[0]!.customInstruction).toBe('Акцент на RAM-изоляции');

    // Сгенерированный документ прикреплён к ветви С СОХРАНЕНИЕМ исходного ID ('pro-minted-artifact-adr-777') и открыт в Split-Screen!
    const attachedFiles =
      editor.store.state.doc.nodes[targetBranchId]!.attachments.attachedFiles ?? [];
    expect(attachedFiles).toHaveLength(1);
    expect(attachedFiles[0]!.assetId).toBe('pro-minted-artifact-adr-777');
    expect(attachedFiles[0]!.name).toBe('ADR_Zero_Retention.md');
    expect(
      getCachedAssetBytes(editor.store.state.doc.id, 'pro-minted-artifact-adr-777'),
    ).toBeDefined();
    expect(openedSplitFiles).toHaveLength(1);
    expect(openedSplitIndex).toBe(0);
    expect(container.textContent).toContain('ADR_Zero_Retention.md');
    expect(container.textContent).toContain('Обрабатывать топологию строго в RAM');

    // 3. Включаем 🔒 Air-Gapped -> AI-кнопка исчезает, но структурная сборка за 0 токенов продолжает работать!
    await act(async () => {
      editor.updateSettings({ aiAccessPolicy: 'air-gapped' });
    });
    expect(resolveAllowedArtifactSynthesizers(editor.store.state.doc)).toEqual([]);

    const airGappedChip = container.querySelector(
      '[data-testid="spatial-ai-artifact-chip"]',
    ) as HTMLButtonElement;
    await act(async () => {
      airGappedChip.click();
    });
    expect(container.querySelector('[data-testid="branch-artifact-ai-btn"]')).toBeNull();

    const rfcFormatBtn = container.querySelector(
      '[data-testid="artifact-format-rfc-spec"]',
    ) as HTMLButtonElement;
    const structuralBtn = container.querySelector(
      '[data-testid="branch-artifact-structural-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      rfcFormatBtn.click();
      structuralBtn.click();
    });

    // Ни одного нового AI-вызова не произошло, а структурный RFC прикреплён вторым файлом и открыт в Split-Screen!
    expect(capturedArtifactRequests).toHaveLength(1);
    const updatedFiles =
      editor.store.state.doc.nodes[targetBranchId]!.attachments.attachedFiles ?? [];
    expect(updatedFiles).toHaveLength(2);
    expect(updatedFiles[1]!.name).toContain('RFC_');
    expect(openedSplitIndex).toBe(1);

    clearDocumentTextCacheForMap(editor.store.state.doc.id);
  });
});
