// @vitest-environment node
// SPDX-License-Identifier: MIT
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encode as cborEncode } from 'cborg';
import { createEmptyMapDocument } from '../../core/model/document';
import { decodeOmxArchive, encodeOmxArchive } from '../../io/omx/omxCodec';
import {
  DEFAULT_PBKDF2_ITERATIONS,
  ENCRYPTED_OMX_MAGIC,
  EncryptedOmxAuthError,
  EncryptedOmxError,
  EncryptedOmxFormatError,
  addPasskeyEnvelopeWithPassword,
  decryptOmxWithPasskeyPrf,
  decryptOmxWithPassword,
  encodeBase64Url,
  encryptOmxPayload,
  inspectEncryptedOmxHeader,
  isEncryptedOmx,
  randomBytes,
  reencryptOmxWithFileKey,
  rotateEncryptedOmxKeys,
  sha256,
  utf8Bytes,
} from '../../io/omx/encryptedOmx';
import {
  authenticateOmxPasskey,
  derToP1363,
  findMatchingPasskeys,
  omxPasskeyAvailability,
  registerOmxPasskey,
} from '../../io/omx/omxPasskey';
import { inspectMap } from '../../../bin/map-probe.mjs';

const signal = new AbortController().signal;

afterEach(() => {
  vi.unstubAllGlobals();
});

function p1363ToDer(sig64: Uint8Array): Uint8Array {
  const encodeInt = (part: Uint8Array) => {
    let i = 0;
    while (i < part.length - 1 && part[i] === 0) i++;
    const trimmed = part.subarray(i);
    const needZero = (trimmed[0]! & 0x80) !== 0;
    const out = new Uint8Array(2 + (needZero ? 1 : 0) + trimmed.length);
    out[0] = 0x02;
    out[1] = trimmed.length + (needZero ? 1 : 0);
    if (needZero) {
      out[2] = 0x00;
      out.set(trimmed, 3);
    } else {
      out.set(trimmed, 2);
    }
    return out;
  };
  const r = encodeInt(sig64.subarray(0, 32));
  const s = encodeInt(sig64.subarray(32, 64));
  const out = new Uint8Array(2 + r.length + s.length);
  out[0] = 0x30;
  out[1] = r.length + s.length;
  out.set(r, 2);
  out.set(s, 2 + r.length);
  return out;
}

// Real ECDSA P-256 keygen/sign/verify via Web Crypto; only WebAuthn transport and PRF output are simulated.
async function mockEs256Authenticator(origin = 'http://localhost:5173') {
  const url = new URL(origin);
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const x = rawPub.subarray(1, 33);
  const y = rawPub.subarray(33, 65);
  const rawId = randomBytes(32);
  const prfSecret = randomBytes(32);

  const config = {
    origin,
    rpId: url.hostname,
    alg: -7,
    uv: true,
    bsWithoutBe: false,
    prfEnabled: true,
    prfBytes: 32,
    replay: false,
    corruptSig: false,
    otherKey: false,
  };
  const seenChallenges = new Set<string>();

  async function ceremony(req: { publicKey: { challenge: Uint8Array } }, isCreate: boolean) {
    const challB64 = encodeBase64Url(req.publicKey.challenge);
    expect(seenChallenges.has(challB64)).toBe(false);
    seenChallenges.add(challB64);

    const clientDataJSON = utf8Bytes(
      JSON.stringify({
        type: isCreate ? 'webauthn.create' : 'webauthn.get',
        origin: config.origin,
        challenge: config.replay ? 'replayed-challenge' : challB64,
      }),
    ).buffer;

    const cose = cborEncode(
      new Map<number, unknown>([
        [1, 2],
        [3, config.alg],
        [-1, 1],
        [-2, x],
        [-3, y],
      ]),
    );

    const authData = new Uint8Array(isCreate ? 55 + rawId.length + cose.length : 37);
    authData.set(await sha256(utf8Bytes(config.rpId)), 0);
    authData[32] =
      (isCreate ? 64 : 0) | (config.uv ? 5 : 1) | (config.bsWithoutBe ? 16 : 0);
    if (isCreate) {
      authData[54] = rawId.length;
      authData.set(rawId, 55);
      authData.set(cose, 55 + rawId.length);
    }

    const clientHash = await sha256(clientDataJSON);
    const msg = new Uint8Array(authData.length + clientHash.length);
    msg.set(authData, 0);
    msg.set(clientHash, authData.length);
    const p1363 = new Uint8Array(
      await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, msg),
    );
    const der = p1363ToDer(p1363);
    if (config.corruptSig) der[der.length - 1]! ^= 1;

    const credBytes = config.otherKey ? randomBytes(32) : rawId;
    const prfOut = prfSecret.slice(0, config.prfBytes);
    return {
      type: 'public-key',
      id: encodeBase64Url(credBytes),
      rawId: credBytes.buffer,
      response: {
        clientDataJSON,
        authenticatorData: authData.buffer,
        signature: der.buffer,
        getAuthenticatorData: () => authData.buffer,
      },
      getClientExtensionResults: () => ({
        prf: config.prfEnabled
          ? isCreate
            ? { enabled: true }
            : { results: { first: prfOut.buffer } }
          : {},
      }),
    };
  }

  function activate() {
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('top', globalThis);
    vi.stubGlobal('PublicKeyCredential', class {});
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('location', url);
    vi.stubGlobal('navigator', {
      credentials: {
        create: vi.fn((req) => ceremony(req, true)),
        get: vi.fn((req) => ceremony(req, false)),
      },
    });
  }

  activate();
  return { config, prfSecret, activate };
}

