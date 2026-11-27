'use client';

import { useEffect, useRef, useCallback, useState } from 'react';
import { usePlayerStore, RepeatMode, Track } from '@/store/playerStore';

interface Props {
  playerRef: React.MutableRefObject<any>;
  displayTime: number;
  duration: number;
  onSeek: (t: number) => void;
  onHostPlay: () => void;
}

function QueueItem({
  track,
  index,
  isCurrent,
  onPlay,
  onRemove,
  onPlayNext,
}: {
  track: Track;
  index: number;
  isCurrent: boolean;
  onPlay: () => void;
  onRemove: () => void;
  onPlayNext: () => void;
}) {
  const [hover, setHover] = useState(false);
  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.75rem',
        padding: '0.6rem 0.75rem',
        borderRadius: 8,
        background: isCurrent ? 'var(--accent-dim)' : hover ? 'rgba(255,255,255,0.05)' : 'transparent',
        cursor: 'pointer',
        transition: 'background 0.15s',
      }}
      onClick={onPlay}
    >
      <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', minWidth: 18, textAlign: 'right' }}>
        {isCurrent ? '♪' : index + 1}
      </span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={track.thumbnailUrl} alt="" style={{ width: 40, height: 40, borderRadius: 4, objectFit: 'cover', flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ color: isCurrent ? 'var(--accent-light)' : 'var(--text-primary)', fontSize: '0.825rem', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {track.title}
        </p>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.72rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {track.channelTitle}
        </p>
      </div>
      {hover && (
        <div style={{ display: 'flex', gap: '0.25rem' }}>
          <button
            onClick={(e) => { e.stopPropagation(); onPlayNext(); }}
            title="Play next"
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0.25rem', fontSize: '0.75rem', borderRadius: 4 }}
          >⏭</button>
          <button
            onClick={(e) => { e.stopPropagation(); onRemove(); }}
            title="Remove"
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0.25rem', fontSize: '0.75rem', borderRadius: 4 }}
          >✕</button>
        </div>
      )}
    </div>
  );
}

