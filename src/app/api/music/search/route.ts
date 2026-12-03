import type { NextRequest } from 'next/server';
import { searchAll, searchFiltered } from '@/lib/music/catalogue';
import { json, musicRoute } from '@/lib/music/route';
import { SEARCH_FILTERS, type SearchFilter, type SearchResponse, type TrackItem } from '@/lib/music/types';
import { searchYouTube } from '@/lib/youtube';
import { searchFallback } from '@/lib/tracks';

/**
 * GET /api/music/search?q=…&filter=all|songs|videos|albums|artists|playlists&c=<continuation>
 * YouTube Music first; if it is unreachable, the YouTube Data API (when a key is set),
 * and finally the built-in catalogue — so search always returns something.
 */
export const GET = musicRoute('GET /api/music/search', async (req: NextRequest, locale) => {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get('q') ?? '').trim().slice(0, 150);
  const rawFilter = sp.get('filter') ?? 'all';
  const filter: SearchFilter = (SEARCH_FILTERS as readonly string[]).includes(rawFilter) ? (rawFilter as SearchFilter) : 'all';
  const continuation = sp.get('c')?.slice(0, 2000) || undefined;
  if (!q) return json({ error: 'q is required' }, { status: 400 });

  try {
    if (filter === 'all') {
      const { all, correctedQuery } = await searchAll(q, locale);
      return json({ query: q, filter, source: 'ytmusic', all, correctedQuery } satisfies SearchResponse, { maxAge: 300 });
    }
    const r = await searchFiltered(q, filter, locale, continuation);
    return json(
      { query: q, filter, source: 'ytmusic', items: r.items, continuation: r.continuation, correctedQuery: r.correctedQuery } satisfies SearchResponse,
      { maxAge: 300 },
    );
  } catch (err) {
    console.warn(`[search] YouTube Music unavailable (${(err as Error).message}) — falling back`);
  }

  // ── Fallbacks ───────────────────────────────────────────────────────────────
  let tracks: TrackItem[] = [];
  let source: SearchResponse['source'] = 'fallback';
  let notice = 'Music search is temporarily limited — showing results from the built-in catalogue.';
  if (process.env.YOUTUBE_API_KEY && !continuation) {
    try {
      tracks = (await searchYouTube(q, 25)).map((t) => ({ ...t, type: 'video' as const, kind: 'video' as const }));
      source = 'youtube';
      notice = 'YouTube Music is unreachable — showing YouTube results.';
    } catch {
      /* fall through to the catalogue */
    }
  }
  if (!tracks.length) tracks = searchFallback(q, 25).map((t) => ({ ...t, type: 'song' as const, kind: 'song' as const }));

  const body: SearchResponse =
    filter === 'all'
      ? { query: q, filter, source, notice, all: { top: tracks[0] ?? null, songs: tracks.slice(1), videos: [], albums: [], artists: [], playlists: [] } }
      : { query: q, filter, source, notice, items: filter === 'songs' || filter === 'videos' ? tracks : [], continuation: null };
  return json(body, { maxAge: 30 });
});
