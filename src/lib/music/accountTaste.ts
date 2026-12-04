/**
 * Server-only: a signed-in listener's taste signals from the database (likes, history,
 * playlist tracks). Returns null when signed out or when the database is unavailable —
 * recommendations then use the device's own signals.
 */
import type { NextRequest } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { isDatabaseConfigured, prisma } from '@/lib/prisma';
import { rowToTrack } from '@/lib/userData';
import { buildSignals, type TasteSignal } from './taste';

type AccountTaste = { signals: TasteSignal[]; genres: string[] };

// Per-process cache: the feed's follow-up requests (refresh, filling in late sources) don't
// pay the database round trips again. This device's fresh plays / likes are merged on top anyway.
const TASTE_CACHE_MS = 2 * 60_000;
const g = globalThis as unknown as { sfTaste?: Map<string, { at: number; taste: Promise<AccountTaste | null> }> };
const tasteCache = (g.sfTaste ??= new Map());

export async function loadAccountTaste(req: NextRequest): Promise<AccountTaste | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    const me = await getAuthUser(req);
    if (!me) return null;
    const hit = tasteCache.get(me.id);
    if (hit && Date.now() - hit.at < TASTE_CACHE_MS) return hit.taste;
    if (tasteCache.size > 2000) tasteCache.clear();
    // Cache the promise itself, so concurrent requests share one load.
    const taste = queryTaste(me.id);
    tasteCache.set(me.id, { at: Date.now(), taste });
    const result = await taste;
    if (!result) tasteCache.delete(me.id);
    return result;
  } catch (err) {
    console.warn('[for-you] account taste unavailable:', err instanceof Error ? err.message : err);
    return null;
  }
}

async function queryTaste(userId: string): Promise<AccountTaste | null> {
  try {
    const me = { id: userId };
    const [user, likes, history, playlistTracks] = await Promise.all([
      prisma.user.findUnique({ where: { id: me.id }, select: { favoriteGenres: true } }),
      prisma.likedTrack.findMany({ where: { userId: me.id }, orderBy: { likedAt: 'desc' }, take: 150 }),
      prisma.playHistory.findMany({ where: { userId: me.id }, orderBy: { playedAt: 'desc' }, take: 300 }),
      prisma.playlistTrack.findMany({ where: { playlist: { ownerId: me.id } }, orderBy: { addedAt: 'desc' }, take: 200 }),
    ]);
    const signals = buildSignals(
      {
        liked: likes.map((r) => ({ ...rowToTrack(r), likedAt: r.likedAt.toISOString() })),
        played: history.map((r) => ({ ...rowToTrack(r), playedAt: r.playedAt.toISOString() })),
        playlistTracks: playlistTracks.map((r) => ({ ...rowToTrack(r), addedAt: r.addedAt.toISOString() })),
      },
      Date.now(),
      120,
    );
    return { signals, genres: user?.favoriteGenres ?? [] };
  } catch (err) {
    console.warn('[for-you] account taste unavailable:', err instanceof Error ? err.message : err);
    return null;
  }
}
