'use client';

/**
 * Tiny on-screen feedback for keyboard shortcuts (no toasts):
 *  - a volume scale (Shift+↑/↓, M)
 *  - a "jumped to" flash on the progress bar (←/→)
 */

type Listener = () => void;

// ── Volume scale ────────────────────────────────────────────────────────────
let volumeAt = 0;
const volumeListeners = new Set<Listener>();

export function flashVolume() {
  volumeAt = Date.now();
  volumeListeners.forEach((l) => l());
}
export function subscribeVolumeHud(l: Listener) {
  volumeListeners.add(l);
  return () => volumeListeners.delete(l);
}
/** Changes whenever the scale should (re)appear; 0 = never shown. */
export const volumeHudStamp = () => volumeAt;

// ── Seek flash ──────────────────────────────────────────────────────────────
export interface SeekFlash {
  time: number;
  delta: number;
}
const seekListeners = new Set<(f: SeekFlash) => void>();

export function flashSeek(time: number, delta: number) {
  seekListeners.forEach((l) => l({ time, delta }));
}
export function onSeekFlash(l: (f: SeekFlash) => void) {
  seekListeners.add(l);
  return () => {
    seekListeners.delete(l);
  };
}
