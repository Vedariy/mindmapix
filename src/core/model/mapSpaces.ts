// SPDX-License-Identifier: MIT
import { DEFAULT_WORKSPACE_ID, type MapDocument } from './types';

type Membership = Pick<MapDocument['meta'], 'workspaceId' | 'additionalWorkspaceIds'>;

export function mapSpaces(map: Membership): string[] {
  const more = Array.isArray(map.additionalWorkspaceIds) ? map.additionalWorkspaceIds : [];
  return [...new Set([map.workspaceId || DEFAULT_WORKSPACE_ID,
    ...more.filter(id => typeof id === 'string' && id.length > 0)])];
}

export function setMapSpaces(meta: Membership, ids: string[]) {
  const [primary, ...more] = new Set(ids);
  meta.workspaceId = primary || DEFAULT_WORKSPACE_ID;
  if (more.length) meta.additionalWorkspaceIds = more;
  else delete meta.additionalWorkspaceIds;
}

export function removeSpace(meta: Membership, id: string) {
  const ids = mapSpaces(meta);
  if (!ids.includes(id)) return false;
  setMapSpaces(meta, ids.filter(space => space !== id));
  return true;
}
