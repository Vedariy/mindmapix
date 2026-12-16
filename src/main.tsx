// SPDX-License-Identifier: MIT

import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerBuiltinPlugins } from './plugins';
import { Incoming } from './plugins/work-tools/Incoming';
import { queryClient, router } from './router';
import './styles/app.css';

// Composition Root: регистрируем плагины (Apache-2.0) в ядре (MIT) при старте приложения
registerBuiltinPlugins();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Incoming />
    </QueryClientProvider>
  </React.StrictMode>,
);

if (
  import.meta.env.PROD &&
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1')
) {
  window.addEventListener('load', () => {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`;
    void navigator.serviceWorker.register(swUrl, { scope: import.meta.env.BASE_URL }).catch(() => {
      // Service Worker недоступен в текущей среде (например, self-signed HTTPS)
    });
  });
}
