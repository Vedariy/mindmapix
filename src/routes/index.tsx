import { createRoute, useNavigate } from '@tanstack/react-router';
import React from 'react';
import { DashboardView } from '../components/dashboard/DashboardView';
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
        void navigate({
          to: '/map/$mapId',
          params: { mapId },
          search: options?.openRootGuideInSplit ? { guide: '1' } : {},
        });
      }}
    />
  );
}
