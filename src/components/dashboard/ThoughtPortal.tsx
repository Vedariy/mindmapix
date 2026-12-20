// SPDX-License-Identifier: MIT
import { useLanguage, languages, setLanguage } from '../../core/model/interfaceLanguage';
import { readCopyStatus, subscribeCopies } from '../../io/storage/libraryCopies';
import { FirstGuide } from './FirstGuide';
import type { EntryVariant } from './entryVariant';
import { NoteField } from './NoteField';
import { useNoteTools, type NoteToolsProps } from './NoteTools';
import { MapStorage } from './MapStorage';
import { APP_VERSION, applyAppUpdate, useAppUpdateState } from '../../io/appUpdate';
import {
  HardDrive,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  FolderOpen,
  LayoutGrid,
  RefreshCw,
  Search,
  Settings,
  PenLine,
  Plus,
  X,
} from 'lucide-react';
import React, { useRef, useState } from 'react';
import { useRegisteredToolbarControls } from '../../core/plugins/registry';
import type { MapSummary, Workspace } from '../../core/model/types';
import { MindMapixBrandMark } from '../common/MindMapixBrandMark';
import {
  EmergenceGlyph,
  HorizonCompassGlyph,
  MycorrhizaGlyph,
  SoilSeedGlyph,
  type IntentionGlyphFamily,
} from '../common/IntentionGlyphs';
import './thoughtPortal.css';
import { TrustSpace, concepts, type TrustClock } from './TrustScene';
import { EntryScenes, Seed, SeedSpace } from './EntryScenes';
import type { useEntryStudy } from './EntryStudy';

const perspectives = ['Ритм', 'Пауза', 'А что, если…'];
const fragments = [
  {
    name: 'Музыка',
    captions: ['Повтор ударных', 'Перед аккордом', 'Мелодия шагов'],
    x: 38,
    y: 21,
    color: '#b2a2ff',
    lines: [
      'Ударные повторяют один рисунок.',
      'Как звучит пауза перед последним аккордом?',
      'Как прозвучала бы мелодия из шагов прохожих?',
    ],
  },
  {
    name: 'Город',
    captions: ['Шаги на лестнице', 'Красный свет', 'Светофоры и волны'],
    x: 80,
    y: 41,
    color: '#80e8ff',
    lines: [
      'Шаги на лестнице перехода.',
      'Перекрёсток замирает на красный.',
      'Как выглядел бы город, если бы светофоры следовали ритму волн?',
    ],
  },
  {
    name: 'Море',
    captions: ['Накат за накатом', 'Между волнами', 'Партитура прибоя'],
    x: 54,
    y: 79,
    color: '#7bf5d0',
    lines: [
      'Волны набегают одна за другой.',
      'Вода на миг замирает между накатом и откатом.',
      'Можно ли записать прибой как партитуру?',
    ],
  },
];

const seaPhases = ['rhythm', 'rest', 'score'] as const;
const crossings: Record<string, string[]> = {
  '01': [
    'Шаги задают темп уличному музыканту.',
    'Последний аккорд. На площади снова слышны шаги.',
    'Как прозвучит маршрут от дома до метро?',
  ],
  '02': [
    'Каждая волна вступает чуть раньше или позже такта.',
    'Тишина между волнами похожа на паузу между нотами.',
    'Как сыграть прибой, не повторив ни одного такта?',
  ],
  '12': [
    'Поток людей подступает к краю перехода и отступает.',
    'Пустая набережная между двумя паромами.',
    'Где у города своя линия прилива?',
  ],
  '012': [
    'Шаги, удары и волны то сходятся, то расходятся.',
    'Музыкант умолкает. Сквозь шум улицы слышно море.',
    'Как звучал бы город, если бы дирижёром стало море?',
  ],
};

