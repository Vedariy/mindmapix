// SPDX-License-Identifier: MIT
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { DashboardViewProps } from '../../components/dashboard/DashboardView';
import { router } from '../../router';

vi.mock('../../components/dashboard/DashboardView', () => ({
  DashboardView: ({ surface, onSurfaceChange }: DashboardViewProps) => (
    <button onClick={() => onSurfaceChange?.('library')}>{surface}</button>
  ),
}));

it('restores the dashboard surface from history and preserves the fragment', async () => {
  const history = createMemoryHistory({ initialEntries: ['/?view=sky#shared=test'] });
  router.update({ ...router.options, history });
  const container = document.createElement('div');
  const root = createRoot(container);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('scrollTo', vi.fn());
  try {
    await act(async () => { root.render(<RouterProvider router={router} />); });
    expect(container.textContent).toBe('sky');
    await act(async () => { container.querySelector('button')!.click(); });
    expect(history.location.href).toBe('/?view=library#shared=test');
    expect(container.textContent).toBe('library');
    await act(async () => { history.back(); });
    expect(container.textContent).toBe('sky');
    await act(async () => { history.forward(); });
    expect(container.textContent).toBe('library');
    await act(async () => { history.push('/?view=unknown'); });
    expect(container.textContent).toBe('home');
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('reads hand-written map URLs with numeric flags and node IDs', () => {
  const history = createMemoryHistory({
    initialEntries: ['/map/example?view=sky&overview=1&focus=42&guide=1&horizon=1'],
  });
  const location = router.parseLocation(history.location);
  expect(router.matchRoutes(location).at(-1)?.search).toMatchObject({
    view: 'sky', overview: '1', focus: '42', guide: '1', horizon: '1',
  });
});
