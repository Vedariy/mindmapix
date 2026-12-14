// SPDX-License-Identifier: MIT

import { strToU8, zipSync } from 'fflate';
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import {
  createEmptyMapDocument,
  getFreeRootIds,
  isFreeRootNode,
} from '../../core/model/document';
import {
  registerPlugin,
  setPluginEnabled,
  unregisterPlugin,
} from '../../core/plugins/registry';
import type { MindMapixPlugin } from '../../core/plugins/types';
import { createEditorStore } from '../../core/store/editorStore';
import { registerBuiltinPlugins } from '../../plugins';

const TINY_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

describe('Empty-Space Canvas Gestures: Double-Click Sticky Note & Long-Press Create Pad', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    registerBuiltinPlugins();
    setPluginEnabled('sticky-clusters', true);
    setPluginEnabled('media-content', true);

    container = document.createElement('div');
    container.style.width = '1280px';
    container.style.height = '800px';
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(async () => {
    unregisterPlugin('test-future-av-capture');
    setPluginEnabled('sticky-clusters', true);
    setPluginEnabled('media-content', true);
    vi.useRealTimers();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  function mockCanvasStageRect() {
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

  it('1. Двойной щелчок по пустому пространству всегда создаёт Заметку в точке клика (и с плагином, и через фолбэк ядра)', async () => {
    const doc = createEmptyMapDocument('Двойной клик');
    const editor = createEditorStore(doc);
    // Камера: (640, 400), zoom = 1 -> client(900, 260) соответствует world(260, -140)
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
    const svgStage = mockCanvasStageRect();

    // Без включения quickDropMode дважды кликаем по пустому холсту в точке (900, 260)
    await act(async () => {
      svgStage.dispatchEvent(
        new MouseEvent('dblclick', {
          bubbles: true,
          cancelable: true,
          clientX: 900,
          clientY: 260,
        }),
      );
    });

    const freeIds1 = getFreeRootIds(editor.store.state.doc);
    expect(freeIds1).toHaveLength(1);
    const createdNote = editor.store.state.doc.nodes[freeIds1[0]!]!;
    expect(isFreeRootNode(editor.store.state.doc, createdNote.id)).toBe(true);
    expect(createdNote.presentation).toBe('sticky-note');
    expect(createdNote.geometry.x).toBe(260);
    expect(createdNote.geometry.y).toBe(-140);
    expect(editor.store.state.editingNodeId).toBe(createdNote.id);

    // Завершаем ввод и проверяем атомарный откат за 1 шаг Undo
    await act(async () => {
      editor.commitActiveEditing();
      editor.undo();
    });
    expect(getFreeRootIds(editor.store.state.doc)).toHaveLength(0);

    // Отключаем плагин sticky-clusters и проверяем, что MIT Core фолбэк всё равно создаёт Заметку по двойному клику
    await act(async () => {
      setPluginEnabled('sticky-clusters', false);
      vi.advanceTimersByTime(120);
    });

    await act(async () => {
      svgStage.dispatchEvent(
        new MouseEvent('dblclick', {
          bubbles: true,
          cancelable: true,
          clientX: 440,
          clientY: 520,
        }),
      );
    });

    const freeIds2 = getFreeRootIds(editor.store.state.doc);
    expect(freeIds2).toHaveLength(1);
    const coreFallbackNote = editor.store.state.doc.nodes[freeIds2[0]!]!;
    expect(coreFallbackNote.presentation).toBe('sticky-note');
    expect(coreFallbackNote.geometry.x).toBe(-200);
    expect(coreFallbackNote.geometry.y).toBe(120);
  });

  it('2. Удержание 380 мс открывает Пульт Создания с кольцом заряда, не конфликтуя с быстрым кликом и рамкой выделения Marquee', async () => {
    const doc = createEmptyMapDocument('Жест удержания');
    const editor = createEditorStore(doc);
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
    const svgStage = mockCanvasStageRect();

    // 2A. Быстрый одиночный клик (80 мс) — ни кольца заряда, ни Пульта Создания
    await act(async () => {
      svgStage.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 800, clientY: 300 }),
      );
      vi.advanceTimersByTime(80);
    });
    expect(container.querySelector('[data-testid="canvas-hold-progress-ring"]')).toBeNull();
    expect(container.querySelector('[data-testid="canvas-create-pad"]')).toBeNull();

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 800, clientY: 300 }),
      );
      vi.advanceTimersByTime(500);
    });
    expect(container.querySelector('[data-testid="canvas-create-pad"]')).toBeNull();

    // 2B-1. Потянули пустой фон без Shift (жест 3 пальцев macOS / ЛКМ-панорама, сдвиг > 6 px до 380 мс) —
    // таймер удержания отменён, холст плавно сдвинулся, рамка не рисуется и Пульт Создания не открывается
    await act(async () => {
      svgStage.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 700, clientY: 300 }),
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(100);
      window.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, clientX: 760, clientY: 360 }),
      );
    });
    expect(container.querySelector('[data-testid="canvas-marquee-rect"]')).toBeNull();
    expect(editor.store.state.doc.viewport.x).toBe(700);
    expect(editor.store.state.doc.viewport.y).toBe(460);

    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    expect(container.querySelector('[data-testid="canvas-create-pad"]')).toBeNull();

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 760, clientY: 360 }),
      );
      editor.setViewport({ x: 640, y: 400, zoom: 1 });
    });

    // 2B-2. Потянули рамку выделения через Shift + таскание (сдвиг > 6 px до 380 мс) — таймер удержания отменён, работает рамка
    await act(async () => {
      svgStage.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          shiftKey: true,
          clientX: 700,
          clientY: 300,
        }),
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(100);
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          shiftKey: true,
          clientX: 760,
          clientY: 360,
        }),
      );
    });
    expect(container.querySelector('[data-testid="canvas-marquee-rect"]')).not.toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    // Даже спустя 550 мс при растянутой рамке Пульт Создания НЕ открылся
    expect(container.querySelector('[data-testid="canvas-create-pad"]')).toBeNull();

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          button: 0,
          shiftKey: true,
          clientX: 760,
          clientY: 360,
        }),
      );
    });

    // 2C. Неподвижное удержание на пустом месте: на 150 мс — кольцо заряда, на 400 мс — Пульт Создания
    await act(async () => {
      svgStage.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 920, clientY: 280 }),
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(container.querySelector('[data-testid="canvas-hold-progress-ring"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="canvas-create-pad"]')).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(container.querySelector('[data-testid="canvas-hold-progress-ring"]')).toBeNull();
    const pad = container.querySelector('[data-testid="canvas-create-pad"]');
    expect(pad).not.toBeNull();
    expect(container.querySelector('[data-testid="canvas-create-reticle"]')).not.toBeNull();

    // Все 4 базовые + плагинные плитки присутствуют
    expect(container.querySelector('[data-canvas-create-item="central-idea"]')).not.toBeNull();
    expect(container.querySelector('[data-canvas-create-item="sticky-note"]')).not.toBeNull();
    expect(container.querySelector('[data-canvas-create-item="media-photo"]')).not.toBeNull();
    expect(
      container.querySelector('[data-canvas-create-item="media-file-resource"]'),
    ).not.toBeNull();

    // Отпускание кнопки мыши после срабатывания оставляет пульт открытым для выбора
    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 920, clientY: 280 }),
      );
    });
    expect(container.querySelector('[data-testid="canvas-create-pad"]')).not.toBeNull();

    // Клавиша Escape закрывает пульт
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="canvas-create-pad"]')).toBeNull();
  });

  it('3. Создаёт Центральную мысль, Заметку, Фото и Файловый ресурс из Пульта Создания ровно в координатах удержания', async () => {
    const doc = createEmptyMapDocument('Создание из пульта');
    const editor = createEditorStore(doc);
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
    const svgStage = mockCanvasStageRect();

    const openPadAtClient = async (clientX: number, clientY: number) => {
      await act(async () => {
        svgStage.dispatchEvent(
          new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX, clientY }),
        );
      });
      await act(async () => {
        vi.advanceTimersByTime(400);
        window.dispatchEvent(
          new MouseEvent('pointerup', { bubbles: true, button: 0, clientX, clientY }),
        );
      });
      expect(container.querySelector('[data-testid="canvas-create-pad"]')).not.toBeNull();
    };

    // 3A. «Центральная мысль» в client(1040, 200) -> world(400, -200)
    await openPadAtClient(1040, 200);
    await act(async () => {
      (
        container.querySelector('[data-canvas-create-item="central-idea"]') as HTMLButtonElement
      ).click();
    });
    expect(container.querySelector('[data-testid="canvas-create-pad"]')).toBeNull();
    expect(editor.store.state.doc.rootIds).toHaveLength(2);
    const secondCentral = editor.store.state.doc.nodes[editor.store.state.doc.rootIds[1]!]!;
    expect(secondCentral.kind).toBe('central');
    expect(secondCentral.geometry.x).toBe(400);
    expect(secondCentral.geometry.y).toBe(-200);

    // 3B. «Заметка» в client(340, 560) -> world(-300, 160)
    await openPadAtClient(340, 560);
    await act(async () => {
      (
        container.querySelector('[data-canvas-create-item="sticky-note"]') as HTMLButtonElement
      ).click();
    });
    const freeAfterNote = getFreeRootIds(editor.store.state.doc);
    expect(freeAfterNote).toHaveLength(1);
    const padNote = editor.store.state.doc.nodes[freeAfterNote[0]!]!;
    expect(padNote.presentation).toBe('sticky-note');
    expect(padNote.geometry.x).toBe(-300);
    expect(padNote.geometry.y).toBe(160);

    // 3C. «Фото» в client(940, 620) -> world(300, 220)
    vi.useRealTimers();
    await act(async () => {
      svgStage.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 940, clientY: 620 }),
      );
      await new Promise((r) => setTimeout(r, 410));
      window.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 940, clientY: 620 }),
      );
    });

    const photoInput = container.querySelector(
      '[data-canvas-create-input="media-photo"]',
    ) as HTMLInputElement | null;
    expect(photoInput).not.toBeNull();
    expect(photoInput!.accept).toBe('image/*');

    const photoFile = new File([TINY_PNG_BYTES], 'mountain-sunset.png', { type: 'image/png' });
    Object.defineProperty(photoInput!, 'files', {
      value: [photoFile],
      configurable: true,
    });
    await act(async () => {
      photoInput!.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(container.querySelector('[data-testid="canvas-create-pad"]')).toBeNull();
    const photoNodeId = getFreeRootIds(editor.store.state.doc).find(
      (id) => editor.store.state.doc.nodes[id]?.content?.type === 'image',
    );
    expect(photoNodeId).toBeDefined();
    const photoNode = editor.store.state.doc.nodes[photoNodeId!]!;
    expect(photoNode.presentation).toBe('frameless-media');
    expect(photoNode.geometry.x).toBe(300);
    expect(photoNode.geometry.y).toBe(220);

    // 3D. «Файловый ресурс» в client(420, 220) -> world(-220, -180)
    await act(async () => {
      svgStage.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 420, clientY: 220 }),
      );
      await new Promise((r) => setTimeout(r, 410));
      window.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 420, clientY: 220 }),
      );
    });

    const fileInput = container.querySelector(
      '[data-canvas-create-input="media-file-resource"]',
    ) as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    const zipBytes = zipSync({ 'notes.md': strToU8('# Ресурс с диска') });
    const archiveFile = new File([zipBytes], 'research-pack.zip', { type: 'application/zip' });
    Object.defineProperty(fileInput!, 'files', {
      value: [archiveFile],
      configurable: true,
    });
    await act(async () => {
      fileInput!.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
    });

    const fileNodeId = getFreeRootIds(editor.store.state.doc).find(
      (id) => editor.store.state.doc.nodes[id]?.content?.type === 'file',
    );
    expect(fileNodeId).toBeDefined();
    const fileNode = editor.store.state.doc.nodes[fileNodeId!]!;
    expect(fileNode.presentation).toBe('glyph');
    expect(fileNode.geometry.x).toBe(-220);
    expect(fileNode.geometry.y).toBe(-180);
    expect(fileNode.attachments.attachedFiles?.[0]?.name).toBe('research-pack.zip');
  });

  it('4. Расширяется будущими плагинами (Аудиозапись / Видеозапись) с проверкой возможностей resolveCapability', async () => {
    const futureCapturePlugin: MindMapixPlugin = {
      id: 'test-future-av-capture',
      name: 'Future Audio/Video Recorder',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'Тестовый плагин живой записи аудио и видео',
      canvasCreateItems: [
        {
          id: 'record-voice-node',
          label: 'Аудиозапись',
          subtitle: 'С микрофона',
          category: 'capture',
          order: 50,
          accentColor: '#f43f5e',
          icon: React.createElement('span', null, '🎙'),
          resolveCapability: () => ({ available: true }),
          onSelect: ({ editor: ed, worldPoint }) => {
            ed.addFreeNode({
              position: worldPoint,
              text: 'Голосовая заметка #1',
              presentation: 'glyph',
              content: { type: 'audio', assetId: 'mic_rec_1', durationSec: 12 },
              fallbackRepresentation: {
                visual: { kind: 'icon', icon: 'speaker' },
                text: 'Голосовая заметка #1',
              },
            });
          },
        },
        {
          id: 'record-video-node',
          label: 'Видеозапись',
          category: 'capture',
          order: 60,
          accentColor: '#ec4899',
          icon: React.createElement('span', null, '🎥'),
          resolveCapability: () => ({
            available: false,
            reason: 'Камера не обнаружена',
          }),
          onSelect: () => {},
        },
      ],
    };
    registerPlugin(futureCapturePlugin);

    const doc = createEmptyMapDocument('Будущие плагины записи');
    const editor = createEditorStore(doc);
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
    const svgStage = mockCanvasStageRect();

    await act(async () => {
      svgStage.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 840, clientY: 320 }),
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
      window.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 840, clientY: 320 }),
      );
    });

    const voiceBtn = container.querySelector(
      '[data-canvas-create-item="record-voice-node"]',
    ) as HTMLButtonElement | null;
    const videoBtn = container.querySelector(
      '[data-canvas-create-item="record-video-node"]',
    ) as HTMLButtonElement | null;
    expect(voiceBtn).not.toBeNull();
    expect(voiceBtn!.disabled).toBe(false);
    expect(videoBtn).not.toBeNull();
    expect(videoBtn!.disabled).toBe(true);
    expect(videoBtn!.textContent).toContain('Камера не обнаружена');

    await act(async () => {
      voiceBtn!.click();
    });

    const freeIds = getFreeRootIds(editor.store.state.doc);
    expect(freeIds).toHaveLength(1);
    const voiceNode = editor.store.state.doc.nodes[freeIds[0]!]!;
    expect(voiceNode.content?.type).toBe('audio');
    expect(voiceNode.geometry.x).toBe(200);
    expect(voiceNode.geometry.y).toBe(-80);
  });
});
