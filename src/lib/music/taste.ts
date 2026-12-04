/**
 * Listening-taste signals (client- and server-safe).
 *
 * Likes, plays and playlist tracks become weighted "signals" with recency decay. The
 * recommendation engine (`foryou.ts`) aggregates them into song and artist scores.
 */
import type { Track } from './types';

export interface TasteSignal {
  track: Track;
  /** relative weight (likes ≈ 3–4, a recent play ≈ 1, playlist track ≈ 1.5) */
  w: number;
}

const DAY = 86_400_000;

/** 1 for "now", 0.5 after one half-life, … (never below 0.08 so old favourites still count a little). */
export function decay(iso: string | undefined, halfLifeDays: number, now: number): number {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return 0.5;
  const age = Math.max(0, now - at) / DAY;
  return Math.max(0.08, Math.pow(0.5, age / halfLifeDays));
}

export interface TasteSources {
  liked?: (Track & { likedAt?: string })[];
  played?: (Track & { playedAt?: string })[];
  playlistTracks?: (Track & { addedAt?: string })[];
}

/** Merge sources into one signal per song (weights add up: liked + played often = strong). */
export function buildSignals({ liked = [], played = [], playlistTracks = [] }: TasteSources, now: number, max = 80): TasteSignal[] {
  const map = new Map<string, TasteSignal>();
  const add = (t: Track, w: number) => {
    const cur = map.get(t.videoId);
    if (cur) cur.w += w;
    else map.set(t.videoId, { track: t, w });
  };
  for (const t of liked) add(t, 2 + 2 * decay(t.likedAt, 90, now));
  for (const t of played) add(t, decay(t.playedAt, 21, now));
  for (const t of playlistTracks) add(t, 1 + 0.5 * decay(t.addedAt, 120, now));
  return [...map.values()]
    .sort((a, b) => b.w - a.w)
    .slice(0, max)
    .map((s) => ({ track: s.track, w: +s.w.toFixed(3) }));
}

/** Small deterministic PRNG so one "salt" gives one stable feed (and a refresh gives a new one). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Weighted sample without replacement. */
export function weightedSample<T>(items: { item: T; score: number }[], n: number, rand: () => number): T[] {
  const pool = items.map((x) => ({ ...x, score: Math.max(0.01, x.score) }));
  const out: T[] = [];
  while (out.length < n && pool.length) {
    const total = pool.reduce((a, x) => a + x.score, 0);
    let r = rand() * total;
    let idx = 0;
    for (; idx < pool.length - 1; idx++) {
      r -= pool[idx].score;
      if (r <= 0) break;
    }
    out.push(pool[idx].item);
    pool.splice(idx, 1);
  }
  return out;
}
