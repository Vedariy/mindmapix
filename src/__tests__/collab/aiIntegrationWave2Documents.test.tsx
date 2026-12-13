// SPDX-License-Identifier: MIT

import { strToU8, zipSync, zlibSync } from 'fflate';
import React, { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilePreviewSplitPane } from '../../components/viewer/FilePreviewSplitPane';
import { createChildNode, createEmptyMapDocument } from '../../core/model/document';
import type { AttachedFile, MapDocument } from '../../core/model/types';
import { registerPlugin, unregisterPlugin } from '../../core/plugins/registry';
import type {
  CoThinkingBeaconRequest,
  CoThinkingDialogueRequest,
  MindMapixPlugin,
} from '../../core/plugins/types';
import { resetAppSettings, updateAppSettings } from '../../core/store/appSettingsStore';
import {
  clearDocumentTextCacheForMap,
  getActiveSplitDocumentForMap,
  getCachedDocumentExcerptsForMap,
} from '../../core/store/documentTextCache';
import { createEditorStore } from '../../core/store/editorStore';
import { extractDocumentPlainText } from '../../io/documents/documentTextExtractor';
import { registerAssetInMemoryCache } from '../../io/storage/mapRepository';
import { mediaContentPlugin } from '../../plugins/media-content';
import {
  CollabSessionManager,
  clearContextualDialogueThread,
  closeContextualDialogue,
  openContextualDialogue,
  p2pCollabPlugin,
} from '../../plugins/p2p-collab';
import { ContextualDialogueDrawer } from '../../plugins/p2p-collab/ui/ContextualDialogueDrawer';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEST_WAVE2_AI_PLUGIN_ID = 'test-wave2-doc-scout';

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function buildSyntheticDocxBytes(paragraphs: string[]): Uint8Array {
  const bodyXml = paragraphs
    .map(
      (p) =>
        `<w:p><w:r><w:t>${p
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')}</w:t></w:r></w:p>`,
    )
    .join('');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyXml}</w:body>
