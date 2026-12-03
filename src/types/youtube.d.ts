/** Minimal typings for the subset of the YouTube IFrame Player API we use. */
export {};

declare global {
  namespace YT {
    interface PlayerVars {
      autoplay?: 0 | 1;
      controls?: 0 | 1;
      disablekb?: 0 | 1;
      enablejsapi?: 0 | 1;
      origin?: string;
      rel?: 0 | 1;
      playsinline?: 0 | 1;
      iv_load_policy?: 1 | 3;
      fs?: 0 | 1;
    }

    interface PlayerEvent {
      target: Player;
    }

    interface OnStateChangeEvent extends PlayerEvent {
      data: number;
    }

    interface OnErrorEvent extends PlayerEvent {
      data: number;
    }

    interface PlayerOptions {
      height?: string | number;
      width?: string | number;
      videoId?: string;
      host?: string;
      playerVars?: PlayerVars;
      events?: {
        onReady?: (event: PlayerEvent) => void;
        onStateChange?: (event: OnStateChangeEvent) => void;
        onError?: (event: OnErrorEvent) => void;
      };
    }

    class Player {
      constructor(element: HTMLElement | string, options: PlayerOptions);
      loadVideoById(args: { videoId: string; startSeconds?: number }): void;
      cueVideoById(args: { videoId: string; startSeconds?: number }): void;
      playVideo(): void;
      pauseVideo(): void;
      seekTo(seconds: number, allowSeekAhead: boolean): void;
      setVolume(volume: number): void;
      mute(): void;
      unMute(): void;
      getCurrentTime(): number;
      getDuration(): number;
      getPlayerState(): number;
      getIframe(): HTMLIFrameElement;
      getAvailablePlaybackRates(): number[];
      getPlaybackRate(): number;
      setPlaybackRate(rate: number): void;
      isMuted(): boolean;
      destroy(): void;
    }

    const PlayerState: {
      UNSTARTED: -1;
      ENDED: 0;
      PLAYING: 1;
      PAUSED: 2;
      BUFFERING: 3;
      CUED: 5;
    };
  }

  interface Window {
    YT?: typeof YT;
    onYouTubeIframeAPIReady?: () => void;
  }
}
