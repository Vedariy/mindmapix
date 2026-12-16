// SPDX-License-Identifier: Apache-2.0

import type { AssetMeta, MapDocument, MindNode, ContentUnit } from '../../core/model/types';
import { createId } from '../../core/model/document';
import type { EditorController } from '../../core/store/editorStore';
import { mapRepository } from '../../io/storage/mapRepository';
import {
  materialize,
  nativeBranch,
  projectionOf,
  projectionNodes,
  type Packet,
  type Choices,
} from '../../core/model/projections';
import { checklistParts } from './projectionSources';
import { resolveTreeOverlapsFromNode } from '../../core/layout/smartLayout';

export interface Check {
  id: string;
  title: string;
  done: boolean;
  result: string;
  source?: string;
}
export interface Checklist {
  kind: 'checklist';
  title: string;
  items: Check[];
  history: { date: string; items: Check[] }[];
}
export interface Sketch {
  kind: 'sketch';
  title: string;
  scene: string;
  preview: string;
  links: { element: string; source: string }[];
}
export interface Frame {
  kind: 'figma';
  title: string;
  key: string;
  node: string;
  versions: { id: string; at: string; image: string }[];
}
export type WorkCard = Checklist | Sketch | Frame;
export const TYPE = 'plugin:work-tools';
export const caption = (n?: MindNode) =>
  n?.text || n?.fallbackRepresentation?.text || 'Без названия';
export function cardOf(n?: MindNode, doc?: MapDocument): WorkCard | undefined {
  const c = n?.content;
  if (c?.type !== TYPE || !('data' in c)) return;
  const w = c.data?.card as WorkCard;
  if (!w || typeof w.title !== 'string') return;
  const isCheck = (v: Check) =>
    v &&
    typeof v.id === 'string' &&
    typeof v.title === 'string' &&
    typeof v.done === 'boolean' &&
    typeof v.result === 'string';
  const refs = c.nodeRefs ?? {};
  const parts = doc && w.kind === 'checklist' ? projectionNodes(doc, projectionOf(n)) : undefined;
  const resolve = (i: Check) => ({
    ...i,
    title: parts?.get(i.id)?.text ?? i.title,
    done: parts?.has(i.id + '-done') ? parts.get(i.id + '-done')!.text === 'Выполнено' : i.done,
    result: parts?.has(i.id + '-note')
      ? parts.get(i.id + '-note')!.text === 'Результат не указан'
        ? ''
        : parts.get(i.id + '-note')!.text
      : i.result,
    source: Object.hasOwn(refs, i.id) ? refs[i.id] : undefined,
  });
  if (
    w.kind === 'checklist' &&
    Array.isArray(w.items) &&
    w.items.every(isCheck) &&
    Array.isArray(w.history) &&
    w.history.every(
      (h) => h && typeof h.date === 'string' && Array.isArray(h.items) && h.items.every(isCheck),
    )
  )
    return {
      ...w,
      items: w.items.map(resolve),
      history: w.history.map((h) => ({ ...h, items: h.items.map(resolve) })),
    };
  if (w.kind === 'sketch' && typeof w.scene === 'string' && typeof w.preview === 'string')
    return { ...w, links: Object.entries(refs).map(([element, source]) => ({ element, source })) };
  if (
    w.kind === 'figma' &&
    validFrame(w.key, w.node) &&
    Array.isArray(w.versions) &&
    w.versions.every(
      (v) =>
        v && typeof v.image === 'string' && typeof v.id === 'string' && typeof v.at === 'string',
    )
  )
    return w;
}
function validFrame(key: string, node: string) {
  return (
    typeof key === 'string' &&
    /^[A-Za-z0-9_-]{1,128}$/.test(key) &&
    typeof node === 'string' &&
    /^\d+:\d+$/.test(node)
  );
}
export function figmaFrame(input: string): Frame {
  const url = new URL(input.trim());
  const [, type, key] = url.pathname.split('/');
  const node = url.searchParams.get('node-id')?.replace('-', ':') ?? '';
  if (
    url.protocol !== 'https:' ||
    !['www.figma.com', 'figma.com'].includes(url.host) ||
    !['design', 'file', 'proto'].includes(type) ||
    !validFrame(key, node)
  )
    throw new Error('В Figma выберите фрейм и скопируйте ссылку на выделение с node-id.');
  return { kind: 'figma', title: 'Фрейм Figma', key, node, versions: [] };
}
export const frameUrl = (f: Frame) =>
  `https://www.figma.com/design/${f.key}/?node-id=${f.node.replace(':', '-')}`;
