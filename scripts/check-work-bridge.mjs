import test from 'node:test';
import assert from 'node:assert/strict';

import { startMindMapixServer } from '../bin/mindmapix.mjs';
import { spawn } from 'node:child_process';

test('bridge is opt-in, grants are isolated, retry and revoke are effective', async (t) => {
  await assert.rejects(startMindMapixServer({ host: '0.0.0.0', tools: true, port: 0 }));
  const s = await startMindMapixServer({ tools: true, port: 0 });
  t.after(() => s.close());
  const send = async (path, token, method = 'GET', payload, origin = s.url) =>
    fetch(s.url + '/v1/' + path, {
      method,
      headers: { origin, authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined,
    });
  assert.equal(
    (await send('contexts', '', 'POST', { text: 'secret' }, 'https://elsewhere.example')).status,
    403,
  );
  const grant = async (text) => (await send('contexts', '', 'POST', { text })).json();
  const { owner, token, id } = await grant('selected');
  const second = await grant('unrelated');
  const read = 'contexts/' + id;
  assert.equal((await send(read, second.token)).status, 404);
  assert.equal((await (await send(read, token)).json()).text, 'selected');
  const data = { text: 'proposed', requestId: 'one' };
  const deliver = async () => (await send('proposals', token, 'POST', data)).json();
  const result = await deliver();
  assert.deepEqual(await deliver(), result);
  assert.equal((await (await send(read, owner)).json()).inbox.length, 1);
  const op = 'operations/' + result.id;
  await send(op, token, 'POST', { status: 'accepted' });
  assert.equal((await (await send(op, token)).json()).status, 'pending');
  await send(op, owner, 'POST', { status: 'accepted' });
  assert.equal((await (await send(op, token)).json()).status, 'accepted');
  const mcp = spawn(process.execPath, ['bin/mindmapix-mcp.mjs'], {
    env: { MINDMAPIX_PORT: String(s.port), MINDMAPIX_TOKEN: token, MINDMAPIX_CONTEXT: id },
  });
  let out = '';
  mcp.stdout.on('data', (chunk) => (out += chunk));
  mcp.stdin.end(
    [
      { method: 'initialize' },
      { method: 'resources/read', params: { uri: 'mindmapix://context/' + id } },
      {
        method: 'tools/call',
        params: { name: 'observations', arguments: { text: 'new observation' } },
      },
    ]
      .map((v, i) => JSON.stringify({ ...v, jsonrpc: '2.0', id: i }))
      .join('\n') + '\n',
  );
  await new Promise((resolve) => mcp.on('close', resolve));
  assert.match(out, /selected/);
  assert.match(out, /pending/);
  assert.ok(!out.includes('unrelated'));
  assert.equal((await send(read, token, 'DELETE')).status, 404);
  await send(read, owner, 'DELETE');
  assert.equal((await send(read, token)).status, 401);
});
