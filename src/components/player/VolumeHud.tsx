'use client';

import { useSyncExternalStore } from 'react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { usePlayerStore } from '@/store/playerStore';
import { subscribeVolumeHud, volumeHudStamp } from '@/lib/hud';

/** Volume scale shown briefly when the volume changes from the keyboard. */
export function VolumeHud() {
  const stamp = useSyncExternalStore(subscribeVolumeHud, volumeHudStamp, () => 0);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.isMuted);
  if (!stamp) return null;
  const level = muted ? 0 : volume;
  const Icon = level === 0 ? VolumeX : level < 50 ? Volume1 : Volume2;
  return (
    // Re-keyed on every change so the fade-out restarts.
    <div key={stamp} className="vol-hud" role="status" aria-live="polite">
      <Icon size={20} />
      <div className="vol-hud-track" aria-hidden="true">
        <i style={{ width: `${level}%` }} />
      </div>
      <span className="vol-hud-num">{muted ? 'Muted' : level}</span>
    </div>
  );
}
