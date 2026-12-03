import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbRoute, HttpError, jsonError, requireUser } from '@/lib/api';
import { findUserId } from '@/lib/userData';

type Ctx = { params: Promise<{ id: string }> };

// POST /api/users/[id]/follow — toggle following [id] as the signed-in user
export const POST = dbRoute('POST /api/users/[id]/follow', async (req: NextRequest, { params }: Ctx) => {
  const followingId = await findUserId((await params).id);
  const me = await requireUser(req);
  if (!followingId) return jsonError(404, 'User not found');
  if (me.id === followingId) throw new HttpError(400, 'Cannot follow yourself');

  const target = await prisma.user.findUnique({ where: { id: followingId }, select: { id: true } });
  if (!target) return jsonError(404, 'User not found');

  const key = { followerId_followingId: { followerId: me.id, followingId } };
  const existing = await prisma.follows.findUnique({ where: key, select: { followerId: true } });

  if (existing) {
    await prisma.follows.delete({ where: key });
  } else {
    await prisma.follows.create({ data: { followerId: me.id, followingId } });
  }
  const followers = await prisma.follows.count({ where: { followingId } });
  return NextResponse.json({ following: !existing, followers });
});

// GET /api/users/[id]/follow — list followers and following
export const GET = dbRoute('GET /api/users/[id]/follow', async (_req: NextRequest, { params }: Ctx) => {
  const id = await findUserId((await params).id);
  if (!id) return jsonError(404, 'User not found');
  const select = { id: true, username: true, displayName: true, avatarUrl: true } as const;
  const [followers, following] = await Promise.all([
    prisma.follows.findMany({ where: { followingId: id }, select: { follower: { select } }, take: 200 }),
    prisma.follows.findMany({ where: { followerId: id }, select: { following: { select } }, take: 200 }),
  ]);
  return NextResponse.json({
    followers: followers.map((f) => f.follower),
    following: following.map((f) => f.following),
  });
});
