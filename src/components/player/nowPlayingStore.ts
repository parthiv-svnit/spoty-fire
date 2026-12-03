import { create } from 'zustand';

export type NowPlayingTab = 'queue' | 'lyrics' | 'related';

interface NowPlayingUi {
  open: boolean;
  tab: NowPlayingTab;
  show: (tab?: NowPlayingTab) => void;
  hide: () => void;
  setTab: (tab: NowPlayingTab) => void;
}

/** Full-screen "Now playing" view state (not persisted). */
export const useNowPlaying = create<NowPlayingUi>()((set) => ({
  open: false,
  tab: 'queue',
  show: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab })),
  hide: () => set({ open: false }),
  setTab: (tab) => set({ tab }),
}));
