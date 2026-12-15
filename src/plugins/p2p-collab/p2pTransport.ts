// SPDX-License-Identifier: Apache-2.0

import {
  type RoomCredentials,
  decryptBinaryEnvelope,
  decryptJsonEnvelope,
  deriveRoomTopic,
  encryptBinaryEnvelope,
  encryptJsonEnvelope,
  importRoomAesKey,
} from './crypto';
import {
  type CustomNetworkSettings,
  buildRtcConfiguration,
  resolveDefaultSignalingWsUrl,
} from './iceConfig';

export type TransportKind = 'ws-webrtc' | 'serverless-nostr' | 'loopback';

export interface P2PTransportHandlers {
  onTransportReady?: (kind: TransportKind) => void;
  onPeerConnected: (peerId: string) => void;
  onPeerDisconnected: (peerId: string) => void;
  onPacket: (peerId: string, packet: Uint8Array) => void;
}

export interface P2PBinaryTransport {
  readonly kind: TransportKind;
  readonly localPeerId: string;
  getConnectedPeerIds(): string[];
  sendToPeer(peerId: string, packet: Uint8Array): void;
  broadcast(packet: Uint8Array): void;
  destroy(): void;
}

type SignalPayload =
  | { kind: 'hello' }
  | { kind: 'description'; description: RTCSessionDescriptionInit }
  | { kind: 'ice'; candidate: RTCIceCandidateInit }
  | { kind: 'e2ee-data'; bin: string };

function toExactArrayBuffer(u8: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(u8.byteLength);
  new Uint8Array(out).set(u8);
  return out;
}

interface PeerLink {
  pc: RTCPeerConnection | null;
  dc: RTCDataChannel | null;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingIce: RTCIceCandidateInit[];
  sendChain: Promise<void>;
}

export class WebSocketWebRTCTransport implements P2PBinaryTransport {
  readonly kind: TransportKind = 'ws-webrtc';
  readonly localPeerId: string;

  private ws: WebSocket | null = null;
  private aesKey: CryptoKey | null = null;
  private topic = '';
  private destroyed = false;
  private readonly peers = new Map<string, PeerLink>();
  private readonly connectedIds = new Set<string>();
  private readonly handlers: P2PTransportHandlers;
  private readonly rtcConfig: RTCConfiguration;
  private readonly wsUrl: string;
  private readonly creds: RoomCredentials;

  constructor(params: {
    localPeerId: string;
    creds: RoomCredentials;
    handlers: P2PTransportHandlers;
    networkSettings?: CustomNetworkSettings;
  }) {
    this.localPeerId = params.localPeerId;
    this.creds = params.creds;
    this.handlers = params.handlers;
    this.rtcConfig = buildRtcConfiguration(params.networkSettings);
    this.wsUrl = resolveDefaultSignalingWsUrl(params.networkSettings);
  }