export const item = (title: string, source?: string): Check => ({
  id: crypto.randomUUID(),
  title,
  source,
  done: false,
  result: '',
});
export function checklist(doc: MapDocument, ids: string[]): Checklist {
  const root = doc.nodes[ids[0]];
  const initial = ids.length === 1 && root?.childrenIds.length ? root.childrenIds : ids;
  return {
    kind: 'checklist',
    title: 'Проверка · ' + caption(root),
    items: initial.filter((id) => doc.nodes[id]).map((id) => item(caption(doc.nodes[id]), id)),
    history: [],
  };
}
export function repeat(list: Checklist): Checklist {
  return {
    ...list,
    history: [{ date: new Date().toISOString(), items: list.items }, ...list.history],
    items: list.items.map((i) => item(i.title, i.source)),
  };
}
export function markdown(list: Checklist) {
  return [
    '# ' + list.title,
    '',
    ...list.items.map(
      (i) => `- [${i.done ? 'x' : ' '}] ${i.title}${i.result ? ' — ' + i.result : ''}`,
    ),
  ].join('\n');
}
export function cardContent(w: WorkCard): ContentUnit {
  const image =
    w.kind === 'sketch' ? w.preview : w.kind === 'figma' ? w.versions[0]?.image : undefined;
  const text =
    w.kind === 'checklist'
      ? `${w.title} · ${w.items.filter((i) => i.done).length}/${w.items.length}\n${w.items.map((i) => (i.done ? '☑ ' : '☐ ') + i.title).join('\n')}`
      : w.title;
  const assetIds =
    w.kind === 'sketch'
      ? [w.scene, w.preview]
      : w.kind === 'figma'
        ? w.versions.map((v) => v.image)
        : [];
  const card = structuredClone(w);
  const refs = new Map<string, string>();
  if (card.kind === 'sketch') {
    for (const l of card.links) refs.set(l.element, l.source);
    card.links = [];
  } else if (card.kind === 'checklist') {
    for (const i of [...card.items, ...card.history.flatMap((h) => h.items)]) {
      if (i.source) refs.set(i.id, i.source);
      delete i.source;
    }
  }
  return {
    content: { type: TYPE, data: { card }, assetIds, nodeRefs: Object.fromEntries(refs) },
    fallbackRepresentation: {
      text,
      visual: image
        ? { kind: 'asset', assetId: image }
        : { kind: 'icon', icon: w.kind === 'figma' ? 'link' : 'table' },
    },
  };
}
export function saveCard(
  editor: EditorController,
  parent: string,
  card: WorkCard,
  id?: string,
  assets: AssetMeta[] = [],
  projection?: { packet: Packet; choices?: Choices; received?: string },
) {
  const unit = cardContent(card);
  let saved = id;
  editor.applyDocMutation((id ? 'Обновление · ' : 'Добавление · ') + card.title, (doc) => {
    const n = id ? doc.nodes[id] : nativeBranch(doc, parent, card.title);
    if (!n || n.locked || (id && cardOf(n)?.kind !== card.kind))
      throw new Error('Карточка недоступна');
    saved = n.id;
    for (const a of assets) doc.assets[a.id] = a;
    n.content = unit.content;
    n.fallbackRepresentation = unit.fallbackRepresentation;
    n.text = card.title;
    if (card.kind === 'checklist') {
      const incoming = checklistParts(card);
      const choices = new Map(incoming.parts.map((a) => [a.key, 'incoming' as const]));
      materialize(doc, n, incoming, choices);
    } else if (projection)
      materialize(doc, n, projection.packet, projection.choices, projection.received);
    if (!id) {
      doc.nodes[parent].collapsed = false;
      resolveTreeOverlapsFromNode(doc, parent, { anchorChildId: n.id });
    }
  });
  if (!id && saved) {
    editor.selectNode(saved);
    editor.ensureNodeVisible(saved, { includeInlineEditor: false, requireMountedCanvas: true });
  }
  return saved;
}
export async function storeBlob(mapId: string, blob: Blob, name: string): Promise<AssetMeta> {
  const id = createId({ entity: 'asset', origin: 'manual' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await mapRepository.saveSingleAsset(mapId, id, bytes, blob.type);
  return { id, mimeType: blob.type, byteSize: bytes.length, originalName: name };
}
export function download(data: string, name: string) {
  const url = URL.createObjectURL(new Blob([data], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name.replace(/[\\/:*?"<>|]/g, '-');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
