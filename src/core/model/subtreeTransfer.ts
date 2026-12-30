// SPDX-License-Identifier: MIT

import {
  adjustOrganicBranchLengthForText,
  computeBoxDimensions,
} from '../geometry/textLayout';
import {
  computeNewChildPlacement,
  rebalanceSimpleLeafSiblingsFan,
  resolveTreeOverlapsFromNode,
} from '../layout/smartLayout';
import {
  collectContentAssetIds,
  isNonTextContent,
  resolveContentDisplaySummary,
} from './content';
import { remapForkMetadataInDocument } from './decisionForks';
import {
  createChildNode,
  createFreeNode,
  createId,
  getSubtreeIds,
  isCentralRootNode,
  isFreeRootNode,
  resolveEffectiveMapTitle,
} from './document';
import { buildRootOriginLink } from './horizon';
import { extractHtmlTitle, markdownNoteHtml, markdownSource } from './markdownNote';
import { removeOrigins } from './thoughtSpace';
import type {
  AssetMeta,
  Boundary,
  ContentPayload,
  FallbackRepresentation,
  MapDocument,
  MapRootOriginLink,
  MindNode,
  NodeKind,
  NodePresentation,
  Point,
  Relationship,
} from './types';

function clonePlain<T>(value: T): T {
  if (value === undefined || value === null) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

export function computeTransferFingerprint(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `mmx-${(hash >>> 0).toString(16)}-${normalized.length}`;
}

export interface SubtreeTransferNodeRecord {
  originalId: string;
  parentOriginalId: string | null;
  isFreeRoot: boolean;
  kind: NodeKind;
  text: string;
  content?: ContentPayload;
  fallbackRepresentation?: FallbackRepresentation;
  presentation?: NodePresentation;
  dx: number;
  dy: number;
  width?: number;
  height?: number;
  userSized?: boolean;
  rotation?: number;
  growthAngle?: number;
  style: MindNode['style'];
  attachments: MindNode['attachments'];
  pluginData?: Record<string, unknown>;
}

export interface SubtreeTransferPacket {
  packetId: string;
  version: 1;
  createdAt: number;
  sourceMapId: string;
  sourceMapTitle: string;
  mode: 'copy' | 'move';
  includeSubtree: boolean;
  rootOriginalIds: string[];
  nodes: Record<string, SubtreeTransferNodeRecord>;
  childrenByOriginalId: Record<string, string[]>;
  relationships: Relationship[];
  boundaries: Boundary[];
  assets: Record<string, AssetMeta>;
  originLink?: MapRootOriginLink;
  markdownPreview: string;
  fingerprint: string;
}

export type SubtreeGraftPlacement =
  | { kind: 'child'; parentId: string }
  | { kind: 'free'; worldPoint: Point }
  | { kind: 'note'; targetNodeId: string };

function filterMinimalTopLevelIds(doc: MapDocument, candidateIds: string[]): string[] {
  const unique = Array.from(new Set(candidateIds)).filter((id) => Boolean(doc.nodes[id]));
  const selectedSet = new Set(unique);
  return unique.filter((id) => {
    let cur = doc.nodes[id]?.parentId ?? null;
    const guard = new Set<string>([id]);
    while (cur && !guard.has(cur)) {
      if (selectedSet.has(cur)) return false;
      guard.add(cur);
      cur = doc.nodes[cur]?.parentId ?? null;
    }
    return true;
  });
}

function buildPacketMarkdownPreview(
  rootIds: string[],
  nodes: Record<string, SubtreeTransferNodeRecord>,
  childrenMap: Record<string, string[]>,
): string {
  const lines: string[] = [];
  const visit = (id: string, depth: number) => {
    const rec = nodes[id];
    if (!rec) return;
    const indent = '  '.repeat(depth);
    const label =
      resolveContentDisplaySummary(
        rec.content ?? { type: 'text', text: rec.text },
        rec.fallbackRepresentation,
      )
        .replace(/\s+/g, ' ')
        .trim() ||
      rec.text.trim() ||
      'Ветка';
    lines.push(`${indent}- ${label}`);

    const rawNote = markdownSource(rec.attachments.notesHtml ?? '').trim();
    if (rawNote) {
      const noteIndent = '  '.repeat(depth + 1);
      if (rec.attachments.notesFormat === 'html') {
        const htmlTitle = extractHtmlTitle(rawNote);
        lines.push(`${noteIndent}> [HTML${htmlTitle ? `: ${htmlTitle}` : ''}]`);
      } else {
        for (const nl of rawNote.split(/\r?\n/)) {
          lines.push(nl.trim() ? `${noteIndent}> ${nl}` : `${noteIndent}>`);
        }
      }
    }

    for (const cid of childrenMap[id] ?? []) {
      visit(cid, depth + 1);
    }
  };

  for (const rid of rootIds) {
    visit(rid, 0);
  }
  return lines.join('\n');
}

function remapNodeRefsInDocument(doc: MapDocument, idMap: Map<string, string>): void {
  for (const node of Object.values(doc.nodes)) {
    const content = node.content;
    if (!content || !('nodeRefs' in content) || !content.nodeRefs) continue;
    content.nodeRefs = Object.fromEntries(
      Object.entries(content.nodeRefs).flatMap(([slot, refId]) =>
        idMap.has(refId) ? [[slot, idMap.get(refId)!]] : [],
      ),
    );
  }
}

export function extractSubtreePacket(
  doc: MapDocument,
  nodeIds: string[],
  options?: {
    includeSubtree?: boolean;
    mode?: 'copy' | 'move';
    recordLineage?: boolean;
  },
): SubtreeTransferPacket | null {
  const includeSubtree = options?.includeSubtree ?? true;
  const mode = options?.mode ?? 'copy';
  const rootOriginalIds = includeSubtree
    ? filterMinimalTopLevelIds(doc, nodeIds)
    : Array.from(new Set(nodeIds)).filter((id) => Boolean(doc.nodes[id]));

  if (rootOriginalIds.length === 0) return null;

  // Центроид корневых узлов пакета
  let sumX = 0;
  let sumY = 0;
  for (const rid of rootOriginalIds) {
    const n = doc.nodes[rid]!;
    sumX += n.geometry.x;
    sumY += n.geometry.y;
  }
  const originX = sumX / rootOriginalIds.length;
  const originY = sumY / rootOriginalIds.length;

  const nodes: Record<string, SubtreeTransferNodeRecord> = {};
  const childrenByOriginalId: Record<string, string[]> = {};
  const assets: Record<string, AssetMeta> = {};
  const includedSet = new Set<string>();

  const captureAsset = (assetId: string | undefined) => {
    if (!assetId) return;
    const meta = doc.assets[assetId];
    if (meta && !assets[assetId]) {
      assets[assetId] = clonePlain(meta);
    }
  };

  const collectNode = (nodeId: string, parentOrigId: string | null) => {
    if (includedSet.has(nodeId)) return;
    const src = doc.nodes[nodeId];
    if (!src) return;
    includedSet.add(nodeId);

    const clonedAttachments = clonePlain(src.attachments);

    captureAsset(clonedAttachments.centralImageAssetId);
    for (const img of clonedAttachments.branchImages ?? []) captureAsset(img.assetId);
    for (const f of clonedAttachments.attachedFiles ?? []) captureAsset(f.assetId);
    for (const aid of collectContentAssetIds(src.content, src.fallbackRepresentation)) {
      captureAsset(aid);
    }

    const kidIds = includeSubtree
      ? src.childrenIds.filter((cid) => Boolean(doc.nodes[cid]))
      : [];
    childrenByOriginalId[nodeId] = [...kidIds];

    nodes[nodeId] = {
      originalId: nodeId,
      parentOriginalId: parentOrigId,
      isFreeRoot: isFreeRootNode(doc, nodeId),
      kind: src.kind,
      text: src.text,
      ...(src.content ? { content: clonePlain(src.content) } : {}),
      ...(src.fallbackRepresentation
        ? { fallbackRepresentation: clonePlain(src.fallbackRepresentation) }
        : {}),
      ...(src.presentation ? { presentation: src.presentation } : {}),
      dx: Math.round((src.geometry.x - originX) * 10) / 10,
      dy: Math.round((src.geometry.y - originY) * 10) / 10,
      width: src.geometry.width,
      height: src.geometry.height,
      userSized: src.geometry.userSized,
      rotation: src.geometry.rotation,
      growthAngle: src.geometry.growthAngle,
      style: clonePlain(src.style),
      attachments: clonedAttachments,
      ...(src.pluginData ? { pluginData: clonePlain(src.pluginData) } : {}),
    };

    for (const cid of kidIds) {
      collectNode(cid, nodeId);
    }
  };

  for (const rid of rootOriginalIds) {
    collectNode(rid, null);
  }

  const relationships: Relationship[] = [];
  for (const rel of doc.relationships ?? []) {
    if (includedSet.has(rel.sourceNodeId) && includedSet.has(rel.targetNodeId)) {
      const clonedRel = clonePlain(rel);
      for (const img of clonedRel.attachments?.branchImages ?? []) captureAsset(img.assetId);
      for (const f of clonedRel.attachments?.attachedFiles ?? []) captureAsset(f.assetId);
      relationships.push(clonedRel);
    }
  }

  const boundaries: Boundary[] = [];
  for (const b of doc.boundaries ?? []) {
    if (includedSet.has(b.nodeId)) {
      boundaries.push(clonePlain(b));
    }
  }

  const markdownPreview = buildPacketMarkdownPreview(
    rootOriginalIds,
    nodes,
    childrenByOriginalId,
  );

  const originLink = options?.recordLineage !== false
    ? buildRootOriginLink({
        sourceDoc: doc,
        sourceNodeIds: rootOriginalIds,
      })
    : undefined;

  return {
    packetId: createId({ entity: 'node', origin: 'manual' }),
    version: 1,
    createdAt: Date.now(),
    sourceMapId: doc.id,
    sourceMapTitle: resolveEffectiveMapTitle(doc),
    mode,
    includeSubtree,
    rootOriginalIds,
    nodes,
    childrenByOriginalId,
    relationships,
    boundaries,
    assets,
    originLink,
    markdownPreview,
    fingerprint: computeTransferFingerprint(markdownPreview),
  };
}

function applyRecordFieldsToNode(
  targetDoc: MapDocument,
  targetNode: MindNode,
  rec: SubtreeTransferNodeRecord,
  options: { preserveBranchColor: boolean },
): void {
  const prevBranchColor = targetNode.style.branchColor;
  targetNode.style = {
    ...clonePlain(rec.style),
    branchColor: options.preserveBranchColor ? rec.style.branchColor : prevBranchColor,
  };
  const clonedAttachments = clonePlain(rec.attachments);
  if (clonedAttachments.linkedMapId === targetDoc.id) {
    delete clonedAttachments.linkedMapId;
    delete clonedAttachments.linkedMapTitle;
  }
  targetNode.attachments = clonedAttachments;
  if (rec.pluginData) {
    targetNode.pluginData = clonePlain(rec.pluginData);
  }
  if (rec.userSized && rec.width && rec.height) {
    targetNode.geometry.width = rec.width;
    targetNode.geometry.height = rec.height;
    targetNode.geometry.userSized = true;
  }
  if (rec.rotation !== undefined) {
    targetNode.geometry.rotation = rec.rotation;
  }
}

export function graftPacketIntoDocumentInPlace(
  targetDoc: MapDocument,
  packet: SubtreeTransferPacket,
  placement: SubtreeGraftPlacement,
  options?: { recordLineage?: boolean },
): { createdRootIds: string[]; allCreatedIds: string[] } {
  for (const [assetId, meta] of Object.entries(packet.assets)) {
    if (!targetDoc.assets[assetId]) {
      targetDoc.assets[assetId] = clonePlain(meta);
    }
  }

  // Режим 1: вливание пакета прямо в заметку целевого узла
  if (placement.kind === 'note') {
    const targetNode = targetDoc.nodes[placement.targetNodeId];
    if (!targetNode || targetNode.locked) {
      return { createdRootIds: [], allCreatedIds: [] };
    }
    const singleRoot =
      packet.rootOriginalIds.length === 1
        ? packet.nodes[packet.rootOriginalIds[0]!]
        : undefined;
    const existingNote = markdownSource(targetNode.attachments.notesHtml ?? '').trimEnd();

    if (
      singleRoot &&
      (packet.childrenByOriginalId[singleRoot.originalId]?.length ?? 0) === 0 &&
      singleRoot.attachments.notesFormat === 'html' &&
      !existingNote
    ) {
      const htmlSrc = markdownSource(singleRoot.attachments.notesHtml ?? '');
      targetNode.attachments.notesFormat = 'html';
      targetNode.attachments.notesHtml = markdownNoteHtml(htmlSrc);
    } else {
      const chunk = packet.markdownPreview.trim();
      if (chunk) {
        const next = existingNote ? `${existingNote}\n\n${chunk}` : chunk;
        targetNode.attachments.notesFormat = 'markdown';
        targetNode.attachments.notesHtml = markdownNoteHtml(next);
      }
    }
    return { createdRootIds: [], allCreatedIds: [] };
  }

  const oldToNewId = new Map<string, string>();
  const createdRootIds: string[] = [];
  const allCreatedIds: string[] = [];
  const touchedParents: string[] = [];

  const attachChildrenUnder = (newParentId: string, childOrigIds: string[]) => {
    const parentNode = targetDoc.nodes[newParentId];
    if (!parentNode || childOrigIds.length === 0) return;
    parentNode.collapsed = false;
    touchedParents.push(newParentId);

    for (const childOrigId of childOrigIds) {
      const rec = packet.nodes[childOrigId];
      if (!rec) continue;
      const childKind: Exclude<NodeKind, 'central'> =
        rec.kind === 'box' ? 'box' : parentNode.kind === 'box' && rec.kind === 'central' ? 'box' : 'organic';
      const pos = computeNewChildPlacement(targetDoc, newParentId, childKind);
      const child = createChildNode({
        doc: targetDoc,
        parentId: newParentId,
        kind: childKind,
        text: rec.text,
        content: rec.content ? clonePlain(rec.content) : undefined,
        fallbackRepresentation: rec.fallbackRepresentation
          ? clonePlain(rec.fallbackRepresentation)
          : undefined,
        x: pos.x,
        y: pos.y,
        branchColor: rec.style.branchColor,
        boxShape: childKind === 'box' ? rec.style.boxShape : undefined,
      });
      if (rec.presentation) {
        child.presentation = rec.presentation;
      }
      applyRecordFieldsToNode(targetDoc, child, rec, {
        preserveBranchColor: parentNode.kind === 'central',
      });
      targetDoc.nodes[child.id] = child;
      parentNode.childrenIds.push(child.id);
      oldToNewId.set(rec.originalId, child.id);
      allCreatedIds.push(child.id);

      if (child.kind === 'organic') {
        adjustOrganicBranchLengthForText(targetDoc, child.id);
      } else if (child.kind === 'box' && !child.geometry.userSized) {
        child.geometry.width = undefined;
        child.geometry.height = undefined;
        const dims = computeBoxDimensions(child, targetDoc);
        child.geometry.width = dims.width;
        child.geometry.height = dims.height;
      }

      const grandKids = packet.childrenByOriginalId[rec.originalId] ?? [];
      if (grandKids.length > 0) {
        attachChildrenUnder(child.id, grandKids);
      }
    }
  };

  if (placement.kind === 'child') {
    const hostParent = targetDoc.nodes[placement.parentId];
    if (!hostParent || hostParent.locked) {
      return { createdRootIds: [], allCreatedIds: [] };
    }
    const beforeCount = hostParent.childrenIds.length;
    attachChildrenUnder(placement.parentId, packet.rootOriginalIds);
    createdRootIds.push(...hostParent.childrenIds.slice(beforeCount));

    for (const pid of touchedParents) {
      rebalanceSimpleLeafSiblingsFan(targetDoc, pid);
    }
    resolveTreeOverlapsFromNode(targetDoc, placement.parentId);
  } else {
    // placement.kind === 'free'
    for (const rootOrigId of packet.rootOriginalIds) {
      const rec = packet.nodes[rootOrigId];
      if (!rec) continue;
      const kids = packet.childrenByOriginalId[rec.originalId] ?? [];
      const defaultPresentation: NodePresentation =
        rec.presentation ??
        (isNonTextContent(rec.content)
          ? 'frameless-media'
          : kids.length > 0 || rec.kind === 'box'
            ? 'box'
            : 'sticky-note');
      const freeNode = createFreeNode({
        doc: targetDoc,
        text: rec.text,
        content: rec.content ? clonePlain(rec.content) : undefined,
        fallbackRepresentation: rec.fallbackRepresentation
          ? clonePlain(rec.fallbackRepresentation)
          : undefined,
        presentation: defaultPresentation,
        x: Math.round(placement.worldPoint.x + rec.dx),
        y: Math.round(placement.worldPoint.y + rec.dy),
        branchColor: rec.style.branchColor,
        boxShape: rec.style.boxShape,
      });
      applyRecordFieldsToNode(targetDoc, freeNode, rec, { preserveBranchColor: true });
      targetDoc.nodes[freeNode.id] = freeNode;
      targetDoc.rootIds.push(freeNode.id);
      oldToNewId.set(rec.originalId, freeNode.id);
      createdRootIds.push(freeNode.id);
      allCreatedIds.push(freeNode.id);

      if (kids.length > 0) {
        attachChildrenUnder(freeNode.id, kids);
        for (const pid of touchedParents) {
          rebalanceSimpleLeafSiblingsFan(targetDoc, pid);
        }
      }
    }
  }

  for (const rel of packet.relationships) {
    const newSrc = oldToNewId.get(rel.sourceNodeId);
    const newDst = oldToNewId.get(rel.targetNodeId);
    if (newSrc && newDst && newSrc !== newDst) {
      const clonedRel = clonePlain(rel);
      clonedRel.id = createId({ entity: 'relationship', origin: 'manual' });
      clonedRel.sourceNodeId = newSrc;
      clonedRel.targetNodeId = newDst;
      if (!targetDoc.relationships) targetDoc.relationships = [];
      targetDoc.relationships.push(clonedRel);
    }
  }

  for (const boundary of packet.boundaries) {
    const mappedId = oldToNewId.get(boundary.nodeId);
    if (mappedId) {
      const clonedBoundary = clonePlain(boundary);
      clonedBoundary.id = createId({ entity: 'boundary', origin: 'manual' });
      clonedBoundary.nodeId = mappedId;
      if (!targetDoc.boundaries) targetDoc.boundaries = [];
      targetDoc.boundaries.push(clonedBoundary);
    }
  }

  remapForkMetadataInDocument(targetDoc, oldToNewId);
  remapNodeRefsInDocument(targetDoc, oldToNewId);

  if (
    options?.recordLineage &&
    packet.originLink &&
    packet.sourceMapId &&
    packet.sourceMapId !== targetDoc.id
  ) {
    const existingOrigins = targetDoc.meta.rootOrigins ?? [];
    const alreadyLinked = existingOrigins.some(
      (o) =>
        o.sourceMapId === packet.originLink!.sourceMapId &&
        o.rootNodes.some((rn) =>
          packet.originLink!.rootNodes.some((prn) => prn.sourceNodeId === rn.sourceNodeId),
        ),
    );
    if (!alreadyLinked) {
      targetDoc.meta.rootOrigins = [...existingOrigins, clonePlain(packet.originLink)];
    }
  }

  targetDoc.meta.updatedAt = new Date().toISOString();
  return { createdRootIds, allCreatedIds };
}

export function removeMovedNodesFromDocumentInPlace(
  sourceDoc: MapDocument,
  rootOriginalIds: string[],
  options?: { includeSubtree?: boolean },
): { removedCount: number; skippedCount: number } {
  const includeSubtree = options?.includeSubtree ?? true;
  const topIds = includeSubtree
    ? filterMinimalTopLevelIds(sourceDoc, rootOriginalIds)
    : Array.from(new Set(rootOriginalIds)).filter((id) => Boolean(sourceDoc.nodes[id]));

  if (topIds.length === 0) return { removedCount: 0, skippedCount: 0 };

  let centralRootsRemaining = sourceDoc.rootIds.filter((id) =>
    isCentralRootNode(sourceDoc, id),
  ).length;
  const deletedSet = new Set<string>();
  let skippedCount = 0;

  for (const nodeId of topIds) {
    const node = sourceDoc.nodes[nodeId];
    if (!node) continue;

    if (includeSubtree) {
      const subtreeIds = getSubtreeIds(sourceDoc, nodeId, true);
      if (subtreeIds.some((sid) => sourceDoc.nodes[sid]?.locked)) {
        skippedCount += 1;
        continue;
      }
      if (isCentralRootNode(sourceDoc, nodeId)) {
        if (centralRootsRemaining <= 1) {
          skippedCount += 1;
          continue;
        }
        centralRootsRemaining -= 1;
        sourceDoc.rootIds = sourceDoc.rootIds.filter((id) => id !== nodeId);
      } else if (isFreeRootNode(sourceDoc, nodeId)) {
        sourceDoc.rootIds = sourceDoc.rootIds.filter((id) => id !== nodeId);
      } else if (node.parentId && sourceDoc.nodes[node.parentId]) {
        const parent = sourceDoc.nodes[node.parentId]!;
        parent.childrenIds = parent.childrenIds.filter((id) => id !== nodeId);
      }
      for (const sid of subtreeIds) {
        deletedSet.add(sid);
      }
    } else {
      // Перемещение одиночного узла без поддерева: переподвешиваем его детей к родителю
      if (node.locked || isCentralRootNode(sourceDoc, nodeId)) {
        skippedCount += 1;
        continue;
      }
      if (isFreeRootNode(sourceDoc, nodeId)) {
        if (node.childrenIds.length > 0) {
          skippedCount += 1;
          continue;
        }
        sourceDoc.rootIds = sourceDoc.rootIds.filter((id) => id !== nodeId);
        deletedSet.add(nodeId);
      } else if (node.parentId && sourceDoc.nodes[node.parentId]) {
        const parent = sourceDoc.nodes[node.parentId]!;
        const idx = parent.childrenIds.indexOf(nodeId);
        const promotedKids = node.childrenIds.filter((cid) => Boolean(sourceDoc.nodes[cid]));
        for (const kidId of promotedKids) {
          sourceDoc.nodes[kidId]!.parentId = parent.id;
        }
        if (idx >= 0) {
          parent.childrenIds.splice(idx, 1, ...promotedKids);
        } else {
          parent.childrenIds.push(...promotedKids);
        }
        deletedSet.add(nodeId);
      }
    }
  }

  if (deletedSet.size === 0) {
    return { removedCount: 0, skippedCount };
  }

  for (const id of deletedSet) {
    delete sourceDoc.nodes[id];
  }
  removeOrigins(sourceDoc, deletedSet);
  if (sourceDoc.boundaries) {
    sourceDoc.boundaries = sourceDoc.boundaries.filter((b) => !deletedSet.has(b.nodeId));
  }
  if (sourceDoc.relationships) {
    sourceDoc.relationships = sourceDoc.relationships.filter(
      (r) => !deletedSet.has(r.sourceNodeId) && !deletedSet.has(r.targetNodeId),
    );
  }
  sourceDoc.meta.updatedAt = new Date().toISOString();
  return { removedCount: deletedSet.size, skippedCount };
}
