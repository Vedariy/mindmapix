// SPDX-License-Identifier: MIT

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeInspector } from '../../components/inspector/NodeInspector';
import { EditorToolbars } from '../../components/toolbar/EditorToolbars';
import { createEmptyMapDocument } from '../../core/model/document';
import {
  buildMapBreadcrumbs,
  groupSubmapCandidatesByWorkspace,
  resolvePortalOriginCrumb,
} from '../../core/model/submap';
import type { MapSummary, Workspace } from '../../core/model/types';
import { createEditorStore } from '../../core/store/editorStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACES: Workspace[] = [
  {
    id: 'ws-alpha',
    name: 'Продукт Alpha',
    color: '#38bdf8',
    icon: '✦',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'ws-beta',
    name: 'Инфраструктура Beta',
    color: '#10b981',
    icon: '★',
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  },
  {
    id: 'ws-empty',
    name: 'Пустая звезда',
    color: '#f59e0b',
    icon: '○',
    createdAt: '2026-01-03T00:00:00Z',
    updatedAt: '2026-01-03T00:00:00Z',
  },
];

const MAPS: MapSummary[] = [
  {
    id: 'map-a1',
    title: 'Стратегия Alpha',
    workspaceId: 'ws-alpha',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    nodeCount: 12,
    rootCount: 1,
  },
  {
    id: 'map-a2',
    title: 'Дорожная карта Alpha',
    workspaceId: 'ws-alpha',
    parentMapId: 'map-a1',
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
    nodeCount: 8,
    rootCount: 1,
  },
  {
    id: 'map-b1',
    title: 'Кластер TrexWallet',
    workspaceId: 'ws-beta',
    createdAt: '2026-01-03T00:00:00Z',
    updatedAt: '2026-01-03T00:00:00Z',
    nodeCount: 20,
    rootCount: 1,
  },
];

