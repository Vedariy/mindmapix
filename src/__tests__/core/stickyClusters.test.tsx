import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { NodeInspector } from '../../components/inspector/NodeInspector';
import { createChildNode, createEmptyMapDocument } from '../../core/model/document';
import { getAqalDocMeta, getAqalNodeMeta } from '../../plugins/aqal-methodology/aqalModel';
import { resolveLeafletCardPalette } from '../../plugins/sticky-clusters/ui/StickyCanvasLayers';
import { setPluginEnabled } from '../../core/plugins/registry';
import { createEditorStore } from '../../core/store/editorStore';
import { resetEntityVisualDefaults } from '../../core/store/entityVisualDefaultsStore';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { registerBuiltinPlugins } from '../../plugins';
import { exportDocumentToMarkdown } from '../../plugins/markdown-export';
import {
  materializeMapDocumentFromYDoc,
  writeMapDocumentIntoYDoc,
} from '../../plugins/p2p-collab/yjsBridge';
import {
  canDemoteBranchesToStickyLeaflets,
  computeOrganicClusterContour,
  createStickyLeaflet,
  crystallizeStickyLeafletsToBranch,
  deleteStickyLeaflets,
  demoteLeafBranchesToStickyLeaflets,
  findDropTargetMapNodeId,
  getStickyDocData,
  inferStickyToneFromBranchColor,
  moveOrCloneStickyLeaflets,
  pickSmartStickyDropSpot,
  resolveLeafletRawWorldPoint,
  resolveStickyScene,
  setStickyClusterTitle,
  spawnAdjacentClusterLeaflet,
  toggleStickyQuickDropMode,
  updateStickyLeafletText,
} from '../../plugins/sticky-clusters';
import { StickyToolbarControl } from '../../plugins/sticky-clusters/ui/StickyToolbarControl';
import { resetStickyUiState } from '../../plugins/sticky-clusters/stickyUiStore';

