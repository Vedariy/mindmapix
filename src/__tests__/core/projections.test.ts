// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { registerIdGenerator, type EntityIdHint } from '../../core/model/idGenerator';
import { createEmptyMapDocument } from '../../core/model/document';
import { depthViews } from '../../core/model/thoughtDepth';
import { createSubmapFromNode } from '../../core/model/submap';
import { createEditorStore } from '../../core/store/editorStore';
import {
  accepted,
  differences,
  projectionNodes,
  projectionOf,
  relatedToChanges,
  selectedParts,
  project,
  type Packet,
  type Choices,
} from '../../core/model/projections';
import { decodeOmxArchive, encodeOmxArchive } from '../../io/omx/omxCodec';
import { checklist, saveCard, cardOf, figmaFrame } from '../../plugins/work-tools/model';
import {
  framePacket,
  localFramePacket,
  seriesPacket,
  parseDelimited,
  tablePacket,
  dialoguePacket,
  markdownPacket,
  sketchPacket,
} from '../../plugins/work-tools/projectionSources';
import { sampleFrame } from '../../plugins/work-tools/sampleFrame';
import { parseCalendar } from '../../plugins/work-tools/events';
import { episode, timeline } from '../../plugins/work-tools/episodes';
import { remotePacket } from '../../plugins/work-tools/remotePacket';
import {
  registerPlugin,
  setPluginEnabled,
  findContentHandlerFor,
} from '../../core/plugins/registry';
import { workToolsPlugin } from '../../plugins/work-tools';

