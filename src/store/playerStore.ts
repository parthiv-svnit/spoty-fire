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
};

const HISTORY_LIMIT = 50;
const QUEUE_LIMIT = 500;

let seekCounter = 0;
const nextSeek = (time: number): SeekRequest => ({ time: Math.max(0, time), id: ++seekCounter });

const pushHistory = (history: Track[], track: Track | null) =>
  track ? [...history.filter((t) => t.videoId !== track.videoId), track].slice(-HISTORY_LIMIT) : history;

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
        const { currentTrack, history } = get();
        set({
          currentTrack: tracks[start],
          queue: tracks.slice(start + 1).slice(0, QUEUE_LIMIT),
          autoQueue: [],
          queueSource: source,
          isPlaying: true,
          history: currentTrack?.videoId === tracks[start].videoId ? history : pushHistory(history, currentTrack),
          ...(currentTrack?.videoId === tracks[start].videoId ? { seekRequest: nextSeek(0) } : {}),
        });
      },

      shufflePlay: (tracks, source = null) => {
        if (!tracks.length) return;
        const shuffled = [...tracks];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        get().playTrackList(shuffled, 0, source);
        set({ isShuffle: true });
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
      playFromAutoQueue: (index) => {
        const { autoQueue, currentTrack, history } = get();
        const track = autoQueue[index];
        if (!track) return;
        set({
          currentTrack: track,
          autoQueue: autoQueue.slice(index + 1),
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
          queue: queue.filter((_, i) => i !== index),
          history: pushHistory(history, currentTrack),
          isPlaying: true,
          ...(currentTrack?.videoId === track.videoId ? { seekRequest: nextSeek(0) } : {}),
        });
      },

      playNext: ({ auto = false } = {}) => {
        const { queue, history, currentTrack, repeatMode, isShuffle } = get();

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

        const nextIdx = isShuffle ? Math.floor(Math.random() * queue.length) : 0;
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
      clearQueue: () => set({ queue: [], queueSource: null }),

      // ── UI ────────────────────────────────────────────────────
      setExpanded: (v) => set({ isExpanded: v }),
      setRepeatMode: (m) => set({ repeatMode: m }),
      cycleRepeatMode: () =>
        set((s) => ({ repeatMode: s.repeatMode === 'off' ? 'all' : s.repeatMode === 'all' ? 'one' : 'off' })),
      toggleShuffle: () => set((s) => ({ isShuffle: !s.isShuffle })),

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