  async connectWithTimeout(timeoutMs = 2200): Promise<boolean> {
    if (typeof WebSocket === 'undefined') {
      return false;
    }

    this.aesKey = await importRoomAesKey(this.creds.secretKey);
    this.topic = await deriveRoomTopic(this.creds.roomId);
    if (this.destroyed) return false;

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          resolve(false);
        }
      }, timeoutMs);

      let ws: WebSocket;
      try {
        ws = new WebSocket(this.wsUrl);
      } catch {
        clearTimeout(timer);
        resolve(false);
        return;
      }
      this.ws = ws;

      ws.onopen = () => {
        if (this.destroyed) {
          ws.close();
          if (!settled) {
            settled = true;
            resolve(false);
          }
          return;
        }
        clearTimeout(timer);
        settled = true;
        ws.send(
          JSON.stringify({
            type: 'subscribe',
            topic: this.topic,
            peerId: this.localPeerId,
          }),
        );
        this.handlers.onTransportReady?.('ws-webrtc');
        resolve(true);
      };

      ws.onerror = () => {
        if (!settled) {
          clearTimeout(timer);
          settled = true;
          resolve(false);
        }
      };

      ws.onclose = () => {
        if (!settled) {
          clearTimeout(timer);
          settled = true;
          resolve(false);
        }
      };

      ws.onmessage = (ev) => {
        void this.handleWsMessage(typeof ev.data === 'string' ? ev.data : '');
      };
    });
  }

  private markPeerOnline(remoteId: string): void {
    if (this.destroyed || remoteId === this.localPeerId) return;
    if (!this.connectedIds.has(remoteId)) {
      this.connectedIds.add(remoteId);
      this.handlers.onPeerConnected(remoteId);
    }
  }

  private async handleWsMessage(raw: string): Promise<void> {
    if (this.destroyed || !this.aesKey || !raw) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.type === 'peers' && Array.isArray(msg.peers)) {
      for (const remoteId of msg.peers) {
        if (typeof remoteId === 'string' && remoteId !== this.localPeerId) {
          this.ensurePeerLink(remoteId);
          void this.sendEncryptedSignal(remoteId, { kind: 'hello' });
        }
      }
      return;
    }

    if (msg.type === 'peer-joined' && typeof msg.peerId === 'string') {
      if (msg.peerId !== this.localPeerId) {
        this.ensurePeerLink(msg.peerId);
        void this.sendEncryptedSignal(msg.peerId, { kind: 'hello' });
      }
      return;
    }

    if (msg.type === 'peer-left' && typeof msg.peerId === 'string') {
      this.closePeer(msg.peerId);
      return;
    }

    if (
      msg.type === 'signal' &&
      typeof msg.from === 'string' &&
      typeof msg.payload === 'string' &&
      msg.from !== this.localPeerId
    ) {
      const remoteId = msg.from;
      const decrypted = await decryptJsonEnvelope<SignalPayload>(this.aesKey, msg.payload);
      // Если расшифровка не прошла — у пира другой ключ комнаты, игнорируем его
      if (!decrypted) return;

      const link = this.ensurePeerLink(remoteId);
      // Ключ комнаты подтверждён криптографически (AES-GCM auth tag совпал!)
      this.markPeerOnline(remoteId);

      if (decrypted.kind === 'hello') {
        return;
      }

      if (decrypted.kind === 'e2ee-data') {
        const packetBytes = await decryptBinaryEnvelope(this.aesKey, decrypted.bin);
        if (packetBytes && !this.destroyed) {
          this.handlers.onPacket(remoteId, packetBytes);
        }
        return;
      }

      if (!link.pc) return;
      const polite = this.localPeerId < remoteId;

      if (decrypted.kind === 'description') {
        const desc = decrypted.description;
        const offerCollision =
          desc.type === 'offer' &&
          (link.makingOffer || link.pc.signalingState !== 'stable');

        link.ignoreOffer = !polite && offerCollision;
        if (link.ignoreOffer) return;

        try {
          await link.pc.setRemoteDescription(desc);
          for (const queued of link.pendingIce.splice(0)) {
            await link.pc.addIceCandidate(queued);
          }
          if (desc.type === 'offer') {
            await link.pc.setLocalDescription();
            if (link.pc.localDescription) {
              await this.sendEncryptedSignal(remoteId, {
                kind: 'description',
                description: link.pc.localDescription.toJSON(),
              });
            }
          }
        } catch {
          // Игнорируем гонки WebRTC, E2EE канал продолжает работать без обрывов
        }
      } else if (decrypted.kind === 'ice') {
        try {
          if (link.pc.remoteDescription) {
            await link.pc.addIceCandidate(decrypted.candidate);
          } else {
            link.pendingIce.push(decrypted.candidate);
          }
        } catch {
          // ignore stale candidate
        }
      }
    }
  }

  private async sendEncryptedSignal(toPeerId: string, payload: SignalPayload): Promise<void> {
    if (this.destroyed || !this.ws || this.ws.readyState !== 1 /* OPEN */ || !this.aesKey) {
      return;
    }
    const encrypted = await encryptJsonEnvelope(this.aesKey, payload);
    if (this.destroyed || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(
      JSON.stringify({
        type: 'signal',
        topic: this.topic,
        from: this.localPeerId,
        to: toPeerId,
        payload: encrypted,
      }),
    );
  }

  private ensurePeerLink(remoteId: string): PeerLink {
    const existing = this.peers.get(remoteId);
    if (existing) return existing;

    const pc =
      typeof RTCPeerConnection !== 'undefined'
        ? new RTCPeerConnection(this.rtcConfig)
        : null;

    const link: PeerLink = {
      pc,
      dc: null,
      makingOffer: false,
      ignoreOffer: false,
      pendingIce: [],
      sendChain: Promise.resolve(),
    };
    this.peers.set(remoteId, link);

    if (!pc) {
      return link;
    }

    const bindChannel = (channel: RTCDataChannel) => {
      link.dc = channel;
      channel.binaryType = 'arraybuffer';

      channel.onopen = () => {
        if (this.destroyed) return;
        this.markPeerOnline(remoteId);
      };

      channel.onmessage = (ev) => {
        if (this.destroyed) return;
        const bytes =
          ev.data instanceof ArrayBuffer
            ? new Uint8Array(ev.data)
            : ev.data instanceof Uint8Array
              ? ev.data
              : null;
        if (bytes) {
          this.handlers.onPacket(remoteId, bytes);
        }
      };

      channel.onclose = () => {
        if (link.dc === channel) {
          link.dc = null;
        }
      };
    };

    // Строго один детерминированный инициатор DataChannel (исключает дублирование SCTP-каналов и SDP glare)
    const isInitiator = this.localPeerId > remoteId;
    if (isInitiator) {
      bindChannel(pc.createDataChannel('mindmapix-p2p', { ordered: true }));
    }

    pc.ondatachannel = (ev) => {
      bindChannel(ev.channel);
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        void this.sendEncryptedSignal(remoteId, {
          kind: 'ice',
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.onnegotiationneeded = async () => {
      if (!isInitiator) return;
      try {
        link.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) {
          await this.sendEncryptedSignal(remoteId, {
            kind: 'description',
            description: pc.localDescription.toJSON(),
          });
        }
      } catch {
        // ignore
      } finally {
        link.makingOffer = false;
      }
    };

    return link;
  }

  private closePeer(remoteId: string): void {
    const link = this.peers.get(remoteId);
    this.peers.delete(remoteId);
    if (link) {
      try {
        link.dc?.close();
      } catch {
        // ignore
      }
      try {
        link.pc?.close();
      } catch {
        // ignore
      }
    }
    if (this.connectedIds.delete(remoteId) && !this.destroyed) {
      this.handlers.onPeerDisconnected(remoteId);
    }
  }

  getConnectedPeerIds(): string[] {
    return Array.from(this.connectedIds);
  }

  sendToPeer(peerId: string, packet: Uint8Array): void {
    if (this.destroyed) return;
    const link = this.peers.get(peerId);
    if (!link) return;

    // Если прямой P2P RTCDataChannel уже открыт — шлём напрямую браузер <-> браузер
    if (link.dc && link.dc.readyState === 'open') {
      try {
        link.dc.send(toExactArrayBuffer(packet));
        return;
      } catch {
        // В случае сбоя буфера SCTP прозрачно уходим в E2EE-конверт ниже
      }
    }

    // Пока ICE пробивает mDNS/VPN/NAT (или если UDP заблокирован), шлём строго по очереди в сквозном AES-GCM шифровании
    const copy = new Uint8Array(packet.byteLength);
    copy.set(packet);
    link.sendChain = link.sendChain.then(async () => {
      if (this.destroyed || !this.aesKey) return;
      const bin = await encryptBinaryEnvelope(this.aesKey, copy);
      await this.sendEncryptedSignal(peerId, { kind: 'e2ee-data', bin });
    });
  }

  broadcast(packet: Uint8Array): void {
    for (const peerId of this.connectedIds) {
      this.sendToPeer(peerId, packet);
    }
  }

  destroy(): void {
    this.destroyed = true;
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    this.ws = null;
  }
}

export class TrysteroNostrTransport implements P2PBinaryTransport {
  readonly kind: TransportKind = 'serverless-nostr';
  readonly localPeerId: string;

  private leaveRoomFn: (() => void) | null = null;
  private sendPacketFn: ((data: Uint8Array, targetPeers?: string | string[]) => void) | null =
    null;
  private readonly connectedIds = new Set<string>();
  private destroyed = false;

  constructor(localPeerId: string) {
    this.localPeerId = localPeerId;
  }

  async connect(params: {
    creds: RoomCredentials;
    handlers: P2PTransportHandlers;
    networkSettings?: CustomNetworkSettings;
  }): Promise<void> {
    const { joinRoom } = await import('trystero');
    if (this.destroyed) return;

    const topic = await deriveRoomTopic(params.creds.roomId);
    const room = joinRoom(
      {
        appId: 'mindmapix-v1',
        password: params.creds.secretKey,
        rtcConfig: buildRtcConfiguration(params.networkSettings),
      },
      topic.slice(0, 32),
    );

    this.leaveRoomFn = () => room.leave();
    const action = room.makeAction<Uint8Array>('mmbin');
    this.sendPacketFn = (data, target) => {
      void action.send(data, target ? { target } : undefined);
    };

    room.onPeerJoin(({ peerId }) => {
      if (this.destroyed) return;
      this.connectedIds.add(peerId);
      params.handlers.onPeerConnected(peerId);
    });

    room.onPeerLeave(({ peerId }) => {
      if (this.connectedIds.delete(peerId) && !this.destroyed) {
        params.handlers.onPeerDisconnected(peerId);
      }
    });

    action.onMessage((data, { peerId }) => {
      if (this.destroyed) return;
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer);
      params.handlers.onPacket(peerId, bytes);
    });

    params.handlers.onTransportReady?.('serverless-nostr');
  }

  getConnectedPeerIds(): string[] {
    return Array.from(this.connectedIds);
  }

  sendToPeer(peerId: string, packet: Uint8Array): void {
    this.sendPacketFn?.(packet, peerId);
  }

  broadcast(packet: Uint8Array): void {
    if (this.connectedIds.size === 0) return;
    this.sendPacketFn?.(packet);
  }

  destroy(): void {
    this.destroyed = true;
    this.connectedIds.clear();
    try {
      this.leaveRoomFn?.();
    } catch {
      // ignore
    }
  }
}

export async function createHybridP2PTransport(params: {
  localPeerId: string;
  creds: RoomCredentials;
  handlers: P2PTransportHandlers;
  networkSettings?: CustomNetworkSettings;
}): Promise<P2PBinaryTransport> {
  // Both peers must rendezvous on the same network, even if the host has a working local WS.
  if (params.creds.via !== 'nostr') {
    const wsTransport = new WebSocketWebRTCTransport(params);
    if (await wsTransport.connectWithTimeout(2200)) return wsTransport;
    wsTransport.destroy();
    if (params.creds.via === 'ws') throw new Error('WebSocket-сигналинг недоступен');
  }

  const nostrTransport = new TrysteroNostrTransport(params.localPeerId);
  await nostrTransport.connect({
    creds: params.creds,
    handlers: params.handlers,
    networkSettings: params.networkSettings,
  });
  return nostrTransport;
}

/**
 * Детерминированный In-Memory хаб для юнит- и интеграционных тестов P2P-сессий без реальной сети.
 */
export class InMemoryLoopbackHub {
  private readonly rooms = new Map<string, Map<string, LoopbackP2PTransport>>();

  join(roomId: string, peerId: string, handlers: P2PTransportHandlers): LoopbackP2PTransport {
    let room = this.rooms.get(roomId);
    if (!room) {
      room = new Map();
      this.rooms.set(roomId, room);
    }

    const transport = new LoopbackP2PTransport(peerId, roomId, this, handlers);
    const existingPeers = Array.from(room.values());
    room.set(peerId, transport);

    handlers.onTransportReady?.('loopback');

    for (const other of existingPeers) {
      transport.registerPeer(other.localPeerId);
      other.registerPeer(peerId);
    }

    return transport;
  }

  deliver(roomId: string, fromPeerId: string, toPeerId: string, packet: Uint8Array): void {
    const room = this.rooms.get(roomId);
    const target = room?.get(toPeerId);
    if (!target) return;
    const copy = new Uint8Array(packet.byteLength);
    copy.set(packet);
    target.receive(fromPeerId, copy);
  }

  leave(roomId: string, peerId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    room.delete(peerId);
    for (const other of room.values()) {
      other.unregisterPeer(peerId);
    }
    if (room.size === 0) {
      this.rooms.delete(roomId);
    }
  }
}

export class LoopbackP2PTransport implements P2PBinaryTransport {
  readonly kind: TransportKind = 'loopback';
  readonly localPeerId: string;
  private readonly roomId: string;
  private readonly hub: InMemoryLoopbackHub;
  private readonly handlers: P2PTransportHandlers;
  private readonly peers = new Set<string>();
  private destroyed = false;

  constructor(
    localPeerId: string,
    roomId: string,
    hub: InMemoryLoopbackHub,
    handlers: P2PTransportHandlers,
  ) {
    this.localPeerId = localPeerId;
    this.roomId = roomId;
    this.hub = hub;
    this.handlers = handlers;
  }

  registerPeer(peerId: string): void {
    if (this.destroyed || this.peers.has(peerId)) return;
    this.peers.add(peerId);
    this.handlers.onPeerConnected(peerId);
  }

  unregisterPeer(peerId: string): void {
    if (this.peers.delete(peerId) && !this.destroyed) {
      this.handlers.onPeerDisconnected(peerId);
    }
  }

  receive(fromPeerId: string, packet: Uint8Array): void {
    if (this.destroyed) return;
    this.handlers.onPacket(fromPeerId, packet);
  }

  getConnectedPeerIds(): string[] {
    return Array.from(this.peers);
  }

  sendToPeer(peerId: string, packet: Uint8Array): void {
    if (this.destroyed) return;
    this.hub.deliver(this.roomId, this.localPeerId, peerId, packet);
  }

  broadcast(packet: Uint8Array): void {
    for (const peerId of this.peers) {
      this.sendToPeer(peerId, packet);
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.peers.clear();
    this.hub.leave(this.roomId, this.localPeerId);
  }
}
