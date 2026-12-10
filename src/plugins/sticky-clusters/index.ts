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
  createStickyLeaflet,
  crystallizeStickyLeafletsToBranch,
  deleteStickyLeaflets,
  demoteLeafBranchesToStickyLeaflets,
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
  reconcileStickyClustersInDraft,
  resolveLeafletRawWorldPoint,
  resolveStickyScene,
} from './stickyModel';
import {
  StickyClustersUnderlay,
  StickyHudOverlay,
  StickyLeafletsOverlay,
  buildStickyStandaloneSvgLayer,
} from './ui/StickyCanvasLayers';
import { StickyToolbarControl, pickSmartStickyDropSpot } from './ui/StickyToolbarControl';

export {
  DEFAULT_CLUSTER_GAP_THRESHOLD,
  DROP_TARGET_CAPTURE_RADIUS,
  STICKY_CLUSTERS_NAMESPACE,
  canDemoteBranchesToStickyLeaflets,
  computeAnchorTetherSvgPath,
  computeOrganicClusterContour,
  createStickyLeaflet,
  crystallizeStickyLeafletsToBranch,
  deleteStickyLeaflets,
  demoteLeafBranchesToStickyLeaflets,
  findDropTargetMapNodeId,
  findNearestMapNodeId,
  getStickyDocData,
  getStickyLeafletContent,
  getStickyLeafletPlainText,
  getStickyLeafletSummary,
  inferStickyToneFromBranchColor,
  moveOrCloneStickyLeaflets,
  pickSmartStickyDropSpot,
  reconcileStickyClustersInDraft,
  resolveLeafletRawWorldPoint,
  resolveStickyScene,
  setStickyClusterTitle,
  setStickyLeafletTone,
  spawnAdjacentClusterLeaflet,
  toggleStickyQuickDropMode,
  updateStickyLeafletContent,
  updateStickyLeafletText,
  type ComputedStickyCluster,
  type OrganicClusterContour,
  type ResolvedLeaflet,
  type ResolvedStickyScene,
  type StickyClustersDocData,
  type StickyLeaflet,
  type StickyTone,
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
      canConvertDetachedLeafToNote: ({ doc, nodeIds }) =>
        canDemoteBranchesToStickyLeaflets(doc, nodeIds),
      onConvertDetachedLeafToNote: ({ editor, items, inTransaction }) =>
        demoteLeafBranchesToStickyLeaflets(editor, { items, inTransaction }).length > 0,
      renderStandaloneSvgLayer: ({ doc, isDarkTheme, resolveAssetDataUrl }) =>
        buildStickyStandaloneSvgLayer(doc, isDarkTheme, resolveAssetDataUrl),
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
      run: ({ editor }) => {
        toggleStickyQuickDropMode(editor);
      },
    },
    {
      id: 'sticky-drop-leaflet',
      label: 'Бросить листок 🗒',
      category: 'Плагины и методологии',
      renderIcon: () => React.createElement(StickyNote, { size: 16, color: '#16a34a' }),
      run: ({ doc, editor, selectedNodeIds }) => {
        const pos = pickSmartStickyDropSpot(doc, selectedNodeIds[0] ?? null);
        createStickyLeaflet(editor, { worldPos: pos, startEdit: true });
      },
    },
  ],
};
