// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react';
import type { EntryVariant } from './entryVariant';
import { Activity, X } from 'lucide-react';
import { useLanguage } from '../../core/model/interfaceLanguage';

const key = 'mindmapix:entry-study:1';
export const entryChoices = {
  seed: 'Просто начать',
  objects: 'Разобраться',
  pause: 'Увидеть новое',
  intention: 'Своя тема',
};
export type Path = keyof typeof entryChoices;
const labels = {
  question: 'Возник свой вопрос',
  discovery: 'Заметил что-то полезное',
  pressure: 'Чувствовал давление',
  irritation: 'Раздражало',
  wasted: 'Потратил время зря',
  voluntary: 'Вернулся по своей инициативе',
};
type Mark = keyof typeof labels;
type Exposure = { variant: EntryVariant; preview: boolean };
type Visit = {
  variant?: EntryVariant;
  preview?: boolean;
  guide?: number;
  help?: number;
  prompt?: number;
  day: string;
  path?: Path;
  first?: number;
  second?: number;
  content?: number;
  created?: number;
  marks: Partial<Record<Mark, number>>;
};
const day = () => new Date().toISOString().slice(0, 10);
function read(): Visit[] | null {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null');
    return Array.isArray(data)
      ? data.filter((v) => v?.marks && typeof v.day === 'string').slice(-50)
      : null;
  } catch {
    return null;
  }
}

// Clock starts when Home opens. Only deliberate actions are counted, never pointer movement.
export function useEntryStudy(enabled: boolean, exposure?: Exposure) {
  const { t, format } = useLanguage();
  const [visits, setVisits] = useState(read);
  const [error, setError] = useState(false);
  const started = useRef(performance.now());
  const current = useRef<Visit | null>(null);
  const saved = useRef(visits);
  function store(next: Visit[] | null) {
    try {
      if (next) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
      setError(false);
    } catch {
      setError(true);
    }
    saved.current = next;
    setVisits(next);
  }
  function update(fn: (v: Visit, ms: number) => void) {
    if (!enabled || !saved.current) return;
    const v: Visit = current.current ?? { day: day(), marks: {}, ...exposure };
    fn(v, Math.round(performance.now() - started.current));
    const list = current.current ? saved.current.slice(0, -1) : saved.current;
    current.current = v;
    store([...list, v].slice(-50));
  }
  // Keep visits without actions in the denominator, including after opt-in.
  useEffect(() => {
    if (enabled && saved.current && !current.current) update(() => {});
  }, [enabled]);
  // Home may still be waiting for the library when this visit starts.
  useEffect(() => {
    if (exposure && !current.current?.variant) update(v => Object.assign(v, exposure));
  }, [enabled, exposure]);
  function note(action: 'guide' | 'help' | 'prompt') {
    if (current.current?.[action] !== undefined) return;
    update((visit, ms) => { visit[action] ??= ms; });
  }
  function record(path: Path, event: 'act' | 'content' | 'created' = 'act') {
    if (event === 'content' && current.current?.content !== undefined) return;
    update((v, ms) => {
      v.path ??= path;
      if (event === 'created') {
        v.created ??= ms;
        return;
      }
      if (event === 'content') {
        if (v.content !== undefined) return;
        v.content = ms;
      }
      if (v.first === undefined) v.first = ms;
      else v.second ??= ms;
    });
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const v = current.current;
  const time = (ms?: number) =>
    ms === undefined ? '—' : format('{sec} с', { sec: (ms / 1000).toFixed(1) });
  const panel = (
    <>
      <button
        aria-label={t('Исследование входа')}
        title={t('Исследование входа')}
        onClick={() => dialog.current?.showModal()}
      >
        <Activity size={16} />
        {exposure ? <small>{t('Исследование входа')} · {exposure.variant}{exposure.preview ? ` · ${t('просмотр')}` : ''}</small> : visits && <small>{t('Опыт')}</small>}
      </button>
      <dialog
        className="entry-study"
        aria-label={t('Исследование входа')}
        ref={dialog}
      >
        <button aria-label={t('Закрыть')} onClick={() => dialog.current?.close()}>
          <X />
        </button>
        <h2>{t('Исследование входа')}</h2>
        <p>
          {exposure && <>{format('Вариант {variant}', { variant: exposure.variant })}{exposure.preview ? t(' (предпросмотр)') : ''}. </>}
          {t('Только в этом браузере. Хранятся день, вариант, открытие гида и подсказок, выбор вопроса, первый выбранный путь, время до действий и ваши отметки. Тексты и движения указателя не записываются. До 50 посещений, включая входы без действий.')}
        </p>
        {visits ? (
          <>
            <p>
              {format('Посещений — {visits}. Дней — {days}.', {
                visits: visits.length,
                days: new Set(visits.map((item) => item.day)).size,
              })}
            </p>
            <p>
              {format('Первое действие — {first} · второе — {second} · свой текст — {content} · карта — {created}', {
                first: time(v?.first),
                second: time(v?.second),
                content: time(v?.content),
                created: time(v?.created),
              })}
            </p>
            <fieldset>
              <legend>{t('Что вы заметили в этот раз?')}</legend>
              {(Object.keys(labels) as Mark[]).map((m) => (
                <label key={m}>
                  <input
                    type="checkbox"
                    checked={v?.marks[m] !== undefined}
                    onChange={(e) =>
                      update((visit, ms) => {
                        if (e.target.checked) visit.marks[m] = ms;
                        else delete visit.marks[m];
                      })
                    }
                  />{' '}
                  {t(labels[m])}
                </label>
              ))}
            </fieldset>
            <button
              onClick={() => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(
                  new Blob(
                    [JSON.stringify({ choices: entryChoices, labels, visits }, null, 2)],
                    { type: 'application/json' },
                  ),
                );
                a.download = 'mindmapix-entry.json';
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              }}
            >
              {t('Скачать JSON')}
            </button>
            <button
              onClick={() => {
                current.current = null;
                store(null);
              }}
            >
              {t('Выключить и стереть')}
            </button>
          </>
        ) : (
          <button
            onClick={() => {
              started.current = performance.now();
              store([]);
              update(() => {});
              dialog.current?.close();
            }}
          >
            {t('Включить наблюдение')}
          </button>
        )}
        {error && (
          <p role="alert">
            {t('Браузер ограничил доступ к хранилищу. Проверьте настройки сайта.')}
          </p>
        )}
      </dialog>
    </>
  );
  return { record, note, panel: enabled ? panel : null };
}
