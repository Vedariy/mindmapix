// SPDX-License-Identifier: MIT

export type Bytes = Uint8Array<ArrayBuffer>;

export const ENCRYPTED_OMX_MAGIC = new Uint8Array([0x4d, 0x4d, 0x58, 0x45, 0x01, 0x00]); // "MMXE\x01\x00"
export const ENCRYPTED_OMX_FORMAT = 'mindmapix-omx-encrypted-1';
export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
export const MIN_PBKDF2_ITERATIONS = 600_000;
export const MAX_PBKDF2_ITERATIONS = 5_000_000;
export const MAX_ENCRYPTED_OMX_BYTES = 128 * 1024 * 1024;
export const MAX_HEADER_BYTES = 64 * 1024;
export const MAX_PASSKEY_ENVELOPES = 8;
export const MIN_PASSWORD_LENGTH = 8;

export interface PasskeyEnvelopeBinding {
  id: string;
  origin: string;
  rpId: string;
  alg: -7;
  publicKey: string;
  prfInput: string;
}

export interface PasskeyEnvelope {
  binding: PasskeyEnvelopeBinding;
  salt: string;
  wrappedKey: string;
}

export interface EncryptedOmxHeader {
  format: typeof ENCRYPTED_OMX_FORMAT;
  vaultId: string;
  payloadSalt: string;
  iv: string;
  password: {
    kdf: 'PBKDF2-SHA-256';
    iterations: number;
    salt: string;
    wrappedKey: string;
  };
  passkeys?: PasskeyEnvelope[];
}

export class EncryptedOmxError extends Error {
  constructor(message = 'Файл карты зашифрован. Откройте его через диалог разблокировки.') {
    super(message);
    this.name = 'EncryptedOmxError';
  }
}

export class EncryptedOmxFormatError extends Error {
  constructor(message = 'Зашифрованный файл .omx повреждён или имеет неподдерживаемый формат.') {
    super(message);
    this.name = 'EncryptedOmxFormatError';
  }
}

export class EncryptedOmxAuthError extends Error {
  constructor(message = 'Неверный пароль/ключ или нарушена целостность файла.') {
    super(message);
    this.name = 'EncryptedOmxAuthError';
  }
}

export function randomBytes(length = 32): Bytes {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function utf8Bytes(value: string): Bytes {
  const encoded = new TextEncoder().encode(value);
  const copy = new Uint8Array(encoded.byteLength);
  copy.set(encoded);
  return copy;
}

export function toOwnBytes(input: ArrayBuffer | Uint8Array): Bytes {
  const view = input instanceof Uint8Array ? input : new Uint8Array(input);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy;
}

export async function sha256(data: BufferSource): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data));
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(result).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decodeBase64Url(value: unknown, exactLength?: number): Bytes {
  if (typeof value !== 'string' || !value.length) {
    throw new EncryptedOmxFormatError();
  }
  let bin: string;
  try {
    bin = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  } catch {
    throw new EncryptedOmxFormatError();
  }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  if ((exactLength !== undefined && bytes.length !== exactLength) || encodeBase64Url(bytes) !== value) {
    throw new EncryptedOmxFormatError();
  }
  return bytes;
}

export function isEncryptedOmx(input: ArrayBuffer | Uint8Array): boolean {
  const view = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (view.byteLength < ENCRYPTED_OMX_MAGIC.byteLength + 4) return false;
  for (let i = 0; i < ENCRYPTED_OMX_MAGIC.byteLength; i++) {
    if (view[i] !== ENCRYPTED_OMX_MAGIC[i]) return false;
  }
  return true;
}

function splitWrappedBox(box: unknown): { iv: Bytes; cipher: Bytes } {
  if (typeof box !== 'string') throw new EncryptedOmxFormatError();
  const parts = box.split('.');
  if (parts.length !== 2) throw new EncryptedOmxFormatError();
  const iv = decodeBase64Url(parts[0], 12);
  const cipher = decodeBase64Url(parts[1]);
  if (cipher.byteLength < 48) throw new EncryptedOmxFormatError(); // 32B key + 16B GCM tag
  return { iv, cipher };
}

