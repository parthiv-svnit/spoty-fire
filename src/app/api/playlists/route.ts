import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// POST /api/playlists — create
export async function POST(req: NextRequest) {
  const { ownerId, title, isPublic = true } = await req.json();
  if (!ownerId || !title) {
    return NextResponse.json({ error: 'ownerId and title are required' }, { status: 400 });
  }
  const playlist = await prisma.playlist.create({
    data: { ownerId, title, isPublic },
    include: { tracks: true },
  });
  return NextResponse.json(playlist, { status: 201 });
}

// GET /api/playlists?userId=xxx — list public playlists for a user
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = searchParams.get('userId');
  if (!userId) {
    return NextResponse.json({ error: 'userId is required' }, { status: 400 });
  }
  const playlists = await prisma.playlist.findMany({
    where: { ownerId: userId, isPublic: true },
    include: { _count: { select: { tracks: true } } },
    orderBy: { createdAt: 'desc' },
  });
  return NextResponse.json(playlists);
}
