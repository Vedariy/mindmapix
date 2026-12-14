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
  return (
    <DashboardView
      onOpenMap={(mapId, options) => {
        const open = () => navigate({
          to: '/map/$mapId',
          params: { mapId },
          search: {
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
