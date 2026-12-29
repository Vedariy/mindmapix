import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket as NodeWebSocket } from 'ws';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { createChildNode, createEmptyMapDocument, createId } from '../../core/model/document';
import { buildMapBreadcrumbs, createSubmapFromNode } from '../../core/model/submap';
import { DEFAULT_WORKSPACE_ID } from '../../core/model/types';
import {
  findFileViewerFor,
  findMapImporterFor,
  findRegisteredTemplate,
  getActiveCollabProvider,
  getRegisteredExporters,
  getRegisteredFileViewers,
  getRegisteredIntegrations,
  registerPlugin,
  unregisterPlugin,
  getRegisteredTemplates,
  getSupportedImportAccept,
  pluginRegistryStore,
  setPluginEnabled,
} from '../../core/plugins/registry';
import { createEditorStore } from '../../core/store/editorStore';
import { buildPdfFromJpegBytes } from '../../io/exporters/pdfExporter';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import {
  buildWorkspaceBackupArchive,
  decodeWorkspaceBackup,
  isWorkspaceBackupArchive,
  restoreWorkspaceBackupToRepository,
} from '../../io/omx/workspaceBackupCodec';
import {
  getLinkedLocalFileName,
  saveOmxToLocalFile,
  unlinkLocalFile,
  type WritableFileHandleLike,
} from '../../io/storage/localFileSync';
import { mapRepository } from '../../io/storage/mapRepository';
import { BUILTIN_PLUGINS, registerBuiltinPlugins } from '../../plugins';
import { createAqalThinkingMapBundle } from '../../plugins/aqal-methodology';
import {
  parseDocxBytesToSafeHtml,
  renderMarkdownToSafeHtml,
} from '../../plugins/file-viewers';
import { importMmapArchive, importMytxArchive } from '../../plugins/map-importers';
import { exportDocumentToMarkdown } from '../../plugins/markdown-export';

const REPO_ROOT = resolve(__dirname, '../../..');
const SRC_ROOT = resolve(REPO_ROOT, 'src');

function collectCodeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectCodeFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

