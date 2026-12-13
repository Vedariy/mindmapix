// SPDX-License-Identifier: MIT

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { EditorToolbars } from '../../components/toolbar/EditorToolbars';
import { FastCaptureView } from '../../components/views/FastCaptureView';
import { createEmptyMapDocument } from '../../core/model/document';
import {
  registerPlugin,
  setHorizonSpotlightNodeIds,
  unregisterPlugin,
  useResolvedCanvasAttentionMask,
} from '../../core/plugins/registry';
import type { MindMapixPlugin, ResolvedCanvasAttentionMask } from '../../core/plugins/types';
import { resetAppSettings } from '../../core/store/appSettingsStore';
import { createEditorStore, type EditorController } from '../../core/store/editorStore';
import { registerBuiltinPlugins } from '../../plugins';
import {
  CollabSessionManager,
  type CustomTransportFactory,
} from '../../plugins/p2p-collab/collabSession';
import { p2pCollabPlugin } from '../../plugins/p2p-collab';
import { InMemoryLoopbackHub } from '../../plugins/p2p-collab/p2pTransport';
import { PeerCursorsOverlay } from '../../plugins/p2p-collab/ui/PeerCursorsOverlay';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeLoopbackFactory(hub: InMemoryLoopbackHub): CustomTransportFactory {
  return async ({ localPeerId, creds, handlers }) => {
    return hub.join(creds.roomId, localPeerId, handlers);
  };
}

