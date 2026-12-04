import type { NextRequest } from 'next/server';
import { getViewCounts } from '@/lib/music/song';
import { json, musicRoute } from '@/lib/music/route';

// GET /api/music/views?ids=a,b,c — view counters for up to 50 songs / videos ({ views: { id: n | null } })
export const GET = musicRoute('GET /api/music/views', async (req: NextRequest, locale) => {
  const ids = (req.nextUrl.searchParams.get('ids') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[\w-]{6,20}$/.test(s))
    .slice(0, 50);
  if (!ids.length) return json({ error: 'ids is required' }, { status: 400 });
  return json({ views: await getViewCounts(ids, locale) }, { maxAge: 3600 });
});
