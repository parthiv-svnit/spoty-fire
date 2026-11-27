import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface Track {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export interface SyncState {
  sessionId: string | null;
  isHost: boolean;
  pin: string | null;
  connectedPeers: number;
  clockOffset: number; // ms, local → server correction
  connectionQuality: 'connected' | 'syncing' | 'reconnecting' | 'disconnected';
}

interface PlayerState {
  // ── Playback ─────────────────────────────────────────────────
  currentTrack: Track | null;
  queue: Track[];
  history: Track[];
  isPlaying: boolean;
  isMuted: boolean;
  volume: number;       // 0–100
  currentTime: number;  // seconds (used to seek IFrame)

  // ── UI state ──────────────────────────────────────────────────
  isExpanded: boolean;  // full-screen now-playing view
  repeatMode: RepeatMode;
  isShuffle: boolean;

  // ── Sync ──────────────────────────────────────────────────────
  sync: SyncState;

  // ── Playback actions ──────────────────────────────────────────
  setTrack: (track: Track) => void;
  playNext: () => void;
  playPrev: () => void;
  togglePlay: () => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setCurrentTime: (t: number) => void;
  setIsPlaying: (v: boolean) => void;

  // ── Queue actions ─────────────────────────────────────────────
  addToQueue: (track: Track) => void;
  addToQueueNext: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (from: number, to: number) => void;
  clearQueue: () => void;

  // ── UI actions ────────────────────────────────────────────────
  setExpanded: (v: boolean) => void;
  setRepeatMode: (m: RepeatMode) => void;
  toggleShuffle: () => void;

  // ── Sync actions ──────────────────────────────────────────────
  setSync: (s: Partial<SyncState>) => void;
  clearSync: () => void;
}

const DEFAULT_SYNC: SyncState = {
  sessionId: null,
  isHost: false,
  pin: null,
  connectedPeers: 0,
  clockOffset: 0,
  connectionQuality: 'disconnected',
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
      currentTime: 0,
      isExpanded: false,
      repeatMode: 'off',
      isShuffle: false,
      sync: DEFAULT_SYNC,

      // ── Playback ────────────────────────────────────────────────
      setTrack: (track) => {
        const { currentTrack, history } = get();
        // Push current to history before switching
        const newHistory = currentTrack
          ? [...history.slice(-49), currentTrack]
          : history;
        set({ currentTrack: track, isPlaying: true, currentTime: 0, history: newHistory });
      },

      playNext: () => {
        const { queue, history, currentTrack, repeatMode, isShuffle } = get();

        // Repeat one — just restart
        if (repeatMode === 'one' && currentTrack) {
          set({ currentTime: 0, isPlaying: true });
          return;
        }

        if (queue.length === 0) {
          // Repeat all from history
          if (repeatMode === 'all' && history.length > 0) {
            const next = history[history.length - 1];
            set({ currentTrack: next, isPlaying: true, currentTime: 0 });
          } else {
            set({ isPlaying: false });
          }
          return;
        }

        let nextIdx = 0;
        if (isShuffle) {
          nextIdx = Math.floor(Math.random() * queue.length);
        }
        const next = queue[nextIdx];
        const newQueue = queue.filter((_, i) => i !== nextIdx);
        const newHistory = currentTrack
          ? [...history.slice(-49), currentTrack]
          : history;
        set({ currentTrack: next, queue: newQueue, history: newHistory, isPlaying: true, currentTime: 0 });
      },

      playPrev: () => {
        const { history, currentTrack, queue } = get();
        if (history.length === 0) return;
        const prev = history[history.length - 1];
        const newHistory = history.slice(0, -1);
        const newQueue = currentTrack ? [currentTrack, ...queue] : queue;
        set({ currentTrack: prev, history: newHistory, queue: newQueue, isPlaying: true, currentTime: 0 });
      },

      togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),
      setIsPlaying: (v) => set({ isPlaying: v }),
      setVolume: (v) => set({ volume: v, isMuted: v === 0 }),
      toggleMute: () => set((s) => ({ isMuted: !s.isMuted })),
      setCurrentTime: (t) => set({ currentTime: t }),

      // ── Queue ─────────────────────────────────────────────────
      addToQueue: (track) =>
        set((s) => ({ queue: [...s.queue, track] })),

      addToQueueNext: (track) =>
        set((s) => ({ queue: [track, ...s.queue] })),

      removeFromQueue: (index) =>
        set((s) => ({ queue: s.queue.filter((_, i) => i !== index) })),

      reorderQueue: (from, to) =>
        set((s) => {
          const q = [...s.queue];
          const [item] = q.splice(from, 1);
          q.splice(to, 0, item);
          return { queue: q };
        }),

      clearQueue: () => set({ queue: [] }),

      // ── UI ────────────────────────────────────────────────────
      setExpanded: (v) => set({ isExpanded: v }),
      setRepeatMode: (m) => set({ repeatMode: m }),
      toggleShuffle: () => set((s) => ({ isShuffle: !s.isShuffle })),

      // ── Sync ──────────────────────────────────────────────────
      setSync: (s) =>
        set((state) => ({ sync: { ...state.sync, ...s } })),
      clearSync: () => set({ sync: DEFAULT_SYNC }),
    }),
    {
      name: 'sf-player-v2',
      partialize: (s) => ({
        volume: s.volume,
        isMuted: s.isMuted,
        repeatMode: s.repeatMode,
        isShuffle: s.isShuffle,
        queue: s.queue,
        history: s.history.slice(-20), // keep last 20 in history
      }),
    }
  )
);
