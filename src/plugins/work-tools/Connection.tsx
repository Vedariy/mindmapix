// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from '@tanstack/react-store';
import { getRegisteredIntegrations, pluginRegistryStore } from '../../core/plugins/registry';
import type { IntegrationContribution } from '../../core/plugins/types';

export function useCardConnections() {
  const state = useStore(pluginRegistryStore, (s) => s);
  return getRegisteredIntegrations(state);
}

// Unmount the credential form when a grant ends. Keep the local editor alive.
export function Availability({
  adapter,
  children,
  fallback,
}: {
  adapter: IntegrationContribution;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!adapter.unavailable) return;
    const render = () => refresh((n) => n + 1);
    let timer = 0;
    const schedule = () => {
      if (adapter.expiresAt === undefined || !Number.isFinite(adapter.expiresAt)) return;
      const remaining = adapter.expiresAt - Date.now();
      if (remaining <= 0) render();
      else timer = window.setTimeout(schedule, Math.min(remaining, 2_000_000_000));
    };
    schedule();
    window.addEventListener('storage', render);
    window.addEventListener('focus', render);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('storage', render);
      window.removeEventListener('focus', render);
    };
  }, [adapter]);
  const reason = adapter.unavailable?.();
  return reason ? (
    <>
      <p role="status" className="wt-note">
        {adapter.label} · {reason}
      </p>
      {fallback}
    </>
  ) : (
    <>{children}</>
  );
}
