import { create } from 'zustand';

export type NowPlayingTab = 'queue' | 'lyrics' | 'related';

interface NowPlayingUi {
  open: boolean;
  tab: NowPlayingTab;
  /** phones: the tab panel is a bottom sheet over the player; is it pulled up? */
  sheet: boolean;
  /** open the view; with a tab, also show that tab (as a sheet on phones) */
  show: (tab?: NowPlayingTab) => void;
  hide: () => void;
  setTab: (tab: NowPlayingTab) => void;
  setSheet: (open: boolean) => void;
}

/** Full-screen "Now playing" view state (not persisted). */
export const useNowPlaying = create<NowPlayingUi>()((set) => ({
  open: false,
  tab: 'queue',
  sheet: false,
  show: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab, sheet: Boolean(tab) })),
  hide: () => set({ open: false, sheet: false }),
  setTab: (tab) => set({ tab, sheet: true }),
  setSheet: (sheet) => set({ sheet }),
}));
