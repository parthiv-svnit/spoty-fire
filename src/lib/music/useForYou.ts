'use client';

/**
 * Personalised home feed. Signals come from this device (likes, plays) and — when signed
 * in — from the account (likes, history, playlists; merged server-side).
 *
 * The feed is "salted" per browser session, so each visit brings a different blend, and
 * "Refresh" reshuffles it on demand. It also refreshes as you like / play more songs.
 */
import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { create } from 'zustand';
import { api } from '@/lib/apiClient';
import { useHydrated } from '@/hooks/useHydrated';
import { useLibraryStore, type PlayedTrack } from '@/store/libraryStore';
import { useUserStore } from '@/store/userStore';
import { buildSignals, mulberry32 } from './taste';
import type { Shelf, Track } from './types';

export interface ForYouResponse {
  shelves: Shelf[];
  basedOn: string[];
  personalized: boolean;
  /** the server skipped slow sources: refetch shortly to fill them in */
  partial?: boolean;
}

const SALT_KEY = 'sf-feed-salt';
let sessionSalt: number | null = null;

function newSalt(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

/** One salt per browser session (kept across reloads of the same tab). */
function getSalt(): number {
  if (sessionSalt !== null) return sessionSalt;
  try {
    const stored = Number(sessionStorage.getItem(SALT_KEY));
    sessionSalt = Number.isFinite(stored) && stored > 0 ? stored : newSalt();
    sessionStorage.setItem(SALT_KEY, String(sessionSalt));
  } catch {
    sessionSalt = newSalt();
  }
  return sessionSalt;
}

/**
 * `version` → new seeds from the server (background); `shuffle` → instant local reshuffle
 * of the candidate pools the server already sent.
 */
const useFeedVersion = create<{ version: number; shuffle: number; bump: () => void }>()((set) => ({
  version: 0,
  shuffle: 0,
  bump: () => set((s) => ({ version: s.version + 1, shuffle: s.shuffle + 1 })),
}));

/** Reshuffle the personalised feed: instantly from the pools on hand, then with new seeds. */
export function refreshForYou() {
  sessionSalt = newSalt();
  try {
    sessionStorage.setItem(SALT_KEY, String(sessionSalt));
  } catch {
    /* private mode */
  }
  useFeedVersion.getState().bump();
}

// ── Device cache: the last feed shows instantly on the next visit, then refreshes ──
const CACHE_KEY = 'sf-foryou-v1';
interface CachedFeed {
  user: string;
  bucket: string;
  at: number;
  data: ForYouResponse;
}

/**
 * The cached feed for this listener. Right after logging in there is none for the account yet:
 * the signed-out feed of this device stands in (it is the same person) until the account's arrives.
 */
function readCache(user: string): CachedFeed | null {
  if (typeof window === 'undefined') return null;
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as CachedFeed | null;
    if (!c || !Array.isArray(c.data?.shelves)) return null;
    return c.user === user || c.user === 'anon' ? c : null;
  } catch {
    return null;
  }
}

function writeCache(c: CachedFeed) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch {
    /* quota / private mode */
  }
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A shelf with a candidate pool shows a different, still relevant, sample after each refresh. */
function reshuffle(shelf: Shelf, n: number): Shelf {
  if (!n || !shelf.pool?.length || shelf.pool.length <= shelf.items.length) return shelf;
  const rand = mulberry32(hashString(shelf.title) + n * 7919);
  const pool = [...shelf.pool];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return { ...shelf, items: pool.slice(0, shelf.items.length) };
}

export function useForYou() {
  const hydrated = useHydrated();
  const status = useUserStore((s) => s.status);
  const userId = useUserStore((s) => s.user?.id ?? null);
  const genres = useUserStore((s) => s.user?.favoriteGenres);
  const likedCount = useLibraryStore((s) => s.liked.length);
  const playedCount = useLibraryStore((s) => s.played.length);
  const { version, shuffle } = useFeedVersion();
  // Re-fetch as taste changes: every like, and every few plays.
  const bucket = `${likedCount}:${Math.floor(playedCount / 4)}`;
  const hasTaste = likedCount > 0 || playedCount > 0 || Boolean(userId) || Boolean(genres?.length);
  const who = userId ?? 'anon';

  const query = useQuery({
    queryKey: ['for-you', who, bucket, version, (genres ?? []).join(',')],
    queryFn: async () => {
      const { liked, played } = useLibraryStore.getState();
      const signals = buildSignals({ liked, played }, Date.now(), 80);
      const data = await api<ForYouResponse>('/api/music/for-you', { method: 'POST', body: { signals, genres: genres ?? [], salt: getSalt() } });
      if (!data.partial) writeCache({ user: who, bucket, at: Date.now(), data });
      else if (!readCache(who)) writeCache({ user: who, bucket, at: 0, data });
      return data;
    },
    // Last visit's feed, instantly; refetched in the background when stale or taste changed.
    initialData: () => readCache(who)?.data,
    initialDataUpdatedAt: () => {
      const c = readCache(who);
      return c && c.user === who && c.bucket === bucket && version === 0 ? c.at : 0;
    },
    enabled: hydrated && status !== 'unknown' && hasTaste,
    staleTime: 20 * 60_000,
    gcTime: 60 * 60_000,
    placeholderData: keepPreviousData,
    // Fill in the sources that missed the server's time budget (cached server-side by now).
    refetchInterval: (q) => (q.state.data?.partial && q.state.dataUpdateCount < 4 ? 3500 : false),
    retry: 1,
  });

  // Gate on hydration: the device cache must not change the server-rendered markup.
  const shelves = useMemo(
    () => (hydrated ? (query.data?.shelves ?? []).map((s) => reshuffle(s, shuffle)) : []),
    [hydrated, query.data, shuffle],
  );
  return { ...query, shelves, enabled: hydrated && hasTaste };
}

/** Songs played at least twice in the last 30 days, most played first. */
export function useOnRepeat(): Track[] {
  const hydrated = useHydrated();
  const played = useLibraryStore((s) => s.played);
  return useMemo(() => {
    if (!hydrated || played.length < 4) return [];
    const newest = played[0]?.playedAt ? Date.parse(played[0].playedAt) : NaN;
    const since = (Number.isFinite(newest) ? newest : 0) - 30 * 86_400_000;
    const counts = new Map<string, { t: PlayedTrack; n: number }>();
    for (const t of played) {
      if (Date.parse(t.playedAt) < since) continue;
      const c = counts.get(t.videoId);
      if (c) c.n += 1;
      else counts.set(t.videoId, { t, n: 1 });
    }
    return [...counts.values()]
      .filter((c) => c.n >= 2)
      .sort((a, b) => b.n - a.n)
      .slice(0, 20)
      .map((c) => c.t);
  }, [hydrated, played]);
}
