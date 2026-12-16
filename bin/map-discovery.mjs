// SPDX-License-Identifier: MIT
import { createHash, randomUUID } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
// Development uses the source. The published, dependency-free CLI uses
// the same probe bundled by Vite with its ZIP decoder.
async function loadProbe() {
  try {
    return await import('./map-probe.mjs');
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    return import(new URL('../dist/map-probe.mjs', import.meta.url).href);
  }
}

const skip = new Set([
  'node_modules',
  '__pycache__',
  'Cache',
  'Caches',
  '$RECYCLE.BIN',
  'System Volume Information',
]);
function roots(scope) {
  if (scope === 'home') return [os.homedir()];
  if (process.platform === 'win32')
    return Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', (letter) => letter + ':\\');
  return ['/'];
}

async function readSafe(filename, maxBytes) {
  if ((await fs.realpath(filename)) !== filename) throw new Error('Changed path');
  const fd = await fs.open(
    filename,
    constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0),
  );
  try {
    const stat = await fd.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('File limit');
    const bytes = await fd.readFile();
    return { stat, bytes, hash: createHash('sha256').update(bytes).digest('hex') };
  } finally {
    await fd.close();
  }
}

// Never fall back to an irreversible unlink if the OS trash is unavailable.
const execute = promisify(execFile);
const systemTrash =
  process.platform === 'darwin'
    ? (filename) => execute('/usr/bin/trash', ['-s', filename])
    : process.platform === 'linux'
      ? (filename) => execute('/usr/bin/gio', ['trash', filename])
      : null;

async function verify(entry, filename = entry.filename) {
  const { hash, stat } = await readSafe(filename, entry.size);
  if (hash !== entry.hash || stat.dev !== entry.dev || stat.ino !== entry.ino)
    throw new Error('Changed file');
}

async function replaceDuplicate(source, keep, link, trash) {
  await verify(source);
  await verify(keep);
  // Stage in a private sibling directory. Creating the symlink is exclusive:
  // if a new file appears at the old path, it must never be overwritten.
  const dir = await fs.mkdtemp(path.join(path.dirname(source.filename), '.mindmapix-'));
  const staged = path.join(dir, path.basename(source.filename));
  let moved = false,
    linked = false;
  try {
    await fs.rename(source.filename, staged);
    moved = true;
    await verify(source, staged);
    await verify(keep);
    if (link) {
      await fs.symlink(keep.filename, source.filename);
      linked = true;
    }
    await trash(staged);
    if (
      await fs.lstat(staged).catch((e) => {
        if (e.code !== 'ENOENT') throw e;
        return null;
      })
    )
      throw new Error('Not trashed');
  } catch (error) {
    if (moved) {
      try {
        if (linked && (await fs.readlink(source.filename)) === keep.filename)
          await fs.unlink(source.filename);
        // Exclusive restore, including when another process has recreated the path.
        await fs.link(staged, source.filename);
        await fs.unlink(staged);
      } catch {
        throw Object.assign(new Error('Recovery required'), { recovery: staged });
      }
    }
    throw error;
  } finally {
    await fs.rmdir(dir).catch(() => {});
  }
}

