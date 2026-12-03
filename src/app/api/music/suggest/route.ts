import type { NextRequest } from 'next/server';
import { suggest } from '@/lib/music/catalogue';
import { json, musicRoute } from '@/lib/music/route';
import { searchFallback } from '@/lib/tracks';
import type { SuggestResponse } from '@/lib/music/types';

// GET /api/music/suggest?q=… — live type-ahead: query completions + matching songs/artists/albums.
export const GET = musicRoute('GET /api/music/suggest', async (req: NextRequest, locale) => {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 100);
  if (!q) return json({ queries: [], items: [] } satisfies SuggestResponse);
  try {
    return json(await suggest(q, locale), { maxAge: 600 });
  } catch {
    // Offline: suggest from the built-in catalogue.
    const items = searchFallback(q, 5).map((t) => ({ ...t, type: 'song' as const }));
    return json({ queries: [], items } satisfies SuggestResponse, { maxAge: 10 });
  }
});
