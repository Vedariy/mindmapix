// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from 'react';
import { getCachedAssetObjectUrl } from '../../io/storage/mapRepository';
import { figmaFrame, frameUrl, storeBlob, type Frame } from './model';
import { useCardConnections, Availability } from './Connection';
import { framePacket, localFramePacket } from './projectionSources';
import { Review } from './ProjectionView';
import { differences, projectionOf, type Choices, type Packet } from '../../core/model/projections';
import type { PanelProps } from './Workbench';

export function FrameEditor({ ctx, current, cardId, commit, notice, addThought }: PanelProps) {
  const [parts, previewParts] = useState<Packet>();
  const received = useRef<string | undefined>(undefined);
  const [choices, choose] = useState<Choices>(new Map());
  const prior = cardId ? projectionOf(ctx.doc.nodes[cardId]) : undefined;
  const [frame, setFrame] = useState<Frame | undefined>(
    current?.kind === 'figma' ? current : undefined,
  );
  const [url, setUrl] = useState('');
  const pending = useRef(new Map<string, Blob>());
  useEffect(() => {
    const previews = pending.current;
    return () => {
      for (const key of previews.keys()) URL.revokeObjectURL(key);
      previews.clear();
    };
  }, []);
  function preview(key: string) {
    return pending.current.has(key) ? key : getCachedAssetObjectUrl(ctx.doc.id, key);
  }
  const connections = useCardConnections().filter((a) => a.frame && a.id === 'figma');
  const [compare, show] = useState(1);
  const [thought, setThought] = useState('');
  const [loading, setLoading] = useState(false);
  if (!frame)
    return (
      <>
        <h3>Связать с выделением в Figma</h3>
        <p>
          Скопируйте ссылку на фрейм или компонент. Ключ файла и номер элемента попадут в карточку.
          Остальные параметры ссылки будут удалены.
        </p>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.figma.com/design/…?node-id=…"
        />
        <button
          className="primary"
          onClick={() => {
            try {
              setFrame(figmaFrame(url));
              notice('');
            } catch {
              notice('Нужна ссылка Figma на конкретный элемент с node-id.');
            }
          }}
        >
          Показать карточку
        </button>
      </>
    );
  async function addVersion(blob: Blob, id: string, name?: string) {
    if (!frame || frame.versions.some((v) => v.id === id)) {
      notice('Эта версия уже есть.');
      return;
    }
    if (
      !['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) ||
      blob.size > 10 * 1024 * 1024
    )
      throw new Error('Используйте PNG, WebP или JPEG до 10 МБ.');
    const image = URL.createObjectURL(blob);
    pending.current.set(image, blob);
    show(1);
    setFrame({
      ...frame,
      title: frame.title === 'Фрейм Figma' && name ? name : frame.title,
      versions: [{ id, at: new Date().toISOString(), image }, ...frame.versions],
    });
  }
  async function save() {
    if (!frame || loading) return;
    setLoading(true);
    try {
      const versions = structuredClone(frame.versions);
      const assets = [];
      for (const v of versions) {
        const blob = pending.current.get(v.image);
        if (!blob) continue;
        const asset = await storeBlob(ctx.doc.id, blob, 'Figma-' + v.id);
        assets.push(asset);
        v.image = asset.id;
      }
      commit(
        { ...frame, versions },
        assets,
        parts ? { packet: parts, choices, received: received.current } : undefined,
      );
    } catch (e) {
      notice(String(e));
    } finally {
      setLoading(false);
    }
  }
  async function receive(
    image: Blob,
    version: string,
    name?: string,
    layers?: unknown,
    at?: string,
  ) {
    if (!frame) return;
    const next =
      layers !== undefined ? framePacket(frame.key + '/' + frame.node, version, layers) : undefined;
    await addVersion(image, version, name);
    if (next) reviewLayers(next, at);
  }
  function reviewLayers(next: Packet, at = new Date().toISOString()) {
    received.current = at;
    previewParts(next);
    choose(new Map());
    notice('Состав получен. Проверьте части перед сохранением.');
  }
  const versions = frame.versions;
  return (
    <>
      <input
        aria-label="Название макета"
        value={frame.title}
        onChange={(e) => setFrame({ ...frame, title: e.target.value })}
      />
      <a href={frameUrl(frame)} target="_blank" rel="noreferrer">
        Открыть в Figma · {frame.node} ↗
      </a>
      <div className="wt-previews">
        {[versions[compare], versions[0]].map(
          (v, i) =>
            v && (
              <figure key={v.image}>
                <figcaption>
                  {i ? 'Последний' : 'Ранее'} · {new Date(v.at).toLocaleString('ru')}
                </figcaption>
                {preview(v.image) ? (
                  <a rel="noreferrer" href={preview(v.image)} target="_blank">
                    <img src={preview(v.image)} alt={frame.title} />
                  </a>
                ) : (
                  <p>Изображение недоступно</p>
                )}
              </figure>
            ),
        )}
      </div>
      {versions.length > 2 && (
        <select
          aria-label="Сравнить с версией"
          value={compare}
          onChange={(e) => show(Number(e.target.value))}
        >
          {versions.slice(1).map((v, i) => (
            <option key={v.id} value={i + 1}>
              {v.id} · {new Date(v.at).toLocaleString('ru')}
            </option>
          ))}
        </select>
      )}
      <label>
        Прикрепить снимок из файла
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={loading}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setLoading(true);
            try {
              await addVersion(f, crypto.randomUUID());
            } catch (err) {
              notice(String(err));
            } finally {
              setLoading(false);
            }
          }}
        />
      </label>

      {!prior?.detached && (
        <label>
          Сверить слои из JSON · до 500 КБ
          <input
            aria-label="Слои из JSON"
            type="file"
            accept=".json,application/json"
            disabled={loading}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setLoading(true);
              try {
                if (file.size > 512000) throw Error('Выберите файл до 500 КБ.');
                reviewLayers(localFramePacket(await file.text(), frame));
              } catch (err) {
                notice(err instanceof SyntaxError ? 'Проверьте формат JSON.' : String(err));
              } finally {
                setLoading(false);
              }
            }}
          />
        </label>
      )}
      {!prior?.detached &&
        connections.map((a) => {
          const Frame = a.frame!;
          return (
            <Availability key={a.id} adapter={a}>
              <Frame
                file={frame.key}
                node={frame.node}
                disabled={loading}
                receive={receive}
                annotate={setThought}
                notice={notice}
              />
            </Availability>
          );
        })}
      {parts && (
        <>
          <Review doc={ctx.doc} p={parts} state={prior} choices={choices} choose={choose} />
          <button onClick={() => previewParts(undefined)}>Отменить обновление слоёв</button>
        </>
      )}
      {prior && !parts && (
        <p>
          {prior.detached
            ? 'Сверка отключена. Снимки и части доступны локально.'
            : 'Состав сохранён отдельно от снимков. Для сверки получите слои.'}
        </p>
      )}
      <textarea
        placeholder="Замечание к макету"
        value={thought}
        onChange={(e) => setThought(e.target.value)}
      />
      <button
        disabled={!thought.trim()}
        onClick={() => {
          if (
            addThought(thought, frameUrl(frame), {
              reference: {
                provider: 'figma',
                url: frameUrl(frame),
                revision: frame.versions[0]?.id,
              },
              at: new Date().toISOString(),
            })
          ) {
            setThought('');
            notice('Замечание добавлено в карту.');
          }
        }}
      >
        Добавить мысль со ссылкой
      </button>
      <p>Карточка, ссылка и все выбранные снимки будут доступны вместе с картой.</p>
      <button
        disabled={
          loading ||
          !frame.title.trim() ||
          (!!parts && differences(ctx.doc, prior, parts).conflicts.some((c) => !choices.has(c.key)))
        }
        className="primary wt-save"
        onClick={save}
      >
        Сохранить макет
      </button>
    </>
  );
}