export function ExpandedPlayerModal({ playerRef, displayTime, duration, onSeek, onHostPlay }: Props) {
  const {
    currentTrack, queue, history, isPlaying, isMuted, volume, isExpanded,
    repeatMode, isShuffle, sync,
    togglePlay, toggleMute, setVolume, setExpanded,
    setRepeatMode, toggleShuffle,
    playNext, playPrev, setTrack,
    removeFromQueue, addToQueueNext, clearQueue,
  } = usePlayerStore();

  const [activeTab, setActiveTab] = useState<'queue' | 'history'>('queue');

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const cycleRepeat = () => {
    const modes: RepeatMode[] = ['off', 'all', 'one'];
    const next = modes[(modes.indexOf(repeatMode) + 1) % 3];
    setRepeatMode(next);
  };

  const repeatIcon = repeatMode === 'one' ? '🔂' : repeatMode === 'all' ? '🔁' : '🔁';
  const repeatActive = repeatMode !== 'off';

  if (!isExpanded) return null;

  // Dominant-ish gradient from thumbnail
  const bgStyle: React.CSSProperties = {
    position: 'fixed',
    inset: 0,
    zIndex: 200,
    display: 'flex',
    flexDirection: 'column',
    background: 'var(--bg-base)',
    animation: 'expandUp 0.35s cubic-bezier(0.4,0,0.2,1)',
    overflow: 'hidden',
  };

  return (
    <>
      <style>{`
        @keyframes expandUp {
          from { transform: translateY(100%); opacity: 0; }
          to   { transform: translateY(0);    opacity: 1; }
        }
        .ep-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 14px; height: 14px;
          border-radius: 50%;
          background: white;
          cursor: pointer;
          box-shadow: 0 0 0 2px var(--accent);
        }
        .ep-slider { -webkit-appearance: none; appearance: none; height: 4px; border-radius: 99px; outline: none; cursor: pointer; }
      `}</style>

      <div style={bgStyle}>
        {/* Blurred artwork background */}
        {currentTrack && (
          <div style={{
            position: 'absolute', inset: 0, zIndex: 0,
            backgroundImage: `url(${currentTrack.thumbnailUrl})`,
            backgroundSize: 'cover', backgroundPosition: 'center',
            filter: 'blur(60px) saturate(160%) brightness(0.25)',
            transform: 'scale(1.15)',
          }} />
        )}

        {/* Content */}
        <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>

          {/* Top bar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1.25rem 1.5rem 0' }}>
            <button
              onClick={() => setExpanded(false)}
              style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '1.4rem', display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem' }}
            >
              ⌄
            </button>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
              Now Playing
            </p>
            {sync.sessionId && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', background: 'var(--green-dim)', padding: '0.2rem 0.6rem', borderRadius: 99, fontSize: '0.72rem', color: 'var(--green)' }}>
                <span className="sync-dot" />
                {sync.isHost ? `PIN ${sync.pin}` : 'Synced'} · {sync.connectedPeers}
              </div>
            )}
            {!sync.sessionId && <div style={{ width: 60 }} />}
          </div>

          {/* Main split layout */}
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', padding: '1.5rem 2rem', minHeight: 0 }}>

            {/* Left: Artwork + controls */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1.5rem' }}>

              {/* Artwork */}
              <div style={{ position: 'relative', width: '100%', maxWidth: 320, aspectRatio: '1' }}>
                {currentTrack ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={currentTrack.thumbnailUrl}
                    alt={currentTrack.title}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 16, boxShadow: '0 24px 60px rgba(0,0,0,0.6)' }}
                  />
                ) : (
                  <div style={{ width: '100%', height: '100%', borderRadius: 16, background: 'var(--bg-card)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '4rem' }}>
                    ♪
                  </div>
                )}
              </div>

              {/* Track info + actions */}
              <div style={{ width: '100%', maxWidth: 320 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2 style={{ fontSize: 'clamp(1rem, 2.5vw, 1.35rem)', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginBottom: '0.2rem' }}>
                      {currentTrack?.title || 'Nothing playing'}
                    </h2>
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {currentTrack?.channelTitle || '—'}
                    </p>
                  </div>
                  <button style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.3rem', paddingLeft: '0.75rem', opacity: 0.7, flexShrink: 0 }} title="Share">
                    🔗
                  </button>
                </div>

                {/* Progress */}
                <div style={{ marginTop: '1.25rem' }}>
                  <input
                    type="range"
                    className="ep-slider"
                    min={0} max={duration || 1} step={0.5}
                    value={displayTime}
                    onChange={(e) => onSeek(parseFloat(e.target.value))}
                    style={{
                      width: '100%',
                      background: `linear-gradient(to right, var(--accent) ${(displayTime / (duration || 1)) * 100}%, var(--border-bright) 0%)`,
                    }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.35rem' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>{formatTime(displayTime)}</span>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>-{formatTime(Math.max(0, duration - displayTime))}</span>
                  </div>
                </div>

                {/* Main controls */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1.5rem', marginTop: '1rem' }}>
                  <button
                    onClick={toggleShuffle}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.1rem', color: isShuffle ? 'var(--accent-light)' : 'var(--text-secondary)', transition: 'color 0.2s' }}
                    title="Shuffle"
                  >🔀</button>
                  <button
                    onClick={playPrev}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.4rem', color: 'var(--text-secondary)', transition: 'color 0.2s' }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = 'white')}
                    onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-secondary)')}
                  >⏮</button>
                  <button
                    onClick={onHostPlay}
                    disabled={!currentTrack}
                    style={{
                      width: 56, height: 56, borderRadius: '50%',
                      background: 'white', border: 'none', color: '#000',
                      fontSize: '1.3rem', cursor: 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      boxShadow: '0 0 24px rgba(255,255,255,0.3)',
                      transition: 'transform 0.15s',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.08)')}
                    onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
                  >
                    {isPlaying ? '⏸' : '▶'}
                  </button>
                  <button
                    onClick={playNext}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.4rem', color: 'var(--text-secondary)', transition: 'color 0.2s' }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = 'white')}
                    onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-secondary)')}
                  >⏭</button>
                  <button
                    onClick={cycleRepeat}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.1rem', color: repeatActive ? 'var(--accent-light)' : 'var(--text-secondary)', transition: 'color 0.2s', position: 'relative' }}
                    title={`Repeat: ${repeatMode}`}
                  >
                    {repeatIcon}
                    {repeatMode === 'one' && (
                      <span style={{ position: 'absolute', top: -4, right: -4, fontSize: '0.55rem', background: 'var(--accent)', color: 'white', borderRadius: '50%', width: 12, height: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>1</span>
                    )}
                  </button>
                </div>

                {/* Volume */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '1rem' }}>
                  <button
                    onClick={toggleMute}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1rem', color: 'var(--text-secondary)' }}
                  >{isMuted ? '🔇' : volume > 50 ? '🔊' : '🔉'}</button>
                  <input
                    type="range"
                    className="ep-slider"
                    min={0} max={100}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => setVolume(parseInt(e.target.value, 10))}
                    style={{
                      flex: 1,
                      background: `linear-gradient(to right, var(--text-secondary) ${isMuted ? 0 : volume}%, var(--border-bright) 0%)`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Right: Queue / History tabs */}
            <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              {/* Tabs */}
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.75rem' }}>
                {(['queue', 'history'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    style={{
                      background: 'none', border: 'none', cursor: 'pointer',
                      color: activeTab === tab ? 'var(--text-primary)' : 'var(--text-muted)',
                      fontWeight: activeTab === tab ? 600 : 400,
                      fontSize: '0.875rem',
                      paddingBottom: '0.25rem',
                      borderBottom: activeTab === tab ? '2px solid var(--accent)' : '2px solid transparent',
                      transition: 'all 0.15s',
                    }}
                  >
                    {tab === 'queue' ? `Up Next (${queue.length})` : `History (${history.length})`}
                  </button>
                ))}
                {activeTab === 'queue' && queue.length > 0 && (
                  <button
                    onClick={clearQueue}
                    style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.75rem' }}
                  >Clear all</button>
                )}
              </div>

              {/* Track list */}
              <div style={{ flex: 1, overflowY: 'auto', paddingRight: '0.25rem' }}>
                {activeTab === 'queue' && (
                  <>
                    {/* Currently playing */}
                    {currentTrack && (
                      <div style={{ marginBottom: '0.5rem' }}>
                        <p style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.375rem' }}>Now Playing</p>
                        <QueueItem
                          track={currentTrack} index={-1} isCurrent={true}
                          onPlay={() => {}}
                          onRemove={() => {}}
                          onPlayNext={() => {}}
                        />
                      </div>
                    )}
                    {/* Queue */}
                    {queue.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '3rem 0', color: 'var(--text-muted)' }}>
                        <p style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🎵</p>
                        <p>Queue is empty</p>
                        <p style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>Add songs from Discover</p>
                      </div>
                    ) : (
                      <div>
                        <p style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.375rem' }}>Next Up</p>
                        {queue.map((track, idx) => (
                          <QueueItem
                            key={`${track.videoId}-${idx}`}
                            track={track} index={idx} isCurrent={false}
                            onPlay={() => { setTrack(track); usePlayerStore.getState().removeFromQueue(idx); }}
                            onRemove={() => removeFromQueue(idx)}
                            onPlayNext={() => { removeFromQueue(idx); addToQueueNext(track); }}
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}

                {activeTab === 'history' && (
                  <>
                    {history.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '3rem 0', color: 'var(--text-muted)' }}>
                        <p style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🕐</p>
                        <p>No history yet</p>
                      </div>
                    ) : (
                      [...history].reverse().map((track, idx) => (
                        <QueueItem
                          key={`hist-${track.videoId}-${idx}`}
                          track={track} index={idx} isCurrent={false}
                          onPlay={() => setTrack(track)}
                          onRemove={() => {}}
                          onPlayNext={() => addToQueueNext(track)}
                        />
                      ))
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
