import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { RadialMapView } from '../../components/views/RadialMapView';
import { createEditorStore } from '../../core/store/editorStore';
import {
  createAqalThinkingMapBundle,
  createAqalThinkingMapDocument,
} from '../../core/templates/aqalThinkingMap';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { decodeOmxArchive, encodeOmxArchive } from '../../io/omx/omxCodec';

describe('AQAL 2.0 Integral Thinking Map Template & Methodology Files', () => {
  it('строит 4 квадранта в канонической геометрии Уилбера, 5 мостов, MultiMap-навигатор и прикрепляет все 64 .md-файла', () => {
    const { document: doc, assetBlobs } = createAqalThinkingMapBundle();

    expect(doc.rootIds).toHaveLength(2);
    const [mainRootId, navRootId] = doc.rootIds;
    const mainRoot = doc.nodes[mainRootId!]!;
    const navRoot = doc.nodes[navRootId!]!;

    // Порядок [UR, LR, LL, UL] для совпадения с 360° Radial Map от 12 часов по часовой стрелке
    expect(mainRoot.childrenIds).toHaveLength(4);
    const [urId, lrId, llId, ulId] = mainRoot.childrenIds;
    const ur = doc.nodes[urId!]!;
    const lr = doc.nodes[lrId!]!;
    const ll = doc.nodes[llId!]!;
    const ul = doc.nodes[ulId!]!;

    expect(ur.text).toContain('UR');
    expect(lr.text).toContain('LR');
    expect(ll.text).toContain('LL');
    expect(ul.text).toContain('UL');

    // Пространственная 2x2 геометрия в Organic View
    expect(ur.geometry.x).toBeGreaterThan(mainRoot.geometry.x);
    expect(ur.geometry.y).toBeLessThan(mainRoot.geometry.y);

    expect(lr.geometry.x).toBeGreaterThan(mainRoot.geometry.x);
    expect(lr.geometry.y).toBeGreaterThan(mainRoot.geometry.y);

    expect(ll.geometry.x).toBeLessThan(mainRoot.geometry.x);
    expect(ll.geometry.y).toBeGreaterThan(mainRoot.geometry.y);

    expect(ul.geometry.x).toBeLessThan(mainRoot.geometry.x);
    expect(ul.geometry.y).toBeLessThan(mainRoot.geometry.y);

    // Все узлы имеют содержательные заметки
    const allNodes = Object.values(doc.nodes);
    expect(allNodes.length).toBeGreaterThanOrEqual(80);
    for (const node of allNodes) {
      expect(node.attachments.notesHtml?.trim().length ?? 0).toBeGreaterThan(10);
    }

    // Все 64 файла (63 практикума + README.md) загружены в assetBlobs и не пусты
    const assetIds = Object.keys(doc.assets);
    expect(assetIds.length).toBe(64);
    expect(Object.keys(assetBlobs).length).toBe(64);

    for (const assetId of assetIds) {
      const meta = doc.assets[assetId]!;
      const blob = assetBlobs[assetId]!;
      expect(blob).toBeDefined();
      expect(blob.byteLength).toBe(meta.byteSize);
      expect(blob.byteLength).toBeGreaterThan(1500);
    }

    // Все 59 листовых методик 4 квадрантов имеют прикреплённый .md-файл с описанием и практикой
    for (const qId of [urId!, lrId!, llId!, ulId!]) {
      const qNode = doc.nodes[qId]!;
      for (const levelId of qNode.childrenIds) {
        const levelNode = doc.nodes[levelId]!;
        for (const leafId of levelNode.childrenIds) {
          const leafNode = doc.nodes[leafId]!;
          expect(leafNode.attachments.attachedFiles?.length).toBe(1);
          const attached = leafNode.attachments.attachedFiles![0]!;
          expect(attached.name.endsWith('.md')).toBe(true);
          expect(assetBlobs[attached.assetId]).toBeDefined();
        }
      }
    }

    // Проверяем наличие ключевых методик (включая Event Storming и его .md-файл)
    const eventStormingNode = allNodes.find((n) => n.text === 'Event Storming (Брандолини)')!;
    expect(eventStormingNode).toBeDefined();
    expect(eventStormingNode.attachments.attachedFiles?.[0]?.name).toBe('03-event-storming.md');
    const esText = new TextDecoder().decode(
      assetBlobs[eventStormingNode.attachments.attachedFiles![0]!.assetId],
    );
    expect(esText).toContain('Пошаговая практика применения');
    expect(esText).toContain('Hot Spot');

    // 5 перекрёстных мостов между квадрантами валидны
    expect(doc.relationships).toHaveLength(5);
    for (const rel of doc.relationships ?? []) {
      expect(doc.nodes[rel.sourceNodeId]).toBeDefined();
      expect(doc.nodes[rel.targetNodeId]).toBeDefined();
      expect(rel.label?.length).toBeGreaterThan(3);
    }

    // Навигатор (2-й центр) расположен строго ниже основной карты
    expect(navRoot.geometry.y).toBeGreaterThan(lr.geometry.y);
    expect(navRoot.childrenIds).toHaveLength(3);
  });

  it('корректно проходит .omx round-trip со всеми 64 прикреплёнными .md-файлами и SVG-экспорт', () => {
    const { document: doc, assetBlobs } = createAqalThinkingMapBundle();
    const bytes = encodeOmxArchive(doc, assetBlobs);
    const decoded = decodeOmxArchive(bytes, true);

    expect(decoded.document.meta.title).toBe(doc.meta.title);
    expect(Object.keys(decoded.document.nodes).length).toBe(Object.keys(doc.nodes).length);
    expect(Object.keys(decoded.assetBlobs).length).toBe(64);
    expect(decoded.document.relationships?.length).toBe(5);

    const svg = renderStandaloneSvg(decoded.document, decoded.assetBlobs);
    expect(svg).toContain('<svg');
    expect(svg).toContain('Event Storming');
    expect(svg).toContain('AQAL 2.0');
  });

  it('рендерится без ошибок в Organic MindMapCanvas и RadialMapView 360°', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    const doc = createAqalThinkingMapDocument();
    const editor = createEditorStore(doc);

    await act(async () => {
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });
    expect(container.querySelectorAll('.relationship-edge').length).toBe(5);

    await act(async () => {
      root.render(<RadialMapView editor={editor} />);
    });
    expect(container.querySelectorAll('.radial-sector').length).toBeGreaterThan(50);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
