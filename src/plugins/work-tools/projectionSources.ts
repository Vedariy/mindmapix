// SPDX-License-Identifier: Apache-2.0
import type { Packet, Part, FormKind } from '../../core/model/projections';
import { validPacket } from '../../core/model/projections';
import type { Checklist, Frame } from './model';

export function packet(kind: FormKind, provider: string, identity: string, title: string): Packet {
  return { kind, provider, identity, title, parts: [], limits: [], links: [], readings: [] };
}
export function prepared(p: Packet) {
  if (!p.parts.length) throw Error('Нет доступных частей для разбора.');
  if (!validPacket(p) || JSON.stringify(p).length > 1500000)
    throw Error('Проверьте уникальность частей или выберите меньший фрагмент (до 1200 узлов).');
  return p;
}
export function checklistParts(list: Checklist) {
  const p = packet('activity', 'Чеклист', 'local', list.title);
  for (const i of list.items) {
    p.parts.push(
      { key: i.id, role: 'item', text: i.title },
      { key: i.id + '-done', parent: i.id, text: i.done ? 'Выполнено' : 'Открыто', role: 'status' },
      {
        key: i.id + '-note',
        parent: i.id,
        text: i.result || 'Результат не указан',
        role: 'result',
      },
    );
  }
  p.readings = [
    { title: 'Действия', keys: list.items.map((i) => i.id) },
    { title: 'Результаты', keys: list.items.map((i) => i.id + '-note') },
  ];
  return p;
}

type Layer = {
  id: string;
  type: string;
  name: string;
  visible?: boolean;
  componentId?: string;
  characters?: string;
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number };
  cornerRadius?: number;
  style?: { fontSize: number };
  fills?: {
    type: string;
    visible?: boolean;
    color?: { r: number; g: number; b: number; a: number };
  }[];
  children?: Layer[];
};
export function localFramePacket(raw: string, linked?: Pick<Frame, 'key' | 'node'>) {
  const data = JSON.parse(raw);
  const layer = (linked && data?.nodes?.[linked.node]?.document) ?? data?.document ?? data;
  if (layer?.type === 'DOCUMENT') throw Error('Выберите один фрейм, а не файл целиком.');
  if (
    linked &&
    (layer?.id !== linked.node || (data?.fileKey !== undefined && data.fileKey !== linked.key))
  )
    throw Error('В файле другой фрейм. Проверьте ключ файла и ID выделения.');
  return framePacket(
    linked ? linked.key + '/' + linked.node : 'local/' + String(layer?.id),
    String(data?.version ?? 'локально'),
    layer,
  );
}

