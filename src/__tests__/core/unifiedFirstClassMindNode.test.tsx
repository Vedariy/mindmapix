// SPDX-License-Identifier: MIT

import { strToU8, unzipSync, zipSync } from 'fflate';
import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { OutlineDrawer } from '../../components/outline/OutlineDrawer';
import { FilePreviewSplitPane } from '../../components/viewer/FilePreviewSplitPane';
import { getSourceAnchorPoint, getTargetAnchorPoint } from '../../core/geometry/bezier';
import {
  distancePointToCanvasNode,
  findCanvasDropTargetNodeId,
  findCanvasObjectsInRect,
} from '../../core/geometry/hitTest';
import {
  createEmptyMapDocument,
  getFreeRootIds,
  getVisibleNodeIds,
  isFreeRootNode,
} from '../../core/model/document';
import { createSubmapFromNode } from '../../core/model/submap';
import type { MapDocument } from '../../core/model/types';
import { createEditorStore } from '../../core/store/editorStore';
import { decodeOmxArchive, encodeOmxArchive } from '../../io/omx/omxCodec';
import { registerAssetInMemoryCache } from '../../io/storage/mapRepository';
import { registerBuiltinPlugins } from '../../plugins';
import { resolveStickyScene } from '../../plugins/sticky-clusters';

// Миниатюрный валидный 1x1 PNG
const TINY_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

