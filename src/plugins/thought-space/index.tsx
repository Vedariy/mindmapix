// SPDX-License-Identifier: Apache-2.0
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useStore } from '@tanstack/react-store';
import {
  ArrowLeft,
  ChevronsDown,
  FoldHorizontal,
  Map as MapIcon,
  ArrowUpRight,
  Layers,
  LockKeyhole,
  Orbit,
  X,
  Combine,
  Scan,
  Check,
  Move,
  Eye,
  ChevronRight,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { createId, getVisibleNodeIds, getSubtreeIds } from '../../core/model/document';
import type { MapDocument, Point } from '../../core/model/types';
import type {
  PluginEditorContext,
  MindMapixPlugin,
  CollabSessionSnapshot,
} from '../../core/plugins/types';
import {
  THOUGHT_SPACE,
  missingExcerpts,
  removeExcerpts,
  captureHead,
  alternateHeads,
  readSpace,
  emptySpace,
  editSpace,
  member,
  currentMembers,
  summary,
  revision,
  enclose,
  nodeIds,
  place,
  readingOf,
  separate,
  synthesize,
  sweepSpace,
  moveMembers,
  type Member,
  type Reading,
  type ThoughtSpace,
} from '../../core/model/thoughtSpace';
import { bounds, nearby, scene, standalone, clip, type Box } from './scene';
import { appSettingsStore } from '../../core/store/appSettingsStore';
import { Layer } from './Layer';
import { QuestionPicker } from './FieldPreview';
import { DepthLens } from './DepthLens';
import { DepthConnections, DepthMarks } from './DepthMarks';
import {
  compositionGroups,
  foldRevision,
  addInterpretation,
  insertMapNode,
} from '../../core/model/thoughtDepth';
import { stage, forMap, clearTransfer, makeDestination } from './transfer';
import './thought.css';

const PrivateDialog = lazy(() => import('./private/PrivateDialog'));

const idle: CollabSessionSnapshot = { status: 'idle', syncedInitialDoc: false };
const noop = () => () => {};
const local = () => idle;
const canWrite = (snap: CollabSessionSnapshot) =>
  snap.status === 'idle' || snap.canEditThoughtSpace === true;
const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((i) => i !== id) : [...list, id];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
type Mode =
  | 'list'
  | 'group'
  | 'fold'
  | 'interpret'
  | 'map'
  | 'edit'
  | 'view'
  | 'try'
  | 'split'
  | 'create'
  | 'origin'
  | 'move'
  | 'send'
  | 'label'
  | 'incoming';
const caption = (doc: MapDocument, id: string) =>
  doc.nodes[id]?.text || doc.nodes[id]?.fallbackRepresentation?.text || 'Без названия';
const where = (doc: MapDocument, p: Reading) =>
  p.contextRefs.map((id) => (doc.nodes[id] ? caption(doc, id) : 'Недоступно')).join(' + ') ||
  'Без окружения';
const panelTitles: Record<Mode, string> = {
  list: 'Пространство мысли',
  group: 'Обвести вместе',
  fold: 'Свернуть в узел',
  interpret: 'Другое раскрытие',
  map: 'Карта как узел',
  edit: 'Изменить состав',
  view: 'Проекция',
  try: 'Примерить рядом',
  split: 'Два прочтения',
  create: 'Собрать мысль',
  origin: 'Из чего возникло',
  move: 'Переместить вместе',
  send: 'В другую карту',
  label: 'Дать название',
  incoming: 'Проекция из другой карты',
};

export const thoughtSpacePlugin: MindMapixPlugin = {
  id: THOUGHT_SPACE,
  name: 'Пространство мысли',
  license: 'Apache-2.0',
  version: '1.0.0',
  description: 'Контуры, примерка рядом с разными темами, проекции и сборка мысли из источников.',
  enabledByDefault: true,
  canvasOverlays: [
    {
      id: 'thought-space-layer',
      nodeCompositions: compositionGroups,
      renderWorldUnderlay: (ctx) => <DepthConnections {...ctx} />,
      renderHudOverlay: (ctx) => <ThoughtPanel key={ctx.doc.id} {...ctx} />,
      renderStandaloneSvgLayer: standalone,
    },
  ],
};

export function ThoughtPanel({
  doc,
  editor,
  isDark,
  collabSession,
  onOpenLinkedMap,
  canvasFolds,
  availableMaps = [],
}: PluginEditorContext) {
  const snapshot = useSyncExternalStore(
    collabSession?.subscribe ?? noop,
    collabSession?.getSnapshot ?? local,
    local,
  );
  const shared = snapshot.status !== 'idle';
  const activeOptic = useStore(editor.store, (s) => s.activeProjectionOpticId);
  const alternate =
    !!activeOptic || doc.settings.viewMode === 'capture' || doc.settings.viewMode === 'radial';
  const selection = useStore(editor.store, (s) => s.selectedNodeIds);
  const editing = useStore(editor.store, (s) => !!s.editingNodeId || !!s.editingRelId);
  const variants = useStore(editor.store, (s) => s.localPreviewVariantByNodeId);
  const raw = doc.pluginData?.[THOUGHT_SPACE];
  const space = useMemo(() => readSpace(doc) ?? emptySpace(), [raw]);
  const broken = raw !== undefined && raw !== space;
  const writable = !broken && canWrite(snapshot);
  const { contours, placements, revisions, origins } = space;
  const [incoming] = useState(() => forMap(doc.id));
  const [show, setShow] = useState(!!incoming);
  const [privateTargets, setPrivateTargets] = useState<string[] | null>(null);
  const [mode, setMode] = useState<Mode>(incoming ? 'incoming' : 'list');
  const [depth, setDepth] = useState('');
  const preferredView = useRef<string | undefined>(undefined);
  const [focus, setFocus] = useState('');
  const [chosen, setChosen] = useState<Member[]>([]);
  const [topics, setTopics] = useState<string[]>([]);
  const [at, setAt] = useState<Point>({ x: 0, y: 0 });
  const [text, setText] = useState('');
  const [quiet, setQuiet] = useState(false);
  const [question, setQuestion] = useState('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(60);
  const [flag, setFlag] = useState(false);
  const [target, setTarget] = useState('');
  const [folded, setFolded] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState<typeof doc.viewport>();
  const [inputIds, setInputIds] = useState<string[]>([]);
  const [draftVersion, setDraftVersion] = useState(0);
  const draftShared = useRef(shared);
  const newMap = useRef('');
  const base = useRef<HTMLDivElement>(null);
  const home = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dragging = ['try', 'create', 'move', 'incoming', 'fold', 'map'].includes(mode) && show;
  const object = placements[focus],
    group = contours[focus];
  const rev = revisions[object?.revisionId ?? group?.headRevisionId ?? ''];
  const known = Object.keys(contours).length + Object.keys(placements).length;
  const active = show || known > 0;
  const trying = show && mode === 'try' && !alternate;
  const minimized = trying && quiet;
  // Do not keep a personal question across a change of surface or audience.
  useEffect(() => {
    if (mode === 'try' && (alternate || shared !== draftShared.current || !writable)) {
      setQuestion('');
    }
  }, [mode, alternate, shared, writable]);
  const missing = useMemo(
    () => (show && mode === 'list' ? missingExcerpts(doc, space) : []),
    [show, mode, doc.nodes, space],
  );
  const rects = useMemo(
    () => (active ? bounds(doc, getVisibleNodeIds(doc, variants)) : new Map()),
    [active, doc.nodes, doc.rootIds, doc.settings, variants],
  );
  const hidden = canvasFolds?.hidden.size ? canvasFolds.hidden : undefined;
  const defaultSteepness = useStore(appSettingsStore, (s) => s.branchSteepness);
  const steepness = doc.settings.branchSteepness ?? defaultSteepness;
  const visibleRects = useMemo(
    () => (hidden ? new Map([...rects].filter(([id]) => !hidden.has(id))) : rects),
    [rects, hidden],
  );
  const view = useMemo(
    () => scene(doc, space, visibleRects, hidden, steepness),
    [space, visibleRects, hidden, steepness],
  );
  const incomingRev = mode === 'incoming' ? incoming?.revision : undefined;
  const liveMembers = useMemo(
    () =>
      group && rev
        ? rev.members.map((m) => (m.kind === 'node' && doc.nodes[m.id] ? member(doc, m.id) : m))
        : undefined,
    [rev, group, doc.nodes],
  );
  const members = incomingRev?.members ?? liveMembers ?? rev?.members ?? chosen;
  const title =
    group?.title || (rev && !liveMembers ? summary(rev) : members.map((m) => m.label).join(' · '));
  const skip = useMemo(
    () => new Set(rev ? nodeIds(space, rev) : chosen.map((m) => m.id)),
    [space, rev, chosen],
  );
  const hints = mode === 'try' ? nearby(visibleRects, skip, at, doc.viewport.zoom) : [];
  const displayed = selection.filter((id) => !!doc.nodes[id]);
  const origin = origins[focus];
  const screenCenter = (): Point => {
    const b = base.current?.getBoundingClientRect();
    const { x, y, zoom } = doc.viewport;
    const w = b?.width || 900,
      h = b?.height || 560;
    const center = w > 680 ? (w + 324) * 0.5 : w * 0.5;
    return {
      x: (center - x) / zoom,
      y: ((w > 680 ? Math.max(150, h * 0.24) : h * 0.24) - y) / zoom,
    };
  };
  // A resize can leave the hand-held preview outside the visible map (e.g. rotation).
  useEffect(() => {
    const root = base.current;
    if (!trying || !root || typeof ResizeObserver === 'undefined') return;
    const resize = new ResizeObserver(() => {
      const { width, height } = root.getBoundingClientRect();
      const { x, y, zoom } = doc.viewport;
      setAt((p) => {
        const px = x + zoom * p.x,
          py = y + zoom * p.y;
        return px < 0 || px > width || py < 0 || py > height ? screenCenter() : p;
      });
    });
    resize.observe(root);
    return () => resize.disconnect();
  }, [trying, doc.viewport.x, doc.viewport.y, doc.viewport.zoom]);
  function start(next: Mode, id = '', items: Member[] = []) {
    setLimit(60);
    setFocus(id);
    setMode(next);
    setQuiet(false);
    setQuestion('');
    setShow(true);
    setSearch('');
    setNotice('');
    setChosen(items);
    if (next === 'send') newMap.current = '';
    setText(next === 'label' ? (contours[id]?.title ?? doc.nodes[id]?.text ?? '') : '');
    setFlag(false);
    setTopics([]);
    setInputIds([]);
    setTarget('');
    setDraftVersion(editor.store.state.revision);
    draftShared.current = shared;
    setAt(screenCenter());
  }
  function open(id: string) {
    const current = readSpace(editor.store.state.doc);
    start(id && current?.origins[id] ? 'origin' : id ? 'view' : 'list', id);
    setText(current?.placements[id]?.note ?? '');
  }
  function close() {
    if (!discard()) return;
    if (mode === 'incoming') clearTransfer();
    setShow(false);
    setQuestion('');
    setFocus('');
    setMode('list');
    setText('');
    setChosen([]);
    setNotice('');
    requestAnimationFrame(() => home.current?.focus());
  }
  function discard() {
    const dirty =
      mode === 'view'
        ? object && text !== (object.note ?? '')
        : ['create', 'fold', 'interpret'].includes(mode)
          ? !!text.trim()
          : mode === 'label' && text !== (group?.title ?? doc.nodes[focus]?.text ?? '');
    return !dirty || window.confirm('Отбросить несохранённый текст?');
  }
  function cancel() {
    if (mode === 'list' || mode === 'incoming') close();
    else if (!discard()) return;
    else if (mode !== 'view' && mode !== 'origin' && (object || group || origin)) open(focus);
    else open('');
  }
  useEffect(() => {
    if (show) heading.current?.focus({ preventScroll: true });
  }, [show, mode, focus]);
  useEffect(() => {
    if (!dragging || alternate) return;
    const move = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        (e.target instanceof HTMLElement && e.target.isContentEditable) ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      const delta = (
        { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<
          string,
          number[]
        >
      )[e.key];
      if (!delta) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      const d = (e.shiftKey ? 40 : 8) / doc.viewport.zoom;
      setAt((pos) => ({ x: pos.x + d * delta[0], y: pos.y + d * delta[1] }));
    };
    window.addEventListener('keydown', move, true);
    return () => window.removeEventListener('keydown', move, true);
  }, [dragging, alternate, doc.viewport.zoom]);
  useEffect(() => {
    if (mode === 'incoming') setAt(screenCenter());
  }, [mode, doc.viewport.x, doc.viewport.y, doc.viewport.zoom]);

  function commit(label: string, fn: (s: ThoughtSpace, d: MapDocument) => string | void) {
    const now = editor.store.state;
    const guard = collabSession?.getSnapshot() ?? idle;
    if (!canWrite(guard) || now.doc.id !== doc.id || broken) {
      setNotice('Запись недоступна');
      return;
    }
    if (mode !== 'list' && draftShared.current !== (guard.status !== 'idle')) {
      setNotice('Режим доступа изменился. Начните примерку заново.');
      return;
    }
    if (now.revision !== draftVersion && mode !== 'list' && mode !== 'incoming') {
      setNotice('Карта изменилась. Откройте состав заново и проверьте источники.');
      return;
    }
    try {
      let next = '';
      editor.applyDocMutation(label, (d) => {
        const s = editSpace(d);
        next = fn(s, d) || '';
        if (guard.status === 'idle') sweepSpace(s);
      });
      if (mode === 'incoming') clearTransfer();
      if (mode === 'fold' && next) editor.selectNode(next);
      if (mode === 'map' && next) {
        editor.selectNode(next);
        open('');
        setDepth(next);
      } else if (mode === 'interpret') {
        preferredView.current = next;
        editor.selectNode(focus);
        open(focus && origins[focus] ? focus : '');
        setDepth(focus);
      } else open(next);
      setNotice(label);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Не удалось сохранить');
    }
  }
  function beginTry(id = '', items: Member[] = [], move = false) {
    start('try', id, items);
    const p = placements[id];
    if (p) {
      setTopics(p.contextRefs);
      setText(p.note ?? '');
      if (move) setAt(p.position);
    }
    setFlag(move);
  }
  function beginAssembly(id: string, items: Member[] = []) {
    start('create', id, items);
    const p = placements[id];
    if (p) setInputIds([id]);
  }
  function material(s: ThoughtSpace, d: MapDocument) {
    if (incomingRev) {
      if (forMap(doc.id) !== incoming || shared || s.revisions[incomingRev.id])
        throw Error('Откройте перенос заново в личной карте');
      s.revisions[incomingRev.id] = incomingRev;
      return incomingRev.id;
    }
    if (group) return captureHead(d, s, group.id).id;
    if (rev) return rev.id;
    return revision(s, currentMembers(d, s, chosen)).id;
  }
  function savePlace() {
    commit('Проекция сохранена', (s, d) => {
      if (mode === 'try' && topics.some((id) => !d.nodes[id])) {
        throw Error('Тема недоступна. Уберите её из окружения или начните заново.');
      }
      const reading = { revisionId: material(s, d), contextRefs: topics, note: text.trim() };
      if (object && flag && same(topics, object.contextRefs)) {
        s.placements[focus] = { ...object, ...reading, position: at };
        return focus;
      }
      const p = place(s, reading, at, object);
      if (object && flag) delete s.placements[focus];
      return p.id;
    });
  }
  function gather(name: string) {
    commit('Мысль сохранена', (s, d) => {
      const inputs = inputIds.length
        ? inputIds.map((id) => ({ ...readingOf(s.placements[id]), placementId: id }))
        : [{ revisionId: material(s, d), contextRefs: [] }];
      return synthesize(d, inputs, at, name);
    });
  }
  function jump(pos: Point) {
    if (!back) setBack(doc.viewport);
    editor.centerOnWorldPoint(pos, { animate: false });
  }
  function visit(m: Member) {
    if (m.kind === 'relationship') {
      const rel = doc.relationships?.find((r) => r.id === m.id);
      if (rel) {
        const a = doc.nodes[rel.sourceNodeId]?.geometry,
          b = doc.nodes[rel.targetNodeId]?.geometry;
        if (a && b) jump({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      }
      return;
    }
    if (m.kind !== 'node') {
      if (discard()) open(m.id);
      return;
    }
    const n = doc.nodes[m.id];
    if (n) {
      if (canvasFolds?.hidden.has(m.id)) editor.selectNode(m.id);
      jump(n.geometry);
    }
  }
  const links = useMemo(
    () =>
      rev
        ? Object.values(placements).filter(
            (p) =>
              p.revisionId === rev.id || (group && revisions[p.revisionId]?.contourId === group.id),
          )
        : [],
    [placements, revisions, rev, group],
  );
  const name = (id: string) => (doc.nodes[id] ? caption(doc, id) : 'Источник недоступен');
  const pick = displayed
    .filter((id) => doc.nodes[id]?.id === id && !Object.hasOwn(Object.prototype, id))
    .map((id) => member(doc, id));
  const filtered = useMemo(() => {
    if (!['group', 'edit', 'try', 'interpret'].includes(mode)) return [];
    const q = search.trim().toLowerCase();
    return Array.from(rects.keys() as Iterable<string>).filter(
      (id) =>
        (mode !== 'interpret' || id !== focus) &&
        (mode !== 'try' || (!skip.has(id) && !canvasFolds?.hidden.has(id))) &&
        (!q || name(id).toLowerCase().includes(q)),
    );
  }, [rects, mode, skip, search, doc.nodes, focus, canvasFolds?.hidden]);
  const more = filtered.length > limit && (
    <button onClick={() => setLimit(limit + 60)}>Ещё · {filtered.length - limit}</button>
  );
  const selected = (m: Member) => chosen.some((c) => c.id === m.id && c.kind === m.kind);
  function check(m: Member) {
    if (!selected(m)) {
      setChosen([...chosen, m]);
      return;
    }
    const linked =
      m.kind === 'node'
        ? doc.relationships?.filter((r) => r.sourceNodeId === m.id || r.targetNodeId === m.id)
        : [];
    setChosen(
      chosen.filter(
        (x) =>
          (x.id !== m.id || x.kind !== m.kind) &&
          !(x.kind === 'relationship' && linked?.some((r) => r.id === x.id)),
      ),
    );
  }
  function searchBox(placeholder: string) {
    return (
      <input
        aria-label={placeholder}
        type="search"
        placeholder={placeholder}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setLimit(60);
        }}
      />
    );
  }
  const originBtn = (id: string) => (
    <button key={id} onClick={() => open(id)}>
      Из чего возникло · {clip(name(id))}
    </button>
  );
  const list = (items: Member[], external = false) => (
    <div className="ts-list">
      {items.map((m) => (
        <button
          key={m.kind + m.id}
          disabled={
            external ||
            !(m.kind === 'node'
              ? rects.has(m.id)
              : m.kind === 'relationship'
                ? doc.relationships?.some((r) => r.id === m.id)
                : contours[m.id] || placements[m.id])
          }
          onClick={() => visit(m)}
        >
          {m.label || 'Подпись удалена'}
          {m.contextRefs?.length ? ' · ' + m.contextRefs.map(name).join(' + ') : ''}
          {!external && m.kind === 'node' && !doc.nodes[m.id] ? ' · недоступно' : ''}
        </button>
      ))}
    </div>
  );
  const project = (id: string, items: Member[] = []) => (
    <button className="ts-main" onClick={() => beginTry(id, items)}>
      <Orbit />
      Примерить рядом
    </button>
  );
  const assemble = (id: string, items: Member[] = []) => (
    <button
      onClick={() => {
        if (discard()) beginAssembly(id, items);
      }}
    >
      <Combine />
      Собрать мысль
    </button>
  );
  const send = (id: string, items: Member[]) =>
    !shared &&
    onOpenLinkedMap && (
      <button
        onClick={() => {
          if (discard()) start('send', id, items);
        }}
      >
        <ArrowUpRight />
        Показать в другой карте
      </button>
    );
  const depthControls = (id: string) => (
    <>
      <button className="ts-main" onClick={() => setDepth(id)}>
        <ChevronsDown />
        Погрузиться
      </button>
      {origins[id]?.composition && canvasFolds && (
        <button
          onClick={() => {
            editor.selectNode(id);
            canvasFolds.toggle(id);
          }}
        >
          <Eye />
          {canvasFolds.expanded.has(id) ? 'Скрыть части на карте' : 'Развернуть на карте'}
        </button>
      )}
    </>
  );
  const foldButton = (id: string, items: Member[] = []) => (
    <button disabled={!writable} onClick={() => start('fold', id, items)}>
      <FoldHorizontal />
      Свернуть в узел
    </button>
  );
  const comparison = object && object.contextRefs.length >= 2;
  const suggest =
    group && mode === 'view'
      ? alternateHeads(space).filter((v) => v.contourId === focus)
      : undefined;
  const sourceLink = (mapId: string, nodeId?: string) =>
    !shared &&
    (onOpenLinkedMap && availableMaps.some((m) => m.id === mapId) ? (
      <button
        onClick={() => {
          if (discard()) void onOpenLinkedMap(mapId, nodeId);
        }}
      >
        К исходной карте
      </button>
    ) : (
      <p>Исходная карта недоступна</p>
    ));
  function fitGroup(boxes: Box[]) {
    const frame = base.current?.getBoundingClientRect();
    if (!frame || !boxes.length || !frame.width) return;
    const w = frame.width,
      h = frame.height;
    const left = w > 680 ? 340 : 14,
      top = 106,
      bottom = w > 680 ? h - 86 : h * 0.45;
    if (bottom <= top) return;
    const { x, y, zoom } = doc.viewport;
    // Keep the nearby topics in sight when opening a contour. Do not zoom
    // out to fit a large map just to see a single local selection.
    const visible = Array.from(rects.values() as Iterable<Box>).filter(
      (b) =>
        b.minX * zoom + x >= 0 &&
        b.maxX * zoom + x <= w &&
        b.minY * zoom + y >= 0 &&
        b.maxY * zoom + y <= h,
    );
    const all = visible.length <= 32 && w > 680 ? [...boxes, ...visible] : boxes;
    const box = all.reduce((a, b) => ({
      minX: Math.min(a.minX, b.minX),
      minY: Math.min(a.minY, b.minY),
      maxX: Math.max(a.maxX, b.maxX),
      maxY: Math.max(a.maxY, b.maxY),
    }));
    const nextZoom = Math.max(
      0.12,
      Math.min(
        zoom,
        (w - left - 32) / (box.maxX - box.minX + 24),
        (bottom - top) / (box.maxY - box.minY + 48),
      ),
    );
    if (!back) setBack(doc.viewport);
    editor.setViewport({
      zoom: nextZoom,
      x: (w + left - 16 - (box.maxX + box.minX) * nextZoom) / 2,
      y: (top + bottom - (box.maxY + box.minY - 26) * nextZoom) / 2,
    });
  }
  function scrollTo(id: string) {
    if (!discard()) return;
    const contour = view.contours.find((c) => c.id === id);
    if (contour) fitGroup(contour.boxes);
    else if (placements[id]) jump(placements[id].position);
    open(id);
  }
  const byTopic = (id: string) => where(doc, placements[id]);
  const switchTopic = (id: string) => setTopics(toggle(topics, id));
  const saveDisabled = !writable || busy;
  const isForeign = !!(rev?.sourceMapId || rev?.detached);
  const stale =
    rev &&
    !isForeign &&
    rev.members.some((m) => {
      if (m.kind === 'node') return !doc.nodes[m.id] || name(m.id) !== m.label;
      if (m.kind === 'relationship') {
        const r = doc.relationships?.find((r) => r.id === m.id);
        return !r || (r.label || 'Связь') !== m.label;
      }
      if (m.kind === 'placement') return placements[m.id]?.revisionId !== m.revisionId;
      return contours[m.id]?.headRevisionId !== m.revisionId;
    });
  const revisionNow =
    object && rev?.contourId ? contours[rev.contourId]?.headRevisionId : undefined;
  const canSee = mode === 'view' && (object || group);
  const launch = async () => {
    const destination = target || newMap.current;
    if (
      busy ||
      !destination ||
      !onOpenLinkedMap ||
      shared ||
      !canWrite(collabSession?.getSnapshot() ?? idle)
    )
      return;
    if (editor.store.state.revision !== draftVersion) {
      setNotice('Карта изменилась. Проверьте состав перед переносом.');
      return;
    }
    setBusy(true);
    try {
      if (!target) await makeDestination(doc, destination, text);
      if (collabSession && collabSession.getSnapshot().status !== 'idle')
        throw Error('Перенос доступен в локальном режиме');
      if (editor.store.state.revision !== draftVersion) {
        setNotice('Карта изменилась. Проверьте состав перед переносом.');
        return;
      }
      stage(doc, destination, members, flag);
      await onOpenLinkedMap(destination);
    } catch {
      clearTransfer();
      setNotice('Не удалось открыть карту. Повторите переход.');
    } finally {
      setBusy(false);
    }
  };
  const openNewMap = () => {
    start('send', '', [member(doc, focus)]);
    setText(doc.nodes[focus]?.text ?? '');
    setFlag(true);
  };
  const privateParent = privateTargets?.length === 1 ? privateTargets[0] : '';
  const openPrivate = () => {
    if (!document.querySelector('[data-presentation-mode]')) setPrivateTargets(displayed);
  };

  return (
    <div
      className={'ts-root' + (isDark ? ' ts-dark' : '')}
      ref={base}
      onKeyDown={(e) => {
        if (!show) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancel();
        } else if (
          !((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) ||
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        )
          e.stopPropagation();
      }}
    >
      {privateTargets && (
        <Suspense fallback={null}>
          <PrivateDialog
            key={doc.id}
            dark={isDark}
            close={() => setPrivateTargets(null)}
            mapId={doc.id}
            selection={privateTargets}
            label={(id) => (doc.nodes[id] ? name(id) : undefined)}
            copyText={
              privateParent && doc.nodes[privateParent] && writable
                ? () => {
                    const node = doc.nodes[privateParent];
                    const template = document.createElement('template');
                    template.innerHTML = node.attachments.notesHtml ?? '';
                    template.content
                      .querySelectorAll('br,p,li,div')
                      .forEach((el) => el.after('\n'));
                    return [node.text, template.content.textContent?.trim()]
                      .filter(Boolean)
                      .join('\n\n');
                  }
                : undefined
            }
            publish={
              writable && doc.nodes[privateParent] && !doc.nodes[privateParent].locked
                ? (conclusion) => {
                    const live = editor.store.state.doc;
                    const status = collabSession?.getSnapshot() ?? idle;
                    if (
                      live.id !== doc.id ||
                      !canWrite(status) ||
                      shared !== (status.status !== 'idle') ||
                      !live.nodes[privateParent] ||
                      live.nodes[privateParent].locked
                    )
                      return false;
                    return !!editor.addChildNode(privateParent, 'box', {
                      text: conclusion,
                      startEdit: false,
                      keepCanvasFocus: true,
                    });
                  }
                : undefined
            }
          />
        </Suspense>
      )}
      {depth && !alternate && (
        <DepthLens
          initialView={preferredView.current}
          key={depth}
          doc={doc}
          dark={isDark}
          start={depth}
          variants={variants}
          shared={shared}
          writable={writable}
          availableMaps={availableMaps}
          onExit={(id) => {
            preferredView.current = undefined;
            setDepth('');
            if (mode === 'origin') open(focus);
            if (id && doc.nodes[id]) {
              editor.selectNode(id);
              jump(doc.nodes[id].geometry);
              open('');
            }
          }}
          onInterpret={(id) => {
            preferredView.current = undefined;
            setDepth('');
            start('interpret', id);
          }}
          addChild={(id, label) => {
            const current = editor.store.state.doc;
            const status = collabSession?.getSnapshot() ?? idle;
            if (
              !canWrite(status) ||
              shared !== (status.status !== 'idle') ||
              current.id !== doc.id ||
              !current.nodes[id] ||
              current.nodes[id].locked
            )
              return false;
            return !!editor.addChildNode(id, 'box', {
              text: label,
              startEdit: false,
              keepCanvasFocus: true,
            });
          }}
        />
      )}
      {active && !alternate && (
        <Layer
          doc={doc}
          model={view}
          rects={visibleRects}
          focus={focus}
          folded={folded}
          open={(id) => {
            if (contours[id]) scrollTo(id);
            else if (discard()) open(id);
          }}
          move={setAt}
          dark={isDark}
          ghost={
            dragging
              ? {
                  at,
                  label:
                    (mode === 'map' && availableMaps.find((m) => m.id === target)?.title) ||
                    (['create', 'fold'].includes(mode) && text) ||
                    group?.title ||
                    (members.length > 1 ? 'Вместе · ' + members.length : title) ||
                    'Мысль',
                  topics,
                  hints,
                  field: trying ? { question, parts: members.map((m) => m.label) } : undefined,
                }
              : undefined
          }
        />
      )}
      {!alternate && !editing && !dragging && canvasFolds && (
        <DepthMarks
          doc={doc}
          space={space}
          folds={canvasFolds}
          enter={(id) => {
            if (discard()) setDepth(id);
          }}
        />
      )}
      {!show && !editing && (
        <div className="ts-launch">
          <button
            ref={home}
            aria-label="Пространство мысли"
            title="Пространство мысли"
            onClick={() => open('')}
          >
            <Layers />
            {displayed.length > 1 ? 'Вместе · ' + displayed.length : 'Мысли'}
            {known > 0 && <span>{known}</span>}
          </button>
          <button
            aria-label="Личное хранилище"
            title="Только я · Личное хранилище"
            onClick={openPrivate}
          >
            <LockKeyhole />
          </button>
          {displayed.length === 1 && !alternate && (
            <button
              aria-label="Погрузиться"
              title="Погрузиться в выбранный узел"
              onClick={() => setDepth(displayed[0])}
            >
              <ChevronsDown />
            </button>
          )}
          {displayed.length > 1 && writable && !alternate && (
            <button
              title="Обвести вместе"
              aria-label="Обвести вместе"
              onClick={() => commit('Контур создан', (_, d) => enclose(d, pick))}
            >
              <Scan />
            </button>
          )}
        </div>
      )}
      {show && (
        <section
          className={'ts-panel' + (trying ? ' ts-trying' : '')}
          role="region"
          aria-label="Пространство мысли"
        >
          <div className="ts-head">
            {mode !== 'list' && (
              <button aria-label="Назад" onClick={cancel}>
                <ArrowLeft />
              </button>
            )}
            <h2 tabIndex={-1} ref={heading}>
              {group && mode === 'view' ? 'Контур' : panelTitles[mode]}
            </h2>
            {trying && (
              <button
                title={quiet ? 'Развернуть панель' : 'Свернуть панель и оставить холст'}
                aria-label={quiet ? 'Развернуть панель' : 'Свернуть панель'}
                aria-expanded={!quiet}
                onClick={() => setQuiet(!quiet)}
              >
                {quiet ? <ChevronDown /> : <ChevronUp />}
              </button>
            )}
            <button aria-label="Закрыть пространство мысли" onClick={close}>
              <X />
            </button>
          </div>
          <div className="ts-body" hidden={minimized}>
            {alternate && (
              <>
                <button
                  className="ts-main"
                  disabled={!writable}
                  onClick={() => {
                    if (activeOptic) editor.setActiveProjectionOptic(null);
                    if (doc.settings.viewMode === 'capture' || doc.settings.viewMode === 'radial')
                      editor.setViewMode('organic');
                  }}
                >
                  Открыть на свободном холсте
                </button>
                <p>
                  На этой поверхности доступен просмотр состава. Перейдите в «Органику» для
                  размещения.
                </p>
                {Object.values(contours).map((c) => (
                  <div key={c.id}>
                    <h3>{c.title || 'Контур'}</h3>
                    {list(revisions[c.headRevisionId]?.members ?? [], true)}
                  </div>
                ))}
                {Object.keys(origins).map((id) => (
                  <div key={id}>
                    <h3>{name(id)}</h3>
                    {origins[id].inputs.map((i, k) => (
                      <p key={k}>{summary(revisions[i.revisionId])}</p>
                    ))}
                  </div>
                ))}
              </>
            )}
            {!alternate && (
              <>
                {notice && (
                  <div role="status" className="ts-info">
                    {notice}
                  </div>
                )}
                {shared && !trying && (
                  <div className="ts-info">
                    {writable
                      ? 'Сохранённое увидят участники карты'
                      : 'Только личная примерка · проверьте права и совместимость участников'}
                  </div>
                )}
                {broken && (
                  <div role="alert">Данные недоступны в этой версии. Исходный раздел сохранён.</div>
                )}
                {back && !trying && (
                  <button
                    onClick={() => {
                      editor.setViewport(back);
                      setBack(undefined);
                    }}
                  >
                    Вернуться к прежнему виду
                  </button>
                )}

                {mode === 'list' && (
                  <>
                    <button onClick={openPrivate}>
                      <LockKeyhole />
                      {displayed.length === 1
                        ? 'Личное раскрытие'
                        : displayed.length > 1
                          ? 'Личная связь'
                          : 'Личные мысли'}
                    </button>
                    {pick.length > 0 && (
                      <>
                        <h3>Выбрано · {pick.length}</h3>
                        <div className="ts-preview">{pick.map((m) => m.label).join(' · ')}</div>
                        {pick.length >= 2 && (
                          <button
                            disabled={saveDisabled}
                            className="ts-main"
                            onClick={() => commit('Контур создан', (_, d) => enclose(d, pick))}
                          >
                            <Scan />
                            Обвести вместе
                          </button>
                        )}
                        {pick.length === 1 ? depthControls(pick[0].id) : foldButton('', pick)}
                        {project('', pick)}
                        {assemble('', pick)}
                        {send('', pick)}
                        {displayed.filter((id) => origins[id]).map(originBtn)}
                        {pick.length === 1 &&
                          Object.values(placements)
                            .filter((p) => {
                              const r = revisions[p.revisionId];
                              return (
                                r &&
                                !r.sourceMapId &&
                                !r.detached &&
                                r.members.some((m) => m.kind === 'node' && m.id === pick[0].id)
                              );
                            })
                            .map((p) => (
                              <button key={p.id} onClick={() => scrollTo(p.id)}>
                                Где показано · {where(doc, p)}
                              </button>
                            ))}
                      </>
                    )}
                    <button onClick={() => start('group', '', pick)}>
                      <Layers />
                      Выбрать состав…
                    </button>
                    {!shared && availableMaps.some((m) => m.id !== doc.id) && (
                      <button disabled={saveDisabled} onClick={() => start('map')}>
                        <MapIcon />
                        Вставить карту как узел
                      </button>
                    )}
                    {!!known && <h3>На этой карте</h3>}
                    {Object.values(contours).map((c) => (
                      <button key={c.id} onClick={() => scrollTo(c.id)}>
                        <Scan />
                        {c.revealsNodeId ? 'Раскрытие · ' + name(c.revealsNodeId) + ' · ' : ''}
                        {c.title || summary(revisions[c.headRevisionId])}
                        <ChevronRight />
                      </button>
                    ))}
                    {view.placements.map((p) => (
                      <button key={p.id} onClick={() => scrollTo(p.id)}>
                        <ArrowUpRight />
                        {clip(p.title)} · {p.topics || 'Без окружения'}
                      </button>
                    ))}
                    {Object.keys(origins)
                      .filter((id) => doc.nodes[id] && !selection.includes(id))
                      .map(originBtn)}
                    {!!missing.length && (
                      <>
                        <h3>Выдержки из удалённых записей</h3>
                        <p>
                          Можно удалить подписи во всех составах этой карты. Пояснения, история
                          отмены и уже переданные копии останутся.
                        </p>
                        {missing.map(({ id, labels }) => (
                          <div className="ts-source" key={id}>
                            {labels.join(' · ')}
                            <button
                              className="ts-remove"
                              disabled={saveDisabled}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    'Убрать эти выдержки и составленные из них подписи на этой карте?',
                                  )
                                )
                                  commit('Выдержки убраны', (s, d) => removeExcerpts(d, s, id));
                              }}
                            >
                              Убрать выдержки
                            </button>
                          </div>
                        ))}
                      </>
                    )}
                    {!known && (
                      <p>
                        Обведите несколько записей или примерьте одну мысль к разным темам. Название
                        можно дать позже.
                      </p>
                    )}
                  </>
                )}
                {(mode === 'edit' || mode === 'group' || mode === 'interpret') && (
                  <>
                    {mode === 'interpret' && (
                      <>
                        <div className="ts-preview">{name(focus)}</div>
                        <input
                          aria-label="Название раскрытия"
                          placeholder="Название раскрытия, если нужно"
                          value={text}
                          onChange={(e) => setText(e.target.value)}
                        />
                        <p>
                          Выберите две или больше частей. У узла появится ещё один способ раскрытия.
                        </p>
                      </>
                    )}
                    <p>Выбрано · {chosen.length}. Положение и ветви сохранятся.</p>
                    <div className="ts-tags">
                      {chosen.map((m) => (
                        <button key={m.id} onClick={() => check(m)}>
                          {clip(m.label, 16)} ×
                        </button>
                      ))}
                    </div>
                    {doc.relationships?.map((r) => {
                      if (
                        ![r.sourceNodeId, r.targetNodeId].every((id) =>
                          chosen.some((m) => m.kind === 'node' && m.id === id),
                        )
                      )
                        return null;
                      const m: Member = {
                        kind: 'relationship',
                        id: r.id,
                        label: r.label || 'Связь',
                      };
                      return (
                        <label key={r.id}>
                          <input type="checkbox" checked={selected(m)} onChange={() => check(m)} />
                          {clip(name(r.sourceNodeId), 16)} → {clip(name(r.targetNodeId), 16)} ·{' '}
                          {m.label}
                        </label>
                      );
                    })}
                    {searchBox('Найти на карте')}
                    <div className="ts-list">
                      {filtered.slice(0, limit).map((id) => (
                        <label key={id}>
                          <input
                            type="checkbox"
                            checked={selected(member(doc, id))}
                            onChange={() => check(member(doc, id))}
                          />
                          {name(id)}
                          {!!doc.nodes[id].childrenIds.length && (
                            <button
                              onClick={(e) => {
                                e.preventDefault();
                                setChosen([
                                  ...chosen,
                                  ...getSubtreeIds(doc, id)
                                    .filter(
                                      (n) =>
                                        rects.has(n) &&
                                        (mode !== 'interpret' || n !== focus) &&
                                        !chosen.some((c) => c.id === n),
                                    )
                                    .map((k) => member(doc, k)),
                                ]);
                              }}
                            >
                              С ветвью
                            </button>
                          )}
                        </label>
                      ))}
                      {more}
                      {[...Object.values(contours), ...Object.values(placements)]
                        .filter((c) => mode !== 'interpret' && c.id !== focus)
                        .map((c) => {
                          const id = 'headRevisionId' in c ? c.headRevisionId : c.revisionId;
                          const m: Member = {
                            kind: 'headRevisionId' in c ? 'contour' : 'placement',
                            id: c.id,
                            revisionId: id,
                            label: summary(revisions[id]),
                          };
                          return (
                            <label key={c.id}>
                              <input
                                type="checkbox"
                                checked={selected(m)}
                                onChange={() => check(m)}
                              />
                              {m.kind === 'contour' ? 'Контур' : 'Проекция'} · {clip(m.label)}
                            </label>
                          );
                        })}
                    </div>
                    <button
                      className="ts-main"
                      disabled={saveDisabled || chosen.length < 2}
                      onClick={() =>
                        mode === 'interpret'
                          ? commit('Раскрытие сохранено', (_, d) =>
                              addInterpretation(d, focus, chosen, text),
                            )
                          : commit('Состав сохранён', (_, d) =>
                              enclose(d, chosen, focus || undefined),
                            )
                      }
                    >
                      {mode === 'interpret'
                        ? 'Сохранить раскрытие'
                        : focus
                          ? 'Сохранить состав'
                          : 'Обвести вместе'}
                    </button>
                    {!!chosen.length && mode !== 'interpret' && (
                      <>
                        {chosen.length >= 2 && foldButton('', chosen)}
                        {project('', chosen)}
                        {assemble('', chosen)}
                      </>
                    )}
                  </>
                )}

                {mode === 'view' && !canSee && (
                  <p>Объект больше не доступен. Вернитесь к списку.</p>
                )}
                {canSee && (
                  <>
                    <div className="ts-preview">{title || 'Без названия'}</div>
                    {object && (
                      <>
                        <h3>{where(doc, object)}</h3>
                        <textarea
                          readOnly={!writable}
                          aria-label="Пояснение проекции"
                          placeholder="Пояснение только здесь"
                          value={text}
                          onChange={(e) => setText(e.target.value)}
                        />
                        <button
                          className="ts-main"
                          disabled={saveDisabled || text === (object.note ?? '')}
                          onClick={() =>
                            commit('Пояснение сохранено', (s) => {
                              if (shared) {
                                // Concurrent edits create sibling readings. Both survive merging and can be compared.
                                const next = place(
                                  s,
                                  { ...readingOf(object), note: text.trim() },
                                  object.position,
                                  object,
                                );
                                delete s.placements[focus];
                                return next.id;
                              }
                              s.placements[focus].note = text.trim();
                              return focus;
                            })
                          }
                        >
                          Сохранить пояснение
                        </button>
                        {object.contextRefs.some((id) => !doc.nodes[id]) && (
                          <p>Тема недоступна. Выберите другую через «Изменить место и темы».</p>
                        )}
                        {rev?.contourId && !group && !contours[rev.contourId] && (
                          <p>Исходный контур снят. Сохранился состав на момент примерки.</p>
                        )}
                        {comparison && (
                          <button
                            onClick={() => {
                              if (!discard()) return;
                              start('split', focus);
                              setTopics(object.contextRefs.slice(0, 2));
                            }}
                          >
                            Сравнить по отдельности
                          </button>
                        )}
                        {object.derivedFrom?.note && (
                          <p>Общее пояснение · {object.derivedFrom.note}</p>
                        )}
                        <button
                          onClick={() => {
                            if (discard()) beginTry(focus, [], true);
                          }}
                        >
                          <Move />
                          Изменить место и темы
                        </button>
                        <button
                          onClick={() => {
                            if (discard()) beginTry(focus);
                          }}
                        >
                          Ещё одно место
                        </button>
                        {rev?.sourceMapId && sourceLink(rev.sourceMapId, rev.sourceNodeId)}
                        {rev?.detached && <p>Источник недоступен</p>}
                        {rev?.contourId && contours[rev.contourId] && (
                          <button onClick={() => scrollTo(rev.contourId!)}>К источнику</button>
                        )}
                        {(stale || (revisionNow && revisionNow !== rev?.id)) && (
                          <div className="ts-info">
                            Источник изменился
                            {list(revisions[revisionNow || '']?.members ?? members)}
                            <div>
                              {(revisions[revisionNow || '']?.members ?? members)
                                .map((m) => (m.kind === 'node' ? name(m.id) : m.label))
                                .join(' · ')}
                            </div>
                            {['Обновить здесь', 'Поставить рядом'].map((action, i) => (
                              <button
                                disabled={saveDisabled}
                                key={i}
                                onClick={() =>
                                  commit('Прочтение обновлено', (s, d) => {
                                    const fresh =
                                      revisionNow && rev.contourId
                                        ? captureHead(d, s, rev.contourId)
                                        : revision(
                                            s,
                                            currentMembers(d, s, members),
                                            undefined,
                                            rev.id,
                                          );
                                    if (i)
                                      return place(
                                        s,
                                        { ...readingOf(object), revisionId: fresh.id },
                                        { x: object.position.x + 235, y: object.position.y },
                                        object,
                                      ).id;
                                    s.placements[focus].revisionId = fresh.id;
                                    return focus;
                                  })
                                }
                              >
                                {action}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                    {group && (
                      <>
                        {group.revealsNodeId && depthControls(group.revealsNodeId)}
                        {foldButton(focus)}
                        {project(focus)}
                        <button onClick={() => start('label', focus)}>Дать название</button>
                        <button onClick={() => start('edit', focus, members)}>
                          Изменить состав
                        </button>
                        {view.contours.some((c) => c.id === focus) && (
                          <>
                            <button onClick={() => setFolded(toggle(folded, focus))}>
                              <Eye />
                              {folded.includes(focus) ? 'Показать обводку' : 'Скрыть обводку'}
                            </button>
                            <button onClick={() => start('move', focus)}>
                              <Move />
                              Переместить вместе
                            </button>
                          </>
                        )}
                        {suggest?.map((r) => (
                          <button
                            key={r.id}
                            disabled={saveDisabled}
                            onClick={() =>
                              commit('Выбрана редакция', (s) => {
                                s.contours[focus].headRevisionId = r.id;
                                return focus;
                              })
                            }
                          >
                            Выбрать другую редакцию · {summary(r)}
                          </button>
                        ))}
                      </>
                    )}
                    {rev && assemble(focus)}
                    {object && (
                      <button
                        onClick={() => {
                          const draft = text;
                          beginAssembly(focus);
                          setText(draft);
                        }}
                      >
                        Сделать самостоятельным
                      </button>
                    )}
                    {rev && !isForeign && send(focus, members)}
                    <h3>Состав · {members.length}</h3>
                    {list(members, isForeign)}
                    {links.length > 0 && (
                      <>
                        <h3>Где показано</h3>
                        {links.map((p) => (
                          <button key={p.id} onClick={() => scrollTo(p.id)}>
                            {where(doc, p)}
                            {p.note ? ' · ' + p.note : ''}
                          </button>
                        ))}
                      </>
                    )}
                    <button
                      className="ts-remove"
                      disabled={saveDisabled}
                      onClick={() =>
                        commit(
                          group
                            ? 'Контур снят. Источники сохранены'
                            : 'Проекция убрана. Источник сохранён',
                          (s) => {
                            if (group) delete s.contours[focus];
                            else delete s.placements[focus];
                          },
                        )
                      }
                    >
                      {group
                        ? 'Снять контур · останется проекций ' + links.length
                        : 'Убрать отсюда'}
                    </button>
                  </>
                )}
                {mode === 'split' && object && (
                  <>
                    <p>У каждой проекции будет своё место и пояснение. Источник останется общим.</p>
                    {object.contextRefs.map((id) => (
                      <label key={id}>
                        <input
                          type="checkbox"
                          checked={topics.includes(id)}
                          onChange={() => switchTopic(id)}
                        />
                        {name(id)}
                      </label>
                    ))}
                    <label>
                      <input
                        type="checkbox"
                        disabled={object.contextRefs.length > 2}
                        checked={flag || object.contextRefs.length > 2}
                        onChange={() => setFlag(!flag)}
                      />
                      Оставить и общее
                    </label>
                    {object.note && <p>Общее пояснение сохранится в истории сравнения.</p>}
                    <button
                      className="ts-main"
                      disabled={saveDisabled || topics.length !== 2}
                      onClick={() =>
                        commit(
                          'Два прочтения сохранены',
                          (s) => separate(s, focus, topics, flag)[0].id,
                        )
                      }
                    >
                      Оставить обе
                    </button>
                  </>
                )}
                {dragging && !trying && (
                  <>
                    <p>Укажите место на холсте или переместите стрелками. Esc — отменить.</p>
                    <button onClick={() => setAt(screenCenter())}>В центр видимой области</button>
                  </>
                )}
                {trying && (
                  <>
                    <QuestionPicker question={question} change={setQuestion} />
                    <div className="ts-field-help">
                      <p>Поднесите к ветви или укажите место. Можно двигать стрелками.</p>
                      <button
                        aria-label="В центр видимой области"
                        title="В центр видимой области"
                        onClick={() => setAt(screenCenter())}
                      >
                        <Scan />
                      </button>
                    </div>
                    <div className="ts-field-near" aria-live="polite" aria-atomic="true">
                      <h3>{hints.length ? 'Рядом · добавить к проекции' : 'Рядом пока нет тем'}</h3>
                      <div className="ts-tags">
                        {hints.map(({ id }) => (
                          <button
                            key={id}
                            aria-pressed={topics.includes(id)}
                            onClick={() => switchTopic(id)}
                          >
                            {topics.includes(id) ? <Check /> : '+'} {clip(name(id))}
                          </button>
                        ))}
                      </div>
                    </div>
                    <details className="ts-field-search">
                      <summary>Выбрать темы из списка</summary>
                      {searchBox('Найти тему')}
                      <div className="ts-list">
                        {filtered.slice(0, limit).map((id) => (
                          <label key={id}>
                            <input
                              type="checkbox"
                              checked={topics.includes(id)}
                              onChange={() => switchTopic(id)}
                            />
                            {name(id)}
                          </label>
                        ))}
                        {filtered.length === 0 && <p>Нет подходящих тем</p>}
                        {more}
                      </div>
                    </details>
                    {topics.length > 0 && (
                      <div className="ts-tags">
                        {topics.map((id) => (
                          <button
                            key={id}
                            onClick={() => switchTopic(id)}
                            aria-label={'Убрать тему «' + name(id) + '»'}
                          >
                            {name(id)} <X />
                          </button>
                        ))}
                        <button className="ts-quiet" onClick={() => setTopics([])}>
                          Без окружения
                        </button>
                      </div>
                    )}
                    {text.trim() && (
                      <details className="ts-field-search">
                        <summary>С пояснением исходной проекции</summary>
                        <p>{text}</p>
                      </details>
                    )}
                  </>
                )}
                {mode === 'move' && group && (
                  <button
                    disabled={saveDisabled}
                    onClick={() =>
                      commit('Группа перемещена', (s, d) => {
                        const mark = view.contours.find((c) => c.id === focus);
                        if (!mark) throw Error('Сначала раскройте источники');
                        moveMembers(d, s.revisions[group.headRevisionId], {
                          x: at.x - mark.at.x,
                          y: at.y - mark.at.y,
                        });
                        return focus;
                      })
                    }
                  >
                    Переместить вместе
                  </button>
                )}
                {mode === 'fold' && (
                  <>
                    <p>
                      На карте останется один узел. Части можно развернуть на прежних местах, все
                      связи сохранятся.
                    </p>
                    <div className="ts-preview">{members.map((m) => m.label).join(' · ')}</div>
                    <input
                      value={text}
                      aria-label="Название узла"
                      placeholder={group?.title || 'Можно оставить без названия'}
                      onChange={(e) => setText(e.target.value)}
                    />
                    <button
                      className="ts-main"
                      disabled={saveDisabled}
                      onClick={() =>
                        commit('Композиция свёрнута', (s, d) =>
                          foldRevision(d, material(s, d), at, text || group?.title || ''),
                        )
                      }
                    >
                      Свернуть здесь
                    </button>
                  </>
                )}
                {mode === 'map' && !shared && (
                  <>
                    <p>
                      В карте сохранится ссылка. Содержимое откроется для просмотра при погружении.
                    </p>
                    <select
                      aria-label="Вставляемая карта"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                    >
                      <option value="">Выберите карту…</option>
                      {availableMaps
                        .filter((m) => m.id !== doc.id)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title}
                          </option>
                        ))}
                    </select>
                    <button
                      className="ts-main"
                      disabled={saveDisabled || !target}
                      onClick={() =>
                        commit('Карта добавлена', (_, d) => {
                          const source = availableMaps.find((m) => m.id === target);
                          if (!source || shared) throw Error('Карта недоступна');
                          return insertMapNode(d, source, at);
                        })
                      }
                    >
                      Вставить здесь
                    </button>
                  </>
                )}
                {mode === 'create' && (
                  <>
                    <h3>Материал · {members.length}</h3>
                    {object ? (
                      links.map((p) => (
                        <label key={p.id}>
                          <input
                            type="checkbox"
                            checked={inputIds.includes(p.id)}
                            onChange={() => setInputIds(toggle(inputIds, p.id))}
                          />
                          {byTopic(p.id)}
                          {p.note ? ' · ' + p.note : ''}
                        </label>
                      ))
                    ) : !rev ? (
                      <div className="ts-list">
                        {chosen.map((m, i) => (
                          <div className="ts-tags" key={m.id}>
                            <button onClick={() => check(m)}>{clip(m.label, 18)} ×</button>
                            {i > 0 && (
                              <button
                                aria-label="Переместить выше"
                                onClick={() => {
                                  const copy = [...chosen];
                                  copy.splice(i, 1);
                                  copy.splice(i - 1, 0, m);
                                  setChosen(copy);
                                }}
                              >
                                ↑
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      list(members, isForeign)
                    )}
                    <textarea
                      placeholder="Как связаны эти наблюдения?"
                      aria-label="Формулировка"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                    />
                    <button
                      disabled={
                        saveDisabled ||
                        !text.trim() ||
                        !members.length ||
                        (!!object && !inputIds.length)
                      }
                      className="ts-main"
                      onClick={() => gather(text)}
                    >
                      Записать своими словами
                    </button>
                    <button
                      disabled={
                        saveDisabled ||
                        !!text.trim() ||
                        !members.length ||
                        (!!object && !inputIds.length)
                      }
                      onClick={() => gather('')}
                    >
                      Оставить без названия
                    </button>
                  </>
                )}
                {mode === 'label' && (
                  <>
                    <input
                      aria-label="Название"
                      value={text}
                      placeholder="Название"
                      onChange={(e) => setText(e.target.value)}
                    />
                    <button
                      className="ts-main"
                      disabled={saveDisabled || (!group && !text.trim())}
                      onClick={() =>
                        commit('Название сохранено', (s, d) => {
                          if (group) s.contours[focus].title = text.trim();
                          else {
                            const n = d.nodes[focus];
                            if (!n || n.locked) throw Error('Узел недоступен');
                            n.text = text.trim();
                            n.content = { type: 'text', text: n.text };
                            delete n.fallbackRepresentation;
                          }
                          return focus;
                        })
                      }
                    >
                      Сохранить название
                    </button>
                  </>
                )}
                {mode === 'origin' && origin && doc.nodes[focus] && (
                  <>
                    <div className="ts-preview">{name(focus)}</div>
                    {depthControls(focus)}
                    {origin.inputs.map((input, i) => {
                      const r = revisions[input.revisionId];
                      return (
                        <div className="ts-source" key={i}>
                          <h3>{where(doc, input)}</h3>
                          {input.note && <p>{input.note}</p>}
                          {r ? (
                            list(r.members, !!(r.sourceMapId || r.detached))
                          ) : (
                            <p>Источник недоступен</p>
                          )}
                          {r?.sourceMapId && sourceLink(r.sourceMapId, r.sourceNodeId)}
                          {input.placementId && placements[input.placementId] && (
                            <button onClick={() => scrollTo(input.placementId!)}>К проекции</button>
                          )}
                        </div>
                      );
                    })}
                    <button
                      onClick={() => {
                        jump(doc.nodes[focus].geometry);
                        editor.selectNode(focus);
                      }}
                    >
                      Показать результат
                    </button>
                    {doc.nodes[focus].content?.type === 'plugin:thought' && (
                      <button onClick={() => start('label', focus)}>Дать название</button>
                    )}
                    {project('', [member(doc, focus)])}
                    {!shared && onOpenLinkedMap && (
                      <button onClick={openNewMap}>Продолжить в новой карте</button>
                    )}
                  </>
                )}
                {mode === 'send' && !shared && (
                  <>
                    <label>Карта назначения</label>
                    <select
                      aria-label="Карта назначения"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                    >
                      <option value="">Новая локальная карта</option>
                      {availableMaps
                        .filter((m) => m.id !== doc.id)
                        .map((m) => (
                          <option value={m.id} key={m.id}>
                            {m.title}
                          </option>
                        ))}
                    </select>
                    {!target && (
                      <input
                        value={text}
                        placeholder="Название новой карты"
                        aria-label="Название новой карты"
                        onChange={(e) => setText(e.target.value)}
                      />
                    )}
                    <p>
                      Локальная библиотека. В новой позиции останется ссылка на карту. Получатели
                      архива или участники при дальнейшем доступе смогут видеть переданное.
                    </p>
                    <label>
                      <input type="checkbox" checked={flag} onChange={() => setFlag(!flag)} />
                      Включить текст
                    </label>
                    {flag && list(members, true)}
                    <button
                      disabled={saveDisabled}
                      className="ts-main"
                      onClick={() => {
                        if (!newMap.current)
                          newMap.current = createId({ entity: 'map', origin: 'crystallized' });
                        void launch();
                      }}
                    >
                      {target ? 'Открыть для примерки' : 'Создать и открыть'}
                    </button>
                  </>
                )}
                {mode === 'incoming' && (
                  <>
                    <p>
                      В «{doc.meta.title}» останутся ссылка на источник и показанный текст. Позиция
                      пока видна только вам.
                    </p>
                    {list(members, true)}
                    <button
                      className="ts-main"
                      disabled={saveDisabled || shared}
                      onClick={savePlace}
                    >
                      Оставить здесь
                    </button>
                  </>
                )}
                {mode !== 'list' && !trying && (
                  <button className="ts-quiet" onClick={cancel}>
                    {mode === 'view' || mode === 'origin' ? 'К списку' : 'Отменить'}
                  </button>
                )}
              </>
            )}
          </div>
          {trying && !minimized && (
            <div className="ts-field-footer">
              <div aria-live="polite" className="ts-field-summary">
                {flag && 'Изменить · '}
                {topics.length
                  ? 'Положение и темы · ' + topics.map(name).join(' + ')
                  : 'Только положение'}
                {text.trim() ? ' · с пояснением' : ''}
              </div>
              {shared && (
                <small>
                  {writable
                    ? 'Проекцию увидят участники карты'
                    : 'Только просмотр · запись недоступна'}
                </small>
              )}
              {question.trim() && <small>Вопрос не сохранится</small>}
              <div className="ts-tags">
                <button onClick={cancel}>Отменить</button>
                <button className="ts-main" onClick={savePlace} disabled={saveDisabled}>
                  <Check />
                  Оставить здесь
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
