// SPDX-License-Identifier: MIT

import { ExternalLink, Globe, RotateCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { WebResourceRequest } from '../../core/plugins/webResource';
import './webResource.css';

export function WebResourcePane({
  request,
  widthPercent,
  onClose,
}: {
  request: WebResourceRequest;
  widthPercent: number;
  onClose: () => void;
}) {
  const { editor, nodeId, url } = request;
  const [version, reload] = useState(0);
  const title = editor.store.state.doc.nodes[nodeId]?.text || new URL(url).hostname;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !editor.store.state.editingNodeId) onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [editor, onClose]);
  useEffect(() => {
    if (editor.store.state.doc.settings.viewMode !== 'radial')
      editor.ensureNodeVisible(nodeId, { requireMountedCanvas: true, includeInlineEditor: false, animate: false });
  }, [editor, nodeId]);
  return (
    <aside
      className="web-resource-pane"
      aria-label="Веб-ресурс"
      style={{ width: widthPercent + '%' }}
    >
      <header>
        <Globe size={18} aria-hidden />
        <strong title={title}>{title}</strong>
        <button
          className="icon-btn"
          aria-label="Загрузить исходную страницу заново"
          title="Загрузить исходную страницу заново"
          onClick={() => reload((n) => n + 1)}
        >
          <RotateCw size={16} />
        </button>
        <button
          className="icon-btn"
          aria-label="Закрыть веб-ресурс"
          title="Закрыть веб-ресурс (Esc)"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </header>
      <div className="web-resource-address" dir="ltr" title={url}>
        {url}
      </div>
      <iframe
        key={version}
        src={url}
        title={'Веб-ресурс · ' + title}
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
        allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'"
      />
      {/* Cross-origin frame policies do not expose a reliable load error. Keep the source accessible. */}
      <footer>
        <span>Некоторые сайты запрещают показ внутри карты.</span>
        <a href={url} target="_blank" rel="noopener noreferrer">
          Открыть в новой вкладке <ExternalLink size={14} />
        </a>
      </footer>
    </aside>
  );
}
