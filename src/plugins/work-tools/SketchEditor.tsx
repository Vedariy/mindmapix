// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from 'react';
import {
  Excalidraw,
  convertToExcalidrawElements,
  exportToBlob,
  MainMenu,
} from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI, BinaryFiles } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import { getCachedAssetBytes } from '../../io/storage/mapRepository';
import { caption, storeBlob, type Sketch } from './model';
import type { PanelProps } from './Workbench';
import { sketchPacket } from './projectionSources';
import { projectionOf, selectedParts } from '../../core/model/projections';

const patterns = {
  empty: 'Чистый лист',
  cards: 'Кто · роли и объекты',
  flow: 'Как · поток',
  timeline: 'Когда · время',
  venn: 'Где · пересечение',
  bars: 'Сколько · соотношение',
  matrix: 'Почему · матрица 2×2',
  decision: 'Выбор · развилка',
  change: 'Изменение · было и стало',
  journey: 'User Flow',
  architecture: 'Сервисы',
  ddd: 'DDD · контексты',
  events: 'Event Storming',
  sequence: 'Диаграмма последовательности',
  loop: 'Обратная связь',
  aqal: 'AQAL',
  cynefin: 'Cynefin',
  storyboard: 'Раскадровка',
};
type Pattern = keyof typeof patterns;
type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number];
type Shape = 'rectangle' | 'ellipse' | 'diamond';
const colors = ['#d0ebff', '#c3fae8', '#ffec99', '#ffdeeb', '#e5dbff'];
function template(key: Pattern, inputs: { id: string; text: string }[]) {
  const elements: Skeleton[] = [];
  const links: Sketch['links'] = [];
  function box(
    i: number,
    x: number,
    y: number,
    text: string,
    shape: Shape = 'rectangle',
    width = 190,
    height = 95,
    color = colors[i % 5],
  ) {
    const id = crypto.randomUUID();
    const source = inputs[i];
    if (source) links.push({ element: id, source: source.id });
    elements.push({
      id,
      type: shape,
      x,
      y,
      width,
      height,
      backgroundColor: color,
      fillStyle: 'solid',
      roughness: 1,
      label: { text: source?.text || text, fontSize: 17, fontFamily: 2 },
    });
    return id;
  }
  function arrow(x: number, y: number, dx: number, dy: number) {
    elements.push({
      type: 'arrow',
      x,
      y,
      points: [
        [0, 0],
        [dx, dy],
      ],
      strokeWidth: 2,
    });
  }
  function label(x: number, y: number, text: string) {
    elements.push({ type: 'text', x, y, text, fontSize: 17, fontFamily: 2 });
  }
  const n = Math.max(inputs.length, 3);
  let used = 0;
  switch (key) {
    case 'empty':
      return { elements: [], links };
    case 'venn':
    case 'ddd':
      box(0, 0, 0, 'A', key === 'venn' ? 'ellipse' : 'rectangle', 310, 260);
      box(
        1,
        key === 'venn' ? 205 : 405,
        0,
        'Б',
        key === 'venn' ? 'ellipse' : 'rectangle',
        310,
        260,
      );
      if (key === 'ddd') arrow(315, 130, 83, 0);
      used = 2;
      break;
    case 'bars':
      for (let i = 0; i < n; i++) box(i, i * 170, 0, 'Значение ' + (i + 1), 'rectangle', 150, 140);
      label(0, 164, 'Укажите значения и задайте высоту столбцов');
      used = n;
      break;
    case 'matrix':
    case 'aqal':
    case 'cynefin': {
      const names =
        key === 'aqal'
          ? ['Я', 'Оно', 'Мы', 'Они']
          : key === 'cynefin'
            ? ['Комплексное', 'Сложное', 'Хаотичное', 'Ясное']
            : ['A', 'Б', 'В', 'Г'];
      names.forEach((t, i) => {
        const x = (i % 2) * 254,
          y = Math.floor(i / 2) * 184;
        box(i, x, y, t, 'rectangle', 240, 170);
        if (inputs[i]) label(x + 12, y + 10, t);
      });
      if (key === 'cynefin') box(-1, 167, 149, 'Неясное', 'diamond', 156, 62, '#fff');
      used = 4;
      break;
    }
    case 'decision':
    case 'loop':
      box(0, 0, 102, 'Условие', 'diamond', 220, 160);
      box(1, 350, 30, 'A');
      box(2, 350, 236, 'Б');
      arrow(214, 172, 130, -95);
      arrow(214, 192, 130, 92);
      if (key === 'loop') {
        arrow(550, 84, 0, 183);
        arrow(340, 310, -215, -50);
      }
      used = 3;
      break;
    case 'sequence':
      for (let i = 0; i < n; i++) {
        box(i, 270 * i, 0, 'Участник ' + (i + 1));
        elements.push({
          type: 'line',
          x: 270 * i + 95,
          y: 100,
          points: [
            [0, 0],
            [0, 310],
          ],
          strokeStyle: 'dashed',
        });
        if (i) arrow(270 * i - 170, 120 + i * 54, 258, 0);
      }
      used = n;
      break;
    default: {
      used = key === 'change' ? 2 : key === 'cards' ? Math.max(1, inputs.length) : n;
      const names =
        key === 'change'
          ? ['Было', 'Стало']
          : key === 'architecture'
            ? ['Клиент', 'API', 'Хранилище']
            : key === 'events'
              ? ['Команда', 'Событие', 'Реакция']
              : key === 'journey'
                ? ['Вход', 'Действие', 'Результат']
                : ['Начало', 'Шаг', 'Результат'];
      for (let i = 0; i < used; i++) {
        const x = (i % 4) * 265,
          y = Math.floor(i / 4) * 260;
        box(
          i,
          x,
          y,
          key === 'cards' ? 'Объект' : names[i] || 'Шаг ' + (i + 1),
          'rectangle',
          190,
          key === 'storyboard' ? 190 : 95,
        );
        if (key === 'timeline' || key === 'storyboard' || key === 'change')
          label(x, y - 34, key === 'change' ? names[i] : String(i + 1));
        if (i % 4 && key !== 'cards') arrow(x - 65, y + 48, 58, 0);
      }
    }
  }
  for (let i = used; i < inputs.length; i++)
    box(i, ((i - used) % 4) * 230, 485 + Math.floor((i - used) / 4) * 145, '');
  return { elements: convertToExcalidrawElements(elements, { regenerateIds: false }), links };
}

