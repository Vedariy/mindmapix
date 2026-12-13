// SPDX-License-Identifier: MIT

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HorizonSurfaceSheet } from '../../components/horizon/HorizonSurfaceSheet';
import { createEmptyMapDocument } from '../../core/model/document';
import { buildRootOriginLink } from '../../core/model/horizon';
import type { FieldGhostProposal } from '../../core/model/types';
import {
  getRegisteredCoThinkingAgents,
  registerPlugin,
  setHorizonSpotlightNodeIds,
  unregisterPlugin,
} from '../../core/plugins/registry';
import type { MindMapixPlugin } from '../../core/plugins/types';
import { resetAppSettings } from '../../core/store/appSettingsStore';
import { createEditorStore } from '../../core/store/editorStore';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { registerBuiltinPlugins } from '../../plugins';
import {
  getValidIntentionAnchorIds,
  setIntentionAnchorNodes,
} from '../../plugins/attention-soundscapes/attentionOptics';
import { exportDocumentToMarkdown } from '../../plugins/markdown-export';
import {
  CollabSessionManager,
  type CustomTransportFactory,
} from '../../plugins/p2p-collab/collabSession';
import { InMemoryLoopbackHub } from '../../plugins/p2p-collab/p2pTransport';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeLoopbackFactory(hub: InMemoryLoopbackHub): CustomTransportFactory {
  return async ({ localPeerId, creds, handlers }) => {
    return hub.join(creds.roomId, localPeerId, handlers);
  };
}

