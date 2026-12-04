import type { NextRequest } from 'next/server';
import { getForYou } from '@/lib/music/foryou';
import { json, musicRoute } from '@/lib/music/route';
import { loadAccountTaste } from '@/lib/music/accountTaste';
import { sanitizeTrack } from '@/lib/tracks';
import { GENRES } from '@/lib/users';
import type { TasteSignal } from '@/lib/music/taste';

/**
 * POST /api/music/for-you — personalised shelves.
 * Body: { signals: [{ track, w }], genres?: string[], salt?: number }
 * Signed-in listeners also get their account's likes, history and playlists (when the DB is
 * reachable); device signals fill in anything the account doesn't know yet.
 */
export const POST = musicRoute('POST /api/music/for-you', async (req: NextRequest, locale) => {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') return json({ error: 'Request body must be a JSON object' }, { status: 400 });

  const device: TasteSignal[] = (Array.isArray(body.signals) ? body.signals : [])
    .slice(0, 120)
    .map((s): TasteSignal | null => {
      const o = s as { track?: unknown; w?: unknown };
      const track = sanitizeTrack(o?.track);
      const w = Number(o?.w);
      return track && Number.isFinite(w) && w > 0 ? { track, w: Math.min(w, 50) } : null;
    })
    .filter((s): s is TasteSignal => s !== null);
  const known = new Set<string>(GENRES);
  let genres = (Array.isArray(body.genres) ? body.genres : []).filter((g): g is string => typeof g === 'string' && known.has(g));
  const salt = Number.isFinite(Number(body.salt)) ? Math.abs(Math.floor(Number(body.salt))) % 2 ** 31 : 1;

  // A slow database (cold start) must not hold the feed back: fall back to this device's taste.
  let accountLate = false;
  const account = await Promise.race([
    loadAccountTaste(req),
    new Promise<null>((resolve) =>
      setTimeout(() => {
        accountLate = true;
        resolve(null);
      }, 1800),
    ),
  ]);
  let signals = device;
  if (account) {
    const fromAccount = new Set(account.signals.map((s) => s.track.videoId));
    signals = [...account.signals, ...device.filter((s) => !fromAccount.has(s.track.videoId))];
    if (!genres.length) genres = account.genres;
  }

  const feed = await getForYou({ signals, genres, salt }, locale);
  return json({ ...feed, ...(accountLate ? { partial: true } : {}), personalized: signals.length > 0 }, { maxAge: 0 });
});
