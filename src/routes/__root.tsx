import type { QueryClient } from '@tanstack/react-query';
import { Link, Outlet, createRootRouteWithContext } from '@tanstack/react-router';
import React from 'react';
import { useResolvedUiDark } from '../core/store/appSettingsStore';

export interface RouterContext {
  queryClient: QueryClient;
}

export const rootRoute = createRootRouteWithContext<RouterContext>()({
  validateSearch: ({ view }: Record<string, unknown>): { view?: 'sky' | 'library' } =>
    view === 'sky' || view === 'library' ? { view } : { view: undefined },
  component: RootComponent,
  notFoundComponent: () => (
    <main style={{ padding: '2rem' }}>
      <h1>404</h1>
      <Link to="/">MindMapix →</Link>
    </main>
  ),
});

function RootComponent(): React.ReactElement {
  useResolvedUiDark();
  return <Outlet />;
}
