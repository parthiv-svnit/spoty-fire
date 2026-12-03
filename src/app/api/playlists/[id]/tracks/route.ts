import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbRoute, HttpError, jsonError, readJson } from '@/lib/api';
import { assertPlaylistOwner } from '@/lib/playlists';
import { trackToRow } from '@/lib/userData';
import { sanitizeTrack, type Track } from '@/lib/tracks';

type Ctx = { params: Promise<{ id: string }> };

const MAX_TRACKS = 1000;

// POST /api/playlists/[id]/tracks — add { track } or many { tracks: [] } (duplicates are skipped)
export const POST = dbRoute('POST /api/playlists/[id]/tracks', async (req: NextRequest, { params }: Ctx) => {
  const { id: playlistId } = await params;
  await assertPlaylistOwner(req, playlistId);
  const body = await readJson(req);
  const incoming: Track[] = (Array.isArray(body.tracks) ? body.tracks.slice(0, 500) : [body.track ?? body])
    .map((t) => sanitizeTrack(t))
    .filter((t): t is Track => t !== null);
  if (!incoming.length) throw new HttpError(400, 'A valid track is required');

  const existing = await prisma.playlistTrack.findMany({ where: { playlistId }, select: { trackId: true, order: true } });
  const have = new Set(existing.map((e) => e.trackId));
  const fresh = incoming.filter((t, i) => !have.has(t.videoId) && incoming.findIndex((x) => x.videoId === t.videoId) === i);
  if (!fresh.length) return jsonError(409, incoming.length === 1 ? 'Already in this playlist' : 'All of these are already in this playlist');
  if (existing.length + fresh.length > MAX_TRACKS) throw new HttpError(400, `Playlists are limited to ${MAX_TRACKS} songs`);

  const maxOrder = existing.reduce((m, e) => Math.max(m, e.order), 0);
  await prisma.$transaction([
    prisma.playlistTrack.createMany({
      data: fresh.map((t, i) => ({ playlistId, trackId: t.videoId, ...trackToRow(t), order: maxOrder + i + 1 })),
    }),
    prisma.playlist.update({ where: { id: playlistId }, data: { updatedAt: new Date() } }),
  ]);
  return NextResponse.json({ added: fresh.length, skipped: incoming.length - fresh.length }, { status: 201 });
});

// DELETE /api/playlists/[id]/tracks?trackId=…
export const DELETE = dbRoute('DELETE /api/playlists/[id]/tracks', async (req: NextRequest, { params }: Ctx) => {
  const { id: playlistId } = await params;
  await assertPlaylistOwner(req, playlistId);
  const trackId = req.nextUrl.searchParams.get('trackId');
  if (!trackId) return jsonError(400, 'trackId is required');
  const { count } = await prisma.playlistTrack.deleteMany({ where: { playlistId, trackId } });
  if (count === 0) return jsonError(404, 'Track not in playlist');
  await prisma.playlist.update({ where: { id: playlistId }, data: { updatedAt: new Date() } });
  return NextResponse.json({ deleted: true });
});

// PATCH /api/playlists/[id]/tracks — reorder. Body: { trackIds: string[] } (complete new order)
export const PATCH = dbRoute('PATCH /api/playlists/[id]/tracks', async (req: NextRequest, { params }: Ctx) => {
  const { id: playlistId } = await params;
  await assertPlaylistOwner(req, playlistId);
  const { trackIds } = await readJson(req);
  if (!Array.isArray(trackIds) || !trackIds.every((t) => typeof t === 'string')) throw new HttpError(400, 'trackIds must be an array of strings');

  const current = await prisma.playlistTrack.findMany({ where: { playlistId }, select: { trackId: true } });
  const currentSet = new Set(current.map((t) => t.trackId));
  if (trackIds.length !== currentSet.size || new Set(trackIds).size !== trackIds.length || !trackIds.every((t) => currentSet.has(t))) {
    throw new HttpError(400, 'trackIds must contain every track in the playlist exactly once');
  }
  await prisma.$transaction(
    trackIds.map((trackId: string, index: number) =>
      prisma.playlistTrack.update({ where: { playlistId_trackId: { playlistId, trackId } }, data: { order: index + 1 } }),
    ),
  );
  return NextResponse.json({ ok: true });
});
