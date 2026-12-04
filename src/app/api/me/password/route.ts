import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSession, forgetUserSessions, hashPassword, hashToken, SESSION_COOKIE, setSessionCookie, verifyPassword } from '@/lib/auth';
import { dbRoute, jsonError, readJson, requireUser } from '@/lib/api';
import { validatePassword } from '@/lib/userData';

// POST /api/me/password — change password; signs out every other session. Body: { currentPassword, newPassword }
export const POST = dbRoute('POST /api/me/password', async (req: NextRequest) => {
  const me = await requireUser(req);
  const body = await readJson(req);
  const user = await prisma.user.findUnique({ where: { id: me.id }, select: { passwordHash: true } });
  if (!user?.passwordHash) return jsonError(400, 'Add an email and password first.');
  if (!(await verifyPassword(String(body.currentPassword ?? ''), user.passwordHash))) return jsonError(403, 'Your current password is incorrect.');
  const next = validatePassword(body.newPassword);

  const current = req.cookies.get(SESSION_COOKIE)?.value;
  await prisma.$transaction([
    prisma.user.update({ where: { id: me.id }, data: { passwordHash: await hashPassword(next) } }),
    prisma.session.deleteMany({ where: { userId: me.id, ...(current ? { NOT: { tokenHash: hashToken(current) } } : {}) } }),
  ]);
  forgetUserSessions(me.id, current ? hashToken(current) : undefined);
  const res = NextResponse.json({ ok: true });
  if (!current) {
    const { token, expiresAt } = await createSession(me.id, req);
    setSessionCookie(res, req, token, expiresAt);
  }
  return res;
});