describe('Sticky Leaflets & Organic Clusters Plugin (sticky-clusters)', () => {
  beforeEach(() => {
    registerBuiltinPlugins();
    setPluginEnabled('sticky-clusters', true);
    resetStickyUiState();
    resetEntityVisualDefaults();
  });

  afterEach(() => {
    setPluginEnabled('sticky-clusters', true);
    resetStickyUiState();
    resetEntityVisualDefaults();
  });

  function createTwoBranchMap() {
    const doc = createEmptyMapDocument('Брейншторм продукта');
    const rootId = doc.rootIds[0]!;
    const root = doc.nodes[rootId]!;

    const branchEast = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Маркетинг',
      x: 340,
      y: -120,
    });
    const branchSouth = createChildNode({
      doc,
      parentId: rootId,
      kind: 'box',
      text: 'Архитектура',
      x: 340,
      y: 220,
    });

    doc.nodes[branchEast.id] = branchEast;
    doc.nodes[branchSouth.id] = branchSouth;
    root.childrenIds.push(branchEast.id, branchSouth.id);

    return { doc, rootId, branchEastId: branchEast.id, branchSouthId: branchSouth.id };
  }

  it('объединяет близкие листки в кластер с гладким органическим контуром и пересчитывает распад/разделение', () => {
    const { doc } = createTwoBranchMap();
    const editor = createEditorStore(doc);

    // 1 одиночный листок — кластера ещё нет
    const n1 = createStickyLeaflet(editor, {
      worldPos: { x: 420, y: -150 },
      text: 'Гипотеза TikTok',
      startEdit: false,
    });
    let scene = resolveStickyScene(editor.store.state.doc);
    expect(scene.leaflets).toHaveLength(1);
    expect(scene.clusters).toHaveLength(0);

    // 2-й и 3-й листки рядом (Г-образно) — образуют единый органический кластер
    const n2 = createStickyLeaflet(editor, {
      worldPos: { x: 565, y: -150 },
      text: 'Короткие рилсы',
      startEdit: false,
    });
    const n3 = createStickyLeaflet(editor, {
      worldPos: { x: 565, y: -75 },
      text: 'Реферальный бонус',
      startEdit: false,
    });

    scene = resolveStickyScene(editor.store.state.doc);
    expect(scene.leaflets).toHaveLength(3);
    expect(scene.clusters).toHaveLength(1);
    expect(scene.clusters[0]!.memberIds).toHaveLength(3);

    const contour = computeOrganicClusterContour(scene.clusters[0]!);
    expect(contour).not.toBeNull();
    expect(contour!.pathD.startsWith('M ')).toBe(true);
    expect(contour!.pathD).toContain(' C ');
    expect(contour!.pathD.endsWith('Z')).toBe(true);

    // Утаскиваем n1 далеко вниз — остаётся кластер из 2 листков (n2, n3) + 1 свободный листок n1
    moveOrCloneStickyLeaflets(editor, {
      noteIds: [n1],
      deltaX: 0,
      deltaY: 420,
      clone: false,
    });

    scene = resolveStickyScene(editor.store.state.doc);
    expect(scene.clusters).toHaveLength(1);
    expect(scene.clusters[0]!.memberIds.sort()).toEqual([n2, n3].sort());

    // Удаляем n2 — остаётся по одному разрозненному листку, контур кластера исчезает
    deleteStickyLeaflets(editor, [n2]);
    scene = resolveStickyScene(editor.store.state.doc);
    expect(scene.leaflets).toHaveLength(2);
    expect(scene.clusters).toHaveLength(0);
  });

  it('привязывает весь кластер к ближайшей ветке и синхронно перемещает его вместе с веткой без разрыва', () => {
    const { doc, branchEastId, branchSouthId } = createTwoBranchMap();
    const editor = createEditorStore(doc);

    const n1 = createStickyLeaflet(editor, {
      worldPos: { x: 380, y: -140 },
      text: 'Посев у блогеров',
      startEdit: false,
    });
    const n2 = createStickyLeaflet(editor, {
      worldPos: { x: 380, y: -65 },
      text: 'Лендинг предзаказа',
      startEdit: false,
    });
    // n3 чуть ниже к середине, но соединён в один кластер с n1 и n2 — не должен привязаться к другой ветке!
    const n3 = createStickyLeaflet(editor, {
      worldPos: { x: 380, y: 10 },
      text: 'UTM-аналитика',
      startEdit: false,
    });

    const stickyBefore = getStickyDocData(editor.store.state.doc);
    expect(stickyBefore.notes[n1]!.anchorNodeId).toBe(branchEastId);
    expect(stickyBefore.notes[n2]!.anchorNodeId).toBe(branchEastId);
    expect(stickyBefore.notes[n3]!.anchorNodeId).toBe(branchEastId);

    const p1Before = resolveLeafletRawWorldPoint(editor.store.state.doc, stickyBefore.notes[n1]!);
    const p3Before = resolveLeafletRawWorldPoint(editor.store.state.doc, stickyBefore.notes[n3]!);

    // Перемещаем ветку «Маркетинг» на (+150, +260) — прямо мимо южной ветки «Архитектура»
    editor.moveNodeBy(branchEastId, 150, 260);

    const afterDoc = editor.store.state.doc;
    const stickyAfter = getStickyDocData(afterDoc);
    const p1After = resolveLeafletRawWorldPoint(afterDoc, stickyAfter.notes[n1]!);
    const p3After = resolveLeafletRawWorldPoint(afterDoc, stickyAfter.notes[n3]!);

    expect(p1After.x).toBeCloseTo(p1Before.x + 150, 1);
    expect(p1After.y).toBeCloseTo(p1Before.y + 260, 1);
    expect(p3After.x).toBeCloseTo(p3Before.x + 150, 1);
    expect(p3After.y).toBeCloseTo(p3Before.y + 260, 1);

    // Якорь не был «украден» соседней веткой во время движения самой ветки
    expect(stickyAfter.notes[n1]!.anchorNodeId).not.toBe(branchSouthId);
    expect(resolveStickyScene(afterDoc).clusters).toHaveLength(1);
  });

  it('превращает перетащенный листок в дочернюю ветку, удаляет его из кластера и откатывает всё одним Undo', () => {
    const { doc, branchEastId, branchSouthId } = createTwoBranchMap();
    const editor = createEditorStore(doc);

    const n1 = createStickyLeaflet(editor, {
      worldPos: { x: 400, y: -140 },
      text: 'Кэш Redis',
      startEdit: false,
    });
    const n2 = createStickyLeaflet(editor, {
      worldPos: { x: 540, y: -140 },
      text: 'Очередь задач',
      startEdit: false,
    });
    const n3 = createStickyLeaflet(editor, {
      worldPos: { x: 540, y: -70 },
      text: 'Метрики Prometheus',
      startEdit: false,
    });

    expect(resolveStickyScene(editor.store.state.doc).clusters[0]!.memberIds).toHaveLength(3);

    // Проверяем хит-тест наведения на узел «Архитектура» (340, 220)
    expect(findDropTargetMapNodeId(editor.store.state.doc, { x: 340, y: 220 })).toBe(branchSouthId);

    // Бросаем листок n1 на узел «Архитектура» без Shift
    const createdBranchIds = crystallizeStickyLeafletsToBranch(editor, {
      noteIds: [n1],
      targetNodeId: branchSouthId,
      clone: false,
    });

    expect(createdBranchIds).toHaveLength(1);
    const createdNode = editor.store.state.doc.nodes[createdBranchIds[0]!]!;
    expect(createdNode.parentId).toBe(branchSouthId);
    expect(createdNode.text).toBe('Кэш Redis');

    // Листок n1 исчез из заметок, а кластер рядом с branchEast пересчитался до 2 листков (n2, n3)
    const sceneAfterDrop = resolveStickyScene(editor.store.state.doc);
    expect(sceneAfterDrop.leaflets).toHaveLength(2);
    expect(sceneAfterDrop.clusters).toHaveLength(1);
    expect(sceneAfterDrop.clusters[0]!.memberIds.sort()).toEqual([n2, n3].sort());
    expect(sceneAfterDrop.clusters[0]!.anchorNodeId).toBe(branchEastId);

    // Один Undo возвращает узел обратно в свободное состояние (`parentId === null`) в составе кластера (с сохранением его ID)!
    editor.undo();
    const restoredDoc = editor.store.state.doc;
    expect(restoredDoc.nodes[createdBranchIds[0]!]).toBeDefined();
    expect(restoredDoc.nodes[createdBranchIds[0]!]!.parentId).toBeNull();
    const restoredScene = resolveStickyScene(restoredDoc);
    expect(restoredScene.leaflets).toHaveLength(3);
    expect(restoredScene.clusters[0]!.memberIds).toHaveLength(3);
  });

  it('при перетаскивании с Shift клонирует листок: как при превращении в ветку, так и при переносе на холст', () => {
    const { doc, branchEastId, branchSouthId } = createTwoBranchMap();
    const editor = createEditorStore(doc);

    const n1 = createStickyLeaflet(editor, {
      worldPos: { x: 410, y: -135 },
      text: 'Единый SSO',
      startEdit: false,
    });
    const n2 = createStickyLeaflet(editor, {
      worldPos: { x: 548, y: -135 },
      text: 'OAuth2 провайдер',
      startEdit: false,
    });

    // 1. Shift-драг n1 на узел «Архитектура» -> создаётся ветка, но n1 остаётся в кластере!
    const createdIds = crystallizeStickyLeafletsToBranch(editor, {
      noteIds: [n1],
      targetNodeId: branchSouthId,
      clone: true,
    });
    expect(createdIds).toHaveLength(1);
    expect(editor.store.state.doc.nodes[createdIds[0]!]!.text).toBe('Единый SSO');

    let scene = resolveStickyScene(editor.store.state.doc);
    expect(scene.leaflets).toHaveLength(2);
    expect(scene.clusters).toHaveLength(1);
    expect(scene.clusters[0]!.memberIds.sort()).toEqual([n1, n2].sort());

    // 2. Shift-драг n2 на свободное место возле южной ветки -> создаётся 3-й листок-клон, привязанный к branchSouth
    const cloneIds = moveOrCloneStickyLeaflets(editor, {
      noteIds: [n2],
      deltaX: -180,
      deltaY: 365,
      clone: true,
    });
    expect(cloneIds).toHaveLength(1);
    const cloneId = cloneIds[0]!;
    expect(cloneId).not.toBe(n2);

    const dataAfter = getStickyDocData(editor.store.state.doc);
    expect(dataAfter.notes[n2]!.anchorNodeId).toBe(branchEastId);
    expect(dataAfter.notes[cloneId]!.content).toEqual({
      type: 'text',
      text: 'OAuth2 провайдер',
    });
    expect(dataAfter.notes[cloneId]!.anchorNodeId).toBe(branchSouthId);
  });

  it('поддерживает кристаллизацию именованного кластера целиком, серийный ввод, сворачивание ветки, удаление якоря, SVG/MD экспорт и Yjs', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const { doc, rootId, branchEastId, branchSouthId } = createTwoBranchMap();
    const editor = createEditorStore(doc);

    // Добавляем дочернюю подветку у branchEast, чтобы проверить сворачивание (collapse)
    const subEastId = editor.addChildNode(branchEastId, 'organic', {
      text: 'Каналы',
      position: { x: 520, y: -120 },
      startEdit: false,
    })!;

    const lTop = createStickyLeaflet(editor, {
      worldPos: { x: 560, y: -155 },
      text: 'YouTube интеграции',
      startEdit: false,
    });
    const lMid = spawnAdjacentClusterLeaflet(editor, lTop)!;
    // Задаём текст второму листку
    updateStickyLeafletText(editor, lMid, 'Telegram посевы');

    let scene = resolveStickyScene(editor.store.state.doc);
    expect(scene.clusters).toHaveLength(1);
    const clusterId = scene.clusters[0]!.id;
    expect(scene.clusters[0]!.anchorNodeId).toBe(subEastId);

    // Даём имя кластеру
    setStickyClusterTitle(editor, clusterId, 'План трафика');
    scene = resolveStickyScene(editor.store.state.doc);
    expect(scene.clusters[0]!.title).toBe('План трафика');

    // Проверяем экспорт в SVG и Markdown
    const svg = renderStandaloneSvg(editor.store.state.doc);
    expect(svg).toContain('План трафика');
    expect(svg).toContain('YouTube интеграции');

    const md = exportDocumentToMarkdown(editor.store.state.doc);
    expect(md).toContain('🗒 **Наброски рядом (2):**');
    expect(md).toContain('YouTube интеграции');

    // Проверяем синхронизацию через Yjs
    const ydoc = new Y.Doc();
    writeMapDocumentIntoYDoc(ydoc, editor.store.state.doc);
    const hydrated = materializeMapDocumentFromYDoc(ydoc, 'copy')!;
    expect(resolveStickyScene(hydrated).clusters[0]!.title).toBe('План трафика');

    // Сворачиваем родительскую ветку branchEast -> кластер у subEast скрывается и даёт бейдж collapsedBadges
    editor.toggleCollapse(branchEastId);
    const collapsedScene = resolveStickyScene(editor.store.state.doc);
    expect(collapsedScene.leaflets).toHaveLength(0);
    expect(collapsedScene.collapsedBadges).toEqual([
      { hostNodeId: branchEastId, hiddenCount: 2 },
    ]);

    // Разворачиваем обратно
    editor.toggleCollapse(branchEastId);
    expect(resolveStickyScene(editor.store.state.doc).leaflets).toHaveLength(2);

    // Проверяем DOM-рендер на живом MindMapCanvas + двойной клик по фону в режиме листков
    toggleStickyQuickDropMode(editor, true);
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

    expect(container.querySelector(`[data-sticky-id="${lTop}"]`)).not.toBeNull();
    expect(container.querySelector(`[data-sticky-cluster="${clusterId}"]`)).not.toBeNull();

    // Симулируем двойной клик по пустому фону SVG-холста в режиме листков -> должен родиться 3-й листок!
    const svgStage = container.querySelector('svg.canvas-stage')!;
    await act(async () => {
      svgStage.dispatchEvent(
        new MouseEvent('dblclick', {
          bubbles: true,
          cancelable: true,
          clientX: 120,
          clientY: 160,
        }),
      );
    });
    expect(resolveStickyScene(editor.store.state.doc).leaflets).toHaveLength(3);

    // Откатываем 3-й листок, чтобы проверить кристаллизацию исходного 2-листкового кластера
    await act(async () => {
      editor.undo();
    });
    expect(resolveStickyScene(editor.store.state.doc).leaflets).toHaveLength(2);

    // Кристаллизуем весь именованный кластер в ветку «Архитектура» (с Shift=true, чтобы кластер остался, а затем проверим выживание при удалении subEastId)
    let groupCreated: string[] = [];
    await act(async () => {
      groupCreated = crystallizeStickyLeafletsToBranch(editor, {
        noteIds: [lTop, lMid],
        targetNodeId: branchSouthId,
        clone: true,
        clusterTitle: 'План трафика',
      });
    });
    expect(groupCreated).toHaveLength(3); // 1 родительская «План трафика» + 2 дочерние ветки
    const groupParent = editor.store.state.doc.nodes[groupCreated[0]!]!;
    expect(groupParent.parentId).toBe(branchSouthId);
    expect(groupParent.text).toBe('План трафика');
    expect(groupParent.childrenIds).toHaveLength(2);

    // Удаляем якорную подветку subEastId — кластер не исчезает, остаётся на тех же мировых координатах!
    const posBeforeAnchorDelete = resolveLeafletRawWorldPoint(
      editor.store.state.doc,
      getStickyDocData(editor.store.state.doc).notes[lTop]!,
    );
    await act(async () => {
      editor.deleteNode(subEastId);
    });
    const afterDeleteScene = resolveStickyScene(editor.store.state.doc);
    expect(afterDeleteScene.leaflets).toHaveLength(2);
    expect(afterDeleteScene.clusters).toHaveLength(1);
    expect(afterDeleteScene.clusters[0]!.anchorNodeId).not.toBe(subEastId);
    expect([rootId, branchEastId, branchSouthId]).toContain(
      afterDeleteScene.clusters[0]!.anchorNodeId,
    );
    expect(afterDeleteScene.leaflets.find((l) => l.note.id === lTop)!.x).toBeCloseTo(
      posBeforeAnchorDelete.x,
      1,
    );

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('поддерживает Alt+перетаскивание на холсте: перепривязку родителя поддерева и превращение крайнего листа в заметку-листок за 1 шаг Undo', async () => {
    const { doc, rootId, branchEastId, branchSouthId } = createTwoBranchMap();
    doc.nodes[branchEastId]!.style.branchColor = '#0ea5e9'; // sky
    doc.nodes[branchSouthId]!.style.branchColor = '#22c55e'; // mint

    const leafChild = createChildNode({
      doc,
      parentId: branchEastId,
      kind: 'box',
      text: 'Тест лендинга',
      x: 560,
      y: -120,
      branchColor: '#0ea5e9',
    });
    leafChild.attachments.icons = ['🚀'];
    doc.nodes[leafChild.id] = leafChild;
    doc.nodes[branchEastId]!.childrenIds.push(leafChild.id);

    const editor = createEditorStore(doc);
    editor.setViewport({ x: 500, y: 400, zoom: 1 });
    const toClient = (wx: number, wy: number) => ({ x: 500 + wx, y: 400 + wy });

    // Проверяем подбор оттенка заметки и возможность отделения любых не-центральных веток (включая поддеревья), но не корня
    expect(inferStickyToneFromBranchColor('#0ea5e9')).toBe('sky');
    expect(inferStickyToneFromBranchColor('#22c55e')).toBe('mint');
    expect(inferStickyToneFromBranchColor('#9333ea')).toBe('lavender');
    expect(canDemoteBranchesToStickyLeaflets(editor.store.state.doc, [rootId])).toBe(false);
    expect(canDemoteBranchesToStickyLeaflets(editor.store.state.doc, [branchEastId])).toBe(true);
    expect(canDemoteBranchesToStickyLeaflets(editor.store.state.doc, [leafChild.id])).toBe(true);

    // Защита от перепривязки к заблокированному родителю
    editor.toggleLock(branchSouthId);
    expect(editor.reparentNode(leafChild.id, branchSouthId)).toBe(false);
    editor.toggleLock(branchSouthId);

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

    // 1. Alt-перетаскивание не-листовой ветки branchEast (у неё есть дочерний leafChild):
    //    - над пустым местом показывает seeking-parent (не превращает в заметку!)
    //    - при наведении на branchSouth показывает relink и перепривязывает всё поддерево за 1 шаг Undo!
    const preReparentEastPos = { ...editor.store.state.doc.nodes[branchEastId]!.geometry };
    const pastBeforeReparent = editor.store.state.past.length;

    await act(async () => {
      editor.selectNode(branchEastId);
    });
    const moveOrbEast = container.querySelector('.bt-orb-move')!;
    const startEast = toClient(preReparentEastPos.x, preReparentEastPos.y);
    const emptySpot = toClient(-360, -280);
    const targetSouth = toClient(340, 220);

    await act(async () => {
      moveOrbEast.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          altKey: true,
          clientX: startEast.x,
          clientY: startEast.y,
        }),
      );
    });

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          altKey: true,
          clientX: emptySpot.x,
          clientY: emptySpot.y,
        }),
      );
    });
    expect(container.querySelector('[data-alt-detach-mode="convert-to-note"]')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          altKey: true,
          clientX: targetSouth.x,
          clientY: targetSouth.y,
        }),
      );
    });
    const relinkPreview = container.querySelector('[data-alt-detach-mode="relink"]');
    expect(relinkPreview).not.toBeNull();
    expect(relinkPreview?.getAttribute('data-alt-target-id')).toBe(branchSouthId);

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          altKey: true,
          clientX: targetSouth.x,
          clientY: targetSouth.y,
        }),
      );
    });

    expect(editor.store.state.doc.nodes[branchEastId]!.parentId).toBe(branchSouthId);
    expect(editor.store.state.doc.nodes[branchSouthId]!.childrenIds).toContain(branchEastId);
    expect(editor.store.state.doc.nodes[rootId]!.childrenIds).not.toContain(branchEastId);
    expect(editor.store.state.doc.nodes[branchEastId]!.style.branchColor).toBe('#22c55e');
    expect(editor.store.state.doc.nodes[leafChild.id]!.style.branchColor).toBe('#22c55e');
    // Перетаскивание + перепривязка записаны ровно как 1 атомарный шаг Undo
    expect(editor.store.state.past.length).toBe(pastBeforeReparent + 1);

    await act(async () => {
      editor.undo();
    });
    expect(editor.store.state.doc.nodes[branchEastId]!.parentId).toBe(rootId);
    expect(editor.store.state.doc.nodes[branchEastId]!.geometry.x).toBeCloseTo(
      preReparentEastPos.x,
      1,
    );
    expect(editor.store.state.doc.nodes[branchEastId]!.geometry.y).toBeCloseTo(
      preReparentEastPos.y,
      1,
    );
    expect(editor.store.state.doc.nodes[leafChild.id]!.style.branchColor).toBe('#0ea5e9');

    // 2. Alt-перетаскивание крайнего листа дерева (leafChild) в пустое пространство холста ->
    //    превращает его в заметку-листок за 1 атомарный шаг Undo!
    await act(async () => {
      editor.addRelationship(leafChild.id, branchSouthId, 'Зависимость');
      editor.selectNode(leafChild.id);
    });
    expect(editor.store.state.doc.relationships).toHaveLength(1);

    const preDemoteLeafPos = { ...editor.store.state.doc.nodes[leafChild.id]!.geometry };
    const pastBeforeDemote = editor.store.state.past.length;
    const moveOrbLeaf = container.querySelector('.bt-orb-move')!;
    const startLeaf = toClient(preDemoteLeafPos.x, preDemoteLeafPos.y);
    const dropEmptyWorld = { x: 680, y: -290 };
    const dropEmptyClient = toClient(dropEmptyWorld.x, dropEmptyWorld.y);

    await act(async () => {
      moveOrbLeaf.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          altKey: true,
          clientX: startLeaf.x,
          clientY: startLeaf.y,
        }),
      );
    });

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          altKey: true,
          clientX: dropEmptyClient.x,
          clientY: dropEmptyClient.y,
        }),
      );
    });
    expect(container.querySelector('[data-alt-detach-mode="convert-to-note"]')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          altKey: true,
          clientX: dropEmptyClient.x,
          clientY: dropEmptyClient.y,
        }),
      );
    });

    // Ветка отсоединена от родителя в свободный узел с сохранением своего ID и перекрёстной связи Relationship!
    expect(editor.store.state.doc.nodes[leafChild.id]).toBeDefined();
    expect(editor.store.state.doc.nodes[leafChild.id]!.parentId).toBeNull();
    expect(editor.store.state.doc.nodes[branchEastId]!.childrenIds).not.toContain(leafChild.id);
    expect(editor.store.state.doc.relationships).toHaveLength(1);

    const stickyScene = resolveStickyScene(editor.store.state.doc);
    expect(stickyScene.leaflets).toHaveLength(1);
    const createdLeaflet = stickyScene.leaflets[0]!;
    expect(createdLeaflet.note.id).toBe(leafChild.id);
    expect(createdLeaflet.content).toEqual({
      type: 'text',
      text: '🚀 Тест лендинга',
    });
    expect(createdLeaflet.note.colorTone).toBe('sky');
    expect(createdLeaflet.x).toBeCloseTo(dropEmptyWorld.x, 1);
    expect(createdLeaflet.y).toBeCloseTo(dropEmptyWorld.y, 1);
    expect(container.querySelector(`[data-sticky-id="${createdLeaflet.note.id}"]`)).not.toBeNull();
    expect(editor.store.state.past.length).toBe(pastBeforeDemote + 1);

    // 1 шаг Undo возвращает крайний лист на прежнее место в дереве
    await act(async () => {
      editor.undo();
    });
    expect(resolveStickyScene(editor.store.state.doc).leaflets).toHaveLength(0);
    expect(editor.store.state.doc.nodes[leafChild.id]).toBeDefined();
    expect(editor.store.state.doc.nodes[leafChild.id]!.parentId).toBe(branchEastId);
    expect(editor.store.state.doc.nodes[leafChild.id]!.geometry.x).toBeCloseTo(
      preDemoteLeafPos.x,
      1,
    );
    expect(editor.store.state.doc.nodes[leafChild.id]!.geometry.y).toBeCloseTo(
      preDemoteLeafPos.y,
      1,
    );
    expect(editor.store.state.doc.relationships).toHaveLength(1);

    // Прямой вызов demoteLeafBranchesToStickyLeaflets теперь также поддерживает отделение ветки с дочерним поддеревом (свободный мини-остров), отклоняя только центральную идею
    expect(
      demoteLeafBranchesToStickyLeaflets(editor, {
        items: [{ nodeId: rootId, worldPoint: { x: 400, y: -250 } }],
      }),
    ).toEqual([]);
    const detachedSubtreeIds = demoteLeafBranchesToStickyLeaflets(editor, {
      items: [{ nodeId: branchEastId, worldPoint: { x: 400, y: -250 } }],
    });
    expect(detachedSubtreeIds).toEqual([branchEastId]);
    expect(editor.store.state.doc.nodes[branchEastId]!.parentId).toBeNull();
    expect(editor.store.state.doc.nodes[branchEastId]!.childrenIds).toContain(leafChild.id);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('создаёт свободную заметку по центру видимой части экрана даже при сильно сдвинутой центральной идее и открытых боковых панелях', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const { doc, rootId } = createTwoBranchMap();
    // Добавляем дальнюю левую ветку и уводим камеру так, что центральная идея (0, 0) уехала далеко за правый край экрана
    const farWest = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Дальний левый фокус',
      x: -2200,
      y: -80,
    });
    doc.nodes[farWest.id] = farWest;
    doc.nodes[rootId]!.childrenIds.push(farWest.id);

    const editor = createEditorStore(doc);
    editor.setViewport({ x: 2400, y: 500, zoom: 0.75 });
    // Выделена центральная идея далеко за экраном — заметка всё равно должна появиться в центре видимого окна
    editor.selectNode(rootId);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    const ToolbarAndCanvas: React.FC = () => {
      const liveDoc = editor.store.state.doc;
      return React.createElement(
        'div',
        { className: 'editor-map-pane' },
        React.createElement(MindMapCanvas, {
          editor,
          spacePressed: false,
          onOpenInspectorTab: () => {},
        }),
        React.createElement(StickyToolbarControl, { doc: liveDoc, editor }),
      );
    };

    await act(async () => {
      root.render(React.createElement(ToolbarAndCanvas));
    });

    const svgStage = container.querySelector('svg.canvas-stage') as SVGSVGElement;
    expect(svgStage).not.toBeNull();
    svgStage.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1440,
        bottom: 900,
        width: 1440,
        height: 900,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const addBtn = container.querySelector(
      'button[aria-label="Добавить заметку-листок"]',
    ) as HTMLButtonElement;
    expect(addBtn).not.toBeNull();

    // 1. Первый клик — ровно центр экрана (720, 450) -> world ((-2240), (-66.7))
    await act(async () => {
      addBtn.click();
    });

    let scene = resolveStickyScene(editor.store.state.doc);
    expect(scene.leaflets).toHaveLength(1);
    const first = scene.leaflets[0]!;
    const vp = editor.store.state.doc.viewport;
    const screenX1 = vp.x + first.x * vp.zoom;
    const screenY1 = vp.y + first.y * vp.zoom;
    expect(screenX1).toBeCloseTo(720, 0);
    expect(screenY1).toBeCloseTo(450, 0);
    // И координатно она привязалась к ближайшей видимой ветке farWest, а не к уехавшей центральной идее
    expect(first.effectiveAnchorId).toBe(farWest.id);

    // 2. Второй и третий клики без панорамирования — раскладываются вокруг центра экрана в кластер без наложения
    await act(async () => {
      root.render(React.createElement(ToolbarAndCanvas));
    });
    await act(async () => {
      addBtn.click();
    });
    await act(async () => {
      root.render(React.createElement(ToolbarAndCanvas));
    });
    await act(async () => {
      addBtn.click();
    });

    scene = resolveStickyScene(editor.store.state.doc);
    expect(scene.leaflets).toHaveLength(3);
    expect(scene.clusters).toHaveLength(1);
    expect(scene.clusters[0]!.memberIds).toHaveLength(3);

    // 3. Открываем левую панель структуры (.outline-drawer шириной 320px) — центр смещается в середину открытой части [320..1440] -> X = 880
    const fakeDrawer = document.createElement('aside');
    fakeDrawer.className = 'outline-drawer';
    fakeDrawer.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 320,
        bottom: 900,
        width: 320,
        height: 900,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    container.appendChild(fakeDrawer);

    // Очистим предыдущие листки, чтобы проверить точную базовую точку центра открытой области
    await act(async () => {
      deleteStickyLeaflets(
        editor,
        scene.leaflets.map((l) => l.note.id),
      );
    });
    const spotWithDrawer = pickSmartStickyDropSpot(editor.store.state.doc, rootId);
    expect(vp.x + spotWithDrawer.x * vp.zoom).toBeCloseTo((320 + 1440) * 0.5, 0);
    expect(vp.y + spotWithDrawer.y * vp.zoom).toBeCloseTo(450, 0);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('безопасно рендерит NodeInspector для выделенного стикера и игнорирует неизвестные ключи палитр/AQAL без TypeError', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const { doc, rootId } = createTwoBranchMap();
    doc.pluginData = {
      ...(doc.pluginData ?? {}),
      aqal: { enabled: true, cynefinDomain: 'legacy-unknown-domain' },
    };
    doc.nodes[rootId]!.pluginData = {
      aqal: { quadrant: 'invalid-quadrant' },
    };

    // Невалидные сохранённые ключи AQAL санитизируются без падения
    expect(getAqalDocMeta(doc).cynefinDomain).toBeUndefined();
    expect(getAqalNodeMeta(doc.nodes[rootId]).quadrant).toBeUndefined();

    // Невалидный оттенок стикера в resolveLeafletCardPalette откатывается на amber
    const fallbackPal = resolveLeafletCardPalette(
      {
        id: 'n-bad-tone',
        text: 'Тест',
        content: { type: 'text', text: 'Тест' },
        createdAt: new Date().toISOString(),
        anchorNodeId: rootId,
        offsetX: 0,
        offsetY: 0,
        fallbackWorldX: 0,
        fallbackWorldY: 0,
        colorTone: 'slate' as never,
      },
      '#0284c7',
      true,
    );
    expect(fallbackPal.stroke).toBeTruthy();

    const editor = createEditorStore(doc);
    const noteId = createStickyLeaflet(editor, {
      worldPos: { x: 410, y: -80 },
      text: 'Стикер по двойному клику',
      startEdit: false,
    });
    editor.selectNode(noteId);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(NodeInspector, {
          editor,
          activeTab: 'style',
          onTabChange: () => {},
          onClose: () => {},
        }),
      );
    });

    expect(container.textContent).toContain('Оттенок стикера:');
    // Неизвестный оттенок в setFreeNodesTone также не падает
    expect(() => editor.setFreeNodesTone([noteId], 'slate' as never)).not.toThrow();

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('отображает нижнюю строку пульта заметки/узла с форматированием текста и дропдауном фигуры блока', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const { doc } = createTwoBranchMap();
    const editor = createEditorStore(doc);

    const noteId = createStickyLeaflet(editor, {
      worldPos: { x: 420, y: -60 },
      text: 'Порядок действий',
      startEdit: false,
    });
    editor.selectNode(noteId);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    const renderCanvas = async () => {
      await act(async () => {
        root.render(
          React.createElement(MindMapCanvas, {
            editor,
            spacePressed: false,
            onOpenInspectorTab: () => {},
          }),
        );
      });
    };

    await renderCanvas();

    const formatRow = container.querySelector('[data-testid="sticky-mini-bar-format-row"]');
    expect(formatRow).not.toBeNull();

    const fontSizeEl = container.querySelector('[data-testid="sticky-mini-font-size"]');
    expect(fontSizeEl?.textContent).toBe('13 px');

    const incBtn = formatRow!.querySelector('button[aria-label="Увеличить шрифт"]') as HTMLButtonElement;
    const decBtn = formatRow!.querySelector('button[aria-label="Уменьшить шрифт"]') as HTMLButtonElement;
    const boldBtn = formatRow!.querySelector('button[aria-label="Жирный"]') as HTMLButtonElement;
    const italicBtn = formatRow!.querySelector('button[aria-label="Курсив"]') as HTMLButtonElement;
    const shapeTrigger = container.querySelector(
      '[data-testid="sticky-mini-shape-trigger"]',
    ) as HTMLButtonElement;

    expect(incBtn).not.toBeNull();
    expect(decBtn).not.toBeNull();
    expect(boldBtn).not.toBeNull();
    expect(italicBtn).not.toBeNull();
    expect(shapeTrigger).not.toBeNull();
    expect(shapeTrigger.textContent).toContain('Заметка');

    // Увеличиваем и уменьшаем шрифт, переключаем Bold и Italic
    await act(async () => {
      incBtn.click();
    });
    await renderCanvas();
    expect(editor.store.state.doc.nodes[noteId]!.style.fontSize).toBe(15);
    expect(container.querySelector('[data-testid="sticky-mini-font-size"]')?.textContent).toBe(
      '15 px',
    );

    await act(async () => {
      decBtn.click();
    });
    await renderCanvas();
    expect(editor.store.state.doc.nodes[noteId]!.style.fontSize).toBe(13);

    await act(async () => {
      boldBtn.click();
      italicBtn.click();
    });
    await renderCanvas();
    expect(editor.store.state.doc.nodes[noteId]!.style.bold).toBe(true);
    expect(editor.store.state.doc.nodes[noteId]!.style.italic).toBe(true);

    // Открываем дропдаун фигур и проверяем все 9 фигур
    await act(async () => {
      shapeTrigger.click();
    });
    const popover = container.querySelector('[data-testid="sticky-mini-shape-popover"]');
    expect(popover).not.toBeNull();
    const shapeBtns = Array.from(popover!.querySelectorAll('.box-shape-btn')) as HTMLButtonElement[];
    expect(shapeBtns).toHaveLength(9);

    // Выбираем «Ромб» — фигура меняется и дропдаун закрывается
    const diamondBtn = shapeBtns.find((b) => b.textContent?.includes('Ромб'))!;
    expect(diamondBtn).toBeDefined();
    await act(async () => {
      diamondBtn.click();
    });
    await renderCanvas();

    expect(editor.store.state.doc.nodes[noteId]!.style.boxShape).toBe('diamond');
    expect(container.querySelector('[data-testid="sticky-mini-shape-popover"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="sticky-mini-shape-trigger"]')?.textContent,
    ).toContain('Ромб');

    // Повторно открываем дропдаун и закрываем по Escape — выделение узла сохраняется
    await act(async () => {
      (
        container.querySelector('[data-testid="sticky-mini-shape-trigger"]') as HTMLButtonElement
      ).click();
    });
    expect(container.querySelector('[data-testid="sticky-mini-shape-popover"]')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="sticky-mini-shape-popover"]')).toBeNull();
    expect(editor.store.state.selectedNodeId).toBe(noteId);

    // Блокировка узла отключает элементы форматирования и дропдаун фигур
    await act(async () => {
      editor.toggleLock(noteId);
    });
    await renderCanvas();
    expect(
      (container.querySelector('button[aria-label="Увеличить шрифт"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (container.querySelector('[data-testid="sticky-mini-shape-trigger"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
