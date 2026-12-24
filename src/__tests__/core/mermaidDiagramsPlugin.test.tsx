// SPDX-License-Identifier: Apache-2.0

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChildNode, createEmptyMapDocument } from '../../core/model/document';
import {
  findContentHandlerFor,
  findFileViewerFor,
  findMarkdownCodeBlockRenderer,
  getRegisteredExporters,
  setPluginEnabled,
} from '../../core/plugins/registry';
import { createEditorStore } from '../../core/store/editorStore';
import { extractDocumentPlainText } from '../../io/documents/documentTextExtractor';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { getCachedAssetBytes } from '../../io/storage/mapRepository';
import { BUILTIN_PLUGINS, registerBuiltinPlugins } from '../../plugins';
import { splitMarkdownWithCustomCodeBlocks } from '../../plugins/file-viewers';
import {
  MERMAID_CONTENT_TYPE,
  MERMAID_PLUGIN_ID,
  clearMermaidRenderCache,
  detectMermaidDiagramType,
  exportDocumentToMermaidMindmap,
  inferMermaidTitle,
  isLikelyMermaidCode,
  mermaidDiagramsPlugin,
  saveMermaidDiagramToCanvas,
  setMermaidRendererForTests,
} from '../../plugins/mermaid-diagrams';
import { sanitizeMermaidSvg } from '../../plugins/mermaid-diagrams/mermaidEngine';
import { computeProportionalFitScale } from '../../plugins/mermaid-diagrams/mermaidModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TREXWALLET_FLOWCHART_CODE = `flowchart TD
    subgraph Bundle[Выпуск bundle_id = 42 - полный набор стоит 1 USDT]
        T1[Токен T1]
        T2[Токен T2]
        T3[Токен T3]
    end
    U[USDT - базовая валюта котировки]
    B1[Полустакан USDT-T1]
    B2[Полустакан USDT-T2]
    B3[Полустакан USDT-T3]
    T1 --- B1
    T2 --- B2
    T3 --- B3
    B1 -.->|Связаны через bundle_id в кэше валют| B2
    B2 -.->|Связаны через bundle_id в кэше валют| B3
    B1 --- U
    B2 --- U
    B3 --- U`;

const TREXWALLET_SEQUENCE_CODE = `sequenceDiagram
    participant T as Тайкер (покупка T1)
    participant E as ExchangeCore
    participant A as Стакан USDT-T1
    participant B as Стакан USDT-T2 (покупатели T2)
    participant C as Стакан USDT-T3 (покупатели T3)
    participant Br as Брокер (BrokerWallet -4)

    T->>E: Ордер на покупку T1 за USDT
    E->>A: Проверка прямого стакана
    E->>B: Верхушка Bid (покупатели T2, платят USDT)
    E->>C: Верхушка Bid (покупатели T3, платят USDT)
    Note over E: Расчёт виртуального Ask (Mint) через T2 и T3
    alt Виртуальный путь выгоднее
        E->>B: Мейкер T2 покупает свои T2 за USDT
        E->>C: Мейкер T3 покупает свои T3 за USDT
        E->>Br: Брокер балансирует разницу токенов
        E->>T: Тайкер получает T1 по лучшей цене
    else Прямой путь выгоднее
        E->>A: Исполнение по цене мейкера из стакана USDT-T1
        E->>T: Тайкер получает T1
    end
    Note over E: Отмена ордера в любой момент до матчинга — без резервов`;

async function flushMicrotasks(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe('Mermaid Diagrams Plugin (Apache-2.0) & MIT MarkdownCodeBlock Port', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    registerBuiltinPlugins();
    for (const plugin of BUILTIN_PLUGINS) {
      setPluginEnabled(plugin.id, true);
    }
    clearMermaidRenderCache();
    setMermaidRendererForTests(async (code, options) => {
      if (code.includes('SYNTAX_ERROR_TRIGGER')) {
        throw new Error('Parse error on line 2: unexpected token');
      }
      const kind = detectMermaidDiagramType(code).kind;
      const theme = options.isDark ? 'dark' : 'light';
      const escapedSnippet = code.split('\n')[0]!.replace(/[<>&"]/g, '');
      return {
        svg: `<svg viewBox="0 0 640 360" data-mock-mermaid="${kind}" data-theme="${theme}"><style>.label{fill:#fff;}</style><g><rect width="640" height="360" fill="none" /><text x="20" y="40">${escapedSnippet}</text></g></svg>`,
        width: 640,
        height: 360,
        diagramType: kind,
      };
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    setMermaidRendererForTests(null);
    for (const plugin of BUILTIN_PLUGINS) {
      setPluginEnabled(plugin.id, true);
    }
  });

  it('распознаёт типы диаграмм, безымянные блоки Mermaid и сохраняет обычные языки нетронутыми', () => {
    expect(isLikelyMermaidCode(TREXWALLET_SEQUENCE_CODE)).toBe(true);
    expect(detectMermaidDiagramType(TREXWALLET_SEQUENCE_CODE)).toEqual({
      kind: 'sequence',
      label: 'Диаграмма последовательности',
    });
    expect(isLikelyMermaidCode('const x = 1;\nconsole.log(x);')).toBe(false);
    expect(inferMermaidTitle('---\ntitle: Схема ликвидности\n---\nsequenceDiagram\nA->>B: Hi')).toBe(
      'Схема ликвидности',
    );

    expect(findMarkdownCodeBlockRenderer('mermaid', TREXWALLET_SEQUENCE_CODE)?.id).toBe(
      'mermaid-markdown-blocks',
    );
    expect(findMarkdownCodeBlockRenderer('mmd', 'flowchart LR\nA-->B')?.id).toBe(
      'mermaid-markdown-blocks',
    );
    expect(findMarkdownCodeBlockRenderer('', TREXWALLET_SEQUENCE_CODE)?.id).toBe(
      'mermaid-markdown-blocks',
    );
    expect(findMarkdownCodeBlockRenderer('ts', TREXWALLET_SEQUENCE_CODE)).toBeUndefined();
    expect(findMarkdownCodeBlockRenderer('', 'const a = 42;')).toBeUndefined();
  });

  it('очищает SVG через DOMPurify: сохраняет <style>, маркеры и HTML-подписи внутри <foreignObject>, но вырезает <script> и обработчики', () => {
    const dirty = `<svg viewBox="0 0 400 200" onload="alert(1)"><style>.node rect{fill:#172235;stroke:#38bdf8;}</style><defs><marker id="arr" refX="5" refY="5"><path d="M0,0 L10,5 L0,10 Z" /></marker></defs><script>alert('xss')</script><g class="label" onclick="evil()"><foreignObject width="180" height="28"><div xmlns="http://www.w3.org/1999/xhtml" style="display:table-cell;white-space:nowrap"><span class="nodeLabel"><p>Токен T1</p><img src="x" onerror="alert(2)" /><script>alert(3)</script></span></div></foreignObject></g><g class="edgeLabel"><foreignObject width="220" height="24"><div xmlns="http://www.w3.org/1999/xhtml"><span class="edgeLabel"><p>Связаны через bundle_id в кэше валют</p></span></div></foreignObject></g><g><path d="M0 0 L100 50" marker-end="url(#arr)" /></g></svg>`;
    const clean = sanitizeMermaidSvg(dirty);
    expect(clean).toContain('<svg');
    expect(clean).toContain('<style>');
    expect(clean).toContain('<marker');
    expect(clean).toContain('<foreignObject');
    expect(clean).toContain('Токен T1');
    expect(clean).toContain('Связаны через bundle_id в кэше валют');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onload=');
    expect(clean).not.toContain('onclick=');
    expect(clean).not.toContain('onerror=');
  });

  it('разбивает Markdown с блоками mermaid (включая сценарий TrexWallet) и рендерит живую диаграмму с фолбэком при выключении плагина', async () => {
    const markdown = [
      '## 3. Схема маршрутизации ликвидности',
      '',
      '```mermaid',
      TREXWALLET_SEQUENCE_CODE,
      '```',
      '',
      '```ts',
      'export const fee = 0.001;',
      '```',
    ].join('\n');

    const segments = splitMarkdownWithCustomCodeBlocks(markdown, (lang, code) =>
      findMarkdownCodeBlockRenderer(lang, code),
    );
    expect(segments).toHaveLength(3);
    expect(segments[0]?.kind).toBe('markdown');
    expect(segments[1]?.kind).toBe('code-block');
    expect(segments[2]?.kind).toBe('markdown');

    const mdFile = {
      id: 'att-md-1',
      assetId: 'asset-md-1',
      name: 'trexwallet-linked-liquidity-external.md',
      mimeType: 'text/markdown',
      byteSize: markdown.length,
    };
    const mdViewer = findFileViewerFor(mdFile);
    expect(mdViewer?.id).toBe('viewer-markdown');

    const bytes = new TextEncoder().encode(markdown);
    await act(async () => {
      root.render(
        <>{mdViewer!.renderViewer({
          file: mdFile,
          bytes,
          objectUrl: null,
          isDark: true,
          onDownload: () => undefined,
          onClose: () => undefined,
        })}</>,
      );
    });
    await flushMicrotasks();

    const mmdBlock = container.querySelector('[data-testid="mermaid-diagram-block"]');
    expect(mmdBlock).not.toBeNull();
    expect(mmdBlock?.getAttribute('data-mermaid-kind')).toBe('sequence');
    expect(mmdBlock?.getAttribute('data-mermaid-theme')).toBe('dark');
    expect(container.querySelector('[data-testid="mermaid-rendered-svg"] svg')).not.toBeNull();
    // Блок ts остался обычным <pre><code>
    expect(container.querySelector('pre.fp-code-block code[data-lang="ts"]')?.textContent).toContain(
      'export const fee = 0.001;',
    );

    // Отключаем плагин mermaid-diagrams — Markdown мгновенно и без ошибок деградирует к <pre><code>
    await act(async () => {
      setPluginEnabled(MERMAID_PLUGIN_ID, false);
    });
    await flushMicrotasks();

    expect(container.querySelector('[data-testid="mermaid-diagram-block"]')).toBeNull();
    expect(
      container.querySelector('pre.fp-code-block code[data-lang="mermaid"]')?.textContent,
    ).toContain('sequenceDiagram');
  });

  it('показывает понятную ошибку синтаксиса и исходный код при некорректной диаграмме Mermaid', async () => {
    const mdViewer = findFileViewerFor({
      id: 'att-md-err',
      assetId: 'asset-md-err',
      name: 'broken.md',
      mimeType: 'text/markdown',
      byteSize: 40,
    });
    const brokenMd = '```mermaid\nSYNTAX_ERROR_TRIGGER\nA -->\n```';

    await act(async () => {
      root.render(
        <>{mdViewer!.renderMarkdownNote?.(brokenMd, { isDark: false })}</>,
      );
    });
    await flushMicrotasks();

    const errBox = container.querySelector('[data-testid="mermaid-error-box"]');
    expect(errBox).not.toBeNull();
    expect(errBox?.textContent).toContain('Parse error on line 2');
    expect(errBox?.textContent).toContain('SYNTAX_ERROR_TRIGGER');
  });

  it('открывает автономные файлы .mmd / .mermaid в специализированном просмотрщике и извлекает текстовый слой', async () => {
    const mmdFile = {
      id: 'att-mmd-1',
      assetId: 'asset-mmd-1',
      name: 'liquidity-flow.mmd',
      mimeType: 'text/vnd.mermaid',
      byteSize: TREXWALLET_SEQUENCE_CODE.length,
    };
    const bytes = new TextEncoder().encode(TREXWALLET_SEQUENCE_CODE);

    const extracted = extractDocumentPlainText(mmdFile.name, mmdFile.mimeType, bytes);
    expect(extracted.format).toBe('text');
    expect(extracted.hasTextLayer).toBe(true);
    expect(extracted.plainText).toContain('ExchangeCore');

    const viewer = findFileViewerFor(mmdFile);
    expect(viewer?.id).toBe('viewer-mermaid');

    await act(async () => {
      root.render(
        <>{viewer!.renderViewer({
          file: mmdFile,
          bytes,
          objectUrl: null,
          isDark: true,
          onDownload: () => undefined,
          onClose: () => undefined,
        })}</>,
      );
    });
    await flushMicrotasks();

    expect(container.querySelector('[data-testid="mermaid-file-viewer"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="mermaid-file-rendered-svg"] svg')).not.toBeNull();

    // При отключении mermaid-diagrams файл .mmd плавно откатывается к текстовому просмотрщику
    setPluginEnabled(MERMAID_PLUGIN_ID, false);
    expect(findFileViewerFor(mmdFile)?.id).toBe('viewer-text');
  });

  it('создаёт живой узел plugin:mermaid на холсте, выносит из Markdown по клику «На холст», экспортирует в SVG и деградирует при выключении плагина', async () => {
    const doc = createEmptyMapDocument('Тест Mermaid');
    const editor = createEditorStore(doc);

    // 1. Прямое сохранение диаграммы в узел карты
    const saved = await saveMermaidDiagramToCanvas({
      editor,
      isDark: true,
      code: TREXWALLET_SEQUENCE_CODE,
      title: 'Поток TrexWallet',
      worldPoint: { x: 320, y: 120 },
    });

    const afterDoc = editor.store.state.doc;
    const node = afterDoc.nodes[saved.nodeId];
    expect(node).toBeDefined();
    expect(node?.content?.type).toBe(MERMAID_CONTENT_TYPE);
    expect(node?.fallbackRepresentation?.visual).toEqual({
      kind: 'asset',
      assetId: saved.assetId,
    });
    expect(node?.fallbackRepresentation?.text).toBe('Поток TrexWallet');

    const cachedAsset = getCachedAssetBytes(afterDoc.id, saved.assetId);
    expect(cachedAsset?.mimeType).toBe('image/svg+xml');
    expect(new TextDecoder().decode(cachedAsset!.bytes)).toContain('xmlns="http://www.w3.org/2000/svg"');

    // 2. ContentHandler measure + standalone SVG export
    const handler = findContentHandlerFor(node!.content!);
    expect(handler?.id).toBe('mermaid-diagram-node');
    const measured = handler!.measure!({
      doc: afterDoc,
      content: node!.content!,
      fallback: node!.fallbackRepresentation!,
      surface: 'sticky-leaflet',
    });
    expect(measured?.width).toBeGreaterThanOrEqual(200);
    expect(measured?.height).toBeGreaterThanOrEqual(120);

    const exportedSvgActive = renderStandaloneSvg(afterDoc, {
      [saved.assetId]: cachedAsset!.bytes,
    });
    expect(exportedSvgActive).toContain('exp-mermaid-diagram');
    expect(exportedSvgActive).toContain('data:image/svg+xml;base64,');

    // 3. Деградация при отключённом плагине: FallbackRepresentation сохраняет картинку в SVG-экспорте
    setPluginEnabled(MERMAID_PLUGIN_ID, false);
    expect(findContentHandlerFor(node!.content!)).toBeUndefined();
    const exportedSvgFallback = renderStandaloneSvg(afterDoc, {
      [saved.assetId]: cachedAsset!.bytes,
    });
    expect(exportedSvgFallback).toContain('fallback-asset-rep');
    expect(exportedSvgFallback).toContain('data:image/svg+xml;base64,');

    // 4. Вынос на холст из Markdown-блока при смонтированном overlay-хосте плагина
    setPluginEnabled(MERMAID_PLUGIN_ID, true);
    const mdViewer = findFileViewerFor({
      id: 'att-md-2',
      assetId: 'asset-md-2',
      name: 'spec.md',
      mimeType: 'text/markdown',
      byteSize: 100,
    });
    const overlay = mermaidDiagramsPlugin.canvasOverlays![0]!;

    await act(async () => {
      root.render(
        <div>
          {overlay.renderHudOverlay!({
            doc: editor.store.state.doc,
            editor,
            isDark: true,
          })}
          {mdViewer!.renderMarkdownNote?.('```mermaid\nflowchart LR\nA[Старт] --> B[Финиш]\n```', {
            isDark: true,
          })}
        </div>,
      );
    });
    await flushMicrotasks();

    const extractBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="mermaid-extract-to-canvas"]',
    );
    expect(extractBtn).not.toBeNull();

    const nodesBefore = Object.keys(editor.store.state.doc.nodes).length;
    await act(async () => {
      extractBtn!.click();
    });
    await flushMicrotasks(10);

    const nodesAfter = Object.values(editor.store.state.doc.nodes);
    expect(nodesAfter.length).toBe(nodesBefore + 1);
    const extractedNode = nodesAfter.find(
      (n) =>
        n.id !== saved.nodeId &&
        n.content?.type === MERMAID_CONTENT_TYPE &&
        String(n.content.data.code).includes('A[Старт] --> B[Финиш]'),
    );
    expect(extractedNode).toBeDefined();
  });

  it('экспортирует иерархию карты в синтаксис Mermaid mindmap через ExporterContribution', () => {
    const doc = createEmptyMapDocument('Стратегия продукта');
    const rootId = doc.rootIds[0]!;
    const rootNode = doc.nodes[rootId]!;
    rootNode.text = 'TrexWallet';

    const b1 = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Управление ликвидностью',
      x: 220,
      y: -40,
    });
    const b1a = createChildNode({
      doc,
      parentId: b1.id,
      kind: 'organic',
      text: 'Виртуальный Ask (Mint)',
      x: 420,
      y: -60,
    });
    doc.nodes[b1.id] = b1;
    doc.nodes[b1a.id] = b1a;
    rootNode.childrenIds.push(b1.id);
    b1.childrenIds.push(b1a.id);

    const exporter = getRegisteredExporters().find((e) => e.id === 'mermaid-mindmap');
    expect(exporter).toBeDefined();
    expect(exporter?.fileExtension).toBe('mmd');

    const output = exportDocumentToMermaidMindmap(doc);
    expect(output).toContain('mindmap\n');
    expect(output).toContain('  root(("TrexWallet"))');
    expect(output).toContain('    b2("Управление ликвидностью")');
    expect(output).toContain('      n2_3["Виртуальный Ask (Mint)"]');

    setPluginEnabled(MERMAID_PLUGIN_ID, false);
    expect(getRegisteredExporters().some((e) => e.id === 'mermaid-mindmap')).toBe(false);
  });

  it('валидирует реальным парсером mermaid@11 диаграмму из скриншота и результат mindmap-экспорта', async () => {
    const mermaidMod = await import('mermaid');
    const mermaid = mermaidMod.default;
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });

    const seqParsed = await mermaid.parse(TREXWALLET_SEQUENCE_CODE);
    expect(seqParsed).toBeTruthy();

    const flowParsed = await mermaid.parse(TREXWALLET_FLOWCHART_CODE);
    expect(flowParsed).toBeTruthy();

    const doc = createEmptyMapDocument('TrexWallet');
    const rootId = doc.rootIds[0]!;
    const rootNode = doc.nodes[rootId]!;
    const child = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Управление ликвидностью (Mint)',
      x: 240,
      y: 0,
    });
    doc.nodes[child.id] = child;
    rootNode.childrenIds.push(child.id);

    const mindmapCode = exportDocumentToMermaidMindmap(doc);
    const mmParsed = await mermaid.parse(mindmapCode);
    expect(mmParsed).toBeTruthy();
  });

  it('масштабирует раскрытую диаграмму в Lightbox пропорционально на максимум доступного пространства', () => {
    // Высокая блок-схема (flowchart TD) в широком экране 1400x800 -> вписывается по высоте
    const tallScale = computeProportionalFitScale({
      contentWidth: 640,
      contentHeight: 840,
      viewportWidth: 1400,
      viewportHeight: 800,
      padding: 40,
    });
    expect(Math.round(840 * tallScale)).toBe(760);
    expect(Math.round(640 * tallScale)).toBeLessThanOrEqual(1360);

    // Широкая sequence-диаграмма -> вписывается по ширине
    const wideScale = computeProportionalFitScale({
      contentWidth: 1800,
      contentHeight: 400,
      viewportWidth: 1400,
      viewportHeight: 800,
      padding: 40,
    });
    expect(Math.round(1800 * wideScale)).toBe(1360);
    expect(Math.round(400 * wideScale)).toBeLessThanOrEqual(760);

    // Компактная диаграмма -> увеличивается пропорционально до заполнения области
    const compactScale = computeProportionalFitScale({
      contentWidth: 320,
      contentHeight: 200,
      viewportWidth: 1400,
      viewportHeight: 800,
      padding: 40,
    });
    expect(compactScale).toBeCloseTo(3.8, 1);
  });
});
