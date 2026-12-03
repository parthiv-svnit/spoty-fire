/**
 * User/profile shapes shared by API routes and the client (no server imports here).
 */
import type { Track } from './music/types';

export type Visibility = 'PUBLIC' | 'FOLLOWERS' | 'PRIVATE';
export const VISIBILITIES: Visibility[] = ['PUBLIC', 'FOLLOWERS', 'PRIVATE'];

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  PUBLIC: 'Everyone',
  FOLLOWERS: 'Followers only',
  PRIVATE: 'Only me',
};

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  website: string | null;
  pronouns: string | null;
  location: string | null;
  createdAt: string;
}

export interface MeUser extends PublicUser {
  email: string | null;
  birthday: string | null;
  favoriteGenres: string[];
  likesVisibility: Visibility;
  historyVisibility: Visibility;
  hasPassword: boolean;
}

export interface ProfileCounts {
  followers: number;
  following: number;
  playlists: number;
  likes: number;
}

export interface PlaylistSummary {
  id: string;
  title: string;
  description: string | null;
  isPublic: boolean;
  createdAt: string;
  updatedAt?: string;
  trackCount: number;
  /** up to 4 artwork URLs for the mosaic cover */
  covers: string[];
  owner?: { id: string; username: string; displayName: string };
}

export interface SectionAccess {
  visibility: Visibility;
  /** false when the viewer isn't allowed to see it */
  visible: boolean;
}

export interface ProfileResponse {
  user: PublicUser;
  counts: ProfileCounts;
  isSelf: boolean;
  isFollowing: boolean;
  followsYou: boolean;
  playlists: PlaylistSummary[];
  likes: SectionAccess & { preview: Track[] };
  history: SectionAccess & { preview: (Track & { playedAt: string })[] };
}

export const GENRES = [
  'Pop', 'Hip-Hop', 'R&B', 'Rock', 'Indie', 'Electronic', 'Dance', 'Bollywood', 'Punjabi', 'K-Pop', 'Latin',
  'Lo-fi', 'Jazz', 'Classical', 'Country', 'Metal', 'Soul', 'Afrobeats', 'Acoustic', 'Devotional',
] as const;

export const USERNAME_RE = /^(?!.*\.\.)(?!\.)(?!.*\.$)[a-z0-9._]{3,30}$/;
export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

export function displayNameOf(u: { displayName?: string | null; username: string }): string {
  return u.displayName?.trim() || u.username;
}

export function initialsOf(u: { displayName?: string | null; username: string }): string {
  const name = displayNameOf(u);
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0]?.[1] ?? ''))).toUpperCase();
}

/** Password strength 0–4 with a short hint. */
export function passwordStrength(pw: string): { score: number; label: string } {
  if (!pw) return { score: 0, label: '' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  if (pw.length < 8) score = Math.min(score, 1);
  return { score, label: ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][score] };
}
