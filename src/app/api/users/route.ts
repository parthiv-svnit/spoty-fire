import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbRoute } from '@/lib/api';
import { publicUserSelect, toPublicUser } from '@/lib/userData';

// GET /api/users?q=… — find people by username or name
export const GET = dbRoute('GET /api/users', async (req: NextRequest) => {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().replace(/^@/, '').slice(0, 50);
  if (!q) return NextResponse.json({ users: [] });
  const users = await prisma.user.findMany({
    where: {
      OR: [
        { username: { contains: q, mode: 'insensitive' } },
        { displayName: { contains: q, mode: 'insensitive' } },
      ],
    },
    select: { ...publicUserSelect, _count: { select: { followers: true } } },
    orderBy: { followers: { _count: 'desc' } },
    take: 20,
  });
  return NextResponse.json({ users: users.map((u) => ({ ...toPublicUser(u), followers: u._count.followers })) });
});
