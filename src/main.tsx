// SPDX-License-Identifier: MIT
import { startCopies } from './io/storage/libraryCopies';

import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { initAppUpdateMonitor } from './io/appUpdate';
import { ensureInitialLanguageLoaded, getLanguage } from './core/model/interfaceLanguage';
import { registerBuiltinPlugins } from './plugins';
import { Incoming } from './plugins/work-tools/Incoming';
import { queryClient, router } from './router';
import './styles/app.css';

// Composition Root: регистрируем плагины (Apache-2.0) в ядре (MIT) при старте приложения
registerBuiltinPlugins();
if (!new URLSearchParams(location.search).has('shore')) void startCopies();

const ShoreLab =
  import.meta.env.DEV && new URLSearchParams(location.search).has('shore')
    ? React.lazy(() => import('./components/dashboard/ShoreLab'))
    : null;

function mountApp(): void {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      {ShoreLab ? (
        <React.Suspense fallback={null}>
          <ShoreLab />
        </React.Suspense>
      ) : (
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
          <Incoming />
        </QueryClientProvider>
      )}
    </React.StrictMode>,
  );

  initAppUpdateMonitor();
}

if (getLanguage() !== 'ru') {
  void ensureInitialLanguageLoaded().finally(mountApp);
} else {
  mountApp();
}
