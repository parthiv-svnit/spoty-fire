import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { dbRoute, jsonError } from '@/lib/api';
import { canSee, findUserId, rowToTrack } from '@/lib/userData';

type Ctx = { params: Promise<{ id: string }> };

// GET /api/users/[id]/likes — a user's liked songs (if their privacy setting allows you to see them)
export const GET = dbRoute('GET /api/users/[id]/likes', async (req: NextRequest, { params }: Ctx) => {
  const id = await findUserId((await params).id);
  if (!id) return jsonError(404, 'User not found');
  const user = await prisma.user.findUnique({ where: { id }, select: { likesVisibility: true } });
  if (!user) return jsonError(404, 'User not found');
  const viewer = await getAuthUser(req);
  if (!(await canSee(user.likesVisibility, id, viewer?.id))) return jsonError(403, 'These liked songs are private.');
  const rows = await prisma.likedTrack.findMany({ where: { userId: id }, orderBy: { likedAt: 'desc' }, take: 1000 });
  return NextResponse.json({ tracks: rows.map((r) => ({ ...rowToTrack(r), likedAt: r.likedAt.toISOString() })) }, { headers: { 'Cache-Control': 'no-store' } });
});