function Connections({ indices, idea }: { indices: number[]; idea: string }) {
  const source = fragments[indices[0]];
  const marker = React.useId();
  return (
    <svg className="thought-links" viewBox="0 0 600 600" aria-hidden="true">
      <defs>
        <marker
          id={marker}
          viewBox="0 0 16 16"
          refX="8"
          refY="8"
          markerWidth="11"
          markerHeight="11"
          orient="auto"
        >
          <path d="M1 1L15 8L1 15L5 8Z" fill={source.color} stroke="none" />
        </marker>
      </defs>
      {indices.slice(1).map((index) => {
        const target = fragments[index];
        // Bow each link away from the central star. Reversing the selection
        // traverses the same curve in the opposite direction.
        const mx = (source.x + target.x) * 3;
        const my = (source.y + target.y) * 3;
        const bend = 42 / Math.hypot(mx - 300, my - 300);
        const x = mx + (mx - 300) * bend;
        const y = my + (my - 300) * bend;
        return (
          <path
            key={target.name}
            d={`M${source.x * 6} ${source.y * 6} Q${x + (source.x - target.x) * 1.5} ${y + (source.y - target.y) * 1.5} ${x} ${y} T${target.x * 6} ${target.y * 6}`}
            markerMid={`url(#${marker})`}
            stroke={source.color}
          />
        );
      })}
      {idea &&
        indices.map((i) => {
          const { x, y, color, name } = fragments[i];
          return (
            <path
              key={name}
              data-incoming={name}
              pathLength="1"
              stroke={color}
              d={`M${x * 6} ${y * 6} Q${x * 3 + 150 + (y - 50)} ${y * 3 + 150 - (x - 50)} 300 300`}
            />
          );
        })}
    </svg>
  );
}

// The same focal point and three endpoints drive the drawing and the controls.
const Threads = React.memo(function Threads({ lens, muted }: { lens: number; muted: number }) {
  return (
    <svg viewBox="0 0 600 600" className="thought-threads" aria-hidden="true">
      {fragments.map(({ x, y, color }, i) => (
        <g key={color} data-muted={i === muted} stroke={color} fill="none">
          {Array.from({ length: 38 }, (_, n) => {
            const t = ((n - 18) / 18) * (lens === 1 ? 0.32 : lens === 2 ? 1.65 : 1);
            const a = 6 * x,
              b = 6 * y;
            const [dx, dy, ex, ey] = [
              [378 - 104 * t, 138 + 70 * t, -105, 65],
              [411 + 102 * t, 121 + 75 * t, 750, 18],
              [175 + 95 * t, 393 + 118 * t, 600, 705],
            ][i];
            return (
              <path
                key={n}
                opacity={n === 18 ? 0.92 : 0.16 - 0.1 * Math.abs(t)}
                strokeWidth={n === 18 ? 1.4 : 0.8}
                strokeDasharray={lens === 1 ? '14 10' : undefined}
                d={`M ${a} ${b} Q ${2 * a - dx} ${2 * b - dy} ${ex} ${ey}`}
              />
            );
          })}
        </g>
      ))}
      {[0, 1, 2].map((layer) => (
        <g key={layer} className="thought-vortex">
          {Array.from({ length: 156 }, (_, i) => {
            const u = ((i * 73) % 157) / 157;
            const r = 14 + u * (174 + layer * 26);
            const a =
              i * 2.094395 + u * 5.6 + layer * 0.43 + Math.sin(i * 41.3) * (0.12 + layer * 0.19);
            return (
              <circle
                key={i}
                cx={300 + Math.cos(a) * r}
                cy={300 + Math.sin(a) * r}
                r={i % 13 === 0 ? 1.85 : 0.65 + (i % 7) * 0.12}
                fill={fragments[(i + layer) % 3].color}
                opacity={(1 - u * 0.84) * (0.35 + (i % 9) * 0.072)}
              />
            );
          })}
        </g>
      ))}
    </svg>
  );
});

const prompts = [
  ['Разобраться', 'В чём хочется разобраться?', 'Например, почему мне не хватает времени на важное?'],
  ['Найти решение', 'Какую задачу хочется решить?', 'Например, как найти первых клиентов?'],
  ['Развить идею', 'Какая идея у вас уже есть?', 'Можно начать с черновика в пару строк.'],
  ['Создать', 'Что хочется создать?', 'Например, подкаст о своём городе.'],
  ['Определиться', 'Между чем вы выбираете?', 'Запишите варианты, даже если пока сомневаетесь.'],
  ['Разгрузить голову', 'Что накопилось?', 'Пишите в любом порядке, по одной мысли на строку.'],
  ['Исследовать', 'Что вызывает у вас любопытство?', 'Например, как птицы находят дорогу домой?'],
];

