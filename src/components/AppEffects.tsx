'use client';

import { useEffect } from 'react';
import { usePlayerStore } from '@/store/playerStore';
import { useUserStore } from '@/store/userStore';
import { useLibraryStore } from '@/store/libraryStore';
import { api, ApiError } from '@/lib/apiClient';
import { getQueryClient } from '@/lib/queryClient';
import { radioQuery } from '@/lib/playback';
import type { MeUser } from '@/lib/users';
import type { Track } from '@/lib/music/types';

const PLAY_COUNT_AFTER_MS = 10_000;

/** Background behaviour that isn't tied to any one screen. Renders nothing. */
export function AppEffects() {
  // ── Load persisted state after the first render (SSR markup stays identical) ──
  useEffect(() => {
    void usePlayerStore.persist.rehydrate();
    void useLibraryStore.persist.rehydrate();
    void Promise.resolve(useUserStore.persist.rehydrate()).then(async () => {
      try {
        const { user } = await api<{ user: MeUser | null }>('/api/auth/me');
        if (user) {
          useUserStore.getState().setUser(user);
        } else {
          if (useUserStore.getState().user) useLibraryStore.getState().resetForSignOut();
          useUserStore.getState().signOut();
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          if (useUserStore.getState().user) useLibraryStore.getState().resetForSignOut();
          useUserStore.getState().signOut();
        } else {
          // DB / network unavailable: keep the cached profile, if any.
          useUserStore.getState().setStatus(useUserStore.getState().user ? 'authenticated' : 'anonymous');
        }
      }
    });
  }, []);

  // ── Merge likes into the account whenever someone signs in ──
  useEffect(() => {
    let prev = useUserStore.getState().user?.id ?? null;
    if (prev) void useLibraryStore.getState().syncWithAccount();
    return useUserStore.subscribe((s) => {
      const id = s.user?.id ?? null;
      if (id && id !== prev) void useLibraryStore.getState().syncWithAccount();
      prev = id;
    });
  }, []);

  // ── Count a play after 10 s of actual listening ──
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let armedFor: string | null = null;
    let loggedFor: string | null = null;
    const arm = (track: Track | null, playing: boolean) => {
      if (!track || !playing || loggedFor === track.videoId) {
        if (timer && (!track || armedFor !== track.videoId || !playing)) {
          clearTimeout(timer);
          timer = null;
          armedFor = null;
        }
        return;
      }
      if (armedFor === track.videoId && timer) return;
      if (timer) clearTimeout(timer);
      armedFor = track.videoId;
      timer = setTimeout(() => {
        timer = null;
        loggedFor = track.videoId;
        useLibraryStore.getState().logPlay(track);
        if (useUserStore.getState().user) {
          void api('/api/me/history', { method: 'POST', body: { track } })
            .then(() => getQueryClient().invalidateQueries({ queryKey: ['history'] }))
            .catch(() => undefined);
        }
      }, PLAY_COUNT_AFTER_MS);
    };
    return usePlayerStore.subscribe((s, prev) => {
      if (s.currentTrack?.videoId !== prev.currentTrack?.videoId) loggedFor = null;
      if (s.currentTrack !== prev.currentTrack || s.isPlaying !== prev.isPlaying) arm(s.currentTrack, s.isPlaying);
    });
  }, []);

  // ── Autoplay: keep a buffer of similar songs after the queue ──
  useEffect(() => {
    let inflight: string | null = null;
    const feed = async () => {
      const s = usePlayerStore.getState();
      const cur = s.currentTrack;
      if (!cur || !s.autoplay || (s.sync.sessionId && !s.sync.isHost)) return;
      if (s.queue.length > 3 || s.autoQueue.length >= 6 || inflight === cur.videoId) return;
      inflight = cur.videoId;
      try {
        const tracks = await getQueryClient().fetchQuery(radioQuery({ videoId: cur.videoId }));
        if (usePlayerStore.getState().currentTrack?.videoId === cur.videoId) {
          usePlayerStore.getState().appendAutoQueue(tracks.filter((t) => t.videoId !== cur.videoId));
        }
      } catch {
        /* offline — autoplay simply stops at the end of the queue */
      } finally {
        if (inflight === cur.videoId) inflight = null;
      }
    };
    const t = setTimeout(feed, 1500);
    const off = usePlayerStore.subscribe((s, prev) => {
      if (s.currentTrack?.videoId !== prev.currentTrack?.videoId || s.autoplay !== prev.autoplay || s.queue.length !== prev.queue.length) {
        setTimeout(feed, 800);
      }
    });
    return () => {
      clearTimeout(t);
      off();
    };
  }, []);

  // ── Keyboard shortcuts ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector('.overlay')) return;
      const s = usePlayerStore.getState();
      const guest = Boolean(s.sync.sessionId && !s.sync.isHost);
      if (e.key === '/') {
        e.preventDefault();
        document.querySelector<HTMLInputElement>('#global-search')?.focus();
      } else if (e.key.toLowerCase() === 'm' && !e.shiftKey) {
        s.toggleMute();
      } else if (e.key === 'N' && e.shiftKey && !guest) {
        s.playNext();
      } else if (e.key === 'P' && e.shiftKey && !guest) {
        s.playPrev();
      } else if (e.key.toLowerCase() === 'l' && !e.shiftKey && s.currentTrack) {
        void useLibraryStore.getState().toggleLike(s.currentTrack);
      } else if (e.key === 'ArrowUp' && e.shiftKey) {
        e.preventDefault();
        s.setVolume(s.volume + 5);
      } else if (e.key === 'ArrowDown' && e.shiftKey) {
        e.preventDefault();
        s.setVolume(s.volume - 5);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return null;
}
