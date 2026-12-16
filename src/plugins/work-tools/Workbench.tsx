// SPDX-License-Identifier: Apache-2.0

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  ClipboardCheck,
  Frame,
  Import,
  Network,
  PenTool,
  X,
  Layers,
  CalendarDays,
} from 'lucide-react';
import type { AssetMeta } from '../../core/model/types';
import type { IntegrationBinding, Observation } from '../../core/model/integrations';
import type { PluginEditorContext } from '../../core/plugins/types';
import { caption, cardOf, saveCard, type WorkCard } from './model';
import { ChecklistEditor } from './ChecklistEditor';
import { FrameEditor } from './FrameEditor';
import { Exchange } from './Exchange';
import { ImportPanel } from './ImportPanel';
import { Timeline } from './Timeline';
import { ProjectionView } from './ProjectionView';
import {
  project,
  projectionOf,
  projectionNodes,
  PROJECTION,
  type Packet,
  type Choices,
} from '../../core/model/projections';
import { createId } from '../../core/model/document';
import { download } from './model';
import { fieldsPacket } from './projectionSources';

const SketchEditor = lazy(async () => {
  Object.assign(window, {
    EXCALIDRAW_ASSET_PATH: new URL(import.meta.env.BASE_URL + 'assets/work/', location.origin).href,
  });
  return import('./SketchEditor');
});
type Mode = WorkCard['kind'] | 'menu' | 'exchange' | 'projection' | 'import' | 'timeline';
export type PanelProps = {
  ctx: PluginEditorContext;
  ids: string[];
  current?: WorkCard;
  cardId?: string;
  close: () => void;
  notice: (text: string) => void;
  go: (id: string, exit?: boolean) => void;
  commit: (
    card: WorkCard,
    assets?: AssetMeta[],
    projection?: { packet: Packet; choices?: Choices; received?: string },
  ) => void;
  check: () => void;
  submit: (
    p: Packet,
    target?: string,
    choices?: Choices,
    received?: string,
    related?: { id: string; source: string }[],
    keepOpen?: boolean,
  ) => string | null;
  exportPacket: (p: Packet) => void;
  detach: () => void;
  addThought: (text: string, url?: string, origin?: IntegrationBinding) => string | null;
  acceptObservation: (value: Observation) => string | null;
};
type Props = Pick<PanelProps, 'ctx' | 'ids' | 'close'>;
const actions = [
  ['import', Layers, 'Разобрать на части', 'Фрейм, текст, таблица, наблюдения и календарь'],
  ['sketch', PenTool, 'Эскиз или схема', 'Рисовать рядом, связать фигуры с мыслями'],
  ['figma', Frame, 'Макет Figma', 'Прикрепить фрейм и сравнить версии'],
  ['checklist', ClipboardCheck, 'Чеклист', 'Собрать пункты из выделения или ветви'],
  ['exchange', Import, 'Привнести и передать', 'Ссылки, заметки, календарь и внешние инструменты'],
  ['timeline', CalendarDays, 'Время карты', 'События, замеры и эпизоды за выбранный период'],
] as const;
export default function Workbench({ ctx, ids, close }: Props) {
  const { editor, doc } = ctx;
  const first = ids[0];
  const initial = cardOf(doc.nodes[first], doc);
  const native = projectionOf(doc.nodes[first]);
  const [mode, setMode] = useState<Mode>(initial?.kind ?? (native ? 'projection' : 'menu'));
  const [id, setId] = useState<string | undefined>(initial || native ? first : undefined);
  const [message, notice] = useState('');
  const [draft, setDraft] = useState<WorkCard | undefined>(initial);
  const original = useRef(doc.nodes[first].content);
  const [accessChanged, setAccessChanged] = useState(false);
  const root = useRef<HTMLElement>(null);
  const mounted = useRef(true);
  const locked = !!(
    editor.store.state.collabActive ||
    (ctx.collabSession && ctx.collabSession.getSnapshot().status !== 'idle')
  );
  useEffect(() => {
    mounted.current = true;
    root.current?.focus();
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(
    () =>
      ctx.collabSession?.subscribe(() => {
        if (ctx.collabSession?.getSnapshot().status !== 'idle') setAccessChanged(true);
      }),
    [ctx.collabSession],
  );
  function check() {
    const state = editor.store.state;
    if (
      !mounted.current ||
      state.doc.id !== doc.id ||
      !state.doc.nodes[first] ||
      accessChanged ||
      state.collabActive ||
      (ctx.collabSession && ctx.collabSession.getSnapshot().status !== 'idle')
    )
      throw new Error('Карта или режим доступа изменились. Откройте инструменты заново.');
    if (id && state.doc.nodes[id]?.content !== original.current)
      throw new Error('Карточка изменилась. Откройте её заново для сравнения.');
  }
  function go(nodeId: string, exit = true) {
    if (!doc.nodes[nodeId]) return notice('Источник удалён или недоступен.');
    editor.focusNodeInViewport(nodeId, window.innerWidth, window.innerHeight);
    if (exit) close();
  }
  function commit(
    card: WorkCard,
    assets?: AssetMeta[],
    projection?: { packet: Packet; choices?: Choices; received?: string },
  ) {
    try {
      check();
      const saved = saveCard(editor, first, card, id, assets, projection);
      if (saved) close();
    } catch (e) {
      notice(String(e));
    }
  }
  function addThought(text: string, url?: string, origin?: IntegrationBinding) {
    try {
      check();
      return editor.addChildNode(id ?? first, 'organic', {
        text,
        link: url,
        startEdit: false,
        keepCanvasFocus: true,
        pluginData: origin ? { externalReference: origin } : undefined,
      });
    } catch (e) {
      notice(String(e));
      return null;
    }
  }
  function open(next: Mode, cardId?: string) {
    original.current = cardId ? doc.nodes[cardId].content : undefined;
    setId(cardId);
    setDraft(cardId ? cardOf(doc.nodes[cardId], doc) : undefined);
    setMode(next);
    notice('');
  }
  const submit: PanelProps['submit'] = (p, target, choices, received, related, keepOpen) => {
    try {
      check();
      if (target && editor.store.state.doc !== doc)
        throw Error('Карта изменилась. Проверьте версии ещё раз.');
      let saved = '';
      editor.applyDocMutation('Принять · ' + p.title, (d) => {
        saved = project(d, id ?? first, p, { id: target, choices, received });
        const n = d.nodes[saved];
        if (!target && p.url && /^https?:\/\//i.test(p.url))
          n.attachments.links.push({
            id: createId({ entity: 'link', origin: 'import' }),
            kind: 'WEB',
            url: p.url,
          });
        if (related) {
          const parts = projectionNodes(d, projectionOf(n));
          for (const link of related) {
            const from = parts.get(link.source);
            if (from && d.nodes[link.id])
              (d.relationships ??= []).push({
                id: createId({ entity: 'relationship', origin: 'manual' }),
                sourceNodeId: from.id,
                targetNodeId: link.id,
                color: '#398579',
                label: 'наблюдение',
              });
          }
        }
      });
      if (!saved) return null;
      if (!keepOpen) {
        editor.selectNode(saved);
        editor.ensureNodeVisible(saved, { includeInlineEditor: false, requireMountedCanvas: true });
        close();
      }
      return saved;
    } catch (e) {
      notice(String(e));
      return null;
    }
  };
  function detach() {
    try {
      check();
      if (!id) return;
      editor.applyDocMutation('Отключить сверку', (d) => {
        const n = d.nodes[id],
          s = projectionOf(n);
        if (s && !n.locked)
          n.pluginData = { ...n.pluginData, [PROJECTION]: { ...s, detached: true } };
      });
      notice('Сверка отключена. Происхождение и части сохранены.');
    } catch (e) {
      notice(String(e));
    }
  }
  function acceptObservation({ text, reference, at }: Observation) {
    const p = fieldsPacket(
      reference.provider,
      crypto.randomUUID(),
      reference.provider + ' · ' + new Date(at).toLocaleString('ru'),
      { Наблюдение: text },
      'exchange',
    );
    return submit(
      { ...p, url: reference.url, revision: reference.revision },
      undefined,
      undefined,
      at,
    );
  }
  const props = {
    ctx,
    ids,
    current: draft,
    cardId: id,
    close,
    notice,
    commit,
    go,
    addThought,
    acceptObservation,
    submit,
    check,
    detach,
    exportPacket: (p: Packet) => download(JSON.stringify(p, null, 2), p.title + '.json'),
  };
  const currentState = id ? projectionOf(doc.nodes[id]) : undefined;
  const other = Object.values(doc.nodes)
    .filter((n) => cardOf(n) || projectionOf(n))
    .sort((a, b) => Number(b.parentId === first) - Number(a.parentId === first));
  const back = () => {
    if (mode === 'menu') close();
    else open('menu');
  };
  return (
    <aside
      ref={root}
      tabIndex={-1}
      className={
        'wt-pane' +
        (ctx.isDark ? ' dark' : '') +
        (mode === 'sketch' || mode === 'projection' ? ' wide' : '')
      }
      role="dialog"
      aria-label="Рабочие инструменты"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' && mode !== 'sketch') back();
      }}
      onPaste={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="wt-header">
        {mode === 'menu' ? (
          <Network size={18} />
        ) : (
          <button aria-label="Все инструменты" onClick={back}>
            <ArrowLeft size={18} />
          </button>
        )}
        <div>
          <strong>
            {mode === 'projection'
              ? 'Части на карте'
              : (actions.find(([k]) => k === mode)?.[2] ?? 'Инструменты')}
          </strong>
          <div className="wt-subtitle">
            {id
              ? caption(doc.nodes[id])
              : ids.length > 1
                ? 'Выбрано мыслей · ' + ids.length
                : caption(doc.nodes[first])}
          </div>
        </div>
        <button aria-label="Закрыть инструменты" onClick={close}>
          <X size={18} />
        </button>
      </div>
      {message && (
        <div role="status" className="wt-message">
          {message}{' '}
          <button aria-label="Скрыть сообщение" onClick={() => notice('')}>
            <X size={13} />
          </button>
        </div>
      )}
      {locked || accessChanged ? (
        <p>
          Личные инструменты доступны вне общей сессии. Участники видят только сохранённые в карте
          карточки.
        </p>
      ) : mode === 'timeline' ? (
        <Timeline panel={props} />
      ) : mode === 'import' ? (
        <ImportPanel panel={props} />
      ) : mode === 'projection' && currentState ? (
        <ProjectionView panel={props} state={currentState} />
      ) : mode === 'menu' ? (
        <>
          <div className="wt-actions">
            {actions.map(([name, Icon, label, hint]) => (
              <button key={name} onClick={() => open(name)}>
                <Icon size={21} />
                <span>
                  {label}
                  <small>{hint}</small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
          {other.length > 0 && (
            <>
              <h3>На этой карте</h3>
              <div className="wt-actions">
                {other.map((n) => {
                  const c = cardOf(n);
                  return (
                    <button key={n.id} onClick={() => open(c?.kind ?? 'projection', n.id)}>
                      <span>
                        {c?.title ?? n.text}
                        <small>{n.parentId ? caption(doc.nodes[n.parentId]) : 'На карте'}</small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </>
      ) : mode === 'checklist' ? (
        <ChecklistEditor {...props} />
      ) : mode === 'figma' ? (
        <>
          {currentState && (
            <button onClick={() => open('projection', id)}>Открыть локальную сборку</button>
          )}
          <FrameEditor {...props} />
        </>
      ) : mode === 'sketch' ? (
        <Suspense fallback={<p>Открываем редактор…</p>}>
          <SketchEditor {...props} />
        </Suspense>
      ) : (
        <Exchange {...props} />
      )}
    </aside>
  );
}
