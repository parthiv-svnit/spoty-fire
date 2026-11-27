'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { usePlayerStore } from '@/store/playerStore';
import { useSocket } from '@/hooks/useSocket';
import { ExpandedPlayerModal } from './ExpandedPlayerModal';

declare global {
  interface Window {
    YT: any;
    onYouTubeIframeAPIReady: () => void;
    _sfYTReady: boolean;
  }
}

export function PersistentPlayer() {
  // hydration guard — Zustand persist is client-only
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const {
    currentTrack, isPlaying, isMuted, volume, currentTime,
    queue, sync, isExpanded,
    togglePlay, toggleMute, setVolume, setCurrentTime,
    playNext, playPrev, setExpanded, setIsPlaying,
  } = usePlayerStore();

  const playerRef      = useRef<any>(null);
  const ytDivRef       = useRef<HTMLDivElement>(null);
  const [ytReady, setYtReady]         = useState(false);
  const [duration, setDuration]       = useState(0);
  const [displayTime, setDisplayTime] = useState(0);
  const intervalRef    = useRef<ReturnType<typeof setInterval>>();
  const prevVideoId    = useRef<string | null>(null);

  const { broadcastPlay, isConnected } = useSocket();

  // ── Load YT IFrame API (once, client-only) ────────────────────────────────
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const init = () => {
      if (!ytDivRef.current) return;
      playerRef.current = new window.YT.Player(ytDivRef.current, {
        height: '0', width: '0',
        playerVars: {
          autoplay: 0, controls: 0, disablekb: 1,
          enablejsapi: 1, origin: window.location.origin, rel: 0,
          modestbranding: 1,
        },
        events: {
          onReady: () => {
            playerRef.current.setVolume(usePlayerStore.getState().volume);
            window._sfYTReady = true;
          },
          onStateChange: (e: any) => {
            // State 0 = ENDED → auto-advance
            if (e.data === 0) {
              usePlayerStore.getState().playNext();
            }
          },
        },
      });
    };

    if (window.YT?.Player) {
      init();
      setYtReady(true);
    } else {
      // Attach callback before loading script to avoid race
      window.onYouTubeIframeAPIReady = () => {
        init();
        setYtReady(true);
      };
      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(tag);
      }
    }
  }, []);

  // ── Load video when track changes ─────────────────────────────────────────
  useEffect(() => {
    if (!currentTrack || !playerRef.current?.loadVideoById) return;
    if (prevVideoId.current === currentTrack.videoId) return;
    prevVideoId.current = currentTrack.videoId;
    try {
      playerRef.current.loadVideoById({ videoId: currentTrack.videoId, startSeconds: 0 });
    } catch (_) {}
  }, [currentTrack?.videoId]); // eslint-disable-line

  // ── Play / Pause ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!playerRef.current) return;
    try {
      if (isPlaying) playerRef.current.playVideo?.();
      else           playerRef.current.pauseVideo?.();
    } catch (_) {}
  }, [isPlaying]);

  // ── Volume / Mute ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (!playerRef.current) return;
    try { playerRef.current.setVolume?.(isMuted ? 0 : volume); } catch (_) {}
  }, [volume, isMuted]);

  // ── External seek ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (!playerRef.current || currentTime === 0) return;
    try { playerRef.current.seekTo?.(currentTime, true); } catch (_) {}
  }, [currentTime]);

  // ── Progress ticker ───────────────────────────────────────────────────────
  useEffect(() => {
    clearInterval(intervalRef.current);
    if (!isPlaying) return;
    intervalRef.current = setInterval(() => {
      try {
        const t = playerRef.current?.getCurrentTime?.() ?? 0;
        const d = playerRef.current?.getDuration?.() ?? 0;
        setDisplayTime(t);
        if (d > 0) setDuration(d);
      } catch (_) {}
    }, 500);
    return () => clearInterval(intervalRef.current);
  }, [isPlaying]);

  const handleSeek = useCallback((t: number) => {
    try { playerRef.current?.seekTo?.(t, true); } catch (_) {}
    setCurrentTime(t);
    setDisplayTime(t);
  }, [setCurrentTime]);

  const handleHostPlay = useCallback(() => {
    if (sync.isHost && sync.sessionId && currentTrack) {
      broadcastPlay({ sessionId: sync.sessionId, ...currentTrack, seekTo: displayTime });
    }
    togglePlay();
  }, [sync, currentTrack, displayTime, broadcastPlay, togglePlay]);

  const fmt = (s: number) => {
    const m = Math.floor(s / 60);
    return `${m}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
  };
  const pct = duration > 0 ? (displayTime / duration) * 100 : 0;

  // Don't render until client hydration is complete
  if (!mounted) return null;

  return (
    <>
      {/* Hidden YT target — zero-size div, never SSR'd */}
      <div ref={ytDivRef} id="youtube-player" style={{ position: 'absolute', top: -9999, left: -9999, width: 1, height: 1 }} />

      {/* Full-screen expanded view */}
      <ExpandedPlayerModal
        playerRef={playerRef}
        displayTime={displayTime}
        duration={duration}
        onSeek={handleSeek}
        onHostPlay={handleHostPlay}
      />

      {/* ── Persistent bottom bar ────────────────────────────────── */}
      <div className="player-bar glass" style={{ borderTop: '1px solid var(--border)', zIndex: 100 }}>

        {/* Left — track info, clickable to expand */}
        <div
          onClick={() => currentTrack && setExpanded(true)}
          style={{
            display: 'flex', alignItems: 'center', gap: '0.875rem',
            minWidth: 0, cursor: currentTrack ? 'pointer' : 'default',
          }}
          title={currentTrack ? 'Click to expand player' : undefined}
        >
          {currentTrack ? (
            <>
              <div style={{ position: 'relative', flexShrink: 0 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={currentTrack.thumbnailUrl}
                  alt=""
                  style={{ width: 44, height: 44, borderRadius: 6, objectFit: 'cover', display: 'block' }}
                />
                {isPlaying && (
                  <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <div className="playing-bars" style={{ transform: 'scale(0.65)' }}>
                      <span /><span /><span />
                    </div>
                  </div>
                )}
              </div>
              <div style={{ minWidth: 0 }}>
                <p style={{ fontWeight: 600, fontSize: '0.85rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 180 }}>
                  {currentTrack.title}
                </p>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 180 }}>
                  {currentTrack.channelTitle}
                </p>
              </div>
              <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>⌃</span>
            </>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ width: 44, height: 44, borderRadius: 6, background: 'var(--bg-card)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem', flexShrink: 0 }}>
                ♪
              </div>
              <span style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>Nothing playing</span>
            </div>
          )}
        </div>

        {/* Center — controls + progress */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
            <button onClick={playPrev} disabled={!currentTrack} style={ctrlStyle}>⏮</button>
            <button
              onClick={handleHostPlay}
              disabled={!currentTrack}
              style={{
                width: 40, height: 40, borderRadius: '50%',
                background: currentTrack ? 'var(--accent)' : 'var(--bg-card)',
                border: 'none', color: 'white',
                fontSize: '1rem', cursor: currentTrack ? 'pointer' : 'default',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: currentTrack ? '0 0 16px var(--accent-glow)' : 'none',
                transition: 'all 0.15s',
              }}
            >
              {isPlaying ? '⏸' : '▶'}
            </button>
            <button onClick={playNext} disabled={!currentTrack} style={ctrlStyle}>⏭</button>
          </div>

          {/* Progress bar */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', width: '100%' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', minWidth: 32, textAlign: 'right' }}>{fmt(displayTime)}</span>
            <div
              role="slider" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={displayTime}
              style={{ flex: 1, height: 4, background: 'var(--border-bright)', borderRadius: 99, cursor: 'pointer', position: 'relative', overflow: 'hidden' }}
              onClick={(e) => {
                if (!duration) return;
                const rect = e.currentTarget.getBoundingClientRect();
                handleSeek(((e.clientX - rect.left) / rect.width) * duration);
              }}
            >
              <div style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: `${pct}%`, background: 'var(--accent)', borderRadius: 99, transition: 'width 0.5s linear' }} />
            </div>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', minWidth: 32 }}>{fmt(duration)}</span>
          </div>
        </div>

        {/* Right — volume + sync badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', justifyContent: 'flex-end' }}>
          {/* Socket connection dot */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }} title={isConnected ? 'Socket connected' : 'Socket disconnected'}>
            <div style={{
              width: 6, height: 6, borderRadius: '50%',
              background: isConnected ? 'var(--green)' : '#6b7280',
              boxShadow: isConnected ? '0 0 5px var(--green)' : 'none',
            }} />
          </div>

          {sync.sessionId && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: '0.4rem',
              background: 'var(--green-dim)', borderRadius: 99,
              padding: '0.2rem 0.6rem', fontSize: '0.72rem',
              color: 'var(--green)', fontWeight: 600,
            }}>
              <span className="sync-dot" />
              {sync.isHost ? `PIN: ${sync.pin}` : 'Synced'}
              {sync.connectedPeers > 1 && ` · ${sync.connectedPeers}`}
            </div>
          )}

          <button onClick={toggleMute} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '1rem', cursor: 'pointer' }}>
            {isMuted ? '🔇' : volume > 50 ? '🔊' : '🔉'}
          </button>
          <input
            type="range" className="player-progress"
            min={0} max={100} value={isMuted ? 0 : volume}
            onChange={(e) => setVolume(parseInt(e.target.value, 10))}
            style={{ width: 80 }}
          />
          {queue.length > 0 && (
            <button
              onClick={() => setExpanded(true)}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '0.75rem', cursor: 'pointer', padding: '0.25rem 0.5rem' }}
            >
              ☰ {queue.length}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

const ctrlStyle: React.CSSProperties = {
  background: 'none', border: 'none', color: 'var(--text-secondary)',
  fontSize: '1.1rem', cursor: 'pointer', padding: '0.25rem',
  transition: 'color 0.15s', opacity: 1,
};
