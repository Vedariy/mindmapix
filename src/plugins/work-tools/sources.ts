// SPDX-License-Identifier: Apache-2.0

import type { IntegrationContribution } from '../../core/plugins/types';
import { publicIssues } from './publicIssues';
function fromSensor(
  entity: string,
  r: {
    last_updated?: string;
    last_changed: string;
    state: string;
    attributes?: { unit_of_measurement?: string };
  },
) {
  return {
    time: r.last_updated ?? r.last_changed,
    subject: entity,
    value: r.state,
    unit: r.attributes?.unit_of_measurement ?? '',
    method: 'Датчик',
  };
}

function destination(value: string) {
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
  )
    throw new Error('Укажите HTTPS или локальный адрес 127.0.0.1.');
  return url;
}
async function response(url: URL, signal: AbortSignal, init: RequestInit = {}) {
  const r = await fetch(url, {
    ...init,
    signal,
    redirect: 'error',
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!r.ok) throw new Error('Ошибка источника · ' + r.status);
  return r;
}
export const sources: IntegrationContribution[] = [
  {
    id: 'weather',
    label: 'Open-Meteo',
    locality: 'remote',
    capabilities: ['read'],
    permissions: 'Передать координаты в Open-Meteo. Текущая погода по модели.',
    form: { fields: ['Широта', 'Долгота'], operation: 'read' },
    async invoke(_op, { fields }, signal) {
      const [lat, lon] = (fields as string[]).map(Number);
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new Error('Проверьте координаты');
      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.search = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        current: 'temperature_2m,relative_humidity_2m,precipitation',
      }).toString();
      const { current: c } = await (await response(url, signal)).json();
      return {
        text: `Open-Meteo · модель · ${c.time} UTC\n${c.temperature_2m} °C · влажность ${c.relative_humidity_2m}% · осадки ${c.precipitation} мм`,
        url: 'https://open-meteo.com/',
        readings: [
          ['Температура', c.temperature_2m, '°C'],
          ['Влажность воздуха', c.relative_humidity_2m, '%'],
          ['Осадки', c.precipitation, 'мм'],
        ].map(([subject, value, unit]) => ({
          subject,
          time: c.time + 'Z',
          value: String(value ?? ''),
          unit,
          method: 'Модель',
        })),
      };
    },
  },
  {
    id: 'home-assistant',
    label: 'Home Assistant',
    locality: 'remote',
    capabilities: ['read'],
    permissions:
      'Прямой запрос к указанному серверу. Нужны разрешённый CORS и токен этого сервера.',
    form: {
      fields: [
        'Адрес сервера',
        'Датчик · sensor.soil_moisture',
        'История в часах · 0 для текущего',
      ],
      operation: 'read',
      credential: true,
    },
    async invoke(_op, { fields, credential }, signal) {
      const [base, entity, hours] = fields as string[];
      if (!/^sensor\.[\w]+$/.test(entity)) throw new Error('Выберите сенсор sensor.*');
      if (!/^\d{1,3}$/.test(hours) || Number(hours) > 168) throw new Error('Укажите 0–168 часов');
      if (Number(hours) > 0) {
        const from = new Date(Date.now() - Number(hours) * 3600000).toISOString();
        const url = new URL('/api/history/period/' + from, destination(base));
        url.searchParams.set('filter_entity_id', entity);
        const [readings] = await (
          await response(url, signal, { headers: { Authorization: 'Bearer ' + credential } })
        ).json();
        const rows = (readings ?? [])
          .slice(-100)
          .map((r: { last_changed: string; state: string }) => r.last_changed + ' · ' + r.state);
        return {
          text: entity + ' · последние ' + rows.length + ' записей\n' + rows.join('\n'),
          readings: (readings ?? [])
            .slice(-100)
            .map((r: Parameters<typeof fromSensor>[1]) => fromSensor(entity, r)),
        };
      }
      const url = new URL('/api/states/' + entity, destination(base));
      const reading = await (
        await response(url, signal, { headers: { Authorization: 'Bearer ' + credential } })
      ).json();
      return {
        text: `${entity} · ${reading.state} ${reading.attributes?.unit_of_measurement ?? ''} · ${reading.last_updated}`,
        readings: [fromSensor(entity, reading)],
      };
    },
  },
  {
    id: 'webhook',
    label: 'n8n / Webhook',
    locality: 'remote',
    capabilities: ['project'],
    permissions:
      'Прямая отправка выбранного текста методом POST. Адресат может запускать автоматизации. Требуется CORS.',
    form: { fields: ['URL вебхука'], operation: 'project' },
    async invoke(_op, { fields, text, uuid }, signal) {
      const url = destination((fields as string[])[0]);
      const result = await response(url, signal, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, requestId: uuid }),
      });
      return {
        text: (await result.text()).slice(0, 16000) || 'Доставлено · HTTP ' + result.status,
      };
    },
  },
  publicIssues,
];
