import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { dbRoute, jsonError } from '@/lib/api';
import { canSee, findUserId, rowToTrack } from '@/lib/userData';

type Ctx = { params: Promise<{ id: string }> };

// GET /api/users/[id]/history — recently played (if their privacy setting allows you to see it)
export const GET = dbRoute('GET /api/users/[id]/history', async (req: NextRequest, { params }: Ctx) => {
  const id = await findUserId((await params).id);
  if (!id) return jsonError(404, 'User not found');
  const user = await prisma.user.findUnique({ where: { id }, select: { historyVisibility: true } });
  if (!user) return jsonError(404, 'User not found');
  const viewer = await getAuthUser(req);
  if (!(await canSee(user.historyVisibility, id, viewer?.id))) return jsonError(403, 'This listening history is private.');
  const rows = await prisma.playHistory.findMany({ where: { userId: id }, orderBy: { playedAt: 'desc' }, take: 200 });
  return NextResponse.json({ tracks: rows.map((r) => ({ ...rowToTrack(r), playedAt: r.playedAt.toISOString() })) }, { headers: { 'Cache-Control': 'no-store' } });
});
