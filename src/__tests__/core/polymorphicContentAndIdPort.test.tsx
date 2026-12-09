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
import { registerBuiltinPlugins } from '../../plugins';
import { exportDocumentToMarkdown } from '../../plugins/markdown-export';
import {
  materializeMapDocumentFromYDoc,
  writeMapDocumentIntoYDoc,
} from '../../plugins/p2p-collab/yjsBridge';
import {
  createStickyLeaflet,
  crystallizeStickyLeafletsToBranch,
  demoteLeafBranchesToStickyLeaflets,
  getStickyDocData,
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
    expect(audioNoteId).toMatch(/^custom-sticky-clusters-note-\d+$/);

    const crystallizedIds = crystallizeStickyLeafletsToBranch(editor, {
      noteIds: [audioNoteId],
      targetNodeId: branchId,
      clone: false,
    });
    expect(crystallizedIds[0]).toMatch(/^custom-sticky-clusters-node-\d+$/);

    const crystalHint = capturedHints.find(
      (h) => h.entity === 'node' && h.origin === 'crystallized',
    );
    expect(crystalHint).toMatchObject({
      entity: 'node',
      pluginId: 'sticky-clusters',
      origin: 'crystallized',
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
});
