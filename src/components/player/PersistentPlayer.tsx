'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useShallow } from 'zustand/react/shallow';
import {
  ChevronUp, ListMusic, Mic2, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume1, Volume2, VolumeX,
} from 'lucide-react';
import { usePlayerStore } from '@/store/playerStore';
import { engine, loadYouTubeApi, YT_STATE } from '@/lib/playerEngine';
import { initSync, setLocalPause } from '@/lib/syncClient';
import { syncController } from '@/lib/syncController';
import { api } from '@/lib/apiClient';
import { toast } from '@/components/ui/Toaster';
import { Artwork } from '@/components/ui/Artwork';
import { ArtistLinks } from '@/components/music/ArtistLinks';
import { LikeButton } from '@/components/music/LikeButton';
import type { Track } from '@/lib/music/types';
import { NowPlaying } from './NowPlaying';
import { SeekBar, formatTime } from './SeekBar';
import { useNowPlaying } from './nowPlayingStore';

/** Errors that mean "this upload can't play here" (not found / private / embedding blocked). */
const UNPLAYABLE = new Set([2, 5, 100, 101, 150, 152, 153]);
const UNPLAYABLE_ERRORS: Record<number, string> = {
  2: 'This song can’t be played',
  5: 'This song can’t be played in the browser',
  100: 'This song is no longer available',
  101: 'This song can’t be played here',
  150: 'This song can’t be played here',
};

/** Per title: versions already tried for a song whose upload blocks embedding (this session). */
const triedAlternatives = new Map<string, string[]>();
const ALT_KEY = 'sf-embed-alternatives';

/** Remembered "blocked upload → playable version" pairs (this device). */
function rememberedAlternative(videoId: string): Track | null {
  try {
    const map = JSON.parse(localStorage.getItem(ALT_KEY) ?? '{}') as Record<string, Track>;
    return map[videoId] ?? null;
  } catch {
    return null;
  }
}
function rememberAlternative(blockedId: string, alt: Track) {
  try {
    const map = JSON.parse(localStorage.getItem(ALT_KEY) ?? '{}') as Record<string, Track>;
    map[blockedId] = alt;
    const keys = Object.keys(map);
    for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete map[k];
    localStorage.setItem(ALT_KEY, JSON.stringify(map));
  } catch {
    /* storage unavailable */
  }
}

/** Videos whose error is already being handled (YouTube can fire onError more than once). */
const handlingError = new Set<string>();
/** Unplayable songs in a row — stop instead of racing through the whole queue. */
let consecutiveFailures = 0;

async function recoverBlocked(track: Track): Promise<boolean> {
  const tried = triedAlternatives.get(track.title) ?? [];
  if (tried.length >= 3) return false;
  triedAlternatives.set(track.title, [...tried, track.videoId]);
  try {
    const params = new URLSearchParams({
      videoId: track.videoId,
      title: track.title,
      artist: track.artists?.[0]?.name ?? track.channelTitle,
      exclude: tried.join(','),
    });
    const { track: alt } = await api<{ track: Track | null }>(`/api/music/alternative?${params}`);
    if (!alt) return false;
    const s = usePlayerStore.getState();
    if (s.currentTrack?.videoId !== track.videoId) return true;
    // Remember for the original upload, so next time it switches before even trying.
    rememberAlternative(tried[0] ?? track.videoId, alt);
    engine.loadedVideoId = null;
    s.replaceTrack(track.videoId, alt);
    s.setIsPlaying(true);
    return true;
  } catch {
    return false;
  }
}

