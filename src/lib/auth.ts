/**
 * Accounts & sessions.
 *
 *  - Passwords: scrypt (N=2^15, r=8, p=1) with a random 16-byte salt.
 *  - Sessions: a random 32-byte token in an httpOnly, SameSite=Lax cookie; only its
 *    SHA-256 hash is stored (table `Session`), so a database leak can't be replayed.
 *  - Legacy accounts (created before passwords existed) still authenticate with their
 *    device token (`Authorization: Bearer <userId>.<token>`) and can add an email +
 *    password from Settings.
 */
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { prisma } from './prisma';

export const SESSION_COOKIE = 'sf_session';
const SESSION_DAYS = 60;
const TOUCH_EVERY_MS = 15 * 60_000;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } satisfies ScryptOptions;
const KEYLEN = 64;

function scrypt(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password.normalize('NFKC'), salt, KEYLEN, SCRYPT, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const [scheme, saltB64, hashB64] = (stored ?? '').split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) {
    // Spend comparable time so response timing doesn't reveal whether the account exists.
    await scrypt(password, randomBytes(16));
    return false;
  }
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64url'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Legacy helper (device tokens). */
export function generateToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

// ── Sessions ─────────────────────────────────────────────────────────────────
export async function createSession(userId: string, req: NextRequest): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      userAgent: (req.headers.get('user-agent') ?? '').slice(0, 300),
      expiresAt,
    },
  });
  return { token, expiresAt };
}

function isSecureRequest(req: NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '');
  return proto === 'https';
}

export function setSessionCookie(res: NextResponse, req: NextRequest, token: string, expiresAt: Date) {
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    // Plain-http LAN testing (phones on 192.168.x.x) must still work; https gets Secure.
    secure: isSecureRequest(req),
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse, req: NextRequest) {
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: isSecureRequest(req), path: '/', maxAge: 0 });
}

export async function destroySession(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return;
  const tokenHash = hashToken(token);
  sessionCache.delete(tokenHash);
  await prisma.session.deleteMany({ where: { tokenHash } }).catch(() => undefined);
}

// ── Session cache ────────────────────────────────────────────────────────────
// Every signed-in request resolves its session; with a remote database that is a full network
// round trip each time. Valid sessions are remembered briefly (per process) — logging out,
// changing the password or account details, and deleting the account drop the entries.
const SESSION_CACHE_MS = 5 * 60_000;
const gs = globalThis as unknown as { sfSessions?: Map<string, { user: AuthUser; expiresAt: number; until: number }> };
const sessionCache = (gs.sfSessions ??= new Map());

/** Forget the cached sessions of a user (after account changes), except optionally one token. */
export function forgetUserSessions(userId: string, keepTokenHash?: string) {
  for (const [hash, entry] of sessionCache) {
    if (entry.user.id === userId && hash !== keepTokenHash) sessionCache.delete(hash);
  }
}

export interface AuthUser {
  id: string;
  username: string;
}

/** Resolve the signed-in user (session cookie, or legacy bearer token), or null. */
export async function getAuthUser(req: NextRequest): Promise<AuthUser | null> {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token && /^[\w-]{20,100}$/.test(token)) {
    const tokenHash = hashToken(token);
    const now = Date.now();
    const cached = sessionCache.get(tokenHash);
    if (cached && cached.until > now && cached.expiresAt > now) return cached.user;
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      select: { id: true, expiresAt: true, lastSeenAt: true, user: { select: { id: true, username: true } } },
    });
    if (session && session.expiresAt.getTime() > Date.now()) {
      if (sessionCache.size > 5000) sessionCache.clear();
      sessionCache.set(tokenHash, { user: session.user, expiresAt: session.expiresAt.getTime(), until: now + SESSION_CACHE_MS });
      if (Date.now() - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
        void prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
      }
      return session.user;
    }
  }

  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+([0-9a-f-]{36})\.([\w-]{20,})$/i.exec(header.trim());
  if (!match) return null;
  const [, userId, legacyToken] = match;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, tokenHash: true } });
  if (!user?.tokenHash) return null;
  const expected = Buffer.from(user.tokenHash, 'hex');
  const actual = Buffer.from(hashToken(legacyToken), 'hex');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return { id: user.id, username: user.username };
}

// ── Rate limiting (per process, best-effort) ─────────────────────────────────
const g = globalThis as unknown as { sfRate?: Map<string, number[]> };
const hits: Map<string, number[]> = (g.sfRate ??= new Map());

/** True if `key` is still under `limit` hits in the last `windowMs` (and records this hit). */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= limit) {
    hits.set(key, list);
    return false;
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  }
  return true;
}

export function clientIp(req: NextRequest): string {
  return (req.headers.get('x-forwarded-for')?.split(',')[0] ?? req.headers.get('x-real-ip') ?? 'local').trim();
}
