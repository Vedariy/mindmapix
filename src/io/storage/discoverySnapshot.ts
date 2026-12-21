// SPDX-License-Identifier: MIT
import type { FoundMap, ScanProgress } from './discovery';

export type Snapshot = {
  files: FoundMap[];
  progress: ScanProgress;
  scope: 'home' | 'computer' | 'picker';
  time: number;
  includeService: boolean;
};
const key = 'mindmapix-discovery-last-v1';
// File references and temporary server capabilities never go into localStorage.
let current: Snapshot | undefined;

export function rememberSearch(snapshot: Snapshot) {
  current = snapshot;
  const files = snapshot.files.map(({ file, ticket, manageable, verifiedOnly, ...metadata }) => metadata);
  try {
    localStorage.setItem(key, JSON.stringify({ ...snapshot, files }));
    // Bind short-lived tickets to this tab and to these exact paths.
    if (snapshot.scope === 'picker' || !snapshot.files.some((f) => f.ticket)) {
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(
        key,
        JSON.stringify({
          time: snapshot.time,
          grantedAt: Date.now(),
          grants: snapshot.files.map(({ path, hash, ticket, manageable, verifiedOnly }) => ({
            path,
            hash,
            ticket,
            manageable,
            verifiedOnly,
          })),
        }),
      );
    }
    if (snapshot.scope !== 'picker') current = undefined;
    return true;
  } catch {
    return false;
  }
}

export function lastSearch(): Snapshot | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (current && (!data || current.time >= data.time)) return current;
    if (
      data?.progress?.done &&
      ['home', 'computer', 'picker'].includes(data.scope) &&
      Array.isArray(data.files) &&
      data.files.every(
        (f: FoundMap) =>
          typeof f.path === 'string' &&
          typeof f.hash === 'string' &&
          typeof f.title === 'string' &&
          typeof f.name === 'string' &&
          !f.file &&
          !f.ticket &&
          !f.manageable &&
          !f.verifiedOnly,
      )
    ) {
      try {
        const session = JSON.parse(sessionStorage.getItem(key) ?? 'null');
        const freshAt = typeof session?.grantedAt === 'number' ? session.grantedAt : data.time;
        if (
          session?.time === data.time &&
          data.scope !== 'picker' &&
          Date.now() - freshAt < 1800000
        ) {
          for (const [index, file] of data.files.entries()) {
            const grant = session.grants[index];
            if (grant?.path === file.path && grant.hash === file.hash && grant.ticket) {
              file.ticket = grant.ticket;
              file.manageable = grant.manageable;
              if (grant.verifiedOnly) file.verifiedOnly = true;
            }
          }
        }
      } catch {
        /* A metadata-only view still works without session storage. */
      }
      return data;
    }
  } catch {
    /* Storage may be unavailable. */
  }
  return current;
}

export function forgetSearch() {
  current = undefined;
  localStorage.removeItem(key);
  sessionStorage.removeItem(key);
}
