import type { NextRequest } from 'next/server';
import { getRadio } from '@/lib/music/catalogue';
import { isBrowseId, json, musicRoute } from '@/lib/music/route';
import { FALLBACK_TRACKS } from '@/lib/tracks';

// GET /api/music/radio?videoId=… | ?playlistId=… — endless "up next" mix of similar songs
export const GET = musicRoute('GET /api/music/radio', async (req: NextRequest, locale) => {
  const sp = req.nextUrl.searchParams;
  const videoId = sp.get('videoId');
  const playlistId = sp.get('playlistId');
  if ((videoId && !/^[\w-]{6,20}$/.test(videoId)) || (playlistId && !isBrowseId(playlistId)) || (!videoId && !playlistId)) {
    return json({ error: 'videoId or playlistId is required' }, { status: 400 });
  }
  try {
    const tracks = await getRadio({ videoId: videoId ?? undefined, playlistId: playlistId ?? undefined }, locale);
    return json({ tracks }, { maxAge: 900 });
  } catch {
    const tracks = FALLBACK_TRACKS.filter((t) => t.videoId !== videoId).sort(() => Math.random() - 0.5).slice(0, 15);
    return json({ tracks, notice: 'offline' }, { maxAge: 10 });
  }
});