describe('Co-Thinking Axis Stage 3.2: ⚭ Circle Capsule, Biomorphic Locus, Ghost Proposals UI, Personal Glades & Shared Spotlight', () => {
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
    unregisterPlugin('test-stage32-agent');
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('работает в режиме Кентавр-дуэта (1 Человек + Агент без сети): тихий сигнал в ⚭ Круге, проявление и Прививка Эфирного побега с сохранением id', async () => {
    const testAgentPlugin: MindMapixPlugin = {
      id: 'test-stage32-agent',
      name: 'Stage 3.2 Optic Agent',
      version: '1.0.0',
      license: 'MIT',
      description: 'Тестовый методологический сомыслитель',
      coThinkingAgents: [
        {
          id: 'optic-engine',
          label: 'Методологическая оптика',
          supportedArchetypes: ['optic-holder'],
          invokeOnField: async (req) => [
            {
              id: 'GHOST_SPROUT_PRESERVED_ID_77',
              morphology: 'branch-sprout',
              authorId: 'agent-optic',
              authorName: 'Держатель Оптики',
              authorKind: 'agent',
              authorArchetype: 'optic-holder',
              anchorNodeId: req.focusNodeIds[0],
              title: 'Скрытое системное противоречие',
              rationale: 'Проявилось при проверке слепого пятна',
              createdAt: '2026-12-13T04:30:00.000Z',
            },
          ],
        },
      ],
    };
    registerPlugin(testAgentPlugin);

    const doc = createEmptyMapDocument('Одиночный Кентавр-сад');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const branchId = editor.addChildNode(rootId, 'organic', {
      text: 'Исходный тезис автора',
      startEdit: false,
    })!;
    editor.selectNode(branchId);

    const sessionPort = p2pCollabPlugin.collabProvider!.createSession({
      mapId: doc.id,
      editor,
    });

    await act(async () => {
      root.render(
        <div className="editor-map-pane">
          <EditorToolbars
            editor={editor}
            collabToolbarSlot={sessionPort.renderToolbarControl()}
            inspectorOpen={false}
            outlineOpen={false}
            onToggleInspector={() => {}}
            onToggleOutline={() => {}}
            onStartPresentation={() => {}}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {}}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {}}
            onExportSvg={() => {}}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
          />
          <MindMapCanvas
            editor={editor}
            collabSession={sessionPort}
            spacePressed={false}
            onOpenInspectorTab={() => {}}
          />
        </div>,
      );
    });

    // 1. В состоянии покоя капсула ⚭ Круг монохромна и сетевая комната не открыта (status === 'idle')
    expect(sessionPort.getSnapshot().status).toBe('idle');
    const orbitCapsule = container.querySelector(
      '[data-testid="topbar-presence-orbit"]',
    ) as HTMLElement;
    expect(orbitCapsule).not.toBeNull();
    const triggerBtn = orbitCapsule.querySelector('.collab-trigger-btn') as HTMLButtonElement;
    expect(triggerBtn.classList.contains('live-active')).toBe(false);

    // 2. Открываем поповер ⚭ Круга и приглашаем Держателя Оптики БЕЗ старта WebRTC-сессии
    await act(async () => {
      triggerBtn.click();
    });
    const inviteArchetypeBtn = container.querySelector(
      'button[data-invite-archetype="optic-holder"]',
    ) as HTMLButtonElement;
    expect(inviteArchetypeBtn).not.toBeNull();
    await act(async () => {
      inviteArchetypeBtn.click();
    });

    expect(sessionPort.getSnapshot().status).toBe('idle');
    expect(triggerBtn.classList.contains('live-active')).toBe(true);
    expect(triggerBtn.textContent).toContain('2');

    // 3. По клику «Позвать на ветвь» вырастает Эфирный побег на холсте (не попадая пока в doc.nodes)
    const invokeBtn = container.querySelector(
      'button[data-invoke-agent-beacon="agent-optic-engine-optic-holder"]',
    ) as HTMLButtonElement;
    expect(invokeBtn).not.toBeNull();
    await act(async () => {
      invokeBtn.click();
    });

    expect(editor.store.state.doc.nodes.GHOST_SPROUT_PRESERVED_ID_77).toBeUndefined();
    const ghostCard = container.querySelector(
      '[data-ghost-proposal-id="GHOST_SPROUT_PRESERVED_ID_77"]',
    ) as HTMLElement;
    expect(ghostCard).not.toBeNull();
    expect(ghostCard.textContent).toContain('Скрытое системное противоречие');

    // 4. Клик «Привить» переносит Эфирный побег в doc.nodes СТРОГО с тем же самым id
    const graftBtn = ghostCard.querySelector(
      'button[data-proposal-action="graft"]',
    ) as HTMLButtonElement;
    await act(async () => {
      graftBtn.click();
    });

    expect(
      container.querySelector('[data-ghost-proposal-id="GHOST_SPROUT_PRESERVED_ID_77"]'),
    ).toBeNull();
    const grafted = editor.store.state.doc.nodes.GHOST_SPROUT_PRESERVED_ID_77;
    expect(grafted).toBeDefined();
    expect(grafted?.parentId).toBe(branchId);
    expect(grafted?.text).toBe('Скрытое системное противоречие');

    sessionPort.stopSession();
  });

  it('заменяет мелькающие курсоры на Биоморфный локус по умолчанию, транслирует Маяк внимания и поддерживает человеческие Эфирные побеги', async () => {
    const hub = new InMemoryLoopbackHub();
    const factory = makeLoopbackFactory(hub);

    const hostDoc = createEmptyMapDocument('Спокойное соприсутствие');
    const hostEditor = createEditorStore(hostDoc);
    const rootId = hostDoc.rootIds[0]!;
    const branchA = hostEditor.addChildNode(rootId, 'organic', {
      text: 'Ветвь архитектуры',
      startEdit: false,
    })!;

    const hostCollab = new CollabSessionManager({
      mapId: `${hostDoc.id}-host`,
      editor: hostEditor,
      transportFactory: factory,
    });
    hostCollab.updateLocalProfile({ userId: 'u-viktor', name: 'Виктор', color: '#0284c7' });
    const creds = await hostCollab.startSession({ hasLocalMap: true, role: 'owner' });

    const guestEditor = createEditorStore(createEmptyMapDocument('Ожидание…'));
    const guestCollab = new CollabSessionManager({
      mapId: `${hostDoc.id}-guest`,
      editor: guestEditor,
      transportFactory: factory,
    });
    guestCollab.updateLocalProfile({ userId: 'u-anna', name: 'Анна', color: '#db2777' });
    await guestCollab.startSession({ creds, hasLocalMap: false, role: 'editor' });

    // Анна выделяет и редактирует ветку + двигает мышь
    guestEditor.selectNode(branchA);
    guestEditor.startEditing(branchA);
    guestCollab.publishLocalAwareness({ cursorWorld: { x: 220, y: 40 } });

    const HostOverlayProbe: React.FC = () => {
      const doc = hostEditor.store.state.doc;
      return <PeerCursorsOverlay collab={hostCollab} doc={doc} />;
    };

    await act(async () => {
      root.render(<HostOverlayProbe />);
    });

    // 1. По умолчанию ('biomorphic-locus') НЕТ летающих стрелок .peer-remote-cursor и кричащих плашек .peer-editing-pill
    expect(container.querySelector('.peer-remote-cursor')).toBeNull();
    expect(container.querySelector('.peer-editing-pill')).toBeNull();

    // Вместо них горит спокойный биоморфный локус ветви + защитная мембрана + мини-орбита Анны
    expect(container.querySelector(`[data-locus-node-id="${branchA}"]`)).not.toBeNull();
    expect(container.querySelector('.peer-editing-membrane')).not.toBeNull();
    expect(container.querySelector('[data-orbit-subject-id="u-anna"]')).not.toBeNull();

    // 2. Анна посылает осознанный жест «Маяк внимания» -> на холсте Виктора расходится волна Маяка
    await act(async () => {
      guestCollab.emitAttentionBeacon({ nodeId: branchA });
      root.render(<HostOverlayProbe />);
    });
    const beaconEl = container.querySelector('[data-beacon-user-id="u-anna"]');
    expect(beaconEl).not.toBeNull();
    expect(beaconEl?.textContent).toContain('Анна');

    // 3. Анна бережно предлагает Эфирный побег в ветку Виктора -> Виктор высаживает его семенем в почву
    let humanProposalId = '';
    await act(async () => {
      const prop = guestCollab.proposeHumanGhostSprout({
        anchorNodeId: branchA,
        title: 'Добавить резервный канал репликации',
      });
      humanProposalId = prop!.id;
      root.render(<HostOverlayProbe />);
    });

    const proposalCard = container.querySelector(
      `[data-ghost-proposal-id="${humanProposalId}"]`,
    ) as HTMLElement;
    expect(proposalCard).not.toBeNull();
    const plantSeedBtn = proposalCard.querySelector(
      'button[data-proposal-action="plant-seed"]',
    ) as HTMLButtonElement;
    await act(async () => {
      plantSeedBtn.click();
    });

    const plantedSeed = guestEditor.store.state.doc.nodes[humanProposalId];
    expect(plantedSeed).toBeDefined();
    expect(plantedSeed?.parentId).toBeNull();
    expect(plantedSeed?.presentation).toBe('sticky-note');

    // 4. Opt-in включение живых курсоров проявляет стрелку .peer-remote-cursor
    await act(async () => {
      hostCollab.setPresenceDisplayMode('live-cursors');
      root.render(<HostOverlayProbe />);
    });
    expect(container.querySelector('.peer-remote-cursor')).not.toBeNull();

    hostCollab.stopSession();
    guestCollab.stopSession();
  });

  it('разводит посев FastCapture по орбитальным Личным полянам под мягкой завесой, снимает завесу на Схождении и поддерживает семантический Со-фокус Spotlight без рывка камеры', async () => {
    const hub = new InMemoryLoopbackHub();
    const factory = makeLoopbackFactory(hub);

    const hostDoc = createEmptyMapDocument('Поляны и Со-фокус');
    const hostEditor = createEditorStore(hostDoc);
    const rootId = hostDoc.rootIds[0]!;
    const deepBranchId = hostEditor.addChildNode(rootId, 'organic', {
      text: 'Сложный узел доклада',
      startEdit: false,
    })!;
    const sideBranchId = hostEditor.addChildNode(rootId, 'organic', {
      text: 'Периферийная ветвь',
      startEdit: false,
    })!;

    const hostCollab = new CollabSessionManager({
      mapId: `${hostDoc.id}-host`,
      editor: hostEditor,
      transportFactory: factory,
    });
    hostCollab.updateLocalProfile({ userId: 'u-viktor', name: 'Виктор', color: '#0284c7' });
    const creds = await hostCollab.startSession({ hasLocalMap: true, role: 'owner' });

    const guestEditor = createEditorStore(createEmptyMapDocument('Ожидание…'));
    const guestCollab = new CollabSessionManager({
      mapId: `${hostDoc.id}-guest`,
      editor: guestEditor,
      transportFactory: factory,
    });
    guestCollab.updateLocalProfile({ userId: 'u-anna', name: 'Анна', color: '#db2777' });
    await guestCollab.startSession({ creds, hasLocalMap: false, role: 'editor' });

    // 1. Включаем фазу Расхождения (Поляны под завесой) и оба участника сеют семена
    hostCollab.setFieldPhase('divergence', 720);
    const viktorSeedId = hostCollab.plantSeedInPersonalGlade('Сырая гипотеза Виктора');

    // Анна сеет мысль через FastCaptureView в режиме Потока/Пузырей
    const guestAdapter = {
      subscribe: (cb: () => void) => guestCollab.store.subscribe(cb),
      getSnapshot: () => ({
        status: guestCollab.store.state.status,
        syncedInitialDoc: guestCollab.store.state.syncedInitialDoc,
        localParticipant: {
          participantId: 'u-anna',
          name: 'Анна',
          color: '#db2777',
        },
        fieldState: guestCollab.store.state.fieldState,
      }),
      hasInviteInLocationHash: () => false,
      joinFromLocationHash: async () => false,
      stopSession: () => guestCollab.stopSession(),
      isNodeBusyByRemotePeer: () => false,
      onManualViewportInteraction: () => {},
      publishAwareness: () => {},
      renderToolbarControl: () => null,
      renderCanvasOverlay: () => null,
      renderGuestHandshakeScreen: () => null,
      upsertPersonalGlade: (g: Parameters<typeof guestCollab.upsertPersonalGlade>[0]) =>
        guestCollab.upsertPersonalGlade(g),
    };

    let latestGuestMask: ResolvedCanvasAttentionMask | null = null;
    const readGuestMask = (): ResolvedCanvasAttentionMask | null => latestGuestMask;
    const GuestProbe: React.FC<{ ctrl: EditorController }> = ({ ctrl }) => {
      const doc = ctrl.store.state.doc;
      latestGuestMask = useResolvedCanvasAttentionMask({
        doc,
        selectedNodeIds: [],
        viewMode: 'organic',
      });
      return (
        <div>
          <FastCaptureView editor={ctrl} collabSession={guestAdapter} />
          <PeerCursorsOverlay collab={guestCollab} doc={doc} />
        </div>
      );
    };

    await act(async () => {
      root.render(<GuestProbe ctrl={guestEditor} />);
    });

    const captureInput = container.querySelector('.fast-capture-input') as HTMLInputElement;
    expect(captureInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(captureInput, 'Секторная идея Анны');
      captureInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      captureInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });

    const annaGlade = guestCollab.store.state.fieldState.glades['u-anna'];
    expect(annaGlade).toBeDefined();
    expect(annaGlade!.veiled).toBe(true);
    const annaSeedId = annaGlade!.memberNodeIds[0]!;

    // Поляны Виктора и Анны разведены по разным орбитальным секторам без столкновения в (0, 0)
    const viktorNode = guestEditor.store.state.doc.nodes[viktorSeedId]!;
    const annaNode = guestEditor.store.state.doc.nodes[annaSeedId]!;
    const interGladeDist = Math.hypot(
      viktorNode.geometry.x - annaNode.geometry.x,
      viktorNode.geometry.y - annaNode.geometry.y,
    );
    expect(interGladeDist).toBeGreaterThan(700);

    // Пока поляна Виктора под завесой, на экране Анны семя Виктора приглушено до 0.04, а своё семя Анны — 1.0!
    await act(async () => {
      root.render(<GuestProbe ctrl={guestEditor} />);
    });
    expect(latestGuestMask).not.toBeNull();
    expect(latestGuestMask!.getNodeOpacity(viktorSeedId)).toBeCloseTo(0.04, 3);
    expect(latestGuestMask!.getNodeOpacity(annaSeedId)).toBe(1);
    expect(
      container.querySelector('.personal-glade-veil-silhouette[data-glade-owner="u-viktor"]'),
    ).not.toBeNull();

    // 2. Переход в «Общий круг (Схождение)» автоматически снимает завесы — все семена проявляются на 100%!
    await act(async () => {
      hostCollab.setFieldPhase('convergence', null);
      root.render(<GuestProbe ctrl={guestEditor} />);
    });
    expect(guestCollab.store.state.fieldState.glades['u-viktor']?.veiled).toBe(false);
    expect(latestGuestMask).toBeNull();

    // 3. Добровольный семантический Со-фокус Spotlight: Виктор зовёт в луч на deepBranchId, у Анны камера остаётся на её собственном масштабе!
    guestEditor.setViewport({ x: -315, y: 120, zoom: 0.78 });
    await act(async () => {
      hostCollab.setLocalSharedSpotlight([deepBranchId]);
      root.render(<GuestProbe ctrl={guestEditor} />);
    });

    const inviteBanner = container.querySelector(
      '[data-testid="shared-spotlight-invite-banner"]',
    ) as HTMLElement;
    expect(inviteBanner).not.toBeNull();
    expect(inviteBanner.textContent).toContain('Виктор');

    await act(async () => {
      (inviteBanner.querySelector('button') as HTMLButtonElement).click();
      root.render(<GuestProbe ctrl={guestEditor} />);
    });

    // Камера Анны НЕ дёрнулась, а графовый луч высветил ветку доклада (1.0) и приглушил периферию (0.22)!
    expect(guestEditor.store.state.doc.viewport).toEqual({ x: -315, y: 120, zoom: 0.78 });
    const sharedMask = readGuestMask();
    expect(sharedMask?.profileId).toBe('cothinking-shared-spotlight');
    expect(sharedMask?.getNodeOpacity(deepBranchId)).toBe(1);
    expect(sharedMask?.getNodeOpacity(sideBranchId)).toBeCloseTo(0.22, 3);

    hostCollab.stopSession();
    guestCollab.stopSession();
  });
});
