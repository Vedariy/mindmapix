import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useStore } from '@tanstack/react-store';
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { DashboardView } from '../../components/dashboard/DashboardView';
import { HistoryDrawer } from '../../components/history/HistoryDrawer';
import { NodeInspector, type InspectorTab } from '../../components/inspector/NodeInspector';
import { OutlineDrawer } from '../../components/outline/OutlineDrawer';
import { PresentationOverlay } from '../../components/presentation/PresentationOverlay';
import { AppSettingsModal } from '../../components/settings/AppSettingsModal';
import { EditorToolbars } from '../../components/toolbar/EditorToolbars';
import {
  buildFusedDockShelfPath,
  computeShelfLeftOffset,
} from '../../components/toolbar/fusedDockGeometry';
import { FastCaptureView } from '../../components/views/FastCaptureView';
import { RadialMapView } from '../../components/views/RadialMapView';
import { measureVisibleSubtreeBoundsY } from '../../core/layout/smartLayout';
import { createEmptyMapDocument } from '../../core/model/document';
import { getActiveCollabProvider } from '../../core/plugins/registry';
import { resetAppSettings, updateAppSettings } from '../../core/store/appSettingsStore';
import {
  createEditorStore,
  resolveNodeVisualCenter,
  resolveVisibleCanvasLocalCenter,
  resolveVisibleCanvasLocalRect,
} from '../../core/store/editorStore';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { importImxArchive } from '../../io/imx/imxImporter';
import { mapRepository } from '../../io/storage/mapRepository';
import { registerBuiltinPlugins } from '../../plugins';
import {
  getStickyDocData,
  rectGapBetweenLeaflets,
  resolveStickyScene,
} from '../../plugins/sticky-clusters';

const FIXTURES_DIR = resolve(__dirname, '../../../fixtures/imx');

