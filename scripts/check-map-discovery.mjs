// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { createMapDiscovery } from '../bin/map-discovery.mjs';

test('discovery is local, read-only, recursive and detects replaced files', async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'mindmapix-discovery-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const sub = path.join(root, 'Поездки');
  await fs.mkdir(sub);
  const sample = await fs.readFile(new URL('../docs/examples/garden.omx', import.meta.url));
  const first = path.join(root, 'a.omx');
  await fs.writeFile(first, sample);
  await fs.writeFile(path.join(sub, 'b.OMX'), sample);
  await fs.writeFile(path.join(sub, 'unrelated.json'), '{"title":"x"}');
  await fs.writeFile(path.join(root, 'backup.mindmapix.zip'), sample);
  await fs.writeFile(path.join(root, 'broken.omx'), 'not a map');
  await fs.symlink(root, path.join(sub, 'loop'), 'dir');
  let calls = 0;
  const handler = createMapDiscovery(() => {
    calls++;
    return [root];
  });
  const server = http.createServer((req, res) => handler(req, res, req.url.slice(1)));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (route, origin = url) =>
    fetch(url + '/' + route, { method: 'POST', headers: { origin, 'x-mindmapix-discovery': '1' } });
  assert.equal((await post('home', 'https://elsewhere.example')).status, 403);
  assert.equal((await post('available')).status, 204);
  assert.equal((await post('file/arbitrary')).status, 404);
  assert.equal(calls, 0);
  const scan = async () =>
    (await (await post('computer')).text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  const rows = await scan();
  assert.equal(rows.at(-1).done, true);
  const hits = rows.filter((row) => row.file).map((row) => row.file);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].hash, hits[1].hash);
  const key = hits.find((h) => h.path === first).ticket;
  assert.deepEqual(Buffer.from(await (await post('file/' + key)).arrayBuffer()), sample);
  await fs.writeFile(first, '{}');
  assert.equal((await post('file/' + key)).status, 409);
  assert.equal((await scan()).filter((r) => r.file).length, 1);
});

test('only verified duplicates can be moved or linked, and trash errors restore the original', async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-actions-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const sample = await fs.readFile(new URL('../docs/examples/garden.omx', import.meta.url));
  const a = path.join(root, 'главная.omx'),
    b = path.join(root, 'копия.omx'),
    c = path.join(root, 'третья.omx');
  for (const file of [a, b, c]) await fs.writeFile(file, sample);
  let blocked = false;
  const handler = createMapDiscovery(
    () => [root],
    async (file) => {
      if (blocked) throw new Error('No trash');
      await fs.rename(file, path.join(root, '.trash-' + path.basename(file)));
    },
    path.join(root, '.links'),
  );
  const server = http.createServer((req, res) => handler(req, res, req.url.slice(1)));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (route) =>
    fetch(url + '/' + route, {
      method: 'POST',
      headers: { origin: url, 'x-mindmapix-discovery': '1' },
    });
  const hits = (await (await post('home')).text())
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x).file)
    .filter(Boolean);
  const key = (f) => hits.find((h) => h.path === f).ticket;
  const perform = async (op, f, g) => (await post(op + '/' + key(f) + '/' + key(g))).status;
  assert.equal(await perform('trash', a, a), 409);
  await fs.writeFile(a, 'changed');
  assert.equal(await perform('symlink', b, a), 409);
  assert.deepEqual(await fs.readFile(b), sample);
  await fs.writeFile(a, sample);
  blocked = true;
  assert.equal(await perform('symlink', b, a), 409);
  assert.ok((await fs.lstat(b)).isFile());
  assert.deepEqual(await fs.readFile(b), sample);
  blocked = false;
  assert.equal(await perform('symlink', b, a), 204);
  assert.equal(await fs.readlink(b), a);
  assert.deepEqual(await fs.readFile(b), sample);
  assert.equal(await perform('trash', b, a), 409);
  assert.equal(await perform('trash', c, a), 204);
  await assert.rejects(fs.lstat(c), { code: 'ENOENT' });
  for (const file of [a, path.join(root, '.trash-копия.omx'), path.join(root, '.trash-третья.omx')])
    assert.deepEqual(await fs.readFile(file), sample);
});

test('link targets survive a restart, narrower scans, a new primary and external links', async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-links-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const folder = path.join(root, 'maps');
  await fs.mkdir(folder);
  const a = path.join(folder, 'A.omx');
  const b = path.join(root, 'B.omx');
  const c = path.join(folder, 'C.omx');
  const sample = await fs.readFile(new URL('../docs/examples/garden.omx', import.meta.url));
  for (const file of [a, b, c]) await fs.writeFile(file, sample);
  const trash = [];
  function restart(scope) {
    return createMapDiscovery(() => [scope], async (file) => {
      trash.push(path.basename(file));
      await fs.rename(file, path.join(root, '.trash-' + trash.length));
    }, path.join(root, '.links'));
  }
  let handler = restart(root);
  const server = http.createServer((req, res) => handler(req, res, req.url.slice(1)));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (route) => fetch(url + '/' + route, {
    method: 'POST', headers: { origin: url, 'x-mindmapix-discovery': '1' },
  });
  async function scan() {
    const rows = (await (await post('home')).text()).trim().split('\n').map((v) => JSON.parse(v));
    const ticket = (file) => rows.find((r) => r.file?.path === file).file.ticket;
    return (op, file, keep) => post([op, ticket(file), ticket(keep)].join('/'));
  }
  let perform = await scan();
  assert.equal((await perform('symlink', b, a)).status, 204);
  for (const scope of [null, root, folder]) {
    if (scope) {
      handler = restart(scope);
      perform = await scan();
    }
    for (const op of ['trash', 'symlink']) {
      const reply = await perform(op, a, c);
      assert.equal(reply.status, 423);
      assert.equal((await reply.json()).dependent, b);
      assert.deepEqual(await fs.readFile(b), sample);
    }
  }
  assert.deepEqual(trash, ['B.omx']);
  await fs.unlink(b);
  await fs.symlink(c, b);
  const external = path.join(folder, 'external.omx');
  await fs.symlink('A.omx', external);
  perform = await scan();
  const locked = await perform('trash', a, c);
  assert.equal(locked.status, 423);
  assert.equal((await locked.json()).dependent, external);
  await fs.unlink(external);
  assert.equal((await perform('trash', a, c)).status, 204);
  assert.deepEqual(await fs.readFile(b), sample);
});
