'use client';

import { useEffect } from 'react';
import { usePlayerStore } from '@/store/playerStore';
import { useUserStore } from '@/store/userStore';
import { useLibraryStore } from '@/store/libraryStore';
import { api, ApiError } from '@/lib/apiClient';
import { getQueryClient } from '@/lib/queryClient';
import { radioQuery, seekTo, skipNext, skipPrev } from '@/lib/playback';
import { engine } from '@/lib/playerEngine';
import { setLocalPause } from '@/lib/syncClient';
import { flashSeek, flashVolume } from '@/lib/hud';
import { useNowPlaying } from '@/components/player/nowPlayingStore';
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

  // ── Autoplay: always keep similar songs lined up after the queue (also after albums / playlists) ──
  useEffect(() => {
    let inflight: string | null = null;
    let lastSeed: string | null = null;
    const feed = async () => {
      const s = usePlayerStore.getState();
      const cur = s.currentTrack;
      if (!cur || !s.autoplay || (s.sync.sessionId && !s.sync.isHost)) return;
      if (s.autoQueue.length >= 8) return;
      // Seed from the end of the queue so the autoplay continues where the album / playlist ends.
      const seed = s.queue[s.queue.length - 1] ?? cur;
      if (inflight === seed.videoId || (lastSeed === seed.videoId && s.autoQueue.length > 0)) return;
      inflight = seed.videoId;
      try {
        const tracks = await getQueryClient().fetchQuery(radioQuery({ videoId: seed.videoId }));
        const now = usePlayerStore.getState();
        if (!now.currentTrack || !now.autoplay) return;
        lastSeed = seed.videoId;
        // Radio from a song starts with that song; similar songs follow.
        now.appendAutoQueue(tracks.filter((t) => t.videoId !== seed.videoId));
      } catch {
        /* offline — autoplay simply stops at the end of the queue */
      } finally {
        if (inflight === seed.videoId) inflight = null;
      }
    };
    const t = setTimeout(feed, 600);
    const off = usePlayerStore.subscribe((s, prev) => {
      const queueEnd = s.queue[s.queue.length - 1]?.videoId;
      const prevEnd = prev.queue[prev.queue.length - 1]?.videoId;
      if (s.autoQueue.length === 0 && prev.autoQueue.length > 0) lastSeed = null; // a new list started
      if (
        s.currentTrack?.videoId !== prev.currentTrack?.videoId || s.autoplay !== prev.autoplay ||
        queueEnd !== prevEnd || s.autoQueue.length !== prev.autoQueue.length
      ) {
        setTimeout(feed, 250);
      }
    });
    return () => {
      clearTimeout(t);
      off();
    };
  }, []);

  // ── Keyboard shortcuts (listed in Settings) ──
  // Physical keys (e.code), so Caps Lock and keyboard layouts don't matter. Room guests are
  // routed through the permission-aware helpers (the host's player, or "not allowed").
  useEffect(() => {
    const TYPING = /^(TEXTAREA|SELECT)$/;
    const NON_TEXT_INPUT = /^(range|checkbox|radio|button|submit|reset|color|file)$/;
    /** Controls where Space / arrows already mean something (keep their native behaviour). */
    const OWN_KEYS = '[role="row"], [role="switch"], [role="checkbox"], [role="menuitem"], [role="option"], [role="tab"], [role="slider"]';
    let swallowSpaceUp = false;
    /** Rapid ←/→ presses add up (the player reports the new position only after a moment). */
    let lastSeek: { t: number; at: number; id: string } | null = null;

    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || TYPING.test(el.tagName))) return;
      if (el instanceof HTMLInputElement && !NON_TEXT_INPUT.test(el.type)) return;
      // Dialogs and menus handle their own keys.
      if (document.querySelector('.overlay, .menu')) return;
      const s = usePlayerStore.getState();
      const guest = Boolean(s.sync.sessionId && !s.sync.isHost);
      const isRange = el instanceof HTMLInputElement && el.type === 'range';
      const done = () => e.preventDefault();

      switch (e.code) {
        case 'Space':
        case 'KeyK': {
          if (e.shiftKey || !s.currentTrack) return;
          if (e.code === 'Space' && el?.closest(OWN_KEYS)) return;
          done();
          // Stop a focused button from also "clicking" on keyup.
          swallowSpaceUp = e.code === 'Space';
          if (guest) setLocalPause(!s.sync.localPaused);
          else s.togglePlay();
          return;
        }
        case 'KeyN':
          if (!e.shiftKey || !s.currentTrack) return;
          done();
          skipNext();
          return;
        case 'KeyP':
          if (!e.shiftKey || !s.currentTrack) return;
          done();
          skipPrev();
          return;
        case 'ArrowLeft':
        case 'ArrowRight': {
          // On a focused slider the arrows move that slider.
          if (isRange || e.shiftKey || !s.currentTrack || el?.closest(OWN_KEYS)) return;
          done();
          const d = engine.getDuration();
          const id = s.currentTrack.videoId;
          const from = lastSeek && lastSeek.id === id && Date.now() - lastSeek.at < 1200 ? lastSeek.t : engine.getCurrentTime();
          const raw = from + (e.code === 'ArrowRight' ? 10 : -10);
          const t = Math.max(0, d > 0 ? Math.min(raw, d - 1) : raw);
          lastSeek = { t, at: Date.now(), id };
          if (guest && !s.sync.perms.playback) return;
          seekTo(t);
          flashSeek(t, e.code === 'ArrowRight' ? 10 : -10);
          return;
        }
        case 'ArrowUp':
        case 'ArrowDown':
          if (!e.shiftKey) return;
          done();
          s.setVolume(s.volume + (e.code === 'ArrowUp' ? 5 : -5));
          if (s.isMuted && e.code === 'ArrowUp') s.toggleMute();
          flashVolume();
          return;
        case 'KeyM':
          if (e.shiftKey) return;
          done();
          s.toggleMute();
          flashVolume();
          return;
        case 'KeyL':
          if (e.shiftKey || !s.currentTrack) return;
          done();
          void useLibraryStore.getState().toggleLike(s.currentTrack);
          return;
        case 'KeyS':
          if (e.shiftKey || guest) return;
          done();
          s.toggleShuffle();
          return;
        case 'KeyR': {
          if (e.shiftKey || guest) return;
          done();
          s.cycleRepeatMode();
          return;
        }
        case 'KeyQ':
          if (e.shiftKey || !s.currentTrack) return;
          done();
          if (useNowPlaying.getState().open) useNowPlaying.getState().hide();
          else useNowPlaying.getState().show('queue');
          return;
        case 'Slash':
          if (e.shiftKey) return;
          done();
          document.querySelector<HTMLInputElement>('#global-search')?.focus();
          return;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && swallowSpaceUp) {
        swallowSpaceUp = false;
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, []);

  return null;
}
