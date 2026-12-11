import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import {
  collectContentAssetIds,
  getNodeContent,
  resolveFallbackRepresentation,
} from '../../core/model/content';
import {
  type EntityIdHint,
  createEmptyMapDocument,
  registerIdGenerator,
  resetIdGenerator,
} from '../../core/model/document';
import { createSubmapFromNode } from '../../core/model/submap';
import { setPluginEnabled } from '../../core/plugins/registry';
import { createEditorStore } from '../../core/store/editorStore';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { decodeOmxArchive, encodeOmxArchive } from '../../io/omx/omxCodec';
import { mapRepository } from '../../io/storage/mapRepository';
import { registerBuiltinPlugins } from '../../plugins';
import { exportDocumentToMarkdown } from '../../plugins/markdown-export';
import { ingestFileToContentUnit } from '../../plugins/media-content';
import {
  materializeMapDocumentFromYDoc,
  writeMapDocumentIntoYDoc,
} from '../../plugins/p2p-collab/yjsBridge';
import {
  createFreeCanvasNode,
  createStickyLeaflet,
  crystallizeStickyLeafletsToBranch,
  demoteLeafBranchesToStickyLeaflets,
  getStickyDocData,
  isFreeCanvasNode,
  resolveStickyScene,
} from '../../plugins/sticky-clusters';
import { resetStickyUiState } from '../../plugins/sticky-clusters/stickyUiStore';

