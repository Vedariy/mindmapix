// SPDX-License-Identifier: MIT

import { ExternalLink, Globe, RotateCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { WebResourceRequest } from '../../core/plugins/webResource';
import { useLanguage } from '../../core/model/interfaceLanguage';
import './webResource.css';

export function youtubePlayerUrl(source: string): string | null {
  const url = new URL(source);
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  const host = url.hostname.replace(/^www\./, '');
  const path = url.pathname.replace(/\/$/, '');
  let id: string | null | undefined;
  if (host === 'youtu.be') {
    id = path.slice(1);
  } else if (['youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)) {
    id = path === '/watch' ? url.searchParams.get('v') : path.match(/^\/(?:shorts|live|embed)\/([^/]+)$/)?.[1];
  } else if (host === 'youtube-nocookie.com') {
    id = path.match(/^\/embed\/([^/]+)$/)?.[1];
  }
  if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) return null;

  const player = new URL('https://www.youtube-nocookie.com/embed/' + id);
  const time = url.searchParams.get('start') ?? url.searchParams.get('t') ?? new URLSearchParams(url.hash.slice(1)).get('t');
  const parts = time?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (parts) {
    const seconds = Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0);
    if (Number.isSafeInteger(seconds) && seconds > 0) player.searchParams.set('start', String(seconds));
  }
  return player.href;
}

export function WebResourcePane({
  request,
  widthPercent,
  onClose,
  embedded = false,
}: {
  request: WebResourceRequest;
  widthPercent: number;
  onClose: () => void;
  embedded?: boolean;
}) {
  const { t, format } = useLanguage();
  const { editor, nodeId, url } = request;
  const player = youtubePlayerUrl(url);
  const [version, reload] = useState(0);
  const title = editor.store.state.doc.nodes[nodeId]?.text || new URL(url).hostname;
  useEffect(() => {
    if (embedded) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !editor.store.state.editingNodeId) onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [editor, embedded, onClose]);
  useEffect(() => {
    if (embedded) return;
    if (editor.store.state.doc.settings.viewMode !== 'radial')
      editor.ensureNodeVisible(nodeId, { requireMountedCanvas: true, includeInlineEditor: false, animate: false });
  }, [editor, embedded, nodeId]);

  const body = (
    <>
      <div className="web-resource-address-bar">
        <div className="web-resource-address" dir="ltr" title={url}>
          {url}
        </div>
        {embedded && (
          <button
            type="button"
            className="icon-btn"
            aria-label={t('Загрузить исходную страницу заново')}
            title={t('Загрузить исходную страницу заново')}
            onClick={() => reload((n) => n + 1)}
          >
            <RotateCw size={15} />
          </button>
        )}
      </div>
      <iframe
        key={url + '#' + version}
        src={player ?? url}
        title={format('Веб-ресурс · {title}', { title })}
        sandbox={player ? 'allow-scripts allow-same-origin allow-presentation' : 'allow-scripts allow-forms'}
        referrerPolicy={player ? 'origin' : 'no-referrer'}
        allowFullScreen={!!player}
        allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'"
      />
      {/* Cross-origin frame policies do not expose a reliable load error. Keep the source accessible. */}
      <footer>
        <span>{t('Некоторые сайты запрещают показ внутри карты.')}</span>
        <a href={url} target="_blank" rel="noopener noreferrer">
          {t('Открыть в новой вкладке')} <ExternalLink size={14} />
        </a>
      </footer>
    </>
  );

  if (embedded) {
    return <div className="web-resource-pane web-resource-embedded">{body}</div>;
  }

  return (
    <aside
      className="web-resource-pane"
      aria-label={t('Веб-ресурс')}
      style={{ width: widthPercent + '%' }}
    >
      <header>
        <Globe size={18} aria-hidden />
        <strong title={title}>{title}</strong>
        <button
          className="icon-btn"
          aria-label={t('Загрузить исходную страницу заново')}
          title={t('Загрузить исходную страницу заново')}
          onClick={() => reload((n) => n + 1)}
        >
          <RotateCw size={16} />
        </button>
        <button
          className="icon-btn"
          aria-label={t('Закрыть веб-ресурс')}
          title={t('Закрыть веб-ресурс (Esc)')}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </header>
      {body}
    </aside>
  );
}
