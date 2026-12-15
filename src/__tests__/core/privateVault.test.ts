// @vitest-environment node
// SPDX-License-Identifier: Apache-2.0
import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { encode as cbor } from 'cborg';
import { digest, encode, utf8, random } from '../../plugins/thought-space/private/bytes';
import { register, authenticate } from '../../plugins/thought-space/private/passkey';
import {
  commit,
  Conflict,
  load,
  newEntry,
  pack,
  parseArchive,
  provision,
  recover,
  recoveryCode,
  unlock,
} from '../../plugins/thought-space/private/vault';

const signal = new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

// Only the WebAuthn transport and PRF provider are simulated. Sign and verify real ML-DSA bytes.
function authenticator() {
  const { secretKey, publicKey } = ml_dsa65.keygen();
  const raw = random(),
    prf = random();
  const origin = 'https://test.invalid';
  const config = {
    origin,
    uv: true,
    alg: -49,
    prf: true,
    corrupt: false,
    replay: false,
    rp: 'test.invalid',
    otherKey: false,
  };
  const challenges = new Set<string>();
  async function ceremony(request: { publicKey: { challenge: Uint8Array } }, create: boolean) {
    const challenge = encode(request.publicKey.challenge);
    expect(challenges.has(challenge)).toBe(false);
    challenges.add(challenge);
    const clientDataJSON = utf8(
      JSON.stringify({
        type: create ? 'webauthn.create' : 'webauthn.get',
        origin: config.origin,
        challenge: config.replay ? 'replay' : challenge,
      }),
    ).buffer;
    const cose = cbor(
      new Map<number, unknown>([
        [1, 7],
        [3, config.alg],
        [-1, publicKey],
      ]),
    );
    const data = new Uint8Array(create ? 55 + raw.length + cose.length : 37);
    data.set(await digest(utf8(config.rp)));
    data[32] = (create ? 64 : 0) | (config.uv ? 5 : 1);
    if (create) {
      data[54] = raw.length;
      data.set(raw, 55);
      data.set(cose, 55 + raw.length);
    }
    const signed = new Uint8Array([...data, ...(await digest(clientDataJSON))]);
    const signature = ml_dsa65.sign(signed, secretKey);
    if (config.corrupt) signature[10] ^= 1;
    const credential = config.otherKey ? random() : raw;
    return {
      type: 'public-key',
      id: encode(credential),
      rawId: credential.buffer,
      response: {
        clientDataJSON,
        authenticatorData: data.buffer,
        signature: signature.buffer,
        getAuthenticatorData: () => data.buffer,
      },
      getClientExtensionResults: () => ({
        prf: config.prf
          ? create
            ? { enabled: true }
            : { results: { first: prf.slice().buffer } }
          : {},
      }),
    };
  }
  const create = vi.fn((req) => ceremony(req, true)),
    get = vi.fn((req) => ceremony(req, false));
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('top', globalThis);
  vi.stubGlobal('PublicKeyCredential', class {});
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { credentials: { create, get } });
  vi.stubGlobal('location', new URL(origin));
  return { config, create, get, prf };
}

it('registers only ML-DSA-65 with UV and reopens with a new signed challenge and the same PRF input', async () => {
  const { create, get, prf } = authenticator();
  const binding = await register(signal);
  expect(create.mock.calls[0][0].publicKey.pubKeyCredParams).toEqual([
    { type: 'public-key', alg: -49 },
  ]);
  for (let i = 0; i < 2; i++) expect(await authenticate(binding, signal)).toEqual(prf);
  expect(get.mock.calls[0][0].publicKey.extensions).toEqual(
    get.mock.calls[1][0].publicKey.extensions,
  );
  expect(get.mock.calls[1][0].publicKey.userVerification).toBe('required');
});

it('rejects classical registration, missing PRF and cancelled assertions', async () => {
  const { config, get } = authenticator();
  config.alg = -7;
  await expect(register(signal)).rejects.toThrow();
  config.alg = -49;
  config.prf = false;
  await expect(register(signal)).rejects.toThrow();
  config.prf = true;
  const binding = await register(signal);
  get.mockRejectedValueOnce(new DOMException('cancel', 'NotAllowedError'));
  await expect(authenticate(binding, signal)).rejects.toThrow();
});
it.each([
  { uv: false },
  { origin: 'https://other.invalid' },
  { rp: 'other.invalid' },
  { corrupt: true },
  { prf: false },
  { replay: true },
  { otherKey: true },
])('rejects invalid assertion %j', async (change) => {
  const { config } = authenticator();
  const binding = await register(signal);
  Object.assign(config, change);
  await expect(authenticate(binding, signal)).rejects.toThrow();
});

async function sample() {
  const { prf } = authenticator();
  const binding = await register(signal);
  const code = await recoveryCode();
  const items = [
    {
      ...newEntry('MAP_MARKER', ['NODE_A', 'NODE_B']),
      title: 'PRIVATE_TITLE',
      text: 'PRIVATE_TEXT',
    },
    { ...newEntry('', []), text: 'Личный мем' },
  ];
  const source = await provision(binding, prf.slice(), code, items);
  return { prf, code, source, items, binding };
}

it('keeps labels, IDs, relations, code and secrets out of storage and restores under independent credentials', async () => {
  const { source, items, code, prf } = await sample();
  for (const marker of [
    'PRIVATE_TITLE',
    'PRIVATE_TEXT',
    'MAP_MARKER',
    'NODE_A',
    'NODE_B',
    items[0].id,
    code,
    encode(prf),
  ])
    expect(source).not.toContain(marker);
  const session = await unlock(source, prf.slice());
  expect(session.entries).toEqual(items);
  const restored = await recover(source, code);
  expect(restored.entries).toEqual(items);
  const second = authenticator();
  const backup = await provision(
    await register(signal),
    second.prf.slice(),
    await recoveryCode(),
    restored.entries,
  );
  expect((await unlock(backup, second.prf)).entries).toEqual(items);
  await expect(unlock(backup, prf.slice())).rejects.toThrow();
  await expect(recover(backup, code)).rejects.toThrow();
  await expect(recover(source, await recoveryCode())).rejects.toThrow();
  await expect(unlock(source, random())).rejects.toThrow();
});

it('rejects modified headers, substitution, truncation and changed ciphertext before returning any text', async () => {
  const { source, prf, code } = await sample();
  const file = parseArchive(source);
  const [a, b] = file.records;
  const damaged = [
    { ...file, records: [a] },
    { ...file, records: [b, a] },
    { ...file, records: [b, b] },
    { ...file, records: [a.slice(0, -4) + 'AAAA', b] },
    { ...file, header: { ...file.header, passkey: 'altered' } },
    { ...file, index: file.index.slice(0, -5) + 'AAAAA' },
  ];
  for (const data of damaged) {
    await expect(unlock(JSON.stringify(data), prf.slice())).rejects.toThrow();
    await expect(recover(JSON.stringify(data), code)).rejects.toThrow();
  }
});

it('atomically stores ciphertext, rejects a racing tab and retains the last committed version on abort', async () => {
  const { source, prf, items } = await sample();
  expect(await load()).toBeUndefined();
  await commit(undefined, source);
  const s = await unlock(source, prf.slice());
  const next = await pack(s.key, s.archive.header, items);
  expect(next).not.toEqual(source);
  await expect(commit(source, next, AbortSignal.abort())).rejects.toThrow();
  expect(await load()).toEqual(source);
  await commit(source, next);
  await expect(commit(source, source)).rejects.toBeInstanceOf(Conflict);
  expect((await unlock((await load())!, prf)).entries).toEqual(items);
});