export function framePacket(identity: string, revision: string, input: unknown) {
  const root = input as Layer;
  if (!root || typeof root.name !== 'string' || typeof root.id !== 'string')
    throw Error('Нужен выбранный фрейм с именем и ID.');
  const p = packet('composition', 'Figma', identity, root.name);
  p.revision = revision;
  const definitions = new Set<string>();
  let skipped = 0;
  const visit = (a: Layer, parent?: string, depth = 1) => {
    if (a.visible === false) {
      skipped++;
      return;
    }
    if (
      !a.id ||
      typeof a.id !== 'string' ||
      typeof a.type !== 'string' ||
      depth > 36 ||
      p.parts.length >= 900
    )
      throw Error('Выберите фрагмент до 900 слоёв и 36 уровней.');
    const b = a.absoluteBoundingBox;
    const paint = Array.isArray(a.fills)
      ? a.fills.find((f) => f.visible !== false && f.type === 'SOLID')?.color
      : undefined;
    const color = paint
      ? '#' +
        [paint.r, paint.g, paint.b, paint.a ?? 1]
          .map((v) =>
            Math.min(255, Math.max(0, Math.round(v * 255)))
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
      : undefined;
    const role = a.type;
    const key = a.id;
    const definition = typeof a.componentId === 'string' ? a.componentId : undefined;
    const label = a.type === 'TEXT' ? (a.characters ?? a.name) : a.name;
    const part: Part = { key, role, parent, text: String(label ?? a.type), definition };
    if (b)
      part.bounds = {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        fill: color,
        radius: a.cornerRadius,
        font: a.style?.fontSize,
      };
    p.parts.push(part);
    if (definition) definitions.add(definition);
    for (const child of a.children ?? []) visit(child, key, depth + 1);
  };
  visit(root);
  const layerIds = new Set(p.parts.map((a) => a.key));
  let outside = 0;
  for (const id of definitions) {
    if (!layerIds.has(id)) {
      outside++;
      p.parts.push({ key: id, text: 'Внешний компонент · ' + id, role: 'dependency' });
    }
  }
  p.links = p.parts.flatMap((a) =>
    a.definition ? [{ from: a.key, to: a.definition, label: 'экземпляр' }] : [],
  );
  p.readings = [
    { title: 'Состав', keys: p.parts.filter((a) => a.role !== 'dependency').map((a) => a.key) },
    {
      title: 'Сценарий',
      keys: p.parts.filter((a) => ['TEXT', 'INSTANCE'].includes(a.role)).map((a) => a.key),
    },
    {
      title: 'Компоненты',
      keys: p.parts
        .filter((a) => ['dependency', 'INSTANCE', 'COMPONENT'].includes(a.role))
        .map((a) => a.key),
    },
  ];
  p.limits.push(
    'Видимые слои выделения. Сборка приближённая, без эффектов, изображений и исходных шрифтов.',
    '«Сценарий» показывает подписи и экземпляры в порядке слоёв. Переходы и смысл действий задаёт автор.',
  );
  if (skipped) p.limits.push('Скрытые группы исключены · ' + skipped);
  if (outside)
    p.limits.push(
      'За пределами фрейма · ' + outside + ' определений. Сохранены ссылки и видимые экземпляры.',
    );
  return prepared(p);
}

export type Figure = {
  id: string;
  type: string;
  text?: string;
  containerId?: string | null;
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  x: number;
  y: number;
  width: number;
  height: number;
};
export function sketchPacket(title: string, els: readonly Figure[]) {
  const p = packet('composition', 'Excalidraw', 'scene', title);
  const ids = new Set(els.map((e) => e.id));
  for (const e of [...els].sort((a, b) => Number(!!a.containerId) - Number(!!b.containerId))) {
    const owner = e.containerId && ids.has(e.containerId) ? e.containerId : undefined;
    p.parts.push({
      key: e.id,
      parent: owner,
      text:
        e.text ??
        (
          {
            rectangle: 'Блок',
            diamond: 'Выбор',
            ellipse: 'Область',
            arrow: 'Стрелка',
            line: 'Линия',
            image: 'Изображение',
          } as Record<string, string>
        )[e.type] ??
        e.type,
      role: e.type,
      bounds: { x: e.x, y: e.y, width: Math.abs(e.width), height: Math.abs(e.height) },
    });
    const a = e.startBinding?.elementId,
      b = e.endBinding?.elementId;
    if (a && b && ids.has(a) && ids.has(b)) p.links!.push({ from: a, to: b, label: 'переход' });
  }
  p.readings = [
    { title: 'Подписи', keys: p.parts.filter((a) => a.role === 'text').map((a) => a.key) },
  ];
  return prepared(p);
}

// RFC 4180 quoting, including escaped quotes, CRLF and embedded newlines.
export function parseDelimited(input: string, separator?: string) {
  const text = input.replace(/^\uFEFF/, '');
  const row1 = text.split(/\r?\n/, 1)[0];
  const sep =
    separator ?? ['\t', ';', ','].sort((a, b) => row1.split(b).length - row1.split(a).length)[0];
  let q = false,
    value = '',
    row: string[] = [];
  const out: string[][] = [];
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (q && text[i + 1] === '"') {
        value += '"';
        i++;
      } else if (q || !value) q = !q;
      else value += c;
    } else if (!q && (c === sep || c === '\n' || c === '\r' || c === undefined)) {
      row.push(value);
      value = '';
      if (c !== sep) {
        if (row.some((s) => s.trim())) out.push(row);
        row = [];
        if (c === '\r' && text[i + 1] === '\n') i++;
      }
    } else if (c !== undefined) value += c;
  }
  if (q) throw Error('Незакрытая кавычка в таблице.');
  return out;
}
export type Mode = 'records' | 'matrix' | 'series';
export type Reading = {
  time: string;
  subject: string;
  value: string;
  unit: string;
  method: string;
  issued?: string;
};
export const columns = ['Время', 'Объект', 'Значение', 'Единица', 'Способ', 'Выпуск'];
export function seriesPacket(
  provider: string,
  identity: string,
  title: string,
  readings: Reading[],
) {
  const rows = [
    columns,
    ...readings.map((r) => [r.time, r.subject, r.value, r.unit, r.method, r.issued ?? '']),
  ];
  return tablePacket(provider, identity, title, rows, 'series', 0);
}
export function tablePacket(
  provider: string,
  identity: string,
  title: string,
  rows: string[][],
  mode: Mode = 'records',
  index = 0,
) {
  if (rows.length < 2 || !rows[0]?.length) throw Error('Нужны заголовки и хотя бы одна строка.');
  const p = packet(mode === 'series' ? 'series' : 'records', provider, identity, title);
  const header = rows[0].map((s) => s.trim());
  if (mode === 'series' && (index !== 0 || header.length < 5 || header.length > 6))
    throw Error(
      'Для ряда нужны время, объект, значение, единица, способ и при наличии дата выпуска.',
    );
  if (new Set(header).size !== header.length || header.some((h) => !h) || !header[index])
    throw Error('Нужны разные непустые заголовки.');
  if (rows.some((r) => r.length > header.length))
    throw Error('Строка длиннее заголовка. Проверьте разделитель.');
  const times: string[] = [],
    values: string[] = [];
  for (const row of rows.slice(1)) {
    const title = row[index]?.trim();
    if (!title) throw Error('У каждой строки должен быть ключ.');
    if (mode === 'series' && (!Number.isFinite(Date.parse(title)) || !row[1]?.trim()))
      throw Error('Для замера укажите время в формате ISO и объект наблюдения.');
    const key = JSON.stringify([
      header[index],
      title,
      ...(mode === 'series' ? [row[1], row[4], row[5] ?? ''] : []),
    ]);
    p.parts.push({
      key,
      text: title,
      role: mode === 'series' ? 'measurement' : 'record',
      field: header[index],
    });
    times.push(key);
    header.forEach((field, i) => {
      if (i === index) return;
      const cell = JSON.stringify([key, field]),
        value = row[i] ?? '';
      p.parts.push({
        key: cell,
        parent: key,
        text: field + ' · ' + value,
        field,
        role: mode === 'matrix' ? 'intersection' : 'cell',
        column: mode === 'series' ? i : undefined,
      });
      if (mode === 'series' && i === 2) values.push(cell);
    });
  }
  p.excerpt = JSON.stringify(rows);
  p.readings = [
    { title: mode === 'series' ? 'Время' : 'Записи', keys: times },
    { title: 'Значения', keys: values },
  ];
  if (mode === 'matrix')
    p.limits.push('У ячейки две координаты — ключ строки и заголовок столбца.');
  if (provider === 'sheets')
    p.limits.push('Последние значения диапазона. Формулы не пересчитываются.');
  return prepared(p);
}
export function valueOf(part: { text: string; field?: string; parent?: string }) {
  const prefix = part.field + ' · ';
  return part.parent && part.field && part.text.startsWith(prefix)
    ? part.text.slice(prefix.length)
    : part.text;
}