export default function SketchEditor({
  ctx,
  ids,
  current,
  commit,
  close,
  notice,
  go,
  addThought,
  cardId,
}: PanelProps) {
  const { doc } = ctx;
  const prior = current?.kind === 'sketch' ? current : undefined;
  const state = cardId ? projectionOf(doc.nodes[cardId]) : undefined;
  const [asParts, project] = useState(!!state);
  const [title, setTitle] = useState(prior?.title || 'Эскиз');
  const [pattern, setPattern] = useState<Pattern | undefined>(prior ? 'empty' : undefined);
  const [scene, setScene] = useState(() => {
    if (!prior) return null;
    const asset = getCachedAssetBytes(doc.id, prior.scene);
    if (!asset) return null;
    try {
      const parsed = JSON.parse(new TextDecoder().decode(asset.bytes));
      if (
        !Array.isArray(parsed.elements) ||
        Object.values(parsed.files ?? {}).some(
          (f) =>
            !/^data:image\/(png|jpeg|webp|gif|svg\+xml);/i.test((f as { dataURL: string }).dataURL),
        )
      )
        return null;
      if (state) {
        const parts = new Map(selectedParts(doc, state).map((a) => [a.key, a.text]));
        for (const e of parsed.elements)
          if (e.type === 'text' && parts.has(e.id)) e.text = e.originalText = parts.get(e.id);
      }
      return { elements: parsed.elements, files: parsed.files, links: prior.links };
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const [links, setLinks] = useState<Sketch['links']>(prior?.links ?? []);
  const [selection, setSelection] = useState<string[]>([]);
  const [source, setSource] = useState(ids[0]);
  const [idea, setIdea] = useState('');
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!scene) return;
    let timer = 0;
    function fit() {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const a = api.current;
        if (a?.getSceneElements().length)
          a.scrollToContent(undefined, { fitToContent: true, viewportZoomFactor: 0.86 });
      }, 140);
    }
    fit();
    window.addEventListener('resize', fit);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', fit);
    };
  }, [scene, full]);
  if (prior && !scene)
    return <p role="alert">Исходная сцена недоступна. Предпросмотр сохранён на карте.</p>;
  if (!scene || !pattern)
    return (
      <>
        <h3>Как посмотреть на мысль?</h3>
        <p>
          Схема создаст копии подписей с переходами к исходным мыслям. Стрелки в шаблоне можно
          изменить.
        </p>
        <div className="wt-grid">
          {(Object.keys(patterns) as Pattern[]).map((k) => (
            <button
              key={k}
              onClick={() => {
                const value = template(
                  k,
                  ids.map((id) => ({ id, text: caption(doc.nodes[id]) })),
                );
                setPattern(k);
                setLinks(value.links);
                setScene({ ...value, files: {} });
                setTitle(patterns[k]);
              }}
            >
              {patterns[k]}
            </button>
          ))}
        </div>
      </>
    );
  const target = links.find((l) => selection.includes(l.element))?.source;
  async function save() {
    const a = api.current;
    if (!a || busy) return;
    const elements = a.getSceneElements().filter((e) => !e.isDeleted);
    if (!elements.length) {
      notice('Добавьте хотя бы одну фигуру.');
      return;
    }
    const files: BinaryFiles = {};
    const all = a.getFiles();
    for (const e of elements)
      if (e.type === 'image' && e.fileId && all[e.fileId]) files[e.fileId] = all[e.fileId];
    setBusy(true);
    try {
      const packet = asParts ? sketchPacket(title.trim() || 'Эскиз', elements) : undefined;
      const preview = await exportToBlob({
        elements,
        files,
        mimeType: 'image/png',
        maxWidthOrHeight: 880,
        appState: { exportBackground: true, viewBackgroundColor: '#ffffff' },
      });
      const data = new Blob([JSON.stringify({ type: 'excalidraw', version: 2, elements, files })], {
        type: 'application/json',
      });
      const [raw, image] = await Promise.all([
        storeBlob(doc.id, data, 'Sketch.excalidraw'),
        storeBlob(doc.id, preview, 'Sketch.png'),
      ]);
      commit(
        {
          kind: 'sketch',
          title: title.trim() || 'Эскиз',
          scene: raw.id,
          preview: image.id,
          links: links.filter((l) => elements.some((e) => e.id === l.element)),
        },
        [raw, image],
        packet
          ? { packet, choices: new Map(packet.parts.map((a) => [a.key, 'incoming' as const])) }
          : undefined,
      );
    } catch (e) {
      notice(String(e));
    } finally {
      setBusy(false);
    }
  }
  function bind(id: string) {
    setLinks((prev) => [
      ...prev.filter((l) => !selection.includes(l.element)),
      ...selection.map((element) => ({ element, source: id })),
    ]);
  }
  return (
    <div className={full ? 'wt-sketch expanded' : 'wt-sketch'}>
      <div className="wt-row">
        <input
          aria-label="Название эскиза"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button onClick={() => setFull(!full)}>{full ? 'Рядом' : 'На весь экран'}</button>
        <label className="wt-row">
          <input
            type="checkbox"
            disabled={!!state}
            checked={asParts}
            onChange={(e) => project(e.target.checked)}
          />
          Фигуры в карту
        </label>
        <button disabled={busy} className="primary" onClick={save}>
          Сохранить эскиз
        </button>
        {full && <button onClick={close}>Закрыть</button>}
      </div>
      <div className="wt-editor">
        <Excalidraw
          langCode="ru-RU"
          initialData={{ elements: scene.elements, files: scene.files, scrollToContent: true }}
          excalidrawAPI={(a) => {
            api.current = a;
          }}
          detectScroll={false}
          handleKeyboardGlobally={false}
          validateEmbeddable={false}
          onChange={(_, state) => {
            const next = Object.keys(state.selectedElementIds);
            setSelection((old) => (next.join() === old.join() ? old : next));
          }}
        >
          <MainMenu>
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.Export />
            <MainMenu.DefaultItems.Help />
          </MainMenu>
        </Excalidraw>
      </div>
      {selection.length ? (
        <div className="wt-row">
          {target && (
            <button onClick={() => go(target, false)}>
              ↗ {doc.nodes[target] ? caption(doc.nodes[target]) : 'Источник недоступен'}
            </button>
          )}
          <select
            aria-label="Источник фигуры"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            {Object.values(doc.nodes).map((n) => (
              <option key={n.id} value={n.id}>
                {caption(n).slice(0, 48)}
              </option>
            ))}
          </select>
          <button onClick={() => bind(source)}>Связать</button>
          <input
            placeholder="Новая мысль из фигуры"
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
          />
          <button
            disabled={!idea.trim()}
            onClick={() => {
              const id = addThought(idea.trim());
              if (id) {
                bind(id);
                setIdea('');
              }
            }}
          >
            Добавить в карту
          </button>
        </div>
      ) : (
        <p>Выделите фигуру, чтобы связать её с мыслью или добавить в карту.</p>
      )}
    </div>
  );
}
