'use client';

import { useSyncExternalStore } from 'react';
import { usePlayerStore } from '@/store/playerStore';
import { useUserStore } from '@/store/userStore';
import { useLibraryStore } from '@/store/libraryStore';

const stores = [usePlayerStore, useUserStore, useLibraryStore];

function subscribe(onChange: () => void) {
  const offs = stores.map((s) => s.persist.onFinishHydration(onChange));
  return () => offs.forEach((off) => off());
}

const getSnapshot = () => stores.every((s) => s.persist.hasHydrated());
const getServerSnapshot = () => false;

/** True once persisted client state (queue, likes, signed-in user) has been loaded. */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
