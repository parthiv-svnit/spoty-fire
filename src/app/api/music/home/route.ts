import { getHome } from '@/lib/music/catalogue';
import { json, musicRoute } from '@/lib/music/route';
import { FALLBACK_TRACKS } from '@/lib/tracks';
import type { HomeFeed } from '@/lib/music/types';

// GET /api/music/home — trending songs, new releases, charts, top artists, moods & genres
export const GET = musicRoute('GET /api/music/home', async (_req, locale) => {
  const feed = await getHome(locale).catch(() => null);
  if (feed?.shelves.length) return json(feed, { maxAge: 900 });
  const offline: HomeFeed = {
    shelves: [{ title: 'Popular right now', items: FALLBACK_TRACKS.map((t) => ({ ...t, type: 'song' as const })) }],
    moods: [],
  };
  return json({ ...offline, notice: 'Showing the built-in catalogue — the music service is unreachable.' }, { maxAge: 30 });
});
