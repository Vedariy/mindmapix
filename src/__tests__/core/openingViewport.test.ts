// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument } from '../../core/model/document';
import { createEditorStore, resolveVisibleCanvasLocalRect } from '../../core/store/editorStore';

describe('Восстановление камеры при открытии карты', () => {
  it('возвращает идею с правого края в центр свободного холста при сохранённом масштабе', () => {
    const doc = createEmptyMapDocument('Надо протестить Стрим');
    const root = doc.nodes[doc.rootIds[0]!]!;
    root.geometry.x = 200;
    root.geometry.y = -40;
    const safe = resolveVisibleCanvasLocalRect();
    doc.viewport = { x: safe.right - 300, y: safe.centerY + 60, zoom: 1.5 };
    const editor = createEditorStore(doc);
    editor.restoreOpeningViewport();
    const vp = editor.store.state.doc.viewport;
    expect(vp.zoom).toBe(1.5);
    expect(vp.x + root.geometry.x * vp.zoom).toBeCloseTo(safe.centerX);
    expect(vp.y + root.geometry.y * vp.zoom).toBeCloseTo(safe.centerY);
    expect(editor.store.state.revision).toBe(0);
  });

  it('оставляет видимую идею на выбранном пользователем месте', () => {
    const doc = createEmptyMapDocument('Моя карта');
    const safe = resolveVisibleCanvasLocalRect();
    const root = doc.nodes[doc.rootIds[0]!]!;
    const saved = { x: safe.centerX - 70 - root.geometry.x, y: safe.centerY + 30 - root.geometry.y, zoom: 1 };
    doc.viewport = saved;
    const editor = createEditorStore(doc);
    editor.restoreOpeningViewport();
    expect(editor.store.state.doc.viewport).toEqual(saved);
  });
});
