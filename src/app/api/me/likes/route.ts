import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbRoute, HttpError, readJson, requireUser } from '@/lib/api';
import { requireTrack, rowToTrack, trackToRow } from '@/lib/userData';
import { sanitizeTrack, type Track } from '@/lib/tracks';

const MAX_LIKES = 5000;

// GET /api/me/likes — your liked songs, newest first
export const GET = dbRoute('GET /api/me/likes', async (req: NextRequest) => {
  const me = await requireUser(req);
  const rows = await prisma.likedTrack.findMany({ where: { userId: me.id }, orderBy: { likedAt: 'desc' }, take: MAX_LIKES });
  return NextResponse.json({ tracks: rows.map((r) => ({ ...rowToTrack(r), likedAt: r.likedAt.toISOString() })) }, { headers: { 'Cache-Control': 'no-store' } });
});

// POST /api/me/likes — like one song { track } or merge many { tracks: [] } (e.g. likes made before signing in)
export const POST = dbRoute('POST /api/me/likes', async (req: NextRequest) => {
  const me = await requireUser(req);
  const body = await readJson(req);
  const tracks: Track[] = Array.isArray(body.tracks)
    ? body.tracks.slice(0, 500).map((t) => sanitizeTrack(t)).filter((t): t is Track => t !== null)
    : [requireTrack(body.track)];
  if (!tracks.length) throw new HttpError(400, 'No valid tracks');

  const count = await prisma.likedTrack.count({ where: { userId: me.id } });
  if (count + tracks.length > MAX_LIKES) throw new HttpError(400, `You can like up to ${MAX_LIKES} songs.`);

  // Oldest first so the newest ends up with the latest timestamp.
  const now = Date.now();
  await prisma.$transaction(
    [...tracks].reverse().map((t, i) =>
      prisma.likedTrack.upsert({
        where: { userId_videoId: { userId: me.id, videoId: t.videoId } },
        create: { userId: me.id, videoId: t.videoId, ...trackToRow(t), likedAt: new Date(now - (tracks.length - i)) },
        update: {},
      }),
    ),
  );
  return NextResponse.json({ ok: true, liked: tracks.map((t) => t.videoId) }, { status: 201 });
});

// DELETE /api/me/likes?videoId=… — unlike
export const DELETE = dbRoute('DELETE /api/me/likes', async (req: NextRequest) => {
  const me = await requireUser(req);
  const videoId = req.nextUrl.searchParams.get('videoId') ?? '';
  if (!/^[\w-]{6,20}$/.test(videoId)) throw new HttpError(400, 'videoId is required');
  await prisma.likedTrack.deleteMany({ where: { userId: me.id, videoId } });
  return NextResponse.json({ ok: true });
});