function validatePasskeyBinding(binding: unknown): PasskeyEnvelopeBinding {
  if (!binding || typeof binding !== 'object') throw new EncryptedOmxFormatError();
  const b = binding as Partial<PasskeyEnvelopeBinding>;
  if (
    typeof b.id !== 'string' ||
    !b.id.length ||
    typeof b.origin !== 'string' ||
    !b.origin.length ||
    typeof b.rpId !== 'string' ||
    !b.rpId.length ||
    b.alg !== -7
  ) {
    throw new EncryptedOmxFormatError();
  }
  decodeBase64Url(b.id);
  const pub = decodeBase64Url(b.publicKey, 65);
  if (pub[0] !== 0x04) throw new EncryptedOmxFormatError();
  decodeBase64Url(b.prfInput, 32);
  return {
    id: b.id,
    origin: b.origin,
    rpId: b.rpId,
    alg: -7,
    publicKey: b.publicKey!,
    prfInput: b.prfInput!,
  };
}

function validateHeader(raw: unknown): EncryptedOmxHeader {
  if (!raw || typeof raw !== 'object') throw new EncryptedOmxFormatError();
  const h = raw as Partial<EncryptedOmxHeader>;
  if (h.format !== ENCRYPTED_OMX_FORMAT) throw new EncryptedOmxFormatError();
  decodeBase64Url(h.vaultId, 16);
  decodeBase64Url(h.payloadSalt, 32);
  decodeBase64Url(h.iv, 12);

  const pw = h.password;
  if (
    !pw ||
    typeof pw !== 'object' ||
    pw.kdf !== 'PBKDF2-SHA-256' ||
    typeof pw.iterations !== 'number' ||
    !Number.isInteger(pw.iterations) ||
    pw.iterations < MIN_PBKDF2_ITERATIONS ||
    pw.iterations > MAX_PBKDF2_ITERATIONS
  ) {
    throw new EncryptedOmxFormatError();
  }
  decodeBase64Url(pw.salt, 32);
  splitWrappedBox(pw.wrappedKey);

  let passkeys: PasskeyEnvelope[] | undefined;
  if (h.passkeys !== undefined) {
    if (!Array.isArray(h.passkeys) || h.passkeys.length > MAX_PASSKEY_ENVELOPES) {
      throw new EncryptedOmxFormatError();
    }
    const seenIds = new Set<string>();
    passkeys = h.passkeys.map((entry) => {
      if (!entry || typeof entry !== 'object') throw new EncryptedOmxFormatError();
      const e = entry as Partial<PasskeyEnvelope>;
      const binding = validatePasskeyBinding(e.binding);
      if (seenIds.has(binding.id)) throw new EncryptedOmxFormatError();
      seenIds.add(binding.id);
      decodeBase64Url(e.salt, 32);
      splitWrappedBox(e.wrappedKey);
      return {
        binding,
        salt: e.salt!,
        wrappedKey: e.wrappedKey!,
      };
    });
  }

  return {
    format: ENCRYPTED_OMX_FORMAT,
    vaultId: h.vaultId!,
    payloadSalt: h.payloadSalt!,
    iv: h.iv!,
    password: {
      kdf: 'PBKDF2-SHA-256',
      iterations: pw.iterations,
      salt: pw.salt,
      wrappedKey: pw.wrappedKey,
    },
    ...(passkeys && passkeys.length > 0 ? { passkeys } : {}),
  };
}

function parseContainer(input: ArrayBuffer | Uint8Array): {
  header: EncryptedOmxHeader;
  prefix: Bytes;
  ciphertext: Bytes;
} {
  const bytes = toOwnBytes(input);
  if (bytes.byteLength > MAX_ENCRYPTED_OMX_BYTES || !isEncryptedOmx(bytes)) {
    throw new EncryptedOmxFormatError();
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = view.getUint32(ENCRYPTED_OMX_MAGIC.byteLength, false);
  const headerStart = ENCRYPTED_OMX_MAGIC.byteLength + 4;
  const payloadStart = headerStart + headerLen;
  if (
    headerLen < 2 ||
    headerLen > MAX_HEADER_BYTES ||
    payloadStart + 16 > bytes.byteLength
  ) {
    throw new EncryptedOmxFormatError();
  }
  let parsed: unknown;
  try {
    const jsonText = new TextDecoder('utf-8', { fatal: true }).decode(
      bytes.subarray(headerStart, payloadStart),
    );
    parsed = JSON.parse(jsonText);
  } catch {
    throw new EncryptedOmxFormatError();
  }
  const header = validateHeader(parsed);
  const prefix = toOwnBytes(bytes.subarray(0, payloadStart));
  const ciphertext = toOwnBytes(bytes.subarray(payloadStart));
  return { header, prefix, ciphertext };
}

export function inspectEncryptedOmxHeader(input: ArrayBuffer | Uint8Array): EncryptedOmxHeader {
  return parseContainer(input).header;
}

async function importHkdfSecret(secret: Bytes): Promise<CryptoKey> {
  if (secret.byteLength !== 32) throw new EncryptedOmxFormatError();
  try {
    return await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  } finally {
    secret.fill(0);
  }
}

async function deriveHkdfAesKey(hkdfKey: CryptoKey, salt: Bytes, context: Bytes): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: await sha256(context) },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function derivePasswordAesKey(
  password: string,
  salt: Bytes,
  iterations: number,
): Promise<CryptoKey> {
  const normalized = password.normalize('NFC');
  if (!normalized.length) throw new EncryptedOmxAuthError('Введите пароль.');
  const pwBytes = utf8Bytes(normalized);
  try {
    const baseKey = await crypto.subtle.importKey('raw', pwBytes, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } finally {
    pwBytes.fill(0);
  }
}

async function sealRawKey(kek: CryptoKey, aad: Bytes, rawKeyCopy: Bytes): Promise<string> {
  const iv = randomBytes(12);
  try {
    const cipher = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
        kek,
        rawKeyCopy,
      ),
    );
    return `${encodeBase64Url(iv)}.${encodeBase64Url(cipher)}`;
  } finally {
    rawKeyCopy.fill(0);
  }
}

