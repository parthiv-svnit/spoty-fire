import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clientIp, getAuthUser, rateLimit } from '@/lib/auth';
import { dbRoute, jsonError } from '@/lib/api';
import { suggestUsernames } from '@/lib/userData';
import { EMAIL_RE, USERNAME_RE } from '@/lib/users';

// GET /api/auth/check?username=…&email=… — live availability while typing (sign-up / settings).
export const GET = dbRoute('GET /api/auth/check', async (req: NextRequest) => {
  if (!rateLimit(`check:${clientIp(req)}`, 120, 60_000)) return jsonError(429, 'Slow down a little.');
  const sp = req.nextUrl.searchParams;
  const username = sp.get('username')?.trim().toLowerCase();
  const email = sp.get('email')?.trim().toLowerCase();
  const me = await getAuthUser(req).catch(() => null);
  const out: { username?: { valid: boolean; available: boolean; suggestions: string[] }; email?: { valid: boolean; available: boolean } } = {};

  if (username !== undefined) {
    const valid = USERNAME_RE.test(username);
    const taken = valid
      ? await prisma.user.findFirst({ where: { username: { equals: username, mode: 'insensitive' }, ...(me ? { NOT: { id: me.id } } : {}) }, select: { id: true } })
      : null;
    out.username = { valid, available: valid && !taken, suggestions: taken ? await suggestUsernames(username) : [] };
  }
  if (email !== undefined) {
    const valid = EMAIL_RE.test(email);
    const taken = valid ? await prisma.user.findFirst({ where: { email, ...(me ? { NOT: { id: me.id } } : {}) }, select: { id: true } }) : null;
    out.email = { valid, available: valid && !taken };
  }
  return NextResponse.json(out, { headers: { 'Cache-Control': 'no-store' } });
});
