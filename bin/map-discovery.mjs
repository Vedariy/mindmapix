// SPDX-License-Identifier: MIT
import { createHash, randomUUID } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { isServiceFolder } from './discovery-folders.mjs';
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

// A primary marker belongs to a browser profile. A filesystem dependency
// belongs to a path, even after a rename of the marker or an edit of the map.
async function directTarget(filename) {
  try {
    return path.resolve(path.dirname(filename), await fs.readlink(filename));
  } catch (error) {
    if (['ENOENT', 'EINVAL', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

function linkIndex(directory, target) {
  return path.join(directory, createHash('sha256').update(target).digest('hex') + '.jsonl');
}

async function rememberLink(directory, target, filename) {
  await fs.mkdir(directory, { mode: 0o700, recursive: true });
  const fd = await fs.open(linkIndex(directory, target),
    constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY | (constants.O_NOFOLLOW || 0), 0o600);
  try {
    // Write ahead. A failed action can leave a hint, never a live dependency
    // without a record. Always verify hints against the filesystem before use.
    await fd.writeFile(JSON.stringify(filename) + '\n');
    await fd.sync();
  } finally {
    await fd.close();
  }
}

async function protectTarget(directory, source) {
  const target = source.filename;
  const paths = new Set(source.links.get(target));
  try {
    const records = await fs.readFile(linkIndex(directory, target), 'utf8');
    for (const line of records.split('\n')) {
      if (!line) continue;
      const filename = JSON.parse(line);
      if (!path.isAbsolute(filename)) throw new Error('Invalid link record');
      paths.add(filename);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (const filename of paths) {
    if (await directTarget(filename) === target)
      throw Object.assign(new Error('Link depends on this file'), { dependent: filename });
  }
}

async function replaceDuplicate(source, keep, link, trash, directory) {
  await verify(source);
  await verify(keep);
  await protectTarget(directory, source);
  if (link) await rememberLink(directory, keep.filename, source.filename);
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
      await verify(keep);
    }
    // Catch dependencies created by a second local server during staging.
    await protectTarget(directory, source);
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

// The destination is a verified sibling of another scan result. Never accept
// client-supplied paths or rename over an existing file.
async function moveMap(source, anchor, directory) {
  const folder = path.dirname(anchor.filename);
  if (folder === path.dirname(source.filename)) throw new Error('Same folder');
  const destination = path.join(folder, path.basename(source.filename));
  if (source.dev !== anchor.dev) throw Object.assign(new Error('Different volumes'), { code: 'EXDEV' });
  await verify(source);
  await verify(anchor);
  await protectTarget(directory, source);
  // Avoid staging on an ordinary name conflict. The exclusive link below
  // also handles a concurrent creator.
  const existing = await fs.lstat(destination).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (existing) throw Object.assign(new Error('Destination exists'), { code: 'EEXIST' });
  const dir = await fs.mkdtemp(path.join(path.dirname(source.filename), '.mindmapix-'));
  const staged = path.join(dir, path.basename(source.filename));
  let moved = false;
  try {
    // Ensure exclusive rollback is possible before moving the original.
    const probe = path.join(dir, '.link-test');
    await fs.link(source.filename, probe);
    await fs.unlink(probe);
    await fs.rename(source.filename, staged);
    moved = true;
    await verify(source, staged);
    await verify(anchor);
    await protectTarget(directory, source);
    await fs.link(staged, destination);
    await verify(source, destination);
    await fs.unlink(staged);
    return destination;
  } catch (error) {
    if (moved) {
      try {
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

const blockedDirs = new Set(['/proc', '/sys', '/dev', '/run', '/System/Volumes/Data']);

async function readJsonBody(req, maxBytes = 4096) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid JSON');
    return parsed;
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

async function isAllowedDiscoveryPath(filename, scope, includeService, getRoots) {
  if (
    typeof filename !== 'string' ||
    !filename.length ||
    filename.length > 4096 ||
    filename.includes('\0') ||
    !path.isAbsolute(filename) ||
    path.normalize(filename) !== filename
  ) {
    return false;
  }
  const temp = path.resolve(os.tmpdir());
  const rawRoots = getRoots(scope);
  const resolvedRoots = await Promise.all(
    rawRoots.map((r) => fs.realpath(r).catch(() => path.resolve(r))),
  );
  for (const root of resolvedRoots) {
    const rel = path.relative(root, filename);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
    const segments = rel.split(path.sep);
    if (segments.some((seg) => !seg || seg === '.' || seg === '..' || seg.startsWith('.') || skip.has(seg))) {
      return false;
    }
    let prefix = root;
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i];
      prefix = path.join(prefix, seg);
      if (blockedDirs.has(prefix)) return false;
      if (!includeService && (isServiceFolder(seg) || prefix === temp)) return false;
    }
    return true;
  }
  return false;
}

// Only server-issued tickets from the same scan can authorise a pair.
export function createMapDiscovery(getRoots = roots, trash = systemTrash,
  directory = path.join(os.homedir(), '.mindmapix', 'links-v1')) {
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
    const action = /^(trash|symlink|move)\/([a-f0-9-]+)\/([a-f0-9-]+)$/.exec(route);
    if (action) {
      const source = tickets.get(action[2]),
        keep = tickets.get(action[3]);
      const moving = action[1] === 'move';
      if (!trash && !moving) return end(501);
      if (scanning || editing) return end(429);
      if (
        !source ||
        !keep ||
        !source.scan ||
        source.scan !== keep.scan ||
        (!moving && source.hash !== keep.hash) ||
        source.filename === keep.filename ||
        (source.dev === keep.dev && source.ino === keep.ino)
      )
        return end(409);
      editing = true;
      try {
        const destination = moving ? await moveMap(source, keep, directory) : null;
        if (!moving) await replaceDuplicate(source, keep, action[1] === 'symlink', trash, directory);
        cache.delete(source.filename);
        for (const [id, entry] of tickets)
          if (entry.filename === source.filename) tickets.delete(id);
        if (destination) {
          cache.delete(destination);
          const ticket = randomUUID();
          tickets.set(ticket, { ...source, filename: destination });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ path: destination, ticket }));
        }
        return end(204);
      } catch (error) {
        if (error.dependent) {
          res.writeHead(423, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ dependent: error.dependent }));
        }
        if (error.recovery) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ recovery: error.recovery }));
        }
        if (moving && error.code === 'EEXIST') return end(412);
        if (moving && error.code === 'EXDEV') return end(422);
        return end(
          error.code === 'ENOSYS' || (error.code === 'ENOENT' && error.syscall?.startsWith('spawn'))
            ? 501
            : 409,
        );
      } finally {
        editing = false;
      }
    }
    if (route === 'verify') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (error) {
        return end(error.status || 400);
      }
      const { path: filename, scope, expectedHash } = body;
      const includeService = body.includeService === true;
      if (
        !['home', 'computer'].includes(scope) ||
        (expectedHash !== undefined &&
          (typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/.test(expectedHash)))
      ) {
        return end(400);
      }
      const probe = await loadProbe().catch(() => null);
      if (!probe) return end(503);
      const { candidate, inspectMap, maxBytes } = probe;
      if (
        !(await isAllowedDiscoveryPath(filename, scope, includeService, getRoots)) ||
        !candidate(path.basename(filename))
      ) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'invalid' }));
      }
      try {
        const stat = await fs.lstat(filename);
        if (!stat.isFile() || stat.size > maxBytes) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ status: 'invalid' }));
        }
        const { bytes, hash, stat: opened } = await readSafe(filename, maxBytes);
        const name = path.basename(filename);
        const info = inspectMap(name, bytes);
        if (!info) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ status: 'invalid' }));
        }
        const version = [opened.ino, opened.size, opened.mtimeMs, opened.ctimeMs].join(':');
        if (cache.size >= 20000) cache.delete(cache.keys().next().value);
        cache.set(filename, { version, info, hash });
        const ticket = randomUUID();
        tickets.set(ticket, {
          scan: null,
          links: null,
          dev: opened.dev,
          ino: opened.ino,
          filename,
          size: opened.size,
          hash,
          expires: Date.now() + 1800000,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            status: expectedHash && hash !== expectedHash ? 'changed' : 'unchanged',
            file: {
              ...info,
              ticket,
              manageable: false,
              verifiedOnly: true,
              path: filename,
              name,
              size: opened.size,
              birthtime: opened.birthtimeMs,
              modified: opened.mtimeMs,
              hash,
            },
          }),
        );
      } catch (error) {
        if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ status: 'missing' }));
        }
        res.writeHead(409, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'invalid' }));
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
    const links = new Map();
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
      const includeService = req.headers['x-mindmapix-include-service'] === '1';
      const temp = path.resolve(os.tmpdir());
      const stack = [...getRoots(route)];
      while (stack.length && !res.destroyed) {
        const folder = stack.pop();
        try {
          const dir = await fs.opendir(folder);
          folders++;
          for await (const item of dir) {
            if (res.destroyed) break;
            if (Date.now() - last > 240) progress();
            if (item.name.startsWith('.') || skip.has(item.name)) continue;
            const filename = path.join(folder, item.name);
            if (item.isSymbolicLink()) {
              // Inspect only the link text, never traverse linked directories.
              if (candidate(item.name)) {
                const target = await directTarget(filename).catch(() => null);
                if (target) {
                  if (!links.has(target)) links.set(target, []);
                  links.get(target).push(filename);
                }
              }
              continue;
            }
            if (item.isDirectory()) {
              if (!includeService && (isServiceFolder(item.name) || filename === temp)) continue;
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
                links,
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
                  birthtime: stat.birthtimeMs,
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
