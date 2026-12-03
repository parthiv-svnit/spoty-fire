import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clientIp, createSession, rateLimit, setSessionCookie, verifyPassword } from '@/lib/auth';
import { dbRoute, jsonError, readJson, str } from '@/lib/api';
import { getMe } from '@/lib/userData';

// POST /api/auth/login — Body: { identifier (email or username), password }
export const POST = dbRoute('POST /api/auth/login', async (req: NextRequest) => {
  const body = await readJson(req);
  const identifier = (str(body.identifier, 'Email or username', { max: 254 }) ?? '').toLowerCase().replace(/^@/, '');
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password) return jsonError(400, 'Enter your password.');

  const ip = clientIp(req);
  if (!rateLimit(`login:${ip}`, 30, 15 * 60_000) || !rateLimit(`login:${identifier}`, 10, 15 * 60_000)) {
    return jsonError(429, 'Too many attempts. Please wait a few minutes and try again.');
  }

  const user = await prisma.user.findFirst({
    where: identifier.includes('@') ? { email: identifier } : { username: { equals: identifier, mode: 'insensitive' } },
    select: { id: true, passwordHash: true },
  });
  const ok = await verifyPassword(password, user?.passwordHash);
  if (!user || !ok) {
    return jsonError(401, user && !user.passwordHash
      ? 'This account was created before passwords existed. Open it on the original device and add a password in Settings.'
      : 'Incorrect email/username or password.');
  }

  const { token, expiresAt } = await createSession(user.id, req);
  const res = NextResponse.json({ user: await getMe(user.id) });
  setSessionCookie(res, req, token, expiresAt);
  return res;
});
