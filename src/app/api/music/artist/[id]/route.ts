import { getArtist } from '@/lib/music/catalogue';
import { isBrowseId, json, musicRoute } from '@/lib/music/route';

// GET /api/music/artist/[id] — artist profile: top songs, albums, singles, videos, similar artists
export const GET = musicRoute<{ id: string }>('GET /api/music/artist/[id]', async (_req, locale, { id }) => {
  if (!isBrowseId(id)) return json({ error: 'Invalid artist id' }, { status: 400 });
  return json(await getArtist(id, locale), { maxAge: 3600 });
});