describe('Co-Thinking Axis Stage 3.1: We-Intention Prism, Orbit Resonance, Ghost Proposals & Yjs Isolation', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    registerBuiltinPlugins();
    resetAppSettings();
    setHorizonSpotlightNodeIds(null);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    setHorizonSpotlightNodeIds(null);
    unregisterPlugin('test-cothinking-agent');
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('синхронизирует Призму Мы-Намерения (грани участников), Горизонт, Резонанс орбит и Корни в Yjs без потери параллельных граней', async () => {
    const hub = new InMemoryLoopbackHub();
    const factory = makeLoopbackFactory(hub);

    // Карта-источник для проверки синхронизации rootOrigins
    const sourceDoc = createEmptyMapDocument('Пермакультура');
    const sourceEditor = createEditorStore(sourceDoc);
    const sourceBranchId = sourceEditor.addChildNode(sourceDoc.rootIds[0]!, 'organic', {
      text: 'Симбиоз культур',
      startEdit: false,
    })!;

    const hostDoc = createEmptyMapDocument('Кооперативная среда');
    const hostEditor = createEditorStore(hostDoc);
    const centralId = hostDoc.rootIds[0]!;
    const archBranchId = hostEditor.addChildNode(centralId, 'organic', {
      text: 'Распределённый реестр',
      startEdit: false,
    })!;

    hostEditor.setMapIntention('Спроектировать устойчивую модель кооперации');
    hostEditor.upsertRootOriginLink(
      buildRootOriginLink({
        sourceDoc: sourceEditor.store.state.doc,
        sourceNodeIds: [sourceBranchId],
        contextSurface: 'Экосистема',
      }),
    );
    const possA = hostEditor.addHorizonPossibility({
      contextSurface: 'Сообщество',
      title: 'Взаимный обмен урожаем без посредника',
      sourceNodeIds: [archBranchId],
      state: 'focused',
    })!;

    const hostCollab = new CollabSessionManager({
      mapId: `${hostDoc.id}-host`,
      editor: hostEditor,
      transportFactory: factory,
    });
    hostCollab.updateLocalProfile({ userId: 'peer-viktor', name: 'Виктор', color: '#0284c7' });
    const creds = await hostCollab.startSession({ hasLocalMap: true, role: 'owner' });

    const guestEditor = createEditorStore(createEmptyMapDocument('Ожидание…'));
    const guestCollab = new CollabSessionManager({
      mapId: `${hostDoc.id}-guest`,
      editor: guestEditor,
      transportFactory: factory,
    });
    guestCollab.updateLocalProfile({ userId: 'peer-anna', name: 'Анна', color: '#db2777' });
    await guestCollab.startSession({ creds, hasLocalMap: false, role: 'editor' });

    // 1. Гость получил Мы-Намерение, активную Цель Горизонта и Корневую микоризу (rootOrigins)
    expect(guestEditor.store.state.doc.meta.horizon?.intention).toBe(
      'Спроектировать устойчивую модель кооперации',
    );
    expect(guestEditor.store.state.doc.meta.horizon?.focusedPossibilityId).toBe(possA);
    expect(guestEditor.store.state.doc.meta.rootOrigins).toHaveLength(1);
    expect(guestEditor.store.state.doc.meta.rootOrigins?.[0]?.sourceMapTitle).toBe(
      'Пермакультура',
    );

    // 2. Оба участника добавляют свои личные грани Призмы и отмечают Резонанс орбит на карточке Горизонта
    const hostPid = hostCollab.store.state.localProfile.userId;
    const guestPid = guestCollab.store.state.localProfile.userId;

    hostEditor.upsertHorizonFacet({
      participantId: hostPid,
      participantName: 'Виктор',
      color: '#0284c7',
      lensNote: 'Архитектура и открытые протоколы',
    });
    guestEditor.upsertHorizonFacet({
      participantId: guestPid,
      participantName: 'Анна',
      color: '#db2777',
      lensNote: 'Экономика и устойчивость рисков',
    });

    hostEditor.toggleHorizonPossibilityResonance(possA, hostPid);
    guestEditor.toggleHorizonPossibilityResonance(possA, guestPid);

    const syncedFacets = hostEditor.store.state.doc.meta.horizon?.facets ?? [];
    expect(syncedFacets).toHaveLength(2);
    expect(syncedFacets.map((f) => f.lensNote)).toEqual(
      expect.arrayContaining([
        'Архитектура и открытые протоколы',
        'Экономика и устойчивость рисков',
      ]),
    );

    const syncedCardOnGuest = guestEditor.store.state.doc.meta.horizon?.possibilities.find(
      (p) => p.id === possA,
    );
    expect(syncedCardOnGuest?.resonatingParticipantIds).toEqual(
      expect.arrayContaining([hostPid, guestPid]),
    );

    hostCollab.stopSession();
    guestCollab.stopSession();
  });

  it('строго изолирует персональный Якорь внимания (attentionFocus ⌥⇧F) между участниками P2P-сессии', async () => {
    const hub = new InMemoryLoopbackHub();
    const factory = makeLoopbackFactory(hub);

    const hostDoc = createEmptyMapDocument('Изоляция кокона внимания');
    const hostEditor = createEditorStore(hostDoc);
    const rootId = hostDoc.rootIds[0]!;
    const branchHost = hostEditor.addChildNode(rootId, 'organic', {
      text: 'Фокус Виктора',
      startEdit: false,
    })!;
    const branchGuest = hostEditor.addChildNode(rootId, 'organic', {
      text: 'Фокус Анны',
      startEdit: false,
    })!;

    // Хост закрепляет свой личный тактический якорь ДО старта сессии
    setIntentionAnchorNodes(hostEditor, [branchHost]);
    expect(getValidIntentionAnchorIds(hostEditor.store.state.doc)).toEqual([branchHost]);

    const hostCollab = new CollabSessionManager({
      mapId: `${hostDoc.id}-host`,
      editor: hostEditor,
      transportFactory: factory,
    });
    const creds = await hostCollab.startSession({ hasLocalMap: true, role: 'owner' });

    const guestEditor = createEditorStore(createEmptyMapDocument('Ожидание…'));
    const guestCollab = new CollabSessionManager({
      mapId: `${hostDoc.id}-guest`,
      editor: guestEditor,
      transportFactory: factory,
    });
    await guestCollab.startSession({ creds, hasLocalMap: false, role: 'editor' });

    // 1. Личный якорь Хоста не навязывается Гостю при подключении
    expect(getValidIntentionAnchorIds(guestEditor.store.state.doc)).toEqual([]);

    // 2. Гость закрепляет СВОЙ якорь на другой ветке и вносит правку в граф
    setIntentionAnchorNodes(guestEditor, [branchGuest]);
    guestEditor.addChildNode(branchGuest, 'organic', {
      text: 'Подветка Анны',
      startEdit: false,
    });

    // 3. Якорь Хоста остаётся на branchHost, а якорь Гостя — на branchGuest!
    expect(getValidIntentionAnchorIds(hostEditor.store.state.doc)).toEqual([branchHost]);
    expect(getValidIntentionAnchorIds(guestEditor.store.state.doc)).toEqual([branchGuest]);

    // 4. Если Гость удаляет ветку branchHost, устаревший ID автоматически вычищается из якоря Хоста
    guestEditor.deleteNode(branchHost);
    expect(getValidIntentionAnchorIds(hostEditor.store.state.doc)).toEqual([]);
    expect(getValidIntentionAnchorIds(guestEditor.store.state.doc)).toEqual([branchGuest]);

    hostCollab.stopSession();
    guestCollab.stopSession();
  });

  it('регистрирует порт CoThinkingAgentContribution, изолирует Эфирные побеги от экспортов/Undo и сохраняет исходный id при Прививке', async () => {
    const hub = new InMemoryLoopbackHub();
    const factory = makeLoopbackFactory(hub);

    const mockAgentPlugin: MindMapixPlugin = {
      id: 'test-cothinking-agent',
      name: 'Test Co-Thinking Agent',
      version: '1.0.0',
      license: 'MIT',
      description: 'Тестовый провайдер агента со-мышления',
      coThinkingAgents: [
        {
          id: 'triz-optic-agent',
          label: 'Держатель Оптики (ТРИЗ)',
          supportedArchetypes: ['optic-holder', 'synthesizer'],
          invokeOnField: async (req) => [
            {
              id: 'AUTHORITY_MINTED_BRANCH_01',
              morphology: 'branch-sprout',
              authorId: 'agent-triz',
              authorName: 'Оптика ТРИЗ',
              authorKind: 'agent',
              authorArchetype: req.archetype,
              opticId: req.opticId ?? 'triz',
              anchorNodeId: req.focusNodeIds[0],
              title: 'Разделение противоречивых требований во времени',
              rationale: 'Снятие системного противоречия между приватностью и поиском.',
              childSeeds: ['Локальный срез в памяти'],
              createdAt: '2026-12-13T04:00:00.000Z',
            },
          ],
        },
      ],
    };
    registerPlugin(mockAgentPlugin);

    const agents = getRegisteredCoThinkingAgents();
    const trizAgent = agents.find((a) => a.id === 'triz-optic-agent');
    expect(trizAgent).toBeDefined();

    const hostDoc = createEmptyMapDocument('Кентавр-поле');
    const hostEditor = createEditorStore(hostDoc);
    const rootId = hostDoc.rootIds[0]!;
    const leftId = hostEditor.addChildNode(rootId, 'organic', {
      text: 'Сквозное шифрование',
      startEdit: false,
    })!;
    const rightId = hostEditor.addChildNode(rootId, 'organic', {
      text: 'Семантический синтез',
      startEdit: false,
    })!;

    const hostCollab = new CollabSessionManager({
      mapId: `${hostDoc.id}-host`,
      editor: hostEditor,
      transportFactory: factory,
    });

    // Вызываем агента ДО открытия сетевой комнаты (режим 1 Человек + Агент)
    const generated = await trizAgent!.invokeOnField({
      doc: hostEditor.store.state.doc,
      archetype: 'optic-holder',
      opticId: 'triz',
      focusNodeIds: [leftId],
      fieldPhase: 'convergence',
    });
    hostCollab.upsertFieldProposal(generated[0]!);

    const bridgeProposal: FieldGhostProposal = {
      id: 'AUTHORITY_MINTED_BRIDGE_02',
      morphology: 'cross-bridge',
      authorId: 'agent-synth',
      authorName: 'Синтезатор',
      authorKind: 'agent',
      authorArchetype: 'synthesizer',
      authorColor: '#8b5cf6',
      anchorNodeId: leftId,
      secondaryNodeId: rightId,
      title: 'Продуктивное напряжение',
      rationale: 'Требует локального проводника данных',
      createdAt: '2026-12-13T04:01:00.000Z',
    };
    hostCollab.upsertFieldProposal(bridgeProposal);

    // 1. До прививки Эфирные побеги НЕ мутируют doc.nodes/relationships и НЕ попадают в SVG и Markdown экспорт!
    expect(hostEditor.store.state.doc.nodes.AUTHORITY_MINTED_BRANCH_01).toBeUndefined();
    expect(hostEditor.store.state.doc.relationships ?? []).toHaveLength(0);
    const exportedSvgBefore = renderStandaloneSvg(hostEditor.store.state.doc);
    const exportedMdBefore = exportDocumentToMarkdown(hostEditor.store.state.doc);
    expect(exportedSvgBefore).not.toContain('Разделение противоречивых требований');
    expect(exportedMdBefore).not.toContain('Разделение противоречивых требований');

    // 2. Открываем комнату — накопленные офлайн Эфирные побеги и Личные поляны автоматически реплицируются Гостю!
    const creds = await hostCollab.startSession({ hasLocalMap: true, role: 'owner' });
    const guestEditor = createEditorStore(createEmptyMapDocument('Ожидание…'));
    const guestCollab = new CollabSessionManager({
      mapId: `${hostDoc.id}-guest`,
      editor: guestEditor,
      transportFactory: factory,
    });
    await guestCollab.startSession({ creds, hasLocalMap: false, role: 'editor' });

    expect(guestCollab.store.state.proposals.map((p) => p.id)).toEqual([
      'AUTHORITY_MINTED_BRANCH_01',
      'AUTHORITY_MINTED_BRIDGE_02',
    ]);

    // 3. Проверка изоляции Undo: Гость создаёт свою ветку, Хост добавляет и растворяет 3-й побег + включает Личную поляну — Undo Гостя отменяет ТОЛЬКО ветку Гостя!
    const guestOwnBranchId = guestEditor.addChildNode(rightId, 'organic', {
      text: 'Личная гипотеза гостя',
      startEdit: false,
    })!;
    hostCollab.setFieldPhase('divergence', 720);
    hostCollab.upsertPersonalGlade({
      participantId: 'host-p1',
      participantName: 'Виктор',
      color: '#0284c7',
      sectorAngleRad: 0.8,
      veiled: true,
      memberNodeIds: [],
    });
    expect(guestCollab.store.state.fieldState.phase).toBe('divergence');
    expect(guestCollab.store.state.fieldState.glades['host-p1']?.veiled).toBe(true);

    hostCollab.upsertFieldProposal({
      id: 'TEMP_PROPOSAL_03',
      morphology: 'soil-seed',
      authorId: 'host-p1',
      authorName: 'Виктор',
      authorKind: 'human',
      title: 'Временное семя',
      createdAt: '2026-12-13T04:02:00.000Z',
    });
    hostCollab.dissolveFieldProposal('TEMP_PROPOSAL_03');
    expect(guestCollab.store.state.proposals.some((p) => p.id === 'TEMP_PROPOSAL_03')).toBe(false);

    guestEditor.undo();
    expect(guestEditor.store.state.doc.nodes[guestOwnBranchId]).toBeUndefined();
    expect(guestCollab.store.state.proposals).toHaveLength(2);

    // 4. Гость прививает (Graft) оба Эфирных побега -> в doc.nodes и doc.relationships сохраняются ТОЧНО ТЕ ЖЕ ID!
    const branchOutcome = guestCollab.graftFieldProposal('AUTHORITY_MINTED_BRANCH_01');
    expect(branchOutcome).toEqual({
      graftedEntityId: 'AUTHORITY_MINTED_BRANCH_01',
      graftedKind: 'node',
    });

    const bridgeOutcome = guestCollab.graftFieldProposal('AUTHORITY_MINTED_BRIDGE_02');
    expect(bridgeOutcome).toEqual({
      graftedEntityId: 'AUTHORITY_MINTED_BRIDGE_02',
      graftedKind: 'relationship',
    });

    expect(hostCollab.store.state.proposals).toHaveLength(0);
    expect(guestCollab.store.state.proposals).toHaveLength(0);

    const graftedNodeOnHost = hostEditor.store.state.doc.nodes.AUTHORITY_MINTED_BRANCH_01;
    expect(graftedNodeOnHost).toBeDefined();
    expect(graftedNodeOnHost?.id).toBe('AUTHORITY_MINTED_BRANCH_01');
    expect(graftedNodeOnHost?.parentId).toBe(leftId);
    expect(graftedNodeOnHost?.childrenIds).toHaveLength(1);
    expect(graftedNodeOnHost?.attachments.notesHtml).toContain('Снятие системного противоречия');

    const graftedRelOnHost = hostEditor.store.state.doc.relationships?.find(
      (r) => r.id === 'AUTHORITY_MINTED_BRIDGE_02',
    );
    expect(graftedRelOnHost?.sourceNodeId).toBe(leftId);
    expect(graftedRelOnHost?.targetNodeId).toBe(rightId);
    expect(graftedRelOnHost?.label).toBe('Продуктивное напряжение');

    hostCollab.stopSession();
    guestCollab.stopSession();
  });

  it('отображает и редактирует Призму Мы-Намерения и Резонанс орбит в UI HorizonSurfaceSheet', async () => {
    const editor = createEditorStore(createEmptyMapDocument('Групповой Горизонт'));
    const cardId = editor.addHorizonPossibility({
      contextSurface: 'Архитектура',
      title: 'Локально-первичное Кентавр-поле',
    })!;
    editor.upsertHorizonFacet({
      participantId: 'peer-anna',
      participantName: 'Анна',
      color: '#db2777',
      lensNote: 'Пользовательский опыт',
    });

    await act(async () => {
      root.render(
        <HorizonSurfaceSheet
          editor={editor}
          workspaces={[
            {
              id: 'default',
              name: 'Основное',
              color: '#0284c7',
              icon: '🌱',
              createdAt: '2026-12-13T00:00:00.000Z',
              updatedAt: '2026-12-13T00:00:00.000Z',
            },
          ]}
          currentWorkspaceId="default"
          localParticipant={{
            participantId: 'peer-viktor',
            name: 'Виктор',
            color: '#0284c7',
          }}
          circleParticipants={[
            {
              participantId: 'peer-viktor',
              kind: 'human',
              name: 'Виктор',
              color: '#0284c7',
              locusNodeId: null,
              editingNodeId: null,
            },
            {
              participantId: 'peer-anna',
              kind: 'human',
              name: 'Анна',
              color: '#db2777',
              locusNodeId: null,
              editingNodeId: null,
            },
          ]}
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

    // 1. В групповом круге заголовок намерения переключается на «Мы-Намерение (общее ядро поля)» и видна грань Анны
    expect(container.textContent).toContain('Мы-Намерение (общее ядро поля)');
    expect(container.textContent).toContain('Анна:');
    expect(container.textContent).toContain('Пользовательский опыт');

    // 2. Виктор открывает «+ Моя грань» и добавляет свой ракурс
    const addFacetBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('+ Моя грань'),
    );
    expect(addFacetBtn).toBeDefined();
    await act(async () => {
      addFacetBtn!.click();
    });

    const facetInput = container.querySelector(
      'input[aria-label="Личная грань намерения"]',
    ) as HTMLInputElement | null;
    expect(facetInput).not.toBeNull();

    await act(async () => {
      facetInput!.focus();
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(facetInput!, 'Системная топология');
      facetInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      facetInput!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });

    expect(editor.store.state.doc.meta.horizon?.facets).toHaveLength(2);
    expect(container.textContent).toContain('Виктор:');
    expect(container.textContent).toContain('Системная топология');

    // 3. Клик по кнопке «⚭ Созвучно» отмечает орбиту Виктора без числовых баллов
    const resonanceBtn = container.querySelector(
      `button[data-resonance-card-id="${cardId}"]`,
    ) as HTMLButtonElement | null;
    expect(resonanceBtn).not.toBeNull();

    await act(async () => {
      resonanceBtn!.click();
    });

    const updatedCard = editor.store.state.doc.meta.horizon?.possibilities.find(
      (p) => p.id === cardId,
    );
    expect(updatedCard?.resonatingParticipantIds).toEqual(['peer-viktor']);
    expect(
      container.querySelector(`[data-resonance-orbit-id="peer-viktor"]`),
    ).not.toBeNull();
  });
});