async function unsealRawKey(kek: CryptoKey, aad: Bytes, wrappedKey: string): Promise<Bytes> {
  const { iv, cipher } = splitWrappedBox(wrappedKey);
  try {
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
        kek,
        cipher,
      ),
    );
    if (plain.byteLength !== 32) {
      plain.fill(0);
      throw new EncryptedOmxAuthError();
    }
    return plain;
  } catch (err) {
    if (err instanceof EncryptedOmxAuthError) throw err;
    throw new EncryptedOmxAuthError();
  }
}

function passwordEnvelopeAad(vaultId: string, iterations: number, salt: string): Bytes {
  return utf8Bytes(JSON.stringify([ENCRYPTED_OMX_FORMAT, 'password', vaultId, iterations, salt]));
}

function passkeyEnvelopeAad(vaultId: string, binding: PasskeyEnvelopeBinding): Bytes {
  return utf8Bytes(JSON.stringify([ENCRYPTED_OMX_FORMAT, 'passkey', vaultId, binding]));
}

function payloadContext(vaultId: string): Bytes {
  return utf8Bytes(JSON.stringify([ENCRYPTED_OMX_FORMAT, 'payload', vaultId]));
}

async function buildPasskeyEnvelope(
  vaultId: string,
  rawFileKey: Bytes,
  binding: PasskeyEnvelopeBinding,
  prf: Uint8Array,
): Promise<PasskeyEnvelope> {
  const validated = validatePasskeyBinding(binding);
  const saltBytes = randomBytes(32);
  const salt = encodeBase64Url(saltBytes);
  const aad = passkeyEnvelopeAad(vaultId, validated);
  const prfHkdf = await importHkdfSecret(toOwnBytes(prf));
  const kek = await deriveHkdfAesKey(prfHkdf, saltBytes, aad);
  const wrappedKey = await sealRawKey(kek, aad, toOwnBytes(rawFileKey));
  return { binding: validated, salt, wrappedKey };
}

async function packEncryptedContainer(
  omxZipBytes: Uint8Array,
  header: EncryptedOmxHeader,
  fileKey: CryptoKey,
): Promise<{ bytes: Bytes; header: EncryptedOmxHeader }> {
  const payloadSaltBytes = randomBytes(32);
  const ivBytes = randomBytes(12);
  const nextHeader: EncryptedOmxHeader = {
    ...header,
    payloadSalt: encodeBase64Url(payloadSaltBytes),
    iv: encodeBase64Url(ivBytes),
  };
  const headerJsonBytes = utf8Bytes(JSON.stringify(nextHeader));
  if (headerJsonBytes.byteLength > MAX_HEADER_BYTES) {
    throw new EncryptedOmxFormatError('Заголовок зашифрованного файла превышает допустимый размер.');
  }
  const prefix = new Uint8Array(ENCRYPTED_OMX_MAGIC.byteLength + 4 + headerJsonBytes.byteLength);
  prefix.set(ENCRYPTED_OMX_MAGIC, 0);
  new DataView(prefix.buffer).setUint32(
    ENCRYPTED_OMX_MAGIC.byteLength,
    headerJsonBytes.byteLength,
    false,
  );
  prefix.set(headerJsonBytes, ENCRYPTED_OMX_MAGIC.byteLength + 4);

  const payloadKey = await deriveHkdfAesKey(
    fileKey,
    payloadSaltBytes,
    payloadContext(nextHeader.vaultId),
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: ivBytes, additionalData: prefix, tagLength: 128 },
      payloadKey,
      toOwnBytes(omxZipBytes),
    ),
  );

  const totalLen = prefix.byteLength + ciphertext.byteLength;
  if (totalLen > MAX_ENCRYPTED_OMX_BYTES) {
    throw new EncryptedOmxFormatError('Размер зашифрованной карты превышает лимит 128 МБ.');
  }
  const out = new Uint8Array(totalLen);
  out.set(prefix, 0);
  out.set(ciphertext, prefix.byteLength);
  return { bytes: out, header: nextHeader };
}

