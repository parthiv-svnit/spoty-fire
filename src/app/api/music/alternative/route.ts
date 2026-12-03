import type { NextRequest } from 'next/server';
import { findAlternative } from '@/lib/music/catalogue';
import { json, musicRoute } from '@/lib/music/route';
import { searchYouTube } from '@/lib/youtube';
import type { Track } from '@/lib/music/types';

// GET /api/music/alternative?videoId=…&title=…&artist=…&exclude=a,b
// Another playable version of a song whose upload blocks embedded playback (common for
// major-label uploads): lyric / audio uploads from the catalogue first, then the official
// YouTube Data API filter for videos that are embeddable AND syndicated.
export const GET = musicRoute('GET /api/music/alternative', async (req: NextRequest, locale) => {
  const sp = req.nextUrl.searchParams;
  const videoId = sp.get('videoId') ?? '';
  const title = (sp.get('title') ?? '').slice(0, 200);
  const artist = (sp.get('artist') ?? '').slice(0, 200);
  if (!/^[\w-]{6,20}$/.test(videoId) || !title) return json({ error: 'videoId and title are required' }, { status: 400 });
  const exclude = new Set([videoId, ...(sp.get('exclude') ?? '').split(',').filter((id) => /^[\w-]{6,20}$/.test(id)).slice(0, 10)]);
  const cleanTitle = title.replace(/\s*[([](official|from|lyric|audio|video|full)[^)\]]*[)\]]/gi, '').trim() || title;

  // 1) Lyric / fan uploads from the catalogue (free, and usually embeddable everywhere).
  const fromCatalogue = await findAlternative({ videoId, title, channelTitle: artist }, [...exclude], locale).catch(() => null);
  if (fromCatalogue) return json({ track: fromCatalogue, source: 'catalogue' }, { maxAge: 86400 });

  // 2) Official Data API filter: embeddable + syndicated videos (costs quota, so it's the fallback).
  if (process.env.YOUTUBE_API_KEY) {
    try {
      const results = await searchYouTube(`${cleanTitle} ${artist}`.trim(), 8);
      const hit = results.find((t) => !exclude.has(t.videoId));
      if (hit) {
        const track: Track = { ...hit, kind: 'video' };
        return json({ track, source: 'youtube-syndicated' }, { maxAge: 86400 });
      }
    } catch {
      /* quota / network */
    }
  }
  return json({ track: null }, { maxAge: 600 });
});