describe('React 19 UI Integration: Ayoa Views + 4-Orb Target + 3x3 Popup + Outline + Presentation', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    container.style.width = '1280px';
    container.style.height = '800px';
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it.each([-1, 1])('скрепка остаётся на месте при переходе с соседней ветки, сторона %i', async (dir) => {
    const doc = createEmptyMapDocument('Карта');
    const editor = createEditorStore(doc);
    const add = (y: number) => editor.addChildNode(doc.rootIds[0]!, 'organic', {
      text: 'Ветка', position: { x: dir * 450, y }, startEdit: false,
    })!;
    const leaf = add(-42);
    const neighbor = add(-109);
    const file = { id: 'file', originalName: 'file.md', mimeType: 'text/markdown', byteSize: 42 };
    editor.attachFileToNode(leaf, file);
    editor.setHoveredNode(neighbor);
    const open = vi.fn();
    await act(async () => {
      root.render(<MindMapCanvas editor={editor} spacePressed={false}
        onOpenInspectorTab={() => {}} onOpenAttachedFiles={open} />);
    });
    const row = () => container.querySelector(`[data-node-badges="${leaf}"]`)!;
    const position = () => row().querySelector('g')!.getAttribute('transform');
    const initial = position();
    expect(row().getAttribute('data-badge-stack-dir')).toBe(String(-dir));
    await act(async () => {
      row().dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    });
    expect(container.querySelector('.branch-target-gizmo')).toBeNull();
    expect(position()).toBe(initial);
    await act(async () => {
      row().querySelector('rect')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(open).toHaveBeenCalledWith([expect.objectContaining({ assetId: file.id })], 0, 'Ветка');
    await act(async () => {
      row().dispatchEvent(new MouseEvent('pointerout', { bubbles: true }));
      editor.setHoveredNode(leaf);
    });
    expect(container.querySelector('.branch-target-gizmo')?.getAttribute('data-gizmo-node-id')).toBe(leaf);
    const shifted = position();
    expect(shifted).not.toBe(initial);
    await act(async () => {
      row().dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    });
    expect(position()).toBe(shifted);
  });

  it('показывает пульт новой ветки или блока после подтверждения текста, скрывает при вводе и отмене', async () => {
    const doc = createEmptyMapDocument('Trexwallet');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    editor.startEditing(rootId);
    editor.setHoveredNode(rootId);
    await act(async () => {
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });
    const input = () => container.querySelector<HTMLTextAreaElement>('.inline-editor-textarea')!;
    const gizmo = () => container.querySelector('.branch-target-gizmo');
    const toolbar = () => container.querySelector('.node-creation-toolbar');
    const press = (key: string) => act(async () => {
      input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    });
    const typeDraft = async (text: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input(), text);
        input().dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(document.activeElement).toBe(input());
      expect(toolbar()).toBeNull();
      expect(gizmo()).toBeNull();
    };

    await press('Tab');
    const branchId = editor.store.state.editingNodeId!;
    expect(branchId).not.toBe(rootId);
    expect(toolbar()).toBeNull();
    expect(gizmo()).toBeNull();
    await typeDraft('Мой текст');
    await press('Enter');
    expect(editor.store.state.doc.nodes[branchId]!.text).toBe('Мой текст');
    expect(gizmo()?.getAttribute('data-gizmo-node-id')).toBe(branchId);
    const color = toolbar()!.querySelector<HTMLButtonElement>('.color-swatch:not(.selected)')!;
    await act(async () => { color.click(); });
    expect(editor.store.state.doc.nodes[branchId]!.style.branchColor).toBe(color.title);

    await act(async () => { editor.addChildNode(branchId, 'box'); });
    const boxId = editor.store.state.editingNodeId!;
    await typeDraft('Мой блок');
    await press('Enter');
    expect(editor.store.state.doc.nodes[boxId]!.text).toBe('Мой блок');
    expect(gizmo()?.getAttribute('data-gizmo-node-id')).toBe(boxId);
    expect(toolbar()).not.toBeNull();

    await act(async () => { editor.addChildNode(boxId, 'organic'); });
    await typeDraft('Продолжение');
    await press('Tab');
    const cancelledId = editor.store.state.editingNodeId!;
    expect(toolbar()).toBeNull();
    expect(gizmo()).toBeNull();
    await press('Escape');
    expect(editor.store.state.doc.nodes[cancelledId]).toBeUndefined();
    expect(toolbar()).toBeNull();
  });

  it('в Потоке держит ввод на виду и сохраняет черновик и фильтры при закрытии инструментов', async () => {
    const editor = createEditorStore(createEmptyMapDocument('Мастерская'));
    await act(async () => { root.render(<FastCaptureView editor={editor} />); });
    const field = container.querySelector<HTMLInputElement>('.fast-capture-input-row input')!;
    const trigger = container.querySelector<HTMLButtonElement>('.capture-tools-trigger')!;
    const panel = container.querySelector<HTMLElement>('#capture-tools-panel')!;
    const filter = panel.querySelector<HTMLButtonElement>('[data-testid="fast-capture-cores-filter-btn"]')!;
    expect(panel.hidden).toBe(true);
    expect(field.placeholder).not.toContain('Мастерская');
    expect(container.querySelector('.capture-target-pill')?.textContent).toContain('Мастерская');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Материалы');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { trigger.click(); });
    expect(panel.hidden).toBe(false);
    await act(async () => { filter.click(); });
    await act(async () => {
      filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
    await act(async () => { trigger.click(); });
    expect(filter.getAttribute('aria-pressed')).toBe('true');
    await act(async () => { field.focus(); });
    expect(panel.hidden).toBe(true);
    expect(field.value).toBe('Материалы');
  });

  it('рендерит System_Architecture_MultiMap_v10.imx, 4-кнопочный пульт узла и все инструменты меню «•••»', async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(FIXTURES_DIR, 'System_Architecture_MultiMap_v10.imx')),
    );
    const bundle = importImxArchive(bytes, 'System_Architecture_MultiMap_v10.imx');
    await mapRepository.saveMap(bundle.document, bundle.assetBlobs);

    const editor = createEditorStore(bundle.document);
    const queryClient = new QueryClient();

    const Wrapper: React.FC = () => {
      const [tab, setTab] = React.useState<InspectorTab>('style');
      const [outlineOpen, setOutlineOpen] = React.useState(false);
      const [presenting, setPresenting] = React.useState(false);
      const viewMode = useStore(editor.store, (s) => s.doc.settings.viewMode ?? 'organic');

      return (
        <QueryClientProvider client={queryClient}>
          <div className="editor-shell">
            {!presenting && (
              <EditorToolbars
                editor={editor}
                inspectorOpen={true}
                outlineOpen={outlineOpen}
                onToggleInspector={() => {}}
                onToggleOutline={() => setOutlineOpen((v) => !v)}
                onStartPresentation={() => setPresenting(true)}
                onNavigateDashboard={() => {}}
                onCreateNewMap={() => {}}
                onOpenFileDialog={() => {}}
                onSaveOmx={() => {}}
                onExportSvg={() => {}}
                onExportPng={() => {}}
                onExportOpml={() => {}}
                onFitScreen={() => editor.fitToViewport(1280, 800)}
              />
            )}
            {outlineOpen && !presenting && (
              <OutlineDrawer editor={editor} onClose={() => setOutlineOpen(false)} />
            )}
            {viewMode === 'radial' && !presenting ? (
              <RadialMapView editor={editor} />
            ) : viewMode === 'capture' && !presenting ? (
              <FastCaptureView editor={editor} />
            ) : (
              <MindMapCanvas
                editor={editor}
                spacePressed={false}
                onOpenInspectorTab={setTab}
              />
            )}
            {!presenting && (
              <NodeInspector
                editor={editor}
                activeTab={tab}
                onTabChange={setTab}
                onClose={() => {}}
              />
            )}
            {presenting && (
              <PresentationOverlay editor={editor} onExit={() => setPresenting(false)} />
            )}
          </div>
        </QueryClientProvider>
      );
    };

    await act(async () => {
      root.render(<Wrapper />);
    });

    const svg = container.querySelector('svg.canvas-stage');
    expect(svg).not.toBeNull();

    const firstRootId = bundle.document.rootIds[0]!;
    const branchAId = bundle.document.nodes[firstRootId]!.childrenIds[0]!;
    const branchBId = bundle.document.nodes[firstRootId]!.childrenIds[1]!;

    await act(async () => {
      editor.selectNode(branchAId);
    });

    // 1. Все 4 кружка пульта отображаются
    expect(container.querySelector('.bt-orb-move')).not.toBeNull();
    expect(container.querySelector('.bt-orb-menu')).not.toBeNull();
    expect(container.querySelector('.bt-orb-organic')).not.toBeNull();
    expect(container.querySelector('.bt-orb-box')).not.toBeNull();

    // 1.5. При прикреплении изображения к выбранному узлу появляются 4 угловых ресайз-хэндлера и ручка вращения
    await act(async () => {
      editor.registerAssetAndAttach(
        branchAId,
        { id: 'ui-test-img', mimeType: 'image/png', byteSize: 64, width: 140, height: 180 },
        'branch',
      );
    });
    expect(container.querySelector('.branch-image-transform-gizmo')).not.toBeNull();
    expect(container.querySelectorAll('.branch-image-resize-handle').length).toBe(4);
    expect(container.querySelector('.branch-image-rotate-handle')).not.toBeNull();

    // 1.6. Вкладка «Контент» рендерит заметку в едином WYSIWYG-редакторе без сырых HTML-тегов и дублирования
    await act(async () => {
      editor.setNotesHtml(
        branchAId,
        '<p><strong>Д. Бурланд-мл.</strong></p><p>Очистка внутреннего диалога.</p>',
      );
      const contentTabBtn = Array.from(container.querySelectorAll('.inspector-tab')).find((b) =>
        b.textContent?.includes('Контент'),
      ) as HTMLButtonElement;
      contentTabBtn.click();
    });
    const richEditor = container.querySelector('.notes-rich-editor') as HTMLDivElement;
    expect(richEditor).not.toBeNull();
    expect(richEditor.querySelector('strong')?.textContent).toBe('Д. Бурланд-мл.');
    expect(richEditor.textContent).not.toContain('<p>');
    expect(container.querySelector('.notes-preview')).toBeNull();

    // 1.7. Мультивыделение (Shift-ряд и Cmd-добавление) отображает плашку на холсте и групповой режим инспектора
    await act(async () => {
      const styleTabBtn = Array.from(container.querySelectorAll('.inspector-tab')).find((b) =>
        b.textContent?.includes('Стиль'),
      ) as HTMLButtonElement;
      styleTabBtn.click();
      editor.selectNode(branchAId);
      editor.toggleNodeSelection(branchBId);
    });
    expect(container.querySelector('.multi-select-banner')?.textContent).toContain('2');
    expect(container.querySelector('.multi-select-inspector-card')?.textContent).toContain('2');
    await act(async () => {
      editor.selectNode(branchAId);
    });

    // 2. Открытие «•••» -> Cloud Boundary
    await act(async () => {
      (container.querySelector('.bt-orb-menu') as SVGGElement).dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
    });
    const popup = container.querySelector('.node-context-popup');
    expect(popup!.querySelectorAll('.popup-tile').length).toBe(9);

    await act(async () => {
      (popup!.querySelector('.tile-cyan') as HTMLButtonElement).click();
    });
    expect(container.querySelectorAll('.cloud-boundary-path').length).toBe(1);

    // 3. Стрелка связи (Relationship)
    await act(async () => {
      editor.addRelationship(branchAId, branchBId, 'Влияет');
    });
    expect(container.querySelectorAll('.relationship-edge').length).toBe(1);

    // 4. Переключение в режим Ayoa Speed Map -> рендерятся капсулы .speed-pill-node
    await act(async () => {
      editor.setViewMode('speed');
    });
    expect(container.querySelectorAll('.speed-pill-node').length).toBeGreaterThan(20);

    // 5. Переключение в режим Radial Map 360° -> рендерятся сектора .radial-sector
    await act(async () => {
      editor.setViewMode('radial');
    });
    expect(container.querySelectorAll('.radial-sector').length).toBeGreaterThan(10);

    // 6. Переключение в режим Fast Capture («Пузыри»): поток идей Enter/Tab, перепривязка групп и возврат в карту
    await act(async () => {
      editor.setViewMode('capture');
    });
    expect(container.querySelector('.fast-capture-stage')).not.toBeNull();
    expect(container.querySelectorAll('.capture-bubble-node').length).toBeGreaterThan(20);
    expect(container.querySelectorAll('.bubble-group-halo').length).toBeGreaterThan(2);

    const countBeforeCapture = Object.keys(editor.store.state.doc.nodes).length;
    const captureInput = container.querySelector('.fast-capture-input') as HTMLInputElement;
    expect(captureInput).not.toBeNull();

    // Имитируем ввод новой идеи и нажатие Tab (создать пузырь и сразу углубиться в него)
    const nativeValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    await act(async () => {
      nativeValueSetter?.call(captureInput, 'Автополив участка');
      captureInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      captureInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    });
    expect(Object.keys(editor.store.state.doc.nodes).length).toBe(countBeforeCapture + 1);
    expect(container.querySelector('.capture-target-pill')?.textContent).toContain(
      'Автополив участка',
    );

    // Выстреливаем дочернюю мысль через Enter внутрь «Автополив участка»
    await act(async () => {
      nativeValueSetter?.call(captureInput, 'Датчик влажности');
      captureInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      captureInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(Object.keys(editor.store.state.doc.nodes).length).toBe(countBeforeCapture + 2);

    // Проверяем reparentNode + защиту от циклов (нельзя вложить родителя в своего потомка)
    const createdParent = Object.values(editor.store.state.doc.nodes).find(
      (n) => n.text === 'Автополив участка',
    )!;
    const createdChild = Object.values(editor.store.state.doc.nodes).find(
      (n) => n.text === 'Датчик влажности',
    )!;
    expect(createdChild.parentId).toBe(createdParent.id);
    expect(editor.reparentNode(createdParent.id, createdChild.id)).toBe(false);
    let reparentOk = false;
    await act(async () => {
      reparentOk = editor.reparentNode(createdChild.id, branchBId);
    });
    expect(reparentOk).toBe(true);
    expect(editor.store.state.doc.nodes[createdChild.id]?.parentId).toBe(branchBId);

    // 7. Возвращаемся в Organic одной кнопкой «В карту», применяем тёмную тему Ayoa Midnight, открываем Outline и Презентацию
    const toMapBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.fast-capture-dock button'),
    ).find((b) => b.textContent?.includes('В карту'))!;
    await act(async () => {
      toMapBtn.click();
      editor.applyThemePreset('midnight-dark');
    });
    expect(editor.store.state.doc.settings.viewMode).toBe('organic');
    expect(editor.store.state.doc.settings.backgroundColor).toBe('#0f172a');

    const outlineToggleBtn = container.querySelector(
      '.instream-memory-trigger',
    ) as HTMLButtonElement;
    expect(outlineToggleBtn).not.toBeNull();
    await act(async () => {
      outlineToggleBtn.click();
    });
    expect(container.querySelector('.outline-drawer')).not.toBeNull();

    const projectionTriggerBtn = container.querySelector(
      '.instream-projection-trigger',
    ) as HTMLButtonElement;
    expect(projectionTriggerBtn).not.toBeNull();
    await act(async () => {
      projectionTriggerBtn.click();
    });
    const slideShowBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.topbar-right .dropdown-item'),
    ).find((b) => b.textContent?.includes('Слайд-шоу'))!;
    await act(async () => {
      slideShowBtn.click();
    });
    expect(container.querySelector('.presentation-hud')?.textContent).toContain('Слайд');
  });

  it('поддерживает соединительную линию (Relationship) как равноправный объект с текстом, заметками, файлами, ссылками, картинками, инспектором и SVG-экспортом', async () => {
    const editor = createEditorStore();
    const rootId = editor.store.state.doc.rootIds[0]!;
    const branchA = editor.addChildNode(rootId, 'organic', { text: 'Источник А', startEdit: false })!;
    const branchB = editor.addChildNode(rootId, 'box', { text: 'Приёмник Б', startEdit: false })!;

    // Прикрепляем бинарный файл и к обычной ветке
    editor.attachFileToNode(branchA, {
      id: 'node-pdf-asset',
      mimeType: 'application/pdf',
      byteSize: 24576,
      originalName: 'Спецификация_узла.pdf',
    });

    const relId = editor.addRelationship(branchA, branchB, 'Поток данных')!;
    expect(relId).toBeTruthy();

    const Wrapper: React.FC = () => {
      const [tab, setTab] = React.useState<InspectorTab>('style');
      return (
        <div className="editor-shell">
          <OutlineDrawer editor={editor} onClose={() => {}} />
          <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={setTab} />
          <NodeInspector
            editor={editor}
            activeTab={tab}
            onTabChange={setTab}
            onClose={() => {}}
          />
        </div>
      );
    };

    await act(async () => {
      root.render(<Wrapper />);
    });

    // Выбираем соединительную линию: открывается её инспектор стиля + быстрый пульт и ручка дуги на холсте
    await act(async () => {
      editor.selectRelationship(relId);
    });
    expect(editor.store.state.selectedNodeId).toBeNull();
    expect(editor.store.state.selectedRelIds).toEqual([relId]);
    expect(container.querySelector('.inspector-drawer')?.textContent).toContain(
      'Соединительная линия',
    );
    expect(container.querySelector('.inspector-drawer')?.textContent).toContain(
      'Источник А → Приёмник Б',
    );
    expect(container.querySelector('.relationship-curvature-handle')).not.toBeNull();
    expect(container.querySelector('.relationship-quick-bar')).not.toBeNull();

    const chooseDirection = async (mode: string) => {
      const button = container.querySelector(`[data-rel-direction="${mode}"]`)!;
      await act(async () => {
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(button.getAttribute('aria-pressed')).toBe('true');
    };
    const edgeMarker = (end: string) =>
      container.querySelector(`.relationship-edge path[marker-${end}]`);
    await chooseDirection('both');
    expect(edgeMarker('start')).not.toBeNull();
    expect(edgeMarker('end')).not.toBeNull();
    expect(container.querySelector('.inspector-drawer')?.textContent).toContain(
      'Источник А ↔ Приёмник Б',
    );
    await chooseDirection('none');
    expect(edgeMarker('start')).toBeNull();
    expect(edgeMarker('end')).toBeNull();
    expect(container.querySelector('.inspector-drawer')?.textContent).toContain(
      'Источник А — Приёмник Б',
    );
    expect(renderStandaloneSvg(editor.store.state.doc, {})).not.toContain('marker-end=');
    const weak = editor.store.state.doc.relationships![0]!;
    // Первый узел справа. Из слабой связи делаем обратную одним действием.
    await chooseDirection('positive');
    expect(edgeMarker('start')).toBeNull();
    expect(edgeMarker('end')).not.toBeNull();
    expect(editor.store.state.doc.relationships![0]).toMatchObject({
      sourceNodeId: branchB, targetNodeId: branchA, label: weak.label,
      curvatureOffset: -weak.curvatureOffset!, style: { arrowEnds: 'end' },
    });
    await act(async () => {
      editor.undo();
    });
    expect(editor.store.state.doc.relationships![0]).toEqual(weak);
    await chooseDirection('negative');

    // Инлайн-редактирование подписи прямо на холсте без window.prompt
    await act(async () => {
      editor.startEditingRelationship(relId);
    });
    const relTextarea = container.querySelector(
      '.relationship-inline-editor-overlay textarea',
    ) as HTMLTextAreaElement;
    expect(relTextarea).not.toBeNull();
    expect(relTextarea.value).toBe('Поток данных');

    const textareaSetter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      'value',
    )?.set;
    await act(async () => {
      textareaSetter?.call(relTextarea, 'Двусторонний обмен');
      relTextarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      relTextarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });
    expect(editor.store.state.editingRelId).toBeNull();
    expect(
      editor.store.state.doc.relationships?.find((r) => r.id === relId)?.label,
    ).toBe('Двусторонний обмен');

    // Стилизация, разворот, иконки и богатый контент на соединительной линии
    const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    await mapRepository.saveSingleAsset(
      editor.store.state.doc.id,
      'rel-img-asset',
      fakePng,
      'image/png',
    );
    await mapRepository.saveSingleAsset(
      editor.store.state.doc.id,
      'rel-doc-asset',
      new Uint8Array([1, 2, 3, 4]),
      'application/pdf',
    );

    await act(async () => {
      editor.setRelationshipsColor([relId], '#e11d48');
      editor.updateRelationshipsStyle([relId], {
        lineStyle: 'dotted',
        arrowEnds: 'both',
        strokeWidth: 4,
        fontSize: 15,
        italic: true,
      });
      editor.toggleRelationshipIcon(relId, '🔥');
      editor.setRelationshipNotesHtml(relId, '<p>Контракт взаимодействия сервисов</p>');
      editor.addRelationshipLink(relId, 'https://example.com/contract', 'WEB');
      editor.attachFileToRelationship(relId, {
        id: 'rel-doc-asset',
        mimeType: 'application/pdf',
        byteSize: 4096,
        originalName: 'Протокол_обмена.pdf',
      });
      editor.attachImageToRelationship(relId, {
        id: 'rel-img-asset',
        mimeType: 'image/png',
        byteSize: fakePng.byteLength,
        width: 120,
        height: 80,
        originalName: 'diagram.png',
      });
      editor.reverseRelationshipDirection(relId);
    });

    const updatedRel = editor.store.state.doc.relationships?.find((r) => r.id === relId)!;
    expect(updatedRel.sourceNodeId).toBe(branchB);
    expect(updatedRel.targetNodeId).toBe(branchA);
    expect(updatedRel.color).toBe('#e11d48');
    expect(updatedRel.attachments?.attachedFiles?.[0]?.name).toBe('Протокол_обмена.pdf');
    expect(updatedRel.attachments?.branchImages.length).toBe(1);

    // Проверяем бейджи (📝, 📎, 🔗) и прикреплённое изображение связи на SVG-холсте
    const relBadges = container.querySelector('.relationship-badges');
    expect(relBadges?.textContent).toContain('📝');
    expect(relBadges?.textContent).toContain('📎');
    expect(relBadges?.textContent).toContain('🔗');
    expect(container.querySelectorAll('.relationship-image-item').length).toBe(1);

    // Переключаемся на вкладку «Контент» инспектора связи — видны заметка, файл, ссылка и картинка
    await act(async () => {
      const contentTabBtn = Array.from(container.querySelectorAll('.inspector-tab')).find((b) =>
        b.textContent?.includes('Контент'),
      ) as HTMLButtonElement;
      contentTabBtn.click();
    });
    const inspectorText = container.querySelector('.inspector-drawer')?.textContent ?? '';
    expect(inspectorText).toContain('Контракт взаимодействия сервисов');
    expect(inspectorText).toContain('Протокол_обмена.pdf');
    expect(inspectorText).toContain('https://example.com/contract');
    expect(inspectorText).toContain('120×80 px');

    // В панели «Структура и поиск» отображается секция «Соединительные линии» с бейджами
    const outlineText = container.querySelector('.outline-drawer')?.textContent ?? '';
    expect(outlineText).toContain('Соединительные линии (1)');
    expect(outlineText).toContain('Двусторонний обмен');

    // SVG-экспорт корректно рендерит цветные двусторонние стрелки, пунктир точками, подпись с иконкой и встроенную картинку
    const svgOut = renderStandaloneSvg(editor.store.state.doc, { 'rel-img-asset': fakePng });
    const edge = container.querySelector('.relationship-edge path[marker-start][marker-end]')!;
    const path = edge.getAttribute('d')!;
    const sourceBox = editor.store.state.doc.nodes[branchB]!;
    expect(path.startsWith(`M ${sourceBox.geometry.x.toFixed(2)} ${sourceBox.geometry.y.toFixed(2)} `)).toBe(false);
    expect(svgOut).toContain(`d="${path}"`);
    expect(container.querySelector(`[id="rel-arrow-end-${relId}"]`)?.getAttribute('refX')).toBe('8');
    expect(svgOut).toContain('stroke="#e11d48"');
    expect(svgOut).toContain('stroke-dasharray="2.5 5"');
    expect(svgOut).toContain('marker-start="url(#exp-rel-start-');
    expect(svgOut).toContain('🔥 Двусторонний обмен');
    expect(svgOut).toContain('data:image/png;base64,');

    // Undo сохраняет выделение на самой связи, не перепрыгивая на корневой узел
    await act(async () => {
      editor.undo();
    });
    expect(editor.store.state.selectedRelIds).toEqual([relId]);
    expect(editor.store.state.selectedNodeId).toBeNull();
    expect(
      editor.store.state.doc.relationships?.find((r) => r.id === relId)?.sourceNodeId,
    ).toBe(branchA);
  });

  it('позволяет выбирать фигуру блока (Ромб, Заметка, Облако и др.) из инспектора стиля', async () => {
    const editor = createEditorStore(createEmptyMapDocument('Тест форм блоков'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const boxId = editor.addChildNode(rootId, 'box', {
      text: 'Точка решения',
      startEdit: false,
    })!;
    editor.selectNode(boxId);

    const Wrapper = () => {
      const [tab, setTab] = React.useState<InspectorTab>('style');
      return (
        <NodeInspector
          editor={editor}
          activeTab={tab}
          onTabChange={setTab}
          onClose={() => {}}
        />
      );
    };

    await act(async () => {
      root.render(<Wrapper />);
    });

    const shapeButtons = Array.from(
      container.querySelectorAll('.box-shape-btn'),
    ) as HTMLButtonElement[];
    expect(shapeButtons.length).toBe(9);

    const diamondBtn = shapeButtons.find((b) => b.textContent?.includes('Ромб'))!;
    expect(diamondBtn).toBeDefined();
    await act(async () => {
      diamondBtn.click();
    });

    expect(editor.store.state.doc.nodes[boxId]!.style.boxShape).toBe('diamond');
    expect(container.querySelector('.box-shape-purpose')?.textContent).toContain('Решение');

    const cloudBtn = shapeButtons.find((b) => b.textContent?.includes('Облако'))!;
    await act(async () => {
      cloudBtn.click();
    });
    expect(editor.store.state.doc.nodes[boxId]!.style.boxShape).toBe('cloud');
    expect(container.querySelector('.box-shape-purpose')?.textContent).toContain('Гипотеза');

    // Пресеты ролей: 8 кнопок, клик по «Риск» сразу задаёт форму, цвет и жирность
    const presetButtons = Array.from(
      container.querySelectorAll('.role-preset-btn'),
    ) as HTMLButtonElement[];
    expect(presetButtons.length).toBe(8);
    const riskBtn = presetButtons.find((b) => b.textContent?.includes('Риск'))!;
    await act(async () => {
      riskBtn.click();
    });
    expect(editor.store.state.doc.nodes[boxId]!.style.boxShape).toBe('rect');
    expect(editor.store.state.doc.nodes[boxId]!.style.branchColor).toBe('#dc2626');
    expect(editor.store.state.doc.nodes[boxId]!.style.bold).toBe(true);

    // Выбор Центральной идеи показывает 6 форм центра (овал, карточка, рамка, облако, гексагон, ромб)
    await act(async () => {
      editor.selectNode(rootId);
    });
    const centralButtons = Array.from(
      container.querySelectorAll('.central-shape-btn'),
    ) as HTMLButtonElement[];
    expect(centralButtons.length).toBe(6);
    const hexCentralBtn = centralButtons.find((b) => b.textContent?.includes('Гексагон'))!;
    await act(async () => {
      hexCentralBtn.click();
    });
    expect(editor.store.state.doc.nodes[rootId]!.style.centralShape).toBe('hexagon');
    expect(container.querySelector('.box-shape-purpose')?.textContent).toContain('архитектурное');
  });

  it('автоматически расширяет поле InlineEditor под длинный текст без обрезания строк и переключает тёмную тему интерфейса/холста', async () => {
    resetAppSettings();
    const editor = createEditorStore(createEmptyMapDocument('Тест тёмной темы и редактора'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const branchId = editor.addChildNode(rootId, 'organic', {
      text: '3. LR «ОНИ» · Системы и Эволюция',
      startEdit: false,
    })!;

    const Wrapper = () => (
      <div className="editor-shell">
        <EditorToolbars
          editor={editor}
          inspectorOpen={true}
          outlineOpen={false}
          onToggleInspector={() => {}}
          onToggleOutline={() => {}}
          onStartPresentation={() => {}}
          onNavigateDashboard={() => {}}
          onCreateNewMap={() => {}}
          onOpenFileDialog={() => {}}
          onSaveOmx={() => {}}
          onExportSvg={() => {}}
          onExportPng={() => {}}
          onExportOpml={() => {}}
          onFitScreen={() => {}}
        />
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />
      </div>
    );

    await act(async () => {
      root.render(<Wrapper />);
      editor.startEditing(branchId);
    });

    const inlineTextarea = container.querySelector(
      '.inline-editor-textarea',
    ) as HTMLTextAreaElement;
    expect(inlineTextarea).not.toBeNull();
    // Ширина автоматически раскрывается под длинную строку (> 300px вместо дефолтных 200px cols=20)
    const widthPx = Number.parseInt(inlineTextarea.style.width, 10);
    expect(widthPx).toBeGreaterThan(300);

    // Если текст очень длинный и переносится по словам без \n — rows увеличивается автоматически
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      'value',
    )?.set;
    await act(async () => {
      setter?.call(
        inlineTextarea,
        '3. LR «ОНИ» · Системы и Эволюция — прикладная архитектурная декомпозиция сложных контуров',
      );
      inlineTextarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(inlineTextarea.rows).toBeGreaterThanOrEqual(2);

    await act(async () => {
      editor.stopEditing();
    });

    await act(async () => {
      editor.setMapTitle('Интегральная карта мышления (AQAL 2.0)');
    });
    expect(container.querySelector('.editor-top-rail')).not.toBeNull();
    expect(container.querySelector('.topbar-left')).not.toBeNull();
    expect(container.querySelector('.topbar-center')).not.toBeNull();
    expect(container.querySelector('.topbar-right')).not.toBeNull();
    const mapTitleInput = container.querySelector('.map-title-input') as HTMLInputElement;
    expect(Number.parseInt(mapTitleInput.style.width, 10)).toBeGreaterThan(300);

    // Переключаем глобальную тёмную тему через единое меню «Вид и оформление»: холст адаптируется в тёмный сланец без мутации doc
    const viewAppearanceBtn = container.querySelector(
      'button[aria-label="Вид и оформление"]',
    ) as HTMLButtonElement;
    expect(viewAppearanceBtn).not.toBeNull();
    await act(async () => {
      viewAppearanceBtn.click();
    });
    const darkPillBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.appearance-mode-pill'),
    ).find((b) => b.textContent?.includes('Тёмная'))!;
    expect(darkPillBtn).toBeDefined();
    await act(async () => {
      darkPillBtn.click();
    });

    expect(document.documentElement.dataset.theme).toBe('dark');
    const stageSvg = container.querySelector('svg.canvas-stage') as SVGSVGElement;
    expect(stageSvg.style.backgroundColor).toBe('rgb(17, 22, 34)');
    // Сам документ при этом не изменён (остаётся чистым #ffffff)
    expect(editor.store.state.doc.settings.backgroundColor).toBe('#ffffff');

    // Применение пресета карты «Обсидиан Velvet» также работает штатно
    await act(async () => {
      editor.applyThemePreset('obsidian-dark');
    });
    expect(editor.store.state.doc.settings.backgroundColor).toBe('#12151e');

    await act(async () => {
      resetAppSettings();
    });
  });

  it('рендерит подписи связей поверх Центральной идеи и масштабирует элементы управления по настройкам', async () => {
    resetAppSettings();
    const editor = createEditorStore(createEmptyMapDocument('AQAL 2.0 Кентавр · Мышление'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const aId = editor.addChildNode(rootId, 'box', {
      position: { x: -240, y: -120 },
      text: 'Сеть',
      startEdit: false,
    })!;
    const bId = editor.addChildNode(rootId, 'box', {
      position: { x: 240, y: 120 },
      text: 'Ризома',
      startEdit: false,
    })!;
    editor.addRelationship(aId, bId, 'Личная сеть → Ризома');
    editor.selectNode(aId);

    await act(async () => {
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    // Подпись связи (.relationship-overlay) должна находиться в SVG ПОСЛЕ центральной идеи
    const svgEl = container.querySelector('svg.canvas-stage')!;
    const svgHtml = svgEl.innerHTML;
    expect(svgHtml.indexOf('relationship-overlay')).toBeGreaterThan(svgHtml.indexOf('AQAL 2.0'));

    // Масштаб 4-кнопочного пульта узла реагирует на canvasControlScale, а CSS-переменная — на uiControlScale
    const gizmoBefore =
      container.querySelector('.branch-target-gizmo')?.getAttribute('transform') ?? '';
    expect(gizmoBefore).toContain('scale(1.25)');
    expect(document.documentElement.style.getPropertyValue('--ui-control-scale')).toBe('1.15');

    await act(async () => {
      updateAppSettings({ uiControlScale: 1.35, canvasControlScale: 1.5 });
    });
    const gizmoAfter =
      container.querySelector('.branch-target-gizmo')?.getAttribute('transform') ?? '';
    expect(gizmoAfter).toContain('scale(1.5)');
    expect(document.documentElement.style.getPropertyValue('--ui-control-scale')).toBe('1.35');

    await act(async () => {
      resetAppSettings();
    });
  });

  it('показывает пространство сада InStream первым экраном при повторном визите, раскрывает 3-контурную полку путеводителей, меню «Среда и Архив», меню «⋯» и поддерживает поиск по «/»', async () => {
    resetAppSettings();
    const doc = createEmptyMapDocument('Архитектура продукта');
    await mapRepository.saveMap(doc, {});
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <DashboardView onOpenMap={() => {}} />
        </QueryClientProvider>,
      );
    });

    // Ждём загрузки карт из локального репозитория
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    // В режиме InStream по умолчанию активна верхняя парящая триада островов и Устье зарождения (без глухой левой стены)
    expect(container.querySelector('.instream-home-rail')).not.toBeNull();
    expect(container.querySelector('.instream-emergence-mouth')).not.toBeNull();
    expect(container.querySelector('.dashboard-sidebar')).toBeNull();
    expect(container.querySelector('.dashboard-main')).not.toBeNull();

    // Меню «Среда и Архив» объединяет Inflow и Preserve (включая бэкап .zip и local-first пояснение)
    const preserveTrigger = container.querySelector(
      '[data-testid="home-preserve-menu-trigger"]',
    ) as HTMLButtonElement;
    expect(preserveTrigger).not.toBeNull();
    await act(async () => {
      preserveTrigger.click();
    });
    expect(container.textContent).toContain('Карты хранятся в этом браузере');
    expect(container.textContent).toContain('Скачать резервную копию');
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label="Закрыть резервные копии"]')!.click();
    });

    // При повторном визите (когда карты уже есть) витрина шаблонов свёрнута — сразу видны карточки карт
    expect(container.querySelector('.dash-starter-shelf')).toBeNull();
    expect(container.querySelector('.maps-grid')).not.toBeNull();

    // Открываем 3-контурную полку кнопкой «Шаблоны и гайды» -> видим шаблоны, практики «Руки помнят» и примеры
    const templatesBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Шаблоны'),
    )!;
    await act(async () => {
      templatesBtn.click();
    });
    expect(container.querySelector('.dash-starter-shelf')).not.toBeNull();
    expect(container.textContent).toContain('Набросать идеи');

    const tabs = Array.from(
      container.querySelectorAll('.dash-starter-tab'),
    ) as HTMLButtonElement[];
    expect(tabs.length).toBe(3);
    expect(tabs[0]!.textContent).toContain('Создать по шаблону');
    expect(tabs[1]!.textContent).toContain('Практики «Руки помнят»');
    expect(tabs[2]!.textContent).toContain('Открыть пример');

    await act(async () => {
      tabs[2]!.click();
    });
    expect(container.textContent).toContain('Open-Source Product Launch');

    // Сворачиваем галерею обратно
    const collapseBtn = container.querySelector(
      '.dash-shelf-collapse-btn',
    ) as HTMLButtonElement;
    await act(async () => {
      collapseBtn.click();
    });
    expect(container.querySelector('.dash-starter-shelf')).toBeNull();

    // Меню «⋯» на карточке раскрывает сведения об узлах, переход на Горизонт и команду удаления
    const moreBtn = container.querySelector('.map-card-menu-btn') as HTMLButtonElement;
    expect(moreBtn).not.toBeNull();
    await act(async () => {
      moreBtn.click();
    });
    const popoverText = container.querySelector('.map-card-popover')?.textContent ?? '';
    expect(popoverText).toContain('узлов');
    expect(popoverText).toContain('Открыть Горизонт карты');
    expect(popoverText).toContain('Удалить карту');

    // Горячая клавиша «/» фокусирует строку поиска
    const searchInput = container.querySelector('.dash-search-input') as HTMLInputElement;
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
    });
    expect(document.activeElement).toBe(searchInput);

    // Переключение режима обзора библиотеки: Карты (grid) -> Топология (mycorrhiza) -> Список (list)
    const viewButtons = Array.from(
      container.querySelectorAll('.dash-view-btn'),
    ) as HTMLButtonElement[];
    expect(viewButtons.length).toBe(3);
    expect(viewButtons[0]!.textContent?.trim()).toBe('Карты');
    expect(viewButtons[1]!.textContent?.trim()).toBe('Топология');
    expect(viewButtons[2]!.textContent?.trim()).toBe('Список');
    await act(async () => {
      viewButtons[1]!.click();
    });
    expect(container.querySelector('[data-testid="mycorrhiza-constellation-view"]')).not.toBeNull();

    await act(async () => {
      viewButtons[2]!.click();
    });
    expect(container.querySelector('.maps-list-table')).not.toBeNull();
    expect(container.textContent).toContain('Архитектура продукта');

    window.localStorage.removeItem('mindmapix-library-layout-v1');
  });

  it('поддерживает кастомизируемую Fast-панель инструментов и автоскрытие основного тулбара при наведении на правый логотип', async () => {
    resetAppSettings();
    const editor = createEditorStore(createEmptyMapDocument('Тест Fast-панели'));

    const Wrapper: React.FC = () => {
      const [inspectorOpen, setInspectorOpen] = React.useState(false);
      const [outlineOpen, setOutlineOpen] = React.useState(false);
      const [historyOpen, setHistoryOpen] = React.useState(false);
      return (
        <div className="editor-map-pane">
          <EditorToolbars
            editor={editor}
            contextStrip={<div className="floating-panel editor-context-strip">Workspace</div>}
            inspectorOpen={inspectorOpen}
            outlineOpen={outlineOpen}
            historyOpen={historyOpen}
            onToggleInspector={() => setInspectorOpen((v) => !v)}
            onToggleOutline={() => setOutlineOpen((v) => !v)}
            onToggleHistory={() => setHistoryOpen((v) => !v)}
            onStartPresentation={() => {}}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {}}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {}}
            onExportSvg={() => {}}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
          />
        </div>
      );
    };

    await act(async () => {
      root.render(<Wrapper />);
    });

    // 1. В верхней шапке (InStream) нет дублей кнопок создания/Undo, а левый ящик пространственной памяти доступен из .topbar-left
    expect(
      container.querySelector('.topbar-left .instream-memory-trigger'),
    ).not.toBeNull();
    expect(
      Array.from(container.querySelectorAll<HTMLButtonElement>('.editor-top-rail button')).some(
        (b) => b.title.includes('Добавить органическую ветку'),
      ),
    ).toBe(false);

    // Нижний док объединяет базовое ядро создания (с брендированной кнопкой «+») и пользовательские Fast-кнопки без дубликатов
    const fastAnchor = container.querySelector('.fast-toolbar-anchor') as HTMLDivElement;
    expect(fastAnchor).not.toBeNull();
    expect(fastAnchor.classList.contains('dock-bottom')).toBe(true);
    const createHubButtons = container.querySelectorAll<HTMLButtonElement>(
      'button[data-dock-tool-id="tool-create"]',
    );
    expect(createHubButtons).toHaveLength(1);

    const nodesBefore = Object.keys(editor.store.state.doc.nodes).length;
    await act(async () => {
      createHubButtons[0]!.click();
    });
    const addBranchShelfBtn = container.querySelector(
      '[data-create-item="create-organic-branch"]',
    ) as HTMLButtonElement;
    expect(addBranchShelfBtn).not.toBeNull();
    await act(async () => {
      addBranchShelfBtn.click();
    });
    expect(Object.keys(editor.store.state.doc.nodes).length).toBe(nodesBefore + 1);

    // 2. Кастомайзер Fast-панели открывается, отстёгивает Fast-панель влево (оставляя ядро снизу), включает подписи и добавляет действие
    const customizeBtn = container.querySelector(
      '.fast-toolbar-customize-trigger',
    ) as HTMLButtonElement;
    expect(customizeBtn).not.toBeNull();
    await act(async () => {
      customizeBtn.click();
    });

    const popover = container.querySelector('.fast-toolbar-customizer-popover') as HTMLDivElement;
    expect(popover).not.toBeNull();

    const leftDockChip = Array.from(popover.querySelectorAll<HTMLButtonElement>('.popup-chip')).find(
      (b) => b.textContent?.includes('Слева'),
    )!;
    const labelsChip = Array.from(popover.querySelectorAll<HTMLButtonElement>('.popup-chip')).find(
      (b) => b.textContent?.includes('Подписи'),
    )!;
    await act(async () => {
      leftDockChip.click();
      labelsChip.click();
    });
    expect(fastAnchor.classList.contains('dock-left')).toBe(true);
    expect(container.querySelector('.canvas-core-dock-anchor')).not.toBeNull();
    expect(container.querySelectorAll('.fast-toolbar-btn-label').length).toBeGreaterThan(3);

    // Добавляем кнопку режима «Speed» из каталога в Fast-панель
    const speedCatalogItem = Array.from(
      popover.querySelectorAll<HTMLButtonElement>('.fast-catalog-item'),
    ).find((b) => b.textContent?.includes('Speed'))!;
    expect(speedCatalogItem.classList.contains('pinned')).toBe(false);
    await act(async () => {
      speedCatalogItem.click();
    });
    expect(speedCatalogItem.classList.contains('pinned')).toBe(true);

    // Кликаем по новой кнопке Speed на самой Fast-панели
    const speedFastBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.fast-toolbar-btn'),
    ).find((b) => b.title === 'Speed')!;
    await act(async () => {
      speedFastBtn.click();
    });
    expect(editor.store.state.doc.settings.viewMode).toBe('speed');

    // 3. Режим Дзен (автоскрытие верхней шапки) через меню «Вид и оформление» + показ при наведении на угловой логотип слева
    const topRail = container.querySelector('.editor-top-rail') as HTMLDivElement;
    expect(topRail.classList.contains('is-visible')).toBe(true);
    expect(container.querySelector('.brand-autohide-trigger')).toBeNull();
    // Фирменный логотип стоит слева как кнопка «Мои карты» в 1 клик (без дублирующего второго логотипа справа)
    expect(topRail.querySelector('.topbar-left .brand-home-btn')).not.toBeNull();
    expect(topRail.querySelector('.topbar-right .brand-logo-btn')).toBeNull();

    const rightPinToggleBtn = topRail.querySelector(
      '.topbar-right .header-pin-toggle-btn',
    ) as HTMLButtonElement;
    expect(rightPinToggleBtn).not.toBeNull();
    await act(async () => {
      rightPinToggleBtn.click();
    });

    // Шапка скрыта, а компактный угловой триггер слева и верхняя полоса-сенсор видны
    expect(topRail.classList.contains('is-autohidden')).toBe(true);
    expect(container.querySelector('.top-edge-autohide-sensor')).not.toBeNull();
    const hoverTrigger = container.querySelector('.brand-autohide-trigger') as HTMLDivElement;
    expect(hoverTrigger).not.toBeNull();

    // Наведение / фокус на угловой триггер раскрывает шапку со сплошным hover-коридором и явной кнопкой Pin («Закрепить»)
    const triggerBtn = hoverTrigger.querySelector('.brand-logo-btn') as HTMLButtonElement;
    await act(async () => {
      triggerBtn.focus();
    });
    expect(topRail.classList.contains('is-visible')).toBe(true);
    expect(topRail.classList.contains('is-autohide-corridor')).toBe(true);

    const leftPinRestoreBtn = topRail.querySelector(
      '.topbar-left .header-pin-restore-btn',
    ) as HTMLButtonElement;
    expect(leftPinRestoreBtn).not.toBeNull();
    expect(
      topRail.querySelector('.topbar-right .header-pin-toggle-btn.active'),
    ).not.toBeNull();

    // Клик по кнопке Pin («Закрепить») в раскрытом хедере фиксирует шапку постоянно
    await act(async () => {
      leftPinRestoreBtn.click();
    });
    expect(topRail.classList.contains('is-visible')).toBe(true);
    expect(topRail.classList.contains('is-autohide-corridor')).toBe(false);
    expect(container.querySelector('.brand-autohide-trigger')).toBeNull();

    await act(async () => {
      resetAppSettings();
    });
  });

  it('удаляет новую пустую ветку по Esc в InlineEditor, скрывает пустой инспектор на холсте и переносит настройки холста в AppSettingsModal', async () => {
    resetAppSettings();
    await act(async () => {
      updateAppSettings({ uiAppearance: 'dark' });
    });

    const editor = createEditorStore(createEmptyMapDocument('Local Mac'));
    let switchedToMapId: string | null = null;

    const Wrapper: React.FC = () => {
      const [inspectorOpen, setInspectorOpen] = React.useState(true);
      const [inspectorTab, setInspectorTab] = React.useState<InspectorTab>('style');
      const [settingsOpen, setSettingsOpen] = React.useState(false);
      return (
        <div className="editor-map-pane">
          <EditorToolbars
            editor={editor}
            currentWorkspace={{
              id: 'default',
              name: 'Основное пространство',
              icon: '📁',
              color: '#3b82f6',
            }}
            workspaceMaps={[
              { id: 'map-1', title: 'Local Mac' },
              { id: 'map-2', title: 'Архитектура VPN' },
            ]}
            currentMapId="map-1"
            onSwitchWorkspaceMap={(id) => {
              switchedToMapId = id;
            }}
            inspectorOpen={inspectorOpen}
            outlineOpen={false}
            onToggleInspector={() => setInspectorOpen((v) => !v)}
            onToggleOutline={() => {}}
            onStartPresentation={() => {}}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {}}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {}}
            onExportSvg={() => {}}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          <MindMapCanvas
            editor={editor}
            spacePressed={false}
            onOpenInspectorTab={setInspectorTab}
          />
          {inspectorOpen && (
            <NodeInspector
              editor={editor}
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              onClose={() => setInspectorOpen(false)}
            />
          )}
          <AppSettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            editor={editor}
          />
        </div>
      );
    };

    await act(async () => {
      root.render(<Wrapper />);
    });

    // 1. Встроенный переключатель карт пространства в topbar-left работает без лишней второй плашки
    expect(container.querySelector('.editor-context-strip')).toBeNull();
    const wsBtn = container.querySelector('.workspace-inline-pill') as HTMLButtonElement;
    expect(wsBtn).not.toBeNull();
    await act(async () => {
      wsBtn.click();
    });
    const mapOption = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.topbar-left .dropdown-item'),
    ).find((b) => b.textContent?.includes('Архитектура VPN'))!;
    expect(mapOption).toBeDefined();
    await act(async () => {
      mapOption.click();
    });
    expect(switchedToMapId).toBe('map-2');

    // 2. При сбросе выделения правый инспектор не маячит на холсте — настройки холста перенесены в «Настройки»
    await act(async () => {
      editor.selectNode(null);
    });
    expect(container.querySelector('.inspector-drawer')).toBeNull();

    const appearanceBtn = container.querySelector(
      'button[aria-label="Вид и оформление"]',
    ) as HTMLButtonElement;
    expect(appearanceBtn).not.toBeNull();
    await act(async () => {
      appearanceBtn.click();
    });
    const allSettingsItem = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.view-appearance-popover .dropdown-item'),
    ).find((b) => b.textContent?.includes('Все настройки'))!;
    expect(allSettingsItem).toBeDefined();
    await act(async () => {
      allSettingsItem.click();
    });

    const settingsDialog = container.querySelector('.app-settings-dialog') as HTMLElement;
    expect(settingsDialog).not.toBeNull();
    expect(settingsDialog.textContent).toContain('Холст и стиль текущей карты');
    expect(settingsDialog.textContent).toContain('Авто (по теме)');

    const bgInput = settingsDialog.querySelector(
      'input[aria-label="Цвет фона холста"]',
    ) as HTMLInputElement;
    expect(bgInput.value.toLowerCase()).toBe('#111622');

    const gentleChip = Array.from(
      settingsDialog.querySelectorAll<HTMLButtonElement>('.popup-chip'),
    ).find((b) => b.textContent === 'Пологий')!;
    await act(async () => {
      gentleChip.click();
    });
    expect(editor.store.state.doc.settings.branchSteepness).toBe(0.15);

    // Закрываем модальное окно настроек
    const doneBtn = Array.from(settingsDialog.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Готово'),
    )!;
    await act(async () => {
      doneBtn.click();
    });

    // 3. Создание новой ветки и нажатие Escape в InlineEditor удаляет пустую ветку (без ложного onBlur-коммита «Новая ветка»)
    const rootId = editor.store.state.doc.rootIds[0]!;
    const countBefore = Object.keys(editor.store.state.doc.nodes).length;
    let createdId = '';
    await act(async () => {
      createdId = editor.addChildNode(rootId, 'organic')!;
    });
    const inlineTextarea = container.querySelector(
      '.inline-editor-textarea',
    ) as HTMLTextAreaElement;
    expect(inlineTextarea).not.toBeNull();

    await act(async () => {
      inlineTextarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(container.querySelector('.inline-editor-textarea')).toBeNull();
    expect(editor.store.state.doc.nodes[createdId]).toBeUndefined();
    expect(Object.keys(editor.store.state.doc.nodes).length).toBe(countBefore);

    // 4. Групповое выделение 3 одноранговых веток показывает кнопки сортировки/сдвига по часовой и против часовой на холсте и в Инспекторе
    let b1 = '';
    let b2 = '';
    let b3 = '';
    await act(async () => {
      b1 = editor.addChildNode(rootId, 'organic', {
        position: { x: 240, y: -60 },
        text: 'В. Деплой',
        startEdit: false,
      })!;
      b2 = editor.addChildNode(rootId, 'organic', {
        position: { x: 240, y: 0 },
        text: 'А. Архитектура',
        startEdit: false,
      })!;
      b3 = editor.addChildNode(rootId, 'organic', {
        position: { x: 240, y: 60 },
        text: 'Б. Бэкенд',
        startEdit: false,
      })!;
      editor.setSelectedNodes([b1, b2, b3]);
    });

    const floatingBar = container.querySelector('.multi-select-floating-bar') as HTMLElement;
    expect(floatingBar).not.toBeNull();
    expect(floatingBar.textContent).toContain('↻ По часовой');
    expect(floatingBar.textContent).toContain('↺ Против час.');

    const sortCwBtn = Array.from(floatingBar.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('А→Я ↻'),
    )!;
    await act(async () => {
      sortCwBtn.click();
    });
    expect(editor.store.state.doc.nodes[b2]!.geometry.y).toBe(-60);
    expect(editor.store.state.doc.nodes[b3]!.geometry.y).toBe(0);
    expect(editor.store.state.doc.nodes[b1]!.geometry.y).toBe(60);

    const inspectorRotateCwBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.multi-select-inspector-card button'),
    ).find((b) => b.textContent?.includes('Сдвиг ↻'))!;
    expect(inspectorRotateCwBtn).toBeDefined();
    await act(async () => {
      inspectorRotateCwBtn.click();
    });
    // После сдвига по часовой Б. Бэкенд спустился вниз (+60), В. Деплой перешёл наверх (-60), А. Архитектура в центр (0)
    expect(editor.store.state.doc.nodes[b1]!.geometry.y).toBe(-60);
    expect(editor.store.state.doc.nodes[b2]!.geometry.y).toBe(0);
    expect(editor.store.state.doc.nodes[b3]!.geometry.y).toBe(60);

    await act(async () => {
      resetAppSettings();
    });
  });

  it('поддерживает сворачивание/разворачивание дерева: кнопки −/+N на холсте и в пульте узла, уровни дерева 1..3, рекурсивный Alt-фолдинг и подъём скрытого выделения', async () => {
    resetAppSettings();
    const doc = createEmptyMapDocument('Дерево релиза');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    let lvl1Id = '';
    let lvl2Id = '';
    let lvl3Id = '';
    await act(async () => {
      lvl1Id = editor.addChildNode(rootId, 'box', { text: 'Бэкенд', startEdit: false })!;
      lvl2Id = editor.addChildNode(lvl1Id, 'organic', { text: 'Авторизация', startEdit: false })!;
      lvl3Id = editor.addChildNode(lvl2Id, 'organic', { text: 'JWT Refresh', startEdit: false })!;
      editor.selectNode(rootId);
    });

    const Wrapper: React.FC = () => (
      <div className="editor-map-pane">
        <EditorToolbars
          editor={editor}
          inspectorOpen={false}
          outlineOpen={true}
          onToggleInspector={() => {}}
          onToggleOutline={() => {}}
          onStartPresentation={() => {}}
          onNavigateDashboard={() => {}}
          onCreateNewMap={() => {}}
          onOpenFileDialog={() => {}}
          onSaveOmx={() => {}}
          onExportSvg={() => {}}
          onExportPng={() => {}}
          onExportOpml={() => {}}
          onFitScreen={() => {}}
        />
        <MindMapCanvas
          editor={editor}
          spacePressed={false}
          onOpenInspectorTab={() => {}}
        />
        <OutlineDrawer editor={editor} onClose={() => {}} />
      </div>
    );

    await act(async () => {
      root.render(<Wrapper />);
    });

    // 1. По умолчанию у развёрнутых не-активных веток на развилке отображается нейтральный символ пульта (gizmo),
    // а при зажатом Alt он сменяется на инструмент сворачивания «−» (fold)
    const foldToggleLvl1 = container.querySelector(
      `[data-fold-toggle="${lvl1Id}"]`,
    ) as SVGGElement;
    expect(foldToggleLvl1).not.toBeNull();
    expect(foldToggleLvl1.getAttribute('data-fold-state')).toBe('expanded');
    expect(foldToggleLvl1.getAttribute('data-junction-mode')).toBe('gizmo');
    expect(foldToggleLvl1.querySelector('[data-junction-icon="gizmo"]')).not.toBeNull();
    expect(foldToggleLvl1.querySelector('[data-junction-icon="fold"]')).toBeNull();

    // Зажимаем Alt — иконка пульта на развилке сменяется на инструмент сворачивания «−»
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true }));
    });
    expect(foldToggleLvl1.getAttribute('data-junction-mode')).toBe('fold');
    expect(foldToggleLvl1.querySelector('[data-junction-icon="fold"]')).not.toBeNull();
    expect(foldToggleLvl1.querySelector('[data-junction-icon="gizmo"]')).toBeNull();

    // Клик с зажатым Alt по «−» на холсте сворачивает поддерево Бэкенд -> появляется бейдж +2
    await act(async () => {
      foldToggleLvl1.dispatchEvent(
        new MouseEvent('click', { bubbles: true, altKey: true }),
      );
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', altKey: false }));
    });
    expect(editor.store.state.doc.nodes[lvl1Id]!.collapsed).toBe(true);
    const collapsedBadgeLvl1 = container.querySelector(
      `[data-fold-toggle="${lvl1Id}"]`,
    ) as SVGGElement;
    expect(collapsedBadgeLvl1).not.toBeNull();
    expect(collapsedBadgeLvl1.getAttribute('data-fold-state')).toBe('collapsed');
    expect(collapsedBadgeLvl1.textContent).toContain('+2');

    // Клик по бейджу +2 разворачивает обратно -> снова нейтральный символ пульта
    await act(async () => {
      collapsedBadgeLvl1.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(editor.store.state.doc.nodes[lvl1Id]!.collapsed).toBe(false);
    const reopenedToggle = container.querySelector(
      `[data-fold-toggle="${lvl1Id}"]`,
    ) as SVGGElement;
    expect(reopenedToggle.getAttribute('data-junction-mode')).toBe('gizmo');

    // 2. При выделении ветки с детьми 5-я нижняя кнопка BranchTargetGizmo позволяет свернуть рекурсивно (Alt+Click)
    await act(async () => {
      editor.selectNode(lvl1Id);
    });
    const gizmoFoldOrb = container.querySelector('[data-gizmo-fold-orb="true"]') as SVGGElement;
    expect(gizmoFoldOrb).not.toBeNull();

    await act(async () => {
      gizmoFoldOrb.dispatchEvent(
        new MouseEvent('click', { bubbles: true, altKey: true }),
      );
    });
    expect(editor.store.state.doc.nodes[lvl1Id]!.collapsed).toBe(true);
    expect(editor.store.state.doc.nodes[lvl2Id]!.collapsed).toBe(true);

    // Обычный клик без Alt разворачивает только верхний узел lvl1Id, а вложенный lvl2Id остаётся свёрнутым (+1)
    const gizmoCollapsedOrb = container.querySelector(
      '[data-gizmo-fold-orb="true"]',
    ) as SVGGElement;
    expect(gizmoCollapsedOrb.textContent).toContain('+2');
    await act(async () => {
      gizmoCollapsedOrb.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(editor.store.state.doc.nodes[lvl1Id]!.collapsed).toBe(false);
    expect(editor.store.state.doc.nodes[lvl2Id]!.collapsed).toBe(true);

    // 3. Меню уровней дерева в нижней правой капсуле камеры (.zoom-bar): «Развернуть всю карту» -> затем «Уровень 1»
    const foldMenuBtn = container.querySelector(
      '.zoom-bar button[aria-label="Сворачивание и уровни дерева"]',
    ) as HTMLButtonElement;
    expect(foldMenuBtn).not.toBeNull();
    await act(async () => {
      foldMenuBtn.click();
    });
    const expandAllItem = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.zoom-bar .dropdown-item'),
    ).find((b) => b.textContent?.includes('Развернуть всю карту'))!;
    await act(async () => {
      expandAllItem.click();
    });
    expect(editor.store.state.doc.nodes[lvl2Id]!.collapsed).toBe(false);

    // Выделяем глубокий лист lvl3Id и сворачиваем дерево до Уровня 1 -> выделение автоматически поднимается к видимому предку lvl1Id!
    await act(async () => {
      editor.selectNode(lvl3Id);
      editor.collapseToLevel(1);
    });
    expect(editor.store.state.doc.nodes[rootId]!.collapsed).toBe(false);
    expect(editor.store.state.doc.nodes[lvl1Id]!.collapsed).toBe(true);
    expect(editor.store.state.selectedNodeId).toBe(lvl1Id);

    // Сворачивание самой Центральной идеи также поддерживается (например, для MultiMaps)
    await act(async () => {
      editor.expandAll();
      editor.toggleCollapse(rootId);
    });
    expect(editor.store.state.doc.nodes[rootId]!.collapsed).toBe(true);

    await act(async () => {
      editor.expandAll();
    });
    expect(editor.store.state.doc.nodes[rootId]!.collapsed).toBe(false);
    expect(editor.store.state.doc.nodes[lvl1Id]!.collapsed).toBe(false);
  });

  it('поддерживает панель «История»: прыжок по шагам ленты сессии и сохранение/восстановление/форк снимков версий', async () => {
    resetAppSettings();
    const doc = createEmptyMapDocument('Дорожная карта Q1');
    const rootId = doc.rootIds[0]!;
    await mapRepository.saveMap(doc);
    const editor = createEditorStore(doc);

    let b1Id = '';
    let b2Id = '';
    let b3Id = '';
    await act(async () => {
      b1Id = editor.addChildNode(rootId, 'organic', { text: 'Этап 1', startEdit: false })!;
      b2Id = editor.addChildNode(rootId, 'organic', { text: 'Этап 2', startEdit: false })!;
      b3Id = editor.addChildNode(rootId, 'box', { text: 'Этап 3', startEdit: false })!;
    });

    let forkedLabel: string | null = null;
    const Wrapper: React.FC = () => {
      const [historyOpen, setHistoryOpen] = React.useState(false);
      return (
        <div className="editor-map-pane">
          <EditorToolbars
            editor={editor}
            inspectorOpen={false}
            outlineOpen={false}
            historyOpen={historyOpen}
            onToggleInspector={() => {}}
            onToggleOutline={() => {}}
            onToggleHistory={() => setHistoryOpen((v) => !v)}
            onStartPresentation={() => {}}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {}}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {}}
            onExportSvg={() => {}}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
          />
          {historyOpen && (
            <HistoryDrawer
              editor={editor}
              onClose={() => setHistoryOpen(false)}
              onForkSnapshotAsMap={(snap) => {
                forkedLabel = snap.label;
              }}
            />
          )}
        </div>
      );
    };

    await act(async () => {
      root.render(<Wrapper />);
    });

    // 1. Открываем панель истории кнопкой в классическом тулбаре (или через вкладку памяти в InStream)
    await act(async () => {
      updateAppSettings({ headerUxParadigm: 'classic' });
    });
    const historyBtn = container.querySelector(
      'button[aria-label="История изменений"]',
    ) as HTMLButtonElement;
    expect(historyBtn).not.toBeNull();
    await act(async () => {
      historyBtn.click();
    });
    expect(container.querySelector('.history-drawer')).not.toBeNull();

    // 2. Прыжок назад по ленте сессии на шаг #1 (остаётся только Этап 1, Этап 2 и 3 уходят в future)
    const step1Btn = container.querySelector('[data-history-step="1"]') as HTMLButtonElement;
    expect(step1Btn).not.toBeNull();
    await act(async () => {
      step1Btn.click();
    });
    expect(editor.store.state.doc.nodes[b1Id]).toBeDefined();
    expect(editor.store.state.doc.nodes[b2Id]).toBeUndefined();
    expect(editor.store.state.doc.nodes[b3Id]).toBeUndefined();
    expect(editor.store.state.past).toHaveLength(1);
    expect(editor.store.state.future).toHaveLength(2);
    expect(
      container.querySelector('[data-history-step="3"]')?.getAttribute('data-history-status'),
    ).toBe('future');

    // Прыжок вперёд обратно к шагу #3 восстанавливает все ветки
    const step3Btn = container.querySelector('[data-history-step="3"]') as HTMLButtonElement;
    await act(async () => {
      step3Btn.click();
    });
    expect(editor.store.state.doc.nodes[b2Id]).toBeDefined();
    expect(editor.store.state.doc.nodes[b3Id]).toBeDefined();
    expect(editor.store.state.past).toHaveLength(3);
    expect(editor.store.state.future).toHaveLength(0);

    // 3. Сохраняем именованный снимок версии v1
    const snapInput = container.querySelector(
      'input[aria-label="Название снимка версии"]',
    ) as HTMLInputElement;
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    await act(async () => {
      nativeSetter?.call(snapInput, 'Релиз v1');
      snapInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const saveSnapBtn = container.querySelector('.history-save-btn') as HTMLButtonElement;
    await act(async () => {
      saveSnapBtn.click();
    });

    const savedList = await mapRepository.listSnapshots(doc.id);
    expect(savedList).toHaveLength(1);
    expect(savedList[0]!.label).toBe('Релиз v1');
    expect(savedList[0]!.kind).toBe('manual');
    expect(savedList[0]!.previewSvg).toContain('<svg');

    // Добавляем ещё одну ветку -> карточка снимка показывает diff (+1 нов.)
    let b4Id = '';
    await act(async () => {
      b4Id = editor.addChildNode(rootId, 'organic', { text: 'Эксперимент 4', startEdit: false })!;
    });
    const snapCard = container.querySelector(
      `[data-snapshot-id="${savedList[0]!.id}"]`,
    ) as HTMLElement;
    expect(snapCard).not.toBeNull();
    expect(snapCard.textContent).toContain('+1 нов.');

    // Форк снимка как новой карты
    const forkBtn = snapCard.querySelector('.history-action-secondary') as HTMLButtonElement;
    await act(async () => {
      forkBtn.click();
    });
    expect(forkedLabel).toBe('Релиз v1');

    // Неразрушающее восстановление снимка «Релиз v1» -> убирает Эксперимент 4, сохраняет автоснимок и откатывается 1 шагом Undo!
    const restoreBtn = snapCard.querySelector('.history-action-restore') as HTMLButtonElement;
    await act(async () => {
      restoreBtn.click();
    });
    expect(editor.store.state.doc.nodes[b4Id]).toBeUndefined();
    expect(editor.store.state.doc.nodes[b3Id]).toBeDefined();

    // Перед восстановлением автоматически создан страховочный автоснимок
    const afterRestoreSnaps = await mapRepository.listSnapshots(doc.id);
    expect(afterRestoreSnaps.length).toBe(2);
    expect(afterRestoreSnaps.some((s) => s.kind === 'auto')).toBe(true);

    // 1 Undo возвращает состояние с Экспериментом 4
    await act(async () => {
      editor.undo();
    });
    expect(editor.store.state.doc.nodes[b4Id]).toBeDefined();

    // Удаление карты очищает и её снимки
    await mapRepository.deleteMap(doc.id);
    expect(await mapRepository.listSnapshots(doc.id)).toHaveLength(0);
  });

  it('выделяет весь текст «Новая ветка» при создании дочерней ветки по Tab и автоматически раздвигает поддеревья без наложений', async () => {
    resetAppSettings();
    const doc = createEmptyMapDocument('План на 10 декабря');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    await act(async () => {
      root.render(
        <MindMapCanvas
          editor={editor}
          spacePressed={false}
          onOpenInspectorTab={() => {}}
        />,
      );
    });

    // Воспроизводим сценарий со скриншота:
    // Правое полушарие: «Работа» (СтримДонаты, Геккард -> Старбридж, Проверки) + «Дом-дача» (Помыть полы, Цветы -> Tab)
    let workId = '';
    let streamId = '';
    let gekkardId = '';
    let starbridgeId = '';
    let checksId = '';
    let dachaId = '';
    let floorsId = '';
    let flowersId = '';

    await act(async () => {
      workId = editor.addChildNode(rootId, 'organic', { text: 'Работа', startEdit: false })!;
      editor.addChildNode(rootId, 'organic', { text: 'Дом-Квартира', startEdit: false });
      dachaId = editor.addChildNode(rootId, 'organic', { text: 'Дом-дача', startEdit: false })!;

      streamId = editor.addChildNode(workId, 'organic', { text: 'СтримДонаты', startEdit: false })!;
      gekkardId = editor.addChildNode(workId, 'organic', { text: 'Геккард', startEdit: false })!;
      starbridgeId = editor.addChildNode(gekkardId, 'organic', { text: 'Старбридж', startEdit: false })!;
      checksId = editor.addChildNode(gekkardId, 'organic', { text: 'Проверки', startEdit: false })!;

      floorsId = editor.addChildNode(dachaId, 'organic', { text: 'Помыть полы', startEdit: false })!;
      flowersId = editor.addChildNode(dachaId, 'organic', { text: 'Цветы', startEdit: true })!;
    });

    // 1. Находясь внутри InlineEditor ветки «Цветы», нажимаем Tab -> создаётся «Новая ветка»
    //    и её текст-заглушка ДОЛЖЕН быть полностью выделен (selectionStart === 0, selectionEnd === length)!
    const flowersTextarea = container.querySelector(
      '.inline-editor-textarea',
    ) as HTMLTextAreaElement;
    expect(flowersTextarea).not.toBeNull();
    expect(flowersTextarea.value).toBe('Цветы');

    await act(async () => {
      flowersTextarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
      );
    });

    const newChildTextarea = container.querySelector(
      '.inline-editor-textarea',
    ) as HTMLTextAreaElement;
    expect(newChildTextarea).not.toBeNull();
    expect(newChildTextarea.value).toBe('Новая ветка');
    expect(newChildTextarea.selectionStart).toBe(0);
    expect(newChildTextarea.selectionEnd).toBe('Новая ветка'.length);

    // 1b. Нажатие Tab в InlineEditor на стилизованном БЛОКЕ (box) создаёт дочерний БЛОК с тем же стилем
    let styledBoxId = '';
    await act(async () => {
      editor.stopEditing();
      styledBoxId = editor.addChildNode(workId, 'box', {
        text: 'Стилизованный блок',
        startEdit: false,
      })!;
      editor.setFillColor(styledBoxId, '#13283c');
      editor.setBoxShape(styledBoxId, 'callout');
      editor.updateNodeStyle(styledBoxId, { fontSize: 20, bold: true });
      editor.startEditing(styledBoxId);
    });
    const boxTextarea = container.querySelector('.inline-editor-textarea') as HTMLTextAreaElement;
    expect(boxTextarea).not.toBeNull();
    await act(async () => {
      boxTextarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
      );
    });
    const boxTabChildId = editor.store.state.editingNodeId!;
    const boxTabChild = editor.store.state.doc.nodes[boxTabChildId]!;
    expect(boxTabChild.parentId).toBe(styledBoxId);
    expect(boxTabChild.kind).toBe('box');
    expect(boxTabChild.style.fillColor).toBe('#13283c');
    expect(boxTabChild.style.boxShape).toBe('callout');
    expect(boxTabChild.style.fontSize).toBe(20);
    expect(boxTabChild.style.bold).toBe(true);
    await act(async () => {
      editor.cancelEditing();
      editor.deleteNodes([styledBoxId]);
    });

    // 2. Проверяем отсутствие наложений между всеми соседними поддеревьями (и на уровне корня, и внутри веток)
    const curDoc = editor.store.state.doc;
    const workBounds = measureVisibleSubtreeBoundsY(curDoc, workId);
    const dachaBounds = measureVisibleSubtreeBoundsY(curDoc, dachaId);
    // Оба в правом полушарии: одно поддерево строго выше другого без пересечения!
    const upperRoot = workBounds.minY <= dachaBounds.minY ? workBounds : dachaBounds;
    const lowerRoot = workBounds.minY <= dachaBounds.minY ? dachaBounds : workBounds;
    expect(upperRoot.maxY + 18).toBeLessThanOrEqual(lowerRoot.minY);

    const streamBounds = measureVisibleSubtreeBoundsY(curDoc, streamId);
    const gekkardBounds = measureVisibleSubtreeBoundsY(curDoc, gekkardId);
    const upperWork = streamBounds.minY <= gekkardBounds.minY ? streamBounds : gekkardBounds;
    const lowerWork = streamBounds.minY <= gekkardBounds.minY ? gekkardBounds : streamBounds;
    expect(upperWork.maxY + 12).toBeLessThanOrEqual(lowerWork.minY);

    const floorsBounds = measureVisibleSubtreeBoundsY(curDoc, floorsId);
    const flowersBounds = measureVisibleSubtreeBoundsY(curDoc, flowersId);
    const upperDacha = floorsBounds.minY <= flowersBounds.minY ? floorsBounds : flowersBounds;
    const lowerDacha = floorsBounds.minY <= flowersBounds.minY ? flowersBounds : floorsBounds;
    expect(upperDacha.maxY + 12).toBeLessThanOrEqual(lowerDacha.minY);

    const starBounds = measureVisibleSubtreeBoundsY(curDoc, starbridgeId);
    const checksBounds = measureVisibleSubtreeBoundsY(curDoc, checksId);
    const upperGek = starBounds.minY <= checksBounds.minY ? starBounds : checksBounds;
    const lowerGek = starBounds.minY <= checksBounds.minY ? checksBounds : starBounds;
    expect(upperGek.maxY + 12).toBeLessThanOrEqual(lowerGek.minY);

    // 3. Добавление соседа (Enter) к ветке «Геккард» с дочерними узлами тоже не допускает наложений
    let newSiblingId = '';
    await act(async () => {
      editor.stopEditing();
      newSiblingId = editor.addSiblingNode(gekkardId, false)!;
    });
    const afterSiblingDoc = editor.store.state.doc;
    const gekAfter = measureVisibleSubtreeBoundsY(afterSiblingDoc, gekkardId);
    const sibBounds = measureVisibleSubtreeBoundsY(afterSiblingDoc, newSiblingId);
    expect(gekAfter.maxY + 12).toBeLessThanOrEqual(sibBounds.minY);

    const workAfter = measureVisibleSubtreeBoundsY(afterSiblingDoc, workId);
    const dachaAfter = measureVisibleSubtreeBoundsY(afterSiblingDoc, dachaId);
    const upperAfter = workAfter.minY <= dachaAfter.minY ? workAfter : dachaAfter;
    const lowerAfter = workAfter.minY <= dachaAfter.minY ? dachaAfter : workAfter;
    expect(upperAfter.maxY + 18).toBeLessThanOrEqual(lowerAfter.minY);
  });

  it('в Speed-режиме рендерит капсулы и 5-кнопочный пульт ветки по разные стороны от внешнего торца без перекрытия текста', async () => {
    const editor = createEditorStore(createEmptyMapDocument('План на 10 декабря'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const workId = editor.addChildNode(rootId, 'organic', {
      position: { x: -420, y: -180 },
      text: 'Работа',
      startEdit: false,
    })!;
    editor.addChildNode(workId, 'organic', {
      position: { x: -600, y: -220 },
      text: 'СтримДонаты',
      startEdit: false,
    });

    editor.setViewMode('speed');
    // Крутая вертикальная дуга C2 (как на пользовательском скриншоте)
    editor.updateControlPoint(workId, 1, { x: -350, y: -560 });
    editor.selectNode(workId);

    await act(async () => {
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    const workX = editor.store.state.doc.nodes[workId]!.geometry.x;
    const pillRect = container.querySelector(
      `[data-speed-pill-node="${workId}"] rect`,
    ) as SVGRectElement;
    expect(pillRect).not.toBeNull();

    const pillLeft = Number(pillRect.getAttribute('x'));
    const pillWidth = Number(pillRect.getAttribute('width'));
    // В левом полушарии капсула лежит СПРАВА от внешнего торца workX ([workX, workX + pillWidth])
    expect(pillLeft).toBeCloseTo(workX, 2);
    expect(pillLeft + pillWidth).toBeGreaterThan(workX + 70);

    // А пульт BranchTargetGizmo раскрывается СЛЕВА от workX и не наезжает на текст капсулы «Работа»
    const gizmoGroup = container.querySelector('.branch-target-gizmo') as SVGGElement;
    expect(gizmoGroup).not.toBeNull();
    const hubMatch = gizmoGroup.getAttribute('transform')?.match(/translate\(([-\d.]+),/);
    expect(hubMatch).not.toBeNull();
    const hubX = Number(hubMatch![1]);
    expect(hubX).toBeLessThan(pillLeft);

    const addBranchOrb = gizmoGroup.querySelector('.bt-orb-organic') as SVGGElement;
    expect(addBranchOrb).not.toBeNull();
    const orbMatch = addBranchOrb.getAttribute('transform')?.match(/translate\(([-\d.]+),/);
    expect(orbMatch).not.toBeNull();
    expect(Number(orbMatch![1])).toBeLessThan(0);
  });

  it('по умолчанию двигает холст по пустому фону (macOS 3 пальца / ЛКМ), зажатым колёсиком, 3 пальцами TouchEvent и Пробел+ЛКМ, а рамку выделения рисует через Shift + таскание или инструмент «Рамка»', async () => {
    const editor = createEditorStore(createEmptyMapDocument('Свободный холст и жесты'));
    expect(editor.store.state.canvasTool).toBe('pan');

    const rootId = editor.store.state.doc.rootIds[0]!;
    const rightA = editor.addChildNode(rootId, 'organic', {
      position: { x: 240, y: -90 },
      text: 'Правая А',
      startEdit: false,
    })!;
    const rightBox = editor.addChildNode(rootId, 'box', {
      position: { x: 260, y: 80 },
      text: 'Правый Блок',
      startEdit: false,
    })!;
    const leftBranch = editor.addChildNode(rootId, 'organic', {
      position: { x: -250, y: -40 },
      text: 'Левая ветка',
      startEdit: false,
    })!;
    const relId = editor.addRelationship(rightA, rightBox, 'Связь А→Б');
    editor.setViewport({ x: 0, y: 0, zoom: 1 });
    editor.selectNode(null);

    const Harness: React.FC<{ space?: boolean }> = ({ space = false }) => (
      <div className="editor-map-pane">
        <EditorToolbars
          editor={editor}
          inspectorOpen={false}
          outlineOpen={false}
          onToggleInspector={() => {}}
          onToggleOutline={() => {}}
          onStartPresentation={() => {}}
          onNavigateDashboard={() => {}}
          onCreateNewMap={() => {}}
          onOpenFileDialog={() => {}}
          onSaveOmx={() => {}}
          onExportSvg={() => {}}
          onExportPng={() => {}}
          onExportOpml={() => {}}
          onFitScreen={() => {}}
        />
        <MindMapCanvas editor={editor} spacePressed={space} onOpenInspectorTab={() => {}} />
      </div>
    );

    await act(async () => {
      root.render(<Harness space={false} />);
    });

    // 1. В нижнем доке по умолчанию активна кнопка свободного холста («Режим панорамирования холста»), без лишней полки в покое
    const panToolBtn = container.querySelector(
      'button[aria-label="Режим панорамирования холста"]',
    ) as HTMLButtonElement;
    const selectToolBtn = container.querySelector(
      'button[aria-label="Режим выделения ветвей"]',
    ) as HTMLButtonElement;
    expect(panToolBtn).not.toBeNull();
    expect(selectToolBtn).not.toBeNull();
    expect(panToolBtn.getAttribute('aria-pressed')).toBe('true');
    expect(selectToolBtn.getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('.dock-context-shelf')).toBeNull();

    const svgEl = container.querySelector('svg.canvas-stage') as SVGSVGElement;

    // 1B. Таскание по пустому фону без Shift (включая системное «Перетягивание тремя пальцами» macOS) плавно двигает холст и НЕ вызывает рамку выделения
    await act(async () => {
      svgEl.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 100,
          clientY: 100,
        }),
      );
    });
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 165,
          clientY: 140,
        }),
      );
    });
    expect(container.querySelector('[data-testid="canvas-marquee-rect"]')).toBeNull();
    expect(editor.store.state.doc.viewport.x).toBe(65);
    expect(editor.store.state.doc.viewport.y).toBe(40);
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 165,
          clientY: 140,
        }),
      );
      editor.setViewport({ x: 0, y: 0, zoom: 1 });
    });

    // 2. Shift + таскание по пустому фону рисует рамку выделения, выделяет правые ветви и связь, НЕ сдвигая камеру
    await act(async () => {
      svgEl.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          shiftKey: true,
          clientX: 120,
          clientY: -160,
        }),
      );
    });
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          button: 0,
          shiftKey: true,
          clientX: 380,
          clientY: 160,
        }),
      );
    });

    // Во время протягивания рамка отображается на холсте, а попавшие объекты уже подсвечены
    expect(container.querySelector('[data-testid="canvas-marquee-rect"]')).not.toBeNull();
    expect(editor.store.state.doc.viewport.x).toBe(0);
    expect(editor.store.state.doc.viewport.y).toBe(0);
    expect(editor.store.state.selectedNodeIds).toContain(rightA);
    expect(editor.store.state.selectedNodeIds).toContain(rightBox);
    expect(editor.store.state.selectedNodeIds).not.toContain(leftBranch);
    expect(editor.store.state.selectedNodeIds).not.toContain(rootId);
    expect(editor.store.state.selectedRelIds).toEqual([relId]);

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          button: 0,
          shiftKey: true,
          clientX: 380,
          clientY: 160,
        }),
      );
    });
    expect(container.querySelector('[data-testid="canvas-marquee-rect"]')).toBeNull();

    // Повторный Shift + ЛКМ рамка по левой ветке добавляет её к текущему выделению
    await act(async () => {
      svgEl.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          shiftKey: true,
          clientX: -340,
          clientY: -120,
        }),
      );
    });
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          button: 0,
          shiftKey: true,
          clientX: -140,
          clientY: 40,
        }),
      );
    });
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          button: 0,
          shiftKey: true,
          clientX: -140,
          clientY: 40,
        }),
      );
    });
    expect(editor.store.state.selectedNodeIds).toEqual(
      expect.arrayContaining([rightA, rightBox, leftBranch]),
    );

    // 2B. Включение инструмента «Рамка выделения» в нижнем доке позволяет тянуть рамку без Shift
    await act(async () => {
      selectToolBtn.click();
    });
    expect(editor.store.state.canvasTool).toBe('select');
    expect(svgEl.classList.contains('select-mode')).toBe(true);
    await act(async () => {
      panToolBtn.click();
    });
    expect(editor.store.state.canvasTool).toBe('pan');

    // 3. Панорамирование зажатым колёсиком мыши (button === 1) работает даже поверх узла и не сбрасывает выделение
    const boxGroup = Array.from(svgEl.querySelectorAll('text')).find((t) =>
      t.textContent?.includes('Правый Блок'),
    )!;
    const savedSelection = [...editor.store.state.selectedNodeIds];
    await act(async () => {
      boxGroup.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 1,
          clientX: 200,
          clientY: 200,
        }),
      );
    });
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          button: 1,
          clientX: 275,
          clientY: 245,
        }),
      );
    });
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          button: 1,
          clientX: 275,
          clientY: 245,
        }),
      );
    });
    expect(editor.store.state.doc.viewport.x).toBe(75);
    expect(editor.store.state.doc.viewport.y).toBe(45);
    expect(editor.store.state.selectedNodeIds).toEqual(savedSelection);

    // 4. Панорамирование тремя пальцами (TouchEvent с 3 касаниями)
    const dispatchThreeTouches = (type: string, touches: Array<{ clientX: number; clientY: number }>) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'touches', { value: touches });
      svgEl.dispatchEvent(ev);
    };

    await act(async () => {
      dispatchThreeTouches('touchstart', [
        { clientX: 100, clientY: 100 },
        { clientX: 130, clientY: 100 },
        { clientX: 160, clientY: 100 },
      ]);
      dispatchThreeTouches('touchmove', [
        { clientX: 140, clientY: 130 },
        { clientX: 170, clientY: 130 },
        { clientX: 200, clientY: 130 },
      ]);
      dispatchThreeTouches('touchend', []);
    });
    expect(editor.store.state.doc.viewport.x).toBe(75 + 40);
    expect(editor.store.state.doc.viewport.y).toBe(45 + 30);
    expect(editor.store.state.selectedNodeIds).toEqual(savedSelection);

    // 5. Панорамирование ЛКМ с зажатым Пробелом (spacePressed = true)
    await act(async () => {
      root.render(<Harness space={true} />);
    });
    expect(svgEl.classList.contains('pan-ready')).toBe(true);

    await act(async () => {
      boxGroup.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 300,
          clientY: 300,
        }),
      );
    });
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 250,
          clientY: 320,
        }),
      );
    });
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 250,
          clientY: 320,
        }),
      );
    });
    expect(editor.store.state.doc.viewport.x).toBe(115 - 50);
    expect(editor.store.state.doc.viewport.y).toBe(75 + 20);

    // 6. Колёсико мыши и скролл двумя пальцами без Ctrl/Cmd МАСШТАБИРУЮТ холст (а не сдвигают его)
    await act(async () => {
      root.render(<Harness space={false} />);
      editor.setViewport({ x: 100, y: 80, zoom: 1 });
    });
    await act(async () => {
      svgEl.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaY: -100,
          ctrlKey: false,
          clientX: 100,
          clientY: 80,
        }),
      );
    });
    const zoomAfterWheelIn = editor.store.state.doc.viewport.zoom;
    expect(zoomAfterWheelIn).toBeGreaterThan(1.15);
    // Поскольку курсор находился ровно в начале координат мира (local = viewport = (100, 80)), сдвига панорамы нет
    expect(editor.store.state.doc.viewport.x).toBeCloseTo(100, 4);
    expect(editor.store.state.doc.viewport.y).toBeCloseTo(80, 4);

    // 7. Жест двумя пальцами (TouchEvent с 2 касаниями) масштабирует холст относительно центра между пальцами
    const dispatchTouches = (
      target: Element,
      type: string,
      touches: Array<{ clientX: number; clientY: number }>,
    ) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'touches', { value: touches });
      target.dispatchEvent(ev);
    };

    await act(async () => {
      editor.setViewport({ x: 150, y: 120, zoom: 1 });
      dispatchTouches(svgEl, 'touchstart', [
        { clientX: 100, clientY: 120 },
        { clientX: 200, clientY: 120 },
      ]);
      dispatchTouches(svgEl, 'touchmove', [
        { clientX: 75, clientY: 120 },
        { clientX: 225, clientY: 120 },
      ]);
      dispatchTouches(svgEl, 'touchend', []);
    });
    expect(editor.store.state.doc.viewport.zoom).toBeCloseTo(1.5, 2);
    expect(editor.store.state.doc.viewport.x).toBeCloseTo(150, 4);
    expect(editor.store.state.doc.viewport.y).toBeCloseTo(120, 4);

    // 8. Отрыв пальцев после панорамирования 3 пальцами (3 -> 2 -> 0) не вызывает ложного скачка зума
    await act(async () => {
      editor.setViewport({ x: 0, y: 0, zoom: 1 });
      dispatchTouches(svgEl, 'touchstart', [
        { clientX: 100, clientY: 100 },
        { clientX: 130, clientY: 100 },
        { clientX: 160, clientY: 100 },
      ]);
      dispatchTouches(svgEl, 'touchmove', [
        { clientX: 120, clientY: 110 },
        { clientX: 150, clientY: 110 },
        { clientX: 180, clientY: 110 },
      ]);
      // Один палец оторвался раньше двух других
      dispatchTouches(svgEl, 'touchend', [
        { clientX: 120, clientY: 110 },
        { clientX: 180, clientY: 110 },
      ]);
      dispatchTouches(svgEl, 'touchmove', [
        { clientX: 80, clientY: 110 },
        { clientX: 240, clientY: 110 },
      ]);
      dispatchTouches(svgEl, 'touchend', []);
    });
    expect(editor.store.state.doc.viewport.x).toBe(20);
    expect(editor.store.state.doc.viewport.y).toBe(10);
    expect(editor.store.state.doc.viewport.zoom).toBe(1);

    // 9. Единый закон жестов в режимах «Поток / Пузыри» (FastCaptureView) и «Радиус» (RadialMapView):
    // таскание по пустому фону (macOS 3 пальца / ЛКМ), Пробел+ЛКМ, зажатое колёсико и 3 пальца двигают сцену; колесо зумит
    const readStageTransform = (svg: SVGSVGElement) =>
      svg.querySelector('g')?.getAttribute('transform') ?? '';

    for (const renderMode of [
      (sp: boolean) => <FastCaptureView editor={editor} spacePressed={sp} />,
      (sp: boolean) => <RadialMapView editor={editor} spacePressed={sp} />,
    ]) {
      await act(async () => {
        root.render(renderMode(false));
      });
      const modeSvg = container.querySelector('svg.canvas-stage') as SVGSVGElement;
      const initialTf = readStageTransform(modeSvg);

      // Таскание по пустому фону сцены (включая системное «Перетягивание тремя пальцами» macOS) панорамирует сцену
      await act(async () => {
        modeSvg.dispatchEvent(
          new MouseEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: 200,
            clientY: 200,
          }),
        );
        window.dispatchEvent(
          new MouseEvent('pointermove', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: 260,
            clientY: 240,
          }),
        );
        window.dispatchEvent(
          new MouseEvent('pointerup', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: 260,
            clientY: 240,
          }),
        );
      });
      const afterBgPanTf = readStageTransform(modeSvg);
      expect(afterBgPanTf).not.toBe(initialTf);

      // Колёсико без Ctrl масштабирует сцену
      await act(async () => {
        modeSvg.dispatchEvent(
          new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: -100,
            clientX: 300,
            clientY: 250,
          }),
        );
      });
      const afterWheelTf = readStageTransform(modeSvg);
      expect(afterWheelTf).not.toBe(afterBgPanTf);

      // Зажатое колёсико (button === 1), 3 пальца и Пробел + ЛКМ панорамируют сцену
      await act(async () => {
        modeSvg.dispatchEvent(
          new MouseEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            button: 1,
            clientX: 200,
            clientY: 200,
          }),
        );
        window.dispatchEvent(
          new MouseEvent('pointermove', {
            bubbles: true,
            cancelable: true,
            button: 1,
            clientX: 240,
            clientY: 230,
          }),
        );
        window.dispatchEvent(
          new MouseEvent('pointerup', {
            bubbles: true,
            cancelable: true,
            button: 1,
            clientX: 240,
            clientY: 230,
          }),
        );
      });
      const afterMmbTf = readStageTransform(modeSvg);
      expect(afterMmbTf).not.toBe(afterWheelTf);

      await act(async () => {
        dispatchTouches(modeSvg, 'touchstart', [
          { clientX: 100, clientY: 100 },
          { clientX: 120, clientY: 100 },
          { clientX: 140, clientY: 100 },
        ]);
        dispatchTouches(modeSvg, 'touchmove', [
          { clientX: 130, clientY: 125 },
          { clientX: 150, clientY: 125 },
          { clientX: 170, clientY: 125 },
        ]);
        dispatchTouches(modeSvg, 'touchend', []);
      });
      const after3FingerTf = readStageTransform(modeSvg);
      expect(after3FingerTf).not.toBe(afterMmbTf);

      await act(async () => {
        root.render(renderMode(true));
      });
      const spaceSvg = container.querySelector('svg.canvas-stage') as SVGSVGElement;
      await act(async () => {
        spaceSvg.dispatchEvent(
          new MouseEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: 300,
            clientY: 300,
          }),
        );
        window.dispatchEvent(
          new MouseEvent('pointermove', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: 270,
            clientY: 320,
          }),
        );
        window.dispatchEvent(
          new MouseEvent('pointerup', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: 270,
            clientY: 320,
          }),
        );
      });
      expect(readStageTransform(spaceSvg)).not.toBe(after3FingerTf);
    }
  });

  it('при редактировании текста блока занимает всё его внутреннее пространство без вложенных рамок и внешнего пунктира', async () => {
    const editor = createEditorStore(createEmptyMapDocument('Блоки'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const boxId = editor.addChildNode(rootId, 'box', {
      position: { x: 280, y: -40 },
      text: 'Новый блок',
      startEdit: false,
    })!;
    editor.setViewport({ x: 400, y: 300, zoom: 1.5 });
    editor.startEditing(boxId);

    await act(async () => {
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    const overlay = container.querySelector('.inline-editor-overlay') as HTMLDivElement;
    expect(overlay).not.toBeNull();
    expect(overlay.classList.contains('is-in-shape')).toBe(true);
    expect(overlay.getAttribute('data-inline-editor-mode')).toBe('in-shape');

    const boxNode = editor.store.state.doc.nodes[boxId]!;
    const expectedW = ((boxNode.geometry.width ?? 180) - 6) * 1.5;
    const expectedH = ((boxNode.geometry.height ?? 42) - 6) * 1.5;
    expect(Number.parseFloat(overlay.style.width)).toBeCloseTo(expectedW, 1);
    expect(Number.parseFloat(overlay.style.height)).toBeCloseTo(expectedH, 1);

    const textarea = overlay.querySelector('.inline-editor-textarea') as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();
    expect(textarea.classList.contains('is-in-shape')).toBe(true);
    expect(textarea.style.width).toBe('100%');

    // Во время редактирования вокруг самого блока не рисуется внешний пунктирный контур выделения
    const dashedSelectionPaths = Array.from(
      container.querySelectorAll<SVGPathElement>('svg.canvas-stage path[stroke="#0284c7"]'),
    );
    expect(dashedSelectionPaths).toHaveLength(0);
  });

  it('сливает контекстную панель с иконкой активного инструмента в доке единым перетекающим SVG-силуэтом', async () => {
    // 1. Геометрия контура слияния: L-силуэт для крайней левой кнопки (neckLeft = 0) и T-силуэт с двумя вогнутыми галтелями для кнопки внутри дока
    const lPath = buildFusedDockShelfPath({
      shelfWidth: 560,
      shelfHeight: 42,
      neckLeft: 0,
      neckWidth: 36,
      totalHeight: 88,
    });
    expect(lPath).toContain('L 0 12'); // прямая непрерывная левая стенка
    expect(lPath).toContain('0 0 0 36 50'); // правая вогнутая галтель (sweep = 0)

    const tPath = buildFusedDockShelfPath({
      shelfWidth: 420,
      shelfHeight: 42,
      neckLeft: 120,
      neckWidth: 78,
      totalHeight: 88,
    });
    const concaveArcs = tPath.match(/A [\d.]+ [\d.]+ 0 0 0/g) ?? [];
    expect(concaveArcs).toHaveLength(2); // две вогнутые галтели слева и справа от кнопки

    expect(
      computeShelfLeftOffset({
        btnLeftInBar: 7,
        btnWidth: 36,
        shelfWidth: 560,
        barLeftOnScreen: 320,
        viewportWidth: 1440,
      }),
    ).toBe(7);

    // 2. DOM-интеграция: при выделении 3 узлов контекстная панель вырастает непосредственно над tool-select,
    // а при включении другого инструмента («Панорама» / «Листки») перетекает над его иконкой
    const editor = createEditorStore(createEmptyMapDocument('Слияние панелей'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const n1 = editor.addChildNode(rootId, 'organic', {
      position: { x: 240, y: -60 },
      text: 'Ветка В',
      startEdit: false,
    })!;
    const n2 = editor.addChildNode(rootId, 'organic', {
      position: { x: 240, y: 0 },
      text: 'Ветка А',
      startEdit: false,
    })!;
    const n3 = editor.addChildNode(rootId, 'organic', {
      position: { x: 240, y: 60 },
      text: 'Ветка Б',
      startEdit: false,
    })!;

    await act(async () => {
      root.render(
        <div className="editor-map-pane">
          <EditorToolbars
            editor={editor}
            inspectorOpen={false}
            outlineOpen={false}
            onToggleInspector={() => {}}
            onToggleOutline={() => {}}
            onStartPresentation={() => {}}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {}}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {}}
            onExportSvg={() => {}}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
          />
          <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />
        </div>,
      );
    });

    const barEl = container.querySelector('.fast-toolbar-bar.horizontal') as HTMLDivElement;
    const selectBtn = barEl.querySelector('[data-dock-tool-id="tool-select"]') as HTMLButtonElement;
    const panBtn = barEl.querySelector('[data-dock-tool-id="tool-pan"]') as HTMLButtonElement;
    expect(barEl).not.toBeNull();
    expect(selectBtn).not.toBeNull();
    expect(panBtn).not.toBeNull();

    // Мокаем реальные экранные прямоугольники дока и кнопок в jsdom для проверки SVG-силуэта слияния
    barEl.getBoundingClientRect = () =>
      ({
        left: 300,
        top: 740,
        right: 920,
        bottom: 786,
        width: 620,
        height: 46,
        x: 300,
        y: 740,
        toJSON: () => ({}),
      }) as DOMRect;
    panBtn.getBoundingClientRect = () =>
      ({
        left: 307,
        top: 745,
        right: 343,
        bottom: 781,
        width: 36,
        height: 36,
        x: 307,
        y: 745,
        toJSON: () => ({}),
      }) as DOMRect;
    selectBtn.getBoundingClientRect = () =>
      ({
        left: 346,
        top: 745,
        right: 382,
        bottom: 781,
        width: 36,
        height: 36,
        x: 346,
        y: 745,
        toJSON: () => ({}),
      }) as DOMRect;

    const origGetBCR = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.classList?.contains('dock-context-shelf')) {
        return {
          left: 307,
          top: 692,
          right: 867,
          bottom: 734,
          width: 560,
          height: 42,
          x: 307,
          y: 692,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return origGetBCR.call(this);
    };

    try {
      // В состоянии покоя свободного холста ('pan') лишней полки над доком нет
      expect(container.querySelector('.dock-context-shelf')).toBeNull();

      await act(async () => {
        editor.setSelectedNodes([n1, n2, n3]);
      });

      const shelfEl = container.querySelector('.dock-context-shelf') as HTMLDivElement;
      expect(shelfEl).not.toBeNull();
      expect(shelfEl.getAttribute('data-anchor-tool-id')).toBe('tool-select');
      expect(shelfEl.textContent).toContain('Выбрано узлов: 3');
      expect(shelfEl.textContent).toContain('1. 2. 3. Пронумеровать');
      expect(selectBtn.classList.contains('is-shelf-origin')).toBe(true);
      expect(barEl.classList.contains('has-fused-shelf')).toBe(true);

      const svgPath = shelfEl.querySelector('.dock-fused-silhouette-svg path') as SVGPathElement;
      expect(svgPath).not.toBeNull();

      // При сбросе выделения и включении инструмента «Рамка выделения» полка подсказки вырастает над tool-select,
      // а возврат в свободный холст ('pan') убирает полку
      await act(async () => {
        editor.selectNode(null);
        selectBtn.click();
      });
      const selectShelf = container.querySelector('.dock-context-shelf') as HTMLDivElement;
      expect(selectShelf).not.toBeNull();
      expect(selectShelf.getAttribute('data-anchor-tool-id')).toBe('tool-select');
      expect(selectShelf.textContent).toContain('Рамка выделения');
      expect(selectBtn.classList.contains('is-shelf-origin')).toBe(true);

      await act(async () => {
        panBtn.click();
      });
      expect(container.querySelector('.dock-context-shelf')).toBeNull();
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origGetBCR;
    }
  });

  it('раскрывает при наведении на брендированную кнопку «+» слитую панель (Ветка, Блок, Центральная идея, Заметка) и центрирует холст по созданному объекту', async () => {
    registerBuiltinPlugins();
    const editor = createEditorStore(createEmptyMapDocument('Центрирование при создании'));
    // Смещаем камеру далеко в сторону, чтобы проверить точное центрирование после создания каждого типа объекта
    editor.setViewport({ x: -900, y: -700, zoom: 1.25 });

    await act(async () => {
      root.render(
        <div className="editor-map-pane">
          <EditorToolbars
            editor={editor}
            inspectorOpen={false}
            outlineOpen={false}
            onToggleInspector={() => {}}
            onToggleOutline={() => {}}
            onStartPresentation={() => {}}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {}}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {}}
            onExportSvg={() => {}}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
          />
          <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />
        </div>,
      );
    });

    const createBtn = container.querySelector(
      'button[data-dock-tool-id="tool-create"]',
    ) as HTMLButtonElement;
    expect(createBtn).not.toBeNull();
    // 4 прежних отдельных кнопки свёрнуты в единый брендированный «+»
    expect(container.querySelector('.sticky-dock-split-pill')).toBeNull();
    expect(container.querySelector('[data-dock-context-shelf="create-hub-context"]')).toBeNull();

    // 1. Наведение (pointerover) на «+» раскрывает слитую дочернюю панель прямо над кнопкой «+» со всеми 4 инструментами
    await act(async () => {
      createBtn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    });

    const createShelf = container.querySelector(
      '[data-dock-context-shelf="create-hub-context"]',
    ) as HTMLDivElement;
    expect(createShelf).not.toBeNull();
    expect(createShelf.getAttribute('data-anchor-tool-id')).toBe('tool-create');
    expect(createBtn.classList.contains('is-shelf-origin')).toBe(true);

    const organicBtn = createShelf.querySelector(
      '[data-create-item="create-organic-branch"]',
    ) as HTMLButtonElement;
    const boxBtn = createShelf.querySelector(
      '[data-create-item="create-box-branch"]',
    ) as HTMLButtonElement;
    const centralBtn = createShelf.querySelector(
      '[data-create-item="create-central-idea"]',
    ) as HTMLButtonElement;
    const noteBtn = createShelf.querySelector(
      '[data-create-item="create-sticky-note"]',
    ) as HTMLButtonElement;

    expect(organicBtn?.textContent).toContain('Ветка');
    expect(boxBtn?.textContent).toContain('Блок');
    expect(centralBtn?.textContent).toContain('Центральная идея');
    expect(noteBtn?.textContent).toContain('Заметка');

    const localCenter = resolveVisibleCanvasLocalCenter();

    // 2. Создание Блока центрирует камеру точно по добавленному блоку
    await act(async () => {
      boxBtn.click();
    });
    const addedBoxId = editor.store.state.selectedNodeId!;
    const addedBox = editor.store.state.doc.nodes[addedBoxId]!;
    expect(addedBox.kind).toBe('box');
    const boxCenter = resolveNodeVisualCenter(editor.store.state.doc, addedBox);
    expect(editor.store.state.doc.viewport.x).toBeCloseTo(
      localCenter.x - boxCenter.x * editor.store.state.doc.viewport.zoom,
      1,
    );
    expect(editor.store.state.doc.viewport.y).toBeCloseTo(
      localCenter.y - boxCenter.y * editor.store.state.doc.viewport.zoom,
      1,
    );

    // Завершаем редактирование блока, открываем «+» и добавляем вторую Центральную идею — камера перелетает к ней
    await act(async () => {
      editor.stopEditing();
    });
    await act(async () => {
      createBtn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    });
    const centralBtn2 = container.querySelector(
      '[data-create-item="create-central-idea"]',
    ) as HTMLButtonElement;
    await act(async () => {
      centralBtn2.click();
    });
    const addedCentralId = editor.store.state.selectedNodeId!;
    const addedCentral = editor.store.state.doc.nodes[addedCentralId]!;
    expect(addedCentral.kind).toBe('central');
    expect(editor.store.state.doc.rootIds).toHaveLength(2);
    expect(editor.store.state.doc.viewport.x).toBeCloseTo(
      localCenter.x - addedCentral.geometry.x * editor.store.state.doc.viewport.zoom,
      1,
    );
    expect(editor.store.state.doc.viewport.y).toBeCloseTo(
      localCenter.y - addedCentral.geometry.y * editor.store.state.doc.viewport.zoom,
      1,
    );

    // Завершаем редактирование центра, уводим камеру и создаём Заметку из «+» — камера центрируется по заметке
    await act(async () => {
      editor.stopEditing();
      editor.setViewport({ x: 320, y: -440, zoom: 1 });
    });
    await act(async () => {
      createBtn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    });
    const noteBtn2 = container.querySelector(
      '[data-create-item="create-sticky-note"]',
    ) as HTMLButtonElement;
    await act(async () => {
      noteBtn2.click();
    });
    const stickyData = getStickyDocData(editor.store.state.doc);
    expect(Object.keys(stickyData.notes)).toHaveLength(1);
  });

  it('показывает контекстные инструменты дока (нумерация, облако, pin, lock, hot spot, clean-up) строго по доменной применимости', async () => {
    registerBuiltinPlugins();
    const doc = createEmptyMapDocument('Contextual Dock Applicability Test');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    // На старте снимаем выделение и держим карту только с корнем (без ветвей)
    editor.selectNode(null);

    await act(async () => {
      root.render(
        <div className="editor-map-pane">
          <EditorToolbars
            editor={editor}
            inspectorOpen={false}
            outlineOpen={false}
            onToggleInspector={() => {}}
            onToggleOutline={() => {}}
            onStartPresentation={() => {}}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {}}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {}}
            onExportSvg={() => {}}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
          />
        </div>,
      );
    });

    const dockBar = () => container.querySelector('.fast-toolbar-bar') as HTMLElement;
    const hasTool = (id: string) =>
      Boolean(dockBar()?.querySelector(`[data-dock-tool-id="${id}"]`));

    // 1. Ничего не выделено, ветвей нет -> ни один контекстный инструмент и clean-up не засоряют док
    expect(hasTool('number-nodes')).toBe(false);
    expect(hasTool('toggle-boundary')).toBe(false);
    expect(hasTool('toggle-pin')).toBe(false);
    expect(hasTool('toggle-lock')).toBe(false);
    expect(hasTool('aqal-hotspot')).toBe(false);
    expect(hasTool('clean-up')).toBe(false);
    expect(container.querySelector('.fast-section-divider')).toBeNull();

    // При открытии диалога настройки Fast-панели закреплённые инструменты видны в режиме превью (.is-context-preview)
    const customizerBtn = container.querySelector(
      '.fast-toolbar-customize-trigger',
    ) as HTMLButtonElement;
    await act(async () => {
      customizerBtn.click();
    });
    expect(
      dockBar()
        .querySelector('[data-dock-tool-id="number-nodes"]')
        ?.classList.contains('is-context-preview'),
    ).toBe(true);
    await act(async () => {
      customizerBtn.click();
    });
    expect(hasTool('number-nodes')).toBe(false);

    // 2. Выделена только Центральная идея -> доступны Pin и Lock, но нет Нумерации, Облака и Hot Spot
    await act(async () => {
      editor.selectNode(rootId);
    });
    expect(hasTool('toggle-pin')).toBe(true);
    expect(hasTool('toggle-lock')).toBe(true);
    expect(hasTool('number-nodes')).toBe(false);
    expect(hasTool('toggle-boundary')).toBe(false);
    expect(hasTool('aqal-hotspot')).toBe(false);

    // 3. Добавляем ветки и выделяем одну ветку -> появляются Clean-Up и Облако, но Нумерация и Hot Spot скрыты
    let branchA = '';
    let branchB = '';
    let childOfA = '';
    await act(async () => {
      branchA = editor.addChildNode(rootId, 'organic')!;
      editor.stopEditing();
      branchB = editor.addChildNode(rootId, 'organic')!;
      editor.stopEditing();
      childOfA = editor.addChildNode(branchA, 'organic')!;
      editor.stopEditing();
      editor.selectNode(branchA);
    });

    expect(hasTool('clean-up')).toBe(true);
    expect(hasTool('toggle-boundary')).toBe(true);
    expect(hasTool('toggle-pin')).toBe(true);
    expect(hasTool('toggle-lock')).toBe(true);
    expect(hasTool('number-nodes')).toBe(false);
    expect(hasTool('aqal-hotspot')).toBe(false);

    // Если узел заблокирован (locked), его нельзя Pin-ить или обернуть в Облако — остаётся только Lock (для разблокировки)
    await act(async () => {
      editor.toggleLock(branchA);
    });
    expect(hasTool('toggle-lock')).toBe(true);
    expect(hasTool('toggle-pin')).toBe(false);
    expect(hasTool('toggle-boundary')).toBe(false);
    await act(async () => {
      editor.toggleLock(branchA);
    });

    // 4. Выделены 2 узла РАЗНЫХ рангов (родитель branchA + его потомок childOfA) -> Нумерация скрыта и в доке, и в контекстной полке!
    await act(async () => {
      editor.setSelectedNodes([branchA, childOfA]);
    });
    expect(hasTool('number-nodes')).toBe(false);
    const shelfDiffRank = container.querySelector(
      '[data-dock-context-shelf="multi-select-context"]',
    ) as HTMLElement;
    expect(shelfDiffRank.textContent).toContain('Выбрано узлов: 2');
    expect(shelfDiffRank.textContent).not.toContain('Пронумеровать');

    // 5. Выделены 2 узла ОДНОГО ранга (branchA + branchB) -> Нумерация появляется и в доке, и в слитной контекстной полке!
    await act(async () => {
      editor.setSelectedNodes([branchA, branchB]);
    });
    expect(hasTool('number-nodes')).toBe(true);
    const shelfSameRank = container.querySelector(
      '[data-dock-context-shelf="multi-select-context"]',
    ) as HTMLElement;
    expect(shelfSameRank.textContent).toContain('1. 2. 3. Пронумеровать');

    // Применяем нумерацию -> одиночный уже пронумерованный узел тоже показывает кнопку (чтобы снять нумерацию)
    await act(async () => {
      (dockBar().querySelector('[data-dock-tool-id="number-nodes"]') as HTMLButtonElement).click();
    });
    expect(editor.store.state.doc.nodes[branchA]!.text).toMatch(/^\d+\.\s/);
    expect(editor.store.state.doc.nodes[branchB]!.text).toMatch(/^\d+\.\s/);

    await act(async () => {
      editor.selectNode(branchA);
    });
    expect(hasTool('number-nodes')).toBe(true);

    // Снимаем нумерацию с одиночного узла -> инструмент нумерации снова скрывается
    await act(async () => {
      (dockBar().querySelector('[data-dock-tool-id="number-nodes"]') as HTMLButtonElement).click();
    });
    expect(editor.store.state.doc.nodes[branchA]!.text).not.toMatch(/^\d+\.\s/);
    expect(hasTool('number-nodes')).toBe(false);

    // 6. Включаем AQAL-режим через центральный мультиплексор «Оптика ▾» -> для выделенной ветки появляется инструмент Hot Spot 🔥 (а для корня — нет)
    const opticsTrigger = container.querySelector(
      '[data-testid="epistemic-optics-trigger"]',
    ) as HTMLButtonElement;
    expect(opticsTrigger).not.toBeNull();
    await act(async () => {
      opticsTrigger.click();
    });
    const aqalOpticItem = container.querySelector(
      '[data-optic-id="aqal-toolbar-toggle"]',
    ) as HTMLButtonElement;
    expect(aqalOpticItem).not.toBeNull();
    await act(async () => {
      aqalOpticItem.click();
      editor.selectNode(branchA);
    });
    expect(opticsTrigger.textContent).toContain('AQAL');
    expect(hasTool('aqal-hotspot')).toBe(true);

    await act(async () => {
      editor.selectNode(rootId);
    });
    expect(hasTool('aqal-hotspot')).toBe(false);
  });

  it('удерживает 4-кнопочный пульт узла (BranchTargetGizmo) при переводе курсора с наведённого узла на кнопки пульта', async () => {
    vi.useFakeTimers();
    try {
      const doc = createEmptyMapDocument('Hover Gizmo Persistence Test');
      const root1 = doc.rootIds[0]!;
      const editor = createEditorStore(doc);
      const box1 = editor.addChildNode(root1, 'box')!;
      editor.stopEditing();
      const root2 = editor.addCentralIdea()!;
      editor.stopEditing();

      // Даже когда выделен другой узел (или ничего не выделено), ховер по root2 должен показать пульт именно на root2
      editor.selectNode(box1);

      await act(async () => {
        root.render(
          <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
        );
      });

      expect(
        container.querySelector('.branch-target-gizmo')?.getAttribute('data-gizmo-node-id'),
      ).toBe(box1);

      const root2El = container.querySelector(`[data-node-id="${root2}"]`) as SVGGElement;
      expect(root2El).not.toBeNull();

      // 1. Наводим курсор на второй узел (root2) — пульт переключается на root2
      await act(async () => {
        root2El.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
      });

      const gizmoOnRoot2 = container.querySelector('.branch-target-gizmo') as SVGGElement;
      expect(gizmoOnRoot2).not.toBeNull();
      expect(gizmoOnRoot2.getAttribute('data-gizmo-node-id')).toBe(root2);
      expect(gizmoOnRoot2.querySelector('[data-gizmo-hover-bridge="true"]')).not.toBeNull();

      // 2. Снимаем выделение и проверяем перевод курсора с узла root2 наружу к кнопке пульта
      await act(async () => {
        editor.selectNode(null);
      });
      expect(
        container.querySelector('.branch-target-gizmo')?.getAttribute('data-gizmo-node-id'),
      ).toBe(root2);

      // Курсор покидает контур самого узла root2 (движется по диагонали к кнопкам пульта)
      await act(async () => {
        root2El.dispatchEvent(
          new MouseEvent('pointerout', {
            bubbles: true,
            relatedTarget: container.querySelector('#canvas-bg-rect'),
          }),
        );
        vi.advanceTimersByTime(100);
      });
      // В течение grace-окна пульт НЕ исчезает!
      const liveGizmo = container.querySelector('.branch-target-gizmo') as SVGGElement;
      expect(liveGizmo).not.toBeNull();
      expect(liveGizmo.getAttribute('data-gizmo-node-id')).toBe(root2);

      // 3. Курсор входит в кнопку пульта (например, красную кнопку «+» создания ветки) и остаётся там долго (> 1 сек)
      const organicOrb = liveGizmo.querySelector('.bt-orb-organic') as SVGGElement;
      await act(async () => {
        organicOrb.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
        vi.advanceTimersByTime(1200);
      });
      expect(
        container.querySelector('.branch-target-gizmo')?.getAttribute('data-gizmo-node-id'),
      ).toBe(root2);

      // 4. Курсор полностью уходит с пульта в пустое поле холста — после grace-окна пульт аккуратно скрывается
      await act(async () => {
        liveGizmo.dispatchEvent(
          new MouseEvent('pointerout', {
            bubbles: true,
            relatedTarget: container.querySelector('#canvas-bg-rect'),
          }),
        );
        vi.advanceTimersByTime(250);
      });
      expect(editor.store.state.hoveredNodeId).toBeNull();
      expect(container.querySelector('.branch-target-gizmo')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('вставляет контент из буфера обмена (Paste): под курсор на видимом холсте, в центр над тулбаром/вне холста, и сразу как блочную ветвь при выбранном узле', async () => {
    registerBuiltinPlugins();
    const openFiles = vi.fn();
    const doc = createEmptyMapDocument('Clipboard Paste Rules Test');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    editor.setViewport({ x: 500, y: 360, zoom: 1 });
    editor.selectNode(null);

    await act(async () => {
      root.render(
        <div className="editor-map-pane">
          <EditorToolbars
            editor={editor}
            inspectorOpen={false}
            outlineOpen={false}
            onToggleInspector={() => {}}
            onToggleOutline={() => {}}
            onStartPresentation={() => {}}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {}}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {}}
            onExportSvg={() => {}}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
          />
          <MindMapCanvas onOpenAttachedFiles={openFiles} editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />
        </div>,
      );
    });

    const dispatchPaste = (payload: { text?: string; files?: File[] }) => {
      const evt = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(evt, 'clipboardData', {
        value: {
          files: payload.files ?? [],
          items: [],
          getData: (mime: string) => (mime === 'text/plain' ? (payload.text ?? '') : ''),
        },
      });
      window.dispatchEvent(evt);
    };

    const getStickyNotesList = () => {
      return Object.values(getStickyDocData(editor.store.state.doc).notes);
    };

    const bgRect = container.querySelector('#canvas-bg-rect') as SVGRectElement;
    const dockSelectBtn = container.querySelector(
      '[data-dock-tool-id="tool-select"]',
    ) as HTMLButtonElement;
    expect(bgRect).not.toBeNull();
    expect(dockSelectBtn).not.toBeNull();

    // 1. Узел не выбран, курсор находится в видимой зоне холста (clientX=860, clientY=180) -> вставка точно под курсор!
    await act(async () => {
      bgRect.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, clientX: 860, clientY: 180 }),
      );
      dispatchPaste({ text: 'Заметка под курсором' });
    });

    const notesAfterCursorPaste = getStickyNotesList();
    expect(notesAfterCursorPaste).toHaveLength(1);
    const seedNoteId = notesAfterCursorPaste[0]!.id;
    // worldX = (860 - 500) / 1 = 360; worldY = (180 - 360) / 1 = -180
    expect(notesAfterCursorPaste[0]!.fallbackWorldX).toBeCloseTo(360, 1);
    expect(notesAfterCursorPaste[0]!.fallbackWorldY).toBeCloseTo(-180, 1);

    const clearCanvasSelections = async () => {
      await act(async () => {
        bgRect.dispatchEvent(
          new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 40, clientY: 40 }),
        );
      });
      await act(async () => {
        window.dispatchEvent(
          new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 40, clientY: 40 }),
        );
      });
    };

    const localCenter = resolveVisibleCanvasLocalCenter();
    const expectedCenterWorldX = localCenter.x - 500;
    const expectedCenterWorldY = localCenter.y - 360;

    // 2. Ни узел, ни заметка не выбраны, курсор находится НАД ПАНЕЛЬЮ ИНСТРУМЕНТОВ -> вставка в центр видимого холста!
    await clearCanvasSelections();
    await act(async () => {
      dockSelectBtn.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, clientX: 600, clientY: 760 }),
      );
      dispatchPaste({ text: 'Заметка над тулбаром' });
    });

    const notesAfterToolbarPaste = getStickyNotesList();
    expect(notesAfterToolbarPaste).toHaveLength(2);
    const toolbarNote = notesAfterToolbarPaste.find(
      (n) => n.content?.type === 'text' && n.content.text === 'Заметка над тулбаром',
    )!;
    expect(toolbarNote).toBeDefined();
    expect(toolbarNote.fallbackWorldX).toBeCloseTo(expectedCenterWorldX, 1);
    expect(toolbarNote.fallbackWorldY).toBeCloseTo(expectedCenterWorldY, 1);

    // 3. Ни узел, ни заметка не выбраны, курсор вышел ЗА ПРЕДЕЛЫ окна/холста -> вставка также в центр видимого холста!
    await clearCanvasSelections();
    await act(async () => {
      bgRect.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, clientX: 980, clientY: 140 }),
      );
      document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
      dispatchPaste({ text: 'Заметка вне холста' });
    });

    const notesAfterOutsidePaste = getStickyNotesList();
    expect(notesAfterOutsidePaste).toHaveLength(3);
    const outsideNote = notesAfterOutsidePaste.find(
      (n) => n.content?.type === 'text' && n.content.text === 'Заметка вне холста',
    )!;
    expect(outsideNote).toBeDefined();
    expect(outsideNote.fallbackWorldX).toBeCloseTo(expectedCenterWorldX, 1);
    expect(outsideNote.fallbackWorldY).toBeCloseTo(expectedCenterWorldY, 1);

    // 4. Выбрана СВОБОДНАЯ ЗАМЕТКА (seedNoteId в точке 420, -210):
    // вставка текста, ссылки и изображения размещает каждый новый элемент в ближайшем свободном месте к ней,
    // образуя и пополняя единый кластер без наложений (независимо от того, где находится курсор мыши!)
    const seedCardEl = container.querySelector(`[data-sticky-id="${seedNoteId}"]`) as SVGGElement;
    expect(seedCardEl).not.toBeNull();
    await act(async () => {
      seedCardEl.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 920, clientY: 150 }),
      );
    });
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 920, clientY: 150 }),
      );
      // Даже если курсор уехал на панель инструментов — раз выбрана заметка, вставка идёт рядом с ней в кластер!
      dockSelectBtn.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, clientX: 600, clientY: 760 }),
      );
      dispatchPaste({ text: 'Вторая карточка кластера' });
    });

    // Вставляем следом ссылку и картинку — они последовательно пополняют этот же кластер без перекрытий
    const clusterPng = new File(
      [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
      'cluster-shot.png',
      { type: 'image/png' },
    );
    await act(async () => {
      dispatchPaste({ text: 'https://example.com/cluster-ref' });
      dispatchPaste({ files: [clusterPng] });
      await new Promise((r) => setTimeout(r, 450));
    });

    const sceneAfterClusterPaste = resolveStickyScene(editor.store.state.doc);
    const grownCluster = sceneAfterClusterPaste.clusters.find((c) =>
      c.memberIds.includes(seedNoteId),
    );
    expect(grownCluster).toBeDefined();
    expect(grownCluster!.memberIds).toHaveLength(4);

    // Все 4 карточки в образованном кластере не перекрываются друг с другом (зазор >= 10 px)
    const clusterLeaflets = sceneAfterClusterPaste.leaflets.filter((lf) =>
      grownCluster!.memberIds.includes(lf.note.id),
    );
    expect(clusterLeaflets).toHaveLength(4);
    for (let i = 0; i < clusterLeaflets.length; i++) {
      for (let j = i + 1; j < clusterLeaflets.length; j++) {
        expect(
          rectGapBetweenLeaflets(clusterLeaflets[i]!, clusterLeaflets[j]!),
        ).toBeGreaterThanOrEqual(10);
      }
    }

    const totalNotesBeforeTreePaste = getStickyNotesList().length;

    // 5. Выбрана ветвь/идея дерева -> вставленный текст, ссылка и картинка сразу становятся БЛОЧНОЙ ВЕТВЬЮ (kind === 'box') от выбранного узла!
    let parentBranchId = '';
    await act(async () => {
      parentBranchId = editor.addChildNode(rootId, 'organic', {
        text: 'Исходная ветка',
        startEdit: false,
      })!;
      editor.selectNode(parentBranchId);
      dispatchPaste({ text: 'Вставленный блок из текста' });
    });

    const pastedTextBoxId = editor.store.state.selectedNodeId!;
    const pastedTextBox = editor.store.state.doc.nodes[pastedTextBoxId]!;
    expect(pastedTextBox.kind).toBe('box');
    expect(pastedTextBox.parentId).toBe(parentBranchId);
    expect(pastedTextBox.text).toBe('Вставленный блок из текста');
    // Новых свободных листков при этом не создаётся
    expect(getStickyNotesList()).toHaveLength(totalNotesBeforeTreePaste);

    // Вставка URL при выбранной Центральной идее или ветви -> гиперссылка добавляется к узлу, новый узел не создаётся
    const nodeCountBeforeLinkPaste = Object.keys(editor.store.state.doc.nodes).length;
    await act(async () => {
      editor.selectNode(rootId);
      dispatchPaste({ text: 'https://example.com/architecture' });
    });
    expect(Object.keys(editor.store.state.doc.nodes).length).toBe(nodeCountBeforeLinkPaste);
    expect(editor.store.state.selectedNodeId).toBe(rootId);
    expect(editor.store.state.doc.nodes[rootId]!.attachments.links.map((l) => l.url)).toEqual([
      'https://example.com/architecture',
    ]);

    // Повторная вставка того же URL не дублирует ссылку, а второй URL добавляется к списку гиперссылок узла
    await act(async () => {
      dispatchPaste({ text: 'https://example.com/architecture' });
      dispatchPaste({ text: 'https://www.nngroup.com/articles/ux-complexity/' });
    });
    expect(Object.keys(editor.store.state.doc.nodes).length).toBe(nodeCountBeforeLinkPaste);
    expect(editor.store.state.doc.nodes[rootId]!.attachments.links.map((l) => l.url)).toEqual([
      'https://example.com/architecture',
      'https://www.nngroup.com/articles/ux-complexity/',
    ]);

    // Вставка URL при выделенной обычной ветви также добавляет гиперссылку к этой ветви
    await act(async () => {
      editor.selectNode(parentBranchId);
      dispatchPaste({ text: 'https://example.com/branch-doc' });
    });
    expect(Object.keys(editor.store.state.doc.nodes).length).toBe(nodeCountBeforeLinkPaste);
    expect(editor.store.state.selectedNodeId).toBe(parentBranchId);
    expect(
      editor.store.state.doc.nodes[parentBranchId]!.attachments.links.map((l) => l.url),
    ).toEqual(['https://example.com/branch-doc']);

    await act(async () => {
      editor.selectNode(parentBranchId);
      dispatchPaste({ text: '# План\n\n- **Задача**' });
    });
    const markdown = Array.from(container.querySelectorAll<HTMLButtonElement>('.paste-format button'))
      .find((button) => button.textContent?.includes('Markdown'));
    expect(markdown).toBeDefined();
    await act(async () => {
      markdown!.click();
      await vi.waitFor(() => expect(editor.store.state.doc.nodes[editor.store.state.selectedNodeId!]!.content?.type).toBe('file'));
    });
    const fileNode = editor.store.state.doc.nodes[editor.store.state.selectedNodeId!]!;
    expect(fileNode.parentId).toBe(parentBranchId);
    expect(fileNode.attachments.attachedFiles?.[0]?.name).toBe('План.md');
    const icon = container.querySelector('[data-media-widget="file"] :is(rect, circle)');
    await act(async () => { icon!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(openFiles).toHaveBeenCalledWith(fileNode.attachments.attachedFiles, 0, expect.any(String));

    // Вставка изображения (File) при выбранной ветви -> блочная медиа-ветвь (kind === 'box', content.type === 'image')
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const pngFile = new File([pngBytes], 'diagram.png', { type: 'image/png' });
    await act(async () => {
      editor.selectNode(parentBranchId);
      dispatchPaste({ files: [pngFile] });
      // Дожидаемся асинхронного чтения файла и сохранения ассета в IndexedDB
      await new Promise((r) => setTimeout(r, 450));
    });

    const parentAfterImg = editor.store.state.doc.nodes[parentBranchId]!;
    const imgBoxChild = parentAfterImg.childrenIds
      .map((cid) => editor.store.state.doc.nodes[cid]!)
      .find((n) => n.content?.type === 'image');
    expect(imgBoxChild).toBeDefined();
    expect(imgBoxChild!.kind).toBe('box');
    expect(imgBoxChild!.parentId).toBe(parentBranchId);
  });

  it('автоматически сдвигает холст при создании нового объекта (Tab / Enter / Paste / FreeNode) за пределами видимой области, не дёргая камеру для видимых объектов', async () => {
    const doc = createEmptyMapDocument('Auto Pan Offscreen Created Node');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    editor.setViewport({ x: 640, y: 400, zoom: 1 });

    await act(async () => {
      root.render(
        <div className="editor-map-pane">
          <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />
        </div>,
      );
    });

    const safe = resolveVisibleCanvasLocalRect();

    // 1. Создание ветки в центре видимого холста НЕ дёргает камеру (panDx = 0, panDy = 0)
    let centerBranchId = '';
    await act(async () => {
      centerBranchId = editor.addChildNode(rootId, 'organic')!;
      editor.stopEditing();
    });
    expect(editor.store.state.doc.viewport.x).toBe(640);
    expect(editor.store.state.doc.viewport.y).toBe(400);
    expect(centerBranchId).toBeTruthy();

    // 2. Ветка «Bottom» расположена у самого левого края экрана (screenX ≈ 55 px):
    // создание новой дочерней ветки по Tab влево вынесло бы её и InlineEditor за левый край (< 0 px),
    // но ensureNodeVisible автоматически сдвигает холст вправо так, чтобы и вся ветка, и поле ввода были целиком видны!
    let bottomId = '';
    await act(async () => {
      bottomId = editor.addChildNode(rootId, 'organic', {
        text: 'Bottom',
        position: { x: -585, y: 120 },
        startEdit: false,
      })!;
      // Фиксируем камеру так, чтобы кончик «Bottom» стоял ровно в 55 px от левого края окна
      editor.setViewport({ x: 640, y: 400, zoom: 1 });
    });

    let offscreenLeftChildId = '';
    await act(async () => {
      offscreenLeftChildId = editor.addChildNode(bottomId, 'organic')!;
    });

    const vpAfterLeftTab = editor.store.state.doc.viewport;
    const leftChild = editor.store.state.doc.nodes[offscreenLeftChildId]!;
    expect(vpAfterLeftTab.x).toBeGreaterThan(750);

    // Внешний левый кончик новой ветки целиком внутри видимой зоны
    const childTipScreenX = leftChild.geometry.x * vpAfterLeftTab.zoom + vpAfterLeftTab.x;
    expect(childTipScreenX).toBeGreaterThanOrEqual(safe.left);
    expect(childTipScreenX).toBeLessThanOrEqual(safe.right);

    // И плавающее поле ввода InlineEditor с активным курсором целиком внутри безопасной зоны холста!
    const inlineOverlay = container.querySelector('.inline-editor-overlay') as HTMLDivElement;
    const inlineTextarea = container.querySelector('.inline-editor-textarea') as HTMLTextAreaElement;
    expect(inlineOverlay).not.toBeNull();
    expect(inlineTextarea).not.toBeNull();
    const editorCenterX = parseFloat(inlineOverlay.style.left);
    const editorWidth = parseFloat(inlineTextarea.style.width);
    expect(editorCenterX - editorWidth * 0.5).toBeGreaterThanOrEqual(safe.left - 1);
    expect(editorCenterX + editorWidth * 0.5).toBeLessThanOrEqual(safe.right + 1);

    // 3. Аналогично по вертикали: ветка у нижнего края холста -> создание сиблинга ниже по Enter сдвигает холст вверх над нижним доком
    await act(async () => {
      editor.stopEditing();
      editor.moveNodeTo(bottomId, -200, 315);
      editor.setViewport({ x: 640, y: 400, zoom: 1 });
    });
    let bottomSiblingId = '';
    await act(async () => {
      bottomSiblingId = editor.addSiblingNode(bottomId, false)!;
    });
    const vpAfterBottomEnter = editor.store.state.doc.viewport;
    const bottomSibling = editor.store.state.doc.nodes[bottomSiblingId]!;
    expect(vpAfterBottomEnter.y).toBeLessThan(400);
    const siblingScreenY = bottomSibling.geometry.y * vpAfterBottomEnter.zoom + vpAfterBottomEnter.y;
    expect(siblingScreenY).toBeLessThanOrEqual(safe.bottom);
    expect(siblingScreenY).toBeGreaterThanOrEqual(safe.top);
  });

  it('разделяет верхнее меню намерений на пару топологических глифов (Исток и Сохранение/Проекция) и поддерживает смену семейства и режима подписей', async () => {
    resetAppSettings();
    updateAppSettings({ headerUxParadigm: 'classic' });
    const editor = createEditorStore(createEmptyMapDocument('Интеллектуальный сад'));
    let createdNew = 0;
    let savedOmx = 0;
    let exportedBackup = 0;
    let exportedSvg = 0;

    const Wrapper: React.FC = () => {
      const [settingsOpen, setSettingsOpen] = React.useState(false);
      return (
        <div className="editor-map-pane">
          <EditorToolbars
            editor={editor}
            inspectorOpen={false}
            outlineOpen={false}
            onToggleInspector={() => {}}
            onToggleOutline={() => {}}
            onStartPresentation={() => {}}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {
              createdNew += 1;
            }}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {
              savedOmx += 1;
            }}
            onExportWorkspaceBackup={() => {
              exportedBackup += 1;
            }}
            onExportSvg={() => {
              exportedSvg += 1;
            }}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          <AppSettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            editor={editor}
          />
        </div>
      );
    };

    await act(async () => {
      root.render(<Wrapper />);
    });

    // 1. По умолчанию выбрана «Топология графа» и функциональные подписи «Карта» / «Экспорт» (старое «Файл» убрано)
    expect(container.querySelector('.file-menu-trigger')).toBeNull();
    const emergenceBtn = container.querySelector(
      '.emergence-menu-trigger',
    ) as HTMLButtonElement;
    const manifestBtn = container.querySelector('.manifest-menu-trigger') as HTMLButtonElement;
    expect(emergenceBtn).not.toBeNull();
    expect(manifestBtn).not.toBeNull();
    expect(emergenceBtn.querySelector('svg.mmx-glyph-topology')).not.toBeNull();
    expect(manifestBtn.querySelector('svg.mmx-glyph-topology')).not.toBeNull();
    expect(emergenceBtn.textContent).toContain('Карта');
    expect(manifestBtn.textContent).toContain('Экспорт');

    // 2. Открытие первого меню (Исток) -> создание новой карты
    await act(async () => {
      emergenceBtn.click();
    });
    const newMapItem = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.topbar-left .dropdown-item'),
    ).find((b) => b.textContent?.includes('Новая карта'))!;
    expect(newMapItem).toBeDefined();
    await act(async () => {
      newMapItem.click();
    });
    expect(createdNew).toBe(1);

    // 3. Открытие второго меню разделяет «Сохранение среды» (Preserve) и «Внешние представления» (Project)
    await act(async () => {
      manifestBtn.click();
    });
    const captions = Array.from(
      container.querySelectorAll('.topbar-left .dropdown-section-caption'),
    ).map((el) => el.textContent?.trim());
    expect(captions).toEqual(['Сохранение среды', 'Внешние представления']);

    const saveItem = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.topbar-left .dropdown-item'),
    ).find((b) => b.textContent?.includes('Сохранить на диск (.omx)'))!;
    await act(async () => {
      saveItem.click();
    });
    expect(savedOmx).toBe(1);

    await act(async () => {
      manifestBtn.click();
    });
    const backupItem = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.topbar-left .dropdown-item'),
    ).find((b) => b.textContent?.includes('Резервные копии'))!;
    await act(async () => {
      backupItem.click();
    });
    expect(exportedBackup).toBe(1);

    await act(async () => {
      manifestBtn.click();
    });
    const svgItem = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.topbar-left .dropdown-item'),
    ).find((b) => b.textContent?.includes('Экспорт в SVG'))!;
    await act(async () => {
      svgItem.click();
    });
    expect(exportedSvg).toBe(1);

    // 4. Переключение на «Семя и Мембрана», нарративные подписи и режим «Только глифы» без культурного шума подписи
    await act(async () => {
      updateAppSettings({
        intentionGlyphFamily: 'biomorphic',
        intentionGlyphLabelMode: 'narrative',
      });
    });
    expect(emergenceBtn.querySelector('svg.mmx-glyph-biomorphic')).not.toBeNull();
    expect(manifestBtn.querySelector('svg.mmx-glyph-biomorphic')).not.toBeNull();
    expect(emergenceBtn.textContent).toContain('Исток');
    expect(manifestBtn.textContent).toContain('Проекция');

    await act(async () => {
      updateAppSettings({ intentionGlyphLabelMode: 'glyph-only' });
    });
    expect(emergenceBtn.querySelector('.intention-menu-label')).toBeNull();
    expect(manifestBtn.querySelector('.intention-menu-label')).toBeNull();
  });

  it('применяет изменённый текст (как по Enter) при клике на пустом месте во всех режимах, но удаляет только что созданный узел/ветку/блок/идею/заметку, если контент не был изменён', async () => {
    const setReactControlValue = (
      el: HTMLInputElement | HTMLTextAreaElement,
      nextValue: string,
    ) => {
      const proto =
        el instanceof HTMLTextAreaElement
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      setter?.call(el, nextValue);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const doc = createEmptyMapDocument('Карта проверки коммита');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    const branchA = editor.addChildNode(rootId, 'organic', { text: 'Исходная А', startEdit: false })!;
    const branchB = editor.addChildNode(rootId, 'box', { text: 'Блок Б', startEdit: false })!;
    const relId = editor.addRelationship(branchA, branchB, 'Старая связь')!;

    await act(async () => {
      root.render(
        <div className="editor-shell" style={{ width: 1280, height: 800 }}>
          <EditorToolbars
            editor={editor}
            inspectorOpen={false}
            outlineOpen={false}
            onToggleInspector={() => {}}
            onToggleOutline={() => {}}
            onStartPresentation={() => {}}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {}}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {}}
            onExportSvg={() => {}}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
          />
          <MindMapCanvas
            editor={editor}
            spacePressed={false}
            onOpenInspectorTab={() => {}}
          />
        </div>,
      );
    });

    const svgStage = container.querySelector('svg.canvas-stage') as SVGSVGElement;
    const bgRect = container.querySelector('#canvas-bg-rect') as SVGRectElement;
    expect(svgStage).not.toBeNull();
    expect(bgRect).not.toBeNull();

    // 1. Существующий узел: редактируем текст и кликаем на пустое место холста (БЕЗ Enter и БЕЗ предварительного blur) -> текст применяется
    await act(async () => {
      editor.startEditing(branchA);
    });
    const nodeTa = container.querySelector('textarea.inline-editor-textarea') as HTMLTextAreaElement;
    expect(nodeTa).not.toBeNull();
    await act(async () => {
      setReactControlValue(nodeTa, 'Применено кликом в фон');
    });
    await act(async () => {
      bgRect.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      bgRect.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(editor.store.state.editingNodeId).toBeNull();
    expect(editor.store.state.doc.nodes[branchA]!.text).toBe('Применено кликом в фон');

    // Проверка Esc: редактируем узел и жмём Escape -> изменения отменяются
    await act(async () => {
      editor.startEditing(branchA);
    });
    const nodeTaEsc = container.querySelector('textarea.inline-editor-textarea') as HTMLTextAreaElement;
    await act(async () => {
      setReactControlValue(nodeTaEsc, 'Черновик для отмены');
      nodeTaEsc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(editor.store.state.editingNodeId).toBeNull();
    expect(editor.store.state.doc.nodes[branchA]!.text).toBe('Применено кликом в фон');

    // 2. Свежесозданная ветка (как по Tab): вводим название и кликаем в пустое место -> ветка сохраняется с новым текстом
    let freshId = '';
    await act(async () => {
      freshId = editor.addChildNode(branchA, 'organic')!;
    });
    const freshTa = container.querySelector('textarea.inline-editor-textarea') as HTMLTextAreaElement;
    expect(freshTa).not.toBeNull();
    await act(async () => {
      setReactControlValue(freshTa, 'Новая ветка кликом');
      bgRect.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(editor.store.state.editingNodeId).toBeNull();
    expect(editor.store.state.doc.nodes[freshId]?.text).toBe('Новая ветка кликом');

    // 2b. Только что созданные элементы БЕЗ изменения контента при клике на пустом месте (или уходе фокуса на другой узел) ДОЛЖНЫ УДАЛЯТЬСЯ без засорения Undo:
    // (а) Органическая ветка с нетронутым «Новая ветка»
    const historyBeforeUntouched = editor.store.state.past.length;
    let untouchedBranchId = '';
    await act(async () => {
      untouchedBranchId = editor.addChildNode(branchA, 'organic')!;
    });
    expect(editor.store.state.doc.nodes[untouchedBranchId]).toBeDefined();
    await act(async () => {
      bgRect.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(editor.store.state.editingNodeId).toBeNull();
    expect(editor.store.state.doc.nodes[untouchedBranchId]).toBeUndefined();
    expect(editor.store.state.past.length).toBe(historyBeforeUntouched);

    // (б) Ветка-блок с нетронутым «Новый блок»
    let untouchedBoxId = '';
    await act(async () => {
      untouchedBoxId = editor.addChildNode(branchA, 'box')!;
    });
    expect(editor.store.state.doc.nodes[untouchedBoxId]).toBeDefined();
    await act(async () => {
      bgRect.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(editor.store.state.doc.nodes[untouchedBoxId]).toBeUndefined();
    expect(editor.store.state.past.length).toBe(historyBeforeUntouched);

    // (в) Новая вторая центральная идея с нетронутым «Новая идея»
    let untouchedCentralId = '';
    await act(async () => {
      untouchedCentralId = editor.addCentralIdea();
    });
    expect(editor.store.state.doc.rootIds).toHaveLength(2);
    await act(async () => {
      bgRect.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(editor.store.state.doc.nodes[untouchedCentralId]).toBeUndefined();
    expect(editor.store.state.doc.rootIds).toEqual([rootId]);
    expect(editor.store.state.past.length).toBe(historyBeforeUntouched);

    // (г) Новая свободная заметка-листок без введённого текста
    let untouchedFreeId = '';
    await act(async () => {
      untouchedFreeId = editor.addFreeNode({
        position: { x: 320, y: 210 },
        presentation: 'sticky-note',
        startEdit: true,
      });
    });
    expect(editor.store.state.doc.nodes[untouchedFreeId]).toBeDefined();
    await act(async () => {
      bgRect.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(editor.store.state.doc.nodes[untouchedFreeId]).toBeUndefined();
    expect(editor.store.state.past.length).toBe(historyBeforeUntouched);

    // (д) Свежесозданная ветка, в которой ввели текст и стёрли обратно в пустую строку, либо кликнули другой узел без изменения «Новая ветка»
    let erasedFreshId = '';
    await act(async () => {
      erasedFreshId = editor.addChildNode(branchA, 'organic')!;
    });
    const erasedTa = container.querySelector('textarea.inline-editor-textarea') as HTMLTextAreaElement;
    await act(async () => {
      setReactControlValue(erasedTa, '   ');
      bgRect.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(editor.store.state.doc.nodes[erasedFreshId]).toBeUndefined();

    let switchedAwayFreshId = '';
    await act(async () => {
      switchedAwayFreshId = editor.addSiblingNode(branchA)!;
    });
    expect(editor.store.state.doc.nodes[switchedAwayFreshId]).toBeDefined();
    await act(async () => {
      editor.selectNode(branchB);
    });
    expect(editor.store.state.doc.nodes[switchedAwayFreshId]).toBeUndefined();
    expect(editor.store.state.selectedNodeId).toBe(branchB);

    // 3. Редактируем один узел и сразу кликаем/выбираем другой узел -> текст первого применяется
    await act(async () => {
      editor.startEditing(branchB);
    });
    const boxTa = container.querySelector('textarea.inline-editor-textarea') as HTMLTextAreaElement;
    await act(async () => {
      setReactControlValue(boxTa, 'Обновлённый Блок Б');
      editor.selectNode(branchA);
    });
    expect(editor.store.state.doc.nodes[branchB]!.text).toBe('Обновлённый Блок Б');
    expect(editor.store.state.selectedNodeId).toBe(branchA);

    // 4. Подпись соединительной линии (Relationship): клик на пустом месте применяет, Escape отменяет
    await act(async () => {
      editor.startEditingRelationship(relId);
    });
    const relTa = container.querySelector(
      'textarea[aria-label="Текст соединительной линии"]',
    ) as HTMLTextAreaElement;
    expect(relTa).not.toBeNull();
    await act(async () => {
      setReactControlValue(relTa, 'Связь применена кликом');
      bgRect.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(editor.store.state.editingRelId).toBeNull();
    expect(editor.store.state.doc.relationships?.find((r) => r.id === relId)?.label).toBe(
      'Связь применена кликом',
    );

    await act(async () => {
      editor.startEditingRelationship(relId);
    });
    const relTaEsc = container.querySelector(
      'textarea[aria-label="Текст соединительной линии"]',
    ) as HTMLTextAreaElement;
    await act(async () => {
      setReactControlValue(relTaEsc, 'Отменённая связь');
      relTaEsc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(editor.store.state.editingRelId).toBeNull();
    expect(editor.store.state.doc.relationships?.find((r) => r.id === relId)?.label).toBe(
      'Связь применена кликом',
    );

    // 5. Заголовок карты в верхней панели: клик на пустом холсте снимает фокус и применяет обрезанный заголовок, а Escape откатывает
    const titleInput = container.querySelector('input.map-title-input') as HTMLInputElement;
    expect(titleInput).not.toBeNull();
    await act(async () => {
      titleInput.focus();
      setReactControlValue(titleInput, '  Новый заголовок карты  ');
      bgRect.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(editor.store.state.doc.meta.title).toBe('Новый заголовок карты');

    await act(async () => {
      titleInput.focus();
      setReactControlValue(titleInput, 'Случайный ввод');
      titleInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(editor.store.state.doc.meta.title).toBe('Новый заголовок карты');

    // 6. Режим «Пузыри» (FastCaptureView): клик на пустом месте холста сохраняет текст редактируемого пузыря, Esc отменяет
    await act(async () => {
      root.render(<FastCaptureView editor={editor} />);
    });
    const bubbleGroup = Array.from(
      container.querySelectorAll<SVGGElement>('g.capture-bubble-node'),
    ).find((g) => g.textContent?.includes('Обновлённый Блок Б'))!;
    expect(bubbleGroup).toBeDefined();
    await act(async () => {
      bubbleGroup.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    const bubbleInput = container.querySelector(
      '.inline-editor-overlay input.input-control',
    ) as HTMLInputElement;
    expect(bubbleInput).not.toBeNull();
    const captureSvg = container.querySelector('svg.fast-capture-stage') as SVGSVGElement;
    await act(async () => {
      setReactControlValue(bubbleInput, 'Пузырь сохранён кликом');
      captureSvg.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(container.querySelector('.inline-editor-overlay')).toBeNull();
    expect(editor.store.state.doc.nodes[branchB]!.text).toBe('Пузырь сохранён кликом');

    // 7. Режим «Радиус» (RadialMapView): клик на пустом месте сохраняет текст существующего сектора, но удаляет только что добавленный «+ Сектор» без изменения текста
    await act(async () => {
      editor.selectNode(branchB);
      root.render(<RadialMapView editor={editor} />);
    });
    const editRadialBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Текст'),
    )!;
    expect(editRadialBtn).toBeDefined();
    await act(async () => {
      editRadialBtn.click();
    });
    const radialInput = container.querySelector(
      '.inline-editor-overlay input.inline-editor-textarea',
    ) as HTMLInputElement;
    expect(radialInput).not.toBeNull();
    const radialSvg = container.querySelector('svg.canvas-stage') as SVGSVGElement;
    await act(async () => {
      setReactControlValue(radialInput, 'Сектор сохранён кликом');
      radialSvg.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(container.querySelector('.inline-editor-overlay')).toBeNull();
    expect(editor.store.state.doc.nodes[branchB]!.text).toBe('Сектор сохранён кликом');

    await act(async () => {
      editor.selectNode(branchB);
    });
    const childrenBeforeRadialAdd = editor.store.state.doc.nodes[branchB]!.childrenIds.length;
    const addSectorBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Сектор'),
    )!;
    expect(addSectorBtn).toBeDefined();
    await act(async () => {
      addSectorBtn.click();
    });
    expect(editor.store.state.doc.nodes[branchB]!.childrenIds.length).toBe(childrenBeforeRadialAdd + 1);
    expect(container.querySelector('.inline-editor-overlay input.inline-editor-textarea')).not.toBeNull();
    await act(async () => {
      radialSvg.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(container.querySelector('.inline-editor-overlay')).toBeNull();
    expect(editor.store.state.doc.nodes[branchB]!.childrenIds.length).toBe(childrenBeforeRadialAdd);
  });

  it('поддерживает нейроэргономическую архитектуру шапки InStream (Триада, Оптики O(1), Орбита Соприсутствия ⚭, физика тишины, затихание при вводе) и переключение Classic <-> InStream', async () => {
    resetAppSettings();
    const editor = createEditorStore(createEmptyMapDocument('Нейропространство 2026'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const collabProvider = getActiveCollabProvider();
    const collabSession = collabProvider?.createSession({
      mapId: editor.store.state.doc.id,
      editor,
    });

    let createdCount = 0;
    let presentedCount = 0;
    let savedCount = 0;

    const Wrapper: React.FC = () => {
      const [outlineOpen, setOutlineOpen] = React.useState(false);
      const [historyOpen, setHistoryOpen] = React.useState(false);
      const [inspectorOpen, setInspectorOpen] = React.useState(true);
      const [settingsOpen, setSettingsOpen] = React.useState(false);

      return (
        <div className="editor-map-pane">
          <EditorToolbars
            editor={editor}
            collabToolbarSlot={collabSession?.renderToolbarControl()}
            currentWorkspace={{
              id: 'ws-core',
              name: 'Ядро',
              icon: '🌱',
              color: '#0284c7',
            }}
            workspaceMaps={[{ id: editor.store.state.doc.id, title: 'Нейропространство 2026' }]}
            currentMapId={editor.store.state.doc.id}
            inspectorOpen={inspectorOpen}
            outlineOpen={outlineOpen}
            historyOpen={historyOpen}
            onToggleInspector={() => setInspectorOpen((v) => !v)}
            onToggleOutline={() =>
              setOutlineOpen((v) => {
                const next = !v;
                if (next) setHistoryOpen(false);
                return next;
              })
            }
            onToggleHistory={() =>
              setHistoryOpen((v) => {
                const next = !v;
                if (next) setOutlineOpen(false);
                return next;
              })
            }
            onStartPresentation={() => {
              presentedCount += 1;
            }}
            onNavigateDashboard={() => {}}
            onCreateNewMap={() => {
              createdCount += 1;
            }}
            onOpenFileDialog={() => {}}
            onSaveOmx={() => {
              savedCount += 1;
            }}
            onExportSvg={() => {}}
            onExportPng={() => {}}
            onExportOpml={() => {}}
            onFitScreen={() => {}}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          {outlineOpen && (
            <OutlineDrawer
              editor={editor}
              onClose={() => setOutlineOpen(false)}
              onSwitchToHistory={() => {
                setOutlineOpen(false);
                setHistoryOpen(true);
              }}
            />
          )}
          {historyOpen && (
            <HistoryDrawer
              editor={editor}
              onClose={() => setHistoryOpen(false)}
              onSwitchToOutline={() => {
                setHistoryOpen(false);
                setOutlineOpen(true);
              }}
            />
          )}
          <AppSettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            editor={editor}
          />
        </div>
      );
    };

    try {
      await act(async () => {
        editor.selectNode(null);
        editor.setSaveStatus('saved');
        root.render(<Wrapper />);
      });

      // 1. По умолчанию включён режим InStream, вечная зелёная галочка «сохранено» скрыта, фантомного инспектора нет
      const rail = container.querySelector('.editor-top-rail') as HTMLElement;
      expect(rail.getAttribute('data-header-paradigm')).toBe('instream');
      expect(container.querySelector('.topbar-left .save-status-badge')).toBeNull();
      expect(container.querySelector('.topbar-left .emergence-menu-trigger')).toBeNull();
      expect(container.querySelector('button[aria-label="Инспектор свойств"]')).toBeNull();

      // При записи (saving) индикатор мягко проявляется, а при выделении узла появляется кнопка инспектора
      await act(async () => {
        editor.setSaveStatus('saving');
        editor.selectNode(rootId);
      });
      expect(container.querySelector('.topbar-left .save-status-badge.saving')).not.toBeNull();
      expect(container.querySelector('button[aria-label="Инспектор свойств"]')).not.toBeNull();
      await act(async () => {
        editor.setSaveStatus('saved');
        editor.selectNode(null);
      });

      // 2. Единая хлебная крошка «Пространство ▾» открывает создание новой карты без отдельной кнопки «Карта ▾»
      const spaceBtn = container.querySelector('.instream-space-trigger') as HTMLButtonElement;
      expect(spaceBtn.textContent).toContain('Ядро');
      await act(async () => {
        spaceBtn.click();
      });
      const newMapBtn = Array.from(
        container.querySelectorAll<HTMLButtonElement>('.topbar-left .dropdown-item'),
      ).find((b) => b.textContent?.includes('Новая карта'))!;
      await act(async () => {
        newMapBtn.click();
      });
      expect(createdCount).toBe(1);

      // 3. Единый левый ящик пространственной памяти переключает вкладки «Структура <-> История»
      const memBtn = container.querySelector('.instream-memory-trigger') as HTMLButtonElement;
      await act(async () => {
        memBtn.click();
      });
      expect(container.querySelector('.outline-drawer')).not.toBeNull();
      const toHistoryTab = Array.from(
        container.querySelectorAll<HTMLButtonElement>('.spatial-memory-tab'),
      ).find((b) => b.textContent?.includes('История'))!;
      await act(async () => {
        toHistoryTab.click();
      });
      expect(container.querySelector('.history-drawer')).not.toBeNull();
      await act(async () => {
        memBtn.click();
      });
      expect(container.querySelector('.history-drawer')).toBeNull();

      // 4. В центре — цельный русский ряд поверхностей («Капсулы», «Поток») + O(1) мультиплексор «Оптика ▾»
      const pillLabels = Array.from(
        container.querySelectorAll('.topbar-center .view-pill'),
      ).map((el) => el.textContent?.trim());
      expect(pillLabels).toEqual(['Органика', 'Капсулы', 'Радиус', 'Поток']);

      const opticsBtn = container.querySelector(
        '[data-testid="epistemic-optics-trigger"]',
      ) as HTMLButtonElement;
      expect(opticsBtn.textContent).toContain('Оптика');
      await act(async () => { opticsBtn.click(); });
      const optics = container.querySelectorAll<HTMLButtonElement>('[data-optic-id]');
      expect(optics.length).toBeGreaterThanOrEqual(4);
      const canvasShortcut = vi.fn();
      window.addEventListener('keydown', canvasShortcut);
      try {
        for (const control of [opticsBtn, ...Array.from(optics)]) {
          const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
          control.dispatchEvent(tab);
          expect(tab.defaultPrevented).toBe(false);
        }
        expect(canvasShortcut).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener('keydown', canvasShortcut);
      }
      const previews = new Set<string>();
      vi.useFakeTimers();
      try {
        for (const item of Array.from(optics)) {
          const previous = item.getAttribute('aria-pressed');
          act(() => {
            item.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
            vi.advanceTimersByTime(400);
          });
          const tip = document.getElementById(item.getAttribute('aria-describedby')!);
          expect(tip?.getAttribute('role')).toBe('tooltip');
          expect(tip?.querySelector('strong')?.textContent).toContain('?');
          expect(tip?.querySelector('p')?.textContent).toBeTruthy();
          previews.add(tip!.querySelector('svg')!.innerHTML);
          expect(item.getAttribute('aria-pressed')).toBe(previous);
          act(() => { item.dispatchEvent(new MouseEvent('pointerout', { bubbles: true })); });
          expect(tip!.isConnected).toBe(false);
        }
        expect(previews.size).toBe(optics.length);
      } finally {
        vi.useRealTimers();
      }
      await act(async () => { opticsBtn.click(); });


      // 5. Орбита Соприсутствия (⚭ Live P2P) вынесена в самостоятельную круглую капсулу вне .topbar-right без радиоантенны и без точки в покое
      const presenceOrbit = container.querySelector(
        '[data-testid="topbar-presence-orbit"]',
      ) as HTMLElement;
      expect(presenceOrbit).not.toBeNull();
      expect(container.querySelector('.topbar-right')?.contains(presenceOrbit)).toBe(false);
      expect(presenceOrbit.querySelector('svg.mmx-presence-orbit-glyph')).not.toBeNull();
      expect(presenceOrbit.querySelector('.collab-dot')).toBeNull();

      // 6. Единый правый узел «Проекция ▾» объединяет Живой показ (Слайд-шоу), Сохранение среды и Внешние представления
      const projBtn = container.querySelector('.instream-projection-trigger') as HTMLButtonElement;
      await act(async () => {
        projBtn.click();
      });
      const projItems = Array.from(
        container.querySelectorAll<HTMLButtonElement>('.topbar-right .dropdown-item'),
      );
      await act(async () => {
        projItems.find((b) => b.textContent?.includes('Слайд-шоу'))!.click();
      });
      expect(presentedCount).toBe(1);

      await act(async () => {
        projBtn.click();
      });
      await act(async () => {
        Array.from(
          container.querySelectorAll<HTMLButtonElement>('.topbar-right .dropdown-item'),
        )
          .find((b) => b.textContent?.includes('Сохранить на диск (.omx)'))!
          .click();
      });
      expect(savedCount).toBe(1);

      // 7. Кинетическое затихание шапки во время ввода текста в ветке холста (без сдвига геометрии)
      expect(rail.classList.contains('is-kinetically-quieted')).toBe(false);
      await act(async () => {
        editor.startEditing(rootId);
      });
      expect(rail.classList.contains('is-kinetically-quieted')).toBe(true);
      await act(async () => {
        editor.stopEditing();
      });
      expect(rail.classList.contains('is-kinetically-quieted')).toBe(false);

      // 8. Переключение в режим «Классика (Classic)» через окно Настроек и обратно в «Поток (InStream)»
      await act(async () => {
        (
          container.querySelector('button[aria-label="Вид и оформление"]') as HTMLButtonElement
        ).click();
      });
      await act(async () => {
        Array.from(
          container.querySelectorAll<HTMLButtonElement>('.view-appearance-popover .dropdown-item'),
        )
          .find((b) => b.textContent?.includes('Все настройки'))!
          .click();
      });
      const classicModeBtn = container.querySelector(
        '[data-header-paradigm="classic"]',
      ) as HTMLButtonElement;
      expect(classicModeBtn).not.toBeNull();
      await act(async () => {
        classicModeBtn.click();
      });
      expect(rail.getAttribute('data-header-paradigm')).toBe('classic');
      expect(container.querySelector('.topbar-left .emergence-menu-trigger')).not.toBeNull();
    } finally {
      collabSession?.stopSession();
    }
  });

  it('открывает MD-заметку по значку на ветке отдельно от файлов', async () => {
    registerBuiltinPlugins();
    const doc = createEmptyMapDocument('Карта');
    const editor = createEditorStore(doc);
    const id = editor.addChildNode(doc.rootIds[0]!, 'organic', { text: 'План', startEdit: false })!;
    editor.setNotesHtml(id, '<p>**Шаг**</p><p>Текст</p>');
    const openNote = vi.fn();
    await act(async () => {
      root.render(<>
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} onOpenMarkdownNote={openNote} />
        <NodeInspector editor={editor} activeTab="content" onTabChange={() => {}} onClose={() => {}} />
      </>);
    });
    const md = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'MD');
    await act(async () => { md!.click(); });
    expect(container.querySelector<HTMLTextAreaElement>('.inspector-body textarea')?.value).toBe('**Шаг**\nТекст');
    const badge = Array.from(container.querySelectorAll('svg title')).find((t) => t.textContent === 'Открыть заметку узла');
    await act(async () => { badge!.parentElement!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(openNote).toHaveBeenCalledWith(id);
    expect(editor.store.state.doc.nodes[id]!.attachments.notesHtml).toBe('<p>**Шаг**</p><p>Текст</p>');
  });

  it('отделяет мышление от контента узла в инспекторе', async () => {
    registerBuiltinPlugins();
    const editor = createEditorStore(createEmptyMapDocument('Тема'));
    const Inspector = () => {
      const [tab, setTab] = React.useState<InspectorTab>('content');
      return <NodeInspector editor={editor} activeTab={tab} onTabChange={setTab} onClose={() => {}} />;
    };
    await act(async () => { root.render(<Inspector />); });
    const tabs = container.querySelectorAll<HTMLButtonElement>('.inspector-tab');
    expect(tabs).toHaveLength(3);
    expect(container.querySelector('.inspector-body')?.textContent?.trim()).toMatch(/^ТИП КОНТЕНТА УЗЛА/);
    expect(container.querySelector('.notes-rich-editor')).toBeTruthy();
    expect(container.textContent).not.toContain('Создать развилку');
    await act(async () => { tabs[2]!.click(); });
    expect(container.textContent).toContain('Создать развилку');
    expect(container.textContent).toContain('Сделать якорем');
    expect(container.querySelector('.notes-rich-editor')).toBeNull();
    expect(container.textContent).not.toContain('ТИП КОНТЕНТА УЗЛА');
  });

  it('отображает верхнюю ручку поворота у центральной идеи, применяет поворот на холсте, в инспекторе и в SVG-экспорте, и сбрасывает по двойному клику', async () => {
    const doc = createEmptyMapDocument('Open-Source Launch');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    await act(async () => {
      root.render(
        <div className="editor-shell" style={{ width: 1280, height: 800 }}>
          <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />
          <NodeInspector
            editor={editor}
            activeTab="style"
            onTabChange={() => {}}
            onClose={() => {}}
          />
        </div>,
      );
    });

    // 1. Ручка поворота сверху над пунктирной рамкой присутствует у выбранной центральной идеи
    const rotateHandle = container.querySelector(
      `[data-node-rotate-handle="${rootId}"]`,
    ) as SVGGElement | null;
    expect(rotateHandle).not.toBeNull();

    // 2. Слайдер «Угол поворота узла» в инспекторе доступен для центральной идеи
    const rotSlider = container.querySelector(
      'input[aria-label="Угол поворота узла"]',
    ) as HTMLInputElement | null;
    expect(rotSlider).not.toBeNull();

    // 3. Поворот центральной идеи применяется к SVG-группе узла, гизмо трансформации и SVG-экспорту
    await act(async () => {
      editor.setNodeRotation(rootId, 25);
    });
    const centralGroup = container.querySelector(`g[data-node-id="${rootId}"]`) as SVGGElement;
    const transformGizmo = container.querySelector(
      `g[data-node-transform-gizmo="${rootId}"]`,
    ) as SVGGElement;
    expect(centralGroup.getAttribute('transform')).toContain('rotate(25.0,');
    expect(transformGizmo.getAttribute('transform')).toContain('rotate(25.0)');

    const exportedSvg = renderStandaloneSvg(editor.store.state.doc);
    expect(exportedSvg).toContain('rotate(25.0,');

    // 4. Двойной клик по ручке поворота сбрасывает угол в 0°
    await act(async () => {
      rotateHandle!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(editor.store.state.doc.nodes[rootId]!.geometry.rotation).toBeUndefined();
    expect(centralGroup.getAttribute('transform')).toBeNull();
  });
});
