// SPDX-License-Identifier: Apache-2.0
export type Bytes = Uint8Array<ArrayBuffer>;
export const random = (length = 32) => crypto.getRandomValues(new Uint8Array(length));
export const utf8 = (value: string) => new TextEncoder().encode(value);
export const readJson = (data: ArrayBuffer) =>
  JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
export const digest = async (data: BufferSource) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', data));

export function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Проверка личного хранилища не пройдена');
}

export function encode(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 8192)
    result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decode(value: string, size?: number): Bytes {
  check(typeof value === 'string' && value.length);
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  );
  check((size === undefined || bytes.length === size) && encode(bytes) === value);
  return bytes;
}
