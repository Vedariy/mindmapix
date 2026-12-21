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
  const service = ['private/tmp', 'Temp', 'dist/assets', 'build', 'fixtures/imx'];
  for (const folder of service) {
    await fs.mkdir(path.join(root, folder), { recursive: true });
    await fs.writeFile(path.join(root, folder, 'copy.omx'), sample);
  }
  const deep = await fetch(url + '/home', {
    method: 'POST',
    headers: { origin: url, 'x-mindmapix-discovery': '1', 'x-mindmapix-include-service': '1' },
  });
  const expanded = (await deep.text()).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(expanded.filter(row => row.file).length, 2 + service.length);
  const rows = await scan();
  assert.equal(rows.at(-1).done, true);
  const hits = rows.filter((row) => row.file).map((row) => row.file);
  assert.equal(hits.length, 2);
  assert.ok(hits.every(hit => Number.isFinite(hit.birthtime)));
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

test('moves only within a verified scan, protects links and never overwrites a path', async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-move-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dest = path.join(root, 'other');
  await fs.mkdir(dest);
  const source = path.join(root, 'one.omx'), anchor = path.join(dest, 'two.omx');
  const target = path.join(dest, 'one.omx');
  const data = await fs.readFile(new URL('../docs/examples/garden.omx', import.meta.url));
  await fs.writeFile(source, data);
  await fs.writeFile(anchor, JSON.stringify({schemaVersion:1,id:'other',meta:{title:'Other'},nodes:{},rootIds:[]}));
  const link = path.join(root, 'alias.omx');
  await fs.symlink(source, link);
  const handler = createMapDiscovery(() => [root], null, path.join(root, '.links'));
  const server = http.createServer((req, res) => handler(req, res, req.url.slice(1)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = route => fetch(origin + '/' + route, {
    method: 'POST', headers: {origin, 'x-mindmapix-discovery':'1'},
  });
  const scan = async () => Object.fromEntries((await (await post('home')).text()).trim()
    .split('\n').map(line => JSON.parse(line).file).filter(Boolean).map(f => [f.path,f.ticket]));
  const hits = await scan();
  const move = () => post('move/' + hits[source] + '/' + hits[anchor]);
  assert.equal((await move()).status, 423);
  await fs.unlink(link);
  assert.equal((await post('move/' + hits[source] + '/' + (await scan())[anchor])).status,409);
  await fs.writeFile(target, 'keep');
  assert.equal((await move()).status, 412);
  assert.equal(await fs.readFile(target, 'utf8'), 'keep');
  assert.deepEqual(await fs.readFile(source), data);
  await fs.unlink(target);
  await fs.writeFile(source, 'changed');
  assert.equal((await move()).status,409);
  await fs.writeFile(source, data);
  const response = await move();
  assert.equal(response.status,200);
  const moved = await response.json();
  assert.equal(moved.path,target);
  await assert.rejects(fs.stat(source), {code:'ENOENT'});
  assert.deepEqual(await fs.readFile(target),data);
  assert.equal((await post('file/' + hits[source])).status,404);
  assert.equal((await post('file/' + moved.ticket)).status,200);
  assert.equal((await move()).status,409);
});

test('verifies a single map without scanning, detects changes/missing files and keeps tickets read-only', async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-verify-')));
  const outside = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-outside-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  const mapsDir = path.join(root, 'MyMaps');
  const hiddenDir = path.join(root, '.secret');
  const serviceDir = path.join(root, 'tmp');
  await fs.mkdir(mapsDir);
  await fs.mkdir(hiddenDir);
  await fs.mkdir(serviceDir);
  const sample = await fs.readFile(new URL('../docs/examples/garden.omx', import.meta.url));
  const target = path.join(mapsDir, 'map.omx');
  const second = path.join(mapsDir, 'second.omx');
  const hiddenMap = path.join(hiddenDir, 'hidden.omx');
  const serviceMap = path.join(serviceDir, 'svc.omx');
  const outsideMap = path.join(outside, 'ext.omx');
  const notMap = path.join(mapsDir, 'notes.json');
  const symlinkMap = path.join(mapsDir, 'link.omx');
  for (const f of [target, second, hiddenMap, serviceMap, outsideMap]) await fs.writeFile(f, sample);
  await fs.writeFile(notMap, '{"hello":"world"}');
  await fs.symlink(target, symlinkMap);

  const handler = createMapDiscovery(() => [root], async () => {}, path.join(root, '.links'));
  const server = http.createServer((req, res) => handler(req, res, req.url.slice(1)));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const verify = (body) =>
    fetch(origin + '/verify', {
      method: 'POST',
      headers: { origin, 'x-mindmapix-discovery': '1', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const post = (route) =>
    fetch(origin + '/' + route, {
      method: 'POST',
      headers: { origin, 'x-mindmapix-discovery': '1' },
    });

  // 1. Confirms a valid map and issues a readable ticket without full scan
  const firstRes = await verify({ path: target, scope: 'home', includeService: false });
  assert.equal(firstRes.status, 200);
  const first = await firstRes.json();
  assert.equal(first.status, 'unchanged');
  assert.equal(first.file.verifiedOnly, true);
  assert.equal(first.file.manageable, false);
  assert.deepEqual(Buffer.from(await (await post('file/' + first.file.ticket)).arrayBuffer()), sample);

  // 2. Confirms expectedHash match -> unchanged
  const matched = await (await verify({
    path: target, scope: 'home', expectedHash: first.file.hash, includeService: false,
  })).json();
  assert.equal(matched.status, 'unchanged');

  // 3. Read-only verify tickets can NEVER authorize trash/symlink/move
  const secondVerified = await (await verify({ path: second, scope: 'home' })).json();
  for (const op of ['trash', 'symlink', 'move']) {
    assert.equal((await post([op, first.file.ticket, secondVerified.file.ticket].join('/'))).status, 409);
  }

  // 4. Detects modified map on disk and returns updated metadata + fresh ticket
  const updatedDoc = JSON.stringify({
    schemaVersion: 1, id: 'updated-map', meta: { title: 'Обновлённая карта' },
    nodes: { r: { id: 'r', text: 'Обновлённая карта' } }, rootIds: ['r'],
  });
  await fs.writeFile(target, updatedDoc);
  const changedRes = await verify({
    path: target, scope: 'home', expectedHash: first.file.hash, includeService: false,
  });
  assert.equal(changedRes.status, 200);
  const changed = await changedRes.json();
  assert.equal(changed.status, 'changed');
  assert.equal(changed.file.title, 'Обновлённая карта');
  assert.notEqual(changed.file.hash, first.file.hash);
  assert.equal((await post('file/' + first.file.ticket)).status, 409);
  assert.equal((await post('file/' + changed.file.ticket)).status, 200);

  // 5. Rejects hidden folders, outside-root paths, symlinks, non-maps, and service dirs when disabled
  assert.equal((await verify({ path: hiddenMap, scope: 'home' })).status, 409);
  assert.equal((await verify({ path: outsideMap, scope: 'home' })).status, 409);
  assert.equal((await verify({ path: symlinkMap, scope: 'home' })).status, 409);
  assert.equal((await verify({ path: notMap, scope: 'home' })).status, 409);
  assert.equal((await verify({ path: serviceMap, scope: 'home', includeService: false })).status, 409);
  assert.equal((await verify({ path: serviceMap, scope: 'home', includeService: true })).status, 200);

  // 6. Reports missing files with 404
  await fs.unlink(target);
  const missing = await verify({ path: target, scope: 'home' });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).status, 'missing');
});
