import type { NextRequest } from 'next/server';
import { getRelated } from '@/lib/music/catalogue';
import { json, musicRoute } from '@/lib/music/route';

// GET /api/music/related?videoId=… — "You might also like", similar artists, recommended playlists
export const GET = musicRoute('GET /api/music/related', async (req: NextRequest, locale) => {
  const videoId = req.nextUrl.searchParams.get('videoId');
  if (!videoId || !/^[\w-]{6,20}$/.test(videoId)) return json({ error: 'videoId is required' }, { status: 400 });
  return json({ shelves: await getRelated(videoId, locale) }, { maxAge: 3600 });
});
