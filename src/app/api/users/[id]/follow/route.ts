import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// POST /api/users/[id]/follow
// Body: { followerId: string }
// If the follow already exists, this UNFOLLOWS (toggle behaviour)
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: followingId } = await params;
  const { followerId } = await req.json();

  if (!followerId) {
    return NextResponse.json({ error: 'followerId is required' }, { status: 400 });
  }
  if (followerId === followingId) {
    return NextResponse.json({ error: 'Cannot follow yourself' }, { status: 400 });
  }

  // Check if follow already exists
  const existing = await prisma.follows.findUnique({
    where: { followerId_followingId: { followerId, followingId } },
  });

  if (existing) {
    await prisma.follows.delete({
      where: { followerId_followingId: { followerId, followingId } },
    });
    return NextResponse.json({ following: false });
  } else {
    await prisma.follows.create({ data: { followerId, followingId } });
    return NextResponse.json({ following: true });
  }
}

// GET /api/users/[id]/follow — list followers and following
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const [followers, following] = await Promise.all([
    prisma.follows.findMany({
      where: { followingId: id },
      include: { follower: { select: { id: true, username: true, avatarUrl: true } } },
    }),
    prisma.follows.findMany({
      where: { followerId: id },
      include: { following: { select: { id: true, username: true, avatarUrl: true } } },
    }),
  ]);

  return NextResponse.json({
    followers: followers.map((f) => f.follower),
    following: following.map((f) => f.following),
  });
}
