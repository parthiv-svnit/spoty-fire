import type { NextRequest } from 'next/server';
import { getLyrics } from '@/lib/music/catalogue';
import { getSyncedLyrics } from '@/lib/music/song';
import { json, musicRoute } from '@/lib/music/route';
import type { LyricsResult } from '@/lib/music/types';

/**
 * GET /api/music/lyrics?videoId=…&title=…&artist=…&album=…&duration=…
 * Lyrics from YouTube Music plus, when the song is identifiable, time-synced lines (LRCLIB)
 * for real-time highlighting. Either source may be missing; the response never fails because
 * one of them is down.
 */
export const GET = musicRoute('GET /api/music/lyrics', async (req: NextRequest, locale) => {
  const sp = req.nextUrl.searchParams;
  const videoId = sp.get('videoId');
  if (!videoId || !/^[\w-]{6,20}$/.test(videoId)) return json({ error: 'videoId is required' }, { status: 400 });
  const title = sp.get('title')?.slice(0, 200).trim() ?? '';
  const artist = sp.get('artist')?.slice(0, 200).trim() ?? '';
  const album = sp.get('album')?.slice(0, 200).trim() || undefined;
  const duration = Number(sp.get('duration')) || undefined;

  const [plain, synced] = await Promise.all([
    getLyrics(videoId, locale).catch(() => ({ lyrics: null }) as LyricsResult),
    title ? getSyncedLyrics({ title, artist, album, duration }).catch(() => null) : Promise.resolve(null),
  ]);

  const result: LyricsResult = { lyrics: plain.lyrics, ...(plain.source ? { source: plain.source } : {}) };
  if (synced?.lines.length) {
    result.lines = synced.lines;
    result.syncedSource = 'Synced lyrics by LRCLIB';
    result.lyrics ??= synced.plain ?? synced.lines.map((l) => l.text).join('\n');
  } else if (synced?.instrumental && !plain.lyrics) {
    result.instrumental = true;
  } else if (!result.lyrics && synced?.plain) {
    result.lyrics = synced.plain;
    result.source = 'Lyrics by LRCLIB';
  }
  return json(result, { maxAge: result.lyrics || result.lines ? 86400 : 900 });
});
