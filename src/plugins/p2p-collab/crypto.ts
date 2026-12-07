// SPDX-License-Identifier: Apache-2.0

export interface RoomCredentials {
  roomId: string;
  secretKey: string;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

export function generateRoomCredentials(): RoomCredentials {
  const roomBytes = new Uint8Array(12);
  const keyBytes = new Uint8Array(16);
  crypto.getRandomValues(roomBytes);
  crypto.getRandomValues(keyBytes);
  return {
    roomId: bytesToBase64Url(roomBytes),
    secretKey: bytesToBase64Url(keyBytes),
  };
}

export function parseCollabHash(hash: string): RoomCredentials | null {
  if (!hash) return null;
  const cleaned = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(cleaned);
  const roomId = params.get('room')?.trim();
  const secretKey = params.get('key')?.trim();
  if (!roomId || !secretKey) return null;
  return { roomId, secretKey };
}

export function buildCollabHash(creds: RoomCredentials): string {
  return `#room=${encodeURIComponent(creds.roomId)}&key=${encodeURIComponent(creds.secretKey)}`;
}

export function buildCollabShareUrl(mapId: string, creds: RoomCredentials): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://127.0.0.1:5173';
  return `${origin}/map/${encodeURIComponent(mapId)}${buildCollabHash(creds)}`;
}

export async function deriveRoomTopic(roomId: string): Promise<string> {
  const raw = new TextEncoder().encode(`mirmindmap-v1:${roomId}`);
  const digest = await crypto.subtle.digest('SHA-256', raw);
  const arr = new Uint8Array(digest);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function importRoomAesKey(secretKey: string): Promise<CryptoKey> {
  const rawBytes = base64UrlToBytes(secretKey);
  // Приводим к 16 или 32 байтам для AES-GCM
  let keyMaterial: Uint8Array;
  if (rawBytes.byteLength === 16 || rawBytes.byteLength === 32) {
    keyMaterial = rawBytes;
  } else {
    const hash = await crypto.subtle.digest('SHA-256', rawBytes as BufferSource);
    keyMaterial = new Uint8Array(hash);
  }
  return crypto.subtle.importKey(
    'raw',
    keyMaterial as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptJsonEnvelope(
  aesKey: CryptoKey,
  data: unknown,
): Promise<string> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const plaintext = new TextEncoder().encode(JSON.stringify(data));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    plaintext,
  );
  const cipherBytes = new Uint8Array(cipherBuffer);
  const combined = new Uint8Array(iv.byteLength + cipherBytes.byteLength);
  combined.set(iv, 0);
  combined.set(cipherBytes, iv.byteLength);
  return bytesToBase64Url(combined);
}

export async function decryptJsonEnvelope<T = unknown>(
  aesKey: CryptoKey,
  encoded: string,
): Promise<T | null> {
  try {
    const combined = base64UrlToBytes(encoded);
    if (combined.byteLength <= 12) return null;
    const iv = combined.subarray(0, 12);
    const cipherBytes = combined.subarray(12);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      aesKey,
      cipherBytes as BufferSource,
    );
    const text = new TextDecoder().decode(plainBuffer);
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function encryptBinaryEnvelope(
  aesKey: CryptoKey,
  plaintext: Uint8Array,
): Promise<string> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    aesKey,
    plaintext as BufferSource,
  );
  const cipherBytes = new Uint8Array(cipherBuffer);
  const combined = new Uint8Array(iv.byteLength + cipherBytes.byteLength);
  combined.set(iv, 0);
  combined.set(cipherBytes, iv.byteLength);
  return bytesToBase64Url(combined);
}

export async function decryptBinaryEnvelope(
  aesKey: CryptoKey,
  encoded: string,
): Promise<Uint8Array | null> {
  try {
    const combined = base64UrlToBytes(encoded);
    if (combined.byteLength <= 12) return null;
    const iv = combined.subarray(0, 12);
    const cipherBytes = combined.subarray(12);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      aesKey,
      cipherBytes as BufferSource,
    );
    return new Uint8Array(plainBuffer);
  } catch {
    return null;
  }
}