describe('Межзвёздные порталы подкарт (Cross-Star Sub-maps)', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('группирует доступные подкарты по звёздам (текущая первая, пустые исключены, текущая карта скрыта)', () => {
    const groups = groupSubmapCandidatesByWorkspace({
      maps: MAPS,
      currentMapId: 'map-a1',
      currentWorkspaceId: 'ws-alpha',
      workspaces: WORKSPACES,
    });

    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      workspaceId: 'ws-alpha',
      workspaceName: 'Продукт Alpha',
      isCurrentWorkspace: true,
    });
    expect(groups[0]!.maps.map((m) => m.id)).toEqual(['map-a2']);

    expect(groups[1]).toMatchObject({
      workspaceId: 'ws-beta',
      workspaceName: 'Инфраструктура Beta',
      isCurrentWorkspace: false,
    });
    expect(groups[1]!.maps.map((m) => m.id)).toEqual(['map-b1']);
  });

  it('вычисляет возвратную хлебную крошку портала и не дублирует обычные parent-breadcrumbs', () => {
    // 1. Переход из map-a1 (ws-alpha) в map-b1 (ws-beta) -> крошка возврата с указанием исходной звезды
    const crossOrigin = resolvePortalOriginCrumb({
      currentMapId: 'map-b1',
      currentWorkspaceId: 'ws-beta',
      fromMapId: 'map-a1',
      fromNodeId: 'node-portal-1',
      maps: MAPS,
      workspaces: WORKSPACES,
      breadcrumbs: buildMapBreadcrumbs('map-b1', MAPS),
    });
    expect(crossOrigin).toEqual({
      mapId: 'map-a1',
      mapTitle: 'Стратегия Alpha',
      nodeId: 'node-portal-1',
      workspaceId: 'ws-alpha',
      workspaceName: 'Продукт Alpha',
      workspaceColor: '#38bdf8',
      isCrossWorkspace: true,
    });

    // 2. Если map-a1 уже является родителем (parentMapId) для map-a2 -> дубля нет (null)
    const duplicate = resolvePortalOriginCrumb({
      currentMapId: 'map-a2',
      currentWorkspaceId: 'ws-alpha',
      fromMapId: 'map-a1',
      fromNodeId: 'node-1',
      maps: MAPS,
      workspaces: WORKSPACES,
      breadcrumbs: buildMapBreadcrumbs('map-a2', MAPS),
    });
    expect(duplicate).toBeNull();
  });

  it('в NodeInspector группирует список выбора по звёздам и показывает бейдж чужой звезды на привязанной подкарте', async () => {
    const doc = createEmptyMapDocument('Стратегия Alpha');
    doc.id = 'map-a1';
    doc.meta.workspaceId = 'ws-alpha';
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    editor.selectNode(rootId);

    const onOpenLinkedMap = vi.fn();

    await act(async () => {
      root.render(
        <NodeInspector
          editor={editor}
          activeTab="content"
          onTabChange={() => {}}
          onClose={() => {}}
          availableMaps={MAPS}
          workspaces={WORKSPACES}
          onOpenLinkedMap={onOpenLinkedMap}
          onExtractSubmap={() => {}}
        />,
      );
    });

    const select = container.querySelector<HTMLSelectElement>('[data-testid="inspector-submap-select"]');
    expect(select).not.toBeNull();
    const optgroups = Array.from(select!.querySelectorAll('optgroup'));
    expect(optgroups).toHaveLength(2);
    expect(optgroups[0]!.label).toContain('Продукт Alpha');
    expect(optgroups[0]!.label).toContain('текущая звезда');
    expect(optgroups[1]!.label).toContain('Инфраструктура Beta');

    // Привязываем карту из другой звезды (map-b1)
    await act(async () => {
      editor.linkNodeToSubmap(rootId, 'map-b1', 'Кластер TrexWallet');
    });

    const card = container.querySelector('[data-testid="inspector-submap-card"]');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain('Кластер TrexWallet');
    expect(card!.textContent).not.toContain('🗺');
    const starBadge = container.querySelector('[data-testid="inspector-submap-star-badge"]');
    expect(starBadge).not.toBeNull();
    expect(starBadge!.textContent).toContain('Инфраструктура Beta');
  });

  it('в шапке EditorToolbars показывает кнопку возврата через межзвёздный портал и вызывает обработчик возврата', async () => {
    const doc = createEmptyMapDocument('Кластер TrexWallet');
    doc.id = 'map-b1';
    doc.meta.workspaceId = 'ws-beta';
    const editor = createEditorStore(doc);
    const onReturn = vi.fn();

    const portalOrigin = resolvePortalOriginCrumb({
      currentMapId: 'map-b1',
      currentWorkspaceId: 'ws-beta',
      fromMapId: 'map-a1',
      fromNodeId: 'node-portal-1',
      maps: MAPS,
      workspaces: WORKSPACES,
      breadcrumbs: buildMapBreadcrumbs('map-b1', MAPS),
    });

    await act(async () => {
      root.render(
        <EditorToolbars
          editor={editor}
          breadcrumbs={buildMapBreadcrumbs('map-b1', MAPS)}
          portalOrigin={portalOrigin}
          onReturnToPortalOrigin={onReturn}
          currentWorkspace={WORKSPACES[1]!}
          workspaceMaps={MAPS.filter((m) => m.workspaceId === 'ws-beta')}
          currentMapId="map-b1"
          inspectorOpen={false}
          outlineOpen={false}
          onToggleInspector={() => {}}
          onToggleOutline={() => {}}
          onStartPresentation={() => {}}
          onNavigateDashboard={() => {}}
          onCreateNewMap={() => {}}
          onOpenFileDialog={() => {}}
          onSaveOmx={() => {}}
          onExportSvg={() => {}}
          onExportPng={() => {}}
          onExportOpml={() => {}}
          onFitScreen={() => {}}
        />,
      );
    });

    const returnBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="portal-return-crumb"]',
    );
    expect(returnBtn).not.toBeNull();
    expect(returnBtn!.textContent).toContain('Продукт Alpha');
    expect(returnBtn!.textContent).toContain('Стратегия Alpha');

    await act(async () => {
      returnBtn!.click();
    });
    expect(onReturn).toHaveBeenCalledTimes(1);
  });
});