describe('Unified First-Class MindNode Architecture', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    registerBuiltinPlugins();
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

  function mockCanvasViewportRect() {
    const mockRect = {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 1280,
      bottom: 800,
      width: 1280,
      height: 800,
      toJSON: () => ({}),
    } as DOMRect;
    const svgStage = container.querySelector('svg.canvas-stage') as SVGSVGElement | null;
    expect(svgStage).toBeTruthy();
    vi.spyOn(svgStage!, 'getBoundingClientRect').mockReturnValue(mockRect);
    if (svgStage!.parentElement) {
      vi.spyOn(svgStage!.parentElement, 'getBoundingClientRect').mockReturnValue(mockRect);
    }
    return svgStage!;
  }

  it('1. Инвариантность ID, координат и безрамочного/глиф-вида при магнитной привязке (+ createBranch) и Alt-откреплении ветки с поддеревом', async () => {
    const doc = createEmptyMapDocument('Инвариантность узлов');
    const editor = createEditorStore(doc);
    const centralId = editor.store.state.doc.rootIds[0]!;

    const branchId = editor.addChildNode(centralId, 'organic', {
      text: 'UR «ОНО» · Факты и Риски',
      position: { x: 220, y: -80 },
    });
    expect(branchId).toBeTruthy();

    // Регистрируем изображение в кэше и создаём безрамочный свободный медиа-узел
    const imgAssetId = 'asset_terrace_img';
    registerAssetInMemoryCache(
      editor.store.state.doc.id,
      imgAssetId,
      TINY_PNG_BYTES,
      'image/png',
    );

    const freeImgId = editor.addFreeNode({
      position: { x: 430, y: -90 },
      width: 150,
      height: 220,
      userSized: true,
      text: '',
      presentation: 'frameless-media',
      assetMetas: [
        {
          id: imgAssetId,
          mimeType: 'image/png',
          byteSize: TINY_PNG_BYTES.byteLength,
          width: 320,
          height: 480,
          originalName: 'terrace.png',
        },
      ],
      content: {
        type: 'image',
        assetId: imgAssetId,
        width: 320,
        height: 480,
      },
      fallbackRepresentation: { visual: { kind: 'icon', icon: 'image' } },
    });

    // Создаём второй свободный узел — аудиофайл с глифом динамика
    const audioAssetId = 'asset_lecture_mp3';
    const freeAudioId = editor.addFreeNode({
      position: { x: 420, y: 160 },
      width: 112,
      height: 98,
      userSized: true,
      text: 'Лекция 1',
      presentation: 'glyph',
      assetMetas: [
        {
          id: audioAssetId,
          mimeType: 'audio/mpeg',
          byteSize: 2048,
          originalName: 'Лекция 1.mp3',
        },
      ],
      content: {
        type: 'audio',
        assetId: audioAssetId,
      },
      fallbackRepresentation: {
        visual: { kind: 'icon', icon: 'speaker' },
        text: 'Лекция 1',
      },
      attachedFiles: [
        {
          id: 'att_lecture_1',
          assetId: audioAssetId,
          name: 'Лекция 1.mp3',
          mimeType: 'audio/mpeg',
          byteSize: 2048,
        },
      ],
    });

    expect(isFreeRootNode(editor.store.state.doc, freeImgId)).toBe(true);
    expect(isFreeRootNode(editor.store.state.doc, freeAudioId)).toBe(true);

    // Центрируем камеру на (0,0) с zoom=1: экранные координаты = world + (640, 400)
    editor.setViewport({ x: 640, y: 400, zoom: 1 });

    await act(async () => {
      root.render(
        <MindMapCanvas
          editor={editor}
          spacePressed={false}
          onOpenInspectorTab={() => {}}
        />,
      );
    });
    mockCanvasViewportRect();

    // 1A. Выбираем ветку branchId и вытягиваем «+» (.bt-orb-organic) прямо на сидящий свободный медиа-узел freeImgId (430, -90) -> client (1070, 310)
    await act(async () => {
      editor.selectNode(branchId!);
    });

    const organicCreateOrb = container.querySelector('.bt-orb-organic') as SVGGElement | null;
    expect(organicCreateOrb).toBeTruthy();

    await act(async () => {
      organicCreateOrb!.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientX: 640 + 240,
          clientY: 400 - 80,
        }),
      );
    });

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          clientX: 640 + 430,
          clientY: 400 - 90,
        }),
      );
    });

    // Во время наведения луча «+» на свободный узел должна появиться зелёная подсветка захвата data-free-node-frame="convert"
    const convertFrame = container.querySelector(
      `g[data-node-id="${freeImgId}"] [data-free-node-frame="convert"]`,
    );
    expect(convertFrame).toBeTruthy();

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          clientX: 640 + 430,
          clientY: 400 - 90,
        }),
      );
    });

    const linkedImg = editor.store.state.doc.nodes[freeImgId]!;
    expect(linkedImg).toBeDefined();
    // ID, координаты, размеры и безрамочный вид полностью сохранились на месте!
    expect(linkedImg.id).toBe(freeImgId);
    expect(linkedImg.parentId).toBe(branchId);
    expect(isFreeRootNode(editor.store.state.doc, freeImgId)).toBe(false);
    expect(linkedImg.geometry.x).toBe(430);
    expect(linkedImg.geometry.y).toBe(-90);
    expect(linkedImg.geometry.width).toBe(150);
    expect(linkedImg.geometry.height).toBe(220);
    expect(linkedImg.presentation).toBe('frameless-media');
    expect(editor.store.state.doc.nodes[branchId!]!.childrenIds).toContain(freeImgId);

    // В DOM привязанный медиа-узел по-прежнему рендерится как g.frameless-mind-node без навязанной рамки box-узла
    const renderedLinkedImgGroup = container.querySelector(`g[data-node-id="${freeImgId}"]`);
    expect(renderedLinkedImgGroup?.classList.contains('frameless-mind-node')).toBe(true);

    // Привязываем аудио-глиф на месте через store API и убеждаемся, что глиф, размер и прикреплённый файл сохранились
    await act(async () => {
      editor.attachFreeNodesToParent([freeAudioId], centralId, { keepWorldPosition: true });
    });
    const linkedAudio = editor.store.state.doc.nodes[freeAudioId]!;
    expect(linkedAudio.parentId).toBe(centralId);
    expect(linkedAudio.geometry.x).toBe(420);
    expect(linkedAudio.geometry.y).toBe(160);
    expect(linkedAudio.presentation).toBe('glyph');
    expect(linkedAudio.attachments.attachedFiles?.[0]?.name).toBe('Лекция 1.mp3');

    // 1B. Создаём поддерево под branchId (ветка + дочерний узел) и кросс-связь Relationship,
    // а затем открепляем всю ветку с поддеревом в свободное пространство (как при Alt+Drag в пустое поле)
    let subChildId: string | null = null;
    let relId: string | null = null;
    let detached: string[] = [];
    await act(async () => {
      subChildId = editor.addChildNode(freeImgId, 'box', {
        text: 'Подветка террасы',
        position: { x: 590, y: -90 },
      });
      relId = editor.addRelationship(freeImgId, freeAudioId, 'Аудиогид');
      detached = editor.detachNodesToFreeSpace([branchId!], {
        targetWorldPoints: new Map([[branchId!, { x: 260, y: -220 }]]),
      });
    });
    expect(subChildId).toBeTruthy();
    expect(relId).toBeTruthy();
    expect(detached).toEqual([branchId!]);

    const afterDetachDoc = editor.store.state.doc;
    // Откреплённая ветка стала свободным корнем (мини-островом), сохранив свой ID, детей и кросс-связь Relationship!
    expect(isFreeRootNode(afterDetachDoc, branchId!)).toBe(true);
    expect(afterDetachDoc.nodes[branchId!]!.childrenIds).toContain(freeImgId);
    expect(afterDetachDoc.nodes[freeImgId]!.childrenIds).toContain(subChildId!);
    expect((afterDetachDoc.relationships ?? []).some((r) => r.id === relId)).toBe(true);
  });

  it('2. Превращение любого Свободного узла в Центральную идею и авто-перепривязка кластера вокруг неё', () => {
    const doc = createEmptyMapDocument('Первая центральная идея');
    const editor = createEditorStore(doc);
    const firstCentralId = editor.store.state.doc.rootIds[0]!;

    // Далеко на востоке накидываем 3 свободных узла рядом друг с другом
    const futureCenterId = editor.addFreeNode({
      position: { x: 900, y: 0 },
      text: 'Новая ось синтеза',
      presentation: 'sticky-note',
    });
    const satelliteA = editor.addFreeNode({
      position: { x: 900, y: 95 },
      text: 'Спутник А',
      presentation: 'sticky-note',
    });
    const satelliteB = editor.addFreeNode({
      position: { x: 1040, y: 45 },
      text: 'Спутник Б',
      presentation: 'sticky-note',
    });

    // Изначально все три свободных узла заякорены на единственную центральную идею firstCentralId
    expect(editor.store.state.doc.nodes[satelliteA]!.projection?.anchorNodeId).toBe(
      firstCentralId,
    );

    // Повышаем futureCenterId до новой Центральной идеи
    const promoted = editor.promoteFreeNodeToCentralIdea(futureCenterId);
    expect(promoted).toBe(true);

    const docAfterPromote = editor.store.state.doc;
    expect(docAfterPromote.rootIds).toContain(futureCenterId);
    expect(docAfterPromote.nodes[futureCenterId]!.kind).toBe('central');
    expect(docAfterPromote.nodes[futureCenterId]!.parentId).toBeNull();
    expect(isFreeRootNode(docAfterPromote, futureCenterId)).toBe(false);

    // Окружающие свободные узлы перепривязались к новой центральной идее и образовали вокруг неё органический кластер
    expect(docAfterPromote.nodes[satelliteA]!.projection?.anchorNodeId).toBe(futureCenterId);
    expect(docAfterPromote.nodes[satelliteB]!.projection?.anchorNodeId).toBe(futureCenterId);

    const scene = resolveStickyScene(docAfterPromote);
    expect(scene.clusters.length).toBe(1);
    expect(scene.clusters[0]!.anchorNodeId).toBe(futureCenterId);
    expect(scene.clusters[0]!.memberIds.sort()).toEqual([satelliteA, satelliteB].sort());

    // Двигаем новую центральную идею на (+50, -30) — кластер вокруг неё едет синхронно!
    editor.moveNodesBy([futureCenterId], 50, -30);
    expect(editor.store.state.doc.nodes[satelliteA]!.geometry.x).toBe(950);
    expect(editor.store.state.doc.nodes[satelliteA]!.geometry.y).toBe(65);
    expect(editor.store.state.doc.nodes[satelliteB]!.geometry.x).toBe(1090);
    expect(editor.store.state.doc.nodes[satelliteB]!.geometry.y).toBe(15);

    // Разжалуем вторую центральную идею обратно в свободный узел
    const demoted = editor.demoteCentralIdeaToFreeNode(futureCenterId);
    expect(demoted).toBe(true);
    expect(isFreeRootNode(editor.store.state.doc, futureCenterId)).toBe(true);
    expect(editor.store.state.doc.rootIds).toEqual([firstCentralId]);
  });

  it('3. Масштабирование, вращение (Transform Gizmo), повёрнутый хит-тест / Безье и полноразмерный Quick Look по Esc', async () => {
    const doc = createEmptyMapDocument('Трансформации и Quick Look');
    const editor = createEditorStore(doc);

    const imgAssetId = 'asset_hi_res_diagram';
    registerAssetInMemoryCache(
      editor.store.state.doc.id,
      imgAssetId,
      TINY_PNG_BYTES,
      'image/png',
    );

    const mediaNodeId = editor.addFreeNode({
      position: { x: 300, y: 100 },
      width: 200,
      height: 100,
      userSized: true,
      text: 'Архитектурная схема',
      presentation: 'frameless-media',
      assetMetas: [
        {
          id: imgAssetId,
          mimeType: 'image/png',
          byteSize: TINY_PNG_BYTES.byteLength,
          width: 1920,
          height: 1080,
          originalName: 'architecture-hi-res.png',
        },
      ],
      content: {
        type: 'image',
        assetId: imgAssetId,
        width: 1920,
        height: 1080,
      },
      fallbackRepresentation: {
        visual: { kind: 'icon', icon: 'image' },
        text: 'Архитектурная схема',
      },
    });

    // Масштабируем и поворачиваем узел на 90°
    editor.resizeNode(mediaNodeId, 240, 80);
    editor.setNodeRotation(mediaNodeId, 90);

    const rotatedDoc = editor.store.state.doc;
    const rotatedNode = rotatedDoc.nodes[mediaNodeId]!;
    expect(rotatedNode.geometry.width).toBe(240);
    expect(rotatedNode.geometry.height).toBe(80);
    expect(rotatedNode.geometry.rotation).toBe(90);

    // При повороте 240x80 вокруг (300, 100) на 90°:
    // точка (300, 200) попадает внутрь вертикально развёрнутого прямоугольника (|dy|=100 <= 120 -> distance = 0),
    // а точка (400, 100) оказывается снаружи (|dx|=100 > 40 -> distance = 60)!
    const visibleSet = new Set(getVisibleNodeIds(rotatedDoc));
    expect(distancePointToCanvasNode(rotatedDoc, rotatedNode, { x: 300, y: 200 }, visibleSet)).toBe(
      0,
    );
    expect(
      distancePointToCanvasNode(rotatedDoc, rotatedNode, { x: 400, y: 100 }, visibleSet),
    ).toBeGreaterThan(50);
    expect(
      findCanvasDropTargetNodeId(rotatedDoc, { x: 300, y: 200 }, { captureRadius: 4 }),
    ).toBe(mediaNodeId);
    expect(
      findCanvasDropTargetNodeId(rotatedDoc, { x: 400, y: 100 }, { captureRadius: 4 }),
    ).toBeNull();

    // OBB Marquee Selection тоже учитывает поворот
    const marqueeHit = findCanvasObjectsInRect(rotatedDoc, {
      minX: 285,
      minY: 195,
      maxX: 315,
      maxY: 215,
    });
    expect(marqueeHit.nodeIds).toContain(mediaNodeId);

    // Боковой якорь Безье на 90° выбирает грань с подписью: восток x = 340, запад x = 280
    const eastOutAnchor = getSourceAnchorPoint(rotatedNode, { x: 500, y: 100 });
    expect(eastOutAnchor.x).toBeCloseTo(340, 3);
    const westInAnchor = getTargetAnchorPoint(rotatedNode, { x: 0, y: 100 });
    expect(westInAnchor.x).toBeCloseTo(280, 3);

    // Проверяем рендер рамки трансформации (4 угла + ручка вращения + кнопка Quick Look 🔍)
    editor.selectNode(mediaNodeId);
    await act(async () => {
      root.render(
        <MindMapCanvas
          editor={editor}
          spacePressed={false}
          onOpenInspectorTab={() => {}}
        />,
      );
    });

    const gizmo = container.querySelector(`[data-node-transform-gizmo="${mediaNodeId}"]`);
    expect(gizmo).toBeTruthy();
    expect(
      container.querySelectorAll(`[data-node-resize-handle^="${mediaNodeId}:"]`).length,
    ).toBe(4);
    expect(container.querySelector(`[data-node-rotate-handle="${mediaNodeId}"]`)).toBeTruthy();

    const quickLookBtn = container.querySelector(
      `[data-node-quick-look="${mediaNodeId}"]`,
    ) as SVGGElement | null;
    expect(quickLookBtn).toBeTruthy();

    // Открываем полноразмерный Quick Look кликом по 🔍 и закрываем по клавише Escape
    await act(async () => {
      quickLookBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const modal = container.querySelector('[data-testid="node-quick-look-modal"]');
    expect(modal).toBeTruthy();
    expect(modal?.textContent).toContain('1920 × 1080 px');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="node-quick-look-modal"]')).toBeNull();

    // Сброс размера и угла вращения
    await act(async () => {
      editor.resetNodeSizeAndRotation(mediaNodeId);
    });
    expect(editor.store.state.doc.nodes[mediaNodeId]!.geometry.rotation).toBeUndefined();
    expect(editor.store.state.doc.nodes[mediaNodeId]!.geometry.userSized).toBe(false);
  });

  it('4. OutlineDrawer находит безымянные медиа/файлы по семантическим типам (image, zip), а ZipArchiveViewer распаковывает файл из ZIP прямо на холст', async () => {
    const doc = createEmptyMapDocument('Поиск и ZIP SplitReader');
    const editor = createEditorStore(doc);

    // Безымянная картинка из буфера обмена (text === '')
    const unnamedImgNodeId = editor.addFreeNode({
      position: { x: 340, y: -120 },
      text: '',
      presentation: 'frameless-media',
      assetMetas: [
        {
          id: 'clip_img_1',
          mimeType: 'image/png',
          byteSize: TINY_PNG_BYTES.byteLength,
          width: 400,
          height: 300,
        },
      ],
      content: { type: 'image', assetId: 'clip_img_1', width: 400, height: 300 },
      fallbackRepresentation: { visual: { kind: 'icon', icon: 'image' } },
    });

    // Реальный ZIP-архив с вложенными файлами
    const realZipBytes = zipSync({
      'docs/spec.md': strToU8('# Спецификация узла\nЕдиная модель MindNode'),
      'assets/logo.png': TINY_PNG_BYTES,
    });
    const zipAssetId = 'asset_bundle_zip';
    registerAssetInMemoryCache(
      editor.store.state.doc.id,
      zipAssetId,
      realZipBytes,
      'application/zip',
    );

    const zipAttachedFile = {
      id: 'att_zip_1',
      assetId: zipAssetId,
      name: 'project-bundle.zip',
      mimeType: 'application/zip',
      byteSize: realZipBytes.byteLength,
    };
    const zipFreeNodeId = editor.addFreeNode({
      position: { x: 360, y: 140 },
      text: 'project-bundle.zip',
      presentation: 'glyph',
      assetMetas: [
        {
          id: zipAssetId,
          mimeType: 'application/zip',
          byteSize: realZipBytes.byteLength,
          originalName: 'project-bundle.zip',
        },
      ],
      content: {
        type: 'file',
        assetId: zipAssetId,
        fileName: 'project-bundle.zip',
        mimeType: 'application/zip',
        byteSize: realZipBytes.byteLength,
      },
      fallbackRepresentation: {
        visual: { kind: 'icon', icon: 'archive' },
        text: 'project-bundle.zip',
      },
      attachedFiles: [zipAttachedFile],
    });

    // 4A. Проверяем OutlineDrawer: секцию «Свободные узлы» и поиск по токенам «image» и «zip»
    await act(async () => {
      root.render(<OutlineDrawer editor={editor} onClose={() => {}} />);
    });

    const freeSection = container.querySelector('[data-testid="outline-free-nodes-section"]');
    expect(freeSection).toBeTruthy();
    expect(
      container.querySelector(`[data-outline-node-id="${unnamedImgNodeId}"]`),
    ).toBeTruthy();
    expect(
      container.querySelector(`[data-outline-node-id="${zipFreeNodeId}"]`),
    ).toBeTruthy();

    const searchInput = container.querySelector(
      '.outline-drawer input',
    ) as HTMLInputElement | null;
    expect(searchInput).toBeTruthy();

    const setReactInputValue = (el: HTMLInputElement, val: string) => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    await act(async () => {
      setReactInputValue(searchInput!, 'image');
    });
    expect(
      container.querySelector(`[data-outline-node-id="${unnamedImgNodeId}"]`),
    ).toBeTruthy();
    expect(container.querySelector(`[data-outline-node-id="${zipFreeNodeId}"]`)).toBeNull();

    await act(async () => {
      setReactInputValue(searchInput!, 'zip');
    });
    expect(
      container.querySelector(`[data-outline-node-id="${zipFreeNodeId}"]`),
    ).toBeTruthy();
    expect(
      container.querySelector(`[data-outline-node-id="${unnamedImgNodeId}"]`),
    ).toBeNull();

    // 4B. Рендерим FilePreviewSplitPane с ZIP-архивом и извлекаем docs/spec.md кнопкой «На холст»
    const extractedFiles: File[] = [];
    await act(async () => {
      root.render(
        <FilePreviewSplitPane
          docId={editor.store.state.doc.id}
          request={{
            files: [zipAttachedFile],
            activeIndex: 0,
            sourceLabel: 'project-bundle.zip',
          }}
          isDark={false}
          widthPercent={45}
          onSelectIndex={() => {}}
          onClose={() => {}}
          onExtractFileToCanvas={(entryFile) => {
            extractedFiles.push(entryFile);
            editor.addFreeNode({
              position: { x: 520, y: 140 },
              text: entryFile.name,
              presentation: 'glyph',
              content: {
                type: 'file',
                assetId: 'extracted_spec_asset',
                fileName: entryFile.name,
                mimeType: entryFile.type || 'text/markdown',
                byteSize: entryFile.size,
              },
              fallbackRepresentation: {
                visual: { kind: 'icon', icon: 'file' },
                text: entryFile.name,
              },
            });
          }}
        />,
      );
    });

    const zipViewer = container.querySelector('[data-testid="zip-archive-viewer"]');
    expect(zipViewer).toBeTruthy();
    expect(container.querySelector('[data-zip-entry="docs/spec.md"]')).toBeTruthy();
    expect(container.querySelector('[data-zip-entry="assets/logo.png"]')).toBeTruthy();

    const extractSpecBtn = container.querySelector(
      '[data-zip-extract-to-canvas="docs/spec.md"]',
    ) as HTMLButtonElement | null;
    expect(extractSpecBtn).toBeTruthy();

    await act(async () => {
      extractSpecBtn!.click();
    });

    expect(extractedFiles.length).toBe(1);
    expect(extractedFiles[0]!.name).toBe('spec.md');
    expect(extractSpecBtn!.textContent).toContain('На холсте');
    expect(
      getFreeRootIds(editor.store.state.doc).some(
        (fid) => editor.store.state.doc.nodes[fid]?.text === 'spec.md',
      ),
    ).toBe(true);
  });

  it('5. Жизненный цикл: авто-миграция legacy sticky-заметок, перенос кластеров в Sub-map и сборка мусора осиротевших ассетов при сохранении .omx', () => {
    // 5A. Legacy v1 документ с заметками в doc.pluginData['sticky-clusters'].notes
    const rawLegacyDoc = createEmptyMapDocument('Legacy карта');
    const centralId = rawLegacyDoc.rootIds[0]!;
    rawLegacyDoc.pluginData = {
      'sticky-clusters': {
        notes: {
          legacy_note_1: {
            id: 'legacy_note_1',
            text: 'Старая заметка v1',
            anchorNodeId: centralId,
            offsetX: 180,
            offsetY: -60,
            colorTone: 'mint',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        },
        clustersMeta: {
          cluster_legacy_note_1: { title: 'Бэклог идей' },
        },
      },
    };

    const legacyBytes = strToU8(JSON.stringify(rawLegacyDoc));
    const decodedBundle = decodeOmxArchive(legacyBytes);
    const migratedDoc: MapDocument = decodedBundle.document;

    expect(migratedDoc.nodes.legacy_note_1).toBeDefined();
    expect(isFreeRootNode(migratedDoc, 'legacy_note_1')).toBe(true);
    expect(migratedDoc.nodes.legacy_note_1!.text).toBe('Старая заметка v1');
    expect(migratedDoc.nodes.legacy_note_1!.presentation).toBe('sticky-note');
    expect(migratedDoc.nodes.legacy_note_1!.projection?.anchorNodeId).toBe(centralId);
    // Дублирующее хранилище notes в pluginData очищено, а clustersMeta сохранён
    const rawStickyAfter = migratedDoc.pluginData?.['sticky-clusters'] as
      | Record<string, unknown>
      | undefined;
    expect(rawStickyAfter?.notes).toBeUndefined();
    expect(rawStickyAfter?.clustersMeta).toEqual({
      cluster_legacy_note_1: { title: 'Бэклог идей' },
    });

    // 5B. Выделение ветки в Sub-map переносит и жёсткие подветки, и проекционно привязанные к ней свободные узлы с их ассетами
    const editor = createEditorStore(createEmptyMapDocument('Родительская карта'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const targetBranchId = editor.addChildNode(rootId, 'organic', {
      text: 'Модуль аналитики',
      position: { x: 320, y: 0 },
    })!;

    const liveAssetId = 'asset_live_chart';
    const orphanAssetId = 'asset_deleted_orphan';

    const anchoredFreeMediaId = editor.addFreeNode({
      position: { x: 420, y: 40 },
      anchorNodeId: targetBranchId,
      text: 'График метрик',
      presentation: 'frameless-media',
      assetMetas: [
        {
          id: liveAssetId,
          mimeType: 'image/png',
          byteSize: TINY_PNG_BYTES.byteLength,
          width: 100,
          height: 100,
        },
      ],
      content: { type: 'image', assetId: liveAssetId, width: 100, height: 100 },
    });
    const orphanMediaNodeId = editor.addFreeNode({
      position: { x: -400, y: 0 },
      anchorNodeId: rootId,
      text: 'Временный скриншот',
      presentation: 'frameless-media',
      assetMetas: [
        {
          id: orphanAssetId,
          mimeType: 'image/png',
          byteSize: TINY_PNG_BYTES.byteLength,
          width: 100,
          height: 100,
        },
      ],
      content: { type: 'image', assetId: orphanAssetId, width: 100, height: 100 },
    });

    // Удаляем временный медиа-узел, оставляя orphanAssetId висеть в doc.assets
    editor.deleteNodes([orphanMediaNodeId]);
    expect(editor.store.state.doc.assets[orphanAssetId]).toBeDefined();

    // Извлекаем Sub-map из targetBranchId
    const submapBundle = createSubmapFromNode({
      sourceDoc: editor.store.state.doc,
      nodeId: targetBranchId,
      sourceAssetBlobs: {
        [liveAssetId]: TINY_PNG_BYTES,
        [orphanAssetId]: TINY_PNG_BYTES,
      },
    });
    const subFreeIds = getFreeRootIds(submapBundle.document);
    expect(subFreeIds.length).toBe(1);
    const transferredFree = submapBundle.document.nodes[subFreeIds[0]!]!;
    expect(transferredFree.text).toBe('График метрик');
    expect(transferredFree.projection?.anchorNodeId).toBe(submapBundle.document.rootIds[0]);
    expect(submapBundle.document.assets[liveAssetId]).toBeDefined();
    expect(submapBundle.assetBlobs[liveAssetId]).toBeDefined();
    expect(submapBundle.document.assets[orphanAssetId]).toBeUndefined();
    expect(anchoredFreeMediaId).toBeTruthy();

    // 5C. Сборка мусора ассетов при сохранении .omx: живой ассет сохраняется, осиротевший — вычищается из document.json и assets/*
    const omxZip = encodeOmxArchive(editor.store.state.doc, {
      [liveAssetId]: TINY_PNG_BYTES,
      [orphanAssetId]: TINY_PNG_BYTES,
    });
    const unpackedOmx = unzipSync(omxZip);
    expect(unpackedOmx[`assets/${liveAssetId}`]).toBeDefined();
    expect(unpackedOmx[`assets/${orphanAssetId}`]).toBeUndefined();

    const roundtripped = decodeOmxArchive(omxZip);
    expect(roundtripped.document.assets[liveAssetId]).toBeDefined();
    expect(roundtripped.document.assets[orphanAssetId]).toBeUndefined();
  });
});