interface Props {
  newcomer: boolean;
  variant: EntryVariant;
  focusThought: () => void;
  sky?:boolean;
  previewBackup?:boolean;
  stars?:NoteToolsProps['stars'];
  study: ReturnType<typeof useEntryStudy>;
  seedMode: boolean;
  setSeedMode: (value: boolean) => void;
  glyphFamily: IntentionGlyphFamily;
  compact?: React.ReactNode;
  expand: () => void;
  children: React.ReactNode;
  recent?: MapSummary;
  workspace?: Workspace;
  workspaces: Workspace[];
  selectWorkspace: (id: string) => void;
  openMap: (id: string) => void;
  library: (view: 'maps' | 'search' | 'guides') => void;
  settings: () => void;
  backups: () => void;
  importFile: () => void;
  records: () => void;
  recordCount: number;
  useIdea: (idea: string) => void;
  notes: NoteToolsProps['notes'];
  workspaceNotes: NoteToolsProps['workspaceNotes'];
  bringNote: NoteToolsProps['bringNote'];
  putAside: NoteToolsProps['putAside'];
  makeMap?: NoteToolsProps['makeMap'];
  updateNote: NoteToolsProps['updateNote'];
  leaveField?: () => void;
  growMap: (
    title: string,
    branches: { name: string; color: string; caption: string; observation: string }[],
    projectionText: string,
  ) => Promise<void>;
  selected: number | null;
  setSelected: (index: number | null) => void;
}

