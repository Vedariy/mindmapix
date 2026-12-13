// SPDX-License-Identifier: Apache-2.0

/**
 * Строгий петлевой гард для открытого контура `local-cothinker` (`Apache-2.0`):
 * физически гарантирует, что локальный адаптер в OSS обращается ИСКЛЮЧИТЕЛЬНО
 * к петлевому интерфейсу машины пользователя (`localhost`, `127.0.0.0/8`, `[::1]`)
 * и никогда не отправляет данные карты на внешние адреса.
 */
export function isLoopbackHostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost')) {
    return true;
  }
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number.parseInt(n, 10));
    if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return false;
    }
    return octets[0] === 127;
  }
  return false;
}

export function isLoopbackHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    return isLoopbackHostname(parsed.hostname);
  } catch {
    return false;
  }
}

export function assertLoopbackHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!isLoopbackHttpUrl(trimmed)) {
    throw new Error(
      'Локальный контур OSS разрешает только петлевые адреса этой машины (http://127.0.0.1 или http://localhost).',
    );
  }
  return trimmed;
}
