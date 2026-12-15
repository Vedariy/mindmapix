import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyMapDocument } from '../../core/model/document';
import { createEditorStore } from '../../core/store/editorStore';
import { CollabSessionManager } from '../../plugins/p2p-collab/collabSession';
import {
  buildCollabHash,
  buildCollabShareUrl,
  generateRoomCredentials,
  parseCollabHash,
} from '../../plugins/p2p-collab/crypto';
import { loadCustomNetworkSettings, resolveInviteMode } from '../../plugins/p2p-collab/iceConfig';
import {
  createHybridP2PTransport,
  TrysteroNostrTransport,
  WebSocketWebRTCTransport,
} from '../../plugins/p2p-collab/p2pTransport';

const networkSettings = {
  ...loadCustomNetworkSettings(),
  customSignalingUrl: 'wss://internal.example/ws',
  turnCredential: 'local-only',
};
const params = {
  localPeerId: 'guest',
  handlers: { onPeerConnected: vi.fn(), onPeerDisconnected: vi.fn(), onPacket: vi.fn() },
  networkSettings,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Приглашения Live P2P', () => {
  it('с localhost создаёт ссылку Pages и использует Nostr на обеих сторонах даже при доступном WS', async () => {
    const ws = vi.spyOn(WebSocketWebRTCTransport.prototype, 'connectWithTimeout').mockResolvedValue(true);
    const nostr = vi.spyOn(TrysteroNostrTransport.prototype, 'connect').mockResolvedValue();
    const editor = createEditorStore(createEmptyMapDocument('Локальная карта'));
    const host = new CollabSessionManager({ mapId: 'test map', editor });
    try {
      const creds = await host.startSession({ hasLocalMap: true });
      const link = new URL(host.store.state.shareUrl);
      expect(link.href.split('#')[0]).toBe('https://vedariy.github.io/mindmapix/map/test%20map');
      expect(link.hash).toBe(`#room=${creds.roomId}&key=${creds.secretKey}&via=nostr`);
      const parsed = parseCollabHash(link.hash)!;
      expect(parsed).toEqual(creds);
      const guest = await createHybridP2PTransport({ ...params, creds: parsed });
      guest.destroy();
      expect(nostr).toHaveBeenCalledTimes(2);
      expect(ws).not.toHaveBeenCalled();
      const next = await host.regenerateRoomCredentials();
      expect(next.via).toBe('nostr');
      expect(next.roomId).not.toBe(creds.roomId);
      expect(next.secretKey).not.toBe(creds.secretKey);
      expect(new URL(host.store.state.shareUrl).hash).toBe(buildCollabHash(next));
    } finally {
      host.stopSession();
    }
  });

  it('сохраняет базовый путь сервера и настройки сигналинга вне ссылки', () => {
    expect(resolveInviteMode(networkSettings)).toBe('ws');
    expect(resolveInviteMode({ ...networkSettings, inviteMode: 'nostr' })).toBe('nostr');
    const creds = generateRoomCredentials('ws');
    const hash = buildCollabHash(creds);
    expect(parseCollabHash(hash)).toEqual(creds);
    expect(buildCollabShareUrl('a/b', creds, '/tools/map/')).toBe(
      `${window.location.origin}/tools/map/map/a%2Fb${hash}`,
    );
    expect(buildCollabShareUrl('x', creds, '/')).toBe(`${window.location.origin}/map/x${hash}`);
    expect(parseCollabHash('#room=id&key=secret&via=wss://other.example')).toBeNull();
  });

  it('при отказе своего WS скрывает ссылку и не переключается на публичную сеть', async () => {
    vi.spyOn(WebSocketWebRTCTransport.prototype, 'connectWithTimeout').mockResolvedValue(false);
    const nostr = vi.spyOn(TrysteroNostrTransport.prototype, 'connect').mockResolvedValue();
    const editor = createEditorStore(createEmptyMapDocument('LAN'));
    const host = new CollabSessionManager({ mapId: editor.store.state.doc.id, editor });
    try {
      const creds = await host.startSession({ hasLocalMap: true, networkSettings });
      expect(creds.via).toBe('ws');
      expect(host.store.state.status).toBe('timeout');
      expect(host.store.state.shareUrl).toBe('');
      expect(nostr).not.toHaveBeenCalled();
    } finally {
      host.stopSession();
    }
  });

  it('для старых ссылок сохраняет порядок WS → Nostr', async () => {
    const ws = vi.spyOn(WebSocketWebRTCTransport.prototype, 'connectWithTimeout')
      .mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const nostr = vi.spyOn(TrysteroNostrTransport.prototype, 'connect').mockResolvedValue();
    const creds = parseCollabHash('#room=id&key=secret')!;
    expect(buildCollabHash(creds)).toBe('#room=id&key=secret');
    const local = await createHybridP2PTransport({ ...params, creds });
    expect(nostr).not.toHaveBeenCalled();
    local.destroy();
    const fallback = await createHybridP2PTransport({ ...params, creds });
    expect(ws).toHaveBeenCalledTimes(2);
    expect(nostr).toHaveBeenCalledOnce();
    fallback.destroy();
  });
});