</w:document>`;
  return zipSync({
    'word/document.xml': strToU8(documentXml),
  });
}

function buildSyntheticFlatePdfBytes(contentStreamOps: string): Uint8Array {
  const compressed = zlibSync(strToU8(contentStreamOps));
  const prefix = strToU8(
    `%PDF-1.4\n1 0 obj\n<< /Length ${compressed.byteLength} /Filter /FlateDecode >>\nstream\n`,
  );
  const suffix = strToU8('\nendstream\nendobj\n%%EOF\n');
  const out = new Uint8Array(prefix.byteLength + compressed.byteLength + suffix.byteLength);
  out.set(prefix, 0);
  out.set(compressed, prefix.byteLength);
  out.set(suffix, prefix.byteLength + compressed.byteLength);
  return out;
}

function buildSyntheticScannedImagePdfBytes(): Uint8Array {
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const prefix = strToU8(
    `%PDF-1.4\n1 0 obj\n<< /Subtype /Image /Filter /DCTDecode /Length ${fakeJpeg.byteLength} >>\nstream\n`,
  );
  const suffix = strToU8('\nendstream\nendobj\n%%EOF\n');
  const out = new Uint8Array(prefix.byteLength + fakeJpeg.byteLength + suffix.byteLength);
  out.set(prefix, 0);
  out.set(fakeJpeg, prefix.byteLength);
  out.set(suffix, prefix.byteLength + fakeJpeg.byteLength);
  return out;
}

describe('Wave 2 AI Integration: Split-Screen Documents (.md / .docx / .pdf / .txt) <-> Live Graph', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    resetAppSettings();
    closeContextualDialogue();
    registerPlugin(mediaContentPlugin);
    registerPlugin(p2pCollabPlugin);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    unregisterPlugin(TEST_WAVE2_AI_PLUGIN_ID);
    unregisterPlugin(p2pCollabPlugin.id);
    unregisterPlugin(mediaContentPlugin.id);
    closeContextualDialogue();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('извлекает чистый текст в RAM из .md, .docx и Flate-сжатого .pdf и отличает скан-PDF без текстового слоя', () => {
    const mdBytes = strToU8('# Полевой синтез\n\nТезис 1: нулевой след на холсте в покое.');
    const mdRes = extractDocumentPlainText('notes.md', 'text/markdown', mdBytes);
    expect(mdRes.format).toBe('markdown');
    expect(mdRes.hasTextLayer).toBe(true);
    expect(mdRes.plainText).toContain('Полевой синтез');
    expect(mdRes.plainText).toContain('нулевой след на холсте');

    const docxBytes = buildSyntheticDocxBytes([
      'Протокол архитектурного совета & R&D',
      'Решение: извлекать текст строго на клиенте без отправки бинарников.',
    ]);
    const docxRes = extractDocumentPlainText(
      'council.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      docxBytes,
    );
    expect(docxRes.format).toBe('docx');
    expect(docxRes.hasTextLayer).toBe(true);
    expect(docxRes.plainText).toContain('Протокол архитектурного совета & R&D');
    expect(docxRes.plainText).toContain(
      'Решение: извлекать текст строго на клиенте без отправки бинарников.',
    );

    const pdfBytes = buildSyntheticFlatePdfBytes(
      'BT /F1 12 Tf (Thesis Alpha: Spatial Co-Thinking) Tj [( & ) -120 (Zero COGS)] TJ ET',
    );
    const pdfRes = extractDocumentPlainText('paper.pdf', 'application/pdf', pdfBytes);
    expect(pdfRes.format).toBe('pdf');
    expect(pdfRes.hasTextLayer).toBe(true);
    expect(pdfRes.plainText).toContain('Thesis Alpha: Spatial Co-Thinking');
    expect(pdfRes.plainText).toContain('Zero COGS');

    const scanPdfBytes = buildSyntheticScannedImagePdfBytes();
    const scanRes = extractDocumentPlainText('scan.pdf', 'application/pdf', scanPdfBytes);
    expect(scanRes.format).toBe('pdf');
    expect(scanRes.hasTextLayer).toBe(false);
    expect(scanRes.plainText).toBe('');
  });

  it('поднимает выделенную цитату из Split-Screen в Эфирный побег с sourceAnchor офлайн за 0 токенов и сохраняет якорь при прививке', async () => {
    const doc = createEmptyMapDocument('Исследование источников');
    const rootId = doc.rootIds[0]!;
    const branch = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Обзор литературы',
      x: 240,
      y: 0,
    });
    const attachedMd: AttachedFile = {
      id: 'att-md-1',
      assetId: 'asset-md-1',
      name: 'field-notes.md',
      mimeType: 'text/markdown',
      byteSize: 128,
    };
    branch.attachments.attachedFiles = [attachedMd];
    doc.nodes[branch.id] = branch;
    doc.nodes[rootId]!.childrenIds.push(branch.id);

    registerAssetInMemoryCache(
      doc.id,
      attachedMd.assetId,
      strToU8('# Полевые заметки\n\nКлючевая гипотеза полевого синтеза: ветвь помнит первоисточник.'),
      attachedMd.mimeType,
    );

    const editor = createEditorStore(doc);
    const manager = new CollabSessionManager({ mapId: doc.id, editor });

    await act(async () => {
      root.render(
        <FilePreviewSplitPane
          docId={doc.id}
          request={{ files: [attachedMd], activeIndex: 0 }}
          isDark={false}
          widthPercent={45}
          onSelectIndex={() => {}}
          onClose={() => {}}
          editor={editor}
        />,
      );
    });

    // Без настроенных AI-провайдеров и без выделенной цитаты AI-полоска занимает 0 px
    expect(container.querySelector('[data-testid="split-doc-ai-bar"]')).toBeNull();
    expect(container.querySelector('[data-testid="split-doc-assistant-strip"]')).toBeNull();

    // Текстовый слой документа закэширован в RAM
    expect(getActiveSplitDocumentForMap(doc.id)?.fileName).toBe('field-notes.md');
    expect(getCachedDocumentExcerptsForMap(doc.id)[attachedMd.assetId]).toContain(
      'Ключевая гипотеза полевого синтеза',
    );

    // Имитируем выделение фрагмента мышью внутри тела ридера (.fp-body)
    const fpBody = container.querySelector('.fp-body') as HTMLDivElement;
    expect(fpBody).not.toBeNull();
    const fakeTextNode = document.createTextNode(
      'Ключевая гипотеза полевого синтеза: ветвь помнит первоисточник.',
    );
    fpBody.appendChild(fakeTextNode);

    const getSelectionSpy = vi.spyOn(window, 'getSelection').mockReturnValue({
      rangeCount: 1,
      anchorNode: fakeTextNode,
      toString: () => 'Ключевая гипотеза полевого синтеза: ветвь помнит первоисточник.',
    } as unknown as Selection);

    await act(async () => {
      fpBody.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    getSelectionSpy.mockRestore();

    // Появилась полоска выделенной цитаты с кнопкой «Цитату в побег» (0 токенов)
    const plantBtn = container.querySelector(
      '[data-testid="split-doc-quote-to-seed-btn"]',
    ) as HTMLButtonElement;
    expect(plantBtn).not.toBeNull();

    await act(async () => {
      plantBtn.click();
    });

    const proposals = manager.store.state.proposals;
    expect(proposals).toHaveLength(1);
    expect(proposals[0]!.morphology).toBe('soil-seed');
    expect(proposals[0]!.anchorNodeId).toBe(branch.id);
    expect(proposals[0]!.sourceAnchor).toEqual({
      assetId: 'asset-md-1',
      fileName: 'field-notes.md',
      ownerNodeId: branch.id,
      quoteExcerpt: 'Ключевая гипотеза полевого синтеза: ветвь помнит первоисточник.',
    });

    // Прививаем побег на холст и убеждаемся, что sourceAnchor сохранён в pluginData узла
    const graftRes = editor.graftFieldProposal(proposals[0]!, { mode: 'default' });
    expect(graftRes).not.toBeNull();
    const graftedNode = editor.store.state.doc.nodes[graftRes!.graftedEntityId]!;
    expect(graftedNode.pluginData?.sourceAnchor).toEqual({
      assetId: 'asset-md-1',
      fileName: 'field-notes.md',
      ownerNodeId: branch.id,
      quoteExcerpt: 'Ключевая гипотеза полевого синтеза: ветвь помнит первоисточник.',
    });

    clearDocumentTextCacheForMap(doc.id);
  });

  it('выполняет AI-сценарии Split-Screen («В побеги», «Сверить ветвь», «Выжать тезис», «В подкарту» и живой бейдж документа в «✦ Диалог у ветви»)', async () => {
    const capturedBeacons: CoThinkingBeaconRequest[] = [];
    const capturedDialogues: CoThinkingDialogueRequest[] = [];

    const mockDocAiPlugin: MindMapixPlugin = {
      id: TEST_WAVE2_AI_PLUGIN_ID,
      name: 'Test Wave 2 Document Co-Thinker',
      version: '0.1.0',
      license: 'MIT',
      description: 'Тестовый сомыслитель по документам',
      coThinkingAgents: [
        {
          id: 'wave2-doc-agent',
          label: 'Скаут источников (Тест)',
          locality: 'loopback',
          supportedArchetypes: ['source-scout', 'synthesizer', 'optic-holder'],
          isConfigured: () => true,
          invokeOnField: async (req) => {
            capturedBeacons.push(req);
            const anchorId = req.focusNodeIds[0] ?? req.doc.rootIds[0]!;
            if (req.intent === 'document-submap') {
              return [
                {
                  id: 'pro-minted-subbranch-1',
                  morphology: 'branch-sprout',
                  authorId: 'ai:wave2-doc-agent',
                  authorName: 'Скаут источников',
                  authorKind: 'agent',
                  agentArchetype: 'source-scout',
                  anchorNodeId: anchorId,
                  sourceNodeIds: [anchorId],
                  title: 'Глава 1: Архитектура поля',
                  rationale: 'Извлечено из DOCX',
                  childSeeds: ['Тезис 1.1: Нулевой след', 'Тезис 1.2: Сквозной якорь'],
                  sourceAnchor: {
                    assetId: req.activeDocument?.assetId ?? 'unknown',
                    fileName: req.activeDocument?.fileName ?? 'unknown',
                    ownerNodeId: anchorId,
                  },
                  createdAt: new Date().toISOString(),
                },
              ];
            }
            return [
              {
                id: `prop-${req.intent ?? 'default'}-${capturedBeacons.length}`,
                morphology: req.intent === 'document-verify' ? 'soil-seed' : 'branch-sprout',
                authorId: 'ai:wave2-doc-agent',
                authorName: 'Скаут источников',
                authorKind: 'agent',
                agentArchetype: 'source-scout',
                anchorNodeId: anchorId,
                sourceNodeIds: [anchorId],
                title: `Тезис (${req.intent})`,
                rationale: `Опора на ${req.activeDocument?.fileName ?? 'карту'}`,
                sourceAnchor: req.activeDocument
                  ? {
                      assetId: req.activeDocument.assetId,
                      fileName: req.activeDocument.fileName,
                      ownerNodeId: anchorId,
                      quoteExcerpt: req.activeDocument.selectedQuote,
                    }
                  : undefined,
                createdAt: new Date().toISOString(),
              },
            ];
          },
          converseOnField: async (req) => {
            capturedDialogues.push(req);
            return {
              replyText: `Сверил ветвь с «${req.activeDocument?.fileName ?? 'нет файла'}».`,
              referencedNodeIds: req.focusNodeIds,
              crystallizedProposals: [],
            };
          },
        },
      ],
    };
    registerPlugin(mockDocAiPlugin);
    updateAppSettings({ aiContextualChatEnabled: true });

    const doc = createEmptyMapDocument('Системная архитектура');
    const rootId = doc.rootIds[0]!;
    const specFile: AttachedFile = {
      id: 'att-docx-1',
      assetId: 'asset-docx-1',
      name: 'architecture-spec.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      byteSize: 512,
    };
    doc.nodes[rootId]!.attachments.attachedFiles = [specFile];

    registerAssetInMemoryCache(
      doc.id,
      specFile.assetId,
      buildSyntheticDocxBytes([
        'Раздел 1. Пространственный синтез без визуального шума.',
        'Раздел 2. Клиентский парсинг DOCX и PDF через fflate в RAM.',
      ]),
      specFile.mimeType,
    );

    const editor = createEditorStore(doc);
    // Регистрируем сессию поля для editor
    new CollabSessionManager({ mapId: doc.id, editor });
    let createdSubmap: MapDocument | null = null;

    const TestSplitAndDrawerHarness = () => {
      const liveDoc = React.useSyncExternalStore(
        (cb) => editor.store.subscribe(cb),
        () => editor.store.state.doc,
      );
      return (
        <div>
          <FilePreviewSplitPane
            docId={doc.id}
            request={{ files: [specFile], activeIndex: 0 }}
            isDark={false}
            widthPercent={45}
            onSelectIndex={() => {}}
            onClose={() => {}}
            editor={editor}
            onCreateLinkedSubmap={({ ownerNodeId, submapDoc }) => {
              createdSubmap = submapDoc;
              editor.linkNodeToSubmap(ownerNodeId, submapDoc.id, submapDoc.meta.title);
            }}
          />
          <ContextualDialogueDrawer doc={liveDoc} editor={editor} isDark={false} />
        </div>
      );
    };

    await act(async () => {
      root.render(<TestSplitAndDrawerHarness />);
    });

    // 1. «🌿 В побеги» (document-extract)
    const extractBtn = container.querySelector(
      '[data-testid="split-doc-extract-ghosts-btn"]',
    ) as HTMLButtonElement;
    expect(extractBtn).not.toBeNull();
    expect(extractBtn.disabled).toBe(false);

    await act(async () => {
      extractBtn.click();
    });
    expect(capturedBeacons).toHaveLength(1);
    expect(capturedBeacons[0]!.intent).toBe('document-extract');
    expect(capturedBeacons[0]!.activeDocument?.fileName).toBe('architecture-spec.docx');
    expect(capturedBeacons[0]!.activeDocument?.textExcerpt).toContain(
      'Раздел 2. Клиентский парсинг DOCX и PDF через fflate в RAM.',
    );

    // 2. «🔍 Сверить ветвь» (document-verify)
    const verifyBtn = container.querySelector(
      '[data-testid="split-doc-verify-branch-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      verifyBtn.click();
    });
    expect(capturedBeacons).toHaveLength(2);
    expect(capturedBeacons[1]!.intent).toBe('document-verify');

    // 3. Ручной ввод фрагмента -> «✦ Выжать тезис» (quote-crystallize)
    const manualToggle = container.querySelector(
      '[data-testid="split-doc-manual-quote-toggle"]',
    ) as HTMLButtonElement;
    await act(async () => {
      manualToggle.click();
    });
    const manualInput = container.querySelector(
      '[data-testid="split-doc-manual-quote-input"]',
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(manualInput, 'Клиентский парсинг DOCX и PDF через fflate в RAM.');
      manualInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    const crystallizeBtn = container.querySelector(
      '[data-testid="split-doc-quote-crystallize-btn"]',
    ) as HTMLButtonElement;
    expect(crystallizeBtn).not.toBeNull();
    await act(async () => {
      crystallizeBtn.click();
    });
    expect(capturedBeacons).toHaveLength(3);
    expect(capturedBeacons[2]!.intent).toBe('quote-crystallize');
    expect(capturedBeacons[2]!.activeDocument?.selectedQuote).toBe(
      'Клиентский парсинг DOCX и PDF через fflate в RAM.',
    );

    // 4. «🗺 В подкарту» (document-submap) -> связывает узел с новой структурированной подкартой и сохраняет ID побега
    const submapBtn = container.querySelector(
      '[data-testid="split-doc-create-submap-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      submapBtn.click();
    });
    expect(capturedBeacons).toHaveLength(4);
    expect(capturedBeacons[3]!.intent).toBe('document-submap');
    expect(createdSubmap).not.toBeNull();
    expect(createdSubmap!.meta.title).toBe('architecture-spec');
    expect(createdSubmap!.meta.parentMapId).toBe(doc.id);
    expect(createdSubmap!.meta.rootOrigins?.[0]?.sourceMapId).toBe(doc.id);
    expect(createdSubmap!.nodes['pro-minted-subbranch-1']).toBeDefined();
    expect(createdSubmap!.nodes['pro-minted-subbranch-1']!.childrenIds).toHaveLength(2);
    expect(editor.store.state.doc.nodes[rootId]!.attachments.linkedMapId).toBe(createdSubmap!.id);

    // 5. «✦ Диалог у ветви» показывает живой бейдж открытого документа и передаёт activeDocument в converseField
    await act(async () => {
      openContextualDialogue({ mapId: doc.id, focusNodeIds: [rootId] });
    });
    const docBadge = container.querySelector('[data-testid="dialogue-active-doc-badge"]');
    expect(docBadge).not.toBeNull();
    expect(docBadge!.textContent).toContain('architecture-spec.docx');

    const chatInput = container.querySelector(
      '[data-testid="dialogue-input"]',
    ) as HTMLTextAreaElement;
    await act(async () => {
      setInputValue(chatInput, 'Есть ли расхождения между ветвью и документом?');
    });
    const sendBtn = container.querySelector(
      '[data-testid="dialogue-send-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      sendBtn.click();
    });

    expect(capturedDialogues).toHaveLength(1);
    expect(capturedDialogues[0]!.activeDocument?.fileName).toBe('architecture-spec.docx');
    expect(capturedDialogues[0]!.activeDocument?.textExcerpt).toContain('Пространственный синтез');

    // 6. При включении 🔒 Air-Gapped на карте кэш документа в RAM мгновенно очищается, а AI-полоска исчезает
    await act(async () => {
      editor.updateSettings({ aiAccessPolicy: 'air-gapped' });
    });
    expect(getActiveSplitDocumentForMap(doc.id)).toBeNull();
    expect(getCachedDocumentExcerptsForMap(doc.id)).toEqual({});
    expect(container.querySelector('[data-testid="split-doc-ai-bar"]')).toBeNull();

    clearContextualDialogueThread(doc.id);
    clearDocumentTextCacheForMap(doc.id);
  });
});
