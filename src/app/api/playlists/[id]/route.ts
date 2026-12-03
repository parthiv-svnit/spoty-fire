import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { dbRoute, jsonError, readJson, str } from '@/lib/api';
import { assertPlaylistOwner } from '@/lib/playlists';
import { rowToTrack } from '@/lib/userData';

type Ctx = { params: Promise<{ id: string }> };

// GET /api/playlists/[id] — playlist with ordered tracks (private: owner only)
export const GET = dbRoute('GET /api/playlists/[id]', async (req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError(404, 'Playlist not found');
  const playlist = await prisma.playlist.findUnique({
    where: { id },
    select: {
      id: true, title: true, description: true, isPublic: true, createdAt: true, updatedAt: true, ownerId: true,
      owner: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
      tracks: { orderBy: { order: 'asc' } },
    },
  });
  if (!playlist) return jsonError(404, 'Playlist not found');

  const viewer = await getAuthUser(req);
  const isOwner = viewer?.id === playlist.ownerId;
  if (!playlist.isPublic && !isOwner) return jsonError(404, 'Playlist not found');

  return NextResponse.json(
    {
      ...playlist,
      tracks: playlist.tracks.map((t) => ({ ...rowToTrack(t), addedAt: t.addedAt.toISOString() })),
      isOwner,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
});

// PATCH /api/playlists/[id] — Body: { title?, description?, isPublic? }
export const PATCH = dbRoute('PATCH /api/playlists/[id]', async (req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  await assertPlaylistOwner(req, id);
  const body = await readJson(req);

  const data: { title?: string; description?: string | null; isPublic?: boolean } = {};
  if ('title' in body) data.title = str(body.title, 'Title', { max: 100 })!;
  if ('description' in body) data.description = str(body.description, 'Description', { max: 300, required: false }) ?? null;
  if ('isPublic' in body) data.isPublic = Boolean(body.isPublic);

  const playlist = await prisma.playlist.update({ where: { id }, data, select: { id: true, title: true, description: true, isPublic: true } });
  return NextResponse.json(playlist);
});

// DELETE /api/playlists/[id]
export const DELETE = dbRoute('DELETE /api/playlists/[id]', async (req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  await assertPlaylistOwner(req, id);
  await prisma.playlist.delete({ where: { id } });
  return NextResponse.json({ deleted: true });
});