export function markdownPacket(
  text: string,
  title: string,
  provider = 'Markdown',
  identity = title,
) {
  const p = packet('document', provider, identity, title);
  p.excerpt = text;
  const stack: { key: string; level: number }[] = [];
  const anchors = new Map<string, string>();
  let body: string[] = [];
  function emit(label: string, level?: number) {
    if (!label.trim()) return;
    if (level) while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    const blockId = label.match(/\s\^([\w-]+)$/)?.[1];
    const key = blockId ? '^' + blockId : 'b' + p.parts.length;
    p.parts.push({
      key,
      parent: stack.at(-1)?.key,
      text: label.trim(),
      role: level ? 'heading' : 'paragraph',
    });
    if (level) {
      stack.push({ key, level });
      anchors.set(label.trim(), key);
    }
    if (blockId) anchors.set('^' + blockId, key);
  }
  const flush = () => {
    emit(body.join('\n'));
    body = [];
  };
  let code = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) code = !code;
    const h = !code && line.match(/^(#{1,6})\s+(.+)/);
    if (h) {
      flush();
      emit(h[2], h[1].length);
    } else if (!code && !line.trim()) flush();
    else body.push(line);
  }
  flush();
  const unresolved = new Set<string>();
  for (const item of p.parts)
    for (const match of item.text.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
      const [name, section] = match[1].split('#');
      const target =
        section && (!name || name === title.replace(/\.md$/i, ''))
          ? anchors.get(section)
          : anchors.get(match[1]);
      if (target) p.links!.push({ from: item.key, to: target, label: 'ссылка' });
      else unresolved.add(match[1]);
    }
  if (unresolved.size)
    p.limits.push('Ссылки за пределами фрагмента · ' + [...unresolved].join(', '));
  return prepared(p);
}

export function dialoguePacket(input: unknown, title: string) {
  const messages = Array.isArray(input) ? input : (input as { messages?: unknown })?.messages;
  if (!Array.isArray(messages)) throw Error('Нужен JSON с массивом messages.');
  const p = packet('dialogue', 'Telegram', title, title);
  for (const msg of messages) {
    if (!msg || msg.type === 'service' || msg.id == null) continue;
    const text = Array.isArray(msg.text)
      ? msg.text
          .map((v: unknown) => (typeof v === 'string' ? v : ((v as { text?: string })?.text ?? '')))
          .join('')
      : msg.text;
    if (typeof text !== 'string' || !text) continue;
    p.parts.push({
      key: String(msg.id),
      role: 'quote',
      text: [msg.from, msg.date, text].filter((v) => typeof v === 'string').join(' · '),
    });
  }
  const ids = new Set(p.parts.map((v) => v.key));
  for (const m of messages)
    if (m && ids.has(String(m.id)) && ids.has(String(m.reply_to_message_id)))
      p.links!.push({ from: String(m.id), to: String(m.reply_to_message_id), label: 'ответ' });
  p.limits.push('Только текст, авторы, даты и связи ответов. Участники не приглашаются в карту.');
  return prepared(p);
}
export function fieldsPacket(
  provider: string,
  identity: string,
  title: string,
  fields: Record<string, unknown>,
  kind: FormKind = 'evidence',
) {
  const p = packet(kind, provider, identity, title);
  for (const [field, v] of Object.entries(fields))
    if (typeof v === 'string' && v)
      p.parts.push({ key: field, text: field + ' · ' + v, field, role: 'field' });
  return prepared(p);
}
