import type { NextRequest } from 'next/server';
import { getCredits, getViewCounts } from '@/lib/music/song';
import { json, musicRoute } from '@/lib/music/route';
import type { SongCredits } from '@/lib/music/types';

// GET /api/music/credits?videoId=… — "View song credits" (performers, writers, producers, source) + views
export const GET = musicRoute('GET /api/music/credits', async (req: NextRequest, locale) => {
  const videoId = req.nextUrl.searchParams.get('videoId');
  if (!videoId || !/^[\w-]{6,20}$/.test(videoId)) return json({ error: 'videoId is required' }, { status: 400 });
  const [sections, views] = await Promise.all([
    getCredits(videoId, locale).catch(() => []),
    getViewCounts([videoId], locale).catch(() => ({}) as Record<string, number | null>),
  ]);
  const body: SongCredits = { videoId, sections, views: views[videoId] ?? null };
  return json(body, { maxAge: 3600 });
});
