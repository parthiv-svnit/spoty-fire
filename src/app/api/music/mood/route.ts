import type { NextRequest } from 'next/server';
import { getMoodCategory } from '@/lib/music/catalogue';
import { json, musicRoute } from '@/lib/music/route';

// GET /api/music/mood?params=… — playlists for a mood or genre (from the home "Moods & genres" chips)
export const GET = musicRoute('GET /api/music/mood', async (req: NextRequest, locale) => {
  const params = req.nextUrl.searchParams.get('params') ?? '';
  if (!/^[\w%=-]{4,200}$/.test(params)) return json({ error: 'Invalid params' }, { status: 400 });
  return json(await getMoodCategory(params, locale), { maxAge: 1800 });
});