async function decryptPayloadWithFileKey(
  container: { header: EncryptedOmxHeader; prefix: Bytes; ciphertext: Bytes },
  fileKey: CryptoKey,
): Promise<Bytes> {
  const payloadSaltBytes = decodeBase64Url(container.header.payloadSalt, 32);
  const ivBytes = decodeBase64Url(container.header.iv, 12);
  const payloadKey = await deriveHkdfAesKey(
    fileKey,
    payloadSaltBytes,
    payloadContext(container.header.vaultId),
  );
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: ivBytes,
          additionalData: container.prefix,
          tagLength: 128,
        },
        payloadKey,
        container.ciphertext,
      ),
    );
  } catch {
    throw new EncryptedOmxAuthError();
  }
}

export async function encryptOmxPayload(
  omxZipBytes: Uint8Array,
  options: {
    password: string;
    passkeys?: Array<{ binding: PasskeyEnvelopeBinding; prf: Uint8Array }>;
    iterations?: number;
  },
): Promise<{ bytes: Bytes; header: EncryptedOmxHeader; fileKey: CryptoKey }> {
  const iterations = options.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  if (
    !Number.isInteger(iterations) ||
    iterations < MIN_PBKDF2_ITERATIONS ||
    iterations > MAX_PBKDF2_ITERATIONS
  ) {
    throw new EncryptedOmxFormatError('Некорректное число итераций PBKDF2.');
  }
  if ((options.passkeys?.length ?? 0) > MAX_PASSKEY_ENVELOPES) {
    throw new EncryptedOmxFormatError('Превышено максимальное число привязанных Passkey.');
  }

  const vaultId = encodeBase64Url(randomBytes(16));
  const rawFileKey = randomBytes(32);
  try {
    const pwSaltBytes = randomBytes(32);
    const pwSalt = encodeBase64Url(pwSaltBytes);
    const pwKek = await derivePasswordAesKey(options.password, pwSaltBytes, iterations);
    const pwWrapped = await sealRawKey(
      pwKek,
      passwordEnvelopeAad(vaultId, iterations, pwSalt),
      toOwnBytes(rawFileKey),
    );

    const passkeyEnvelopes: PasskeyEnvelope[] = [];
    const seenIds = new Set<string>();
    for (const pk of options.passkeys ?? []) {
      if (seenIds.has(pk.binding.id)) continue;
      seenIds.add(pk.binding.id);
      passkeyEnvelopes.push(await buildPasskeyEnvelope(vaultId, rawFileKey, pk.binding, pk.prf));
    }

    const fileKey = await importHkdfSecret(toOwnBytes(rawFileKey));
    const baseHeader: EncryptedOmxHeader = {
      format: ENCRYPTED_OMX_FORMAT,
      vaultId,
      payloadSalt: encodeBase64Url(randomBytes(32)),
      iv: encodeBase64Url(randomBytes(12)),
      password: {
        kdf: 'PBKDF2-SHA-256',
        iterations,
        salt: pwSalt,
        wrappedKey: pwWrapped,
      },
      ...(passkeyEnvelopes.length > 0 ? { passkeys: passkeyEnvelopes } : {}),
    };

    const packed = await packEncryptedContainer(omxZipBytes, baseHeader, fileKey);
    return { ...packed, fileKey };
  } finally {
    rawFileKey.fill(0);
  }
}

export async function reencryptOmxWithFileKey(
  omxZipBytes: Uint8Array,
  header: EncryptedOmxHeader,
  fileKey: CryptoKey,
): Promise<{ bytes: Bytes; header: EncryptedOmxHeader }> {
  return packEncryptedContainer(omxZipBytes, validateHeader(header), fileKey);
}

