// SPDX-License-Identifier: MIT

import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerBuiltinPlugins } from './plugins';
import { queryClient, router } from './router';
import './styles/app.css';

// Composition Root: регистрируем плагины (Apache-2.0) в ядре (MIT) при старте приложения
registerBuiltinPlugins();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
);
