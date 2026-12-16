// SPDX-License-Identifier: MIT
import { randomBytes, randomUUID } from 'node:crypto';

const secret = () => randomBytes(32).toString('base64url');
const inputs = ['captures', 'observations', 'proposals'];
export function createWorkBridge() {
  const contexts = new Map();
  return async (req, res, path) => {
    const respond = (status, data = {}) => {
      res.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      res.end(JSON.stringify(data));
    };
    try {
      const host = '127.0.0.1:' + req.socket.localPort;
      if (
        req.headers.host !== host ||
        req.socket.remoteAddress !== '127.0.0.1' ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)
      )
        return respond(403);
      const [, , action, id] = path.split('/');
      for (const [key, c] of contexts) if (c.expires <= Date.now()) contexts.delete(key);
      let body = {};
      if (req.method === 'POST') {
        if (!req.headers['content-type']?.startsWith('application/json')) return respond(415);
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 64000) return respond(413);
          chunks.push(chunk);
        }
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      }
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (path === '/v1/contexts' && req.method === 'POST') {
        if (!text || contexts.size >= 32 || req.headers.origin !== 'http://' + host)
          return respond(400);
        const key = randomUUID(),
          owner = secret(),
          token = secret(),
          expires = Date.now() + 30 * 60000;
        contexts.set(key, { owner, token, expires, text, inbox: [] });
        const timer = setTimeout(() => contexts.delete(key), 30 * 60000);
        timer.unref();
        return respond(201, { id: key, owner, token, expires });
      }
      const auth = req.headers.authorization;
      const entry = [...contexts].find(
        ([, c]) => auth === 'Bearer ' + c.token || auth === 'Bearer ' + c.owner,
      );
      if (!entry) return respond(401);
      const [key, c] = entry;
      const owner = auth === 'Bearer ' + c.owner;
      if (action === 'contexts' && id === key) {
        if (req.method === 'GET')
          return respond(200, owner ? { inbox: c.inbox } : { text: c.text, expires: c.expires });
        if (owner && req.method === 'DELETE') {
          contexts.delete(key);
          return respond(200);
        }
      }
      if (inputs.includes(action) && !id && req.method === 'POST' && text && !owner) {
        const requestId = typeof body.requestId === 'string' ? body.requestId.slice(0, 128) : '';
        const prior = requestId && c.inbox.find((r) => r.requestId === requestId);
        if (prior) return respond(200, { id: prior.id, status: prior.status });
        if (c.inbox.length >= 100) return respond(429);
        const record = {
          id: randomUUID(),
          action,
          text,
          requestId,
          at: Date.now(),
          status: 'pending',
        };
        c.inbox.push(record);
        return respond(202, { id: record.id, status: record.status });
      }
      if (action === 'operations') {
        const record = c.inbox.find((r) => r.id === id);
        if (
          record &&
          owner &&
          req.method === 'POST' &&
          ['accepted', 'dismissed'].includes(body.status)
        )
          record.status = body.status;
        if (record) return respond(200, { id: record.id, status: record.status });
      }
      return respond(404);
    } catch {
      return respond(400);
    }
  };
}
