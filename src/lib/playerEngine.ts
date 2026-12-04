/**
 * Module-level handle on the single headless YouTube player, so non-React code
 * (the store, the sync controller) can read and drive real playback.
 *
 * Precise position: the IFrame API's getCurrentTime() is only refreshed every
 * ~250 ms. But each `infoDelivery` message from the iframe also carries
 * `currentTimeLastUpdated_` — the wall-clock time (same machine clock as ours)
 * at which `currentTime` was sampled. Extrapolating from that pair gives the
 * position to within a few milliseconds at any instant.
 */

export const YT_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

interface Telemetry {
  /** media time (s) */
  time: number;
  /** wall-clock ms at which `time` was sampled */
  at: number;
  rate: number;
  state: number;
}

type StateListener = (state: number) => void;

let player: YT.Player | null = null;
let iframeWindow: Window | null = null;
let loadedVideoId: string | null = null;
let apiPromise: Promise<typeof YT> | null = null;
let telemetry: Telemetry | null = null;
let ytState: number = YT_STATE.UNSTARTED;
/** Telemetry sampled before this wall-clock time is stale (a command changed playback since). */
let staleBefore = 0;
/** Position just asked for: shown until the player reports from there (so a jump is instant). */
let pendingSeek: { time: number; at: number } | null = null;
let availableRates: number[] = [1];
let reportedVideoId: string | null = null;
let hasPlayed = false;
const stateListeners = new Set<StateListener>();
let readyResolvers: (() => void)[] = [];

function onMessage(e: MessageEvent) {
  if (!iframeWindow || e.source !== iframeWindow || typeof e.data !== 'string') return;
  if (!e.data.includes('"infoDelivery"')) return;
  let msg: { event?: string; info?: Record<string, unknown> };
  try {
    msg = JSON.parse(e.data);
  } catch {
    return;
  }
  const info = msg.info;
  if (msg.event !== 'infoDelivery' || !info) return;

  if (Array.isArray(info.availablePlaybackRates)) availableRates = (info.availablePlaybackRates as number[]).filter(Number.isFinite);
  if (typeof info.playerState === 'number') ytState = info.playerState;
  const vd = info.videoData as { video_id?: unknown } | undefined;
  if (vd && typeof vd.video_id === 'string') {
    // A new video: the previous one's position must not be extrapolated any further.
    if (vd.video_id !== reportedVideoId) telemetry = null;
    reportedVideoId = vd.video_id;
  }
  const rate = typeof info.playbackRate === 'number' ? info.playbackRate : (telemetry?.rate ?? 1);

  if (typeof info.currentTime === 'number') {
    const lu = info.currentTimeLastUpdated_;
    // Prefer the iframe's own sampling timestamp; fall back to arrival time.
    const at = typeof lu === 'number' && Math.abs(lu * 1000 - Date.now()) < 5000 ? lu * 1000 : Date.now();
    telemetry = { time: info.currentTime, at, rate, state: ytState };
  } else if (telemetry) {
    telemetry = { ...telemetry, rate, state: ytState };
  }
}

export const engine = {
  register(p: YT.Player) {
    player = p;
    loadedVideoId = null;
    reportedVideoId = null;
    telemetry = null;
    try {
      iframeWindow = p.getIframe().contentWindow;
    } catch {
      iframeWindow = null;
    }
    window.addEventListener('message', onMessage);
    readyResolvers.forEach((r) => r());
    readyResolvers = [];
  },
  /**
   * True once this page's player has actually played. Browsers (and YouTube) refuse to
   * START media in a hidden tab, but a player that has played once can load and play new
   * videos from the background.
   */
  get hasPlayed() {
    return hasPlayed;
  },
  /** Resolves once a player is registered (immediately if one already is). */
  whenReady(): Promise<void> {
    if (player) return Promise.resolve();
    return new Promise((resolve) => readyResolvers.push(resolve));
  },
  unregister() {
    window.removeEventListener('message', onMessage);
    player = null;
    iframeWindow = null;
    loadedVideoId = null;
    telemetry = null;
  },
  get player() {
    return player;
  },
  get loadedVideoId() {
    return loadedVideoId;
  },
  /** Video id the iframe itself reports as current (null until reported). */
  get reportedVideoId() {
    return reportedVideoId;
  },
  set loadedVideoId(id: string | null) {
    // Loading another video: drop the old position so the progress bar waits at 0 until
    // the new video actually plays (instead of running on while it loads).
    if (id !== loadedVideoId) {
      telemetry = null;
      pendingSeek = null;
      staleBefore = Date.now();
    }
    loadedVideoId = id;
  },

  /** Called from the player's onStateChange. */
  setState(state: number) {
    ytState = state;
    if (state === YT_STATE.PLAYING) hasPlayed = true;
    if (telemetry) telemetry = { ...telemetry, state };
    stateListeners.forEach((l) => l(state));
  },
  onState(listener: StateListener) {
    stateListeners.add(listener);
    return () => stateListeners.delete(listener);
  },

  /** Mark current telemetry as stale (call after seek / pause / play / rate commands). */
  invalidate() {
    staleBefore = Date.now();
  },

  /** A seek was requested: report `time` right away until fresh telemetry arrives. */
  markSeek(time: number) {
    staleBefore = Date.now();
    pendingSeek = { time: Math.max(0, time), at: Date.now() };
  },

  /**
   * Precise media position at wall-clock `now`, or null if no fresh sample exists
   * (e.g. right after a seek, until the iframe reports again).
   */
  precisePosition(now = Date.now()): number | null {
    const t = telemetry;
    if (!t || t.at < staleBefore || now - t.at > 3000) return null;
    if (ytState !== YT_STATE.PLAYING) return t.time;
    return t.time + ((now - t.at) / 1000) * t.rate;
  },

  /** Best-effort position: precise when possible, else the API's cached value. */
  getCurrentTime(): number {
    const precise = engine.precisePosition();
    if (precise !== null) {
      pendingSeek = null;
      return precise;
    }
    if (pendingSeek) {
      const age = Date.now() - pendingSeek.at;
      if (age < 2500) return pendingSeek.time + (ytState === YT_STATE.PLAYING ? age / 1000 : 0);
      pendingSeek = null;
    }
    try {
      return player?.getCurrentTime() ?? 0;
    } catch {
      return 0;
    }
  },
  getDuration(): number {
    try {
      return player?.getDuration() ?? 0;
    } catch {
      return 0;
    }
  },
  getState(): number {
    try {
      return player?.getPlayerState() ?? ytState;
    } catch {
      return ytState;
    }
  },
  /** Playback rates the current video supports (always includes 1). */
  get rates(): number[] {
    return availableRates.length ? availableRates : [1];
  },
  /** Run a player call, swallowing errors from a player that is mid-teardown. */
  call(fn: (p: YT.Player) => void) {
    if (!player) return;
    try {
      fn(player);
    } catch (err) {
      console.warn('[player]', err);
    }
  },
};

/** Load the YouTube IFrame API script once and resolve with `window.YT`. */
export function loadYouTubeApi(): Promise<typeof YT> {
  if (typeof window === 'undefined') return Promise.reject(new Error('YouTube API is browser-only'));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise<typeof YT>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT) resolve(window.YT);
    };
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        apiPromise = null;
        reject(new Error('Failed to load the YouTube IFrame API'));
      };
      document.head.appendChild(tag);
    }
  });
  return apiPromise;
}
