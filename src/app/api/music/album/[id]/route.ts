import { getAlbum } from '@/lib/music/catalogue';
import { isBrowseId, json, musicRoute } from '@/lib/music/route';

// GET /api/music/album/[id] — album / single / EP with its tracks
export const GET = musicRoute<{ id: string }>('GET /api/music/album/[id]', async (_req, locale, { id }) => {
  if (!isBrowseId(id)) return json({ error: 'Invalid album id' }, { status: 400 });
  return json(await getAlbum(id, locale), { maxAge: 3600 });
});
