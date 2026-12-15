// SPDX-License-Identifier: Apache-2.0
import { openDB } from 'idb';
import { type Bytes, check, decode, encode, random, utf8, readJson, digest } from './bytes';
import type { Binding } from './passkey';

const format = 'mindmapix-private-1';
export const maxArchive = 8 * 1024 * 1024;
export interface Entry {
  id: string;
  title: string;
  text: string;
  map: string;
  nodes: string[];
}
interface Header {
  format: typeof format;
  id: string;
  binding: Binding;
  passkey: string;
  recovery: string;
}
interface Archive {
  header: Header;
  index: string;
  records: string[];
}
export interface Session {
  key: CryptoKey;
  entries: Entry[];
  archive: Archive;
  source: string;
}

export function newEntry(map: string, nodes: string[]): Entry {
  return { id: encode(random(16)), title: '', text: '', map, nodes };
}

function validate(entry: Entry) {
  decode(entry.id, 16);
  check(
    typeof entry.title === 'string' &&
      typeof entry.text === 'string' &&
      typeof entry.map === 'string' &&
      Array.isArray(entry.nodes) &&
      entry.nodes.every((n) => typeof n === 'string' && n.length > 0),
  );
}

async function importSecret(secret: Bytes) {
  check(secret.length === 32);
  try {
    return await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  } finally {
    secret.fill(0);
  }
}

// Each seal gets an independent subkey, even if two tabs fork the same archive.
// Bound HKDF info even for multi-kilobyte ML-DSA headers. GCM authenticates the full context.
const derive = async (key: CryptoKey, salt: Bytes, info: Bytes) =>
  crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: await digest(info) },
    key,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

async function seal(key: CryptoKey, context: unknown[], data: Bytes) {
  const info = utf8(JSON.stringify([format, ...context]));
  const salt = random(),
    iv = random(12);
  try {
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: info, tagLength: 128 },
      await derive(key, salt, info),
      data,
    );
    return [encode(salt), encode(iv), encode(new Uint8Array(cipher))].join('.');
  } finally {
    data.fill(0);
  }
}

async function unseal(key: CryptoKey, context: unknown[], box: string) {
  const info = utf8(JSON.stringify([format, ...context]));
  const parts = box.split('.');
  check(parts.length === 3);
  const [salt, iv, cipher] = parts;
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(iv, 12), additionalData: info, tagLength: 128 },
    await derive(key, decode(salt, 32), info),
    decode(cipher),
  );
}

export async function recoveryCode() {
  const secret = random();
  const checksum = (await digest(secret)).slice(0, 4);
  return encode(secret) + '.' + encode(checksum);
}
async function fromCode(code: string) {
  const parts = code.trim().split('.');
  const secret = decode(parts[0], 32);
  check(parts.length === 2 && encode((await digest(secret)).slice(0, 4)) === parts[1]);
  return importSecret(secret);
}

// The editor replaces an Entry on every change. Reuse unchanged ciphertext only
// within that unlocked session. No cache lives in the map or outside the panel.
export type RecordCache = WeakMap<Entry, { revision: string; secret: string; box: string }>;

// Only the authenticated, encrypted index contains record IDs, revisions and data keys.
export async function pack(
  key: CryptoKey,
  header: Header,
  entries: Entry[],
  cache?: RecordCache,
): Promise<string> {
  const manifest = [];
  const records = [];
  for (const item of entries) {
    validate(item);
    let record = cache?.get(item);
    if (!record) {
      const revision = encode(random(16));
      const raw = random();
      const secret = encode(raw);
      const box = await seal(
        await importSecret(raw),
        ['entry', header.id, item.id, revision],
        utf8(JSON.stringify(item)),
      );
      record = { revision, secret, box };
      cache?.set(item, record);
    }
    manifest.push([item.id, record.revision, record.secret]);
    records.push(record.box);
  }
  const index = await seal(key, ['index', header], utf8(JSON.stringify(manifest)));
  const source = JSON.stringify({ header, index, records });
  check(source.length <= maxArchive);
  return source;
}

export function parseArchive(source: string): Archive {
  check(source.length <= maxArchive);
  const file = JSON.parse(source) as Archive;
  check(
    file.header.format === format &&
      Array.isArray(file.records) &&
      typeof file.header.binding.origin === 'string',
  );
  decode(file.header.id, 16);
  return file;
}

async function read(source: string, key: CryptoKey): Promise<Session> {
  const archive = parseArchive(source);
  const { header, records, index } = archive;
  const manifest = readJson(await unseal(key, ['index', header], index));
  check(Array.isArray(manifest) && manifest.length === records.length);
  const entries: Entry[] = [];
  const ids = new Set<string>();
  for (const [i, record] of records.entries()) {
    const [id, revision, raw] = manifest[i];
    const dek = await importSecret(decode(raw, 32));
    const entry: Entry = readJson(await unseal(dek, ['entry', header.id, id, revision], record));
    validate(entry);
    check(entry.id === id && !ids.has(id));
    ids.add(id);
    entries.push(entry);
  }
  return { key, entries, archive, source };
}

export async function recover(source: string, code: string) {
  const { header } = parseArchive(source);
  const raw = await unseal(await fromCode(code), ['recovery', header.id], header.recovery);
  return read(source, await importSecret(new Uint8Array(raw)));
}

export async function unlock(source: string, prf: Bytes) {
  const { header } = parseArchive(source);
  const raw = await unseal(
    await importSecret(prf),
    ['passkey', header.id, header.binding],
    header.passkey,
  );
  return read(source, await importSecret(new Uint8Array(raw)));
}

// Recovery provisions an independent vault and passkey. Old backups keep their original keys.
export async function provision(binding: Binding, prf: Bytes, code: string, entries: Entry[] = []) {
  const id = encode(random(16)),
    raw = random();
  const passkey = await seal(await importSecret(prf), ['passkey', id, binding], raw.slice());
  const recovery = await seal(await fromCode(code), ['recovery', id], raw.slice());
  const header: Header = { format, id, binding, passkey, recovery };
  const source = await pack(await importSecret(raw), header, entries);
  await recover(source, code);
  return source;
}

const database = () =>
  openDB('mindmapix-private', 1, {
    upgrade(db) {
      db.createObjectStore('vault');
    },
  });
export async function load(): Promise<string | undefined> {
  const db = await database();
  try {
    return await db.get('vault', 'current');
  } finally {
    db.close();
  }
}

export class Conflict extends Error {}
export async function commit(previous: string | undefined, source: string, signal?: AbortSignal) {
  const db = await database();
  try {
    const tx = db.transaction('vault', 'readwrite');
    const current = await tx.store.get('current');
    if (current !== previous) throw new Conflict();
    signal?.throwIfAborted();
    await Promise.all([tx.store.put(source, 'current'), tx.done]);
  } finally {
    db.close();
  }
}
