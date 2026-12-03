import type { NextRequest } from 'next/server';
import { getLyrics } from '@/lib/music/catalogue';
import { json, musicRoute } from '@/lib/music/route';

// GET /api/music/lyrics?videoId=… — song lyrics (with source credit) when available
export const GET = musicRoute('GET /api/music/lyrics', async (req: NextRequest, locale) => {
  const videoId = req.nextUrl.searchParams.get('videoId');
  if (!videoId || !/^[\w-]{6,20}$/.test(videoId)) return json({ error: 'videoId is required' }, { status: 400 });
  return json(await getLyrics(videoId, locale), { maxAge: 86400 });
});