describe('Clean Architecture Boundary & Modular Licensing (MIT Core + Apache-2.0 Plugins)', () => {
  it('registers optional card panels without requiring a remote adapter in the local editor', () => {
    const id = 'test-optional-card-panels';
    const tasks = () => null;
    const frame = () => null;
    registerPlugin({
      id,
      name: 'Card panels',
      description: 'Test panels',
      version: '1',
      license: 'MIT',
      enabledByDefault: true,
      integrations: [
        {
          id,
          label: 'Example',
          capabilities: ['read'],
          locality: 'remote',
          permissions: 'Selection',
          tasks,
          frame,
          invoke: async () => ({}),
        },
      ],
    });
    try {
      expect(getRegisteredIntegrations().find((a) => a.id === id)).toMatchObject({ tasks, frame });
      setPluginEnabled(id, false);
      expect(getRegisteredIntegrations().some((a) => a.id === id)).toBe(false);
    } finally {
      setPluginEnabled(id, true);
      unregisterPlugin(id);
    }
  });
  afterEach(() => {
    for (const plugin of BUILTIN_PLUGINS) {
      setPluginEnabled(plugin.id, true);
    }
  });

  it('соблюдает Dependency Rule: слои core, io, components и routes (MIT) не импортируют src/plugins (Apache-2.0)', () => {
    const mitLayerDirs = ['core', 'io', 'components', 'routes'].map((d) => join(SRC_ROOT, d));
    const apachePluginsRoot = join(SRC_ROOT, 'plugins');
    const violations: string[] = [];

    const importPattern = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;

    for (const dir of mitLayerDirs) {
      for (const file of collectCodeFiles(dir)) {
        const source = readFileSync(file, 'utf8');
        let match: RegExpExecArray | null;
        while ((match = importPattern.exec(source)) !== null) {
          const spec = match[1]!;
          if (!spec.startsWith('.')) continue;
          const resolvedTarget = resolve(dirname(file), spec);
          if (
            resolvedTarget === apachePluginsRoot ||
            resolvedTarget.startsWith(`${apachePluginsRoot}/`)
          ) {
            violations.push(`${relative(REPO_ROOT, file)} -> ${spec}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('проверяет наличие файлов лицензий (MIT + Apache-2.0 + NOTICE) и SPDX-заголовков во всех плагинах', () => {
    expect(existsSync(resolve(REPO_ROOT, 'LICENSE'))).toBe(true);
    expect(existsSync(resolve(REPO_ROOT, 'NOTICE'))).toBe(true);
    expect(existsSync(resolve(REPO_ROOT, 'LICENSES/MIT.txt'))).toBe(true);
    expect(existsSync(resolve(REPO_ROOT, 'LICENSES/Apache-2.0.txt'))).toBe(true);
    expect(existsSync(resolve(SRC_ROOT, 'plugins/LICENSE'))).toBe(true);

    const pluginFiles = collectCodeFiles(join(SRC_ROOT, 'plugins'));
    expect(pluginFiles.length).toBeGreaterThanOrEqual(10);

    for (const file of pluginFiles) {
      const head = readFileSync(file, 'utf8').slice(0, 120);
      expect(head, `Missing Apache-2.0 SPDX header in ${relative(REPO_ROOT, file)}`).toContain(
        'SPDX-License-Identifier: Apache-2.0',
      );
    }

    for (const plugin of BUILTIN_PLUGINS) {
      expect(plugin.license).toBe('Apache-2.0');
    }
  });

  it('динамически включает и отключает плагины шаблонов, экспортёров и коллаборации через PluginRegistry', () => {
    registerBuiltinPlugins();
    expect(pluginRegistryStore.state.plugins.length).toBeGreaterThanOrEqual(3);

    expect(findRegisteredTemplate('aqal')).toBeDefined();
    expect(findRegisteredTemplate('aqal-canvas')).toBeDefined();
    expect(findRegisteredTemplate('guide-kids-homework')).toBeDefined();
    expect(findRegisteredTemplate('guide-cothinking-circle-session')).toBeDefined();
    expect(findRegisteredTemplate('guide-business-map')).toBeDefined();
    expect(getRegisteredTemplates().filter(t => t.category !== 'integrations')).toHaveLength(19);
    expect(findRegisteredTemplate('guide-integration-github')).toBeDefined();
    expect(getActiveCollabProvider()?.id).toBe('webrtc-yjs-e2ee');
    expect(getRegisteredExporters().some((e) => e.id === 'markdown-gfm')).toBe(true);

    // Отключаем AQAL, Гайды и P2P — ядро продолжает работать автономно без единой ошибки
    setPluginEnabled('aqal-methodology', false);
    setPluginEnabled('scenario-guides', false);
    setPluginEnabled('p2p-collab', false);

    expect(findRegisteredTemplate('aqal')).toBeUndefined();
    expect(findRegisteredTemplate('guide-kids-homework')).toBeUndefined();
    const workTemplates = getRegisteredTemplates();
    expect(workTemplates).toHaveLength(12);
    expect(workTemplates.every(t => t.category === 'integrations')).toBe(true);
    setPluginEnabled('work-tools', false);
    expect(getRegisteredTemplates()).toHaveLength(0);
    setPluginEnabled('work-tools', true);
    expect(getActiveCollabProvider()).toBeNull();

    // Включаем обратно
    setPluginEnabled('aqal-methodology', true);
    setPluginEnabled('scenario-guides', true);
    setPluginEnabled('p2p-collab', true);

    expect(findRegisteredTemplate('aqal')).toBeDefined();
    expect(findRegisteredTemplate('guide-kids-homework')).toBeDefined();
    expect(getActiveCollabProvider()?.id).toBe('webrtc-yjs-e2ee');
  });

  it('экспортирует иерархию карты, задачи, заметки, файлы и кросс-связи через плагин markdown-export', () => {
    const doc = createEmptyMapDocument('Архитектурный план');
    const rootId = doc.rootIds[0]!;
    const root = doc.nodes[rootId]!;

    const branchA = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Ядро (MIT)',
      x: 220,
      y: -60,
    });
    branchA.attachments.notesHtml = '<p><strong>Чистые порты</strong> без внешних зависимостей.</p>';
    branchA.attachments.legacyTask = { completion: 100 };
    doc.nodes[branchA.id] = branchA;
    root.childrenIds.push(branchA.id);

    const branchB = createChildNode({
      doc,
      parentId: rootId,
      kind: 'box',
      text: 'Плагины (Apache 2.0)',
      x: 220,
      y: 80,
    });
    branchB.attachments.links.push({
      id: 'lnk-1',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      kind: 'WEB',
    });
    branchB.attachments.attachedFiles = [
      {
        id: 'att-1',
        assetId: 'asset-1',
        name: 'plugin-spec.md',
        mimeType: 'text/markdown',
        byteSize: 4096,
      },
    ];
    doc.nodes[branchB.id] = branchB;
    root.childrenIds.push(branchB.id);

    doc.relationships = [
      {
        id: 'rel-1',
        sourceNodeId: branchB.id,
        targetNodeId: branchA.id,
        label: 'Зависит внутрь через Ports',
        color: '#0284c7',
      },
    ];

    const md = exportDocumentToMarkdown(doc);
    expect(md).toContain('# Архитектурный план');
    expect(md).toContain('### [x] Ядро (MIT)');
    expect(md).toContain('> **Чистые порты** без внешних зависимостей.');
    expect(md).toContain('📎 `plugin-spec.md`');
    expect(md).toContain('## Связи между ветками');
    expect(md).toContain('**Плагины (Apache 2.0)** → **Ядро (MIT)** — *Зависит внутрь через Ports*');
  });

  it('нумерует и снимает нумерацию с группы выделенных узлов сверху вниз с атомарным Undo', () => {
    const doc = createEmptyMapDocument('Нумерация');
    const rootId = doc.rootIds[0]!;
    const root = doc.nodes[rootId]!;

    const nBottom = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Третий шаг',
      x: 240,
      y: 120,
    });
    const nTop = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Первый шаг',
      x: 240,
      y: -120,
    });
    const nMid = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: '2. Второй шаг',
      x: 240,
      y: 0,
    });

    doc.nodes[nBottom.id] = nBottom;
    doc.nodes[nTop.id] = nTop;
    doc.nodes[nMid.id] = nMid;
    root.childrenIds.push(nBottom.id, nTop.id, nMid.id);

    const editor = createEditorStore(doc);
    // Передаём в произвольном порядке кликов — визуальный порядок должен выстроить 1, 2, 3 сверху вниз
    editor.numberNodes([nBottom.id, nTop.id, nMid.id]);

    expect(editor.store.state.doc.nodes[nTop.id]!.text).toBe('1. Первый шаг');
    expect(editor.store.state.doc.nodes[nMid.id]!.text).toBe('2. Второй шаг');
    expect(editor.store.state.doc.nodes[nBottom.id]!.text).toBe('3. Третий шаг');

    // Повторная нумерация идемпотентна (не дублирует префикс)
    editor.numberNodes([nBottom.id, nTop.id, nMid.id]);
    expect(editor.store.state.doc.nodes[nTop.id]!.text).toBe('1. Первый шаг');

    // Снятие нумерации
    editor.unnumberNodes([nBottom.id, nTop.id, nMid.id]);
    expect(editor.store.state.doc.nodes[nTop.id]!.text).toBe('Первый шаг');
    expect(editor.store.state.doc.nodes[nMid.id]!.text).toBe('Второй шаг');
    expect(editor.store.state.doc.nodes[nBottom.id]!.text).toBe('Третий шаг');

    // Один Undo возвращает нумерацию
    editor.undo();
    expect(editor.store.state.doc.nodes[nTop.id]!.text).toBe('1. Первый шаг');
    expect(editor.store.state.doc.nodes[nBottom.id]!.text).toBe('3. Третий шаг');
  });

  it('укладывает индикаторы от кончика к центру левой и правой ветвей', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const { document: doc } = createAqalThinkingMapBundle();
    const editor = createEditorStore(doc);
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

    const mainRoot = doc.nodes[doc.rootIds[0]!]!;
    const allNodes = Object.values(doc.nodes);
    const leftLeaf = allNodes.find(
      (n) =>
        n.kind === 'organic' &&
        n.childrenIds.length === 0 &&
        n.geometry.x < mainRoot.geometry.x &&
        (n.attachments.attachedFiles?.length ?? 0) > 0,
    )!;
    const rightLeaf = allNodes.find(
      (n) =>
        n.kind === 'organic' &&
        n.childrenIds.length === 0 &&
        n.geometry.x > mainRoot.geometry.x &&
        (n.attachments.attachedFiles?.length ?? 0) > 0,
    )!;

    const leftBadgeEl = container.querySelector(`[data-node-badges="${leftLeaf.id}"]`);
    const rightBadgeEl = container.querySelector(`[data-node-badges="${rightLeaf.id}"]`);
    expect(leftBadgeEl).not.toBeNull();
    expect(rightBadgeEl).not.toBeNull();

    for (const [row, inward] of [[leftBadgeEl!, 1], [rightBadgeEl!, -1]] as const) {
      expect(row.getAttribute('data-badge-stack-dir')).toBe(String(inward));
      const transform = row.querySelector('g')!.getAttribute('transform')!;
      const dx = Number(transform.split('(')[1]!.split(',')[0]);
      expect(dx * inward).toBeGreaterThan(0);
    }

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('регистрирует плагин просмотрщиков файлов (.md, .docx/.docs, .txt, .pdf) и рендерит Markdown + DOCX', () => {
    registerBuiltinPlugins();
    expect(getRegisteredFileViewers().length).toBeGreaterThanOrEqual(4);

    const makeFile = (name: string, mimeType = 'application/octet-stream') => ({
      id: `f-${name}`,
      assetId: `a-${name}`,
      name,
      mimeType,
      byteSize: 128,
    });

    expect(findFileViewerFor(makeFile('guide.md', 'text/markdown'))?.id).toBe('viewer-markdown');
    expect(findFileViewerFor(makeFile('spec.docx'))?.id).toBe('viewer-docx');
    expect(findFileViewerFor(makeFile('notes.docs'))?.id).toBe('viewer-docx');
    expect(findFileViewerFor(makeFile('readme.txt', 'text/plain'))?.id).toBe('viewer-text');
    expect(findFileViewerFor(makeFile('slides.pdf', 'application/pdf'))?.id).toBe('viewer-pdf');
    expect(findFileViewerFor(makeFile('studio.html', 'text/html'))?.id).toBe('viewer-html');

    // Проверяем Markdown + XSS-санитизацию
    const mdHtml = renderMarkdownToSafeHtml(
      '# Заголовок\n\n- [x] Сделано\n- [ ] В работе\n\n<script>alert(1)</script>',
    );
    expect(mdHtml).toContain('<h1>Заголовок</h1>');
    expect(mdHtml).toContain('fp-task-box checked');
    expect(mdHtml).not.toContain('<script');

    // Проверяем реальный парсинг OOXML .docx архива (word/document.xml)
    const docxXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Отчёт mindmapix</w:t></w:r></w:p>
          <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Важный пункт</w:t></w:r></w:p>
        </w:body>
      </w:document>`;
    const fakeDocxBytes = zipSync({ 'word/document.xml': strToU8(docxXml) });
    const parsedDocx = parseDocxBytesToSafeHtml(fakeDocxBytes);
    expect(parsedDocx.html).toContain('<h1>Отчёт mindmapix</h1>');
    expect(parsedDocx.html).toContain('<strong>Важный пункт</strong>');
  });

  it('импортирует синтетические архивы MindManager (.mmap) и ThinkIt (.mytx) через плагин map-importers', () => {
    registerBuiltinPlugins();
    expect(findMapImporterFor('Roadmap.mmap')?.id).toBe('importer-mmap');
    expect(findMapImporterFor('Ideas.mytx')?.id).toBe('importer-mytx');
    expect(getSupportedImportAccept()).toContain('.mmap');
    expect(getSupportedImportAccept()).toContain('.mytx');

    // 1. Синтетический MindManager .mmap (дерево + FloatingTopic + заметки + ссылка + задача + связь)
    const mmapXml = `<?xml version="1.0" encoding="UTF-8"?>
      <ap:Map xmlns:ap="http://schemas.mindjet.com/MindManager/Application/2003">
        <ap:OneTopic>
          <ap:Topic OId="root-1">
            <ap:Text PlainText="Стратегия продукта"/>
            <ap:SubTopics>
              <ap:Topic OId="t-1">
                <ap:Text PlainText="Исследование"><ap:Font Bold="true" Color="ff0f172a"/></ap:Text>
                <ap:NotesGroup><ap:NotesXhtmlData PreviewPlainText="Ключевые интервью&#10;Выводы команды"/></ap:NotesGroup>
                <ap:Hyperlink Url="https://example.com/research"/>
                <ap:Task Complete="50" Priority="1"/>
              </ap:Topic>
              <ap:Topic OId="t-2">
                <ap:Text PlainText="Релиз"/>
                <ap:Color FillColor="ffe0f2fe" LineColor="ff0284c7"/>
              </ap:Topic>
            </ap:SubTopics>
          </ap:Topic>
        </ap:OneTopic>
        <ap:FloatingTopics>
          <ap:Topic OId="float-1">
            <ap:Text PlainText="Парковка идей"/>
          </ap:Topic>
        </ap:FloatingTopics>
        <ap:Relationships>
          <ap:Relationship OId="rel-1">
            <ap:ConnectionGroup Index="0"><ap:Connection><ap:ObjectReference OIdRef="t-1"/></ap:Connection></ap:ConnectionGroup>
            <ap:ConnectionGroup Index="1"><ap:Connection><ap:ObjectReference OIdRef="t-2"/></ap:Connection></ap:ConnectionGroup>
            <ap:Text PlainText="Влияет на"/>
          </ap:Relationship>
        </ap:Relationships>
      </ap:Map>`;
    const mmapZip = zipSync({ 'Document.xml': strToU8(mmapXml) });
    const mmapBundle = importMmapArchive(mmapZip, 'Strategy.mmap');

    expect(mmapBundle.document.meta.title).toBe('Стратегия продукта');
    expect(mmapBundle.document.rootIds).toHaveLength(2);
    expect(Object.keys(mmapBundle.document.nodes)).toHaveLength(4);
    expect(mmapBundle.document.relationships).toHaveLength(1);
    expect(mmapBundle.document.relationships![0]!.label).toBe('Влияет на');
    const mmapNodes = Object.values(mmapBundle.document.nodes);
    const researchNode = mmapNodes.find((n) => n.text === 'Исследование')!;
    expect(researchNode.attachments.notesHtml).toContain('Ключевые интервью');
    expect(researchNode.attachments.links[0]?.url).toBe('https://example.com/research');
    expect(researchNode.attachments.legacyTask?.completion).toBe(50);
    expect(renderStandaloneSvg(mmapBundle.document, mmapBundle.assetBlobs)).toContain('<svg');

    // 2. Синтетический ThinkIt / MyThoughts .mytx (Cocoa HTML + Curve + #RRGGBBAA + Image)
    const mytxXml = `<?xml version="1.0" encoding="UTF-8"?>
      <MYTDoc>
        <Maps>
          <Map BackgroundColour="#FFFFFFFF">
            <Node Type="Central" ID="c-1" Image="cover.png">
              <Rect Type="Frame" X="49900" Y="49940" Width="200" Height="120"/>
              <Title Text="&lt;html&gt;&lt;body&gt;&lt;p&gt;&lt;font color=&quot;#1e293b&quot;&gt;Центр ThinkIt&lt;/font&gt;&lt;/p&gt;&lt;/body&gt;&lt;/html&gt;"/>
              <Node Type="Branch" ID="b-1" ParentID="c-1" Colour="#F900FEFF">
                <Title Text="&lt;html&gt;&lt;body&gt;&lt;p&gt;&lt;b&gt;Первая ветвь&lt;/b&gt;&lt;/p&gt;&lt;/body&gt;&lt;/html&gt;"/>
                <Curve Type="1">
                  <Point X="50000" Y="50000"/>
                  <Point X="50100" Y="49950"/>
                  <Point X="50160" Y="49920"/>
                  <Point X="50240" Y="49920"/>
                </Curve>
              </Node>
              <Node Type="Branch" ID="b-2" ParentID="c-1" Colour="#0088CEFF">
                <Title Text="&lt;html&gt;&lt;body&gt;&lt;p&gt;https://example.com/guide&lt;/p&gt;&lt;/body&gt;&lt;/html&gt;"/>
                <Curve Type="1">
                  <Point X="50000" Y="50000"/>
                  <Point X="49900" Y="50080"/>
                  <Point X="49840" Y="50100"/>
                  <Point X="49760" Y="50100"/>
                </Curve>
              </Node>
            </Node>
          </Map>
        </Maps>
      </MYTDoc>`;
    const tinyPng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    const mytxZip = zipSync({
      'mapdata.xml': strToU8(mytxXml),
      'Images/cover.png': tinyPng,
    });
    const mytxBundle = importMytxArchive(mytxZip, 'Demo.mytx');

    expect(mytxBundle.document.meta.title).toBe('Центр ThinkIt');
    expect(mytxBundle.document.rootIds).toHaveLength(1);
    expect(Object.keys(mytxBundle.document.nodes)).toHaveLength(3);
    expect(Object.keys(mytxBundle.assetBlobs)).toHaveLength(1);

    const mytxNodes = Object.values(mytxBundle.document.nodes);
    const branch1 = mytxNodes.find((n) => n.text === 'Первая ветвь')!;
    expect(branch1.style.branchColor).toBe('#f900fe');
    expect(branch1.style.bold).toBe(true);
    expect(branch1.geometry.x).toBe(240);
    expect(branch1.geometry.y).toBe(-80);

    const branch2 = mytxNodes.find((n) => n.text === 'https://example.com/guide')!;
    expect(branch2.attachments.links[0]?.url).toBe('https://example.com/guide');
    expect(renderStandaloneSvg(mytxBundle.document, mytxBundle.assetBlobs)).toContain('<svg');
  });

  it('поддерживает Workspaces (создание, перенос, безопасное удаление) и вложенные Sub-maps с хлебными крошками', async () => {
    const ws = await mapRepository.saveWorkspace({
      id: createId(),
      name: 'Рабочие проекты',
      color: '#7c3aed',
      icon: '🚀',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const parentDoc = createEmptyMapDocument('Главная стратегия');
    parentDoc.meta.workspaceId = ws.id;
    const rootId = parentDoc.rootIds[0]!;
    const root = parentDoc.nodes[rootId]!;

    const moduleBranch = createChildNode({
      doc: parentDoc,
      parentId: rootId,
      kind: 'organic',
      text: 'Модуль P2P',
      x: 240,
      y: 0,
    });
    const subA = createChildNode({
      doc: parentDoc,
      parentId: moduleBranch.id,
      kind: 'organic',
      text: 'WebRTC транспорт',
      x: 440,
      y: -50,
    });
    const subB = createChildNode({
      doc: parentDoc,
      parentId: moduleBranch.id,
      kind: 'organic',
      text: 'Шифрование AES-GCM',
      x: 440,
      y: 50,
    });
    parentDoc.nodes[moduleBranch.id] = moduleBranch;
    parentDoc.nodes[subA.id] = subA;
    parentDoc.nodes[subB.id] = subB;
    root.childrenIds.push(moduleBranch.id);
    moduleBranch.childrenIds.push(subA.id, subB.id);
    parentDoc.relationships = [
      {
        id: 'rel-internal',
        sourceNodeId: subA.id,
        targetNodeId: subB.id,
        label: 'Шифрует пакеты',
        color: '#0284c7',
      },
    ];

    // Выносим ветку «Модуль P2P» в отдельную вложенную карту (Sub-map)
    const { document: subDoc } = createSubmapFromNode({
      sourceDoc: parentDoc,
      nodeId: moduleBranch.id,
    });

    expect(subDoc.meta.title).toBe('Модуль P2P');
    expect(subDoc.meta.workspaceId).toBe(ws.id);
    expect(subDoc.meta.parentMapId).toBe(parentDoc.id);
    expect(subDoc.meta.parentNodeId).toBe(moduleBranch.id);
    expect(Object.keys(subDoc.nodes)).toHaveLength(3);
    expect(subDoc.relationships).toHaveLength(1);
    expect(subDoc.relationships![0]!.label).toBe('Шифрует пакеты');

    // Привязываем узел в родительской карте с очисткой вынесенных детей + проверяем Undo
    const editor = createEditorStore(parentDoc);
    editor.linkNodeToSubmap(moduleBranch.id, subDoc.id, subDoc.meta.title, {
      clearChildren: true,
    });
    expect(editor.store.state.doc.nodes[moduleBranch.id]!.attachments.linkedMapId).toBe(subDoc.id);
    expect(editor.store.state.doc.nodes[moduleBranch.id]!.childrenIds).toHaveLength(0);

    await mapRepository.saveMap(editor.store.state.doc);
    await mapRepository.saveMap(subDoc);

    // Проверяем хлебные крошки: [Главная стратегия -> Модуль P2P]
    const summaries = await mapRepository.listSummaries();
    const crumbs = buildMapBreadcrumbs(subDoc.id, summaries);
    expect(crumbs.map((c) => c.title)).toEqual(['Главная стратегия', 'Модуль P2P']);

    // Удаление Workspace переводит карты в основное пространство без потери данных
    await mapRepository.deleteWorkspace(ws.id);
    const afterDelete = await mapRepository.listSummaries();
    const movedParent = afterDelete.find((s) => s.id === parentDoc.id)!;
    const movedSub = afterDelete.find((s) => s.id === subDoc.id)!;
    expect(movedParent.workspaceId).toBe(DEFAULT_WORKSPACE_ID);
    expect(movedSub.workspaceId).toBe(DEFAULT_WORKSPACE_ID);

    // Очистка тестовых карт
    await mapRepository.deleteMap(parentDoc.id);
    await mapRepository.deleteMap(subDoc.id);
  });

  it('сохраняет .omx напрямую на диск через File System Access API с переиспользованием handle при повторном Cmd+S', async () => {
    const mapId = createId();
    let pickerCalls = 0;
    let writtenChunks = 0;

    const fakeHandle: WritableFileHandleLike = {
      name: 'Strategy_Synced.omx',
      queryPermission: async () => 'granted',
      createWritable: async () => ({
        write: async () => {
          writtenChunks += 1;
        },
        close: async () => {},
      }),
    };

    const win = window as unknown as {
      showSaveFilePicker?: () => Promise<WritableFileHandleLike>;
    };
    const prevPicker = win.showSaveFilePicker;
    win.showSaveFilePicker = async () => {
      pickerCalls += 1;
      return fakeHandle;
    };

    try {
      const sampleBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
      // Первое сохранение открывает диалог выбора файла и запоминает handle
      const first = await saveOmxToLocalFile({
        mapId,
        omxBytes: sampleBytes,
        suggestedFileName: 'Strategy.omx',
      });
      expect(first.mode).toBe('disk-handle');
      expect(first.fileName).toBe('Strategy_Synced.omx');
      expect(pickerCalls).toBe(1);
      expect(writtenChunks).toBe(1);
      expect(await getLinkedLocalFileName(mapId)).toBe('Strategy_Synced.omx');

      // Повторный Cmd+S перезаписывает тот же файл без повторного открытия пикера!
      const second = await saveOmxToLocalFile({
        mapId,
        omxBytes: sampleBytes,
        suggestedFileName: 'Strategy.omx',
      });
      expect(second.mode).toBe('disk-handle');
      expect(pickerCalls).toBe(1);
      expect(writtenChunks).toBe(2);

      // Cmd+Shift+S (forcePicker: true) снова открывает выбор файла
      await saveOmxToLocalFile({
        mapId,
        omxBytes: sampleBytes,
        suggestedFileName: 'Strategy_Copy.omx',
        forcePicker: true,
      });
      expect(pickerCalls).toBe(2);
      expect(writtenChunks).toBe(3);
    } finally {
      win.showSaveFilePicker = prevPicker;
      await unlinkLocalFile(mapId);
    }
  });

  it('формирует валидный бинарный PDF 1.4 с точными смещениями xref и UTF-16BE заголовком', () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    const pdfBytes = buildPdfFromJpegBytes({
      jpegBytes: fakeJpeg,
      imgWidthPx: 1600,
      imgHeightPx: 900,
      title: 'Интегральная карта 2026',
    });

    const text = new TextDecoder('latin1').decode(pdfBytes);
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text).toContain('/Type /XObject /Subtype /Image /Width 1600 /Height 900');
    expect(text).toContain('/Filter /DCTDecode /Length 12');
    expect(text).toContain('/Title <FEFF');
    expect(text).toContain('xref\n0 7\n0000000000 65535 f \n');
    expect(text.endsWith('%%EOF\n')).toBe(true);

    // Проверяем, что startxref точно указывает на слово "xref" в бинарном буфере
    const startXrefMatch = /startxref\n(\d+)\n%%EOF/.exec(text);
    expect(startXrefMatch).not.toBeNull();
    const xrefPos = Number(startXrefMatch![1]);
    expect(text.slice(xrefPos, xrefPos + 4)).toBe('xref');
  });

  it('экспортирует и восстанавливает бэкап Workspace + вложенных Sub-maps с перелинковкой ID и ассетов', async () => {
    const ws = await mapRepository.saveWorkspace({
      id: createId(),
      name: 'Бэкап-Пространство',
      color: '#059669',
      icon: '🧠',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const parentDoc = createEmptyMapDocument('Корневой проект');
    parentDoc.meta.workspaceId = ws.id;
    const rootId = parentDoc.rootIds[0]!;
    const portalBranch = createChildNode({
      doc: parentDoc,
      parentId: rootId,
      kind: 'organic',
      text: 'Подсистема хранения',
      x: 220,
      y: 0,
    });
    parentDoc.nodes[portalBranch.id] = portalBranch;
    parentDoc.nodes[rootId]!.childrenIds.push(portalBranch.id);

    const subDoc = createEmptyMapDocument('Подсистема хранения');
    subDoc.meta.workspaceId = ws.id;
    subDoc.meta.parentMapId = parentDoc.id;
    subDoc.meta.parentNodeId = portalBranch.id;
    const assetBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    subDoc.assets['att-bin-1'] = {
      id: 'att-bin-1',
      mimeType: 'text/markdown',
      byteSize: assetBytes.byteLength,
      originalName: 'notes.md',
    };

    portalBranch.attachments.linkedMapId = subDoc.id;
    portalBranch.attachments.linkedMapTitle = subDoc.meta.title;

    await mapRepository.saveMap(parentDoc);
    await mapRepository.saveMap(subDoc, { 'att-bin-1': assetBytes });

    // Экспортируем пространство целиком
    const archive = await buildWorkspaceBackupArchive({ workspaceId: ws.id });
    expect(archive.mapCount).toBe(2);
    expect(archive.fileName.endsWith('.mindmapix.zip')).toBe(true);
    expect(isWorkspaceBackupArchive(archive.bytes)).toBe(true);

    const decoded = decodeWorkspaceBackup(archive.bytes);
    expect(decoded.maps).toHaveLength(2);
    const decodedSub = decoded.maps.find((m) => m.document.id === subDoc.id)!;
    expect(Array.from(decodedSub.assetBlobs['att-bin-1']!)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    // Восстанавливаем поверх существующих карт — проверяем коллизионно-безопасное переназначение ID и перелинковку!
    const restored = await restoreWorkspaceBackupToRepository(archive.bytes, 'copy');
    expect(restored.restoredMaps).toBe(2);
    expect(restored.firstMapId).not.toBe(parentDoc.id);

    const allSummaries = await mapRepository.listSummaries();
    const restoredParentSummary = allSummaries.find(
      (s) => s.title === 'Корневой проект' && s.id !== parentDoc.id,
    )!;
    const restoredSubSummary = allSummaries.find(
      (s) => s.title === 'Подсистема хранения' && s.id !== subDoc.id,
    )!;
    expect(restoredParentSummary).toBeDefined();
    expect(restoredSubSummary).toBeDefined();
    expect(restoredSubSummary.parentMapId).toBe(restoredParentSummary.id);

    const restoredParentLoaded = await mapRepository.loadMapWithAssets(restoredParentSummary.id);
    const restoredPortalNode = Object.values(restoredParentLoaded!.document.nodes).find(
      (n) => n.text === 'Подсистема хранения',
    )!;
    expect(restoredPortalNode.attachments.linkedMapId).toBe(restoredSubSummary.id);

    const restoredSubLoaded = await mapRepository.loadMapWithAssets(restoredSubSummary.id);
    expect(Array.from(restoredSubLoaded!.assetBlobs['att-bin-1']!)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    // Убираем тестовые данные
    await mapRepository.deleteMap(parentDoc.id);
    await mapRepository.deleteMap(subDoc.id);
    await mapRepository.deleteMap(restoredParentSummary.id);
    await mapRepository.deleteMap(restoredSubSummary.id);
    await mapRepository.deleteWorkspace(ws.id);
  });

  it('CLI-лаунчер bin/mindmapix.mjs раздаёт SPA, защищён от path traversal и ретранслирует WebRTC /ws-signaling без внешних зависимостей', async () => {
    const cliModulePath = resolve(REPO_ROOT, 'bin/mindmapix.mjs');
    const cliMod = (await import(cliModulePath)) as {
      startMindMapixServer: (opts: {
        port?: number;
        openBrowser?: boolean;
        distDir?: string;
      }) => Promise<{ port: number; url: string; close: () => Promise<void> }>;
    };

    const tempDist = mkdtempSync(join(os.tmpdir(), 'mindmapix-cli-test-'));
    writeFileSync(
      join(tempDist, 'index.html'),
      '<!doctype html><html><body><div id="root"></div></body></html>',
      'utf8',
    );

    const instance = await cliMod.startMindMapixServer({
      port: 0,
      openBrowser: false,
      distDir: tempDist,
    });

    const httpGet = (reqPath: string) =>
      new Promise<{ status: number; body: string }>((resolveReq, rejectReq) => {
        http
          .get(`${instance.url}${reqPath}`, (res) => {
            let body = '';
            res.on('data', (chunk) => {
              body += chunk.toString('utf8');
            });
            res.on('end', () => resolveReq({ status: res.statusCode ?? 0, body }));
          })
          .on('error', rejectReq);
      });

    try {
      // 1. Health endpoint
      const health = await httpGet('/health');
      expect(health.status).toBe(200);
      expect(JSON.parse(health.body)).toMatchObject({ ok: true, service: 'mindmapix' });

      // 2. SPA deep-link fallback & path traversal protection
      const deepLink = await httpGet('/map/demo-submap-42');
      expect(deepLink.status).toBe(200);
      expect(deepLink.body).toContain('<div id="root">');

      const traversal = await httpGet('/../../package.json');
      expect(traversal.status).toBe(200);
      expect(traversal.body).toContain('<div id="root">');
      expect(traversal.body).not.toContain('"prepublishOnly"');

      // 3. Zero-dependency RFC 6455 WebSocket /ws-signaling relay
      const wsUrl = `ws://127.0.0.1:${instance.port}/ws-signaling`;
      const wsA = new NodeWebSocket(wsUrl);
      const wsB = new NodeWebSocket(wsUrl);

      const waitOpen = (ws: NodeWebSocket) =>
        new Promise<void>((res, rej) => {
          ws.once('open', () => res());
          ws.once('error', rej);
        });
      const nextJson = (ws: NodeWebSocket) =>
        new Promise<Record<string, unknown>>((res) => {
          ws.once('message', (data) => res(JSON.parse(data.toString('utf8'))));
        });

      await Promise.all([waitOpen(wsA), waitOpen(wsB)]);

      const pA1 = nextJson(wsA);
      wsA.send(JSON.stringify({ type: 'subscribe', topic: 'topic-test', peerId: 'peer-a' }));
      expect(await pA1).toEqual({ type: 'peers', topic: 'topic-test', peers: [] });

      const pAJoin = nextJson(wsA);
      const pBPeers = nextJson(wsB);
      wsB.send(JSON.stringify({ type: 'subscribe', topic: 'topic-test', peerId: 'peer-b' }));
      expect(await pBPeers).toEqual({ type: 'peers', topic: 'topic-test', peers: ['peer-a'] });
      expect(await pAJoin).toEqual({
        type: 'peer-joined',
        topic: 'topic-test',
        peerId: 'peer-b',
      });

      const pBSignal = nextJson(wsB);
      wsA.send(
        JSON.stringify({
          type: 'signal',
          topic: 'topic-test',
          to: 'peer-b',
          payload: 'encrypted-sdp-envelope',
        }),
      );
      expect(await pBSignal).toEqual({
        type: 'signal',
        topic: 'topic-test',
        from: 'peer-a',
        to: 'peer-b',
        payload: 'encrypted-sdp-envelope',
      });

      wsA.close();
      wsB.close();

      // 4. .webmanifest MIME-тип и запуск CLI через симлинк (как делает npx mindmapix)
      writeFileSync(
        join(tempDist, 'manifest.webmanifest'),
        readFileSync(resolve(REPO_ROOT, 'public/manifest.webmanifest'), 'utf8'),
        'utf8',
      );
      const manifestRes = await new Promise<{ status: number; contentType: string }>((resReq, rejReq) => {
        http
          .get(`${instance.url}/manifest.webmanifest`, (res) => {
            res.resume();
            resReq({
              status: res.statusCode ?? 0,
              contentType: String(res.headers['content-type'] ?? ''),
            });
          })
          .on('error', rejReq);
      });
      expect(manifestRes.status).toBe(200);
      expect(manifestRes.contentType).toContain('application/manifest+json');

      const symlinkPath = join(tempDist, 'mindmapix');
      symlinkSync(cliModulePath, symlinkPath);
      const versionOut = execFileSync(process.execPath, [symlinkPath, '--version'], {
        encoding: 'utf8',
      });
      expect(versionOut.trim()).toMatch(/^mindmapix v\d+\.\d+\.\d+/);
    } finally {
      await instance.close();
      rmSync(tempDist, { recursive: true, force: true });
    }
  });

  it('гарантирует zero-dependency npm-пакет для мгновенного npx mindmapix и валидный PWA-манифест с PNG-иконками', () => {
    const pkg = JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      bin?: Record<string, string>;
      files?: string[];
    };

    // Все фронтенд-зависимости сбандлены в dist/ — runtime dependencies должны отсутствовать
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
    expect(pkg.bin?.mindmapix).toBe('bin/mindmapix.mjs');
    expect(pkg.files).toContain('bin');
    expect(pkg.files).toContain('dist');

    // PWA-манифест, Service Worker и иконки 192/512/maskable на месте
    expect(existsSync(resolve(REPO_ROOT, 'public/sw.js'))).toBe(true);
    const manifest = JSON.parse(
      readFileSync(resolve(REPO_ROOT, 'public/manifest.webmanifest'), 'utf8'),
    ) as {
      start_url: string;
      scope: string;
      display: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    };
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((i) => i.sizes === '192x192' && i.type === 'image/png')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.type === 'image/png')).toBe(true);

    for (const icon of manifest.icons) {
      const rel = icon.src.replace(/^\.\//, '');
      expect(existsSync(resolve(REPO_ROOT, 'public', rel)), `Missing PWA icon public/${rel}`).toBe(
        true,
      );
    }
  });
});
