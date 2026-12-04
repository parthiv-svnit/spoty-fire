'use client';

import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '@/store/playerStore';
import { initSync, createSession, joinByPin, leaveSession, serverNow, commandPeer, setLocalPause, setPeerPermissions } from '@/lib/syncClient';

/**
 * React access to the party-sync connection. Safe to call from any number of
 * components — the socket and its handlers are a module-level singleton.
 */
export function useSocket() {
  useEffect(() => {
    initSync();
  }, []);

  const { isConnected, sync } = usePlayerStore(useShallow((s) => ({ isConnected: s.socketConnected, sync: s.sync })));

  return { isConnected, sync, clockOffset: sync.clockOffset, createSession, joinByPin, leaveSession, serverNow, commandPeer, setLocalPause, setPeerPermissions };
}
