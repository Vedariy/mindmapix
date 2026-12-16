import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createMapDiscovery } from './bin/map-discovery.mjs';
import { workFonts } from './scripts/workFonts';
import { WebSocketServer, type WebSocket } from 'ws';

function discoveryPlugin(): Plugin {
  const discovery = createMapDiscovery();
  const install = (server: import('vite').ViteDevServer | import('vite').PreviewServer) => {
    server.middlewares.use('/map-discovery', (req, res) => {
      void discovery(req, res, (req.url || '/').slice(1));
    });
  };
  return { name: 'mindmapix-discovery', configureServer: install, configurePreviewServer: install };
}

function p2pSignalingVitePlugin(): Plugin {
  return {
    name: 'mindmapix-p2p-signaling',
    configureServer(server) {
      if (!server.httpServer) return;

      const topics = new Map<string, Map<string, WebSocket>>();
      const wss = new WebSocketServer({ noServer: true });

      wss.on('connection', (ws) => {
        const subscribedTopics = new Set<string>();
        let clientPeerId = '';

        ws.on('message', (raw) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf-8'));
          } catch {
            return;
          }

          if (
            msg.type === 'subscribe' &&
            typeof msg.topic === 'string' &&
            typeof msg.peerId === 'string'
          ) {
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

          if (
            msg.type === 'signal' &&
            typeof msg.topic === 'string' &&
            typeof msg.payload === 'string'
          ) {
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

      server.httpServer.on(
        'upgrade',
        (request: IncomingMessage, socket: Duplex, head: Buffer) => {
          if (request.url?.startsWith('/ws-signaling')) {
            wss.handleUpgrade(request, socket, head, (ws) => {
              wss.emit('connection', ws, request);
            });
          }
        },
      );
    },
  };
}

const basePath = process.env.VITE_BASE_PATH || '/';

export default defineConfig({
  base: basePath,
  plugins: [
    react(), discoveryPlugin(), p2pSignalingVitePlugin(), workFonts(__dirname),
    {
      name: 'mindmapix-cli-map-probe',
      apply: 'build',
      buildStart() {
        this.emitFile({
          type: 'chunk', id: './bin/map-probe.mjs', fileName: 'map-probe.mjs',
          preserveSignature: 'strict',
        });
      },
    },
  ],
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
