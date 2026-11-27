import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// GET /api/users/[id] — full profile
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const user = await prisma.user.findUnique({
    where: { id },
    include: {
      playlists: { where: { isPublic: true }, take: 12, orderBy: { createdAt: 'desc' } },
      trustedDevices: { where: { isPublic: true } },
      _count: { select: { followers: true, following: true } },
    },
  });
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
  return NextResponse.json(user);
}

// PATCH /api/users/[id] — update bio / avatar
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await req.json();
  const allowed = ['bio', 'avatarUrl'] as const;
  const data: Record<string, string> = {};
  for (const key of allowed) {
    if (body[key] !== undefined) data[key] = body[key];
  }
  const user = await prisma.user.update({ where: { id }, data });
  return NextResponse.json(user);
}
