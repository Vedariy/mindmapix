import { QueryClient } from '@tanstack/react-query';
import { createRouter } from '@tanstack/react-router';
import { rootRoute } from './routes/__root';
import { indexRoute } from './routes/index';
import { mapEditorRoute } from './routes/map.$mapId';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

const routeTree = rootRoute.addChildren([indexRoute, mapEditorRoute]);

const rawBaseUrl = import.meta.env.BASE_URL || '/';
const normalizedBasepath =
  rawBaseUrl.length > 1 && rawBaseUrl.endsWith('/') ? rawBaseUrl.slice(0, -1) : rawBaseUrl;

export const router = createRouter({
  routeTree,
  basepath: normalizedBasepath,
  context: {
    queryClient,
  },
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
