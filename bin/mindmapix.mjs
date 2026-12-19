#!/usr/bin/env node
// SPDX-License-Identifier: MIT

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMapDiscovery } from './map-discovery.mjs';
import { createWorkBridge } from './work-bridge.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PKG_ROOT = path.resolve(__dirname, '..');
const DEFAULT_DIST_DIR = path.join(PKG_ROOT, 'dist');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.imx': 'application/octet-stream',
  '.omx': 'application/octet-stream',
  '.wasm': 'application/wasm',
};

function encodeWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

/**
 * Минималистичная zero-dependency реализация RFC 6455 WebSocket поверх `node:http`
 * для встроенного zero-knowledge ретранслятора `/ws-signaling` без зависимости `ws`.
 */
function attachMinimalWebSocket(request, socket, head, onConnection) {
  const key = request.headers['sec-websocket-key'];
  if (!key || typeof key !== 'string') {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return;
  }

  const acceptKey = crypto
    .createHash('sha1')
    .update(key + WS_GUID)
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n',
    ].join('\r\n'),
  );

  let closed = false;
  let buffer = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
  const listeners = { message: [], close: [] };

  const client = {
    get readyState() {
      return closed || socket.destroyed ? 3 : 1;
    },
    send(text) {
      if (closed || socket.destroyed) return;
      try {
        socket.write(encodeWsFrame(0x1, Buffer.from(String(text), 'utf8')));
      } catch {
        // ignore broken pipe
      }
    },
    close() {
      if (closed) return;
      closed = true;
      try {
        if (!socket.destroyed) {
          socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
          socket.end();
        }
      } catch {
        // ignore
      }
      for (const fn of listeners.close) fn();
    },
    on(event, fn) {
      if (listeners[event]) listeners[event].push(fn);
    },
  };

  const pumpFrames = () => {
    while (buffer.length >= 2) {
      const b0 = buffer[0];
      const b1 = buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(16 * 1024 * 1024)) {
          client.close();
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + payloadLen) return;

      const maskKey = masked ? buffer.subarray(offset, offset + 4) : null;
      const payloadStart = offset + maskLen;
      const payload = Buffer.from(buffer.subarray(payloadStart, payloadStart + payloadLen));
      buffer = buffer.subarray(payloadStart + payloadLen);

      if (maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      if (opcode === 0x8) {
        client.close();
        return;
      }
      if (opcode === 0x9) {
        // Ping -> Pong
        if (!closed && !socket.destroyed) {
          socket.write(encodeWsFrame(0xa, payload));
        }
        continue;
      }
      if (opcode === 0x1 || opcode === 0x2) {
        const text = payload.toString('utf8');
        for (const fn of listeners.message) fn(text);
      }
    }
  };

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    pumpFrames();
  });

  const handleClose = () => {
    if (closed) return;
    closed = true;
    for (const fn of listeners.close) fn();
  };

  socket.on('close', handleClose);
  socket.on('end', handleClose);
  socket.on('error', handleClose);

  onConnection(client);
  if (buffer.length > 0) pumpFrames();
}

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8'));
    return pkg.version || '0.1.0';
  } catch {
    return '0.1.0';
  }
}

function openInDefaultBrowser(url) {
  try {
    if (process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
    } else if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
    } else {
      spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
    }
  } catch {
    // Игнорируем в headless-средах
  }
}

