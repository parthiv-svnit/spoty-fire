'use client';

/**
 * View counts ("1.2B plays") for any song, batched: every row asks for its own id, and
 * requests made in the same tick are sent together (≤ 50 per call) and cached by React Query.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/apiClient';
import type { Track } from './types';

type Pending = { resolve: (n: number | null) => void; reject: (e: unknown) => void };
const waiting = new Map<string, Pending[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  const ids = [...waiting.keys()];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const handlers = chunk.map((id) => [id, waiting.get(id) ?? []] as const);
    chunk.forEach((id) => waiting.delete(id));
    api<{ views: Record<string, number | null> }>(`/api/music/views?ids=${chunk.join(',')}`)
      .then(({ views }) => {
        for (const [id, hs] of handlers) hs.forEach((h) => h.resolve(views[id] ?? null));
      })
      .catch((err) => {
        for (const [, hs] of handlers) hs.forEach((h) => h.reject(err));
      });
  }
}

function loadViews(videoId: string): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const list = waiting.get(videoId) ?? [];
    list.push({ resolve, reject });
    waiting.set(videoId, list);
    timer ??= setTimeout(flush, 40);
  });
}

export const viewsQuery = (videoId: string) => ({
  queryKey: ['views', videoId],
  queryFn: () => loadViews(videoId),
  staleTime: 6 * 60 * 60_000,
  gcTime: 12 * 60 * 60_000,
  retry: 1,
});

/** Raw view counter for a song (null while loading / unknown). */
export function useViews(videoId: string | null | undefined, enabled = true): number | null {
  const { data } = useQuery({ ...viewsQuery(videoId ?? ''), enabled: Boolean(videoId) && enabled });
  return data ?? null;
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** 1234567 → "1.2M" */
export function formatCount(n: number): string {
  return compact.format(n);
}

/** "1.2B plays" for songs, "860M views" for videos (YouTube Music wording). */
export function viewsLabel(n: number | null | undefined, kind: Track['kind'] = 'song'): string | null {
  if (n === null || n === undefined || !Number.isFinite(n) || n <= 0) return null;
  return `${formatCount(n)} ${kind === 'video' ? 'views' : 'plays'}`;
}
