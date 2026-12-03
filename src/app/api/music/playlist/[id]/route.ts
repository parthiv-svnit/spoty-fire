import { getPlaylist } from '@/lib/music/catalogue';
import { isBrowseId, json, musicRoute } from '@/lib/music/route';

// GET /api/music/playlist/[id] — a YouTube Music playlist (charts, editorial mixes, community playlists)
export const GET = musicRoute<{ id: string }>('GET /api/music/playlist/[id]', async (_req, locale, { id }) => {
  if (!isBrowseId(id)) return json({ error: 'Invalid playlist id' }, { status: 400 });
  return json(await getPlaylist(id, locale), { maxAge: 1800 });
});