describe('Polymorphic Content (ContentPayload + FallbackRepresentation) & IdGeneratorPort', () => {
  beforeEach(() => {
    registerBuiltinPlugins();
    setPluginEnabled('sticky-clusters', true);
    setPluginEnabled('media-content', true);
    resetStickyUiState();
    resetIdGenerator();
  });

  afterEach(() => {
    setPluginEnabled('sticky-clusters', true);
    setPluginEnabled('media-content', true);
    resetStickyUiState();
    resetIdGenerator();
  });

  it('пробрасывает контекст сущности и плагина в IdGeneratorPort без утечки деталей в OSS-ядро', () => {
    const capturedHints: EntityIdHint[] = [];
    let seq = 1;

    const restore = registerIdGenerator((hint) => {
      if (hint) capturedHints.push(hint);
      const pluginCode = hint?.pluginId ?? 'core';
      const entityCode = hint?.entity ?? 'generic';
      return `custom-${pluginCode}-${entityCode}-${seq++}`;
    });

    const doc = createEmptyMapDocument('Тест генератора ID');
    expect(doc.id).toBe('custom-core-map-2');
    const rootId = doc.rootIds[0]!;
    expect(rootId).toBe('custom-core-node-1');

    const editor = createEditorStore(doc);
    const branchId = editor.addChildNode(rootId, 'box', {
      text: 'Медиа-ветка',
      startEdit: false,
    })!;
    expect(branchId).toBe('custom-core-node-3');

    const audioNoteId = createStickyLeaflet(editor, {
      worldPos: { x: 320, y: -80 },
      content: { type: 'audio', assetId: 'asset-audio-1', durationSec: 14 },
    });
    // Свободный узел теперь является first-class MindNode (`entity: 'node'`, `traits: ['free']`)
    expect(audioNoteId).toMatch(/^custom-sticky-clusters-node-\d+$/);

    const freeHint = capturedHints.find(
      (h) => h.entity === 'node' && h.pluginId === 'sticky-clusters' && h.traits?.includes('free'),
    );
    expect(freeHint).toMatchObject({
      entity: 'node',
      pluginId: 'sticky-clusters',
      origin: 'manual',
      contentType: 'audio',
    });

    // Присоединение без Shift сохраняет ID узла 1-к-1 (инвариантность идентичности и таймтика рождения)
    const crystallizedIds = crystallizeStickyLeafletsToBranch(editor, {
      noteIds: [audioNoteId],
      targetNodeId: branchId,
      clone: false,
    });
    expect(crystallizedIds[0]).toBe(audioNoteId);

    // А клонирование (Shift) создаёт новый MindNode с `origin: 'clone'`
    const freeSecondId = createStickyLeaflet(editor, {
      worldPos: { x: 360, y: -40 },
      content: { type: 'audio', assetId: 'asset-audio-1', durationSec: 14 },
    });
    const clonedCrystalIds = crystallizeStickyLeafletsToBranch(editor, {
      noteIds: [freeSecondId],
      targetNodeId: branchId,
      clone: true,
    });
    expect(clonedCrystalIds[0]).not.toBe(freeSecondId);
    expect(clonedCrystalIds[0]).toMatch(/^custom-sticky-clusters-node-\d+$/);
    const cloneHint = capturedHints.find(
      (h) => h.entity === 'node' && h.origin === 'clone',
    );
    expect(cloneHint).toMatchObject({
      entity: 'node',
      pluginId: 'sticky-clusters',
      origin: 'clone',
      contentType: 'audio',
    });

    restore();
    const uuidDoc = createEmptyMapDocument('Стандартный UUID');
    expect(uuidDoc.id).not.toContain('custom-');
  });

  it('объединяет текстовые, аудио, видео и плагинные листки в кластер, кристаллизует 1:1 в MindNode и возвращает по Alt-отсоединению', () => {
    const doc = createEmptyMapDocument('Мультимедиа брейншторм');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    // Проверяем авто-дефолты FallbackRepresentation для звука (speaker) и видео (play)
    const autoAudioFb = resolveFallbackRepresentation({
      type: 'audio',
      assetId: 'aud-1',
      durationSec: 19,
    });
    expect(autoAudioFb).toEqual({
      visual: { kind: 'icon', icon: 'speaker' },
      text: '0:19',
    });

    const autoVideoFb = resolveFallbackRepresentation({
      type: 'video',
      assetId: 'vid-1',
      durationSec: 85,
    });
    expect(autoVideoFb).toEqual({
      visual: { kind: 'icon', icon: 'play' },
      text: '1:25',
    });

    // Набрасываем рядом 3 разнородных листка: аудио, видео и кастомный плагин
    const nAudio = createStickyLeaflet(editor, {
      worldPos: { x: 300, y: -120 },
      content: {
        type: 'audio',
        assetId: 'aud-blob-1',
        durationSec: 14,
        transcript: 'Голосовая гипотеза',
      },
      assetMetas: [
        {
          id: 'aud-blob-1',
          mimeType: 'audio/mpeg',
          byteSize: 4096,
          originalName: 'voice.mp3',
        },
      ],
    });

    const nVideo = createStickyLeaflet(editor, {
      worldPos: { x: 300, y: -35 },
      content: {
        type: 'video',
        assetId: 'vid-blob-1',
        durationSec: 42,
      },
      fallbackRepresentation: {
        visual: { kind: 'icon', icon: 'play' },
        text: 'Демо прототипа',
      },
      assetMetas: [
        {
          id: 'vid-blob-1',
          mimeType: 'video/mp4',
          byteSize: 16384,
          originalName: 'demo.mp4',
        },
      ],
    });

    const nPlugin = createStickyLeaflet(editor, {
      worldPos: { x: 465, y: -80 },
      content: {
        type: 'plugin:molecule-3d',
        assetIds: ['mol-asset-1'],
        data: { formula: 'C8H10N4O2' },
      },
      fallbackRepresentation: {
        visual: { kind: 'emoji', emoji: '🧬' },
        text: 'Кофеин 3D',
      },
    });

    // Все 3 разнотипных листка образуют единый органический кластер
    const scene = resolveStickyScene(editor.store.state.doc);
    expect(scene.leaflets).toHaveLength(3);
    expect(scene.clusters).toHaveLength(1);
    expect(scene.clusters[0]!.memberIds.sort()).toEqual([nAudio, nVideo, nPlugin].sort());

    // Превращаем аудио-листок и плагинный листок в ветки центральной идеи
    const createdNodeIds = crystallizeStickyLeafletsToBranch(editor, {
      noteIds: [nAudio, nPlugin],
      targetNodeId: rootId,
      clone: false,
      branchKind: 'box',
    });
    expect(createdNodeIds).toHaveLength(2);

    const curDoc = editor.store.state.doc;
    const audioNode = Object.values(curDoc.nodes).find((n) => n.content?.type === 'audio')!;
    const pluginNode = Object.values(curDoc.nodes).find(
      (n) => n.content?.type === 'plugin:molecule-3d',
    )!;

    expect(audioNode).toBeDefined();
    expect(audioNode.content).toEqual({
      type: 'audio',
      assetId: 'aud-blob-1',
      durationSec: 14,
      transcript: 'Голосовая гипотеза',
    });
    expect(pluginNode.fallbackRepresentation).toEqual({
      visual: { kind: 'emoji', emoji: '🧬' },
      text: 'Кофеин 3D',
    });

    // Редактирование текста медиа-узла обновляет подпись fallbackRepresentation, НЕ затирая его медиа-контент!
    editor.updateNodeText(audioNode.id, 'Интервью клиента');
    expect(editor.store.state.doc.nodes[audioNode.id]!.content?.type).toBe('audio');
    expect(editor.store.state.doc.nodes[audioNode.id]!.fallbackRepresentation?.text).toBe(
      'Интервью клиента',
    );

    // Обратное отсоединение (Alt+Drag) превращает медиа-ветку обратно в медиа-листок без потери типа!
    const demotedIds = demoteLeafBranchesToStickyLeaflets(editor, {
      items: [{ nodeId: audioNode.id, worldPoint: { x: 310, y: 45 } }],
    });
    expect(demotedIds).toHaveLength(1);
    const demotedNote = getStickyDocData(editor.store.state.doc).notes[demotedIds[0]!]!;
    expect(demotedNote.content).toEqual({
      type: 'audio',
      assetId: 'aud-blob-1',
      durationSec: 14,
      transcript: 'Голосовая гипотеза',
    });
    expect(demotedNote.fallbackRepresentation?.text).toBe('Интервью клиента');
  });

  it('обеспечивает Graceful Degradation (динамик для аудио, Play для видео) при выключении плагина и сохраняет ассеты в Sub-map, .omx и Yjs', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const doc = createEmptyMapDocument('Медиа-карта');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    const fakeAudioBytes = new Uint8Array([0x49, 0x44, 0x33, 1, 2, 3]);
    const fakeVideoBytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);

    const audioBranchId = editor.addChildNode(rootId, 'organic', {
      content: { type: 'audio', assetId: 'a-sound', durationSec: 9 },
      assetMetas: [{ id: 'a-sound', mimeType: 'audio/mpeg', byteSize: fakeAudioBytes.byteLength }],
      startEdit: false,
    })!;

    const videoBoxId = editor.addChildNode(rootId, 'box', {
      content: { type: 'video', assetId: 'v-clip', durationSec: 33 },
      assetMetas: [{ id: 'v-clip', mimeType: 'video/mp4', byteSize: fakeVideoBytes.byteLength }],
      startEdit: false,
    })!;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(MindMapCanvas, {
          editor,
          spacePressed: false,
          onOpenInspectorTab: () => {},
        }),
      );
    });

    // 1. При включённом media-content рендерятся интерактивные медиа-виджеты
    expect(container.querySelector('[data-media-widget="audio"]')).not.toBeNull();
    expect(container.querySelector('[data-media-widget="video"]')).not.toBeNull();

    // 2. Выключаем плагин media-content на лету -> холст и SVG-экспорт деградируют к FallbackRepresentation (speaker & play)!
    await act(async () => {
      setPluginEnabled('media-content', false);
    });
    expect(container.querySelector('[data-media-widget="audio"]')).toBeNull();
    expect(container.querySelector('[data-fallback-icon="speaker"]')).not.toBeNull();
    expect(container.querySelector('[data-fallback-icon="play"]')).not.toBeNull();

    const fallbackSvg = renderStandaloneSvg(editor.store.state.doc);
    expect(fallbackSvg).toContain('data-fallback-icon="speaker"');
    expect(fallbackSvg).toContain('data-fallback-icon="play"');

    // 3. Markdown, .omx, Sub-map и Yjs сохраняют полиморфный контент и бинарные блобы
    const md = exportDocumentToMarkdown(editor.store.state.doc);
    expect(md).toContain('🔊 0:09');
    expect(md).toContain('▶️ 0:33');

    expect(
      collectContentAssetIds(editor.store.state.doc.nodes[audioBranchId]!.content),
    ).toEqual(['a-sound']);

    const subBundle = createSubmapFromNode({
      sourceDoc: editor.store.state.doc,
      nodeId: videoBoxId,
      sourceAssetBlobs: {
        'a-sound': fakeAudioBytes,
        'v-clip': fakeVideoBytes,
      },
    });
    expect(subBundle.assetBlobs['v-clip']).toEqual(fakeVideoBytes);
    const subRoot = subBundle.document.nodes[subBundle.document.rootIds[0]!]!;
    expect(getNodeContent(subRoot)).toEqual({
      type: 'video',
      assetId: 'v-clip',
      durationSec: 33,
    });

    const omxBytes = encodeOmxArchive(editor.store.state.doc, {
      'a-sound': fakeAudioBytes,
      'v-clip': fakeVideoBytes,
    });
    const decodedOmx = decodeOmxArchive(omxBytes);
    expect(decodedOmx.document.nodes[audioBranchId]!.content).toEqual({
      type: 'audio',
      assetId: 'a-sound',
      durationSec: 9,
    });
    expect(decodedOmx.assetBlobs['a-sound']).toEqual(fakeAudioBytes);

    const ydoc = new Y.Doc();
    writeMapDocumentIntoYDoc(ydoc, editor.store.state.doc);
    const fromYjs = materializeMapDocumentFromYDoc(ydoc, 'peer-doc')!;
    expect(fromYjs.nodes[videoBoxId]!.content).toEqual({
      type: 'video',
      assetId: 'v-clip',
      durationSec: 33,
    });

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('при вставке из буфера нетекстовых данных создаёт «Свободный узел»: изображения и видео с кадром как есть без рамки и подписи Image, а звук, видео без кадра и zip-архив — как соответствующие глифы', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const doc = createEmptyMapDocument('Свободные узлы холста');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    // Снимаем выделение с узлов дерева, чтобы Paste создавал Свободные узлы на холсте
    editor.selectNode(null);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(MindMapCanvas, {
          editor,
          spacePressed: false,
          onOpenInspectorTab: () => {},
        }),
      );
    });

    // 1. Вставка из буфера скриншота с техническим именем браузера "image.png" и zip-архива "release-bundle.zip"
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    const audBytes = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0]);

    const clipboardImage = new File([pngBytes], 'image.png', { type: 'image/png' });
    const clipboardZip = new File([zipBytes], 'release-bundle.zip', { type: 'application/zip' });
    const clipboardAudio = new File([audBytes], 'voice-memo.mp3', { type: 'audio/mpeg' });

    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        files: [clipboardImage, clipboardZip, clipboardAudio],
        items: [],
        getData: () => '',
      },
    });

    await act(async () => {
      window.dispatchEvent(pasteEvent);
      await new Promise((r) => setTimeout(r, 80));
    });

    // Дополнительно проверяем видео БЕЗ кадра и видео С извлечённым кадром (posterAssetId)
    const posterBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    await mapRepository.saveSingleAsset(doc.id, 'vid-raw-1', new Uint8Array([1, 2, 3]), 'video/mp4');
    await mapRepository.saveSingleAsset(doc.id, 'vid-raw-2', new Uint8Array([4, 5, 6]), 'video/mp4');
    await mapRepository.saveSingleAsset(doc.id, 'vid-poster-2', posterBytes, 'image/jpeg');

    let framelessVideoId = '';
    let framedVideoId = '';
    await act(async () => {
      const framelessUnit = await ingestFileToContentUnit(
        doc.id,
        new File([new Uint8Array([9, 8, 7])], 'headless-clip.mp4', { type: 'video/mp4' }),
        { forFreeNode: true },
      );
      expect(framelessUnit).not.toBeNull();
      // У реального видеофайла сохраняется имя файла под глифом
      expect(framelessUnit!.fallbackRepresentation.text).toBe('headless-clip.mp4');

      framelessVideoId = createFreeCanvasNode(editor, {
        worldPos: { x: -260, y: 160 },
        content: framelessUnit!.content,
        fallbackRepresentation: framelessUnit!.fallbackRepresentation,
        assetMetas: [framelessUnit!.assetMeta],
      });

      framedVideoId = createFreeCanvasNode(editor, {
        worldPos: { x: -80, y: 160 },
        content: {
          type: 'video',
          assetId: 'vid-raw-2',
          posterAssetId: 'vid-poster-2',
          width: 180,
          height: 102,
        },
        fallbackRepresentation: {
          visual: { kind: 'asset', assetId: 'vid-poster-2' },
        },
        assetMetas: [
          { id: 'vid-raw-2', mimeType: 'video/mp4', byteSize: 3 },
          { id: 'vid-poster-2', mimeType: 'image/jpeg', byteSize: 7, width: 180, height: 102 },
        ],
      });
    });

    const stickyData = getStickyDocData(editor.store.state.doc);
    const allItems = Object.values(stickyData.notes);
    expect(allItems).toHaveLength(5);

    // Все 5 элементов являются «Свободными узлами» без бумажного наклона;
    // у буферного скриншота "image.png" подписи "Image" НЕТ, а у реальных файлов отображаются их имена!
    for (const item of allItems) {
      expect(isFreeCanvasNode(item)).toBe(true);
      expect(item.variant).toBe('free-node');
      expect(item.tiltDeg).toBe(0);
    }
    const pastedImgItem = allItems.find((it) => it.content.type === 'image')!;
    const pastedZipItem = allItems.find((it) => it.content.type === 'file')!;
    const pastedAudItem = allItems.find((it) => it.content.type === 'audio')!;
    expect(pastedImgItem.fallbackRepresentation?.text).toBeUndefined();
    expect(pastedZipItem.fallbackRepresentation?.text).toBe('release-bundle.zip');
    expect(pastedAudItem.fallbackRepresentation?.text).toBe('voice-memo.mp3');

    // 2. Проверяем DOM-рендер на холсте:
    // - Буферная картинка отрендерена КАК ЕСТЬ (free-node-image-asis), без бумажных <path> стикера и без текста "image"
    const imgGroup = container.querySelector('.free-node-image-asis');
    expect(imgGroup).not.toBeNull();
    expect(imgGroup?.textContent ?? '').toBe('');
    const imgFreeCard = imgGroup?.closest('[data-free-node="true"]') as SVGGElement;
    expect(imgFreeCard).not.toBeNull();
    // В покое (не выделена и без наведения) внешней рамки вокруг картинки нет
    expect(imgFreeCard.querySelectorAll(':scope > path').length).toBe(0);
    expect(imgFreeCard.querySelector('[data-free-node-frame]')).toBeNull();

    // При наведении курсора на свободный узел появляется аккуратная hover-рамка, а при уходе — скрывается!
    await act(async () => {
      imgFreeCard.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(imgFreeCard.querySelector('[data-free-node-frame="hover"]')).not.toBeNull();
    await act(async () => {
      imgFreeCard.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    });
    expect(imgFreeCard.querySelector('[data-free-node-frame]')).toBeNull();

    // - Видео С кадром отрендерено КАК ЕСТЬ (free-node-video-frame) без бумажной рамки
    const framedVidCard = container.querySelector(`[data-sticky-id="${framedVideoId}"]`);
    expect(framedVidCard?.querySelector('.free-node-video-frame')).not.toBeNull();
    expect(framedVidCard?.querySelectorAll(':scope > path').length).toBe(0);

    // - Видео БЕЗ кадра, звук и zip-архив отрендерены как векторные глифы с именами файлов под ними!
    const framelessVidCard = container.querySelector(`[data-sticky-id="${framelessVideoId}"]`);
    expect(framelessVidCard?.querySelector('[data-free-node-glyph="video"]')).not.toBeNull();
    expect(framelessVidCard?.textContent).toContain('headless-clip.mp4');
    const speakerGlyph = container.querySelector('[data-free-node-glyph="speaker"]');
    expect(speakerGlyph).not.toBeNull();
    expect(speakerGlyph?.textContent).toContain('voice-memo.mp3');
    const archiveGlyph = container.querySelector('[data-free-node-glyph="archive"]');
    expect(archiveGlyph).not.toBeNull();
    expect(archiveGlyph?.textContent).toContain('release-bundle.zip');

    // 3. При выделении Свободного узла его мини-панель подписывает его как «Свободный узел» (без 6 кружков цвета бумажных стикеров)
    expect(container.textContent).toContain('Свободный узел');

    // 4. Кристаллизация zip-архива на ветку карты переносит файл в дочерний MindNode вместе с вложением
    const zipItem = allItems.find((it) => it.content.type === 'file')!;
    let newBranchIds: string[] = [];
    await act(async () => {
      newBranchIds = crystallizeStickyLeafletsToBranch(editor, {
        noteIds: [zipItem.id],
        targetNodeId: rootId,
        clone: false,
        branchKind: 'box',
      });
    });
    expect(newBranchIds).toHaveLength(1);
    const zipBranch = editor.store.state.doc.nodes[newBranchIds[0]!]!;
    expect(zipBranch.content?.type).toBe('file');
    expect(zipBranch.attachments.attachedFiles?.[0]?.name).toBe('release-bundle.zip');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
