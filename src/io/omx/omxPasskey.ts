// SPDX-License-Identifier: MIT
import { decodeFirst } from 'cborg';
import {
  type Bytes,
  type EncryptedOmxHeader,
  type PasskeyEnvelope,
  type PasskeyEnvelopeBinding,
  decodeBase64Url,
  encodeBase64Url,
  randomBytes,
  sha256,
  toOwnBytes,
  utf8Bytes,
} from './encryptedOmx';

const ES256_ALG = -7;

export type OmxPasskeyUnavailabilityReason = 'insecure' | 'iframe' | 'ip-host' | 'unsupported';

export function isIpLiteralHostname(hostname: string): boolean {
  if (!hostname) return true;
  if (hostname.includes(':')) return true; // IPv6 literal
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
}

export function omxPasskeyAvailability(): {
  ok: boolean;
  reason?: OmxPasskeyUnavailabilityReason;
} {
  if (typeof window === 'undefined') return { ok: false, reason: 'unsupported' };
  if (!window.isSecureContext) return { ok: false, reason: 'insecure' };
  let isTop = false;
  try {
    isTop = window.top === window;
  } catch {
    isTop = false;
  }
  if (!isTop) return { ok: false, reason: 'iframe' };
  if (isIpLiteralHostname(location.hostname)) return { ok: false, reason: 'ip-host' };
  if (
    !globalThis.crypto?.subtle ||
    !window.PublicKeyCredential ||
    typeof navigator.credentials?.create !== 'function' ||
    typeof navigator.credentials?.get !== 'function'
  ) {
    return { ok: false, reason: 'unsupported' };
  }
  return { ok: true };
}

export function omxPasskeyAvailable(): boolean {
  return omxPasskeyAvailability().ok;
}

export function describePasskeyUnavailable(reason?: OmxPasskeyUnavailabilityReason): string {
  switch (reason) {
    case 'ip-host':
      return 'Браузерный WebAuthn запрещает IP-адреса (127.0.0.1). Для Passkey откройте http://localhost или HTTPS-домен; здесь работает пароль.';
    case 'insecure':
      return 'Passkey доступен только по HTTPS или на localhost. Здесь работает пароль.';
    case 'iframe':
      return 'Passkey отключён внутри встроенного фрейма. Откройте приложение напрямую в окне браузера.';
    default:
      return 'WebAuthn недоступен в этом браузере. Используйте пароль.';
  }
}

export function canUsePasskeyBinding(binding: PasskeyEnvelopeBinding): boolean {
  return (
    omxPasskeyAvailable() &&
    location.origin === binding.origin &&
    location.hostname === binding.rpId &&
    binding.alg === ES256_ALG
  );
}

export function findMatchingPasskeys(header: EncryptedOmxHeader): PasskeyEnvelope[] {
  return (header.passkeys ?? []).filter((entry) => canUsePasskeyBinding(entry.binding));
}

function check(ok: unknown, message = 'Проверка Passkey не пройдена.'): asserts ok {
  if (!ok) throw new Error(message);
}

function readJson(data: ArrayBuffer): Record<string, unknown> {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)) as Record<
    string,
    unknown
  >;
}

async function verifyContext(
  credential: PublicKeyCredential,
  challenge: string,
  authData: Uint8Array,
  expectedRpId: string,
  registration: boolean,
): Promise<void> {
  const client = readJson(credential.response.clientDataJSON);
  check(
    credential.type === 'public-key' &&
      credential.id === encodeBase64Url(new Uint8Array(credential.rawId)) &&
      client.type === (registration ? 'webauthn.create' : 'webauthn.get') &&
      client.challenge === challenge &&
      client.origin === location.origin &&
      !client.crossOrigin &&
      !client.topOrigin &&
      authData.length >= (registration ? 55 : 37),
  );
  const expectedRpHash = encodeBase64Url(await sha256(utf8Bytes(expectedRpId)));
  check(encodeBase64Url(authData.subarray(0, 32)) === expectedRpHash);
  const flags = authData[32]!;
  check((flags & 5) === 5 && !!(flags & 64) === registration);
  check(!(flags & 16) || !!(flags & 8)); // BS implies BE
}

function readDerInteger32(der: Uint8Array, offset: number): { bytes: Uint8Array; next: number } {
  check(offset + 2 <= der.length && der[offset] === 0x02, 'Некорректный формат DER-подписи.');
  const len = der[offset + 1]!;
  const start = offset + 2;
  const end = start + len;
  check(len >= 1 && len <= 33 && end <= der.length, 'Некорректная длина компоненты DER-подписи.');
  const slice = der.subarray(start, end);
  // Strict canonical DER integer: positive, minimal leading zero only when MSB is set.
  check((slice[0]! & 0x80) === 0, 'Отрицательное целое в DER-подписи.');
  if (slice.length > 1 && slice[0] === 0x00) {
    check((slice[1]! & 0x80) !== 0, 'Избыточный ведущий ноль в DER-подписи.');
  }
  const raw = slice[0] === 0x00 ? slice.subarray(1) : slice;
  check(raw.length >= 1 && raw.length <= 32, 'Компонента P-256 превышает 32 байта.');
  check(raw.some((b) => b !== 0), 'Нулевая компонента в подписи.');
  const padded = new Uint8Array(32);
  padded.set(raw, 32 - raw.length);
  return { bytes: padded, next: end };
}

/**
 * Конвертирует ASN.1 DER подпись ECDSA P-256 (WebAuthn) в 64-байтный IEEE P1363 (Web Crypto).
 */
