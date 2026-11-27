import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// GET /api/playlists/[id]
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const playlist = await prisma.playlist.findUnique({
    where: { id },
    include: {
      owner: { select: { id: true, username: true, avatarUrl: true } },
      tracks: { orderBy: { order: 'asc' } },
    },
  });
  if (!playlist) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(playlist);
}

// POST /api/playlists/[id]/tracks — add a track
// Body: { trackId: string, order?: number }
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: playlistId } = await params;
  const { trackId, order } = await req.json();

  const maxOrder = await prisma.playlistTrack.aggregate({
    where: { playlistId },
    _max: { order: true },
  });
  const nextOrder = order ?? (maxOrder._max.order ?? 0) + 1;

  const track = await prisma.playlistTrack.upsert({
    where: { playlistId_trackId: { playlistId, trackId } },
    create: { playlistId, trackId, order: nextOrder },
    update: { order: nextOrder },
  });
  return NextResponse.json(track, { status: 201 });
}

// DELETE /api/playlists/[id] — delete playlist
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  await prisma.playlistTrack.deleteMany({ where: { playlistId: id } });
  await prisma.playlist.delete({ where: { id } });
  return NextResponse.json({ deleted: true });
}
