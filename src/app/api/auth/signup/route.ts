import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clientIp, createSession, hashPassword, rateLimit, setSessionCookie } from '@/lib/auth';
import { dbRoute, jsonError, readJson } from '@/lib/api';
import { getMe, normaliseEmail, normaliseUsername, parseBirthday, parseProfileInput, validatePassword } from '@/lib/userData';

// POST /api/auth/signup — create an account and sign in (sets the session cookie).
// Body: { email, password, displayName, username, birthday, bio?, pronouns?, website?, location?,
//         avatarUrl?, favoriteGenres?, likesVisibility?, historyVisibility? }
export const POST = dbRoute('POST /api/auth/signup', async (req: NextRequest) => {
  if (!rateLimit(`signup:${clientIp(req)}`, 8, 60 * 60_000)) {
    return jsonError(429, 'Too many sign-up attempts. Please try again later.');
  }
  const body = await readJson(req);
  const email = normaliseEmail(body.email);
  const password = validatePassword(body.password);
  const username = normaliseUsername(body.username);
  const birthday = parseBirthday(body.birthday, { required: true });
  const profile = parseProfileInput({ ...body, displayName: body.displayName ?? '' });

  const clash = await prisma.user.findFirst({
    where: { OR: [{ email }, { username: { equals: username, mode: 'insensitive' } }] },
    select: { email: true },
  });
  if (clash) return jsonError(409, clash.email === email ? 'An account with this email already exists. Try logging in.' : 'That username is taken.');

  const user = await prisma.user.create({
    data: {
      email,
      username,
      passwordHash: await hashPassword(password),
      displayName: profile.displayName ?? username,
      birthday,
      bio: profile.bio ?? null,
      pronouns: profile.pronouns ?? null,
      website: profile.website ?? null,
      location: profile.location ?? null,
      avatarUrl: profile.avatarUrl ?? null,
      favoriteGenres: profile.favoriteGenres ?? [],
      ...(profile.likesVisibility ? { likesVisibility: profile.likesVisibility } : {}),
      ...(profile.historyVisibility ? { historyVisibility: profile.historyVisibility } : {}),
    },
    select: { id: true },
  });

  const { token, expiresAt } = await createSession(user.id, req);
  const res = NextResponse.json({ user: await getMe(user.id) }, { status: 201 });
  setSessionCookie(res, req, token, expiresAt);
  return res;
});
