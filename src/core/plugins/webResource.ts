// SPDX-License-Identifier: MIT

import type { MindNode } from '../model/types';
import type { EditorController } from '../store/editorStore';

export const WEB_RESOURCE_EVENT = 'mindmapix:web-resource';
export type WebResourceRequest = {
  editor: EditorController;
  mapId: string;
  nodeId: string;
  url: string;
};

export function webAddress(value: string): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!/^https?:\/\//i.test(raw) || /[\s\\\u0000-\u001f]/.test(raw) || raw.length > 8192)
    return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.href.length > 8192) return null;
    if (
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
      return url.href;
  } catch {
    return null;
  }
  return null;
}

export function resourceAddress(node: MindNode): string | undefined {
  return node.content?.type === 'link'
    ? node.content.url
    : node.attachments.links.find((link) => link.kind === 'WEB')?.url;
}

// This is a user gesture, not document state. Loading or replaying a map never navigates.
export function requestWebResource(editor: EditorController, nodeId: string) {
  const { doc } = editor.store.state;
  const node = doc.nodes[nodeId];
  if (!node) return;
  const url = webAddress(resourceAddress(node) ?? '');
  if (!url || doc.settings.aiAccessPolicy === 'air-gapped') {
    window.alert(
      !url
        ? 'Проверьте адрес веб-ресурса. Нужен HTTPS или локальный HTTP без пароля.'
        : 'В изолированном режиме нельзя открывать веб-ресурсы.',
    );
    return;
  }
  window.dispatchEvent(
    new CustomEvent<WebResourceRequest>(WEB_RESOURCE_EVENT, {
      cancelable: true,
      detail: { editor, mapId: doc.id, nodeId, url },
    }),
  );
}
