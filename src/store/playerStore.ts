import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Track } from '@/lib/tracks';
import { engine } from '@/lib/playerEngine';

export type { Track };
export type RepeatMode = 'off' | 'all' | 'one';
export type ConnectionQuality = 'connected' | 'syncing' | 'reconnecting' | 'disconnected';

export type SyncStatus = 'idle' | 'preparing' | 'in-sync' | 'correcting' | 'buffering' | 'waiting' | 'paused';

export interface PeerStat {
  id: string;
  name: string;
  /** signed playback offset vs. the host timeline, ms (negative = behind) */
  driftMs: number | null;
  rttMs: number;
  status: SyncStatus;
  /** paused on that device only (by the guest or the host) */
  localPaused: boolean;
  /** that device's volume 0–100 (null until reported) */
  volume: number | null;
  muted: boolean;
  avatarUrl?: string | null;
  joinedAt?: number;
  /** what the host lets this guest change */
  perms?: RoomPerms;
}

/** Per-guest permissions in a listen-together room (granted by the host). */
export interface RoomPerms {
  /** see the queue, autoplay and played songs (on by default; the host can hide them) */
  view: boolean;
  /** add, remove, reorder songs; clear the queue; autoplay on/off */
  queue: boolean;
  /** play any song, skip, go back, seek, pause / resume the room */
  playback: boolean;
}

/** A guest's permissions until the host changes them: see everything, change nothing. */
export const DEFAULT_PERMS: RoomPerms = { view: true, queue: false, playback: false };

/** The host's play order, mirrored to every guest. */
export interface RoomQueue {
  history: Track[];
  current: Track | null;
  queue: Track[];
  autoQueue: Track[];
  autoplay: boolean;
  source: string | null;
}

export interface SyncState {
  sessionId: string | null;
  isHost: boolean;
  pin: string | null;
  connectedPeers: number;
  clockOffset: number; // ms to ADD to local time to get server time
  rtt: number; // ms, best recent round-trip to the sync server
  connectionQuality: ConnectionQuality;
  /** this device's measured offset from the shared timeline (ms), null if unknown */
  driftMs: number | null;
  status: SyncStatus;
  /** host only: live stats reported by each guest */
  peers: PeerStat[];
  /** guest only: playback paused on this device while staying in the room */
  localPaused: boolean;
  /** guest only: what the host lets this device change */
  perms: RoomPerms;
  /** guest only: the host's queue */
  roomQueue: RoomQueue | null;
}

export interface QueuePos {
  /** past = already played (history), queue = up next, auto = autoplay suggestions */
  list: 'past' | 'queue' | 'auto';
  index: number;
}

export interface SeekRequest {
  time: number;
  id: number;
}

interface PlayerState {
  // ── Playback ─────────────────────────────────────────────────
  currentTrack: Track | null;
  queue: Track[];
  history: Track[];
  isPlaying: boolean;
  isMuted: boolean;
  volume: number; // 0–100
  /** Latest seek command for the player; `id` changes on every request. */
  seekRequest: SeekRequest | null;

  /** Similar songs that play after the queue runs out (YouTube Music "Autoplay"). */
  autoQueue: Track[];
  autoplay: boolean;
  /** Where the current queue came from, e.g. "Album · After Hours" (shown in Up next). */
  queueSource: string | null;

  // ── UI ────────────────────────────────────────────────────────
  isExpanded: boolean;
  repeatMode: RepeatMode;
  isShuffle: boolean;
  /** while shuffle is on: the upcoming songs in their original order (restored when it's turned off) */
  unshuffled: Track[] | null;

  // ── Sync ──────────────────────────────────────────────────────
  sync: SyncState;
  socketConnected: boolean;
  /** Per-device audio output delay compensation (ms), e.g. for Bluetooth speakers. */
  outputOffsetMs: number;

