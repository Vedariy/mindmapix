// SPDX-License-Identifier: Apache-2.0

import { PencilRuler } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PluginEditorContext, MindMapixPlugin } from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import { TYPE, cardOf } from './model';
import './work.css';
import { sources } from './sources';
import { workGuides } from './workGuides';
import { projectionOf, selectedParts } from '../../core/model/projections';
import { Drawing } from './Assembly';

const Workbench = lazy(() => import('./Workbench'));
const event = 'mindmapix:work-tools';
function open(editor: EditorController, id?: string) {
  window.dispatchEvent(new CustomEvent(event, { detail: { editor, id } }));
}
function Host(ctx: PluginEditorContext) {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const show = (e: Event) => {
      const { editor, id } = (e as CustomEvent).detail;
      if (editor !== ctx.editor) return;
      const s = ctx.editor.store.state;
      const selected = s.selectedNodeIds.length
        ? s.selectedNodeIds
        : s.selectedNodeId
          ? [s.selectedNodeId]
          : s.doc.rootIds.slice(0, 1);
      setIds(id ? [id] : [...selected]);
    };
    const key = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.code === 'KeyW' && !ids.length) {
        e.preventDefault();
        open(ctx.editor);
      }
    };
    window.addEventListener(event, show);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener(event, show);
      window.removeEventListener('keydown', key);
    };
  }, [ctx.editor, ids.length]);
  if (!ids.length || !ctx.doc.nodes[ids[0]]) return null;
  return createPortal(
    <Suspense fallback={<div className="wt-loading">Открываем инструменты…</div>}>
      <Workbench key={ids.join()} ctx={ctx} ids={ids} close={() => setIds([])} />
    </Suspense>,
    document.body,
  );
}
export const workToolsPlugin: MindMapixPlugin = {
  ...workGuides,
  integrations: sources,
  id: 'work-tools',
  name: 'Рабочие инструменты',
  version: '1.0.0',
  license: 'Apache-2.0',
  enabledByDefault: true,
  description: 'Эскизы Excalidraw, чеклисты, макеты Figma и обмен с внешними инструментами.',
  toolbarControls: [
    {
      id: 'work-tools.dock',
      placement: 'creation-dock',
      render: ({ editor }) => (
        <button
          className="icon-btn fast-toolbar-btn"
          aria-label="Инструменты"
          title="Инструменты · эскиз, макет, чеклист (Alt+Shift+W)"
          onClick={() => open(editor)}
        >
          <PencilRuler size={17} />
        </button>
      ),
    },
  ],
  canvasOverlays: [
    { id: 'work-tools.hud', renderHudOverlay: (ctx) => <Host key={ctx.doc.id} {...ctx} /> },
  ],
  inspectorSections: [
    {
      id: 'work-tools.context',
      nodeTab: 'thinking',
      renderNodeSection: ({ editor, node }) => (
        <button className="wt-entry" onClick={() => open(editor)}>
          <PencilRuler size={15} /> {cardOf(node) ? 'Открыть карточку' : 'Инструменты'}
        </button>
      ),
      renderNodePopupStrip: ({ editor, onClosePopup }) => (
        <button
          className="icon-btn"
          title="Инструменты"
          onClick={() => {
            onClosePopup();
            open(editor);
          }}
        >
          <PencilRuler size={16} />
        </button>
      ),
    },
  ],
  contentHandlers: [
    {
      id: 'work-tools.card',
      contentTypes: [TYPE, 'plugin:composition'],
      measure: ({ content }) => ({
        width: 218,
        height:
          content.type === 'plugin:composition' ||
          ('assetIds' in content && content.assetIds?.length)
            ? 150
            : 88,
      }),
      renderWorldSvg: ({ doc, ownerId, editor, width, height, textColor, accentColor }) => {
        const w = cardOf(doc.nodes[ownerId], doc);
        const state = projectionOf(doc.nodes[ownerId]);
        if (state?.original.provider === 'Figma') {
          const parts = selectedParts(doc, state);
          if (parts.some((a) => a.bounds?.width && a.bounds.height))
            return (
              <g
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  open(editor, ownerId);
                }}
              >
                <Drawing parts={parts} width={width - 10} height={height - 20} />
                <text fontSize={11} textAnchor="middle" y={height / 2 - 3} fill={textColor}>
                  Локальная сборка
                </text>
              </g>
            );
        }
        if (w?.kind !== 'checklist') return null;
        return (
          <g
            transform={`translate(${-width / 2 + 12} ${-height / 2 + 19})`}
            onDoubleClick={(e) => {
              e.stopPropagation();
              open(editor, ownerId);
            }}
          >
            <text fontSize={13} fill={textColor} fontWeight={650}>
              {w.title.slice(0, 20)}
            </text>
            <text x={width - 24} textAnchor="end" fontSize={12} fill={accentColor}>
              {w.items.filter((i) => i.done).length}/{w.items.length}
            </text>
            {w.items.slice(0, 3).map((i, j) => (
              <text
                key={i.id}
                y={20 + 18 * j}
                fontSize={12}
                fill={textColor}
                opacity={i.done ? 0.6 : 1}
              >
                {i.done ? '☑ ' : '☐ '}
                {i.title.slice(0, 25)}
              </text>
            ))}
          </g>
        );
      },
    },
  ],
};