function sample() {
  const base = createEmptyMapDocument('Сад');
  const editor = createEditorStore(base);
  const root = base.rootIds[0];
  function put(p: Packet, id?: string, choices?: Choices) {
    let saved = '';
    editor.applyDocMutation('Импорт', (doc) => {
      saved = project(doc, root, p, { id, choices });
    });
    return saved;
  }
  return { editor, root, put };
}
const make = (v: '7' | '8') => framePacket('file/1:1', v, sampleFrame(v).document);
const first = 'I2:1;4:2';
const second = 'I3:1;4:2';
describe('автономная проекция', () => {
  it('сверяет локальный JSON с полученным фреймом только для выбранного источника', () => {
    const linked = { key: 'file', node: '1:1' };
    const frame = sampleFrame('8');
    const raw = JSON.stringify(frame);
    expect(localFramePacket(raw).identity).toBe('local/1:1');
    expect(localFramePacket(raw, linked)).toEqual(make('8'));
    const nodes = { '1:1': { document: frame.document }, '1:2': { document: {} } };
    expect(localFramePacket(JSON.stringify({ version: '8', nodes }), linked)).toEqual(make('8'));
    expect(() => localFramePacket(raw, { ...linked, node: '1:2' })).toThrow(/другой фрейм/);
    expect(() => localFramePacket(JSON.stringify({ ...frame, fileKey: 'other' }), linked)).toThrow(
      /другой фрейм/,
    );
  });

  it('сохраняет локальное происхождение всех частей и связей при внешнем генераторе ID', () => {
    const minted = new Map<string, EntityIdHint | undefined>();
    const restore = registerIdGenerator((h) => {
      const id = crypto.randomUUID();
      minted.set(id, h);
      return id;
    });
    try {
      const { editor, put, root } = sample();
      const id = put(make('7'));
      const doc = editor.store.state.doc;
      const state = projectionOf(doc.nodes[id])!;
      for (const key of [
        ...Object.keys(doc.nodes).filter((k) => k !== root),
        state.scope,
        ...doc.relationships!.map((r) => r.id),
      ]) {
        expect(minted.get(key)).toMatchObject({ pluginId: 'core', origin: 'import' });
      }
    } finally {
      restore();
    }
  });
  it('поддерживает одно вхождение, два прочтения, отключение рабочих инструментов и повторное открытие OMX', () => {
    const { editor, put } = sample();
    const p = make('7');
    const id = put(p);
    const doc = editor.store.state.doc;
    const state = projectionOf(doc.nodes[id])!;
    const nodes = projectionNodes(doc, state);
    const idA = nodes.get(first)!.id,
      idB = nodes.get(second)!.id;
    expect(doc.relationships?.filter((r) => r.targetNodeId === nodes.get('4:1')?.id)).toHaveLength(
      2,
    );
    registerPlugin(workToolsPlugin);
    setPluginEnabled('work-tools', false);
    try {
      expect(findContentHandlerFor(doc.nodes[id].content!)).toBeUndefined();
      editor.updateNodeText(idA, 'Запланировать');
      const copy = decodeOmxArchive(encodeOmxArchive(editor.store.state.doc, {}), true).document;
      expect(copy.nodes[idB].text).toBe('Запустить');
      const original = projectionOf(copy.nodes[id])!.original;
      expect(original.parts.find((a) => a.key === first)?.text).toBe('Запустить');
      expect(
        depthViews(copy, id)
          .filter((v) => v.parts.some((a) => a.id === idA && a.label === 'Запланировать'))
          .map((v) => v.title),
      ).toEqual(['Состав', 'Сценарий']);
      const { document: sub } = createSubmapFromNode({ sourceDoc: copy, nodeId: id });
      const remapped = projectionNodes(sub, projectionOf(sub.nodes[sub.rootIds[0]]));
      expect(remapped.get(first)?.text).toBe('Запланировать');
      expect(remapped.get(first)?.id).not.toBe(idA);
    } finally {
      setPluginEnabled('work-tools', true);
    }
  });
  it('сохраняет собственные ссылки и значения при копировании целой ветви в той же карте', () => {
    const { editor, put } = sample();
    const id = put(make('7'));
    editor.detachNodesToFreeSpace([id]);
    const [copy] = editor.cloneFreeNodesByOffset([id], 500, 0);
    const doc = () => editor.store.state.doc;
    const nodes = (root: string) => projectionNodes(doc(), projectionOf(doc().nodes[root]));
    editor.updateNodeText(nodes(copy).get(first)!.id, 'Копия');
    expect(nodes(id).get(first)!.text).toBe('Запустить');
    expect(nodes(copy).get(first)!.text).toBe('Копия');
    expect(
      doc().relationships?.filter((r) => r.targetNodeId === nodes(copy).get('4:1')!.id),
    ).toHaveLength(2);
  });
  it('требует сверки позиционного абзаца и узнаёт устойчивый якорь Obsidian', () => {
    const { editor, put } = sample();
    const id = put(markdownPacket('Первая мысль\n\nЕщё ^note', 'A'));
    const doc = editor.store.state.doc;
    const next = markdownPacket('Новая мысль\n\nПравка ^note', 'A');
    const diff = differences(doc, projectionOf(doc.nodes[id]), next);
    expect(diff.conflicts.map((c) => c.key)).toEqual(['b0']);
    expect([...diff.update]).toEqual(['^note']);
  });
  it('сверяет три версии, не дублирует повтор, не удаляет отсутствующие части, сохраняет обе версии и undo', () => {
    const { editor, put } = sample();
    const id = put(make('7'));
    const doc = () => editor.store.state.doc;
    const state = () => projectionOf(doc().nodes[id])!;
    const key = projectionNodes(doc(), state()).get(first)!.id;
    editor.updateNodeText(key, 'Запланировать');
    const count = Object.keys(doc().nodes).length;
    put(make('7'), id);
    expect(Object.keys(doc().nodes)).toHaveLength(count);
    const next = make('8');
    expect(differences(doc(), state(), next).conflicts).toEqual([
      { key: first, base: 'Запустить', local: 'Запланировать', incoming: 'Начать сейчас' },
    ]);
    expect(() => put(next, id)).toThrow('спорной');
    put(next, id, new Map([[first, 'both']]));
    expect(doc().nodes[key].text).toBe('Запланировать');
    expect(Object.values(doc().nodes).some((n) => n.text.includes('Начать сейчас'))).toBe(true);
    expect(state().original.revision).toBe('7');
    expect(accepted(state()).revision).toBe('8');
    put(make('8'), id);
    expect(Object.keys(doc().nodes)).toHaveLength(count + 1);
    editor.undo();
    expect(accepted(state()).revision).toBe('7');
    expect(Object.keys(doc().nodes)).toHaveLength(count);
    editor.redo();
    const older = projectionNodes(doc(), state()).get(second)!.id;
    const partial = sampleFrame('8').document;
    partial.children = partial.children.filter((n) => n.id !== '3:1');
    put(framePacket('file/1:1', '9', partial), id);
    expect(doc().nodes[older].text).toBe('Запустить');
  });
  it('сохраняет версию фрейма, изображение и ветви одной операцией и исключает скрытые слои', () => {
    const { editor, root } = sample();
    const f = figmaFrame('https://figma.com/design/demo/demo?node-id=1-1&t=secret');
    f.versions = [{ id: '7', image: 'png', at: '2026-12-01' }];
    const raw = sampleFrame('7').document;
    Object.assign(raw.children[0], { visible: false, name: 'скрытый ключ' });
    const p = framePacket('demo/1:1', '7', raw);
    const id = saveCard(
      editor,
      root,
      f,
      undefined,
      [{ id: 'png', mimeType: 'image/png', byteSize: 2 }],
      { packet: p },
    )!;
    const copy = decodeOmxArchive(
      encodeOmxArchive(editor.store.state.doc, { png: new Uint8Array([1, 2]) }),
      true,
    );
    expect(JSON.stringify(copy.document)).not.toMatch(/secret|скрытый ключ/);
    expect(copy.assetBlobs.png).toHaveLength(2);
    expect(accepted(projectionOf(copy.document.nodes[id])!).revision).toEqual('7');
    editor.undo();
    expect(Object.keys(editor.store.state.doc.nodes)).toEqual([root]);
    editor.redo();
    expect(editor.store.state.doc.nodes[id].childrenIds.length).toBeGreaterThan(0);
  });
  it('отличает ключ строки от её номера и сохраняет правку после сортировки и смены порядка столбцов', () => {
    const { editor, put } = sample();
    const rows = parseDelimited('Имя;Значение\r\nА;"12;3"\r\nБ;"текст ""в кавычках""\nещё"');
    expect(rows[2][1]).toBe('текст "в кавычках"\nещё');
    const id = put(tablePacket('CSV', 'stable', 'Сад', rows));
    const doc = () => editor.store.state.doc;
    const parts = () => selectedParts(doc(), projectionOf(doc().nodes[id])!);
    const a = parts()[1].nodeId;
    editor.updateNodeText(a, 'Значение · 99');
    put(
      tablePacket(
        'CSV',
        'stable',
        'Сад',
        [
          ['Значение', 'Имя'],
          ['40', 'Б'],
          ['12;3', 'А'],
        ],
        'records',
        1,
      ),
      id,
    );
    expect(parts()[1].text).toBe('Значение · 40');
    expect(parts()[3].nodeId).toBe(a);
    expect(parts()[3].text).toBe('Значение · 99');
    expect(() => tablePacket('CSV', 'id', 'Дубль', [['ID'], ['1'], ['1']])).toThrow();
  });
  it('объединяет срезы, сопоставляет два ряда и переносит эпизод с пропуском в отдельную карту', () => {
    const { editor, put } = sample();
    const time = (i: number) => '2026-06-17T0' + i + ':00Z';
    const reading = (i: number, value: string, subject = 'Дальняя') => ({
      time: time(i),
      subject,
      value,
      unit: '%',
      method: 'Датчик',
    });
    const first = put(seriesPacket('Датчик', 'A', 'А', [reading(7, '24'), reading(8, '')]));
    put(seriesPacket('Датчик', 'A', 'А', [reading(9, '24')]), first);
    const second = put(
      seriesPacket('Датчик', 'B', 'Б', [reading(7, '23', 'У дома'), reading(9, '36', 'У дома')]),
    );
    const doc = editor.store.state.doc;
    const groups = [first, second].map((id) => ({ id, state: projectionOf(doc.nodes[id])! }));
    const rows = timeline(doc, groups, 'occurred');
    expect(rows).toHaveLength(5);
    expect(rows[2].detail).toContain('Нет замера');
    expect(timeline(doc, groups, 'accepted')).toHaveLength(2);
    const saved = episode(
      'Почему так?',
      groups.map((g) => ({
        source: g.id,
        state: g.state,
        keys: rows.filter((r) => r.owner === g.id).map((r) => r.key!),
        parts: selectedParts(doc, g.state),
      })),
    );
    const eid = put(saved.packet);
    const copy = createSubmapFromNode({ sourceDoc: editor.store.state.doc, nodeId: eid }).document;
    const view = projectionOf(copy.nodes[copy.rootIds[0]])!;
    expect(timeline(copy, [{ id: copy.rootIds[0], state: view }], 'occurred')).toMatchObject([
      { when: time(7), until: time(9) },
    ]);
    expect(selectedParts(copy, view).filter((a) => a.role === 'excerpt')).toHaveLength(5);
    expect(selectedParts(copy, view).some((v) => v.text === 'Значение · ')).toBe(true);
    expect(JSON.stringify(copy.nodes)).toContain('Значение · 36');
  });
  it('показывает только локальные связи, затронутые изменениями, без автоматической правки', () => {
    const { editor, root, put } = sample();
    const id = put(make('7'));
    const doc = editor.store.state.doc;
    const original = projectionOf(doc.nodes[id])!;
    const nodes = projectionNodes(doc, original);
    const follow = saveCard(editor, root, checklist(doc, [nodes.get(first)!.id]));
    saveCard(editor, root, checklist(doc, [nodes.get(second)!.id]));
    const live = editor.store.state.doc;
    const diff = differences(live, original, make('8'));
    expect(relatedToChanges(live, original, diff).map((n) => n.id)).toEqual([follow]);
    expect(projectionNodes(live, original).get(first)?.text).toBe('Запустить');
  });
  it('разворачивает исключения и перенос одного повтора календаря без сдвига соседей', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:one',
      'DTSTART;TZID=Europe/Moscow:20260617T080000',
      'DTEND;TZID=Europe/Moscow:20260617T090000',
      'SUMMARY:Сад',
      'RRULE:FREQ=DAILY;COUNT=4',
      'EXDATE;TZID=Europe/Moscow:20260618T080000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:one',
      'RECURRENCE-ID;TZID=Europe/Moscow:20260619T080000',
      'DTSTART;TZID=Europe/Moscow:20260619T140000',
      'DTEND;TZID=Europe/Moscow:20260619T150000',
      'SUMMARY:Позже',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const data = parseCalendar(ics, 'Сад');
    expect(data.parts.filter((a) => a.field === 'Начало').map((value) => value.text)).toEqual([
      'Начало · 2026-06-17T08:00:00',
      'Начало · 2026-06-19T14:00:00',
      'Начало · 2026-06-20T08:00:00',
    ]);
    expect(data.parts.some((a) => a.text === 'Зона · Europe/Moscow')).toBe(true);
    expect(data.parts.some((a) => a.text === 'План · 2026-06-19T08:00:00')).toBe(true);
  });
  it('сохраняет реплики, ссылки документов, действия и данные сцены', () => {
    const chat = dialoguePacket(
      {
        messages: [
          { id: 1, text: 'Привет', from: 'Иван', phone: 'secret' },
          { id: 2, reply_to_message_id: 1, text: ['Ответ', { text: '!' }] },
        ],
      },
      'Чат',
    );
    expect(chat.links).toEqual([{ from: '2', to: '1', label: 'ответ' }]);
    expect(JSON.stringify(chat)).not.toContain('secret');
    const md = markdownPacket('# A\n[[#B]]\n# B\n[[#A]] [[вне]]', 'Текст');
    expect(md.links).toHaveLength(2);
    expect(md.limits[0]).toContain('вне');
    const { editor, root } = sample();
    const list = checklist(editor.store.state.doc, [root]);
    const id = saveCard(editor, root, list)!;
    const nodes = projectionNodes(
      editor.store.state.doc,
      projectionOf(editor.store.state.doc.nodes[id]),
    );
    editor.updateNodeText(nodes.get(list.items[0].id + '-done')!.id, 'Выполнено');
    expect(cardOf(editor.store.state.doc.nodes[id], editor.store.state.doc)).toMatchObject({
      items: [{ done: true }],
    });
    saveCard(editor, root, list, id);
    expect(cardOf(editor.store.state.doc.nodes[id], editor.store.state.doc)).toMatchObject({
      items: [{ done: false }],
    });
    const box = { x: 1, y: 2, height: 3, width: 4 };
    const scene = sketchPacket('Схема', [
      { ...box, id: 't', type: 'text', containerId: 'n', text: 'Проба' },
      { ...box, id: 'n', type: 'rectangle' },
    ]);
    expect(scene.parts[1].parent).toBe('n');
  });
  it('не путает ноль, отсутствие показания и единицу после удаления ячейки', () => {
    const { editor, put } = sample();
    const id = put(
      seriesPacket('Датчик', '1', 'Вода', [
        { time: '2026-06-17T09:00Z', subject: 'Грядка', value: '0', unit: 'мм', method: 'Датчик' },
      ]),
    );
    const doc = decodeOmxArchive(encodeOmxArchive(editor.store.state.doc, {}), true).document;
    const state = projectionOf(doc.nodes[id])!;
    expect(timeline(doc, [{ id, state }], 'occurred')[0].detail).toContain('0 мм');
    const cell = selectedParts(doc, state).find((a) => a.column === 2)!;
    delete doc.nodes[cell.nodeId];
    expect(timeline(doc, [{ id, state }], 'occurred')[0].detail).toContain('Нет замера');
  });
  it('ограничивает длинный повтор и отклоняет слишком частый', () => {
    const text = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:daily',
      'DTSTART:20261215T080000Z',
      'SUMMARY:Вода',
      'RRULE:FREQ=DAILY',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const many = parseCalendar(text, 'Сад');
    expect(many.parts.filter((a) => a.role === 'event')).toHaveLength(100);
    expect(many.limits.join(' ')).toContain('часть расписания');
    expect(() => parseCalendar(text.replace('DAILY', 'SECONDLY'), 'Сад')).toThrow('одного дня');
  });
  it('исключает секрет URL из сохранённой истории и извлекает разделы из Confluence', () => {
    const payload = remotePacket(
      'webhook',
      'n8n',
      ['https://example.org/private-secret'],
      { text: 'ok' },
      { id: 'request', text: 'Да' },
    );
    expect(JSON.stringify(payload)).not.toContain('private-secret');
    const confluence = remotePacket(
      'confluence-read',
      'Wiki',
      ['site', '1'],
      {
        text: 'Тест',
        markup: '<h2>Суть</h2><p>Первая мысль</p><script>private-secret</script>',
        revision: '4',
      },
      undefined,
    );
    expect(confluence.parts.map((a) => a.text)).toEqual(['Суть', 'Первая мысль']);
    expect(confluence.revision).toBe('4');
  });
});
