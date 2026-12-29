// SPDX-License-Identifier: MIT
import { Database, Download, FileClock, FileQuestion, HardDrive, HelpCircle } from 'lucide-react';
import { getLocaleTag, translate, useLanguage } from '../../core/model/interfaceLanguage';
import type { MapSummary } from '../../core/model/types';
import './mapStorage.css';

const states = {
  browser: [
    Database,
    'Только в браузере',
    'Карта в IndexedDB. Запись в файл .omx не подтверждена.',
  ],
  found: [HardDrive, 'Найден файл', 'При поиске найден файл с тем же ID. Версии могут отличаться.'],
  saved: [HardDrive, 'На диске', 'Эта версия записана в файл .omx и сохранена в браузере.'],
  changed: [
    FileClock,
    'Изменения в браузере',
    'Версия в браузере отличается от последней записи в файл .omx.',
  ],
  linked: [
    FileQuestion,
    'Файл привязан',
    'Версия файла неизвестна. Сохраните карту ещё раз для сверки.',
  ],
  download: [
    Download,
    'Скачивание',
    'Браузер получил файл для скачивания. Завершение загрузки неизвестно.',
  ],
  unknown: [HelpCircle, 'Статус неизвестен', 'Не удалось прочитать сведения о файле.'],
} as const;

function stateOf(map: MapSummary): keyof typeof states {
  return map.localFile?.state ?? 'browser';
}

export function storageLocation(map: MapSummary): string | undefined {
  const file = map.localFile;
  if (!file) return undefined;
  return file.path || file.name || undefined;
}

export function storageHint(map: MapSummary) {
  const file = map.localFile;
  const location = storageLocation(map);
  const date = file?.savedAt && new Date(file.savedAt).toLocaleString(getLocaleTag());
  return [translate(states[stateOf(map)][2]), location, date].filter(Boolean).join(' · ');
}

export function MapStorage({
  map,
  view = 'label',
}: {
  map: MapSummary;
  view?: 'icon' | 'label' | 'path' | 'detail';
}) {
  const { t } = useLanguage();
  const state = stateOf(map);
  const [Icon, label] = states[state];
  const file = map.localFile;
  const location = storageLocation(map);
  const showLocation = view === 'path' || view === 'detail';
  return (
    <small className="map-storage" data-storage={state} title={storageHint(map)}>
      <Icon aria-hidden="true" />
      {view !== 'icon' && <span className="map-storage-label">{t(label)}</span>}
      {showLocation && location && (
        <>
          <span className="map-storage-sep" aria-hidden="true">·</span>
          <span className="map-storage-path">{location}</span>
        </>
      )}
      {view === 'detail' && !file && (
        <>
          <span className="map-storage-sep" aria-hidden="true">·</span>
          <span className="map-storage-path">IndexedDB</span>
        </>
      )}
    </small>
  );
}

export function StorageLegend({ maps }: { maps: MapSummary[] }) {
  const { t } = useLanguage();
  const groups = new Map<keyof typeof states, number>();
  for (const map of maps) {
    const state = stateOf(map);
    groups.set(state, (groups.get(state) ?? 0) + 1);
  }
  return (
    <div className="storage-legend" aria-label={t('Где сохранены карты')}>
      {Array.from(groups, ([state, count]) => {
        const [Icon, label, hint] = states[state];
        return (
          <small key={state} className="map-storage" data-storage={state} title={t(hint)}>
            <Icon aria-hidden="true" />
            {t(label)} · {count}
          </small>
        );
      })}
    </div>
  );
}
