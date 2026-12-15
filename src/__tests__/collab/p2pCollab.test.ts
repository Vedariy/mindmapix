import http from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket as NodeWs } from 'ws';
import {
  CollabSessionManager,
  type CustomTransportFactory,
} from '../../plugins/p2p-collab/collabSession';
import {
  buildCollabHash,
  decryptJsonEnvelope,
  deriveRoomTopic,
  encryptJsonEnvelope,
  generateRoomCredentials,
  importRoomAesKey,
  parseCollabHash,
} from '../../plugins/p2p-collab/crypto';
import { InMemoryLoopbackHub } from '../../plugins/p2p-collab/p2pTransport';
import { createEmptyMapDocument } from '../../core/model/document';
import { createEditorStore } from '../../core/store/editorStore';
import { importImxArchive } from '../../io/imx/imxImporter';
import { getCachedAssetBytes, mapRepository } from '../../io/storage/mapRepository';

const FIXTURES_DIR = resolve(__dirname, '../../../fixtures/imx');

function makeLoopbackFactory(hub: InMemoryLoopbackHub): CustomTransportFactory {
  return async ({ localPeerId, creds, handlers }) => {
    return hub.join(creds.roomId, localPeerId, handlers);
  };
}

describe('P2P WebRTC + Yjs CRDT Collaboration (E2EE, Per-User Undo, Awareness & 32KB Asset Chunks)', () => {
  it('шифрует конверты сигналинга через AES-GCM и формирует #room/#key хэш без утечки ключа', async () => {
    const creds = generateRoomCredentials();
    const hash = buildCollabHash(creds);
    const parsed = parseCollabHash(hash);
    expect(parsed).toEqual(creds);

    const topicA = await deriveRoomTopic(creds.roomId);
    const topicB = await deriveRoomTopic(creds.roomId);
    expect(topicA).toBe(topicB);
    expect(topicA).not.toContain(creds.roomId);

    const keyGood = await importRoomAesKey(creds.secretKey);
    const keyWrong = await importRoomAesKey(generateRoomCredentials().secretKey);

    const payload = { kind: 'description', sdp: 'v=0...secret-ip-candidate' };
    const cipher = await encryptJsonEnvelope(keyGood, payload);
    expect(cipher).not.toContain('secret-ip-candidate');

    const decryptedGood = await decryptJsonEnvelope(keyGood, cipher);
    expect(decryptedGood).toEqual(payload);

    const decryptedWrong = await decryptJsonEnvelope(keyWrong, cipher);
    expect(decryptedWrong).toBeNull();
  });

  it('синхронизирует карту и чанкованные бинарные картинки (32 КБ) новому гостю, изолирует персональный Undo и транслирует курсоры', async () => {
    const hub = new InMemoryLoopbackHub();
    const factory = makeLoopbackFactory(hub);

    // Хост импортирует карту System_Architecture_MultiMap_v10.imx с 6 бинарными картинками (включая >32 КБ для мульти-чанков)
    const imxBytes = new Uint8Array(
      readFileSync(resolve(FIXTURES_DIR, 'System_Architecture_MultiMap_v10.imx')),
    );
    const hostBundle = importImxArchive(imxBytes, 'System_Architecture_MultiMap_v10.imx');
    const hostMapId = hostBundle.document.id;
    await mapRepository.saveMap(hostBundle.document, hostBundle.assetBlobs);

    const hostEditor = createEditorStore(hostBundle.document);
    const hostCollab = new CollabSessionManager({
      mapId: hostMapId,
      editor: hostEditor,
      transportFactory: factory,
    });
    hostCollab.updateLocalProfile({ name: 'Виктор (Хост)', color: '#0284c7' });

    const creds = await hostCollab.startSession({
      hasLocalMap: true,
      role: 'owner',
    });

    // Гость открывает ссылку на совершенно новом ID карты (чтобы кэш ассетов гостя был пуст!)
    const guestMapId = `${hostMapId}-guest-copy`;
    const guestEditor = createEditorStore(createEmptyMapDocument('Ожидание…'));
    const guestCollab = new CollabSessionManager({
      mapId: guestMapId,
      editor: guestEditor,
      transportFactory: factory,
    });
    guestCollab.updateLocalProfile({ name: 'Анна (Гость)', color: '#db2777' });

    await guestCollab.startSession({
      creds,
      hasLocalMap: false,
      role: 'editor',
    });

    // Ждём асинхронной доставки чанков ассетов по 32 КБ
    await new Promise((r) => setTimeout(r, 40));

    // 1. Гость получил все 50 узлов карты и все 6 бинарных изображений чанками по 32 КБ!
    const hostNodeCount = Object.keys(hostEditor.store.state.doc.nodes).length;
    expect(Object.keys(guestEditor.store.state.doc.nodes).length).toBe(hostNodeCount);

    const assetIds = Object.keys(hostBundle.assetBlobs);
    expect(assetIds.length).toBe(6);
    for (const aid of assetIds) {
      const guestCached = getCachedAssetBytes(guestMapId, aid);
      expect(guestCached).toBeDefined();
      expect(guestCached!.bytes.byteLength).toBe(hostBundle.assetBlobs[aid]!.byteLength);
    }

    // 2. Параллельные правки Хоста и Гостя + проверка изолированного персонального Y.UndoManager
    const rootId = hostEditor.store.state.doc.rootIds[0]!;
    const hostBranchId = hostEditor.addChildNode(rootId, 'organic', {
      text: 'Ветка Виктора',
      startEdit: false,
    })!;
    const guestBranchId = guestEditor.addChildNode(rootId, 'box', {
      text: 'Блок Анны',
      startEdit: false,
    })!;

    expect(guestEditor.store.state.doc.nodes[hostBranchId]?.text).toBe('Ветка Виктора');
    expect(hostEditor.store.state.doc.nodes[guestBranchId]?.text).toBe('Блок Анны');
    expect(Object.keys(hostEditor.store.state.doc.nodes).length).toBe(hostNodeCount + 2);

    // Анна нажимает Undo -> удаляется ТОЛЬКО «Блок Анны», а «Ветка Виктора» остаётся у обоих!
    guestEditor.undo();
    expect(guestEditor.store.state.doc.nodes[guestBranchId]).toBeUndefined();
    expect(hostEditor.store.state.doc.nodes[guestBranchId]).toBeUndefined();
    expect(guestEditor.store.state.doc.nodes[hostBranchId]?.text).toBe('Ветка Виктора');
    expect(hostEditor.store.state.doc.nodes[hostBranchId]?.text).toBe('Ветка Виктора');

    // Анна нажимает Redo -> «Блок Анны» возвращается у обоих!
    guestEditor.redo();
    expect(hostEditor.store.state.doc.nodes[guestBranchId]?.text).toBe('Блок Анны');

    // 3. Независимость режимов отображения + живые курсоры + режим «Следовать за участником»
    guestEditor.setViewMode('capture');
    expect(hostEditor.store.state.doc.settings.viewMode ?? 'organic').toBe('organic');

    hostEditor.setViewport({ x: 412, y: -188, zoom: 1.25 });
    hostCollab.publishLocalAwareness({ cursorWorld: { x: 320, y: -140 } });

    const hostPresenceOnGuest = guestCollab.store.state.peers.find(
      (p) => p.name === 'Виктор (Хост)',
    );
    expect(hostPresenceOnGuest).toBeDefined();
    expect(hostPresenceOnGuest!.cursorWorld).toEqual({ x: 320, y: -140 });

    // Анна включает «Следовать за Виктором» -> её вид переключается с capture на organic, а камера совпадает!
    guestCollab.setFollowingUser(hostPresenceOnGuest!.userId);
    expect(guestEditor.store.state.doc.settings.viewMode).toBe('organic');
    expect(guestEditor.store.state.doc.viewport).toEqual({ x: 412, y: -188, zoom: 1.25 });

    // 4. Соединительная линия с заметками и прикреплённым бинарным файлом синхронизируется по P2P вместе с чанками файла
    const relFileBytes = new Uint8Array(40_000);
    for (let i = 0; i < relFileBytes.length; i++) relFileBytes[i] = i % 251;
    await mapRepository.saveSingleAsset(
      hostMapId,
      'p2p-rel-spec-file',
      relFileBytes,
      'application/pdf',
    );
    const p2pRelId = hostEditor.addRelationship(hostBranchId, guestBranchId, 'P2P Контракт')!;
    hostEditor.setRelationshipNotesHtml(p2pRelId, '<p>Общая заметка на линии</p>');
    hostEditor.attachFileToRelationship(p2pRelId, {
      id: 'p2p-rel-spec-file',
      mimeType: 'application/pdf',
      byteSize: relFileBytes.byteLength,
      originalName: 'Архитектура_P2P.pdf',
    });

    await new Promise((r) => setTimeout(r, 50));

    const syncedRelOnGuest = guestEditor.store.state.doc.relationships?.find(
      (r) => r.id === p2pRelId,
    );
    expect(syncedRelOnGuest?.label).toBe('P2P Контракт');
    expect(syncedRelOnGuest?.attachments?.notesHtml).toContain('Общая заметка на линии');
    expect(syncedRelOnGuest?.attachments?.attachedFiles?.[0]?.name).toBe('Архитектура_P2P.pdf');
    const syncedFileOnGuest = getCachedAssetBytes(guestMapId, 'p2p-rel-spec-file');
    expect(syncedFileOnGuest?.bytes.byteLength).toBe(40_000);

    hostCollab.stopSession();
    guestCollab.stopSession();
  });

  it('синхронизирует два браузера через реальный /ws-signaling с AES-GCM конвертами и выдерживает React.StrictMode remount', async () => {
    const topics = new Map<string, Map<string, NodeWs>>();
    const server = http.createServer();
    const wss = new WebSocketServer({ noServer: true });

    wss.on('connection', (ws) => {
      const subscribed = new Set<string>();
      let peerId = '';
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf-8')) as Record<string, unknown>;
        if (msg.type === 'subscribe' && typeof msg.topic === 'string' && typeof msg.peerId === 'string') {
          peerId = msg.peerId;
          subscribed.add(msg.topic);
          let room = topics.get(msg.topic);
          if (!room) {
            room = new Map();
            topics.set(msg.topic, room);
          }
          const existing = Array.from(room.keys()).filter((id) => id !== peerId);
          room.set(peerId, ws);
          ws.send(JSON.stringify({ type: 'peers', topic: msg.topic, peers: existing }));
          for (const [pid, pws] of room.entries()) {
            if (pid !== peerId && pws.readyState === 1) {
              pws.send(JSON.stringify({ type: 'peer-joined', topic: msg.topic, peerId }));
            }
          }
        } else if (msg.type === 'signal' && typeof msg.topic === 'string' && typeof msg.to === 'string') {
          const target = topics.get(msg.topic)?.get(msg.to);
          if (target && target.readyState === 1) {
            target.send(
              JSON.stringify({
                type: 'signal',
                topic: msg.topic,
                from: peerId,
                to: msg.to,
                payload: msg.payload,
              }),
            );
          }
        }
      });
      ws.on('close', () => {
        for (const t of subscribed) {
          topics.get(t)?.delete(peerId);
        }
      });
    });

    server.on('upgrade', (req, socket, head) => {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    });

    const port = await new Promise<number>((res) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        res(typeof addr === 'object' && addr ? addr.port : 0);
      });
    });

    const netSettings = {
      turnEnabled: false,
      turnUrl: '',
      turnUsername: '',
      turnCredential: '',
      customSignalingUrl: `ws://127.0.0.1:${port}/ws-signaling`,
    };

    try {
      const hostDoc = createEmptyMapDocument('Живая WS E2EE карта');
      const hostRoot = hostDoc.rootIds[0]!;
      const hostEditor = createEditorStore(hostDoc);
      hostEditor.addChildNode(hostRoot, 'organic', { text: 'Секретная ветка', startEdit: false });

      const hostCollab = new CollabSessionManager({ mapId: hostDoc.id, editor: hostEditor });

      // Имитируем двойной маунт React.StrictMode на Хосте: start -> мгновенный stop -> повторный start
      const firstPromise = hostCollab.startSession({
        hasLocalMap: true,
        role: 'owner',
        networkSettings: netSettings,
      });
      hostCollab.stopSession();
      await firstPromise;

      const hostCreds = await hostCollab.startSession({
        hasLocalMap: true,
        role: 'owner',
        networkSettings: netSettings,
      });
      const invite = new URL(hostCollab.store.state.shareUrl);
      expect(invite.origin).toBe(window.location.origin);
      expect(invite.href).not.toContain(netSettings.customSignalingUrl);
      const liveCreds = parseCollabHash(invite.hash)!;
      expect(liveCreds).toEqual(hostCreds);
      expect(liveCreds.via).toBe('ws');

      // Имитируем Гостя в другом браузере (также с двойным маунтом StrictMode!)
      const guestEditor = createEditorStore(createEmptyMapDocument('Пустой гость'));
      const guestCollab = new CollabSessionManager({
        mapId: `${hostDoc.id}-browser2`,
        editor: guestEditor,
      });
      const guestAbortPromise = guestCollab.startSession({
        creds: liveCreds,
        hasLocalMap: false,
        role: 'editor',
        networkSettings: netSettings,
      });
      guestCollab.stopSession();
      await guestAbortPromise;

      await guestCollab.startSession({
        creds: liveCreds,
        hasLocalMap: false,
        role: 'editor',
        networkSettings: netSettings,
      });

      // Ждём обмена AES-GCM сообщениями через реальный локальный WebSocket
      await new Promise((r) => setTimeout(r, 120));

      expect(guestCollab.store.state.syncedInitialDoc).toBe(true);
      expect(guestEditor.store.state.doc.meta.title).toBe('Живая WS E2EE карта');
      const syncedTexts = Object.values(guestEditor.store.state.doc.nodes).map((n) => n.text);
      expect(syncedTexts).toContain('Секретная ветка');

      hostCollab.stopSession();
      guestCollab.stopSession();
    } finally {
      wss.close();
      await new Promise<void>((res) => server.close(() => res()));
    }
  });
});
