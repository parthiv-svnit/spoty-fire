'use client';

import { useSyncExternalStore } from 'react';

const noop = () => () => {};

/** window.location.origin on the client, '' during server rendering. */
export function useOrigin(): string {
  return useSyncExternalStore(noop, () => window.location.origin, () => '');
}

/** Current hour on the client (re-read on every render), null on the server. */
export function useClientHour(): number | null {
  return useSyncExternalStore(noop, () => new Date().getHours(), () => null);
}
