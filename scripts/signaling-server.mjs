#!/usr/bin/env node
import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number.parseInt(process.env.SIGNALING_PORT ?? '4444', 10);

/** @type {Map<string, Map<string, import('ws').WebSocket>>} */
const topics = new Map();

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, service: 'mirMindMap-p2p-signaling', topics: topics.size }));
});

const wss = new WebSocketServer({ noServer: true });

wss.on('connection', (ws) => {
  /** @type {Set<string>} */
  const subscribedTopics = new Set();
  let clientPeerId = '';

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf-8'));
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'subscribe' && typeof msg.topic === 'string' && typeof msg.peerId === 'string') {
      clientPeerId = msg.peerId;
      subscribedTopics.add(msg.topic);
      let room = topics.get(msg.topic);
      if (!room) {
        room = new Map();
        topics.set(msg.topic, room);
      }
      const existingPeers = Array.from(room.keys()).filter((id) => id !== clientPeerId);
      room.set(clientPeerId, ws);

      ws.send(JSON.stringify({ type: 'peers', topic: msg.topic, peers: existingPeers }));

      const joinNotice = JSON.stringify({
        type: 'peer-joined',
        topic: msg.topic,
        peerId: clientPeerId,
      });
      for (const [pid, peerWs] of room.entries()) {
        if (pid !== clientPeerId && peerWs.readyState === 1) {
          peerWs.send(joinNotice);
        }
      }
      return;
    }

    if (msg.type === 'signal' && typeof msg.topic === 'string' && typeof msg.payload === 'string') {
      const room = topics.get(msg.topic);
      if (!room) return;
      const outbound = JSON.stringify({
        type: 'signal',
        topic: msg.topic,
        from: clientPeerId || msg.from,
        to: msg.to,
        payload: msg.payload,
      });

      if (typeof msg.to === 'string') {
        const target = room.get(msg.to);
        if (target && target.readyState === 1) {
          target.send(outbound);
        }
      } else {
        for (const [pid, peerWs] of room.entries()) {
          if (pid !== clientPeerId && peerWs.readyState === 1) {
            peerWs.send(outbound);
          }
        }
      }
    }
  });

  ws.on('close', () => {
    for (const topic of subscribedTopics) {
      const room = topics.get(topic);
      if (!room) continue;
      if (clientPeerId && room.get(clientPeerId) === ws) {
        room.delete(clientPeerId);
        const leaveNotice = JSON.stringify({
          type: 'peer-left',
          topic,
          peerId: clientPeerId,
        });
        for (const peerWs of room.values()) {
          if (peerWs.readyState === 1) {
            peerWs.send(leaveNotice);
          }
        }
      }
      if (room.size === 0) {
        topics.delete(topic);
      }
    }
  });
});

server.on('upgrade', (request, socket, head) => {
  const url = request.url ?? '';
  if (url.startsWith('/ws-signaling') || url === '/') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

server.listen(PORT, () => {
  console.log(`[mirMindMap] Zero-knowledge WebRTC signaling relay listening on ws://0.0.0.0:${PORT}/ws-signaling`);
});