// Only server-issued tickets from the same scan can authorise a duplicate pair.
export function createMapDiscovery(getRoots = roots, trash = systemTrash) {
  let editing = false;
  const tickets = new Map(),
    cache = new Map();
  let scanning = false;
  return async function discovery(req, res, route) {
    const end = (code) => {
      res.writeHead(code);
      res.end();
    };
    const host = req.headers.host;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
      !['127.0.0.1', 'localhost', '[::1]'].some((h) => host === h + ':' + req.socket.localPort) ||
      req.headers.origin !== 'http://' + host ||
      req.method !== 'POST' ||
      req.headers['x-mindmapix-discovery'] !== '1'
    )
      return end(403);
    if (route === 'available') return end(204);
    const now = Date.now();
    for (const [key, v] of tickets) if (v.expires < now) tickets.delete(key);
    const action = /^(trash|symlink)\/([a-f0-9-]+)\/([a-f0-9-]+)$/.exec(route);
    if (action) {
      const source = tickets.get(action[2]),
        keep = tickets.get(action[3]);
      if (!trash) return end(501);
      if (scanning || editing) return end(429);
      if (
        !source ||
        !keep ||
        source.scan !== keep.scan ||
        source.hash !== keep.hash ||
        source.filename === keep.filename ||
        (source.dev === keep.dev && source.ino === keep.ino)
      )
        return end(409);
      editing = true;
      try {
        await replaceDuplicate(source, keep, action[1] === 'symlink', trash);
        cache.delete(source.filename);
        for (const [id, entry] of tickets)
          if (entry.filename === source.filename) tickets.delete(id);
        return end(204);
      } catch (error) {
        if (error.recovery) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ recovery: error.recovery }));
        }
        return end(
          error.code === 'ENOSYS' || (error.code === 'ENOENT' && error.syscall?.startsWith('spawn'))
            ? 501
            : 409,
        );
      } finally {
        editing = false;
      }
    }
    if (route.startsWith('file/')) {
      const entry = tickets.get(route.slice(5));
      if (!entry) return end(404);
      try {
        const { bytes, hash } = await readSafe(entry.filename, entry.size);
        if (hash !== entry.hash) return end(409);
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        res.end(bytes);
      } catch {
        return end(409);
      }
      return;
    }
    if (!['home', 'computer'].includes(route)) return end(404);
    if (scanning || editing) return end(429);
    const scan = randomUUID();
    scanning = true;
    const probe = await loadProbe().catch(() => null);
    if (!probe) {
      scanning = false;
      return end(503);
    }
    const { candidate, inspectMap, maxBytes } = probe;
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    let checked = 0,
      skipped = 0,
      folders = 0,
      last = 0;
    const send = (data) => {
      if (!res.destroyed) res.write(JSON.stringify(data) + '\n');
    };
    const progress = (done = false) => {
      last = Date.now();
      send({ checked, skipped, folders, done });
    };
    try {
      progress();
      const stack = [...getRoots(route)];
      while (stack.length && !res.destroyed) {
        const folder = stack.pop();
        try {
          const dir = await fs.opendir(folder);
          folders++;
          for await (const item of dir) {
            if (res.destroyed) break;
            if (Date.now() - last > 240) progress();
            if (item.isSymbolicLink() || item.name.startsWith('.') || skip.has(item.name)) continue;
            const filename = path.join(folder, item.name);
            if (item.isDirectory()) {
              if (!['/proc', '/sys', '/dev', '/run', '/System/Volumes/Data'].includes(filename))
                stack.push(filename);
              continue;
            }
            if (!item.isFile() || !candidate(item.name)) continue;
            checked++;
            try {
              const stat = await fs.lstat(filename);
              if (!stat.isFile() || stat.size > maxBytes) {
                skipped++;
                continue;
              }
              const version = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
              let record = cache.get(filename);
              if (record?.version !== version) {
                const { bytes, hash } = await readSafe(filename, maxBytes);
                const info = inspectMap(item.name, bytes);
                record = { version, info, hash };
                if (cache.size >= 20000) cache.delete(cache.keys().next().value);
                cache.set(filename, record);
              }
              if (!record.info) continue;
              const ticket = randomUUID();
              tickets.set(ticket, {
                scan,
                dev: stat.dev,
                ino: stat.ino,
                filename,
                size: stat.size,
                hash: record.hash,
                expires: Date.now() + 1800000,
              });
              send({
                file: {
                  ...record.info,
                  ticket,
                  manageable: !!trash,
                  path: filename,
                  name: item.name,
                  size: stat.size,
                  modified: stat.mtimeMs,
                  hash: record.hash,
                },
              });
            } catch {
              skipped++;
            }
          }
        } catch {
          skipped++;
        }
      }
      progress(true);
    } finally {
      scanning = false;
      res.end();
    }
  };
}
