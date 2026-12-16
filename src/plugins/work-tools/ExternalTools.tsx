// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from 'react';
import { useStore } from '@tanstack/react-store';
import { getRegisteredIntegrations, pluginRegistryStore } from '../../core/plugins/registry';
import type { IntegrationContribution } from '../../core/plugins/types';
import type { Observation } from '../../core/model/integrations';
import { accepted, projectionOf, validPacket, type Packet } from '../../core/model/projections';
import type { PanelProps } from './Workbench';
import { remotePacket } from './remotePacket';
import { AcceptPacket } from './ProjectionView';
import { Availability } from './Connection';
import type { Mode } from './projectionSources';
type Props = { text: string; accept: (result: Observation) => string | null; panel: PanelProps };
export function ExternalTools(props: Props) {
  const registry = useStore(pluginRegistryStore, (s) => s);
  const all = getRegisteredIntegrations(registry).filter((a) => a.form || a.exchange);
  // A replacement adapter can belong to a new account. Drop the old credential form.
  const [selection, choose] = useState<IntegrationContribution>();
  const current = all.find((a) => a === selection);
  return (
    <details className="wt-conn">
      <summary>Источники и сервисы</summary>
      <select
        aria-label="Внешний инструмент"
        value={current?.id ?? ''}
        onChange={(e) => choose(all.find((a) => a.id === e.target.value))}
      >
        <option value="">Выбрать инструмент</option>
        {all.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>
      {current && (
        <Availability
          key={current.id}
          adapter={current}
          fallback={current.localExchange && <ExchangePanel {...props} adapter={current} local />}
        >
          {current.exchange ? (
            <ExchangePanel {...props} adapter={current} />
          ) : (
            <Form {...props} adapter={current} />
          )}
        </Availability>
      )}
    </details>
  );
}
function ExchangePanel({
  text,
  panel,
  adapter,
  local,
}: Props & { adapter: IntegrationContribution; local?: boolean }) {
  const doc = panel.ctx.doc;
  const [chosen, pick] = useState('');
  const View = (local ? adapter.localExchange : adapter.exchange)!;
  // Only pass the original excerpt the user explicitly picked. Never pass the graph.
  const options = adapter.snapshotProvider
    ? Object.values(doc.nodes).flatMap((node) => {
        const state = projectionOf(node);
        if (!state) return [];
        const packet = accepted(state);
        return packet.provider === adapter.snapshotProvider && typeof packet.excerpt === 'string'
          ? [{ id: node.id, title: node.text, at: state.received, excerpt: packet.excerpt }]
          : [];
      })
    : [];
  return (
    <>
      {options.length > 0 && (
        <label>
          Использовать принятый снимок
          <select value={chosen} onChange={(e) => pick(e.target.value)}>
            <option value="">Без снимка</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.title} · {new Date(o.at).toLocaleString('ru')}
              </option>
            ))}
          </select>
        </label>
      )}
      <View
        key={chosen}
        text={text}
        snapshot={options.find((o) => o.id === chosen)?.excerpt}
        review={(p, at) =>
          validPacket(p) && JSON.stringify(p).length <= 1500000 ? (
            <AcceptPacket
              key={JSON.stringify([p.provider, p.identity, at])}
              doc={doc}
              p={p}
              submit={panel.submit}
              at={at}
              parent={panel.ids[0]}
            />
          ) : (
            <p role="alert">Не удалось разобрать ответ. Проверьте размер и структуру данных.</p>
          )
        }
      />
    </>
  );
}
function Form({ text, accept, adapter: a, panel }: Props & { adapter: IntegrationContribution }) {
  const spec = a.form!;
  const writing = spec.operation === 'project';
  const [fields, set] = useState(spec.fields.map(() => ''));
  const [credential, secret] = useState('');
  const [status, say] = useState('');
  const [busy, wait] = useState(false);
  const [watch, follow] = useState(false);
  const [results, show] = useState<(Observation & { packet?: Packet; warning?: string })[]>([]);
  const [mode, change] = useState<Mode>('records');
  const [column, setColumn] = useState(1);
  const request = useRef<AbortController | null>(null);
  const operation = useRef({ key: '', id: '' });
  const [sent, remember] = useState('');
  const requestKey = JSON.stringify([fields.map((v) => v.trim()), text]);
  const alreadySent = writing && sent === requestKey;
  const ready =
    !alreadySent &&
    fields.every((v) => !!v.trim()) &&
    (!spec.credential || credential.trim()) &&
    (!writing || text.trim());
  useEffect(
    () => () => {
      request.current?.abort();
      a.disconnect?.();
    },
    [a],
  );
  function preview(value: Record<string, unknown>, submitted: string[], at: string) {
    const msg = String(value.text ?? '');
    const url =
      typeof value.url === 'string' && /^https:\/\//.test(value.url) ? value.url : undefined;
    let packet: Packet | undefined, warning: string | undefined;
    try {
      packet = remotePacket(
        a.id,
        a.label,
        submitted,
        value,
        writing ? { text, id: operation.current.id } : undefined,
        mode,
        mode === 'series' ? 0 : column - 1,
      );
      if (url) packet.url = url;
    } catch (e) {
      warning = 'Разбор недоступен · ' + String(e);
    }
    show((prev) =>
      prev[0]?.text === msg &&
      prev[0]?.reference.url === url &&
      JSON.stringify(prev[0].packet) === JSON.stringify(packet)
        ? prev
        : [
            {
              text: msg,
              reference: { provider: a.id, url },
              at,
              packet,
              warning,
            },
            ...prev.slice(0, 9),
          ],
    );
    say('Получено · ' + new Date(at).toLocaleTimeString());
  }
  const Watch = a.watch;
  async function run(automatic = false) {
    if (request.current || !ready) return;
    const denied = a.unavailable?.();
    if (denied) {
      enable(false);
      follow(false);
      say(denied);
      return;
    }
    const submitted = fields.map((v) => v.trim());
    if (
      !automatic &&
      !window.confirm(
        [
          a.label,
          a.permissions,
          ...submitted,
          writing ? text : '',
          watch ? 'Повторять чтение каждые 5 минут, пока панель открыта' : '',
          'Продолжить?',
        ].join('\n'),
      )
    )
      return;
    if (watch && !automatic) enable(true);
    const ctrl = new AbortController();
    request.current = ctrl;
    wait(true);
    say('');
    try {
      const key = JSON.stringify([submitted, text]);
      if (operation.current.key !== key) operation.current = { key, id: crypto.randomUUID() };
      const value = await a.invoke(
        spec.operation,
        {
          fields: submitted,
          credential,
          structured: true,
          ...(writing ? { text, uuid: operation.current.id } : {}),
        },
        ctrl.signal,
      );
      ctrl.signal.throwIfAborted();
      if (writing) remember(requestKey);
      preview(value, submitted, new Date().toISOString());
    } catch (e) {
      enable(false);
      follow(false);
      say(String(e) + (writing ? ' Перед повтором проверьте результат у получателя.' : ''));
    } finally {
      request.current = null;
      wait(false);
    }
  }
  const [active, enable] = useState(false);
  useEffect(() => {
    if (!active || !watch || writing) return;
    const timer = window.setInterval(() => void run(true), 300000);
    return () => window.clearInterval(timer);
  }, [active, watch, writing, credential, fields]);
  function reset() {
    request.current?.abort();
    enable(false);
    follow(false);
    secret('');
    set(spec.fields.map(() => ''));
    say(
      Watch
        ? 'Форма отключена. Фоновые наблюдения можно остановить в разделе «Мои наблюдения».'
        : 'Отключено',
    );
    show([]);
  }
  return (
    <>
      <p>{a.permissions}</p>
      <fieldset disabled={busy || active}>
        {spec.table && (
          <>
            <select
              value={mode}
              onChange={(e) => change(e.target.value as Mode)}
              aria-label="Вид таблицы"
            >
              <option value="records">Строки как записи</option>
              <option value="matrix">Матрица</option>
              <option value="series">Наблюдения</option>
            </select>
            {mode === 'series' ? (
              <small>
                После заголовка укажите время в формате ISO, объект, значение, единицу, способ и при
                наличии дату выпуска.
              </small>
            ) : (
              <>
                <label>
                  Номер столбца ключа
                  <input
                    type="number"
                    min={1}
                    value={column}
                    onChange={(e) => setColumn(Number(e.target.value))}
                  />
                </label>
                <small>
                  Первая строка содержит заголовки. Ключ должен быть устойчивым и уникальным.
                </small>
              </>
            )}
          </>
        )}
        {spec.fields.map((label, i) => (
          <input
            key={label}
            aria-label={label}
            placeholder={label}
            value={fields[i]}
            autoComplete="off"
            onChange={(e) => set(fields.map((old, j) => (i === j ? e.target.value : old)))}
          />
        ))}
        {spec.credential && (
          <input
            type="password"
            autoComplete="off"
            aria-label="Токен сервиса"
            placeholder="Токен сервиса"
            value={credential}
            onChange={(e) => secret(e.target.value.trim())}
          />
        )}
        {!writing && (
          <label className="wt-row">
            <input type="checkbox" checked={watch} onChange={(e) => follow(e.target.checked)} />{' '}
            Проверять каждые 5 минут
          </label>
        )}
      </fieldset>
      <div className="wt-row">
        <button disabled={!ready || busy} onClick={() => void run()}>
          {writing ? 'Передать выбранный текст' : 'Прочитать'}
        </button>
        <button onClick={reset}>Отключить</button>
      </div>
      {alreadySent && (
        <p>
          Отправка подтверждена.{' '}
          <button
            onClick={() => {
              operation.current = { key: '', id: '' };
              remember('');
            }}
          >
            Подготовить повторную отправку
          </button>
        </p>
      )}
      {!writing && Watch && (
        <Watch
          fields={fields}
          credential={credential}
          disabled={busy || active}
          receive={preview}
        />
      )}
      {status && <p role="status">{status}</p>}
      {results.map((r) => (
        <div key={r.at}>
          <small>{new Date(r.at).toLocaleString('ru')}</small>
          <details>
            <summary>Ответ сервиса</summary>
            <pre>{r.text}</pre>
          </details>
          {r.warning && <p>{r.warning}</p>}
          {r.packet && (
            <AcceptPacket
              doc={panel.ctx.doc}
              p={r.packet}
              submit={panel.submit}
              at={r.at}
              parent={panel.ids[0]}
            />
          )}
          {r.reference.url && (
            <a target="_blank" rel="noreferrer" href={r.reference.url}>
              Источник ↗
            </a>
          )}
          <button
            onClick={() => {
              if (accept(r)) say('Добавлено в карту');
            }}
          >
            Добавить только текст
          </button>
        </div>
      ))}
    </>
  );
}
