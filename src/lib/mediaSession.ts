'use client';

/**
 * Phone lock screen / notification ("now playing" bar) and background playback.
 *
 * The music plays inside YouTube's cross-origin iframe. On its own, the browser would show
 * the iframe's media session (or none) and may suspend the page in the background. A silent,
 * looping <audio> element in OUR document makes this page the media owner: the notification
 * shows our metadata, artwork, progress and controls, and the tab keeps an active media
 * session while the screen is off. It plays only while music is playing.
 */
import type { Track } from './tracks';

let keeper: HTMLAudioElement | null = null;
let wantPlaying = false;
let retryArmed = false;

/** A short silent WAV (8 kHz, 8-bit mono). >5 s so mobile browsers show media controls. */
function silentWavUrl(seconds = 10): string {
  const rate = 8000;
  const samples = rate * seconds;
  const buf = new ArrayBuffer(44 + samples);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  str(36, 'data');
  v.setUint32(40, samples, true);
  new Uint8Array(buf, 44).fill(128); // 8-bit PCM silence
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

function getKeeper(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!keeper) {
    keeper = document.createElement('audio');
    keeper.src = silentWavUrl();
    keeper.loop = true;
    keeper.preload = 'auto';
    keeper.setAttribute('playsinline', '');
    keeper.setAttribute('aria-hidden', 'true');
    keeper.style.display = 'none';
    document.body.appendChild(keeper);
  }
  return keeper;
}

/** Browsers may refuse to start audio without a user gesture: try again on the next tap / key. */
function armRetry() {
  if (retryArmed) return;
  retryArmed = true;
  const retry = () => {
    retryArmed = false;
    window.removeEventListener('pointerdown', retry, true);
    window.removeEventListener('keydown', retry, true);
    if (wantPlaying) void getKeeper()?.play().catch(() => armRetry());
  };
  window.addEventListener('pointerdown', retry, true);
  window.addEventListener('keydown', retry, true);
}

/** Keep the page's media session active while music plays (and release it when it doesn't). */
export function setBackgroundAudio(playing: boolean) {
  wantPlaying = playing;
  const el = getKeeper();
  if (!el) return;
  if (playing) {
    if (el.paused) void el.play().catch(() => armRetry());
  } else if (!el.paused) {
    el.pause();
  }
}

/** Square artwork in several sizes (YouTube Music image URLs can be resized). */
export function artworkFor(track: Track): MediaImage[] {
  const url = track.thumbnailUrl;
  if (!url) return [];
  if (/googleusercontent\.com|ggpht\.com/.test(url)) {
    const base = url.replace(/=[^/]*$/, '');
    return [96, 192, 256, 384, 512].map((n) => ({ src: `${base}=w${n}-h${n}-l90-rj`, sizes: `${n}x${n}`, type: 'image/jpeg' }));
  }
  const yt = /i\.ytimg\.com\/vi(?:_webp)?\/([\w-]{6,20})\//.exec(url);
  if (yt) {
    return [
      { src: `https://i.ytimg.com/vi/${yt[1]}/mqdefault.jpg`, sizes: '320x180', type: 'image/jpeg' },
      { src: `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' },
      { src: `https://i.ytimg.com/vi/${yt[1]}/maxresdefault.jpg`, sizes: '1280x720', type: 'image/jpeg' },
    ];
  }
  return [{ src: url, sizes: '512x512' }];
}

export function setNowPlayingMetadata(track: Track | null) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = track
      ? new MediaMetadata({
          title: track.title,
          artist: track.artists?.length ? track.artists.map((a) => a.name).join(', ') : track.channelTitle,
          album: track.album?.name ?? '',
          artwork: artworkFor(track),
        })
      : null;
  } catch {
    /* unsupported */
  }
}

/** Progress shown in the notification (and lock screen seek bar). */
export function setNowPlayingPosition(position: number, duration: number) {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  try {
    if (!(duration > 0)) {
      navigator.mediaSession.setPositionState();
      return;
    }
    navigator.mediaSession.setPositionState({
      duration,
      position: Math.min(Math.max(0, position), duration),
      playbackRate: 1,
    });
  } catch {
    /* invalid state while loading */
  }
}
