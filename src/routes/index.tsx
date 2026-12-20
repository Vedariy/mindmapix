import { createRoute, useNavigate } from '@tanstack/react-router';
import React from 'react';
import { DashboardView } from '../components/dashboard/DashboardView';
import { enterPortalMap } from '../components/dashboard/portalTransition';
import { rootRoute } from './__root';

export const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: IndexRoutePage,
});

function IndexRoutePage(): React.ReactElement {
  const navigate = useNavigate();
  const { view } = indexRoute.useSearch();
  return (
    <DashboardView
      surface={view ?? 'home'}
      onSurfaceChange={(surface) => {
        if (surface === (view ?? 'home')) return;
        void navigate({
          to: '/',
          search: previous => ({ ...previous, view: surface === 'home' ? undefined : surface }),
          hash: true,
        });
      }}
      onOpenMap={(mapId, options) => {
        const open = () => navigate({
          to: '/map/$mapId',
          params: { mapId },
          search: {
            view,
            ...(options?.showWholeMap ? { overview: '1' } : {}),
            ...(options?.openRootGuideInSplit ? { guide: '1' } : {}),
            ...(options?.openHorizonOnEntry ? { horizon: '1' } : {}),
            ...(options?.focusNodeId ? { focus: options.focusNodeId } : {}),
          },
        });
        if (options?.fromUniverse) void enterPortalMap(open, mapId);
        else if (options?.fromPortal) void enterPortalMap(open);
        else void open();
      }}
    />
  );
}