  // ── Playback actions ──────────────────────────────────────────
  setTrack: (track: Track) => void;
  playTrackList: (tracks: Track[], startIndex?: number, source?: string | null) => void;
  /** Play `tracks` shuffled (turns shuffle on). */
  shufflePlay: (tracks: Track[], source?: string | null) => void;
  /** Swap a track that can't be played for another version (same position, same metadata). */
  replaceTrack: (videoId: string, replacement: Track) => void;
  setAutoQueue: (tracks: Track[]) => void;
  appendAutoQueue: (tracks: Track[]) => void;
  toggleAutoplay: () => void;
  playFromAutoQueue: (index: number) => void;
  playFromQueue: (index: number) => void;
  /** Jump back to a previously played song; everything after it returns to the queue. */
  playFromHistory: (index: number) => void;
  playNext: (opts?: { auto?: boolean }) => void;
  playPrev: () => void;
  togglePlay: () => void;
  setIsPlaying: (v: boolean) => void;
  seek: (time: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  /** Guest-only: adopt the host's track without touching the guest's queue. */
  loadRemoteTrack: (track: Track, isPlaying: boolean) => void;

  // ── Queue actions ─────────────────────────────────────────────
  addToQueue: (track: Track | Track[]) => void;
  addToQueueNext: (track: Track | Track[]) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (from: number, to: number) => void;
  /** Move a song within / between the queue and the autoplay list (drag and drop). */
  moveQueueItem: (from: QueuePos, to: QueuePos) => void;
  /** Remove a song from the already-played part of the list. */
  removeFromHistory: (index: number) => void;
  removeFromAutoQueue: (index: number) => void;
  clearQueue: () => void;

  // ── UI actions ────────────────────────────────────────────────
  setExpanded: (v: boolean) => void;
  setRepeatMode: (m: RepeatMode) => void;
  cycleRepeatMode: () => void;
  toggleShuffle: () => void;

  // ── Sync actions ──────────────────────────────────────────────
  setSync: (s: Partial<SyncState>) => void;
  clearSync: () => void;
  setSocketConnected: (v: boolean) => void;
  setOutputOffset: (ms: number) => void;
}

export const DEFAULT_SYNC: SyncState = {
  sessionId: null,
  isHost: false,
  pin: null,
  connectedPeers: 0,
  clockOffset: 0,
  rtt: 0,
  connectionQuality: 'disconnected',
  driftMs: null,
  status: 'idle',
  peers: [],
  localPaused: false,
  perms: DEFAULT_PERMS,
  roomQueue: null,
};

const HISTORY_LIMIT = 50;
const QUEUE_LIMIT = 500;

let seekCounter = 0;
const nextSeek = (time: number): SeekRequest => ({ time: Math.max(0, time), id: ++seekCounter });

const pushHistory = (history: Track[], track: Track | null) =>
  track ? [...history.filter((t) => t.videoId !== track.videoId), track].slice(-HISTORY_LIMIT) : history;

/** Append several tracks (oldest first) to the history, like playing through them. */
const pushHistoryMany = (history: Track[], tracks: (Track | null)[]) => tracks.reduce((h, t) => pushHistory(h, t), history);

function shuffled<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Shuffle off: put the upcoming songs back in their original order. Songs added while
 * shuffled ("Play next" at the front, "Add to queue" later) keep their place around them.
 */
function unshuffle(queue: Track[], original: Track[]): Track[] {
  const left = new Map<string, number>();
  for (const t of queue) left.set(t.videoId, (left.get(t.videoId) ?? 0) + 1);
  const restored: Track[] = [];
  for (const t of original) {
    const n = left.get(t.videoId) ?? 0;
    if (n > 0) {
      restored.push(t);
      left.set(t.videoId, n - 1);
    }
  }
  const origIds = new Set(original.map((t) => t.videoId));
  const firstOriginal = queue.findIndex((t) => origIds.has(t.videoId));
  const added = (from: number, to: number) => queue.slice(from, to).filter((t) => !origIds.has(t.videoId));
  if (firstOriginal === -1) return queue;
  return [...added(0, firstOriginal), ...restored, ...added(firstOriginal, queue.length)];
}

const dedupe = (tracks: Track[]) => {
  const seen = new Set<string>();
  return tracks.filter((t) => (seen.has(t.videoId) ? false : (seen.add(t.videoId), true)));
};

export const usePlayerStore = create<PlayerState>()(
  persist(
    (set, get) => ({
      currentTrack: null,
      queue: [],
      history: [],
      isPlaying: false,
      isMuted: false,
      volume: 80,
      seekRequest: null,
      autoQueue: [],
      autoplay: true,
      queueSource: null,
      isExpanded: false,
      repeatMode: 'off',
      isShuffle: false,
      unshuffled: null,
      sync: DEFAULT_SYNC,
      socketConnected: false,
      outputOffsetMs: 0,

      // ── Playback ────────────────────────────────────────────────
      setTrack: (track) => {
        const { currentTrack, history } = get();
        if (currentTrack?.videoId === track.videoId) {
          // Re-selecting the current track restarts it.
          set({ isPlaying: true, seekRequest: nextSeek(0) });
          return;
        }
        set({ currentTrack: track, isPlaying: true, history: pushHistory(history, currentTrack), autoQueue: [] });
      },

      playTrackList: (tracks, startIndex = 0, source = null) => {
        if (tracks.length === 0) return;
        const start = Math.min(Math.max(startIndex, 0), tracks.length - 1);
        const { currentTrack, history, isShuffle } = get();
        if (isShuffle) {
          // Shuffle on: the picked song plays, every other song of the list follows in random order.
          const rest = tracks.filter((_, i) => i !== start).slice(0, QUEUE_LIMIT);
          set({
            currentTrack: tracks[start],
            queue: shuffled(rest),
            unshuffled: rest,
            autoQueue: [],
            queueSource: source,
            isPlaying: true,
            history: currentTrack?.videoId === tracks[start].videoId ? history : [],
            ...(currentTrack?.videoId === tracks[start].videoId ? { seekRequest: nextSeek(0) } : {}),
          });
          return;
        }
        set({
          unshuffled: null,
          currentTrack: tracks[start],
          queue: tracks.slice(start + 1).slice(0, QUEUE_LIMIT),
          autoQueue: [],
          queueSource: source,
          isPlaying: true,
          // A new list replaces the old one (like YouTube Music): songs before the one picked are
          // its "already played" part; re-picking the current song keeps the list's past.
          history: currentTrack?.videoId === tracks[start].videoId && start === 0 ? history : pushHistoryMany([], tracks.slice(0, start)),
          ...(currentTrack?.videoId === tracks[start].videoId ? { seekRequest: nextSeek(0) } : {}),
        });
      },

      shufflePlay: (tracks, source = null) => {
        if (!tracks.length) return;
        set({ isShuffle: true });
        // A random first song; the rest follow shuffled (original order kept for "shuffle off").
        get().playTrackList(tracks, Math.floor(Math.random() * tracks.length), source);
      },

      replaceTrack: (videoId, replacement) => {
        const { currentTrack, queue } = get();
        const merge = (t: Track): Track => ({ ...t, videoId: replacement.videoId, thumbnailUrl: t.thumbnailUrl || replacement.thumbnailUrl, kind: replacement.kind });
        set({
          currentTrack: currentTrack?.videoId === videoId ? merge(currentTrack) : currentTrack,
          queue: queue.map((t) => (t.videoId === videoId ? merge(t) : t)),
        });
      },

      setAutoQueue: (tracks) => set({ autoQueue: dedupe(tracks).slice(0, 100) }),
      appendAutoQueue: (tracks) =>
        set((s) => {
          const taken = new Set([s.currentTrack?.videoId, ...s.queue.map((t) => t.videoId), ...s.autoQueue.map((t) => t.videoId), ...s.history.slice(-30).map((t) => t.videoId)]);
          return { autoQueue: [...s.autoQueue, ...tracks.filter((t) => !taken.has(t.videoId))].slice(0, 100) };
        }),
      toggleAutoplay: () => set((s) => ({ autoplay: !s.autoplay })),
      // One linear list (history · current · queue · autoplay): jumping ahead moves everything
      // in between to "previously played", in order — nothing disappears.
      // An autoplay song slots in right after the current one and plays; the queue keeps its
      // order after it and the other autoplay suggestions stay where they are.
      playFromAutoQueue: (index) => {
        const { autoQueue, currentTrack, history } = get();
        const track = autoQueue[index];
        if (!track) return;
        set({
          currentTrack: track,
          autoQueue: autoQueue.filter((_, i) => i !== index),
          history: pushHistory(history, currentTrack),
          isPlaying: true,
        });
      },

      playFromQueue: (index) => {
        const { queue, currentTrack, history } = get();
        const track = queue[index];
        if (!track) return;
        set({
          currentTrack: track,
          queue: queue.slice(index + 1),
          history: pushHistoryMany(history, [currentTrack, ...queue.slice(0, index)]),
          isPlaying: true,
          ...(currentTrack?.videoId === track.videoId ? { seekRequest: nextSeek(0) } : {}),
        });
      },

      playFromHistory: (index) => {
        const { queue, currentTrack, history } = get();
        const track = history[index];
        if (!track) return;
        const after = [...history.slice(index + 1), ...(currentTrack ? [currentTrack] : [])];
        set({
          currentTrack: track,
          history: history.slice(0, index),
          queue: [...after, ...queue].slice(0, QUEUE_LIMIT),
          isPlaying: true,
        });
      },

      playNext: ({ auto = false } = {}) => {
        const { queue, history, currentTrack, repeatMode } = get();

        // Repeat-one only applies when a track finishes on its own.
        if (auto && repeatMode === 'one' && currentTrack) {
          set({ isPlaying: true, seekRequest: nextSeek(0) });
          return;
        }

        if (queue.length === 0) {
          const { autoQueue, autoplay } = get();
          if (repeatMode === 'off' && autoplay && autoQueue.length) {
            const [next, ...rest] = autoQueue;
            set({ currentTrack: next, autoQueue: rest, history: pushHistory(history, currentTrack), isPlaying: true });
            return;
          }
          if (repeatMode !== 'off' && currentTrack) {
            // Repeat-all: loop everything played this session, oldest first.
            const loop = dedupe([...history, currentTrack]);
            if (loop.length === 1) {
              set({ isPlaying: true, seekRequest: nextSeek(0) });
              return;
            }
            const [next, ...rest] = loop.filter((t) => t.videoId !== currentTrack.videoId).concat(currentTrack);
            set({ currentTrack: next, queue: rest, history: pushHistory(history, currentTrack), isPlaying: true });
            return;
          }
          if (auto) set({ isPlaying: false });
          return;
        }

        // Shuffle already randomised the queue's order, so "next" is always the next row.
        const nextIdx = 0;
        const next = queue[nextIdx];
        set({
          currentTrack: next,
          queue: queue.filter((_, i) => i !== nextIdx),
          history: pushHistory(history, currentTrack),
          isPlaying: true,
          ...(currentTrack?.videoId === next.videoId ? { seekRequest: nextSeek(0) } : {}),
        });
      },

      playPrev: () => {
        const { history, currentTrack, queue } = get();
        // Like most players: past 3 seconds, "previous" restarts the current track.
        if (currentTrack && (engine.getCurrentTime() > 3 || history.length === 0)) {
          set({ seekRequest: nextSeek(0) });
          return;
        }
        if (history.length === 0) return;
        const prev = history[history.length - 1];
        set({
          currentTrack: prev,
          history: history.slice(0, -1),
          queue: currentTrack ? [currentTrack, ...queue] : queue,
          isPlaying: true,
        });
      },

      togglePlay: () => {
        if (!get().currentTrack) return;
        set((s) => ({ isPlaying: !s.isPlaying }));
      },
      setIsPlaying: (v) => set({ isPlaying: v }),
      seek: (time) => set({ seekRequest: nextSeek(time) }),
      setVolume: (v) => {
        const volume = Math.min(100, Math.max(0, Math.round(v)));
        set({ volume, isMuted: volume === 0 });
      },
      toggleMute: () =>
        set((s) => (s.isMuted && s.volume === 0 ? { isMuted: false, volume: 50 } : { isMuted: !s.isMuted })),

      loadRemoteTrack: (track, isPlaying) => {
        const { currentTrack, history } = get();
        if (currentTrack?.videoId === track.videoId) {
          set({ isPlaying });
          return;
        }
        set({ currentTrack: track, isPlaying, history: pushHistory(history, currentTrack) });
      },

      // ── Queue ─────────────────────────────────────────────────
      addToQueue: (track) =>
        set((s) => {
          const list = Array.isArray(track) ? track : [track];
          if (!s.currentTrack && list.length) {
            return { currentTrack: list[0], queue: [...s.queue, ...list.slice(1)].slice(0, QUEUE_LIMIT), isPlaying: true };
          }
          return { queue: [...s.queue, ...list].slice(0, QUEUE_LIMIT) };
        }),
      addToQueueNext: (track) =>
        set((s) => {
          const list = Array.isArray(track) ? track : [track];
          if (!s.currentTrack && list.length) {
            return { currentTrack: list[0], queue: [...list.slice(1), ...s.queue].slice(0, QUEUE_LIMIT), isPlaying: true };
          }
          return { queue: [...list, ...s.queue].slice(0, QUEUE_LIMIT) };
        }),
      removeFromQueue: (index) => set((s) => ({ queue: s.queue.filter((_, i) => i !== index) })),
      reorderQueue: (from, to) =>
        set((s) => {
          if (from === to || from < 0 || from >= s.queue.length) return {};
          const q = [...s.queue];
          const [item] = q.splice(from, 1);
          q.splice(Math.min(Math.max(to, 0), q.length), 0, item);
          return { queue: q };
        }),
      moveQueueItem: (from, to) =>
        set((s) => {
          const lists = { past: [...s.history], queue: [...s.queue], auto: [...s.autoQueue] };
          const src = lists[from.list];
          if (from.index < 0 || from.index >= src.length) return {};
          const [item] = src.splice(from.index, 1);
          const dst = lists[to.list];
          dst.splice(Math.min(Math.max(to.index, 0), dst.length), 0, item);
          return { history: lists.past.slice(-HISTORY_LIMIT), queue: lists.queue.slice(0, QUEUE_LIMIT), autoQueue: lists.auto };
        }),
      removeFromHistory: (index) => set((s) => ({ history: s.history.filter((_, i) => i !== index) })),
      removeFromAutoQueue: (index) => set((s) => ({ autoQueue: s.autoQueue.filter((_, i) => i !== index) })),
      clearQueue: () => set({ queue: [], queueSource: null, unshuffled: null }),

      // ── UI ────────────────────────────────────────────────────
      setExpanded: (v) => set({ isExpanded: v }),
      setRepeatMode: (m) => set({ repeatMode: m }),
      cycleRepeatMode: () =>
        set((s) => ({ repeatMode: s.repeatMode === 'off' ? 'all' : s.repeatMode === 'all' ? 'one' : 'off' })),
      toggleShuffle: () =>
        set((s) =>
          s.isShuffle
            ? { isShuffle: false, queue: s.unshuffled ? unshuffle(s.queue, s.unshuffled) : s.queue, unshuffled: null }
            : { isShuffle: true, unshuffled: s.queue, queue: shuffled(s.queue) },
        ),

      // ── Sync ──────────────────────────────────────────────────
      setSync: (s) => set((state) => ({ sync: { ...state.sync, ...s } })),
      clearSync: () =>
        set((state) => ({
          sync: {
            ...DEFAULT_SYNC,
            // keep clock calibration + connection info; only the session is cleared
            clockOffset: state.sync.clockOffset,
            rtt: state.sync.rtt,
            connectionQuality: state.socketConnected ? 'connected' : 'disconnected',
          },
        })),
      setSocketConnected: (v) => set({ socketConnected: v }),
      setOutputOffset: (ms) => set({ outputOffsetMs: Math.max(-500, Math.min(500, Math.round(ms))) }),
    }),
    {
      name: 'sf-player-v2',
      version: 4,
      storage: createJSONStorage(() => localStorage),
      // Hydrated manually after mount (see Providers) so SSR and first client render match.
      skipHydration: true,
      partialize: (s) => ({
        volume: s.volume,
        isMuted: s.isMuted,
        repeatMode: s.repeatMode,
        isShuffle: s.isShuffle,
        unshuffled: s.unshuffled,
        queue: s.queue,
        history: s.history.slice(-20),
        outputOffsetMs: s.outputOffsetMs,
        autoplay: s.autoplay,
        currentTrack: s.currentTrack,
        queueSource: s.queueSource,
      }),
      migrate: (persisted) => persisted as PlayerState,
    },
  ),
);
