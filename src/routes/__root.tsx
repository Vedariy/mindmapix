import type { QueryClient } from '@tanstack/react-query';
import { Outlet, createRootRouteWithContext } from '@tanstack/react-router';
import React from 'react';
import { useResolvedUiDark } from '../core/store/appSettingsStore';

export interface RouterContext {
  queryClient: QueryClient;
}

export const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: RootComponent,
});

function RootComponent(): React.ReactElement {
  useResolvedUiDark();
  return <Outlet />;
}