function makeSampleOmx() {
  const doc = createEmptyMapDocument('SECRET_MAP_TITLE_99');
  const rootId = doc.rootIds[0]!;
  doc.nodes[rootId]!.text = 'CONFIDENTIAL_ROOT_NODE_TEXT';
  doc.nodes[rootId]!.attachments.notesHtml = '<p>TOP_SECRET_NOTE_BODY</p>';
  doc.assets['asset-secret-1'] = {
    id: 'asset-secret-1',
    mimeType: 'image/png',
    byteSize: 4,
    originalName: 'secret.png',
  };
  doc.nodes[rootId]!.attachments.attachedFiles = [
    {
      id: 'att-1',
      assetId: 'asset-secret-1',
      name: 'secret.png',
      mimeType: 'image/png',
      byteSize: 4,
    },
  ];
  const assetBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const omxZip = encodeOmxArchive(doc, { 'asset-secret-1': assetBytes });
  return { doc, assetBytes, omxZip };
}

describe('encryptedOmx container & ES256+PRF multi-domain passkeys', () => {
  it('encrypts and decrypts .omx with binary assets, NFC password normalization, and zero plaintext leaks', async () => {
    const { doc, assetBytes, omxZip } = makeSampleOmx();
    const nfdPassword = 'секретныи\u0306-пароль-2026'; // NFD 'й'
    const nfcPassword = 'секретный-пароль-2026'; // NFC 'й'

    const { bytes, header, fileKey } = await encryptOmxPayload(omxZip, {
      password: nfdPassword,
    });

    expect(isEncryptedOmx(bytes)).toBe(true);
    expect(header.password.iterations).toBe(DEFAULT_PBKDF2_ITERATIONS);
    expect(() => decodeOmxArchive(bytes)).toThrow(EncryptedOmxError);

    // Zero plaintext markers in container bytes
    const rawLatin = new TextDecoder('latin1').decode(bytes);
    for (const marker of [
      'SECRET_MAP_TITLE_99',
      'CONFIDENTIAL_ROOT_NODE_TEXT',
      'TOP_SECRET_NOTE_BODY',
      doc.id,
      doc.rootIds[0]!,
      'asset-secret-1',
      nfcPassword,
    ]) {
      expect(rawLatin).not.toContain(marker);
    }

    // Decrypt using NFC form of the same password
    const opened = await decryptOmxWithPassword(bytes, nfcPassword);
    const decoded = decodeOmxArchive(opened.omxZipBytes);
    expect(decoded.document.meta.title).toBe('SECRET_MAP_TITLE_99');
    expect(decoded.document.nodes[doc.rootIds[0]!]!.text).toBe('CONFIDENTIAL_ROOT_NODE_TEXT');
    expect(decoded.assetBlobs['asset-secret-1']).toEqual(assetBytes);

    // Re-encrypt on ⌘S rotates payloadSalt and iv while preserving password unlock
    const resaved = await reencryptOmxWithFileKey(omxZip, header, fileKey);
    expect(resaved.header.payloadSalt).not.toBe(header.payloadSalt);
    expect(resaved.header.iv).not.toBe(header.iv);
    expect(resaved.header.vaultId).toBe(header.vaultId);
    const reopened = await decryptOmxWithPassword(resaved.bytes, nfcPassword);
    expect(decodeOmxArchive(reopened.omxZipBytes).document.id).toBe(doc.id);

    // map-probe detects MMXE gracefully without leaking node counts
    expect(inspectMap('VaultMap.omx', bytes)).toEqual({ title: 'VaultMap', encrypted: true });
    expect(inspectMap('Broken.omx', bytes.subarray(0, 20))).toBeNull();
  });

  it('supports multi-domain Passkeys (localhost + vedariy.github.io) on one file and flags 127.0.0.1 as password-only', async () => {
    const { doc, omxZip } = makeSampleOmx();
    const password = 'cross-domain-password';

    // 1. Encrypt on http://localhost:5173 with Passkey A
    const localAuth = await mockEs256Authenticator('http://localhost:5173');
    const regLocal = await registerOmxPasskey(signal);
    const created = await encryptOmxPayload(omxZip, {
      password,
      passkeys: [regLocal],
    });
    expect(findMatchingPasskeys(created.header)).toHaveLength(1);

    // 2. Open same file on https://vedariy.github.io/mindmapix/
    const prodAuth = await mockEs256Authenticator('https://vedariy.github.io');
    expect(findMatchingPasskeys(created.header)).toHaveLength(0);
    const openedByPw = await decryptOmxWithPassword(created.bytes, password);
    expect(decodeOmxArchive(openedByPw.omxZipBytes).document.id).toBe(doc.id);

    // 3. Add Passkey B for https://vedariy.github.io without losing localhost Passkey A
    const regProd = await registerOmxPasskey(signal);
    const withTwoDomains = await addPasskeyEnvelopeWithPassword(
      omxZip,
      created.header,
      password,
      regProd,
    );
    expect(withTwoDomains.header.passkeys).toHaveLength(2);
    expect(findMatchingPasskeys(withTwoDomains.header).map((p) => p.binding.origin)).toEqual([
      'https://vedariy.github.io',
    ]);

    // 4. Unlock on https://vedariy.github.io via Passkey B
    const prfProd = await authenticateOmxPasskey(regProd.binding, signal);
    const unlockedProd = await decryptOmxWithPasskeyPrf(
      withTwoDomains.bytes,
      regProd.binding.id,
      prfProd,
    );
    expect(decodeOmxArchive(unlockedProd.omxZipBytes).document.id).toBe(doc.id);

    // 5. Switch back to http://localhost:5173 — Passkey A STILL unlocks the exact same file!
    localAuth.activate();
    expect(findMatchingPasskeys(withTwoDomains.header).map((p) => p.binding.origin)).toEqual([
      'http://localhost:5173',
    ]);
    const prfLocal = await authenticateOmxPasskey(regLocal.binding, signal);
    const unlockedLocal = await decryptOmxWithPasskeyPrf(
      withTwoDomains.bytes,
      regLocal.binding.id,
      prfLocal,
    );
    expect(decodeOmxArchive(unlockedLocal.omxZipBytes).document.id).toBe(doc.id);

    // 6. On 127.0.0.1, WebAuthn is cleanly reported as ip-host while password works
    await mockEs256Authenticator('http://127.0.0.1:5173');
    expect(omxPasskeyAvailability()).toEqual({ ok: false, reason: 'ip-host' });
    const unlockedIp = await decryptOmxWithPassword(withTwoDomains.bytes, password);
    expect(decodeOmxArchive(unlockedIp.omxZipBytes).document.id).toBe(doc.id);

    // 7. Key rotation invalidates old password and old passkeys
    prodAuth.activate();
    const rotated = await rotateEncryptedOmxKeys(omxZip, { password: 'brand-new-password-2026' });
    expect(rotated.header.vaultId).not.toBe(withTwoDomains.header.vaultId);
    await expect(decryptOmxWithPassword(rotated.bytes, password)).rejects.toThrow(
      EncryptedOmxAuthError,
    );
    await expect(
      decryptOmxWithPasskeyPrf(rotated.bytes, regProd.binding.id, prodAuth.prfSecret.slice()),
    ).rejects.toThrow(EncryptedOmxAuthError);
  });

  it('rejects tampered headers, tampered ciphertext, wrong passwords, and invalid KDF bounds', async () => {
    const { omxZip } = makeSampleOmx();
    const { bytes, header } = await encryptOmxPayload(omxZip, { password: 'valid-password-123' });

    // Wrong password
    await expect(decryptOmxWithPassword(bytes, 'wrong-password-123')).rejects.toThrow(
      EncryptedOmxAuthError,
    );

    // Corrupted ciphertext byte
    const badCipher = bytes.slice();
    badCipher[badCipher.length - 1]! ^= 0xff;
    await expect(decryptOmxWithPassword(badCipher, 'valid-password-123')).rejects.toThrow(
      EncryptedOmxAuthError,
    );

    // Tampered header JSON (still valid JSON + valid length, but modified iterations -> breaks AAD!)
    const headerLen = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
      ENCRYPTED_OMX_MAGIC.byteLength,
      false,
    );
    const modifiedHeader = {
      ...header,
      password: { ...header.password, iterations: header.password.iterations + 1 },
    };
    const modJson = utf8Bytes(JSON.stringify(modifiedHeader));
    const modBytes = new Uint8Array(
      ENCRYPTED_OMX_MAGIC.byteLength + 4 + modJson.byteLength + (bytes.length - 10 - headerLen),
    );
    modBytes.set(ENCRYPTED_OMX_MAGIC, 0);
    new DataView(modBytes.buffer).setUint32(ENCRYPTED_OMX_MAGIC.byteLength, modJson.byteLength, false);
    modBytes.set(modJson, 10);
    modBytes.set(bytes.subarray(10 + headerLen), 10 + modJson.byteLength);
    await expect(decryptOmxWithPassword(modBytes, 'valid-password-123')).rejects.toThrow(
      EncryptedOmxAuthError,
    );

    // Too low iterations rejected before running PBKDF2
    const lowIterHeader = {
      ...header,
      password: { ...header.password, iterations: 1000 },
    };
    const lowJson = utf8Bytes(JSON.stringify(lowIterHeader));
    const lowBytes = new Uint8Array(10 + lowJson.byteLength + 32);
    lowBytes.set(ENCRYPTED_OMX_MAGIC, 0);
    new DataView(lowBytes.buffer).setUint32(6, lowJson.byteLength, false);
    lowBytes.set(lowJson, 10);
    expect(() => inspectEncryptedOmxHeader(lowBytes)).toThrow(EncryptedOmxFormatError);
  });

  it('rejects invalid ES256 assertions, non-ES256 alg, missing PRF, bad flags, and malformed DER', async () => {
    const auth = await mockEs256Authenticator('http://localhost:5173');
    auth.config.alg = -257; // RS256
    await expect(registerOmxPasskey(signal)).rejects.toThrow();
    auth.config.alg = -7;
    auth.config.prfEnabled = false;
    await expect(registerOmxPasskey(signal)).rejects.toThrow();
    auth.config.prfEnabled = true;

    const { binding } = await registerOmxPasskey(signal);

    for (const mutation of [
      { uv: false },
      { bsWithoutBe: true },
      { origin: 'https://evil.invalid' },
      { rpId: 'evil.invalid' },
      { replay: true },
      { corruptSig: true },
      { otherKey: true },
      { prfEnabled: false },
      { prfBytes: 16 },
    ]) {
      const fresh = await mockEs256Authenticator('http://localhost:5173');
      const registered = await registerOmxPasskey(signal);
      Object.assign(fresh.config, mutation);
      await expect(authenticateOmxPasskey(registered.binding, signal)).rejects.toThrow();
    }

    // Strict DER parser rejections
    expect(() => derToP1363(new Uint8Array([0x30, 0x06, 0x02, 0x01, 0x00, 0x02, 0x01, 0x01]))).toThrow();
    expect(() => derToP1363(new Uint8Array([0x30, 0x07, 0x02, 0x02, 0x00, 0x01, 0x02, 0x01, 0x01]))).toThrow();
    expect(binding.alg).toBe(-7);
  });
});
