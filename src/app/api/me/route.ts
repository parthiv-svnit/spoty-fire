import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clearSessionCookie, hashPassword, verifyPassword, forgetUserSessions } from '@/lib/auth';
import { dbRoute, HttpError, jsonError, readJson, requireUser } from '@/lib/api';
import { getMe, normaliseEmail, parseProfileInput, validatePassword } from '@/lib/userData';

// PATCH /api/me — update profile, privacy and (for legacy accounts) add email + password.
export const PATCH = dbRoute('PATCH /api/me', async (req: NextRequest) => {
  const me = await requireUser(req);
  const body = await readJson(req);
  const input = parseProfileInput(body);
  const data: Record<string, unknown> = { ...input };

  if (input.username) {
    const taken = await prisma.user.findFirst({
      where: { username: { equals: input.username, mode: 'insensitive' }, NOT: { id: me.id } },
      select: { id: true },
    });
    if (taken) return jsonError(409, 'That username is taken.');
  }

  // Legacy account upgrade: add sign-in email + password.
  if ('email' in body || 'password' in body) {
    const current = await prisma.user.findUnique({ where: { id: me.id }, select: { passwordHash: true } });
    if (current?.passwordHash) throw new HttpError(400, 'Use “Change password” to update your password.');
    const email = normaliseEmail(body.email);
    const clash = await prisma.user.findFirst({ where: { email, NOT: { id: me.id } }, select: { id: true } });
    if (clash) return jsonError(409, 'An account with this email already exists.');
    data.email = email;
    data.passwordHash = await hashPassword(validatePassword(body.password));
  }

  await prisma.user.update({ where: { id: me.id }, data });
  forgetUserSessions(me.id);
  return NextResponse.json({ user: await getMe(me.id) });
});

// DELETE /api/me — permanently delete the account. Body: { password } (if one is set)
export const DELETE = dbRoute('DELETE /api/me', async (req: NextRequest) => {
  const me = await requireUser(req);
  const body = await readJson(req).catch(() => ({}) as Record<string, unknown>);
  const user = await prisma.user.findUnique({ where: { id: me.id }, select: { passwordHash: true } });
  if (user?.passwordHash && !(await verifyPassword(String(body.password ?? ''), user.passwordHash))) {
    return jsonError(403, 'Incorrect password.');
  }
  await prisma.user.delete({ where: { id: me.id } });
  forgetUserSessions(me.id);
  const res = NextResponse.json({ deleted: true });
  clearSessionCookie(res, req);
  return res;
});
