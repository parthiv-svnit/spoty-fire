import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbRoute, HttpError, readJson, requireUser } from '@/lib/api';
import { requireTrack, rowToTrack, trackToRow } from '@/lib/userData';

const KEEP = 500;

// GET /api/me/history?limit=100 — your listening history, newest first
export const GET = dbRoute('GET /api/me/history', async (req: NextRequest) => {
  const me = await requireUser(req);
  const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get('limit')) || 100, 1), KEEP);
  const rows = await prisma.playHistory.findMany({ where: { userId: me.id }, orderBy: { playedAt: 'desc' }, take: limit });
  return NextResponse.json(
    { tracks: rows.map((r) => ({ ...rowToTrack(r), id: r.id, playedAt: r.playedAt.toISOString() })) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
});

// POST /api/me/history — record a play { track }
export const POST = dbRoute('POST /api/me/history', async (req: NextRequest) => {
  const me = await requireUser(req);
  const track = requireTrack((await readJson(req)).track);
  const last = await prisma.playHistory.findFirst({ where: { userId: me.id }, orderBy: { playedAt: 'desc' }, select: { videoId: true, playedAt: true } });
  // Ignore immediate repeats (re-renders, quick restarts).
  if (last?.videoId === track.videoId && Date.now() - last.playedAt.getTime() < 90_000) return NextResponse.json({ ok: true, skipped: true });

  await prisma.playHistory.create({ data: { userId: me.id, videoId: track.videoId, ...trackToRow(track) } });
  const overflow = await prisma.playHistory.findMany({ where: { userId: me.id }, orderBy: { playedAt: 'desc' }, skip: KEEP, select: { id: true } });
  if (overflow.length) await prisma.playHistory.deleteMany({ where: { id: { in: overflow.map((o) => o.id) } } });
  return NextResponse.json({ ok: true }, { status: 201 });
});

// DELETE /api/me/history — clear everything, or ?id=… for one entry
export const DELETE = dbRoute('DELETE /api/me/history', async (req: NextRequest) => {
  const me = await requireUser(req);
  const id = req.nextUrl.searchParams.get('id');
  if (id && !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Invalid id');
  await prisma.playHistory.deleteMany({ where: { userId: me.id, ...(id ? { id } : {}) } });
  return NextResponse.json({ ok: true });
});
