import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportDocumentToOpml } from '../../io/exporters/opmlExporter';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { importImxArchive } from '../../io/imx/imxImporter';
import { decodeOmxArchive, encodeOmxArchive } from '../../io/omx/omxCodec';

const FIXTURES_DIR = resolve(__dirname, '../../../fixtures/imx');
const PRIVATE_CORPUS_DIR = resolve(__dirname, '../../../fixtures/private-imx');

interface ExpectedCorpusStats {
  fileName: string;
  version: string;
  centralCount: number;
  organicCount: number;
  boxCount: number;
}

const CORPUS_EXPECTATIONS: ExpectedCorpusStats[] = [
  {
    fileName: 'Product_Launch_v11.imx',
    version: '11.0.0',
    centralCount: 1,
    organicCount: 17,
    boxCount: 4,
  },
  {
    fileName: 'System_Architecture_MultiMap_v10.imx',
    version: '10.0.0',
    centralCount: 2,
    organicCount: 24,
    boxCount: 6,
  },
  {
    fileName: 'Research_Notes_v7.imx',
    version: '7.0.0',
    centralCount: 1,
    organicCount: 13,
    boxCount: 3,
  },
];

describe('IMX Reference Corpus Importer (v7 / v10 / v11)', () => {
  it.each(CORPUS_EXPECTATIONS)(
    'корректно импортирует $fileName ($version) со всеми узлами и связями',
    ({ fileName, version, centralCount, organicCount, boxCount }) => {
      const bytes = new Uint8Array(readFileSync(resolve(FIXTURES_DIR, fileName)));
      const bundle = importImxArchive(bytes, fileName);
      const { document: doc } = bundle;

      expect(doc.meta.sourceImxVersion).toBe(version);
      expect(doc.rootIds.length).toBe(centralCount);

      const allNodes = Object.values(doc.nodes);
      expect(allNodes.filter((n) => n.kind === 'central').length).toBe(centralCount);
      expect(allNodes.filter((n) => n.kind === 'organic').length).toBe(organicCount);
      expect(allNodes.filter((n) => n.kind === 'box').length).toBe(boxCount);

      // Координаты нормализованы вокруг (0, 0), никаких 2.5e7 и NaN
      for (const node of allNodes) {
        expect(Number.isFinite(node.geometry.x)).toBe(true);
        expect(Number.isFinite(node.geometry.y)).toBe(true);
        expect(Math.abs(node.geometry.x)).toBeLessThan(20000);
        expect(Math.abs(node.geometry.y)).toBeLessThan(20000);
      }

      // Экспорт в SVG и OPML проходит без ошибок на любой карте корпуса
      const svg = renderStandaloneSvg(doc, bundle.assetBlobs);
      expect(svg).toContain('<svg');
      expect(svg).toContain('</svg>');

      const opml = exportDocumentToOpml(doc);
      expect(opml).toContain('<opml version="2.0">');
    },
  );

  it('извлекает MultiMaps, кастомные контрольные точки Безье, 5 картинок на ветках, обложку центра и ссылки WEB/FILE в System_Architecture_MultiMap_v10.imx', () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(FIXTURES_DIR, 'System_Architecture_MultiMap_v10.imx')),
    );
    const bundle = importImxArchive(bytes, 'System_Architecture_MultiMap_v10.imx');
    const { document: doc } = bundle;

    const withCustomCurve = Object.values(doc.nodes).filter((n) =>
      Boolean(n.geometry.controlPoints),
    );
    expect(withCustomCurve.length).toBeGreaterThanOrEqual(2);

    const allLinks = Object.values(doc.nodes).flatMap((n) => n.attachments.links);
    expect(allLinks.length).toBeGreaterThanOrEqual(6);
    expect(allLinks.some((l) => l.kind === 'WEB')).toBe(true);
    expect(allLinks.some((l) => l.kind === 'FILE')).toBe(true);

    const root = doc.nodes[doc.rootIds[0]!]!;
    expect(root.attachments.centralImageAssetId).toBeDefined();
    expect(bundle.assetBlobs[root.attachments.centralImageAssetId!]).toBeDefined();

    const branchImages = Object.values(doc.nodes).flatMap((n) => n.attachments.branchImages);
    expect(branchImages.length).toBe(5);
    for (const img of branchImages) {
      expect(doc.assets[img.assetId]?.mimeType).toMatch(/^image\//);
    }

    // Полный round-trip через .omx архив вместе с бинарными ассетами
    const omxBytes = encodeOmxArchive(doc, bundle.assetBlobs);
    const decoded = decodeOmxArchive(omxBytes);
    expect(Object.keys(decoded.document.nodes).length).toBe(Object.keys(doc.nodes).length);
    expect(Object.keys(decoded.assetBlobs).length).toBe(Object.keys(bundle.assetBlobs).length);
  });

  it('сохраняет свёрнутое поддерево, HTMLLabel, HTML-заметки, controlPointsVisible="true" и игнорирует скрытый <sketch> в Research_Notes_v7.imx', () => {
    const bytes = new Uint8Array(readFileSync(resolve(FIXTURES_DIR, 'Research_Notes_v7.imx')));
    const { document: doc } = importImxArchive(bytes, 'Research_Notes_v7.imx');

    expect(doc.settings.controlPointsVisible).toBe(true);

    const collapsedNodes = Object.values(doc.nodes).filter((n) => n.collapsed);
    expect(collapsedNodes.length).toBe(1);
    expect(collapsedNodes[0]!.childrenIds.length).toBe(3);

    const nodesWithNotes = Object.values(doc.nodes).filter((n) => Boolean(n.attachments.notesHtml));
    expect(nodesWithNotes.length).toBe(6);

    const htmlLabelNode = Object.values(doc.nodes).find(
      (n) => n.text === 'HTMLLabel Legacy Node',
    );
    expect(htmlLabelNode).toBeDefined();

    // Скрытый <sketch visible="0"> на центральной идее не должен превращаться в видимую обложку
    const root = doc.nodes[doc.rootIds[0]!]!;
    expect(root.attachments.centralImageAssetId).toBeUndefined();
  });

  it('извлекает pinned-узлы и метаданные задач (.imx Task) в Product_Launch_v11.imx', () => {
    const bytes = new Uint8Array(readFileSync(resolve(FIXTURES_DIR, 'Product_Launch_v11.imx')));
    const { document: doc } = importImxArchive(bytes, 'Product_Launch_v11.imx');

    const pinnedNodes = Object.values(doc.nodes).filter((n) => n.pinned);
    expect(pinnedNodes.length).toBe(1);

    const taskNode = Object.values(doc.nodes).find((n) => Boolean(n.attachments.legacyTask));
    expect(taskNode?.attachments.legacyTask?.completion).toBe(100);
  });

  // Опциональная локальная проверка приватных архивов в gitignored папке fixtures/private-imx/ (в CI пропускается)
  const localPrivateFiles = existsSync(PRIVATE_CORPUS_DIR)
    ? readdirSync(PRIVATE_CORPUS_DIR).filter((f) => f.toLowerCase().endsWith('.imx'))
    : [];

  it.skipIf(localPrivateFiles.length === 0)(
    'локально валидирует дополнительные непубличные .imx архивы из gitignored папки',
    () => {
      for (const fname of localPrivateFiles) {
        const bytes = new Uint8Array(readFileSync(resolve(PRIVATE_CORPUS_DIR, fname)));
        const { document: doc } = importImxArchive(bytes, fname);
        expect(doc.rootIds.length).toBeGreaterThanOrEqual(1);
        expect(Object.keys(doc.nodes).length).toBeGreaterThan(2);
      }
    },
  );
});
