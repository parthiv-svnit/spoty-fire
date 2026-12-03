import { NextResponse, type NextRequest } from 'next/server';
import { clearSessionCookie, destroySession } from '@/lib/auth';
import { isDatabaseConfigured } from '@/lib/prisma';

// POST /api/auth/logout — end this session (always succeeds, even if the DB is down).
export async function POST(req: NextRequest) {
  if (isDatabaseConfigured()) await destroySession(req).catch(() => undefined);
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, req);
  return res;
}
