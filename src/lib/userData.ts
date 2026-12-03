/**
 * Server-only helpers for users: DB select shapes, serialisation, validation and
 * privacy checks. Import only from route handlers.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { HttpError, str } from './api';
import { sanitizeTrack, type Track } from './tracks';
import {
  EMAIL_RE, GENRES, USERNAME_RE, VISIBILITIES,
  type MeUser, type PlaylistSummary, type PublicUser, type Visibility,
} from './users';

export const publicUserSelect = {
  id: true, username: true, displayName: true, bio: true, avatarUrl: true, website: true,
  pronouns: true, location: true, createdAt: true,
} as const;

export const meSelect = {
  ...publicUserSelect,
  email: true, birthday: true, favoriteGenres: true, likesVisibility: true, historyVisibility: true, passwordHash: true,
} as const;

type PublicRow = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;
type MeRow = Prisma.UserGetPayload<{ select: typeof meSelect }>;

export function toPublicUser(u: PublicRow): PublicUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    bio: u.bio,
    avatarUrl: u.avatarUrl,
    website: u.website,
    pronouns: u.pronouns,
    location: u.location,
    createdAt: u.createdAt.toISOString(),
  };
}

export function toMeUser(u: MeRow): MeUser {
  return {
    ...toPublicUser(u),
    email: u.email,
    birthday: u.birthday ? u.birthday.toISOString().slice(0, 10) : null,
    favoriteGenres: u.favoriteGenres,
    likesVisibility: u.likesVisibility,
    historyVisibility: u.historyVisibility,
    hasPassword: Boolean(u.passwordHash),
  };
}

export async function getMe(id: string): Promise<MeUser | null> {
  const u = await prisma.user.findUnique({ where: { id }, select: meSelect });
  return u ? toMeUser(u) : null;
}

// ── Track rows (likes / history / playlist tracks) ───────────────────────────
export function trackToRow(t: Track) {
  const meta: Record<string, unknown> = {};
  if (t.artists?.length) meta.artists = t.artists;
  if (t.album) meta.album = t.album;
  if (t.duration) meta.duration = t.duration;
  if (t.explicit) meta.explicit = true;
  if (t.kind) meta.kind = t.kind;
  return {
    title: t.title,
    channelTitle: t.channelTitle,
    thumbnailUrl: t.thumbnailUrl,
    meta: Object.keys(meta).length ? (meta as Prisma.InputJsonObject) : undefined,
  };
}

export function rowToTrack(row: { videoId?: string; trackId?: string; title: string; channelTitle: string; thumbnailUrl: string; meta: Prisma.JsonValue | null }): Track {
  const base = {
    videoId: (row.videoId ?? row.trackId)!,
    title: row.title,
    channelTitle: row.channelTitle,
    thumbnailUrl: row.thumbnailUrl || `https://i.ytimg.com/vi/${row.videoId ?? row.trackId}/hqdefault.jpg`,
    ...(row.meta && typeof row.meta === 'object' && !Array.isArray(row.meta) ? row.meta : {}),
  };
  return sanitizeTrack(base) ?? { videoId: base.videoId, title: base.title, channelTitle: base.channelTitle, thumbnailUrl: base.thumbnailUrl };
}

export function requireTrack(value: unknown): Track {
  const t = sanitizeTrack(value);
  if (!t) throw new HttpError(400, 'A valid track is required: { videoId, title, channelTitle, thumbnailUrl }');
  return t;
}

// ── Playlist summaries ───────────────────────────────────────────────────────
export const playlistSummarySelect = {
  id: true, title: true, description: true, isPublic: true, createdAt: true, updatedAt: true,
  _count: { select: { tracks: true } },
  tracks: { orderBy: { order: 'asc' }, take: 4, select: { thumbnailUrl: true, trackId: true } },
  owner: { select: { id: true, username: true, displayName: true } },
} as const satisfies Prisma.PlaylistSelect;

type PlaylistRow = Prisma.PlaylistGetPayload<{ select: typeof playlistSummarySelect }>;

export function toPlaylistSummary(p: PlaylistRow): PlaylistSummary {
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    isPublic: p.isPublic,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    trackCount: p._count.tracks,
    covers: p.tracks.map((t) => t.thumbnailUrl || `https://i.ytimg.com/vi/${t.trackId}/hqdefault.jpg`),
    owner: p.owner,
  };
}

// ── Privacy ──────────────────────────────────────────────────────────────────
export async function canSee(visibility: Visibility, ownerId: string, viewerId: string | null | undefined): Promise<boolean> {
  if (viewerId === ownerId) return true;
  if (visibility === 'PUBLIC') return true;
  if (visibility === 'PRIVATE' || !viewerId) return false;
  const f = await prisma.follows.findUnique({
    where: { followerId_followingId: { followerId: viewerId, followingId: ownerId } },
    select: { followerId: true },
  });
  return Boolean(f);
}

/** Resolve a user by id (uuid) or username. */
export async function findUserId(idOrUsername: string): Promise<string | null> {
  const isUuid = /^[0-9a-f-]{36}$/i.test(idOrUsername);
  const u = await prisma.user.findFirst({
    where: isUuid ? { id: idOrUsername } : { username: { equals: idOrUsername.replace(/^@/, ''), mode: 'insensitive' } },
    select: { id: true },
  });
  return u?.id ?? null;
}

// ── Profile field validation ─────────────────────────────────────────────────
export interface ProfileInput {
  displayName?: string;
  username?: string;
  bio?: string | null;
  website?: string | null;
  pronouns?: string | null;
  location?: string | null;
  avatarUrl?: string | null;
  birthday?: Date | null;
  favoriteGenres?: string[];
  likesVisibility?: Visibility;
  historyVisibility?: Visibility;
}

