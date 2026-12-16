import { readFileSync } from 'node:fs';
import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScenarioGuidesModal } from '../../components/guides/ScenarioGuidesModal';
import { createEmptyMapDocument } from '../../core/model/document';
import type { AttachedFile } from '../../core/model/types';
import {
  getRegisteredGuideBooks,
  getRegisteredTemplates,
  setPluginEnabled,
} from '../../core/plugins/registry';
import {
  appSettingsStore,
  COMFORT_MODE_CANVAS_SCALE,
  COMFORT_MODE_UI_SCALE,
  isComfortErgonomicMode,
  resetAppSettings,
  toggleComfortErgonomicMode,
  updateAppSettings,
} from '../../core/store/appSettingsStore';
import {
  onboardingStore,
  startOnboardingTrack,
  resetAllOnboardingProgress,
} from '../../core/store/onboardingStore';
import { getCachedAssetBytes } from '../../io/storage/mapRepository';
import { decodeOmxArchive } from '../../io/omx/omxCodec';
import { BUILTIN_PLUGINS, registerBuiltinPlugins } from '../../plugins';
import { SCENARIO_GUIDE_SPECS } from '../../plugins/scenario-guides';

describe('Scenario Guides System & Comfort Ergonomic Mode (Ages 6–85+)', () => {
  beforeEach(() => {
    registerBuiltinPlugins();
    for (const p of BUILTIN_PLUGINS) {
      setPluginEnabled(p.id, true);
    }
    resetAppSettings();
  });

  afterEach(() => {
    resetAppSettings();
    for (const p of BUILTIN_PLUGINS) {
      setPluginEnabled(p.id, true);
    }
  });

  it('переключает «Крупный спокойный режим» поверх существующих шкал масштаба и точно возвращает прежние настройки', () => {
    updateAppSettings({
      uiControlScale: 0.95,
      canvasControlScale: 1.0,
      fastToolbarShowLabels: false,
      headerUxParadigm: 'classic',
    });
    expect(isComfortErgonomicMode(appSettingsStore.state)).toBe(false);

    const enabled = toggleComfortErgonomicMode();
    expect(enabled).toBe(true);
    expect(isComfortErgonomicMode(appSettingsStore.state)).toBe(true);
    expect(appSettingsStore.state.uiControlScale).toBe(COMFORT_MODE_UI_SCALE);
    expect(appSettingsStore.state.canvasControlScale).toBe(COMFORT_MODE_CANVAS_SCALE);
    expect(appSettingsStore.state.fastToolbarShowLabels).toBe(true);
    expect(appSettingsStore.state.headerUxParadigm).toBe('instream');

    const disabled = toggleComfortErgonomicMode();
    expect(disabled).toBe(false);
    expect(isComfortErgonomicMode(appSettingsStore.state)).toBe(false);
    expect(appSettingsStore.state.uiControlScale).toBe(0.95);
    expect(appSettingsStore.state.canvasControlScale).toBe(1.0);
    expect(appSettingsStore.state.fastToolbarShowLabels).toBe(false);
    expect(appSettingsStore.state.headerUxParadigm).toBe('classic');
  });

  it('синхронно снимает флаг Крупного режима при ручном уменьшении ползунка масштаба пользователем', () => {
    toggleComfortErgonomicMode();
    expect(isComfortErgonomicMode(appSettingsStore.state)).toBe(true);

    updateAppSettings({ canvasControlScale: 1.1 });
    expect(isComfortErgonomicMode(appSettingsStore.state)).toBe(false);
  });

  it('загружает все книги docs/guides/*.md без пустых файлов через порт GuideBookContribution (включая Книгу 07 по Со-мышлению)', () => {
    const books = getRegisteredGuideBooks();
    expect(books.length).toBe(11);
    expect(books.some((b) => b.category === 'integrations')).toBe(true);
    expect(books.some((b) => b.fileName === '07-cothinking-and-ai-centaur.md')).toBe(true);

    for (const book of books) {
      expect(book.markdown.trim().length, `Empty guide book: ${book.fileName}`).toBeGreaterThan(
        600,
      );
      expect(book.title.length).toBeGreaterThan(5);
    }
  });

  it('на шаге AQAL первой показывает шпаргалку «Кентавр» и оставляет текущую карту открытой', () => {
    const host = document.createElement('div');
    const root = ReactDOM.createRoot(host);
    const create = vi.fn();
    const split = vi.fn();
    try {
      startOnboardingTrack('aqal-2min');
      act(() => {
        root.render(<ScenarioGuidesModal open highlightSplitGuide currentDocId="existing"
          onCreateMapFromGuide={create} onOpenFilesInSplit={split} onClose={() => {}} />);
      });
      const button = host.querySelector<HTMLButtonElement>('.scenario-guide-card:first-child [data-onboarding-split]');
      expect(button?.dataset.testid).toBe('open-split-guide-aqal-canvas');
      act(() => button!.click());
      expect(create).not.toHaveBeenCalled();
      const [file] = split.mock.calls[0]![0] as AttachedFile[];
      expect(new TextDecoder().decode(getCachedAssetBytes('existing', file!.assetId)!.bytes)).toContain('Кентавр');
    } finally {
      act(() => root.unmount());
      resetAllOnboardingProgress();
    }
  });

  it('генерирует валидные стартовые карты и Split-Screen .md шпаргалки для всех 16 жизненных и когнитивных сценариев', () => {
    expect(SCENARIO_GUIDE_SPECS).toHaveLength(16);
    const allTemplates = getRegisteredTemplates();
    const decoder = new TextDecoder();

    for (const spec of SCENARIO_GUIDE_SPECS) {
      const tpl = allTemplates.find((t) => t.id === spec.id);
      expect(tpl, `Template ${spec.id} is not registered`).toBeDefined();
      expect(tpl!.autoOpenRootAttachmentInSplit).toBe(true);
      expect(tpl!.guideMarkdown?.trim().length).toBeGreaterThan(150);

      const bundle = tpl!.createBundle();
      const { document: doc, assetBlobs } = bundle;
      const rootId = doc.rootIds[0]!;
      const root = doc.nodes[rootId]!;

      expect(root).toBeDefined();
      expect(root.childrenIds.length).toBeGreaterThanOrEqual(3);

      // Проверяем прикреплённые .md путеводители (быстрая шпаргалка + полная книга)
      const attached = root.attachments.attachedFiles ?? [];
      expect(attached.length).toBe(2);
      for (const file of attached) {
        const bytes = assetBlobs[file.assetId];
        expect(bytes, `Missing asset bytes for ${file.name} in ${spec.id}`).toBeDefined();
        const text = decoder.decode(bytes!);
        expect(text.trim().startsWith('#')).toBe(true);
      }

      // Все связи ссылаются на существующие узлы
      for (const rel of doc.relationships ?? []) {
        expect(doc.nodes[rel.sourceNodeId]).toBeDefined();
        expect(doc.nodes[rel.targetNodeId]).toBeDefined();
      }
    }

    // Специфические механики ключевых сценариев
    const salesTpl = allTemplates.find((t) => t.id === 'guide-sales-objections')!;
    const salesDoc = salesTpl.createBundle().document;
    expect(salesDoc.settings.viewMode).toBe('speed');
    const collapsedObjections = Object.values(salesDoc.nodes).filter((n) => n.collapsed);
    expect(collapsedObjections.length).toBe(3);

    const conflictTpl = allTemplates.find((t) => t.id === 'guide-conflict-resolution')!;
    const conflictDoc = conflictTpl.createBundle().document;
    const synthesisNode = Object.values(conflictDoc.nodes).find(
      (n) => n.kind === 'box' && n.style.boxShape === 'hexagon',
    );
    expect(synthesisNode).toBeDefined();
    expect((conflictDoc.relationships ?? []).length).toBe(2);

    const kidsTpl = allTemplates.find((t) => t.id === 'guide-kids-homework')!;
    const seniorsTpl = allTemplates.find((t) => t.id === 'guide-seniors-family-health')!;
    expect(kidsTpl.recommendsComfortMode).toBe(true);
    expect(seniorsTpl.recommendsComfortMode).toBe(true);
  });

  it('открывает один и тот же бизнес-сценарий из шаблона и переносимой карты с обоими гайдами', () => {
    const template = getRegisteredTemplates().find(t => t.id === 'guide-business-map')!;
    const archive = decodeOmxArchive(readFileSync('docs/examples/business.omx'), true);
    for (const { document: doc, assetBlobs } of [template.createBundle(), archive]) {
      const root = doc.nodes[doc.rootIds[0]!]!;
      const branches = root.childrenIds.map(id => doc.nodes[id]!);
      expect(branches).toHaveLength(11);
      expect(branches.filter(n => !n.collapsed).map(n => n.text).sort())
        .toEqual(['Возможности', 'Клиенты', 'Ресурсы']);
      expect(branches.find(n => n.text === 'Пять вопросов')?.childrenIds).toHaveLength(5);
      const roles = branches.find(n => n.text === 'Роли ИИ')!.childrenIds;
      expect(roles).toHaveLength(7);
      for (const id of roles) expect(doc.nodes[id]!.attachments.notesHtml).toBeTruthy();
      expect(doc.relationships).toHaveLength(4);
      const files = root.attachments.attachedFiles!;
      expect(files.map(f => f.name)).toEqual(['09-new-revenue.md', '08-business-map.md']);
      for (const file of files) {
        const guide = getRegisteredGuideBooks().find(b => b.fileName === file.name)!;
        expect(new TextDecoder().decode(assetBlobs[file.assetId])).toBe(guide.markdown);
      }
    }
  });

  it('открывает шпаргалку сценария в Split-Screen из ScenarioGuidesModal без мутации узлов текущей карты', () => {
    const existingDoc = createEmptyMapDocument('Моя рабочая карта');
    const initialNodeCount = Object.keys(existingDoc.nodes).length;

    let capturedFiles: AttachedFile[] | null = null;
    let capturedSourceLabel: string | undefined;
    const onClose = vi.fn();
    const onCreateMap = vi.fn();

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = ReactDOM.createRoot(host);

    try {
      act(() => {
        root.render(
          <ScenarioGuidesModal
            open={true}
            currentDocId={existingDoc.id}
            onClose={onClose}
            onOpenFilesInSplit={(files, _idx, label) => {
              capturedFiles = files;
              capturedSourceLabel = label;
            }}
            onCreateMapFromGuide={onCreateMap}
          />,
        );
      });

      // Фильтруем по категории «Конфликты и решения»
      const conflictChip = host.querySelector(
        '[data-guide-category="problem-and-conflict"]',
      ) as HTMLButtonElement | null;
      expect(conflictChip).not.toBeNull();
      act(() => {
        conflictChip!.click();
      });

      const splitBtn = host.querySelector(
        '[data-testid="open-split-guide-guide-conflict-resolution"]',
      ) as HTMLButtonElement | null;
      expect(splitBtn).not.toBeNull();
      act(() => {
        splitBtn!.click();
      });

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(capturedFiles).not.toBeNull();
      expect(capturedFiles!.length).toBe(2);
      expect(capturedSourceLabel).toContain('конфликт');

      // Проверяем, что виртуальные байты доступны для FilePreviewSplitPane, а сама карта не мутирована
      const cachedPrimary = getCachedAssetBytes(existingDoc.id, capturedFiles![0]!.assetId);
      expect(cachedPrimary).toBeDefined();
      expect(new TextDecoder().decode(cachedPrimary!.bytes)).toContain('Узел синтеза');
      expect(Object.keys(existingDoc.nodes).length).toBe(initialNodeCount);
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  it('показывает все 7 треков во вкладке «Живые онбординги», запускает квест Круга со-мышления и привязывает Книгу 07 к новым сценариям', () => {
    resetAllOnboardingProgress();
    const existingDoc = createEmptyMapDocument('Карта практики');
    let capturedFiles: AttachedFile[] | null = null;
    const onClose = vi.fn();

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = ReactDOM.createRoot(host);

    try {
      act(() => {
        root.render(
          <ScenarioGuidesModal
            open={true}
            currentDocId={existingDoc.id}
            onClose={onClose}
            onOpenFilesInSplit={(files) => {
              capturedFiles = files;
            }}
            onCreateMapFromGuide={vi.fn()}
          />,
        );
      });

      // 1. Шпаргалка «Глубокий разбор книги, PDF или договора» подтягивает сопутствующую Книгу 07
      const docGuideBtn = host.querySelector(
        '[data-testid="open-split-guide-guide-document-deep-reading"]',
      ) as HTMLButtonElement | null;
      expect(docGuideBtn).not.toBeNull();
      act(() => {
        docGuideBtn!.click();
      });
      expect(capturedFiles).not.toBeNull();
      expect(capturedFiles!.length).toBe(2);
      expect(capturedFiles![1]!.name).toBe('07-cothinking-and-ai-centaur.md');

      // 2. Вкладка «🎓 Живые онбординги» содержит все 7 треков (3 Core + 1 AQAL + 3 Co-Thinking/Centaur)
      const onboardingTab = host.querySelector(
        '[data-testid="guides-tab-onboarding"]',
      ) as HTMLButtonElement | null;
      expect(onboardingTab).not.toBeNull();
      expect(onboardingTab!.textContent).toContain('(7)');

      act(() => {
        onboardingTab!.click();
      });

      const startCircleBtn = host.querySelector(
        '[data-testid="start-onboarding-track-cothinking-circle-quest"]',
      ) as HTMLButtonElement | null;
      expect(startCircleBtn).not.toBeNull();
      act(() => {
        startCircleBtn!.click();
      });
      expect(onboardingStore.state.activeTrackId).toBe('cothinking-circle-quest');
    } finally {
      resetAllOnboardingProgress();
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });
});
