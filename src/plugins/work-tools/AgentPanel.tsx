// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState, useRef } from 'react';
type Grant = { id: string; owner: string; token: string; expires: number; snapshot: string };
type Proposal = { id: string; action: string; text: string; status: string };
function bridge(path: string, owner?: string, method = 'GET', data?: unknown) {
  return fetch('/v1/' + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(owner ? { authorization: 'Bearer ' + owner } : {}),
    },
    cache: 'no-store',
    redirect: 'error',
    keepalive: method === 'DELETE',
    body: data ? JSON.stringify(data) : undefined,
  }).then((r) => {
    if (!r.ok || !r.headers.get('content-type')?.includes('application/json'))
      throw new Error(
        'Локальный API недоступен. Запустите mindmapix --tools и откройте адрес 127.0.0.1.',
      );
    return r.json();
  });
}
const revoke = (g: Grant) => bridge('contexts/' + g.id, g.owner, 'DELETE');
export function AgentPanel({
  body,
  accept,
  notice,
}: {
  body: string;
  accept: (s: string, snapshot: string, id: string, action: string) => string | null;
  notice: (s: string) => void;
}) {
  const [grant, set] = useState<Grant>();
  const [rows, update] = useState<Proposal[]>([]);
  const [busy, wait] = useState(false);
  const active = useRef(true);
  const revoked = useRef('');
  const applied = useRef(new Set<string>());
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (!grant) return;
    const end = () => {
      if (revoked.current !== grant.id) void revoke(grant).catch(() => {});
    };
    const timer = setTimeout(
      () => {
        set(undefined);
        notice('Срок доступа истёк.');
      },
      Math.max(0, grant.expires - Date.now()),
    );
    window.addEventListener('pagehide', end);
    return () => {
      window.removeEventListener('pagehide', end);
      clearTimeout(timer);
      end();
    };
  }, [grant]);
  async function start() {
    wait(true);
    try {
      const g = await bridge('contexts', undefined, 'POST', { text: body });
      if (active.current) {
        set({ ...g, snapshot: body });
        update([]);
      } else await revoke(g);
    } catch (e) {
      notice(String(e));
    } finally {
      wait(false);
    }
  }
  async function refresh() {
    if (!grant) return;
    try {
      const { inbox } = await bridge('contexts/' + grant.id, grant.owner);
      update(inbox.filter((v: Proposal) => v.status === 'pending'));
    } catch (e) {
      notice(String(e));
    }
  }
  async function decide(row: Proposal, status: 'accepted' | 'dismissed') {
    if (!grant) return;
    if (status === 'accepted' && !applied.current.has(row.id)) {
      if (!accept(row.text, grant.snapshot, row.id, row.action)) return;
      applied.current.add(row.id);
    }
    try {
      await bridge('operations/' + row.id, grant.owner, 'POST', { status });
      update((old) => old.filter((v) => v.id !== row.id));
    } catch (e) {
      notice(String(e));
    }
  }
  return (
    <details className="wt-conn">
      <summary>Локальный агент · MCP / HTTP</summary>
      {grant ? (
        <>
          <p>
            Разрешён снимок на момент открытия доступа. Только чтение и предложения. Секрет
            действителен до {new Date(grant.expires).toLocaleTimeString()} или закрытия панели.
          </p>
          <details>
            <summary>Параметры для mindmapix-mcp</summary>
            <pre>
              {JSON.stringify(
                {
                  MINDMAPIX_PORT: location.port,
                  MINDMAPIX_CONTEXT: grant.id,
                  MINDMAPIX_TOKEN: grant.token,
                },
                null,
                2,
              )}
            </pre>
          </details>
          <div className="wt-row">
            <button onClick={refresh}>Проверить ответы</button>
            <button
              onClick={async () => {
                try {
                  await revoke(grant);
                  revoked.current = grant.id;
                  set(undefined);
                } catch (e) {
                  notice(String(e));
                }
              }}
            >
              Отозвать
            </button>
          </div>
          {rows.map((r) => (
            <div key={r.id}>
              <small>
                Внешнее предложение · {r.action}. Вместе с ответом сохранится переданный текст.
              </small>
              <details>
                <summary>Исходный текст</summary>
                <pre>{grant.snapshot}</pre>
              </details>
              <pre>{r.text}</pre>
              <button onClick={() => decide(r, 'accepted')}>Добавить в карту</button>
              <button onClick={() => decide(r, 'dismissed')}>Отклонить</button>
            </div>
          ))}
        </>
      ) : (
        <>
          <p>
            Для локального клиента mindmapix --tools. Будет доступен только отредактированный текст
            выше, на 30 минут или до закрытия панели. Передавайте доступ только доверенному
            локальному клиенту. Он сможет сохранить текст и передать его дальше.
          </p>
          <button
            disabled={!body.trim() || busy || location.hostname !== '127.0.0.1'}
            onClick={start}
          >
            Открыть доступ к тексту
          </button>
        </>
      )}
    </details>
  );
}