export function createMindMapixServer(options = {}) {
  const discovery = createMapDiscovery();
  const tools = options.tools ? createWorkBridge() : null;
  const distDir = path.resolve(options.distDir || DEFAULT_DIST_DIR);
  const indexHtmlPath = path.join(distDir, 'index.html');

  /** @type {Map<string, Map<string, ReturnType<typeof Object>>>} */
  const topics = new Map();

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(reqUrl.pathname);
    if (pathname.startsWith('/map-discovery/')) {
      return void discovery(req, res, pathname.slice('/map-discovery/'.length));
    }
    if (pathname.startsWith('/v1/')) {
      if (tools) return void tools(req, res, pathname);
      res.writeHead(404);
      return res.end();
    }

    if (pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'mindmapix',
          version: readPackageVersion(),
          signalingTopics: topics.size,
        }),
      );
      return;
    }

    if (!fs.existsSync(indexHtmlPath)) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('mindmapix production bundle (dist/index.html) not found. Run `pnpm build` first.\n');
      return;
    }

    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const candidatePath = path.resolve(distDir, relPath);
    const isInsideDist =
      candidatePath === distDir || candidatePath.startsWith(`${distDir}${path.sep}`);

    let targetFile = indexHtmlPath;
    if (isInsideDist && fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
      targetFile = candidatePath;
    }

    const ext = path.extname(targetFile).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isAsset = targetFile.includes(`${path.sep}assets${path.sep}`);

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    fs.createReadStream(targetFile).pipe(res);
  });

  server.on('upgrade', (request, socket, head) => {
    const url = request.url || '';
    if (!url.startsWith('/ws-signaling')) {
      socket.destroy();
      return;
    }

    attachMinimalWebSocket(request, socket, head, (ws) => {
      const subscribedTopics = new Set();
      let clientPeerId = '';

      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw);
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;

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
            if (target && target.readyState === 1) target.send(outbound);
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
              if (peerWs.readyState === 1) peerWs.send(leaveNotice);
            }
          }
          if (room.size === 0) topics.delete(topic);
        }
      });
    });
  });

  return server;
}

export async function startMindMapixServer(options = {}) {
  const host = options.host || '127.0.0.1';
  const requestedPort = options.port ?? 4173;
  const strictPort = Boolean(options.strictPort);
  if (options.tools && host !== '127.0.0.1') throw new Error('--tools requires 127.0.0.1');
  const server = createMindMapixServer({ distDir: options.distDir, tools: options.tools });

  const listenOnPort = (port) =>
    new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve(actualPort);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });

  let actualPort = requestedPort;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      actualPort = await listenOnPort(requestedPort === 0 ? 0 : requestedPort + attempt);
      break;
    } catch (err) {
      if (err && err.code === 'EADDRINUSE' && !strictPort && requestedPort !== 0 && attempt < 19) {
        continue;
      }
      throw err;
    }
  }

  const displayHost = host === '0.0.0.0' ? '127.0.0.1' : host;
  const url = `http://${displayHost}:${actualPort}`;
  if (options.openBrowser) {
    openInDefaultBrowser(url);
  }

  return {
    server,
    port: actualPort,
    host,
    url,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

function parseCliArgs(argv) {
  const opts = {
    host: process.env.HOST || '127.0.0.1',
    port: Number.parseInt(process.env.PORT || '4173', 10),
    strictPort: false,
    openBrowser: true,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '-v' || arg === '--version') opts.version = true;
    else if (arg === '--no-open') opts.openBrowser = false;
    else if (arg === '--tools') opts.tools = true;
    else if (arg === '--strict-port') opts.strictPort = true;
    else if (arg === '--lan') opts.host = '0.0.0.0';
    else if ((arg === '-p' || arg === '--port') && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(parsed) && parsed >= 0) opts.port = parsed;
    } else if (arg === '--host' && argv[i + 1]) {
      opts.host = argv[++i];
    }
  }
  return opts;
}

function isInvokedAsCli() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
}

if (isInvokedAsCli()) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.version) {
    console.log(`mindmapix v${readPackageVersion()}`);
    process.exit(0);
  }
  if (opts.help) {
    console.log(`
mindmapix v${readPackageVersion()} — Local-First Organic Mind Mapping Suite

Usage:
  node bin/mindmapix.mjs [options]
  mindmapix [options]

Options:
  -p, --port <port>   Port to listen on (default: 4173)
  --host <host>       Host interface to bind (default: 127.0.0.1)
  --tools             Enable local snapshots and proposals on 127.0.0.1
  --lan               Bind to 0.0.0.0 for LAN P2P collaboration
  --no-open           Do not automatically open the browser
  --strict-port       Exit if the requested port is already in use
  -v, --version       Show version
  -h, --help          Show this help
`);
    process.exit(0);
  }

  startMindMapixServer(opts)
    .then(({ url, host, port, close }) => {
      console.log('');
      console.log(`  mindmapix v${readPackageVersion()} is running!`);
      console.log('');
      console.log(`  ➜  Local App:     ${url}`);
      console.log(`  ➜  P2P Signaling: ws://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}/ws-signaling`);
      console.log(`  ➜  Press Ctrl+C to stop`);
      console.log('');

      const shutdown = () => {
        void close().finally(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error(`[mindmapix] Failed to start server:`, err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