const MAX_AVATAR_CHARS = 200_000;

export function normaliseUsername(v: unknown): string {
  const u = (str(v, 'username', { max: 30 }) ?? '').toLowerCase();
  if (!USERNAME_RE.test(u)) {
    throw new HttpError(400, 'Usernames are 3–30 characters: letters, numbers, periods and underscores (no leading, trailing or double periods).');
  }
  return u;
}

export function normaliseEmail(v: unknown): string {
  const e = (str(v, 'email', { max: 254 }) ?? '').toLowerCase();
  if (!EMAIL_RE.test(e)) throw new HttpError(400, 'Enter a valid email address.');
  return e;
}

export function validatePassword(v: unknown): string {
  if (typeof v !== 'string') throw new HttpError(400, 'Password is required.');
  if (v.length < 8) throw new HttpError(400, 'Use at least 8 characters for your password.');
  if (v.length > 200) throw new HttpError(400, 'Password is too long.');
  if (!/[A-Za-z]/.test(v) || !/[^A-Za-z]/.test(v)) throw new HttpError(400, 'Use a mix of letters and numbers or symbols.');
  return v;
}

export function parseBirthday(v: unknown, { required = false } = {}): Date | null {
  if (v === undefined || v === null || v === '') {
    if (required) throw new HttpError(400, 'Birthday is required.');
    return null;
  }
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpError(400, 'Birthday must be a date (YYYY-MM-DD).');
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new HttpError(400, 'Birthday is not a valid date.');
  const age = (Date.now() - d.getTime()) / (365.25 * 86_400_000);
  if (age < 13) throw new HttpError(400, 'You must be at least 13 years old to use Spoty-Fire.');
  if (age > 120) throw new HttpError(400, 'Please enter your real birthday.');
  return d;
}

function optionalText(v: unknown, field: string, max: number): string | null {
  return str(v, field, { max, required: false }) ?? null;
}

/** Validate profile fields present in `body` (only those keys are returned). */
export function parseProfileInput(body: Record<string, unknown>): ProfileInput {
  const out: ProfileInput = {};
  if ('displayName' in body) {
    const name = str(body.displayName, 'Name', { max: 50 }) ?? '';
    if (name.length < 1) throw new HttpError(400, 'Name is required.');
    out.displayName = name;
  }
  if ('username' in body) out.username = normaliseUsername(body.username);
  if ('bio' in body) out.bio = optionalText(body.bio, 'Bio', 150);
  if ('pronouns' in body) out.pronouns = optionalText(body.pronouns, 'Pronouns', 30);
  if ('location' in body) out.location = optionalText(body.location, 'Location', 60);
  if ('website' in body) {
    let w = optionalText(body.website, 'Website', 200);
    if (w && !/^https?:\/\//i.test(w)) w = `https://${w}`;
    if (w) {
      try {
        const u = new URL(w);
        if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw new Error();
      } catch {
        throw new HttpError(400, 'Website must be a valid link.');
      }
    }
    out.website = w;
  }
  if ('avatarUrl' in body) {
    const a = body.avatarUrl;
    if (a === null || a === '') out.avatarUrl = null;
    else if (typeof a !== 'string') throw new HttpError(400, 'Invalid profile photo.');
    else if (a.startsWith('data:')) {
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(a)) throw new HttpError(400, 'Profile photo must be a JPEG, PNG or WebP image.');
      if (a.length > MAX_AVATAR_CHARS) throw new HttpError(400, 'Profile photo is too large.');
      out.avatarUrl = a;
    } else if (/^https:\/\/[^\s]{4,500}$/.test(a)) out.avatarUrl = a;
    else throw new HttpError(400, 'Invalid profile photo.');
  }
  if ('birthday' in body) out.birthday = parseBirthday(body.birthday);
  if ('favoriteGenres' in body) {
    if (!Array.isArray(body.favoriteGenres)) throw new HttpError(400, 'favoriteGenres must be a list.');
    const allowed = new Set<string>(GENRES);
    out.favoriteGenres = [...new Set(body.favoriteGenres.filter((g): g is string => typeof g === 'string' && allowed.has(g)))].slice(0, 10);
  }
  for (const key of ['likesVisibility', 'historyVisibility'] as const) {
    if (key in body) {
      if (!VISIBILITIES.includes(body[key] as Visibility)) throw new HttpError(400, `${key} must be PUBLIC, FOLLOWERS or PRIVATE.`);
      out[key] = body[key] as Visibility;
    }
  }
  return out;
}

/** A few free usernames similar to `base` (for "username taken" hints). */
export async function suggestUsernames(base: string): Promise<string[]> {
  const clean = base.toLowerCase().replace(/[^a-z0-9._]/g, '').replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '').slice(0, 24) || 'listener';
  const year = new Date().getFullYear() % 100;
  const candidates = [
    `${clean}${year}`, `${clean}_music`, `${clean}.fm`, `${clean}${Math.floor(10 + Math.random() * 89)}`,
    `the.${clean}`, `${clean}_${Math.floor(100 + Math.random() * 899)}`,
  ].filter((c) => USERNAME_RE.test(c));
  const taken = await prisma.user.findMany({
    where: { username: { in: candidates, mode: 'insensitive' } },
    select: { username: true },
  });
  const takenSet = new Set(taken.map((t) => t.username.toLowerCase()));
  return candidates.filter((c) => !takenSet.has(c)).slice(0, 3);
}