export function VolumeControl({ width = 110 }: { width?: number }) {
  const { volume, isMuted, setVolume, toggleMute } = usePlayerStore(
    useShallow((s) => ({ volume: s.volume, isMuted: s.isMuted, setVolume: s.setVolume, toggleMute: s.toggleMute })),
  );
  const shown = isMuted ? 0 : volume;
  const Icon = shown === 0 ? VolumeX : shown < 50 ? Volume1 : Volume2;
  return (
    <div className="volume" style={{ width: width + 40 }}>
      <button type="button" className="icon-btn sm" onClick={toggleMute} aria-label={isMuted ? 'Unmute' : 'Mute'} title={isMuted ? 'Unmute (M)' : 'Mute (M)'}>
        <Icon size={19} />
      </button>
      <input
        type="range"
        className="range"
        aria-label="Volume"
        min={0}
        max={100}
        value={shown}
        onChange={(e) => setVolume(parseInt(e.target.value, 10))}
        onWheel={(e) => setVolume(volume + (e.deltaY < 0 ? 5 : -5))}
        style={{ ['--fill' as string]: `${shown}%`, width }}
      />
    </div>
  );
}

export function PersistentPlayer() {
  const {
    currentTrack, isPlaying, isMuted, volume, seekRequest, queueLength, sync, repeatMode, isShuffle,
    togglePlay, seek, playNext, playPrev, cycleRepeatMode, toggleShuffle,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack, isPlaying: s.isPlaying, isMuted: s.isMuted, volume: s.volume,
      seekRequest: s.seekRequest, queueLength: s.queue.length + s.autoQueue.length, sync: s.sync,
      repeatMode: s.repeatMode, isShuffle: s.isShuffle,
      togglePlay: s.togglePlay, seek: s.seek, playNext: s.playNext, playPrev: s.playPrev,
      cycleRepeatMode: s.cycleRepeatMode, toggleShuffle: s.toggleShuffle,
    })),
  );
  const showNowPlaying = useNowPlaying((s) => s.show);
  const npOpen = useNowPlaying((s) => s.open);
  const npTab = useNowPlaying((s) => s.tab);

  const [ready, setReady] = useState(false);
  const [apiFailed, setApiFailed] = useState(false);
  const [displayTime, setDisplayTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [ytState, setYtState] = useState<number>(YT_STATE.UNSTARTED);
  const [blocked, setBlocked] = useState(false);
  const lastStateChange = useRef(0);

  const isGuest = Boolean(sync.sessionId && !sync.isHost);
  const localPaused = isGuest && sync.localPaused;
  const videoId = currentTrack?.videoId ?? null;

  // ── Party sync connection (module singleton) ──────────────────────────────
  useEffect(() => {
    initSync();
  }, []);

  // ── Create the headless YouTube player once ───────────────────────────────
  useEffect(() => {
    let cancelled = false;
    let player: YT.Player | null = null;

    // The iframe lives outside React's tree so React never fights the API over the DOM.
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:0;bottom:0;width:160px;height:90px;opacity:0.01;overflow:hidden;pointer-events:none;z-index:0;';
    const target = document.createElement('div');
    host.appendChild(target);
    document.body.appendChild(host);

    loadYouTubeApi()
      .then((YTApi) => {
        if (cancelled) return;
        player = new YTApi.Player(target, {
          height: '90',
          width: '160',
          playerVars: {
            autoplay: 0, controls: 0, disablekb: 1, enablejsapi: 1, fs: 0, iv_load_policy: 3,
            origin: window.location.origin, playsinline: 1, rel: 0,
          },
          events: {
            onReady: () => {
              if (cancelled || !player) return;
              engine.register(player);
              setReady(true);
            },
            onStateChange: (e) => {
              lastStateChange.current = Date.now();
              engine.setState(e.data);
              setYtState(e.data);
              if (e.data === YT_STATE.PLAYING) {
                setBlocked(false);
                consecutiveFailures = 0;
              }
              if (e.data === YT_STATE.ENDED) {
                const s = usePlayerStore.getState();
                // Guests follow the host, who will send the next track.
                if (!(s.sync.sessionId && !s.sync.isHost)) s.playNext({ auto: true });
              }
            },
            onError: (e) => {
              const s = usePlayerStore.getState();
              const permanent = UNPLAYABLE.has(e.data) && e.data !== 5;
              const guest = Boolean(s.sync.sessionId && !s.sync.isHost);
              // In a room, a transient error shouldn't stop the party: rebuild and rejoin the timeline.
              if (syncController.active && !permanent) {
                engine.loadedVideoId = null;
                syncController.resyncNow();
                return;
              }
              const track = s.currentTrack;
              if (!track || guest) return; // the host replaces / skips for everyone
              if (handlingError.has(track.videoId)) return;
              handlingError.add(track.videoId);
              void (async () => {
                try {
                  // Try another upload of the same song first (lyric / audio / syndicated version).
                  if (await recoverBlocked(track)) return;
                  const reason = UNPLAYABLE_ERRORS[e.data] ?? `Playback error (${e.data})`;
                  const st = usePlayerStore.getState();
                  if (st.currentTrack?.videoId !== track.videoId) return;
                  consecutiveFailures += 1;
                  const canSkip = (st.queue.length > 0 || st.autoQueue.length > 0) && consecutiveFailures < 4;
                  if (canSkip) {
                    toast(`“${track.title}” can’t be played here — skipping`, 'error');
                    st.playNext();
                  } else {
                    toast(consecutiveFailures >= 4 ? 'Several songs in a row can’t be played on this site right now. Try another song or playlist.' : reason, 'error');
                    st.setIsPlaying(false);
                    consecutiveFailures = 0;
                  }
                } finally {
                  setTimeout(() => handlingError.delete(track.videoId), 5000);
                }
              })();
            },
          },
        });
      })
      .catch((err: Error) => {
        if (cancelled) return;
        console.warn('[player]', err.message);
        setApiFailed(true);
      });

    return () => {
      cancelled = true;
      engine.unregister();
      try {
        player?.destroy();
      } catch {
        /* already gone */
      }
      host.remove();
    };
  }, []);

  // ── A song we already know can't be embedded: switch to its playable version ──
  useEffect(() => {
    if (!videoId) return;
    const s = usePlayerStore.getState();
    if (s.sync.sessionId && !s.sync.isHost) return; // guests follow the host's choice
    const alt = rememberedAlternative(videoId);
    if (alt && alt.videoId !== videoId) s.replaceTrack(videoId, alt);
  }, [videoId]);

  // ── Load the current track ─────────────────────────────────────────────────
  useEffect(() => {
    if (!ready || !videoId || syncController.active || engine.loadedVideoId === videoId) return;
    engine.loadedVideoId = videoId;
    const shouldPlay = usePlayerStore.getState().isPlaying;
    engine.call((p) => (shouldPlay ? p.loadVideoById({ videoId, startSeconds: 0 }) : p.cueVideoById({ videoId, startSeconds: 0 })));
  }, [ready, videoId]);

  // ── Play / pause ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!ready || !videoId || syncController.active) return;
    engine.call((p) => (isPlaying ? p.playVideo() : p.pauseVideo()));
  }, [ready, isPlaying, videoId]);

  // ── Volume / mute ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!ready) return;
    engine.call((p) => {
      p.setVolume(volume);
      if (isMuted) p.mute();
      else p.unMute();
    });
  }, [ready, volume, isMuted]);

  // ── Seek requests ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!ready || !seekRequest || syncController.active) return;
    engine.call((p) => {
      p.seekTo(seekRequest.time, true);
      // seekTo() on a cued video starts playback, so re-assert the intended state.
      if (usePlayerStore.getState().isPlaying) p.playVideo();
      else p.pauseVideo();
    });
  }, [ready, seekRequest]);

  // ── Progress ticker + autoplay-blocked detection ───────────────────────────
  useEffect(() => {
    if (!ready) return;
    const id = setInterval(() => {
      const s = usePlayerStore.getState();
      if (!s.currentTrack) return;
      setDisplayTime(engine.getCurrentTime());
      const d = engine.getDuration();
      if (d > 0) setDuration(d);
      const state = engine.getState();
      // While the sync controller is pre-buffering / waiting for a scheduled start, paused is expected.
      const stuck =
        s.isPlaying && !s.sync.localPaused && !syncController.busy && state !== YT_STATE.PLAYING && state !== YT_STATE.BUFFERING;
      setBlocked(stuck && Date.now() - lastStateChange.current > 2500);
    }, 250);
    return () => clearInterval(id);
  }, [ready]);

  // ── Space toggles playback (outside of form fields) ───────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName) || el.getAttribute('role') === 'row')) return;
      const s = usePlayerStore.getState();
      if (!s.currentTrack) return;
      e.preventDefault();
      if (s.sync.sessionId && !s.sync.isHost) setLocalPause(!s.sync.localPaused);
      else s.togglePlay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Media Session: lock screen / headset / media keys ─────────────────────
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.channelTitle,
        album: currentTrack.album?.name ?? '',
        artwork: [{ src: currentTrack.thumbnailUrl, sizes: '544x544' }],
      });
    } catch {
      /* unsupported */
    }
  }, [currentTrack]);
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = currentTrack ? (isPlaying && !localPaused ? 'playing' : 'paused') : 'none';
  }, [currentTrack, isPlaying, localPaused]);
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const st = () => usePlayerStore.getState();
    const guest = () => Boolean(st().sync.sessionId && !st().sync.isHost);
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* unsupported action */
      }
    };
    set('play', () => (guest() ? setLocalPause(false) : st().setIsPlaying(true)));
    set('pause', () => (guest() ? setLocalPause(true) : st().setIsPlaying(false)));
    set('nexttrack', () => !guest() && st().playNext());
    set('previoustrack', () => !guest() && st().playPrev());
    set('seekto', (d) => !guest() && d.seekTime !== undefined && st().seek(d.seekTime));
    return () => {
      for (const a of ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto'] as MediaSessionAction[]) set(a, null);
    };
  }, []);

  const handleSeek = useCallback(
    (t: number) => {
      seek(t);
      setDisplayTime(t);
    },
    [seek],
  );

  /** Resume after the browser blocked autoplay (needs a user gesture). */
  const unblock = useCallback(() => {
    if (syncController.active) syncController.resyncNow();
    else engine.call((p) => p.playVideo());
    setBlocked(false);
  }, []);

  const onPlayPause = () => {
    if (blocked) return unblock();
    if (isGuest) return setLocalPause(!localPaused);
    togglePlay();
  };

  // Reset the progress display when the track changes (render-time derived state).
  const [shownVideoId, setShownVideoId] = useState<string | null>(videoId);
  if (shownVideoId !== videoId) {
    setShownVideoId(videoId);
    setDisplayTime(0);
    setDuration(currentTrack?.duration ?? 0);
  }

  const buffering = isPlaying && !localPaused && ytState === YT_STATE.BUFFERING;
  const playingNow = isPlaying && !localPaused;
  const lockNav = !currentTrack || isGuest;
  const shownDuration = duration || currentTrack?.duration || 0;
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat;

  return (
    <>
      {npOpen && (
        <NowPlaying displayTime={displayTime} duration={shownDuration} onSeek={handleSeek} blocked={blocked} onPlayPause={onPlayPause} buffering={buffering} />
      )}

      <div className="player" role="region" aria-label="Player">
        {/* Left — track */}
        <div className="player-left">
          {currentTrack ? (
            <>
              <button type="button" onClick={() => showNowPlaying()} aria-label="Open now playing" style={{ position: 'relative', borderRadius: 6 }}>
                <Artwork src={currentTrack.thumbnailUrl} seed={currentTrack.videoId} className="player-art" eager />
              </button>
              <div className="player-meta">
                <div className="player-title">
                  {currentTrack.album?.id ? <Link href={`/album/${currentTrack.album.id}`}>{currentTrack.title}</Link> : <button type="button" onClick={() => showNowPlaying()}>{currentTrack.title}</button>}
                </div>
                <div className="player-artist">
                  {buffering ? 'Loading…' : localPaused ? 'Paused on this device' : <ArtistLinks track={currentTrack} max={3} />}
                </div>
              </div>
              <span className="hide-sm"><LikeButton track={currentTrack} /></span>
            </>
          ) : (
            <div className="player-meta">
              <div className="player-title" style={{ color: 'var(--text-2)' }}>{apiFailed ? 'Player couldn’t load' : 'Nothing playing'}</div>
              <div className="player-artist">{apiFailed ? 'Check your connection and reload' : 'Pick a song to start listening'}</div>
            </div>
          )}
        </div>

        {/* Center — transport + progress */}
        <div className="player-center">
          <div className="player-controls">
            <button type="button" className="icon-btn sm hide-xs" data-on={isShuffle} onClick={toggleShuffle} disabled={lockNav} aria-label="Shuffle" aria-pressed={isShuffle} title="Shuffle">
              <Shuffle size={18} />
            </button>
            <button type="button" className="icon-btn hide-xs" onClick={playPrev} disabled={lockNav} aria-label="Previous" title="Previous (Shift+P)">
              <SkipBack size={20} fill="currentColor" />
            </button>
            <button
              type="button"
              className="play-main"
              data-pulse={blocked}
              onClick={onPlayPause}
              disabled={!currentTrack}
              aria-label={blocked ? 'Tap to start audio' : playingNow ? 'Pause' : 'Play'}
              title={blocked ? 'Your browser blocked autoplay — tap to start' : isGuest ? (localPaused ? 'Resume on this device' : 'Pause on this device') : undefined}
            >
              {buffering ? <span className="spinner" style={{ width: 18, height: 18 }} /> : playingNow && !blocked ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />}
            </button>
            <button type="button" className="icon-btn" onClick={() => playNext()} disabled={lockNav} aria-label="Next" title="Next (Shift+N)">
              <SkipForward size={20} fill="currentColor" />
            </button>
            <button type="button" className="icon-btn sm hide-xs" data-on={repeatMode !== 'off'} onClick={cycleRepeatMode} disabled={lockNav} aria-label={`Repeat: ${repeatMode}`} title={`Repeat: ${repeatMode}`}>
              <RepeatIcon size={18} />
            </button>
          </div>
          <div className="progress">
            <span className="time">{formatTime(displayTime)}</span>
            <SeekBar value={displayTime} max={shownDuration} onCommit={handleSeek} disabled={lockNav} label="Seek" />
            <span className="time">{formatTime(shownDuration)}</span>
          </div>
        </div>

        {/* Right — room, lyrics, queue, volume */}
        <div className="player-right">
          {sync.sessionId && (
            <Link href="/sync" className="party-pill hide-sm" title={sync.isHost ? 'You are hosting a room' : 'You are in a room'}>
              <i className="live-dot" />
              {sync.isHost ? `PIN ${sync.pin}` : 'Synced'} · {sync.connectedPeers}
            </Link>
          )}
          <button type="button" className="icon-btn sm" data-on={npOpen && npTab === 'lyrics'} onClick={() => showNowPlaying('lyrics')} disabled={!currentTrack} aria-label="Lyrics" title="Lyrics">
            <Mic2 size={18} />
          </button>
          <button type="button" className="icon-btn sm" data-on={npOpen && npTab === 'queue'} onClick={() => showNowPlaying('queue')} disabled={!currentTrack && queueLength === 0} aria-label="Up next" title="Up next">
            <ListMusic size={19} />
          </button>
          <VolumeControl />
          <button type="button" className="icon-btn sm" onClick={() => showNowPlaying()} disabled={!currentTrack} aria-label="Open now playing" title="Now playing">
            <ChevronUp size={20} />
          </button>
        </div>

        {currentTrack && shownDuration > 0 && (
          <div className="mini-progress" aria-hidden="true">
            <i style={{ width: `${Math.min(100, (displayTime / shownDuration) * 100)}%` }} />
          </div>
        )}
      </div>
    </>
  );
}
