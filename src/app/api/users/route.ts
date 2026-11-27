import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// POST /api/users — create a new user
export async function POST(req: NextRequest) {
  try {
    const { username, bio, avatarUrl } = await req.json();
    if (!username) {
      return NextResponse.json({ error: 'username is required' }, { status: 400 });
    }
    const user = await prisma.user.create({
      data: { username, bio, avatarUrl },
    });
    return NextResponse.json(user, { status: 201 });
  } catch (err: any) {
    if (err.code === 'P2002') {
      return NextResponse.json({ error: 'Username already taken' }, { status: 409 });
    }
    console.error('[POST /api/users]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// GET /api/users?username=xxx — search by username
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const username = searchParams.get('username');

  if (!username) {
    return NextResponse.json({ error: 'username query param required' }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { username },
    include: {
      _count: { select: { followers: true, following: true, playlists: true } },
    },
  });

  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
  return NextResponse.json(user);
}
