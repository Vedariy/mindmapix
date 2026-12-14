// SPDX-License-Identifier: Apache-2.0
import { createEmptyMapDocument, createId } from '../../core/model/document';
import type { MapDocument } from '../../core/model/types';
import { mapRepository } from '../../io/storage/mapRepository';
import type { Member, Revision } from '../../core/model/thoughtSpace';

// Navigate first, then commit in the destination editor. Never overwrite a second
// editor's document with a stale load/save pair. No private preview in the URL.
export type Transfer = { target: string; source: string; revision: Revision; expires: number };
let incoming: Transfer | undefined;
export function forMap(mapId: string) {
  if (incoming && incoming.expires < Date.now()) incoming = undefined;
  return incoming?.target === mapId ? incoming : undefined;
}
export function clearTransfer() {
  incoming = undefined;
}
export function stage(doc: MapDocument, target: string, members: Member[], include: boolean) {
  const r: Revision = {
    id: createId({ entity: 'snapshot' }),
    createdAt: new Date().toISOString(),
    sourceMapId: doc.id,
    ...(members[0]?.kind === 'node' && { sourceNodeId: members[0].id }),
    members: include
      ? members.map((m) => ({ kind: 'node', id: createId(), label: m.label }))
      : [{ kind: 'node', id: createId(), label: 'К исходной карте' }],
  };
  incoming = { source: doc.id, target, revision: r, expires: Date.now() + 300000 };
}
export async function makeDestination(source: MapDocument, id: string, title: string) {
  if (await mapRepository.loadMapWithAssets(id)) return;
  const doc = createEmptyMapDocument(title.trim() || 'Новая мысль', { origin: 'crystallized' });
  doc.id = id;
  doc.meta.workspaceId = source.meta.workspaceId;
  await mapRepository.saveMap(doc);
}
