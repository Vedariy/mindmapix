import { describe, expect, it } from 'vitest';
import { decodeOmxArchive, encodeOmxArchive } from '../../io/omx/omxCodec';
import { projectionOf, projectionNodes, project, differences } from '../../core/model/projections';
import { workGuides } from '../../plugins/work-tools/workGuides';
import { cardOf } from '../../plugins/work-tools/model';
import { sampleIssue } from '../../plugins/work-tools/sampleIssue';
import { resolveEffectiveMapTitle } from '../../core/model/document';
import { templatesInCategory } from '../../components/guides/guideCategories';

describe('offline integration routes', () => {
  const routes = workGuides.templates;
  function example(id: string) {
    return routes.find((t) => t.id === 'guide-integration-' + id)!.createBundle().document;
  }

  it('features the introductory route only in its category and keeps registry order intact', () => {
    const intro = { ...routes[0], id: 'intro', featuredInCategory: true };
    const all = [...routes, intro];
    expect(templatesInCategory(all, 'integrations')[0]).toBe(intro);
    expect(templatesInCategory(all, 'all')[0]).toBe(routes[0]);
    expect(templatesInCategory(all, 'learning')).toEqual([]);
  });

  it('keeps the walkthrough and field guide inside independent editable OMX copies', () => {
    expect(new Set(routes.map((t) => t.id)).size).toBe(routes.length);
    for (const route of routes) {
      expect(route.category).toBe('integrations');
      expect(route.autoOpenRootAttachmentInSplit).toBe(true);
      const { document, assetBlobs } = route.createBundle();
      const second = route.createBundle().document;
      expect(document.id).not.toBe(second.id);
      const copy = decodeOmxArchive(encodeOmxArchive(document, assetBlobs));
      const doc = copy.document;
      expect(resolveEffectiveMapTitle(doc)).toBe(route.label);
      const root = doc.nodes[doc.rootIds[0]];
      expect(root.childrenIds.length).toBeGreaterThanOrEqual(3);
      for (const edge of doc.relationships ?? []) {
        expect(doc.nodes[edge.sourceNodeId]).toBeDefined();
        expect(doc.nodes[edge.targetNodeId]).toBeDefined();
      }
      const attachments = root.attachments.attachedFiles!;
      const texts = attachments.map((f) => new TextDecoder().decode(copy.assetBlobs[f.assetId]));
      expect(texts[0]).toEqual(route.guideMarkdown);
      expect(texts[0]).toContain('3. ');
      expect(texts[0]).toContain('Ваше решение');
      expect(texts[1]).toEqual(workGuides.guideBooks[0].markdown);
      expect(texts[1]).toContain(route.label);
    }
  });

  it('preserves the linked checklist and the frame and sensor projections', () => {
    const doc = example('checklist');
    const list = Object.values(doc.nodes)
      .map((n) => cardOf(n, doc))
      .find((c) => c?.kind === 'checklist');
    expect(list?.items).toHaveLength(3);
    for (const item of list!.items) expect(doc.nodes[item.source!]).toBeDefined();
    const projections = Object.values(example('figma').nodes)
      .map((n) => projectionOf(n))
      .filter(Boolean);
    expect(projections.some((p) => p!.original.kind === 'composition')).toBe(true);
    expect(projections.filter((p) => p!.original.kind === 'series')).toHaveLength(2);
  });

  it('keeps a closed sample separate from live issues and requires a choice on local edits', () => {
    const doc = example('github');
    const initial = sampleIssue('open');
    expect(initial.provider).not.toBe('GitHub');
    expect(initial.url).toBeUndefined();
    const id = project(doc, doc.rootIds[0], initial);
    const state = projectionOf(doc.nodes[id])!;
    const nodes = projectionNodes(doc, state);
    nodes.get('Описание')!.text = 'Своё условие';
    const next = sampleIssue('closed');
    expect(next.identity).toBe(initial.identity);
    expect(differences(doc, state, next).conflicts).toHaveLength(1);
    expect(nodes.get('Состояние')!.text).toContain('open');
  });
});