export async function decryptOmxWithPassword(
  input: ArrayBuffer | Uint8Array,
  password: string,
): Promise<{ omxZipBytes: Bytes; header: EncryptedOmxHeader; fileKey: CryptoKey }> {
  const container = parseContainer(input);
  const { header } = container;
  const pwSaltBytes = decodeBase64Url(header.password.salt, 32);
  const pwKek = await derivePasswordAesKey(password, pwSaltBytes, header.password.iterations);
  const rawFileKey = await unsealRawKey(
    pwKek,
    passwordEnvelopeAad(header.vaultId, header.password.iterations, header.password.salt),
    header.password.wrappedKey,
  );
  const fileKey = await importHkdfSecret(rawFileKey);
  const omxZipBytes = await decryptPayloadWithFileKey(container, fileKey);
  return { omxZipBytes, header, fileKey };
}

export async function decryptOmxWithPasskeyPrf(
  input: ArrayBuffer | Uint8Array,
  credentialId: string,
  prf: Uint8Array,
): Promise<{ omxZipBytes: Bytes; header: EncryptedOmxHeader; fileKey: CryptoKey }> {
  const container = parseContainer(input);
  const { header } = container;
  const envelope = header.passkeys?.find((p) => p.binding.id === credentialId);
  if (!envelope) {
    throw new EncryptedOmxAuthError('В этом файле нет привязки для выбранного Passkey.');
  }
  const prfHkdf = await importHkdfSecret(toOwnBytes(prf));
  const saltBytes = decodeBase64Url(envelope.salt, 32);
  const aad = passkeyEnvelopeAad(header.vaultId, envelope.binding);
  const kek = await deriveHkdfAesKey(prfHkdf, saltBytes, aad);
  const rawFileKey = await unsealRawKey(kek, aad, envelope.wrappedKey);
  const fileKey = await importHkdfSecret(rawFileKey);
  const omxZipBytes = await decryptPayloadWithFileKey(container, fileKey);
  return { omxZipBytes, header, fileKey };
}

/**
 * Добавляет или обновляет Passkey-конверт для текущего домена, сохраняя все существующие
 * привязки других доменов (например, localhost и https://vedariy.github.io) на тот же fileKey.
 */
export async function addPasskeyEnvelopeWithPassword(
  omxZipBytes: Uint8Array,
  header: EncryptedOmxHeader,
  password: string,
  newPasskey: { binding: PasskeyEnvelopeBinding; prf: Uint8Array },
): Promise<{ bytes: Bytes; header: EncryptedOmxHeader; fileKey: CryptoKey }> {
  const validated = validateHeader(header);
  const pwSaltBytes = decodeBase64Url(validated.password.salt, 32);
  const pwKek = await derivePasswordAesKey(password, pwSaltBytes, validated.password.iterations);
  const rawFileKey = await unsealRawKey(
    pwKek,
    passwordEnvelopeAad(validated.vaultId, validated.password.iterations, validated.password.salt),
    validated.password.wrappedKey,
  );
  try {
    const envelope = await buildPasskeyEnvelope(
      validated.vaultId,
      rawFileKey,
      newPasskey.binding,
      newPasskey.prf,
    );
    const others = (validated.passkeys ?? []).filter(
      (p) => p.binding.origin !== envelope.binding.origin && p.binding.id !== envelope.binding.id,
    );
    if (others.length + 1 > MAX_PASSKEY_ENVELOPES) {
      throw new EncryptedOmxFormatError(
        `Достигнут лимит привязанных Passkey (${MAX_PASSKEY_ENVELOPES}).`,
      );
    }
    const fileKey = await importHkdfSecret(toOwnBytes(rawFileKey));
    const nextHeader: EncryptedOmxHeader = {
      ...validated,
      passkeys: [...others, envelope],
    };
    const packed = await packEncryptedContainer(omxZipBytes, nextHeader, fileKey);
    return { ...packed, fileKey };
  } finally {
    rawFileKey.fill(0);
  }
}

/**
 * Полная ротация ключей (новый vaultId и fileKey) при смене пароля или отзыве Passkey.
 */
export async function rotateEncryptedOmxKeys(
  omxZipBytes: Uint8Array,
  options: {
    password: string;
    passkeys?: Array<{ binding: PasskeyEnvelopeBinding; prf: Uint8Array }>;
    iterations?: number;
  },
): Promise<{ bytes: Bytes; header: EncryptedOmxHeader; fileKey: CryptoKey }> {
  return encryptOmxPayload(omxZipBytes, options);
}