export function ThoughtPortal({
  newcomer, variant, focusThought, study, sky, stars, previewBackup, seedMode, setSeedMode,
  glyphFamily,
  compact,
  expand,
  children,
  recent,
  workspace, workspaces, selectWorkspace,
  openMap,
  library,
  settings,
  backups, importFile,
  records,
  recordCount,
  useIdea,
  notes, workspaceNotes, bringNote, putAside, updateNote, makeMap, leaveField,
  growMap,
  selected,
  setSelected,
}: Props) {
  const controls = useRegisteredToolbarControls();
  const appUpdate = useAppUpdateState();

  const [others, setOthers] = useState<number[]>([]);
  const [idea, setIdea] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const ideaField = useRef<HTMLInputElement>(null);
  const [lens, setLens] = useState(0);
  const explore = useRef<HTMLButtonElement>(null);
  const active = selected !== null;
  const [showScenes, setShowScenes] = useState(false);
  const copies = React.useSyncExternalStore(subscribeCopies, readCopyStatus);
  const { lang, t } = useLanguage();
  const [help, setHelp] = useState(false);
  const [prompt, setPrompt] = useState<string[]>();
  const welcome = newcomer && !showScenes;
  const helpButton = useRef<HTMLButtonElement>(null);
  const backToThought = useRef<HTMLButtonElement>(null);
  const openLessons = () => {
    setShowScenes(true);
    setHelp(false);
    requestAnimationFrame(() => backToThought.current?.focus());
  };
  const personal = !!compact && !active && !showScenes && !seedMode;
  const writing = !active && !seedMode && notes.length > 0;
  const tools = useNoteTools({ stars, notes, workspaceNotes, bringNote, putAside, updateNote, makeMap }, !active && !seedMode && !sky);
  const returning = tools.peripheral && (writing || !compact);
  const field = writing || returning;
  const [anchor, setAnchor] = useState<{side: 'above' | 'beside'; style: React.CSSProperties}>();
  // Record the actual input position before either Home layout gives way to the notes.
  const fixedInput = writing && notes.length <= 3 ? anchor : undefined;
  const rememberComposer = (composer: HTMLDivElement) => {
    if (field) return;
    const portal = composer.closest('.thought-portal');
    const header = portal?.querySelector('.home-head');
    const mouth = composer.querySelector('.instream-emergence-mouth');
    if (!portal || !header || !mouth) return;
    const box = mouth.getBoundingClientRect();
    const frame = portal.getBoundingClientRect();
    const inset = parseFloat(getComputedStyle(portal).paddingLeft) || 0;
    const x = box.left - frame.left - inset;
    const y = box.top - header.getBoundingClientRect().bottom;
    const beside = personal && !tools.peripheral && frame.right - inset - box.right >= 300;
    setAnchor({side: beside ? 'beside' : 'above', style: {
      '--input-x': x + 'px',
      '--input-y': y + 'px',
      '--input-width': box.width + 'px',
      '--notes-left': beside ? x + box.width + 12 + 'px' : '0px',
    } as React.CSSProperties });
  };
  const landing = !active && !personal && !seedMode;
  const path = useRef<'objects'|'pause'>('objects');
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [trust,setTrust]=useState<TrustClock|null>(null);
  const paradox=active && trust!==null;
  const begin = (index: number,clock?:TrustClock) => {
    setTrust(index===2?clock??{start:performance.now(),seed:1}:null);
    trigger.current = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    if (index === 0) {
      study.record('seed');
      setSeedMode(true);
    } else {
      path.current = index === 2 ? 'pause' : 'objects';
      study.record(path.current);
      setLens(0);
      setOthers([]);
      setSelected(0);
    }
  };
  const thought = active ? idea.trim() : '';
  const indices = selected === null ? [] : [selected, ...others.filter((i) => i !== selected)];
  const remaining = fragments.map((_, i) => i).filter((i) => !indices.includes(i));
  const muted = indices.length === 2 ? remaining[0] : -1;
  const crossing = crossings[[...indices].sort().join('')];
  const phrase = crossing?.[lens] ?? fragments[selected ?? 0].lines[lens];
  const shorePhase = indices.includes(2) ? seaPhases[lens] : null;
  const choose = (index: number) => {
    setTrust(null);
    if (!active) path.current = 'objects';
    study.record(path.current);
    setOthers([]);
    setSelected(index);
  };
  const connect = (index: number) => {
    study.record(path.current);
    setOthers((prev) =>
      prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index],
    );
  };
  const grow = async () => {
    if (!idea.trim() || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      study.record(path.current);
      await growMap(
        idea.trim(),
        indices.map((i) => ({
          name: fragments[i].name,
          color: fragments[i].color,
          caption: fragments[i].captions[lens],
          observation: fragments[i].lines[lens],
        })),
        phrase,
      );
      study.record(path.current, 'created');
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  const close = () => {
    setSelected(null);
    setTrust(null);
    setSeedMode(false);
    requestAnimationFrame(() => (trigger.current ?? explore.current)?.focus());
  };
  if (sky) return previewBackup ? null : (
    <div className="thought-portal sky-horizon">
      <div className="field-horizon" style={tools.anchorStyle}>{tools.horizon}</div>
      {tools.dialog}
    </div>
  );
  return (
    <section
      className={`thought-portal${field ? ' writing' : ''}${returning ? ' returning' : ''}${active ? ' exploring' : ''}`}
      aria-label={t('Начало')}
      onKeyDown={(e) => {
        if (active && e.key === 'Escape' && !e.defaultPrevented) close();
      }}
    >
      <div className="home-head">
      <header className="thought-header">
        <div className="thought-logo">
          <button type="button" className="home-universe" aria-label={t('Открыть все пространства')}
            title={t('Открыть все пространства')} onClick={() => { selectWorkspace('all'); expand(); }} />
          <MindMapixBrandMark size={32} />
          <span className="thought-brand">mindmapix
            <small className="thought-version" title={t('Версия MindMapix')}>v{APP_VERSION}</small>
          </span>
        </div>
        {!newcomer && (
          <label className="thought-workspace"
            style={{ '--space-color': workspace?.color || '#9cebdc' } as React.CSSProperties}>
            <i aria-hidden="true" />
            <span>{workspace?.name || t('Все пространства')}</span>
            <ChevronDown size={14} aria-hidden="true" />
            <select aria-label={t('Пространство')} value={workspace?.id ?? 'all'}
              onChange={event => {
                selectWorkspace(event.target.value);
                setShowScenes(false);
                setAnchor(undefined);
                focusThought();
              }}>
              <option value="all">{t('Все пространства')}</option>
              {workspaces.map(ws => <option key={ws.id} value={ws.id}>{ws.name}</option>)}
            </select>
          </label>
        )}
        <div className="home-controls">
        {writing && (
          <button onClick={() => {setAnchor(undefined);leaveField?.();}}><ArrowLeft />{t('К началу')}</button>
        )}
        {newcomer ? (
          <button className="first-file" onClick={importFile} title={t('Открыть файл')} aria-label={t('Открыть файл')}>
            <FolderOpen />
          </button>
        ) : <>
        <button className="uni-expand" onClick={expand}>
          <MycorrhizaGlyph family={glyphFamily} />
          {t('Мои карты')}{stars?.visible.length ? ` · ${stars.visible.length}` : ''}
        </button>
        <button onClick={records} aria-label={t('Мои записи')}>
          <SoilSeedGlyph family={glyphFamily} />
          <span>{t('Записи')}{recordCount > 0 ? ' · ' + recordCount : ''}</span>
        </button>
        <button onClick={() => library('search')} aria-label={t('Поиск по картам')} title={t('Поиск (/)')}>
          <Search />
        </button>
        </>}
        {appUpdate.updateAvailable && (
          <button
            onClick={() => void applyAppUpdate()}
            disabled={appUpdate.updating}
            aria-label={t('Обновить приложение')}
            title={t('Доступна новая версия MindMapix')}
          >
            <RefreshCw />
            <span>{t('Обновить')}</span>
          </button>
        )}
        {!newcomer && <button onClick={settings} aria-label={t('Настройки')} title={t('Настройки')}>
          <Settings />
        </button>}
        {(newcomer || copies.folder || copies.error) && (
          <button onClick={backups} title={copies.message || t('Резервные копии')}
            aria-label={t('Резервные копии')} style={copies.error ? { color: '#ffb68a' } : undefined}>
            <HardDrive />{copies.error && '!'}
          </button>
        )}
        <label className="home-language" title={t('Язык интерфейса')}>
          <span aria-hidden="true">{languages[lang].split(' ')[0]}</span>
          <select aria-label={t('Язык интерфейса')} value={lang}
            onChange={event => { setLanguage(event.target.value); focusThought(); }}>
            {Object.entries(languages).map(([id, label]) =>
              <option key={id} lang={id} value={id}>{label}</option>)}
          </select>
        </label>
        </div>
      </header>
      {!active && !seedMode && !returning && tools.shelf}
      </div>
      {!active && !seedMode && tools.horizon && <div className="field-horizon" style={tools.anchorStyle}>{tools.horizon}</div>}
      {tools.dialog}
      <SeedSpace active={seedMode} exit={close} grow={growMap} record={event=>study.record('seed',event)} />
      {paradox && <TrustSpace initial={trust} exit={close} replay={()=>study.record('pause')} grow={async()=>{
        study.record('pause');
        await growMap('Доверие',concepts.map(({name})=>({name,caption:'',observation:'',color:'#a57bff'})),'');
        study.record('pause','created');
      }}/>}
      <div className={field ? 'note-body' : landing ? 'entry-body' : 'thought-body'} hidden={seedMode||paradox}>
        <div className="thought-intro" hidden={active}
          style={fixedInput?.style}
          data-anchored={fixedInput?.side}>
          {writing ? <NoteField notes={notes} tools={tools} /> : returning ? (
            <button className="return-seed" type="button" aria-label={t('Просто начать')}
              title={t('Просто начать')} onClick={() => begin(0)}><Seed /></button>
          ) : landing && (welcome ? (
            <div className="first-question" data-variant={variant} aria-live="polite">
              {prompt ? <><h1>{t(prompt[1])}</h1><p>{t(prompt[2])}</p></> : variant === 'A' ? <>
                <h1>{t('Что занимает ')}<em>{t('ваши мысли?')}</em></h1>
                <p>{t('Разобраться в сложном, найти решение, развить идею или просто привести мысли в порядок.')}</p>
              </> : variant === 'B' ? <>
                <h1>{t('Пространство ')}<em>{t('для мысли')}</em></h1>
                <p>{t('Разобраться в сложном. Увидеть связи. Создать новое.')}</p>
              </> : null}
            </div>
          ) : <>
            {newcomer && <div className="first-lesson">
              <button ref={backToThought} onClick={() => { setShowScenes(false); focusThought(); }}><ArrowLeft />{t('К своей мысли')}</button>
              <h1>{t('Как из мыслей рождается смысл')}</h1>
              <p>{t('Выберите пример, чтобы добавить первую мысль, связать идеи или найти общее.')}</p>
            </div>}
            <EntryScenes begin={begin}/>
          </>)}
          <div className="entry-composer"
            onChangeCapture={e=>{if(e.target instanceof HTMLTextAreaElement && e.target.value.trim()) study.record('intention','content');}}
            onClickCapture={e=>{if ((e.target as Element).closest('.emergence-seed-btn')) rememberComposer(e.currentTarget);
              if((e.target as Element).closest('button'))study.record('intention');}}
            onKeyDownCapture={e=>{if(e.target instanceof HTMLTextAreaElement && e.target.value.trim() && e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              if (e.altKey) rememberComposer(e.currentTarget);
              study.record('intention');
            }}}>
          {!writing && personal && <h1>{t('О чём вы ')}<em>{t('сейчас думаете?')}</em></h1>}
          {children}
          </div>
          {returning && tools.shelf}
          {!(welcome && !field) && <div className="thought-actions" hidden={field}>
            {compact && <button onClick={()=>setShowScenes(!showScenes)}>{personal ? t('Поляна') : t('Моё пространство')}</button>}
            <button ref={explore} onClick={() => choose(0)}>
              <HorizonCompassGlyph family={glyphFamily} />
              {t('Просто исследовать')}
            </button>
            <button onClick={() => library('guides')}>
              <LayoutGrid />
              {t('Шаблоны')}
            </button>
            <button onClick={importFile}>
              <EmergenceGlyph family={glyphFamily} />
              {t('Открыть файл')}
            </button>
          </div>}
        </div>
        {active && !paradox && (
          <div className="thought-example">
            <button autoFocus className="thought-back" onClick={close}>
              <ArrowLeft />К началу
            </button>
            <div className="thought-connect" role="group" aria-label="Связать с">
              <span className="thought-context">Пример · {fragments[selected].name}</span>
              {indices.slice(1).map((i) => (
                <button
                  key={i}
                  aria-label={`Убрать связь с темой «${fragments[i].name}»`}
                  onClick={() => connect(i)}
                >
                  <ArrowRight /> {fragments[i].name} <X />
                </button>
              ))}
              {remaining.length > 0 && (
                <span className="thought-choices" data-muted={indices.length > 1}>
                  Связать с
                  {remaining.map((i) => (
                    <button
                      key={i}
                      aria-label={`Связать с темой «${fragments[i].name}»`}
                      onClick={() => connect(i)}
                    >
                      <Plus /> {fragments[i].name}
                    </button>
                  ))}
                </span>
              )}
            </div>
            <h2 aria-live="polite">{phrase}</h2>
            <div className="thought-lenses" role="group" aria-label="Ракурс">
              {perspectives.map((name, i) => (
                <button key={name} aria-pressed={lens === i} onClick={() => {study.record(path.current); setLens(i);}}>
                  {name}
                </button>
              ))}
            </div>
            <form
              className="thought-grow"
              onSubmit={(e) => {
                e.preventDefault();
                void grow();
              }}
            >
              <input
                ref={ideaField}
                aria-label="Своя ассоциация"
                placeholder="Своя ассоциация…"
                value={idea}
                onChange={(e) => {
                  setIdea(e.target.value);
                  if (e.target.value.trim()) study.record(path.current, 'content');
                }}
                maxLength={160}
                disabled={saving}
              />
              {idea.trim() && (
                <button disabled={saving}>
                  {saving ? 'Сохраняем…' : 'На карту'}
                  <ArrowRight />
                </button>
              )}
            </form>
            {failed && <p role="alert">Не удалось сохранить карту. Попробуйте ещё раз.</p>}
            {idea.trim() ? (
              <div className="thought-reserve" aria-hidden="true" />
            ) : (
              <button
                className="thought-use"
                onClick={() => {
                  setSelected(null);
                  study.record(path.current);
                  useIdea(phrase);
                }}
              >
                <PenLine />
                Продолжить своими словами
              </button>
            )}
          </div>
        )}
        {!writing && !paradox && (active || personal) && <div
          className={personal ? 'thought-field personal' : 'thought-field'}
          data-perspective={active ? lens : undefined}
          role="group"
          aria-label={personal ? t('Мои карты') : 'Исследовать пример'}
        >
          {personal ? compact : <Threads lens={active ? lens : 0} muted={muted} />}
          {active && (indices.length > 1 || thought) && (
            <Connections indices={indices} idea={thought} />
          )}
          {thought ? (
            <button
              className="thought-sprout"
              title={thought}
              onClick={() => ideaField.current?.focus()}
            >
              <svg className="thought-star" viewBox="0 0 80 80" aria-hidden="true">
                <path fill="currentColor" d="M40 0Q42 37 78 40Q42 43 40 80Q38 43 2 40Q38 37 40 0" />
              </svg>
              <span>{thought}</span>
            </button>
          ) : !personal ? (
            <button
              className="thought-core"
              aria-label={active ? 'Сменить ракурс' : 'Открыть пример'}
              onClick={() => { study.record(path.current); setLens((lens + 1) % perspectives.length); }}
            />
          ) : null}
          {!personal &&
            fragments.map(({ name, x, y, color }, i) => (
              <button
                key={name}
                className="thought-point"
                data-topic={name}
                data-muted={i === muted}
                aria-label={name}
                aria-pressed={indices.includes(i)}
                draggable
                onDragStart={(e) =>
                  e.dataTransfer.setData('application/x-mindmapix-point', String(i))
                }
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('application/x-mindmapix-point')) {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                onDrop={(e) => {
                  const value = e.dataTransfer.getData('application/x-mindmapix-point');
                  if (!/^[012]$/.test(value)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const origin = Number(value);
                  if (origin !== i) {
                    study.record(path.current);
                    setSelected(origin);
                    setOthers([i]);
                  }
                }}
                style={{ left: x + '%', top: y + '%', color }}
                onClick={() => choose(i)}
              >
                <span>{name}</span>
              </button>
            ))}
        </div>}
      </div>
      <footer className="thought-footer" hidden={field}>
        {welcome && landing ? (
          <FirstGuide
            study={study.panel}
            opened={() => study.note('guide')}
            formulate={() => {
              study.note('help');
              setHelp(true);
              helpButton.current?.focus();
            }}
            example={() => choose(0)}
            practice={() => begin(0)}
            lessons={openLessons}
          />
        ) : recent ? (
          <button className="thought-recent" onClick={() => openMap(recent.id)}>
            <span>
              <small>{t('Продолжить ')}<MapStorage map={recent} /></small>
              {recent.activeFocusLabel || recent.intentionLabel || recent.title}
            </span>
            <ArrowRight />
          </button>
        ) : (
          <span />
        )}
        {welcome && landing && !field && (
            <div className="first-help" onKeyDown={e => {
              if (e.key === 'Escape' && help) {
                e.stopPropagation();
                setHelp(false);
                helpButton.current?.focus();
              }
            }} onMouseDown={e => { if (help && (e.target as Element).closest("button")) e.preventDefault(); }} onBlur={e => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setHelp(false);
            }}>
              <button ref={helpButton} aria-expanded={help} onClick={() => {
                if (!help) study.note('help');
                setHelp(!help);
              }}>
                {prompt ? t('Выбрать другой вопрос') : t('Не знаете, с чего начать?')}<ChevronDown />
              </button>
              {help && <div className="first-options">
                <p>{t('Что вам сейчас ближе?')}</p>
                {prompts.map(item => (
                  <button key={item[0]} onClick={() => {
                    study.note('prompt');
                    setPrompt(item);
                    setHelp(false);
                    focusThought();
                  }}>{t(item[0])}</button>
                ))}
                <div>
                  <button onClick={openLessons}>
                    {t('Покажите, как это работает')}<ArrowRight />
                  </button>
                  <button onClick={() => library('guides')}><LayoutGrid />{t('Шаблоны')}</button>
                </div>
              </div>}
            </div>
        )}
        {!welcome && study.panel}
        {controls.map(
          (c) =>
            c.renderHome && (
              <React.Fragment key={c.id}>{c.renderHome({ shorePhase })}</React.Fragment>
            ),
        )}
      </footer>
    </section>
  );
}
