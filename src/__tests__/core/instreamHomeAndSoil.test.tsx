import { setLanguage } from '../../core/model/interfaceLanguage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuickSeedDropOverlay } from '../../components/common/QuickSeedDropOverlay';
import {
  DashboardView,
  type DashboardOpenMapOptions,
} from '../../components/dashboard/DashboardView';
import { AppSettingsModal } from '../../components/settings/AppSettingsModal';
import { createChildNode, createEmptyMapDocument } from '../../core/model/document';
import { sproutProjectedMap } from '../../core/model/horizon';
import {
  createSoilSeed,
  extractMapValenceHooks,
  graftSoilSeedIntoDocument,
  isSystemOneAllowedForValencePolicy,
  matchSoilSeedsToHooks,
  parseEmergenceMouthInput,
} from '../../core/model/soilAndValences';
import { createSubmapFromNode } from '../../core/model/submap';
import type { HorizonPossibility } from '../../core/model/types';
import {
  DEFAULT_NEUTRAL_UI_LEXICON,
  FUNCTIONAL_PRAGMATIC_UI_LEXICON,
  ONTOLOGICAL_GARDEN_UI_LEXICON,
  UI_LEXICON_ONTOLOGY_CATALOG,
  validateLexiconTemplatePlaceholders,
} from '../../core/model/uiLexicon';
import {
  pluginRegistryStore,
  registerPlugin,
  setPluginEnabled,
} from '../../core/plugins/registry';
import type { MindMapixPlugin } from '../../core/plugins/types';
import {
  exportAdminLexiconDiffJson,
  exportAdminTypeScriptSnippet,
  resetAdminTuningState,
} from '../../core/store/adminTuningStore';
import {
  resetAppSettings,
  updateAppSettings,
} from '../../core/store/appSettingsStore';
import {
  onboardingStore,
  enterGuideCanvas,
  dismissActiveOnboardingTrack,
  resetAllOnboardingProgress,
} from '../../core/store/onboardingStore';
import {
  buildWorkspaceBackupArchive,
  restoreWorkspaceBackupToRepository,
} from '../../io/omx/workspaceBackupCodec';
import { prepareWorkspaceBackup } from '../../io/omx/workspaceBackupCodec';
import { mapRepository } from '../../io/storage/mapRepository';
import { BUILTIN_PLUGINS, registerBuiltinPlugins } from '../../plugins';

function setNativeControlValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string,
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, nextValue);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('InStream Home Sanctuary, Emergence Mouth, Soil & Open Valences (Wave IV)', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(async () => {
    registerBuiltinPlugins();
    for (const p of BUILTIN_PLUGINS) {
      setPluginEnabled(p.id, true);
    }
    resetAppSettings();
    resetAdminTuningState();
    resetAllOnboardingProgress();

    const existing = await mapRepository.listSummaries();
    for (const s of existing) {
      await mapRepository.deleteMap(s.id);
    }
    await mapRepository.clearSoilSeeds();
    window.localStorage.removeItem('mindmapix-library-layout-v1');
    window.localStorage.removeItem('mindmapix-active-workspace-v1');

    container = document.createElement('div');
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    resetAppSettings();
    resetAdminTuningState();
    resetAllOnboardingProgress();
    await mapRepository.clearSoilSeeds();
    for (const p of BUILTIN_PLUGINS) {
      setPluginEnabled(p.id, true);
    }
  });

  it('создаёт пространство из галактики и возвращается ко всем картам', async () => {
    await mapRepository.saveMap(createEmptyMapDocument('Существующая карта'), {});
    const client = new QueryClient();
    try {
      await act(async () => {
        root.render(<QueryClientProvider client={client}><DashboardView onOpenMap={vi.fn()} /></QueryClientProvider>);
      });
      await vi.waitFor(() => expect(container.querySelector('.uni-expand')).not.toBeNull());
      await act(async () => container.querySelector<HTMLButtonElement>('.uni-expand')!.click());
      await act(async () => container.querySelector<HTMLButtonElement>('.sky-spaces .sky-spaces-add')!.click());
      const name = container.querySelector<HTMLInputElement>('.sky-create input')!;
      await act(async () => { setNativeControlValue(name, 'Личный сад'); });
      await act(async () => container.querySelector<HTMLButtonElement>('.sky-create [type=submit]')!.click());
      const skyPicker = () => container.querySelector<HTMLElement>('.sky-spaces .space-picker')!;
      await vi.waitFor(() => expect(skyPicker().querySelector('.space-picker-label')?.textContent).toBe('Личный сад'));
      expect(container.querySelectorAll('[data-map-star]')).toHaveLength(0);
      await act(async () => container.querySelector<HTMLButtonElement>('.universe header button')!.click());
      expect(container.querySelector('.entry-scenes, .first-question, .first-guide-toggle')).toBeNull();
      const homePicker = () => container.querySelector<HTMLElement>('.thought-header .thought-workspace')!;
      expect(homePicker().querySelector('.space-picker-label')?.textContent).toBe('Личный сад');
      expect(homePicker().querySelector('select')).toBeNull();
      const draft = container.querySelector<HTMLTextAreaElement>('[data-testid="emergence-mouth-input"]')!;
      await act(async () => { setNativeControlValue(draft, 'Черновик мысли'); });
      const homeGarden = homePicker().dataset.spaceValue!;
      const chooseFrom = async (rootEl: () => HTMLElement, id: string) => {
        await act(async () => rootEl().querySelector<HTMLButtonElement>('.space-picker-trigger')!.click());
        const option = rootEl().querySelector<HTMLButtonElement>(`[role="option"][data-space-id="${id}"]`)!;
        await act(async () => option.click());
      };
      // Открываем меню на Home, проверяем счётчики и закрытие по Escape с возвратом фокуса на триггер
      const homeTrigger = homePicker().querySelector<HTMLButtonElement>('.space-picker-trigger')!;
      await act(async () => homeTrigger.click());
      expect(homePicker().querySelector('[data-space-id="all"] .space-menu-count')?.textContent).toBe('1');
      expect(homePicker().querySelector(`[data-space-id="${homeGarden}"] .space-menu-count`)?.textContent).toBe('0');
      expect(homePicker().querySelector('.space-menu-create')).not.toBeNull();
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(homePicker().querySelector('.space-menu')).toBeNull();
      expect(document.activeElement).toBe(homeTrigger);
      await chooseFrom(homePicker, 'all');
      expect(container.querySelectorAll('[data-map-star]')).toHaveLength(1);
      await chooseFrom(homePicker, homeGarden);
      expect(draft.value).toBe('Черновик мысли');
      expect(document.activeElement).toBe(draft);
      expect(container.querySelector('.thought-intro h1')?.textContent).toContain('О чём вы');
      expect(container.querySelector('.uni-mini')).not.toBeNull();
      expect(container.querySelectorAll('[data-map-star]')).toHaveLength(0);
      await act(async () => container.querySelector<HTMLButtonElement>('.uni-expand')!.click());
      expect(skyPicker().querySelector('.space-picker-label')?.textContent).toBe('Личный сад');
      const garden = skyPicker().dataset.spaceValue!;
      const switchTo = async (id: string) => chooseFrom(skyPicker, id);
      await act(async () => container.querySelector<HTMLButtonElement>('.universe header button')!.click());
      await act(async () => container.querySelector<HTMLButtonElement>('.home-universe')!.click());
      expect(skyPicker().dataset.spaceValue).toBe('all');
      const star = () => container.querySelector<HTMLButtonElement>('[data-map-star]')!;
      const original = star().dataset.mapStar;
      const toggleGarden = async () => {
        await act(async () => star().click());
        await act(async () => Array.from(container.querySelectorAll<HTMLButtonElement>('.uni-buttons button'))
          .find(button => button.getAttribute('aria-label') === 'Показать в…')!.click());
        const label = Array.from(container.querySelectorAll<HTMLLabelElement>('.map-spaces label'))
          .find(item => item.textContent === 'Личный сад')!;
        await act(async () => label.querySelector('input')!.click());
        await act(async () => container.querySelector<HTMLButtonElement>('.map-spaces .btn-primary')!.click());
      };
      await toggleGarden();
      await vi.waitFor(() => expect(container.querySelector('.map-spaces')).toBeNull());
      expect(container.querySelectorAll('[data-map-star]')).toHaveLength(1);
      expect((await prepareWorkspaceBackup({ workspaceId: garden })).maps.map(m => m.document.id)).toEqual([original]);
      await switchTo(garden);
      await vi.waitFor(() => expect(star()?.dataset.mapStar).toBe(original));
      await toggleGarden();
      await vi.waitFor(() => expect(star()).toBeNull());
      await switchTo('all');
      expect(star().dataset.mapStar).toBe(original);
      expect(await mapRepository.listSummaries()).toHaveLength(1);
    } finally {
      client.clear();
      const created = (await mapRepository.listWorkspaces()).find(ws => ws.name === 'Личный сад');
      if (created) await mapRepository.deleteWorkspace(created.id);
    }
  });

  it('переключает язык Home без потери черновика', async () => {
    const client = new QueryClient();
    const key = 'mindmapix:ui-language';
    const previous = localStorage.getItem(key);
    try {
      await act(async () => {
        root.render(<QueryClientProvider client={client}><DashboardView onOpenMap={vi.fn()} /></QueryClientProvider>);
      });
      await vi.waitFor(() => expect(container.querySelector('.home-language-trigger')).not.toBeNull());
      const input = container.querySelector<HTMLTextAreaElement>('[data-testid="emergence-mouth-input"]')!;
      const choose = async (value: string) => {
        await act(async () => container.querySelector<HTMLButtonElement>('.home-language-trigger')!.click());
        await act(async () => container.querySelector<HTMLButtonElement>(`.home-language [role="option"][data-lang-id="${value}"]`)!.click());
      };
      await choose('en');
      await vi.waitFor(() => {
        expect(container.textContent).toContain('Map view');
        expect(container.textContent).toContain('Guide');
      });
      await act(async () => { setNativeControlValue(input, 'Мой текст'); });
      await choose('zh-CN');
      expect(input.value).toBe('Мой текст');
      expect(document.documentElement.lang).toBe('zh-CN');
      expect(localStorage.getItem(key)).toBe('zh-CN');
      await vi.waitFor(() => expect(document.activeElement).toBe(input));
    } finally {
      await act(async () => { setLanguage(previous ?? 'ru'); });
      if (previous === null) localStorage.removeItem(key);
      client.clear();
    }
  });

  it.each(['A', 'B', 'C'])('сразу фокусирует ввод мысли на Home %s', async variant => {
    const key = 'mindmapix:entry-variant:1';
    const previous = localStorage.getItem(key);
    const client = new QueryClient();
    try {
      localStorage.setItem(key, variant);
      await act(async () => {
        root.render(<QueryClientProvider client={client}><DashboardView onOpenMap={vi.fn()} /></QueryClientProvider>);
      });
      await vi.waitFor(() => {
        expect(container.querySelector('.first-question')?.getAttribute('data-variant')).toBe(variant);
        expect(document.activeElement).toBe(container.querySelector('[data-testid="emergence-mouth-input"]'));
      });
    } finally {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
      client.clear();
    }
  });

  it('запускает гид только внутри первой карты и учитывает уже введённую тему', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const open = vi.fn();
    await act(async () => {
      root.render(<QueryClientProvider client={client}><DashboardView onOpenMap={open} /></QueryClientProvider>);
    });
    await act(async () => { await new Promise(r => setTimeout(r, 40)); });
    expect(container.querySelector('.entry-guide')).toBeNull();
    expect(container.querySelector('.thought-version')?.textContent).toBe(
      'v' + (await import('../../../package.json')).version,
    );
    expect(onboardingStore.state.activeTrackId).toBeNull();
    const input = container.querySelector<HTMLTextAreaElement>('.entry-composer textarea')!;
    await act(async () => { setNativeControlValue(input, 'Моё путешествие'); });
    await act(async () => {
      const enter = (options: KeyboardEventInit = {}) => input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...options }),
      );
      expect(enter({ isComposing: true })).toBe(true);
      expect(enter({ shiftKey: true })).toBe(true);
      expect(enter()).toBe(false);
      enter({ repeat: true });
      await new Promise(r => setTimeout(r, 40));
    });
    expect(open).toHaveBeenCalledTimes(1);
    expect(await mapRepository.listSoilSeeds()).toHaveLength(0);
    expect(onboardingStore.state.activeTrackId).toBeNull();
    const bundle = await mapRepository.loadMapWithAssets(open.mock.calls[0][0]);
    enterGuideCanvas(bundle!.document);
    expect(onboardingStore.state.activeTrackId).toBe('core-basics-60s');
    expect(onboardingStore.state.completedStepIdsByTrack['core-basics-60s']).toEqual(['rename-center']);
    dismissActiveOnboardingTrack();
    enterGuideCanvas(bundle!.document);
    expect(onboardingStore.state.activeTrackId).toBeNull();
    expect(await mapRepository.listSummaries()).toHaveLength(1);
  });

  it('после сохранения одной записи Enter в пустом поле открывает новую карту', async () => {
    const open = vi.fn();
    const client = new QueryClient();
    await act(async () => {
      root.render(<QueryClientProvider client={client}><DashboardView onOpenMap={open} /></QueryClientProvider>);
    });
    await act(async () => { await new Promise(r => setTimeout(r, 40)); });
    const input = () => container.querySelector<HTMLTextAreaElement>('[data-testid="emergence-mouth-input"]')!;
    await act(async () => { setNativeControlValue(input(), 'Сохранённая запись'); });
    const enter = async (altKey: boolean) => {
      await act(async () => {
        input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey, bubbles: true }));
        await new Promise(r => setTimeout(r, 40));
      });
    };
    await enter(true);
    expect(input().value).toBe('');
    expect(open).not.toHaveBeenCalled();
    await enter(false);
    expect(open).toHaveBeenCalledTimes(1);
    expect(await mapRepository.listSummaries()).toHaveLength(1);
    expect((await mapRepository.listSoilSeeds()).map(note => note.text)).toEqual(['Сохранённая запись']);
  });

  it('после переноса сразу показывает гальку в точке отпускания', async () => {
    const seed = createSoilSeed({ text: 'Берег' });
    await mapRepository.saveSoilSeed(seed);
    const client = new QueryClient();
    await act(async () => {
      root.render(<QueryClientProvider client={client}><DashboardView onOpenMap={vi.fn()} /></QueryClientProvider>);
    });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
    await act(async () => {
      container.querySelector('.note-shore button')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }),
      );
    });
    const pebble = container.querySelector<HTMLButtonElement>('.note-pebble')!;
    pebble.setPointerCapture = vi.fn();
    pebble.closest('.thought-intro')!.getBoundingClientRect = () => new DOMRect(0, 0, 900, 500);
    pebble.getBoundingClientRect = () => new DOMRect(344, 188, 212, 124);
    const left = vi.fn(), top = vi.fn(), arrival = vi.fn(), background = vi.fn();
    Object.defineProperty(pebble, 'getAnimations', {value: () => [
      { transitionProperty: 'left', finish: left },
      { transitionProperty: 'top', finish: top },
      { animationName: 'note-arrive', finish: arrival },
      { transitionProperty: 'background', finish: background },
    ]});
    const pointer = async (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
      Object.assign(event, { pointerId: 1, isPrimary: true });
      await act(async () => { pebble.dispatchEvent(event); });
    };
    await pointer('pointerdown', 450, 250);
    await pointer('pointermove', 620, 320);
    expect(container.querySelector('.lifted-pebble')).not.toBeNull();
    await pointer('pointerup', 620, 320);
    expect(container.querySelector('.lifted-pebble')).toBeNull();
    expect(pebble.style.left).toBe('620px');
    expect(pebble.style.top).toBe('320px');
    for (const finish of [left, top, arrival]) expect(finish).toHaveBeenCalledTimes(1);
    expect(background).not.toHaveBeenCalled();
    await act(async () => { root.render(null); });
    client.clear();
  });

  it('принимает гальку в корзину только при отпускании внутри горизонта', async () => {
    const seed = createSoilSeed({ text: 'Море' });
    await mapRepository.saveSoilSeed(seed);
    const client = new QueryClient();
    await act(async () => {
      root.render(<QueryClientProvider client={client}><DashboardView onOpenMap={vi.fn()} /></QueryClientProvider>);
    });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
    const pebble = container.querySelector<HTMLButtonElement>('.note-shore button')!;
    pebble.setPointerCapture = vi.fn();
    const core = container.querySelector<HTMLElement>('.note-horizon i')!;
    core.getBoundingClientRect = () => new DOMRect(484, 484, 32, 32);
    Object.defineProperty(core, 'offsetWidth', {value:32});
    const pointer = async (type: string, x: number) => {
      const event = new MouseEvent(type, {bubbles:true, clientX:x, clientY:500});
      Object.assign(event, {pointerId:1, isPrimary:true});
      await act(async () => { pebble.dispatchEvent(event); });
    };
    const state = async () => (await mapRepository.listSoilSeeds()).find(n => n.id === seed.id)?.state;
    await pointer('pointerdown', 200);
    await pointer('pointermove', 500);
    expect(container.querySelector('.note-horizon')?.getAttribute('data-over')).toBe('true');
    expect(await state()).toBe('active');
    await pointer('pointermove', 471);
    expect(container.querySelector('.note-horizon')?.getAttribute('data-over')).toBe('false');
    await pointer('pointercancel', 500);
    expect(await state()).toBe('active');
    await pointer('pointerdown', 200);
    await pointer('pointermove', 500);
    await pointer('pointerup', 500);
    expect(await state()).toBe('composted');
    await act(async () => { root.render(null); });
    client.clear();
  });

  it('превращает последнюю редакцию одной гальки в центр карты и сохраняет связь', async () => {
    const seed = createSoilSeed({ text: 'Берег' });
    await mapRepository.saveSoilSeed(seed);
    const open = vi.fn();
    const client = new QueryClient();
    await act(async () => {
      root.render(<QueryClientProvider client={client}><DashboardView onOpenMap={open} /></QueryClientProvider>);
    });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    await act(async () => container.querySelector<HTMLButtonElement>('.note-shore button')!.click());
    const input = container.querySelector<HTMLTextAreaElement>('.pebble-edit textarea')!;
    const button = container.querySelector<HTMLButtonElement>('[aria-label="Сделать картой"]')!;
    expect(input.readOnly).toBe(true);
    expect(container.querySelectorAll('.pebble-edit button')).toHaveLength(1);
    await act(async () => { input.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(input.readOnly).toBe(false);
    await act(async () => { setNativeControlValue(input, ' '); });
    expect(button.disabled).toBe(true);
    await act(async () => { setNativeControlValue(input, 'Берег памяти'); });
    await act(async () => {
      button.click();
      await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    });
    const saved = (await mapRepository.loadMapWithAssets(open.mock.calls[0][0]))!.document;
    expect(saved.nodes[saved.rootIds[0]].text).toBe('Берег памяти');
    expect((await mapRepository.listSoilSeeds()).find(n => n.id === seed.id)).toMatchObject({
      text: 'Берег памяти', state: 'grafted', graftedToMapId: saved.id, graftedNodeId: saved.rootIds[0],
    });
    expect(container.querySelector('.pebble-edit')).toBeNull();
    await act(async () => root.render(null));
    client.clear();
  });

  it('возвращает прежнюю заметку на поле, сохраняет правку и восстанавливает из корзины', async () => {
    const seed = createSoilSeed({ text: 'Чайки' });
    await mapRepository.saveSoilSeed(seed);
    await mapRepository.saveSoilSeed(createSoilSeed({ text: 'Чужая', workspaceId: 'other' }));
    const client = new QueryClient();
    const render = async () => {
      await act(async () => {
        root.render(<QueryClientProvider client={client}><DashboardView onOpenMap={vi.fn()} /></QueryClientProvider>);
      });
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
    };
    const press = async (selector: string) => {
      await act(async () => { container.querySelector<HTMLButtonElement>(selector)!.click(); });
    };
    await render();
    expect(container.querySelector('.entry-scenes')).toBeNull();
    expect(container.querySelector('.return-seed')).not.toBeNull();
    expect(document.activeElement).toBe(container.querySelector('[data-testid="emergence-mouth-input"]'));
    expect(container.querySelector('.field-horizon .note-horizon')).not.toBeNull();
    expect(container.querySelector('.note-shore')?.textContent).toContain('Чайки');
    expect(container.querySelector('.note-shore')?.textContent).not.toContain('Чужая');
    expect(container.querySelector('.note-pebble')).toBeNull();
    const key = async (selector: string, key: string) => {
      await act(async () => {
        container.querySelector(selector)!.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles:true, cancelable:true}));
      });
    };
    await press('.note-shore button');
    expect(container.querySelector('dialog.note-editor')).toBeNull();
    expect(container.querySelector('.pebble-edit textarea')).not.toBeNull();
    await key('.pebble-edit textarea', 'Escape');
    await key('.note-shore button', ' ');
    await press('.note-pebble');
    const editor = container.querySelector<HTMLTextAreaElement>('.pebble-edit textarea')!;
    expect(editor.readOnly).toBe(true);
    await key('.pebble-edit textarea', 'F2');
    expect(editor.readOnly).toBe(false);
    await act(async () => { setNativeControlValue(editor, 'Чайки над водой'); });
    await act(async () => { editor.blur(); });
    expect(container.querySelector('.note-pebble')?.textContent).toBe('Чайки над водой');
    await key('.note-pebble', ' ');
    expect(container.querySelector('.note-shore button')?.textContent).toBe('Чайки над водой');
    await key('.note-shore button', 'Delete');
    expect(container.querySelector('.note-pebble')).toBeNull();
    expect((await mapRepository.listSoilSeeds()).find(n => n.id === seed.id)?.state).toBe('composted');
    await act(async () => { root.render(null); });
    client.clear();
    await render();
    expect(container.querySelector('.note-shore')).toBeNull();
    expect(container.querySelector('.entry-scenes')).not.toBeNull();
    await press('.note-horizon');
    await press('.note-restore button');
    expect(container.querySelector('.note-shore')?.textContent).toContain('Чайки над водой');
    expect((await mapRepository.listSoilSeeds()).find(n => n.id === seed.id)?.state).toBe('active');
  });

  it('даёт исследовать разные ракурсы без сохранения и возвращает к своему черновику', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const open = vi.fn();
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <DashboardView onOpenMap={open} />
        </QueryClientProvider>,
      );
    });
    await vi.waitFor(() => expect(container.querySelector('.first-question')).not.toBeNull());
    const portal = container.querySelector('.thought-portal')!;
    const surface = portal.closest('.dashboard-main');
    expect(surface?.getAttribute('data-theme')).toBe('dark');
    expect(surface?.querySelector('.thought-library')).toBeTruthy();
    expect(container.querySelector('.dash-starter-shelf')).toBeNull();
    expect(container.querySelector('.dash-welcome-strip')).toBeNull();
    const input = portal.querySelector('textarea')!;
    const press = async (label: string) => {
      const button = Array.from(portal.querySelectorAll('button')).find(
        b => (b.getAttribute('aria-label') ?? b.textContent) === label,
      );
      expect(button).toBeDefined();
      await act(async () => { button!.click(); });
    };
    expect(portal.querySelector('.entry-scenes, .uni-expand, [aria-label="Мои записи"], [aria-label="Настройки"], [aria-label="Поиск по картам"]')).toBeNull();
    expect(portal.querySelector('.thought-footer .first-help')).not.toBeNull();
    const toggle = portal.querySelector<HTMLButtonElement>('.thought-surface')!;
    await act(async () => { input.blur(); toggle.click(); });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(portal.querySelector<HTMLElement>('.emergence-surfaces-row')!.hidden).toBe(false);
    await act(async () => { portal.querySelector<HTMLButtonElement>('[data-testid="emergence-surface-speed"]')!.click(); });
    expect(toggle.textContent).toContain('Капсулы');
    expect(document.activeElement).toBe(input);
    await act(async () => { setNativeControlValue(input, 'Черновик'); });
    await press('Не знаете, с чего начать?');
    await press('Найти решение');
    expect(portal.querySelector('h1')?.textContent).toContain('Какую задачу');
    expect(input.value).toBe('Черновик');
    await act(async () => { setNativeControlValue(input, ''); });
    await press('Выбрать другой вопрос');
    await press('Покажите, как это работает');
    expect(portal.querySelectorAll('.entry-scene')).toHaveLength(3);
    await press('Просто начать');
    const seed = () => portal.querySelector<HTMLInputElement>('.seed-center input')!;
    await act(async () => { setNativeControlValue(seed(), 'Мой черновик'); });
    await press('Ветка');
    expect(portal.querySelector('.seed-child input')).toBeTruthy();
    await press('К началу');
    await press('Просто начать');
    expect(seed().value).toBe('Мой черновик');
    await press('К началу');
    await press('Увидеть новое');
    expect(portal.querySelector('.trust-space')?.textContent).toContain('Предсказуемость');
    await press('К началу');
    expect(localStorage.getItem('mindmapix:entry-study:1')).toBeNull();
    await act(async () => { setNativeControlValue(input, 'Свой вопрос'); });
    expect(input.value).toBe('Свой вопрос');
    expect(portal.querySelector('.entry-scenes')).not.toBeNull();
    expect(portal.querySelector('.note-pebble')).toBeNull();
    await press('Разобраться');
    await press('Море');
    expect(portal.querySelector('.thought-star, .thought-links')).toBeNull();
    expect(portal.querySelector('h2')?.textContent).toContain('Волны');
    await press('Связать с темой «Музыка»');
    const arrows = () => portal.querySelectorAll('.thought-links path[marker-mid]');
    expect(arrows()).toHaveLength(1);
    expect(portal.querySelector('.thought-point[data-muted="true"]')?.textContent).toBe('Город');
    expect(portal.querySelector('.thought-choices')?.textContent).not.toContain('Музыка');
    await press('Связать с темой «Город»');
    expect(arrows()).toHaveLength(2);
    expect(arrows()[0].getAttribute('d')?.split('Q')[0]).toBe(arrows()[1].getAttribute('d')?.split('Q')[0]);
    await press('Убрать связь с темой «Город»');
    await press('Убрать связь с темой «Музыка»');
    expect(arrows()).toHaveLength(0);
    expect(portal.querySelector('.thought-point[data-muted="true"]')).toBeNull();
    await press('А что, если…');
    expect(portal.querySelector('h2')?.textContent).toContain('партитуру');
    await press('Пауза');
    expect(portal.querySelector('h2')?.textContent).toContain('замирает');
    await press('К началу');
    expect(input.value).toBe('Свой вопрос');
    await press('Просто исследовать');
    await press('Город');
    await press('Продолжить своими словами');
    expect(input.value).toBe('Свой вопрос\nПерекрёсток замирает на красный.');
    expect(open).not.toHaveBeenCalled();
    expect(await mapRepository.listSummaries()).toHaveLength(0);
    expect(await mapRepository.listSoilSeeds()).toHaveLength(0);
  });

  it('переносит ассоциацию, её источники и выбранный ракурс на карту', async () => {
    const client = new QueryClient();
    const open = vi.fn();
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <DashboardView onOpenMap={open} />
        </QueryClientProvider>,
      );
    });
    await vi.waitFor(() => expect(container.querySelector('.first-question')).not.toBeNull());
    const portal = container.querySelector('.thought-portal')!;
    for (const label of ['Не знаете, с чего начать?', 'Покажите, как это работает', 'Разобраться', 'Море', 'Связать с темой «Музыка»', 'А что, если…']) {
      const button = Array.from(portal.querySelectorAll('button')).find(
        b => (b.getAttribute('aria-label') ?? b.textContent) === label,
      );
      await act(async () => button!.click());
    }
    const phrase = portal.querySelector('h2')!.textContent!;
    await act(async () => {
      setNativeControlValue(portal.querySelector<HTMLInputElement>('.thought-grow input')!, 'Музыка прилива');
    });
    const association = portal.querySelector<HTMLInputElement>('.thought-grow input')!;
    await act(async () => { setNativeControlValue(association, '  '); });
    expect(portal.querySelector('.thought-star, [data-incoming]')).toBeNull();
    expect(portal.querySelectorAll('[marker-mid]')).toHaveLength(1);
    await act(async () => { setNativeControlValue(association, 'Музыка прилива'); });
    expect(portal.querySelector('.thought-sprout')?.textContent).toBe('Музыка прилива');
    expect(portal.querySelectorAll('[data-incoming]')).toHaveLength(2);
    expect(portal.querySelectorAll('.thought-star')).toHaveLength(1);
    expect(await mapRepository.listSummaries()).toHaveLength(0);
    await act(async () => {
      portal.querySelector<HTMLButtonElement>('.thought-grow button')!.click();
      await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    });
    const saved = (await mapRepository.loadMapWithAssets(open.mock.calls[0][0]))!.document;
    const center = saved.nodes[saved.rootIds[0]];
    expect(saved.meta.title).toBe('Музыка прилива');
    expect(saved.settings.backgroundColor).toBe('#080e1c');
    expect(saved.settings.themeId).toBe('midnight-dark');
    expect(center.attachments.notesHtml).toContain(phrase);
    const sources = center.childrenIds.map(id => saved.nodes[id]);
    expect(sources.map(node => node.text)).toEqual(['Море', 'Музыка']);
    const detail = saved.nodes[sources[0].childrenIds[0]];
    expect(detail.text).toBe('Партитура прибоя');
    expect(detail.attachments.notesHtml).toContain('партитуру');
  });

  it('из пустого пространства возвращает ко всем картам и восстанавливает сортировку', async () => {
    const [workspace] = await mapRepository.listWorkspaces();
    const empty = { ...workspace!, id: 'empty-workspace', name: 'Работа' };
    await mapRepository.saveWorkspace(empty);
    try {
      const doc = createEmptyMapDocument('Карта дома');
      await mapRepository.saveMap(doc, {});
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
        root.render(
          <QueryClientProvider client={qc}>
            <DashboardView onOpenMap={() => {}} />
          </QueryClientProvider>,
        );
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
      });
      await act(async () => {
        container.querySelector<HTMLButtonElement>('button[title="Работа (0)"]')!.click();
      });
      const card = container.querySelector('.dashboard-empty-card')!;
      expect(card.textContent).toContain('«Работа»');
      expect(container.querySelector('.dash-sort-select')).toBeNull();
      const all = Array.from(card.querySelectorAll('button')).find(
        (btn) => btn.textContent === 'Все карты (1)',
      );
      await act(async () => { all!.click(); });
      expect(container.querySelector('.dashboard-empty-card')).toBeNull();
      expect(container.querySelector('.dash-sort-select')).not.toBeNull();
      expect(container.querySelector(`[data-map-card-id="${doc.id}"]`)).not.toBeNull();
    } finally {
      await mapRepository.deleteWorkspace(empty.id);
    }
  });

  it('разбирает ввод Устья зарождения: чистый холст, вопрос с Намерением и многострочный Поток', () => {
    const blank = parseEmergenceMouthInput('   ');
    expect(blank.isEmpty).toBe(true);
    expect(blank.mode).toBe('blank');

    const question = parseEmergenceMouthInput('Как устроен взаимообмен урожаем в кооперативе?');
    expect(question.isEmpty).toBe(false);
    expect(question.mode).toBe('topic');
    expect(question.title).toBe('Как устроен взаимообмен урожаем в кооперативе?');
    expect(question.intention).toBe('Как устроен взаимообмен урожаем в кооперативе?');

    const stream = parseEmergenceMouthInput(
      'Архитектура локального сада\n- Мгновенный старт без регистрации\n- Бэкап в zip вместе с почвой\n- Связь корнями между картами',
    );
    expect(stream.mode).toBe('stream');
    expect(stream.title).toBe('Архитектура локального сада');
    expect(stream.streamLines).toEqual([
      'Мгновенный старт без регистрации',
      'Бэкап в zip вместе с почвой',
      'Связь корнями между картами',
    ]);
  });

  it('находит валентности (+ Подкрепляет, ⚡ Проверка опоры, ✧ Мост), соблюдает air-gapped барьер и сшивает 🌱 Корни при прививке', async () => {
    expect(isSystemOneAllowedForValencePolicy('air-gapped', 'loopback')).toBe(false);
    expect(isSystemOneAllowedForValencePolicy('air-gapped', 'remote')).toBe(false);
    expect(isSystemOneAllowedForValencePolicy('local-only', 'loopback')).toBe(true);
    expect(isSystemOneAllowedForValencePolicy('local-only', 'remote')).toBe(false);

    const mapA = createEmptyMapDocument('Кооперативный сад');
    const rootA = mapA.rootIds[0]!;
    const qBranch = createChildNode({
      doc: mapA,
      parentId: rootA,
      kind: 'organic',
      text: 'Как организовать прозрачный взаимообмен урожаем без посредника?',
      x: 220,
      y: -80,
    });
    mapA.nodes[qBranch.id] = qBranch;
    mapA.nodes[rootA]!.childrenIds.push(qBranch.id);

    const assumBranch = createChildNode({
      doc: mapA,
      parentId: rootA,
      kind: 'organic',
      text: 'Соседи ведут табличный учёт взносов вручную каждые выходные',
      x: 230,
      y: 90,
    });
    assumBranch.pluginData = {
      ...(assumBranch.pluginData ?? {}),
      grounding: {
        status: 'assumption',
        sourceKind: 'manual-assumption',
        updatedAt: new Date().toISOString(),
      },
    };
    mapA.nodes[assumBranch.id] = assumBranch;
    mapA.nodes[rootA]!.childrenIds.push(assumBranch.id);

    const mapB = createEmptyMapDocument('Распределённый реестр');

    const hooks = extractMapValenceHooks(mapA);
    expect(hooks.some((h) => h.kind === 'question')).toBe(true);
    expect(hooks.some((h) => h.kind === 'assumption')).toBe(true);

    const supportSeed = createSoilSeed({
      text: 'Взаимный кредит позволяет вести прозрачный взаимообмен урожаем между участниками',
    });
    const counterSeed = createSoilSeed({
      text: 'Однако ручной табличный учёт взносов ломается уже на третьей неделе сезона',
    });
    const bridgeSeed = createSoilSeed({
      text: 'Локальные подписи сделок обеспечивают прозрачный взаимообмен урожаем',
      originMapId: mapB.id,
      originMapTitle: 'Распределённый реестр',
    });

    const matches = matchSoilSeedsToHooks([supportSeed, counterSeed, bridgeSeed], hooks);
    expect(matches.find((m) => m.seedId === supportSeed.id)?.reaction).toBe('supports');
    expect(matches.find((m) => m.seedId === counterSeed.id)?.reaction).toBe('counterexample');
    expect(matches.find((m) => m.seedId === bridgeSeed.id)?.reaction).toBe('bridge');

    // Прививаем межкартовый мост -> появляется свободный листок-семя + корневая связь 🌱 Корни к mapB
    const grafted = graftSoilSeedIntoDocument({
      doc: mapA,
      seed: bridgeSeed,
      targetNodeId: qBranch.id,
      reaction: 'bridge',
      sourceDocForRootBridge: mapB,
    });

    expect(grafted.graftedNode.parentId).toBeNull();
    expect(grafted.graftedNode.presentation).toBe('sticky-note');
    expect(grafted.graftedNode.projection?.anchorNodeId).toBe(qBranch.id);
    expect(grafted.addedRootOrigin?.sourceMapId).toBe(mapB.id);
    expect(grafted.document.meta.rootOrigins?.[0]?.sourceMapTitle).toBe('Распределённый реестр');
  });

  it('сохраняет семена Почвы в резервный архив .mindmapix.zip и атомарно ремапит originMapId при восстановлении', async () => {
    const map1 = createEmptyMapDocument('Пермакультура и биоценоз');
    await mapRepository.saveMap(map1, {});
    const seed = createSoilSeed({
      text: 'Микориза грибов переносит фосфор к молодым деревьям',
      originMapId: map1.id,
      originMapTitle: map1.meta.title,
    });
    await mapRepository.saveSoilSeed(seed);

    const archive = await buildWorkspaceBackupArchive({ workspaceId: 'all' });
    expect(archive.soilSeedCount).toBe(1);

    // Восстанавливаем поверх существующей базы (вызывает коллизию ID и ремаппинг map1.id -> новый ID)
    const restored = await restoreWorkspaceBackupToRepository(archive.bytes, 'copy');
    expect(restored.restoredMaps).toBe(1);
    expect(restored.restoredSoilSeeds).toBe(1);

    const allSeeds = await mapRepository.listSoilSeeds();
    expect(allSeeds.length).toBe(2);
    const importedSeed = allSeeds.find((s) => s.id !== seed.id)!;
    expect(importedSeed.text).toBe(seed.text);
    expect(importedSeed.originMapId).toBe(restored.firstMapId);
    expect(importedSeed.originMapId).not.toBe(map1.id);
  });

  it('не вызывает SystemOneContribution.embedTexts для карт с политикой приватности air-gapped при открытии Почвы', async () => {
    const embedSpy = vi.fn(async ({ texts }: { texts: string[] }) =>
      texts.map(() => [0.5, 0.5, 0.5]),
    );
    const testPluginId = 'test-sys1-embed-probe';
    const probePlugin: MindMapixPlugin = {
      id: testPluginId,
      name: 'System1 Probe',
      version: '0.1.0',
      license: 'Apache-2.0',
      description: 'Probe',
      systemOne: [
        {
          id: 'probe-sys1',
          label: 'Probe System 1',
          locality: 'loopback',
          isConfigured: () => true,
          embedTexts: embedSpy,
        },
      ],
    };
    registerPlugin(probePlugin);

    try {
      const privateMap = createEmptyMapDocument('Закрытый контур архитектуры');
      privateMap.settings.aiAccessPolicy = 'air-gapped';
      privateMap.meta.horizon = {
        intention: 'Как защитить ключи локального хранилища?',
        possibilities: [],
      };
      await mapRepository.saveMap(privateMap, {});
      await mapRepository.saveSoilSeed(
        createSoilSeed({ text: 'Аппаратные ключи изолируют локальное хранилище' }),
      );

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
        root.render(
          <QueryClientProvider client={qc}>
            <DashboardView onOpenMap={() => {}} />
          </QueryClientProvider>,
        );
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 40));
      });

      // На кнопке «Импульсы» нет числового бейджа долга, но горит тихая точка резонанса
      const soilTrigger = container.querySelector(
        '[data-testid="home-soil-trigger"]',
      ) as HTMLButtonElement;
      expect(soilTrigger.textContent?.trim()).toBe('Импульсы');
      expect(container.querySelector('[data-testid="home-soil-resonance-dot"]')).not.toBeNull();

      await act(async () => {
        soilTrigger.click();
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });

      expect(container.querySelector('[data-testid="soil-drawer-sheet"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="soil-resonance-section"]')).not.toBeNull();
      // Ни одного вызова embedTexts к карте с air-gapped!
      expect(embedSpy).not.toHaveBeenCalled();
    } finally {
      pluginRegistryStore.setState((s) => ({
        ...s,
        plugins: s.plugins.filter((p) => p.id !== testPluginId),
      }));
    }
  });

  it('поддерживает Устье зарождения (кинетическое затихание, сброс в Почву и засев карты в выбранной поверхности), карточку «В потоке», стек подкарт, Микоризу и режим Classic', async () => {
    // 1. Создаём живую экосистему: корневая карта + подкарта + проросший проект + пустая карта-заглушка
    const baseMap = createEmptyMapDocument('Теория кооперативных сетей');
    const baseRoot = baseMap.rootIds[0]!;
    const branch = createChildNode({
      doc: baseMap,
      parentId: baseRoot,
      kind: 'organic',
      text: 'Взаимное доверие и репутация?',
      x: 210,
      y: -60,
    });
    baseMap.nodes[branch.id] = branch;
    baseMap.nodes[baseRoot]!.childrenIds.push(branch.id);

    const possibility: HorizonPossibility = {
      id: 'poss-1',
      contextSurface: 'Садоводство',
      title: 'Обмен семенами и урожаем',
      sourceNodeIds: [branch.id],
      state: 'sprouted',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    baseMap.meta.horizon = {
      intention: 'Исследовать устойчивые сети без посредников',
      focusedPossibilityId: possibility.id,
      possibilities: [possibility],
    };

    const sprouted = sproutProjectedMap({
      sourceDoc: baseMap,
      possibility,
    });
    possibility.spawnedMapId = sprouted.document.id;
    possibility.spawnedMapTitle = sprouted.document.meta.title;

    const subBundle = createSubmapFromNode({
      sourceDoc: baseMap,
      nodeId: branch.id,
    });
    baseMap.nodes[branch.id]!.attachments.linkedMapId = subBundle.document.id;

    // Пустая карта из 1 узла, созданная последней — НЕ должна вытеснить содержательную карту из «В потоке»!
    const untouchedBlank = createEmptyMapDocument('Новая интеллект-карта');
    const t0 = Date.now();
    subBundle.document.meta.updatedAt = new Date(t0).toISOString();
    sprouted.document.meta.updatedAt = new Date(t0 + 100).toISOString();
    baseMap.meta.updatedAt = new Date(t0 + 200).toISOString();
    untouchedBlank.meta.updatedAt = new Date(t0 + 300).toISOString();

    await mapRepository.saveMap(subBundle.document, {});
    await mapRepository.saveMap(sprouted.document, {});
    await mapRepository.saveMap(baseMap, {});
    await mapRepository.saveMap(untouchedBlank, {});

    const openedCalls: Array<{ mapId: string; options?: DashboardOpenMapOptions }> = [];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <DashboardView
            onOpenMap={(mapId, options) => {
              openedCalls.push({ mapId, options });
            }}
          />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const shell = container.querySelector('.dashboard-shell') as HTMLDivElement;
    expect(shell.getAttribute('data-home-paradigm')).toBe('instream');
    expect(shell.getAttribute('data-home-kinetic')).toBe('calm');

    // 2. Карточка «В потоке» показывает содержательную карту (а не пустую заглушку из 1 узла!)
    const hero = container.querySelector('[data-testid="instream-continue-hero"]') as HTMLElement;
    expect(hero).not.toBeNull();
    expect(hero.textContent).toContain('Теория кооперативных сетей');
    expect(hero.textContent).toContain('Подкарты:');

    // Дочерняя подкарта свёрнута под родителя и не засоряет общую сетку .maps-grid
    const gridCardTitles = Array.from(container.querySelectorAll('.map-card-title')).map(
      (el) => el.textContent,
    );
    expect(gridCardTitles).toContain('Обмен семенами и урожаем');
    expect(gridCardTitles).not.toContain('Взаимное доверие и репутация?');

    // 3. Ввод текста в Устье зарождения включает кинетическое затихание верхних островов
    const mouthInput = container.querySelector(
      '[data-testid="emergence-mouth-input"]',
    ) as HTMLTextAreaElement;
    await act(async () => {
      mouthInput.focus();
      mouthInput.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
      setNativeControlValue(mouthInput, 'Как соединить компостирование с датчиками влажности?');
    });
    expect(shell.getAttribute('data-home-kinetic')).toBe('typing');

    // Сбрасываем мысль в Почву кнопкой «В Почву» — остаёмся на Home
    const dropSeedBtn = container.querySelector(
      '[data-testid="emergence-drop-seed-btn"]',
    ) as HTMLButtonElement;
    expect(dropSeedBtn).not.toBeNull();
    await act(async () => {
      dropSeedBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    const storedSeeds = await mapRepository.listSoilSeeds();
    expect(storedSeeds.length).toBe(1);
    expect(storedSeeds[0]!.text).toContain('датчиками влажности');
    expect(container.querySelector('.note-pebble')?.textContent).toBe(storedSeeds[0]!.text);
    expect(mouthInput.value).toBe('');
    expect(document.activeElement).toBe(mouthInput);
    expect(container.querySelector('.thought-intro[data-anchored]')).not.toBeNull();
    await act(async () => { setNativeControlValue(mouthInput, 'Ещё одна мысль'); });
    expect(container.querySelectorAll('.note-pebble')).toHaveLength(1);
    expect(container.querySelector('[data-testid="emergence-seed-whisper"]')).not.toBeNull();

    const mouth = container.querySelector('[data-testid="instream-emergence-mouth"]')!;
    for (const text of ['Вторая мысль', 'Третья мысль']) {
      expect(mouth.hasAttribute('data-expand-notes')).toBe(false);
      await act(async () => { setNativeControlValue(mouthInput, text); });
      await act(async () => {
        mouthInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey: true, bubbles: true }));
      });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    }
    expect(mouthInput.value).toBe('');
    expect(mouth.hasAttribute('data-expand-notes')).toBe(true);
    expect(mouth.querySelector('.emergence-create-btn')?.textContent).toContain('Раскрыть в карту');
    expect(await mapRepository.listSoilSeeds()).toHaveLength(3);

    // 4. Зарождаем новую карту с вопросом в поверхности «Капсулы» (`speed`)
    const speedChip = container.querySelector(
      '[data-testid="emergence-surface-speed"]',
    ) as HTMLButtonElement;
    await act(async () => {
      speedChip.click();
      setNativeControlValue(mouthInput, 'Почему гибкие капсулы ускоряют синтез архитектуры?');
    });
    const createBtn = container.querySelector(
      '[data-testid="emergence-create-map-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      createBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    expect(openedCalls.length).toBe(1);
    const createdLoaded = await mapRepository.loadMapWithAssets(openedCalls[0]!.mapId);
    expect(createdLoaded?.document.meta.title).toBe(
      'Почему гибкие капсулы ускоряют синтез архитектуры?',
    );
    expect(createdLoaded?.document.settings.viewMode).toBe('speed');
    const doc = createdLoaded!.document;
    expect(doc.nodes[doc.rootIds[0]].childrenIds.map(id => doc.nodes[id].text))
      .toEqual([storedSeeds[0]!.text, 'Вторая мысль', 'Третья мысль']);
    expect(createdLoaded?.document.meta.horizon?.intention).toBe(
      'Почему гибкие капсулы ускоряют синтез архитектуры?',
    );

    // 5. Запуск интерактивного трека «Руки помнят» из полки путеводителей при непустой библиотеке
    const guidesBtn = container.querySelector(
      '[data-testid="home-guides-trigger"]',
    ) as HTMLButtonElement;
    await act(async () => {
      guidesBtn.click();
    });
    const tracksTab = container.querySelector(
      '[data-testid="starter-tab-tracks"]',
    ) as HTMLButtonElement;
    await act(async () => {
      tracksTab.click();
    });
    const firstTrackCard = container.querySelector(
      '[data-onboarding-track-card]',
    ) as HTMLButtonElement;
    expect(firstTrackCard).not.toBeNull();
    await act(async () => {
      firstTrackCard.click();
    });
    expect(onboardingStore.state.activeTrackId).toBeTruthy();

    // 6. Переключение парадигмы в Classic возвращает классическую боковую панель
    await act(async () => {
      updateAppSettings({ headerUxParadigm: 'classic' });
    });
    expect(container.querySelector('.dashboard-sidebar')).not.toBeNull();
    expect(container.querySelector('.instream-home-rail')).toBeNull();
  });

  it('сбрасывает семя через глобальный оверлей ⌥⇧S (QuickSeedDropOverlay) с сохранением originMapId', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let closed = false;

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <QuickSeedDropOverlay
            open={true}
            onClose={() => {
              closed = true;
            }}
            originMapId="map-origin-42"
            originMapTitle="Исследование биоритмов"
          />
        </QueryClientProvider>,
      );
    });

    const input = container.querySelector(
      '[data-testid="quick-seed-drop-input"]',
    ) as HTMLInputElement;
    expect(input).not.toBeNull();

    await act(async () => {
      setNativeControlValue(input, 'Связать утренний цикл с режимом Альфа-луча');
    });

    const submit = container.querySelector(
      '[data-testid="quick-seed-drop-submit"]',
    ) as HTMLButtonElement;
    await act(async () => {
      submit.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(closed).toBe(true);
    const seeds = await mapRepository.listSoilSeeds();
    expect(seeds).toHaveLength(1);
    expect(seeds[0]!.originMapId).toBe('map-origin-42');
    expect(seeds[0]!.originMapTitle).toBe('Исследование биоритмов');
  });

  it('выполняет полный UI-цикл прививки межкартового семени из SoilDrawerSheet со сшивкой 🌱 Корней и навигацией к привитому листку', async () => {
    const mapTarget = createEmptyMapDocument('Автономная теплица');
    const rootId = mapTarget.rootIds[0]!;
    const qNode = createChildNode({
      doc: mapTarget,
      parentId: rootId,
      kind: 'organic',
      text: 'Как удерживать ночное тепло грядок без сетевого электричества?',
      x: 240,
      y: -50,
    });
    mapTarget.nodes[qNode.id] = qNode;
    mapTarget.nodes[rootId]!.childrenIds.push(qNode.id);

    const mapSource = createEmptyMapDocument('Солнечная теплофизика');
    await mapRepository.saveMap(mapSource, {});
    await mapRepository.saveMap(mapTarget, {});

    const bridgeSeed = createSoilSeed({
      text: 'Каменный аккумулятор удерживает ночное тепло грядок за счёт фазовой инерции',
      originMapId: mapSource.id,
      originMapTitle: 'Солнечная теплофизика',
    });
    await mapRepository.saveSoilSeed(bridgeSeed);

    const openedCalls: Array<{ mapId: string; options?: DashboardOpenMapOptions }> = [];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <DashboardView
            onOpenMap={(mapId, options) => {
              openedCalls.push({ mapId, options });
            }}
          />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    const soilTrigger = container.querySelector(
      '[data-testid="home-soil-trigger"]',
    ) as HTMLButtonElement;
    await act(async () => {
      soilTrigger.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const graftBtn = container.querySelector(
      `[data-testid="soil-graft-match-${bridgeSeed.id}"]`,
    ) as HTMLButtonElement;
    expect(graftBtn).not.toBeNull();
    expect(graftBtn.textContent).toContain('Встроить и связать с источником');

    await act(async () => {
      graftBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    expect(openedCalls).toHaveLength(1);
    expect(openedCalls[0]!.mapId).toBe(mapTarget.id);
    expect(openedCalls[0]!.options?.focusNodeId).toBeTruthy();

    const reloadedTarget = await mapRepository.loadMapWithAssets(mapTarget.id);
    const graftedNode = reloadedTarget!.document.nodes[openedCalls[0]!.options!.focusNodeId!];
    expect(graftedNode).toBeDefined();
    expect(graftedNode!.presentation).toBe('sticky-note');
    expect(graftedNode!.projection?.anchorNodeId).toBe(qNode.id);
    expect(reloadedTarget!.document.meta.rootOrigins?.[0]?.sourceMapId).toBe(mapSource.id);

    const updatedSeeds = await mapRepository.listSoilSeeds();
    expect(updatedSeeds[0]!.state).toBe('grafted');
    expect(updatedSeeds[0]!.graftedToMapId).toBe(mapTarget.id);
  });

  it('рендерит интерактивное SVG-полотно «Микориза» с мембранами территорий, кривыми связей, hover-инспектором и переходом в карту', async () => {
    const map1 = createEmptyMapDocument('Базовая модель оптики');
    const poss: HorizonPossibility = {
      id: 'p-10',
      contextSurface: 'Образование',
      title: 'Школьный практикум оптики',
      sourceNodeIds: map1.rootIds,
      state: 'sprouted',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    map1.meta.horizon = {
      focusedPossibilityId: poss.id,
      possibilities: [poss],
    };
    const sprouted = sproutProjectedMap({ sourceDoc: map1, possibility: poss });
    poss.spawnedMapId = sprouted.document.id;

    await mapRepository.saveMap(map1, {});
    await mapRepository.saveMap(sprouted.document, {});

    const openedIds: string[] = [];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <DashboardView onOpenMap={(id) => openedIds.push(id)} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    const mycorrhizaBtn = container.querySelector(
      '[data-testid="garden-view-mycorrhiza"]',
    ) as HTMLButtonElement;
    await act(async () => {
      mycorrhizaBtn.click();
    });

    const stage = container.querySelector(
      '[data-testid="mycorrhiza-constellation-view"]',
    ) as HTMLElement;
    expect(stage).not.toBeNull();
    expect(stage.textContent).toContain('Источники ↔ Проекции (1)');
    expect(stage.querySelectorAll('ellipse').length).toBeGreaterThanOrEqual(1);
    expect(stage.querySelectorAll('path').length).toBeGreaterThanOrEqual(1);

    const nodeGroup = stage.querySelector(
      `[data-constellation-map-id="${map1.id}"]`,
    ) as SVGGElement;
    expect(nodeGroup).not.toBeNull();

    await act(async () => {
      nodeGroup.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      nodeGroup.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    });
    expect(stage.textContent).toContain('Базовая модель оптики');

    await act(async () => {
      nodeGroup.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(openedIds).toEqual([map1.id]);
  });

  it('подсвечивает родственные карточки корней/ростков при наведении, разворачивает стек подкарт, фильтрует линзами и находит семена в Почве через поиск «/»', async () => {
    const t0 = Date.now();
    const rootKnowledge = createEmptyMapDocument('Квантовая криптография');
    const kRootId = rootKnowledge.rootIds[0]!;
    const kQuestion = createChildNode({
      doc: rootKnowledge,
      parentId: kRootId,
      kind: 'organic',
      text: 'Устойчивость протокола к шуму канала?',
      x: 220,
      y: -40,
    });
    rootKnowledge.nodes[kQuestion.id] = kQuestion;
    rootKnowledge.nodes[kRootId]!.childrenIds.push(kQuestion.id);

    const poss: HorizonPossibility = {
      id: 'p-crypto',
      contextSurface: 'Связь',
      title: 'Защищённый мессенджер',
      sourceNodeIds: [kQuestion.id],
      state: 'sprouted',
      createdAt: new Date(t0).toISOString(),
      updatedAt: new Date(t0).toISOString(),
    };
    rootKnowledge.meta.horizon = {
      focusedPossibilityId: poss.id,
      possibilities: [poss],
    };
    const sproutedApp = sproutProjectedMap({ sourceDoc: rootKnowledge, possibility: poss });
    poss.spawnedMapId = sproutedApp.document.id;

    const subBundle = createSubmapFromNode({
      sourceDoc: rootKnowledge,
      nodeId: kQuestion.id,
    });
    rootKnowledge.nodes[kQuestion.id]!.attachments.linkedMapId = subBundle.document.id;

    const plainMap = createEmptyMapDocument('Заметки к отпуску');
    const plainChild = createChildNode({
      doc: plainMap,
      parentId: plainMap.rootIds[0]!,
      kind: 'organic',
      text: 'Палатка',
      x: 180,
      y: 20,
    });
    plainMap.nodes[plainChild.id] = plainChild;
    plainMap.nodes[plainMap.rootIds[0]!]!.childrenIds.push(plainChild.id);

    subBundle.document.meta.updatedAt = new Date(t0 + 10).toISOString();
    sproutedApp.document.meta.updatedAt = new Date(t0 + 20).toISOString();
    plainMap.meta.updatedAt = new Date(t0 + 30).toISOString();
    rootKnowledge.meta.updatedAt = new Date(t0 + 40).toISOString();

    await mapRepository.saveMap(subBundle.document, {});
    await mapRepository.saveMap(sproutedApp.document, {});
    await mapRepository.saveMap(plainMap, {});
    await mapRepository.saveMap(rootKnowledge, {});
    await mapRepository.saveSoilSeed(
      createSoilSeed({ text: 'Проверить фотонный детектор на перегрев' }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <DashboardView onOpenMap={() => {}} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    expect(container.querySelectorAll('[data-map-star]')).toHaveLength(4);
    expect(document.activeElement).toBe(container.querySelector('[data-testid="emergence-mouth-input"]'));
    await act(async () => container.querySelector<HTMLButtonElement>('.uni-expand')!.click());
    expect(container.querySelectorAll('.uni-edges path')).toHaveLength(2);
    await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="universe-library"]')!.click());

    // Наводим на карточку «В потоке» (rootKnowledge) -> карточка sproutedApp в сетке откликается меткой «✧ Связанная проекция»
    const hero = container.querySelector('[data-testid="instream-continue-hero"]') as HTMLElement;
    await act(async () => {
      hero.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    const sproutedCard = container.querySelector(
      `[data-map-card-id="${sproutedApp.document.id}"]`,
    ) as HTMLElement;
    expect(sproutedCard.getAttribute('data-lineage-relation')).toBe('sprout');
    expect(sproutedCard.textContent).toContain('✧ Связанная проекция');

    // Разворачиваем стек подкарт переключателем «Подкарты в стеке»
    const stackToggle = container.querySelector(
      '[data-testid="toggle-submap-stacking"]',
    ) as HTMLButtonElement;
    expect(stackToggle).not.toBeNull();
    await act(async () => {
      stackToggle.click();
    });
    expect(container.textContent).toContain('Устойчивость протокола к шуму канала?');

    // Линза «⚡ Точки роста» оставляет только карты с вопросами/трениями/опорами (исключая «Заметки к отпуску»)
    const pulseLens = container.querySelector(
      '[data-testid="garden-lens-pulse"]',
    ) as HTMLButtonElement;
    await act(async () => {
      pulseLens.click();
    });
    expect(container.textContent).not.toContain('Заметки к отпуску');
    expect(container.textContent).toContain('Квантовая криптография');

    // Глобальный поиск находит семя прямо в Почве
    const searchInput = container.querySelector('.dash-search-input') as HTMLInputElement;
    await act(async () => {
      setNativeControlValue(searchInput, 'фотонный детектор');
    });
    const soilHits = container.querySelector('[data-testid="home-soil-search-hits"]');
    expect(soilHits).not.toBeNull();
    expect(soilHits?.textContent).toContain('фотонный детектор');
  });

  it('засевает многострочный поток из Устья зарождения прямо в пузыри поверхности «Поток» (capture) и соблюдает бюджет салиентности Крупного режима', async () => {
    const openedIds: string[] = [];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <DashboardView onOpenMap={(id) => openedIds.push(id)} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    // В покое кнопка Крупного режима в правом острове InStream компактна (без лишнего текста), при активации — раскрывает «Крупно»
    const comfortBtn = container.querySelector(
      '[data-testid="dashboard-comfort-mode-toggle"]',
    ) as HTMLButtonElement;
    expect(comfortBtn.textContent).toBe('');
    await act(async () => {
      comfortBtn.click();
    });
    expect(comfortBtn.textContent).toContain('Крупно');

    // Вводим многострочный поток мыслей -> кнопка создания автоматически предлагает «Раскрыть в Поток →»
    const mouthInput = container.querySelector(
      '[data-testid="emergence-mouth-input"]',
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeControlValue(
        mouthInput,
        'Концепция весеннего сада\nТёплые грядки у южной стены\nСбор дождевой воды с крыши\nЖивая изгородь от ветра',
      );
    });

    const createBtn = container.querySelector(
      '[data-testid="emergence-create-map-btn"]',
    ) as HTMLButtonElement;
    expect(createBtn.textContent).toContain('Раскрыть в Поток');

    await act(async () => {
      createBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    expect(openedIds).toHaveLength(1);
    const loaded = await mapRepository.loadMapWithAssets(openedIds[0]!);
    const createdDoc = loaded!.document;
    expect(createdDoc.settings.viewMode).toBe('capture');
    expect(createdDoc.meta.title).toBe('Концепция весеннего сада');
    expect(Object.keys(createdDoc.nodes)).toHaveLength(4);
  });

  it('использует культурно-нейтральный когнитивный словарь по умолчанию (скрывая переключатель без плагинов) и динамически переключает терминологию через порт uiLexicons', async () => {
    const map1 = createEmptyMapDocument('Системный синтез');
    await mapRepository.saveMap(map1, {});

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <DashboardView onOpenMap={() => {}} />
          <AppSettingsModal open={true} onClose={() => {}} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    // 1. В базовой поставке без дополнительных плагинов uiLexicons:
    //    переключатель терминологии скрыт, а Home говорит на светском научно-когнитивном языке
    expect(container.querySelector('[data-testid="settings-ui-lexicon-group"]')).toBeNull();
    expect(container.querySelector('[data-testid="garden-view-grid"]')?.textContent?.trim()).toBe(
      'Карты',
    );
    expect(
      container.querySelector('[data-testid="garden-view-mycorrhiza"]')?.textContent?.trim(),
    ).toBe('Топология');
    expect(container.querySelector('[data-testid="home-soil-trigger"]')?.textContent?.trim()).toBe(
      'Импульсы',
    );

    // 2. Внешний плагин регистрирует опциональный нарративный словарь через порт uiLexicons
    const lexiconPluginId = 'test-optional-garden-lexicon';
    const lexiconPlugin: MindMapixPlugin = {
      id: lexiconPluginId,
      name: 'Narrative Garden Lexicon',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'Optional garden metaphor lexicon',
      uiLexicons: [
        {
          id: 'garden',
          label: 'Живой сад',
          hint: 'Органическая терминология живого сада: Сад, Почва, Микориза, Корни и Ростки',
          dictionary: {
            libraryGridLabel: 'Сад',
            libraryTopologyLabel: 'Микориза',
            bufferName: 'Почва',
            bufferDropActionShort: 'В Почву ↵',
            lineageLegendPair: 'Корни ↔ Ростки',
            sourcesLabel: 'Корни',
            projectionsLabel: 'Ростки',
          },
        },
      ],
    };

    try {
      await act(async () => {
        registerPlugin(lexiconPlugin);
      });

      const lexiconGroup = container.querySelector('[data-testid="settings-ui-lexicon-group"]');
      expect(lexiconGroup).not.toBeNull();

      const gardenOptionBtn = container.querySelector(
        '[data-ui-lexicon-option="garden"]',
      ) as HTMLButtonElement;
      expect(gardenOptionBtn).not.toBeNull();
      expect(gardenOptionBtn.textContent?.trim()).toBe('Живой сад');

      // Переключаемся на словарь «Живой сад» -> интерфейс мгновенно преображается
      await act(async () => {
        gardenOptionBtn.click();
      });

      expect(container.querySelector('[data-testid="garden-view-grid"]')?.textContent?.trim()).toBe(
        'Сад',
      );
      expect(
        container.querySelector('[data-testid="garden-view-mycorrhiza"]')?.textContent?.trim(),
      ).toBe('Микориза');
      expect(
        container.querySelector('[data-testid="home-soil-trigger"]')?.textContent?.trim(),
      ).toBe('Почва');

      // 3. При отключении плагина система безопасно откатывается на нейтральный словарь без поломки UI
      await act(async () => {
        setPluginEnabled(lexiconPluginId, false);
      });

      expect(container.querySelector('[data-testid="settings-ui-lexicon-group"]')).toBeNull();
      expect(container.querySelector('[data-testid="garden-view-grid"]')?.textContent?.trim()).toBe(
        'Карты',
      );
      expect(
        container.querySelector('[data-testid="home-soil-trigger"]')?.textContent?.trim(),
      ).toBe('Импульсы');
    } finally {
      pluginRegistryStore.setState((s) => ({
        ...s,
        plugins: s.plugins.filter((p) => p.id !== lexiconPluginId),
      }));
    }
  });

  it('гарантирует 100% покрытие всех 65 ключей онтологического каталога во всех трёх референсных словарях (Garden Source-of-Truth, Neutral, Functional) и валидацию плейсхолдеров', () => {
    const dictKeys = Object.keys(DEFAULT_NEUTRAL_UI_LEXICON).sort();
    const gardenKeys = Object.keys(ONTOLOGICAL_GARDEN_UI_LEXICON).sort();
    const functionalKeys = Object.keys(FUNCTIONAL_PRAGMATIC_UI_LEXICON).sort();
    const catalogKeys = UI_LEXICON_ONTOLOGY_CATALOG.map((item) => item.key).sort();

    expect(gardenKeys).toEqual(dictKeys);
    expect(functionalKeys).toEqual(dictKeys);
    expect(catalogKeys).toEqual(dictKeys);

    for (const spec of UI_LEXICON_ONTOLOGY_CATALOG) {
      expect(spec.ontologicalEssence.length).toBeGreaterThan(15);
      expect(
        validateLexiconTemplatePlaceholders(spec.key, ONTOLOGICAL_GARDEN_UI_LEXICON[spec.key]),
      ).toEqual([]);
      expect(
        validateLexiconTemplatePlaceholders(spec.key, DEFAULT_NEUTRAL_UI_LEXICON[spec.key]),
      ).toEqual([]);
      expect(
        validateLexiconTemplatePlaceholders(spec.key, FUNCTIONAL_PRAGMATIC_UI_LEXICON[spec.key]),
      ).toEqual([]);
    }

    expect(
      validateLexiconTemplatePlaceholders('quickDropFromMapPlaceholder', 'Сброс без переменной'),
    ).toEqual(['{title}']);
  });

  it('открывает Лабораторию Admin по ⌘⌥⇧A, сопоставляет Садовый источник правды с остальными регистрами, применяет живой fine-tuning, паузу предпросмотра, экспорт JSON/TS и порт adminPanels', async () => {
    const map1 = createEmptyMapDocument('Лабораторный тест онтологии');
    await mapRepository.saveMap(map1, {});

    const adminPanelPluginId = 'test-admin-panel-ext';
    registerPlugin({
      id: adminPanelPluginId,
      name: 'Admin Diagnostic Probe',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'Custom admin panel test',
      adminPanels: [
        {
          id: 'custom-calibration',
          label: 'Калибровка AI',
          badge: 'Lab',
          render: () => <div data-testid="custom-admin-panel-body">Параметры контура</div>,
        },
      ],
    });

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
        root.render(
          <QueryClientProvider client={qc}>
            <DashboardView onOpenMap={() => {}} />
          </QueryClientProvider>,
        );
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });

      // По умолчанию режим Admin скрыт для обычных пользователей
      expect(container.querySelector('[data-testid="open-admin-workbench-btn"]')).toBeNull();
      expect(container.querySelector('[data-testid="admin-workbench-modal"]')).toBeNull();

      // Нажимаем глобальный хоткей автора `⌘⌥⇧A` -> активируется Admin и открывается Лаборатория
      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'A',
            code: 'KeyA',
            metaKey: true,
            altKey: true,
            shiftKey: true,
            bubbles: true,
          }),
        );
      });

      expect(container.querySelector('[data-testid="open-admin-workbench-btn"]')).not.toBeNull();
      const workbench = container.querySelector(
        '[data-testid="admin-workbench-modal"]',
      ) as HTMLElement;
      expect(workbench).not.toBeNull();
      expect(workbench.textContent).toContain('Источник правды (Сад)');
      expect(workbench.textContent).toContain('Научно-когнитивный');
      expect(workbench.textContent).toContain('Прикладной');

      // 1. Переключаем опорный регистр в Admin на Садовый источник правды (`garden`)
      const baseSelect = container.querySelector(
        '[data-testid="admin-base-preset-select"]',
      ) as HTMLSelectElement;
      await act(async () => {
        baseSelect.value = 'garden';
        baseSelect.dispatchEvent(new Event('change', { bubbles: true }));
      });

      expect(container.querySelector('[data-testid="garden-view-grid"]')?.textContent?.trim()).toBe(
        'Сад',
      );
      expect(
        container.querySelector('[data-testid="garden-view-mycorrhiza"]')?.textContent?.trim(),
      ).toBe('Микориза');
      expect(
        container.querySelector('[data-testid="home-soil-trigger"]')?.textContent?.trim(),
      ).toBe('Почва');

      // 2. Делаем точечный живой fine-tuning термина `bufferName` -> мгновенно обновляется кнопка на Home
      const bufferInput = container.querySelector(
        '[data-admin-lexicon-input="bufferName"]',
      ) as HTMLInputElement;
      expect(bufferInput).not.toBeNull();
      await act(async () => {
        setNativeControlValue(bufferInput, 'Инкубатор');
      });

      expect(
        container.querySelector('[data-testid="home-soil-trigger"]')?.textContent?.trim(),
      ).toBe('Инкубатор');

      const jsonDiff = JSON.parse(exportAdminLexiconDiffJson()) as {
        previewBaseLexiconId: string;
        lexiconOverrides: Record<string, string>;
      };
      expect(jsonDiff.previewBaseLexiconId).toBe('garden');
      expect(jsonDiff.lexiconOverrides.bufferName).toBe('Инкубатор');

      const tsSnippet = exportAdminTypeScriptSnippet(DEFAULT_NEUTRAL_UI_LEXICON, 'overrides-only');
      expect(tsSnippet).toContain('bufferName: "Инкубатор"');

      // 3. Пауза живого показа («глазами пользователя») мгновенно показывает базовый контур без потери правок
      const pauseBtn = container.querySelector(
        '[data-testid="admin-toggle-live-tuning"]',
      ) as HTMLButtonElement;
      await act(async () => {
        pauseBtn.click();
      });
      expect(
        container.querySelector('[data-testid="home-soil-trigger"]')?.textContent?.trim(),
      ).toBe('Импульсы');

      await act(async () => {
        pauseBtn.click();
      });
      expect(
        container.querySelector('[data-testid="home-soil-trigger"]')?.textContent?.trim(),
      ).toBe('Инкубатор');

      // 4. Внешняя вкладка через 26-й порт `adminPanels` рендерится внутри Лаборатории Admin
      const pluginTab = container.querySelector(
        '[data-testid="admin-tab-plugin-custom-calibration"]',
      ) as HTMLButtonElement;
      expect(pluginTab).not.toBeNull();
      await act(async () => {
        pluginTab.click();
      });
      expect(container.querySelector('[data-testid="custom-admin-panel-body"]')).not.toBeNull();
    } finally {
      pluginRegistryStore.setState((s) => ({
        ...s,
        plugins: s.plugins.filter((p) => p.id !== adminPanelPluginId),
      }));
    }
  });
});
