'use client';

import { useRef } from 'react';
import { useInView } from '@/hooks/useInView';
import { useViews, viewsLabel } from '@/lib/music/views';
import type { Track } from '@/lib/music/types';

/**
 * "1.2B plays" for a track. Uses YouTube Music's own label when the listing had one,
 * otherwise loads the counter once the row scrolls into view (batched with its neighbours).
 */
export function TrackViews({ track, prefix = '', className }: { track: Track; prefix?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const visible = useInView(ref);
  const n = useViews(track.videoId, visible && !track.plays);
  const label = track.plays ?? viewsLabel(n, track.kind);
  return (
    <span ref={ref} className={className} data-loaded={Boolean(label)}>
      {label ? `${prefix}${label}` : null}
    </span>
  );
}
