import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { dbRoute, jsonError, readJson, requireUser, str } from '@/lib/api';
import { findUserId, playlistSummarySelect, toPlaylistSummary, trackToRow } from '@/lib/userData';
import { sanitizeTrack, type Track } from '@/lib/tracks';

// POST /api/playlists — create a playlist. Body: { title, description?, isPublic, tracks? }
export const POST = dbRoute('POST /api/playlists', async (req: NextRequest) => {
  const me = await requireUser(req);
  const body = await readJson(req);
  const title = str(body.title, 'Title', { max: 100 })!;
  const description = str(body.description, 'Description', { max: 300, required: false }) ?? null;
  const isPublic = body.isPublic === undefined ? true : Boolean(body.isPublic);
  const tracks = Array.isArray(body.tracks)
    ? body.tracks.slice(0, 500).map((t) => sanitizeTrack(t)).filter((t): t is Track => t !== null)
    : [];
  const unique = tracks.filter((t, i) => tracks.findIndex((x) => x.videoId === t.videoId) === i);

  const playlist = await prisma.playlist.create({
    data: {
      ownerId: me.id,
      title,
      description,
      isPublic,
      tracks: { create: unique.map((t, i) => ({ trackId: t.videoId, ...trackToRow(t), order: i + 1 })) },
    },
    select: playlistSummarySelect,
  });
  return NextResponse.json(toPlaylistSummary(playlist), { status: 201 });
});

// GET /api/playlists?userId=… (or ?mine=1) — a user's playlists (private ones only for the owner)
export const GET = dbRoute('GET /api/playlists', async (req: NextRequest) => {
  const sp = req.nextUrl.searchParams;
  const viewer = await getAuthUser(req);
  const userId = sp.get('mine') ? viewer?.id : sp.get('userId') ? await findUserId(sp.get('userId')!) : null;
  if (!userId) return sp.get('mine') ? jsonError(401, 'Sign in required') : jsonError(400, 'userId is required');

  const playlists = await prisma.playlist.findMany({
    where: { ownerId: userId, ...(viewer?.id === userId ? {} : { isPublic: true }) },
    select: playlistSummarySelect,
    orderBy: { updatedAt: 'desc' },
    take: 200,
  });
  return NextResponse.json(playlists.map(toPlaylistSummary), { headers: { 'Cache-Control': 'no-store' } });
});
