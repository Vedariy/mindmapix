// SPDX-License-Identifier: Apache-2.0

import { StickyNote } from 'lucide-react';
import React from 'react';
import type { MindMapixPlugin } from '../../core/plugins/types';
import {
  type OrganicClusterContour,
  computeAnchorTetherSvgPath,
  computeOrganicClusterContour,
} from './organicContour';
import {
  canDemoteBranchesToStickyLeaflets,
  createFreeCanvasNode,
  createStickyLeaflet,
  crystallizeStickyLeafletsToBranch,
  deleteStickyLeaflets,
  demoteLeafBranchesToStickyLeaflets,
  findNearestClusterAdjacentSpot,
  getActiveSelectedStickyNoteIds,
  inferStickyToneFromBranchColor,
  moveOrCloneStickyLeaflets,
  setStickyClusterTitle,
  setStickyLeafletTone,
  spawnAdjacentClusterLeaflet,
  toggleStickyQuickDropMode,
  updateStickyLeafletContent,
  updateStickyLeafletText,
} from './stickyActions';
import {
  DEFAULT_CLUSTER_GAP_THRESHOLD,
  DROP_TARGET_CAPTURE_RADIUS,
  type FreeCanvasItemVariant,
  STICKY_CLUSTERS_NAMESPACE,
  type ComputedStickyCluster,
  type ResolvedLeaflet,
  type ResolvedStickyScene,
  type StickyClustersDocData,
  type StickyLeaflet,
  type StickyTone,
  findDropTargetMapNodeId,
  findNearestMapNodeId,
  getStickyDocData,
  getStickyLeafletContent,
  getStickyLeafletPlainText,
  getStickyLeafletSummary,
  isFreeCanvasNode,
  reconcileStickyClustersInDraft,
  rectGapBetweenLeaflets,
  resolveLeafletRawWorldPoint,
  resolveStickyScene,
} from './stickyModel';
import {
  selectStickyNote,
  stickyUiStore,
} from './stickyUiStore';
import {
  StickyClustersUnderlay,
  StickyHudOverlay,
  StickyLeafletsOverlay,
  buildStickyStandaloneSvgLayer,
} from './ui/StickyCanvasLayers';
import {
  StickyToolbarControl,
  type VisibleCanvasViewportHint,
  getStickyCreationMenuItems,
  pickSmartStickyDropSpot,
  resolveStickyDockContextShelf,
} from './ui/StickyToolbarControl';

export {
  DEFAULT_CLUSTER_GAP_THRESHOLD,
  DROP_TARGET_CAPTURE_RADIUS,
  STICKY_CLUSTERS_NAMESPACE,
  canDemoteBranchesToStickyLeaflets,
  computeAnchorTetherSvgPath,
  computeOrganicClusterContour,
  createFreeCanvasNode,
  createStickyLeaflet,
  crystallizeStickyLeafletsToBranch,
  deleteStickyLeaflets,
  demoteLeafBranchesToStickyLeaflets,
  findDropTargetMapNodeId,
  findNearestClusterAdjacentSpot,
  findNearestMapNodeId,
  getActiveSelectedStickyNoteIds,
  getStickyDocData,
  getStickyLeafletContent,
  getStickyLeafletPlainText,
  getStickyLeafletSummary,
  inferStickyToneFromBranchColor,
  isFreeCanvasNode,
  moveOrCloneStickyLeaflets,
  pickSmartStickyDropSpot,
  reconcileStickyClustersInDraft,
  rectGapBetweenLeaflets,
  resolveLeafletRawWorldPoint,
  resolveStickyScene,
  setStickyClusterTitle,
  setStickyLeafletTone,
  spawnAdjacentClusterLeaflet,
  toggleStickyQuickDropMode,
  updateStickyLeafletContent,
  updateStickyLeafletText,
  type ComputedStickyCluster,
  type FreeCanvasItemVariant,
  type OrganicClusterContour,
  type ResolvedLeaflet,
  type ResolvedStickyScene,
  type StickyClustersDocData,
  type StickyLeaflet,
  type StickyTone,
  type VisibleCanvasViewportHint,
};