export function derToP1363(der: Uint8Array): Bytes {
  check(der.length >= 8 && der[0] === 0x30, 'Некорректный ASN.1 SEQUENCE в подписи.');
  const seqLen = der[1]!;
  check((seqLen & 0x80) === 0 && 2 + seqLen === der.length, 'Некорректная длина DER-подписи.');
  const r = readDerInteger32(der, 2);
  const s = readDerInteger32(der, r.next);
  check(s.next === der.length, 'Лишние байты в DER-подписи.');
  const out = new Uint8Array(64);
  out.set(r.bytes, 0);
  out.set(s.bytes, 32);
  return out;
}

async function importP256VerifyKey(publicKeyB64: string): Promise<CryptoKey> {
  const raw = decodeBase64Url(publicKeyB64, 65);
  check(raw[0] === 0x04, 'Ожидался несжатый открытый ключ P-256.');
  return crypto.subtle.importKey('raw', raw, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'verify',
  ]);
}

export async function authenticateOmxPasskey(
  binding: PasskeyEnvelopeBinding,
  signal: AbortSignal,
): Promise<Bytes> {
  check(canUsePasskeyBinding(binding), 'Passkey недоступен на этом адресе сайта.');
  const challenge = randomBytes(32);
  const credential = (await navigator.credentials.get({
    signal,
    publicKey: {
      challenge,
      rpId: binding.rpId,
      userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: decodeBase64Url(binding.id) }],
      extensions: { prf: { eval: { first: decodeBase64Url(binding.prfInput, 32) } } },
    },
  })) as PublicKeyCredential | null;
  signal.throwIfAborted();
  check(credential && credential.id === binding.id, 'Выбран другой Passkey.');

  const response = credential.response as AuthenticatorAssertionResponse;
  const authData = toOwnBytes(new Uint8Array(response.authenticatorData));
  await verifyContext(credential, encodeBase64Url(challenge), authData, binding.rpId, false);

  const clientHash = await sha256(response.clientDataJSON);
  const signedMessage = new Uint8Array(authData.byteLength + clientHash.byteLength);
  signedMessage.set(authData, 0);
  signedMessage.set(clientHash, authData.byteLength);

  const verifyKey = await importP256VerifyKey(binding.publicKey);
  const p1363Sig = derToP1363(new Uint8Array(response.signature));
  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    verifyKey,
    p1363Sig,
    signedMessage,
  );
  check(valid, 'Подпись ES256 не прошла проверку.');

  const prfFirst = credential.getClientExtensionResults().prf?.results?.first;
  check(
    prfFirst instanceof ArrayBuffer && prfFirst.byteLength === 32,
    'Ключ не вернул 32-байтный секрет WebAuthn PRF.',
  );
  signal.throwIfAborted();
  return toOwnBytes(new Uint8Array(prfFirst));
}

export async function registerOmxPasskey(
  signal: AbortSignal,
): Promise<{ binding: PasskeyEnvelopeBinding; prf: Bytes }> {
  const avail = omxPasskeyAvailability();
  check(avail.ok, describePasskeyUnavailable(avail.reason));
  const challenge = randomBytes(32);
  const userId = randomBytes(32);
  const rpId = location.hostname;

  const credential = (await navigator.credentials.create({
    signal,
    publicKey: {
      challenge,
      rp: { name: 'MindMapix', id: rpId },
      user: {
        id: userId,
        name: `MindMapix Safe ${encodeBase64Url(userId).slice(0, 8)}`,
        displayName: 'Зашифрованная карта',
      },
      pubKeyCredParams: [{ type: 'public-key', alg: ES256_ALG }],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      extensions: { prf: {} },
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;
  signal.throwIfAborted();
  check(
    credential && credential.getClientExtensionResults().prf?.enabled === true,
    'Выбранный аутентификатор не поддерживает расширение WebAuthn PRF.',
  );

  const response = credential.response as AuthenticatorAttestationResponse;
  const authData = toOwnBytes(new Uint8Array(response.getAuthenticatorData()));
  await verifyContext(credential, encodeBase64Url(challenge), authData, rpId, true);

  // authData = rpIdHash(32) | flags(1) | signCount(4) | AAGUID(16) | credIdLen(2) | credId | COSE | extensions?
  const credIdLen = authData[53]! * 256 + authData[54]!;
  check(
    credIdLen > 0 &&
      credIdLen <= 1023 &&
      55 + credIdLen < authData.length &&
      encodeBase64Url(authData.subarray(55, 55 + credIdLen)) === credential.id,
  );
  const [cose, rest] = decodeFirst(authData.subarray(55 + credIdLen), {
    useMaps: true,
    strict: true,
    allowIndefinite: false,
    rejectDuplicateMapKeys: true,
  });
  check(!!rest.length === !!(authData[32]! & 128));
  check(
    cose instanceof Map &&
      cose.get(1) === 2 && // kty = EC2
      cose.get(3) === ES256_ALG && // alg = ES256 (-7)
      cose.get(-1) === 1, // crv = P-256
    'Ключ должен использовать алгоритм ES256 (P-256).',
  );
  const x = cose.get(-2);
  const y = cose.get(-3);
  check(
    x instanceof Uint8Array && x.byteLength === 32 && y instanceof Uint8Array && y.byteLength === 32,
    'Некорректные координаты ключа P-256.',
  );
  const pub65 = new Uint8Array(65);
  pub65[0] = 0x04;
  pub65.set(x, 1);
  pub65.set(y, 33);
  const publicKey = encodeBase64Url(pub65);
  await importP256VerifyKey(publicKey);

  const binding: PasskeyEnvelopeBinding = {
    id: credential.id,
    origin: location.origin,
    rpId,
    alg: ES256_ALG,
    publicKey,
    prfInput: encodeBase64Url(randomBytes(32)),
  };

  // Немедленная боевая проверка get() + подписи ES256 + реального 32-байтного выхода PRF.
  const prf = await authenticateOmxPasskey(binding, signal);
  return { binding, prf };
}
