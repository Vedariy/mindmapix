// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react';
import { mapSpaces } from '../../core/model/mapSpaces';
import { useLanguage } from '../../core/model/interfaceLanguage';
import type { MapSummary, Workspace } from '../../core/model/types';

export function MapSpacesDialog({ map, spaces, create, save, close }: {
  map: MapSummary;
  spaces: Workspace[];
  create: (name: string) => Promise<Workspace>;
  save: (ids: string[]) => Promise<void>;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useLanguage();
  const [ids, setIds] = useState(() => mapSpaces(map));
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => el.close?.();
  }, []);
  const valid = ids.some(id => spaces.some(ws => ws.id === id)) || !!name.trim();
  return <dialog ref={ref} className="sky-create map-spaces" aria-labelledby="map-spaces-heading"
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <form onSubmit={async e => {
      e.preventDefault();
      if (!valid || busy) return;
      setBusy(true);
      setFailed(false);
      try {
        const next = ids.filter(id => spaces.some(ws => ws.id === id));
        if (name.trim()) {
          const created = await create(name.trim());
          next.push(created.id);
          setIds(next);
          setName('');
        }
        await save(next);
        close();
      } catch {
        setBusy(false);
        setFailed(true);
      }
    }}>
      <strong id="map-spaces-heading">{t('Показать в…')} · {map.title}</strong>
      <small>{t('Изменения карты будут видны во всех выбранных пространствах.')}</small>
      <div className="map-spaces-list">
        {spaces.map(ws => <label key={ws.id}>
          <input type="checkbox" disabled={busy} checked={ids.includes(ws.id)}
            onChange={e => setIds(e.target.checked ? [...ids, ws.id] : ids.filter(id => id !== ws.id))} />
          {ws.name}
        </label>)}
      </div>
      <input className="input-control" disabled={busy} value={name} onChange={e => setName(e.target.value)}
        aria-label={t('Новое пространство')} placeholder={'＋ ' + t('Новое пространство')} />
      {!valid && <small>{t('Выберите хотя бы одно пространство.')}</small>}
      {failed && <small role="alert">{t('Не удалось сохранить изменения.')}</small>}
      <div className="map-spaces-actions">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={close}>{t('Отмена')}</button>
        <button className="btn btn-primary" disabled={!valid || busy}>{t('Готово')}</button>
      </div>
    </form>
  </dialog>;
}
