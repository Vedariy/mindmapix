import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useStore } from '@tanstack/react-store';
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { DashboardView } from '../../components/dashboard/DashboardView';
import { HistoryDrawer } from '../../components/history/HistoryDrawer';
import { NodeInspector } from '../../components/inspector/NodeInspector';
import { OutlineDrawer } from '../../components/outline/OutlineDrawer';
import { PresentationOverlay } from '../../components/presentation/PresentationOverlay';
import { EditorToolbars } from '../../components/toolbar/EditorToolbars';
import { FastCaptureView } from '../../components/views/FastCaptureView';
import { RadialMapView } from '../../components/views/RadialMapView';
import { measureVisibleSubtreeBoundsY } from '../../core/layout/smartLayout';
import { createEmptyMapDocument } from '../../core/model/document';
import { resetAppSettings, updateAppSettings } from '../../core/store/appSettingsStore';
import { createEditorStore } from '../../core/store/editorStore';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { importImxArchive } from '../../io/imx/imxImporter';
import { mapRepository } from '../../io/storage/mapRepository';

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

  it('рендерит System_Architecture_MultiMap_v10.imx, 4-кнопочный пульт узла и все инструменты меню «•••»', async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(FIXTURES_DIR, 'System_Architecture_MultiMap_v10.imx')),
    );
    const bundle = importImxArchive(bytes, 'System_Architecture_MultiMap_v10.imx');
    await mapRepository.saveMap(bundle.document, bundle.assetBlobs);

    const editor = createEditorStore(bundle.document);
    const queryClient = new QueryClient();

    const Wrapper: React.FC = () => {
      const [tab, setTab] = React.useState<'style' | 'content'>('style');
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

    const outlineToggleBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Структура'),
    )!;
    await act(async () => {
      outlineToggleBtn.click();
    });
    expect(container.querySelector('.outline-drawer')).not.toBeNull();

    const slideShowBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Слайд-шоу'),
    )!;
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
      const [tab, setTab] = React.useState<'style' | 'content'>('style');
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
      const [tab, setTab] = React.useState<'style' | 'content'>('style');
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

  it('показывает «Мои карты» первым экраном при повторном визите, раскрывает шаблоны по запросу, открывает меню «⋯» и поддерживает поиск по «/»', async () => {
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

    expect(container.querySelector('.dashboard-sidebar')).not.toBeNull();
    expect(container.querySelector('.dashboard-main')).not.toBeNull();
    expect(container.textContent).toContain('Карты хранятся в этом браузере');
    expect(container.textContent).toContain('Скачать резервную копию');

    // При повторном визите (когда карты уже есть) витрина шаблонов свёрнута — сразу видны карточки карт
    expect(container.querySelector('.dash-starter-shelf')).toBeNull();
    expect(container.querySelector('.maps-grid')).not.toBeNull();

    // Открываем галерею кнопкой «Шаблоны» -> видим «Набросать идеи» и вкладки «Создать по шаблону» / «Открыть пример»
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
    expect(tabs.length).toBe(2);
    expect(tabs[0]!.textContent).toContain('Создать по шаблону');
    expect(tabs[1]!.textContent).toContain('Открыть пример');

    await act(async () => {
      tabs[1]!.click();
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

    // Меню «⋯» на карточке раскрывает сведения об узлах и команду удаления
    const moreBtn = container.querySelector('.map-card-menu-btn') as HTMLButtonElement;
    expect(moreBtn).not.toBeNull();
    await act(async () => {
      moreBtn.click();
    });
    const popoverText = container.querySelector('.map-card-popover')?.textContent ?? '';
    expect(popoverText).toContain('узлов');
    expect(popoverText).toContain('Удалить карту');

    // Горячая клавиша «/» фокусирует строку поиска
    const searchInput = container.querySelector('.dash-search-input') as HTMLInputElement;
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
    });
    expect(document.activeElement).toBe(searchInput);

    // Переключение библиотеки из карточек (grid) в компактный табличный список (list)
    const viewButtons = Array.from(
      container.querySelectorAll('.dash-view-btn'),
    ) as HTMLButtonElement[];
    expect(viewButtons.length).toBe(2);
    await act(async () => {
      viewButtons[1]!.click();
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

    // 1. В верхней шапке нет дублей кнопок создания/Undo, а «Структура» и «История» стоят рядом в левом блоке
    expect(
      container.querySelector('.topbar-left button[aria-label="История изменений"]'),
    ).not.toBeNull();
    expect(
      Array.from(container.querySelectorAll<HTMLButtonElement>('.editor-top-rail button')).some(
        (b) => b.title.includes('Добавить органическую ветку'),
      ),
    ).toBe(false);

    // Нижний док объединяет базовое ядро создания и пользовательские Fast-кнопки без дубликатов
    const fastAnchor = container.querySelector('.fast-toolbar-anchor') as HTMLDivElement;
    expect(fastAnchor).not.toBeNull();
    expect(fastAnchor.classList.contains('dock-bottom')).toBe(true);
    const branchButtonsInBottomDock = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.fast-toolbar-btn'),
    ).filter((b) => b.title.includes('Добавить органическую ветку'));
    expect(branchButtonsInBottomDock).toHaveLength(1);

    const nodesBefore = Object.keys(editor.store.state.doc.nodes).length;
    const addBranchFastBtn = branchButtonsInBottomDock[0]!;
    await act(async () => {
      addBranchFastBtn.click();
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

  it('удаляет новую пустую ветку по Esc в InlineEditor, рендерит компактный Инспектор холста с крутизной веток и встроенный переключатель пространства', async () => {
    resetAppSettings();
    await act(async () => {
      updateAppSettings({ uiAppearance: 'dark' });
    });

    const editor = createEditorStore(createEmptyMapDocument('Local Mac'));
    let switchedToMapId: string | null = null;

    const Wrapper: React.FC = () => {
      const [inspectorOpen, setInspectorOpen] = React.useState(true);
      const [inspectorTab, setInspectorTab] = React.useState<'style' | 'content'>('style');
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

    // 2. Сброс выделения переводит Инспектор в компактную карточку «Холст и стиль карты» (.is-empty)
    // с реальным тёмным цветом холста (#111622) вместо белого и слайдером крутизны изгиба веток
    await act(async () => {
      editor.selectNode(null);
    });
    const inspector = container.querySelector('.inspector-drawer') as HTMLElement;
    expect(inspector.classList.contains('is-empty')).toBe(true);
    expect(inspector.textContent).toContain('Холст и стиль карты');
    expect(inspector.textContent).toContain('Авто (по теме)');
    expect(inspector.textContent).not.toContain('Белый');

    const bgInput = inspector.querySelector(
      'input[aria-label="Цвет фона холста"]',
    ) as HTMLInputElement;
    expect(bgInput.value.toLowerCase()).toBe('#111622');

    const gentleChip = Array.from(inspector.querySelectorAll<HTMLButtonElement>('.popup-chip')).find(
      (b) => b.textContent === 'Пологий',
    )!;
    await act(async () => {
      gentleChip.click();
    });
    expect(editor.store.state.doc.settings.branchSteepness).toBe(0.15);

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

    // 1. На холсте у развёрнутых не-активных веток с детьми отображается индикатор развилки «−»
    const foldToggleLvl1 = container.querySelector(
      `[data-fold-toggle="${lvl1Id}"]`,
    ) as SVGGElement;
    expect(foldToggleLvl1).not.toBeNull();
    expect(foldToggleLvl1.getAttribute('data-fold-state')).toBe('expanded');

    // Клик по «−» на холсте сворачивает поддерево Бэкенд -> появляется бейдж +2
    await act(async () => {
      foldToggleLvl1.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(editor.store.state.doc.nodes[lvl1Id]!.collapsed).toBe(true);
    const collapsedBadgeLvl1 = container.querySelector(
      `[data-fold-toggle="${lvl1Id}"]`,
    ) as SVGGElement;
    expect(collapsedBadgeLvl1).not.toBeNull();
    expect(collapsedBadgeLvl1.getAttribute('data-fold-state')).toBe('collapsed');
    expect(collapsedBadgeLvl1.textContent).toContain('+2');

    // Клик по бейджу +2 разворачивает обратно
    await act(async () => {
      collapsedBadgeLvl1.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(editor.store.state.doc.nodes[lvl1Id]!.collapsed).toBe(false);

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

    // 1. Открываем панель истории кнопкой в тулбаре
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
});
