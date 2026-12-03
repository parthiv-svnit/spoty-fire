/**
 * Liked songs + local listening log.
 *
 * Likes are optimistic and always kept on the device; when signed in they are mirrored
 * to the account (and likes made while signed out are merged in on sign-in).
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Track } from '@/lib/music/types';
import { api } from '@/lib/apiClient';
import { isSignedIn } from './userStore';

export type LikedTrack = Track & { likedAt: string };
export type PlayedTrack = Track & { playedAt: string };

interface LibraryState {
  liked: LikedTrack[];
  /** local listening log, newest first (signed-out users; signed-in users also have server history) */
  played: PlayedTrack[];
  /** videoIds liked locally that the server hasn't confirmed yet */
  pendingSync: string[];
  isLiked: (videoId: string) => boolean;
  toggleLike: (track: Track) => Promise<boolean>;
  logPlay: (track: Track) => void;
  clearPlayed: () => void;
  /** Merge local likes into the account and adopt the account's list. */
  syncWithAccount: () => Promise<void>;
  resetForSignOut: () => void;
}

const strip = (t: Track): Track => ({
  videoId: t.videoId,
  title: t.title,
  channelTitle: t.channelTitle,
  thumbnailUrl: t.thumbnailUrl,
  ...(t.artists?.length ? { artists: t.artists } : {}),
  ...(t.album ? { album: t.album } : {}),
  ...(t.duration ? { duration: t.duration } : {}),
  ...(t.explicit ? { explicit: true } : {}),
  ...(t.kind ? { kind: t.kind } : {}),
});

let syncing: Promise<void> | null = null;

export const useLibraryStore = create<LibraryState>()(
  persist(
    (set, get) => ({
      liked: [],
      played: [],
      pendingSync: [],

      isLiked: (videoId) => get().liked.some((t) => t.videoId === videoId),

      toggleLike: async (track) => {
        const wasLiked = get().isLiked(track.videoId);
        if (wasLiked) {
          set((s) => ({ liked: s.liked.filter((t) => t.videoId !== track.videoId), pendingSync: s.pendingSync.filter((id) => id !== track.videoId) }));
        } else {
          set((s) => ({
            liked: [{ ...strip(track), likedAt: new Date().toISOString() }, ...s.liked],
            pendingSync: isSignedIn() ? s.pendingSync : [...s.pendingSync, track.videoId],
          }));
        }
        if (!isSignedIn()) return !wasLiked;
        try {
          if (wasLiked) await api(`/api/me/likes?videoId=${encodeURIComponent(track.videoId)}`, { method: 'DELETE' });
          else await api('/api/me/likes', { method: 'POST', body: { track: strip(track) } });
        } catch {
          // Keep the local state; it will be merged on the next sync.
          if (!wasLiked) set((s) => ({ pendingSync: [...new Set([...s.pendingSync, track.videoId])] }));
        }
        return !wasLiked;
      },

      logPlay: (track) =>
        set((s) => {
          if (s.played[0]?.videoId === track.videoId) return {};
          return { played: [{ ...strip(track), playedAt: new Date().toISOString() }, ...s.played].slice(0, 200) };
        }),

      clearPlayed: () => set({ played: [] }),

      syncWithAccount: () => {
        syncing ??= (async () => {
          try {
            const { pendingSync, liked } = get();
            const toUpload = liked.filter((t) => pendingSync.includes(t.videoId));
            if (toUpload.length) await api('/api/me/likes', { method: 'POST', body: { tracks: toUpload.map(strip) } });
            const { tracks } = await api<{ tracks: LikedTrack[] }>('/api/me/likes');
            set({ liked: tracks, pendingSync: [] });
          } catch {
            /* offline or DB unavailable — keep local likes */
          } finally {
            syncing = null;
          }
        })();
        return syncing;
      },

      resetForSignOut: () => set({ liked: [], pendingSync: [] }),
    }),
    {
      name: 'sf-library-v1',
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      partialize: (s) => ({ liked: s.liked, played: s.played.slice(0, 200), pendingSync: s.pendingSync }),
    },
  ),
);