export const stickyClustersPlugin: MindMapixPlugin = {
  id: 'sticky-clusters',
  name: 'Sticky Leaflets & Organic Clusters',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Свободные короткие заметки-листки с автоматическим объединением в органические кластеры по дистанции, координатной привязкой к ближайшей ветке, превращением в ветви карты перетаскиванием и Shift-клонированием.',
  enabledByDefault: true,
  toolbarControls: [
    {
      id: 'sticky-clusters-toolbar',
      placement: 'creation-dock',
      render: ({ doc, editor }) => React.createElement(StickyToolbarControl, { doc, editor }),
      getCreationMenuItems: (ctx) => getStickyCreationMenuItems(ctx),
      subscribeContextShelf: (listener) => stickyUiStore.subscribe(listener),
      resolveContextShelf: (ctx) => resolveStickyDockContextShelf(ctx),
    },
  ],
  canvasOverlays: [
    {
      id: 'sticky-clusters-canvas-layers',
      renderWorldUnderlay: ({ doc, editor, isDark, zoom, spacePressed }) =>
        React.createElement(StickyClustersUnderlay, {
          doc,
          editor,
          isDark,
          zoom,
          spacePressed,
        }),
      renderWorldOverlay: ({ doc, editor, isDark, zoom, spacePressed }) =>
        React.createElement(StickyLeafletsOverlay, {
          doc,
          editor,
          isDark,
          zoom,
          spacePressed,
        }),
      renderHudOverlay: ({ doc, editor, isDark }) =>
        React.createElement(StickyHudOverlay, { doc, editor, isDark }),
      onCanvasBackgroundDoubleClick: ({ doc, editor, worldPoint, event }) => {
        const meta = getStickyDocData(doc);
        // Двойной клик с Alt создаёт листок всегда; без Alt — при включённом режиме «Листки»
        if (!meta.quickDropMode && !event.altKey) {
          return false;
        }
        createStickyLeaflet(editor, { worldPos: worldPoint, startEdit: true });
        return true;
      },
      onCanvasBackgroundClearSelection: () => {
        selectStickyNote(null);
      },
      onCanvasPasteContent: ({ doc, editor, content, fallbackRepresentation, worldPoint }) => {
        const activeSticky = getActiveSelectedStickyNoteIds(
          doc,
          editor.store.state.selectedNodeId,
          editor.store.state.selectedNodeIds,
        );
        const adjacentSpot = activeSticky
          ? findNearestClusterAdjacentSpot(
              doc,
              activeSticky.primaryNoteId,
              { content, fallbackRepresentation },
              activeSticky.selectedNoteIds,
            )
          : null;

        createStickyLeaflet(editor, {
          worldPos: adjacentSpot ? adjacentSpot.worldPos : worldPoint,
          colorTone: adjacentSpot?.colorTone,
          content,
          fallbackRepresentation,
          startEdit: false,
        });
        return true;
      },
      renderStandaloneSvgLayer: ({ doc, isDarkTheme }) =>
        buildStickyStandaloneSvgLayer(doc, isDarkTheme),
    },
  ],
  outlineFilters: [
    {
      id: 'sticky-clusters-outline-filter',
      getFilterChips: (doc) => {
        const data = getStickyDocData(doc);
        const notes = Object.values(data.notes);
        if (notes.length === 0) return [];
        const anchoredNodeIds = new Set(notes.map((n) => n.anchorNodeId));
        return [
          {
            id: 'sticky-anchored-nodes',
            label: `🗒 Листки (${notes.length})`,
            activeColor: '#ca8a04',
            matchesNode: (_d, node) => anchoredNodeIds.has(node.id),
          },
        ];
      },
    },
  ],
  quickActions: [
    {
      id: 'sticky-mode-toggle',
      label: 'Режим листков',
      category: 'Плагины и методологии',
      renderIcon: () => React.createElement(StickyNote, { size: 16, color: '#eab308' }),
      isActive: (doc) => Boolean(getStickyDocData(doc).quickDropMode),
      isApplicable: (doc) =>
        doc.settings.viewMode !== 'radial' && doc.settings.viewMode !== 'capture',
      run: ({ editor }) => {
        toggleStickyQuickDropMode(editor);
      },
    },
    {
      id: 'sticky-drop-leaflet',
      label: 'Бросить листок 🗒',
      category: 'Плагины и методологии',
      renderIcon: () => React.createElement(StickyNote, { size: 16, color: '#16a34a' }),
      isApplicable: (doc) =>
        doc.settings.viewMode !== 'radial' && doc.settings.viewMode !== 'capture',
      run: ({ doc, editor, selectedNodeIds }) => {
        const pos = pickSmartStickyDropSpot(doc, selectedNodeIds[0] ?? null);
        createStickyLeaflet(editor, { worldPos: pos, startEdit: true });
        editor.centerOnWorldPoint(pos);
      },
    },
  ],
  nodeGizmos: [
    {
      id: 'sticky-cluster-spawn-neighbor',
      label: '+ Заметка в кластер',
      priority: 30,
      preferredSlot: 'inner-upper',
      hitRadius: 14,
      isApplicable: ({ node, profile }) => profile === 'free-note' && !node.locked,
      resolveIntent: () => ({
        label: '🗒 + Заметка рядом',
        tooltip:
          'Добавить соседнюю заметку-листок в кластер\n• Клик — создать заметку рядом\n• Alt+Клик — превратить эту заметку в Центральную идею',
        interactionKind: 'click',
        preferredSlot: 'inner-upper',
        priority: 30,
        tone: 'amber',
        cursor: 'pointer',
        radius: 10.8,
        hitRadius: 14,
        pluginId: 'sticky-clusters',
        onExecute: (ctx, mods) => {
          ctx.closePopup();
          if (mods.altKey) {
            ctx.editor.promoteFreeNodeToCentralIdea(ctx.node.id);
          } else {
            spawnAdjacentClusterLeaflet(ctx.editor, ctx.node.id);
          }
        },
        renderGlyph: () =>
          React.createElement(
            'g',
            { pointerEvents: 'none' },
            React.createElement('path', {
              d: 'M -5.5 -5.5 H 2.2 L 5.5 -2.2 V 5.5 H -5.5 Z',
              fill: 'none',
              stroke: '#ffffff',
              strokeWidth: 1.65,
              strokeLinejoin: 'round',
            }),
            React.createElement('path', {
              d: 'M 2.1 -5.5 V -2.1 H 5.5',
              fill: 'none',
              stroke: '#ffffff',
              strokeWidth: 1.4,
              strokeLinejoin: 'round',
            }),
            React.createElement('path', {
              d: 'M -0.6 -0.2 V 3.4 M -2.4 1.6 H 1.2',
              fill: 'none',
              stroke: '#78350f',
              strokeWidth: 1.6,
              strokeLinecap: 'round',
            }),
          ),
      }),
    },
  ],
};
