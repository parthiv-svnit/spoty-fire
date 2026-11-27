'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSocket } from '@/hooks/useSocket';
import { usePlayerStore } from '@/store/playerStore';

type View = 'lobby' | 'hosting' | 'guest';

const QUALITY_COLOR: Record<string, string> = {
  connected:    'var(--green)',
  syncing:      'var(--accent-light)',
  reconnecting: '#f59e0b',
  disconnected: 'var(--text-muted)',
};

const QUALITY_LABEL: Record<string, string> = {
  connected:    'Connected',
  syncing:      'Syncing',
  reconnecting: 'Reconnecting…',
  disconnected: 'Offline',
};

function PinDigit({ value, active }: { value: string; active: boolean }) {
  return (
    <div style={{
      width: 64, height: 72,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'var(--bg-card)',
      borderRadius: 10,
      border: `2px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
      fontSize: '2rem', fontWeight: 800,
      color: value ? 'var(--text-primary)' : 'var(--border-bright)',
      boxShadow: active ? '0 0 16px var(--accent-glow)' : 'none',
      transition: 'all 0.2s',
    }}>
      {value || '·'}
    </div>
  );
}

function DeviceRow({ device, quality }: { device: string; quality: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 0' }}>
      <div style={{
        width: 8, height: 8, borderRadius: '50%',
        background: QUALITY_COLOR[quality] || 'var(--text-muted)',
        boxShadow: `0 0 6px ${QUALITY_COLOR[quality] || 'transparent'}`,
        flexShrink: 0,
      }} />
      <span style={{ color: 'var(--text-primary)', fontSize: '0.875rem' }}>{device}</span>
      <span style={{ marginLeft: 'auto', color: QUALITY_COLOR[quality] || 'var(--text-muted)', fontSize: '0.75rem', fontWeight: 600 }}>
        {QUALITY_LABEL[quality] || quality}
      </span>
    </div>
  );
}

export default function SyncPage() {
  const { isConnected, createSession, joinByPin, endSession } = useSocket();
  const { sync, clearSync, currentTrack } = usePlayerStore();

  const [view, setView]         = useState<View>('lobby');
  const [pinInput, setPinInput]   = useState(['', '', '', '']);
  const [pinError, setPinError]   = useState('');
  const [joining, setJoining]     = useState(false);
  const [focusedPin, setFocusedPin] = useState<number | null>(null);

  // Reflect sync store changes in view
  useEffect(() => {
    if (sync.sessionId && sync.isHost && view !== 'hosting') setView('hosting');
    if (sync.sessionId && !sync.isHost && view !== 'guest') setView('guest');
    if (!sync.sessionId && view !== 'lobby') setView('lobby');
  }, [sync.sessionId, sync.isHost]); // eslint-disable-line

  const handleStartHosting = () => {
    createSession('anonymous');
    setView('hosting');
  };

  const handlePinChange = (idx: number, val: string) => {
    if (!/^\d?$/.test(val)) return;
    const next = [...pinInput];
    next[idx] = val;
    setPinInput(next);
    setPinError('');

    // Auto-advance
    if (val && idx < 3) {
      const nextInput = document.getElementById(`pin-${idx + 1}`);
      nextInput?.focus();
    }

    // Auto-submit when all 4 filled
    if (val && idx === 3) {
      const pin = [...next.slice(0, 3), val].join('');
      if (pin.length === 4) submitPin(pin);
    }
  };

  const handlePinKeyDown = (idx: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !pinInput[idx] && idx > 0) {
      document.getElementById(`pin-${idx - 1}`)?.focus();
    }
    if (e.key === 'Enter') {
      const pin = pinInput.join('');
      if (pin.length === 4) submitPin(pin);
    }
  };

  const submitPin = useCallback(async (pin: string) => {
    if (pin.length !== 4) return;
    setJoining(true);
    setPinError('');
    joinByPin(pin);

    // Wait for session_joined (handled in useSocket → store)
    await new Promise(res => setTimeout(res, 2000));
    const state = usePlayerStore.getState();
    if (!state.sync.sessionId) {
      setPinError('Invalid or expired PIN. Please check and retry.');
    }
    setJoining(false);
  }, [joinByPin]);

  const handleLeaveRoom = () => {
    if (sync.sessionId && sync.isHost) {
      endSession(sync.sessionId);
    }
    clearSync();
    setView('lobby');
    setPinInput(['', '', '', '']);
  };

  const quality = sync.connectionQuality || 'disconnected';

  return (
    <div style={{ padding: '2rem', maxWidth: 860, margin: '0 auto' }}>
      {/* ── Header ─────────────────────────────────────────────────── */}
      <div style={{ marginBottom: '2rem' }}>
        <h1 style={{ fontSize: '2rem', fontWeight: 800, marginBottom: '0.5rem' }}>Sync Room</h1>
        <p style={{ color: 'var(--text-secondary)' }}>Listen together in perfect sync with NTP-calibrated playback timing.</p>
        {/* Connection badge */}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.75rem', background: 'var(--bg-card)', padding: '0.35rem 0.875rem', borderRadius: 99, border: '1px solid var(--border)' }}>
          <div style={{
            width: 7, height: 7, borderRadius: '50%',
            background: isConnected ? 'var(--green)' : '#f59e0b',
            boxShadow: isConnected ? '0 0 6px var(--green)' : '0 0 6px #f59e0b',
            animation: isConnected ? 'none' : 'pulse 1.5s infinite',
          }} />
          <span style={{ fontSize: '0.78rem', color: isConnected ? 'var(--green)' : '#f59e0b', fontWeight: 600 }}>
            {isConnected ? 'Socket connected' : 'Connecting to sync server…'}
          </span>
        </div>
      </div>

      {/* ── Lobby ─────────────────────────────────────────────────── */}
      {view === 'lobby' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
          {/* Host card */}
          <div className="glass card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1rem', border: '1px solid var(--border)' }}>
            <div style={{ fontSize: '2.5rem', lineHeight: 1 }}>🎙</div>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Start a Room</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', lineHeight: 1.6 }}>
              Become the host. Share your 4-digit PIN with friends and control playback for everyone.
            </p>
            <button
              id="start-room-btn"
              onClick={handleStartHosting}
              disabled={!isConnected}
              className="btn-primary"
              style={{ marginTop: 'auto', opacity: isConnected ? 1 : 0.5, cursor: isConnected ? 'pointer' : 'not-allowed' }}
            >
              🎙 Start Hosting
            </button>
          </div>

          {/* Guest card */}
          <div className="glass card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1rem', border: '1px solid var(--border)' }}>
            <div style={{ fontSize: '2.5rem', lineHeight: 1 }}>🎧</div>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Join a Room</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', lineHeight: 1.6 }}>
              Enter the 4-digit PIN shared by your host to join their sync room.
            </p>

            {/* PIN inputs */}
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', margin: '0.5rem 0' }}>
              {pinInput.map((digit, i) => (
                <div key={i} style={{ position: 'relative' }}>
                  <PinDigit value={digit} active={focusedPin === i} />
                  <input
                    id={`pin-${i}`}
                    type="tel" inputMode="numeric"
                    maxLength={1} value={digit}
                    onChange={(e) => handlePinChange(i, e.target.value)}
                    onKeyDown={(e) => handlePinKeyDown(i, e)}
                    onFocus={() => setFocusedPin(i)}
                    onBlur={() => setFocusedPin(null)}
                    style={{
                      position: 'absolute', inset: 0,
                      opacity: 0, cursor: 'text', width: '100%', height: '100%',
                    }}
                    aria-label={`PIN digit ${i + 1}`}
                  />
                </div>
              ))}
            </div>

            {pinError && (
              <p style={{ color: '#f87171', fontSize: '0.8rem', textAlign: 'center', margin: 0 }}>{pinError}</p>
            )}

            <button
              onClick={() => submitPin(pinInput.join(''))}
              disabled={!isConnected || pinInput.join('').length !== 4 || joining}
              className="btn-primary"
              style={{ opacity: (isConnected && pinInput.join('').length === 4 && !joining) ? 1 : 0.5, cursor: 'pointer' }}
            >
              {joining ? 'Joining…' : '🎧 Join Room'}
            </button>
          </div>
        </div>
      )}

      {/* ── Hosting view ─────────────────────────────────────────── */}
      {view === 'hosting' && sync.pin && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* PIN hero */}
          <div className="glass" style={{ padding: '2.5rem', borderRadius: 20, border: '1px solid var(--accent-dim)', textAlign: 'center', position: 'relative', overflow: 'hidden' }}>
            <div style={{
              position: 'absolute', inset: 0, zIndex: 0,
              background: 'radial-gradient(ellipse at center, var(--accent-dim) 0%, transparent 70%)',
              opacity: 0.4,
            }} />
            <div style={{ position: 'relative', zIndex: 1 }}>
              <p style={{ color: 'var(--text-secondary)', marginBottom: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.8rem' }}>
                Your Room PIN
              </p>
              <div style={{ display: 'flex', gap: '0.875rem', justifyContent: 'center', marginBottom: '1.25rem' }}>
                {sync.pin.split('').map((d, i) => (
                  <div key={i} style={{
                    width: 80, height: 96,
                    background: 'var(--bg-card)',
                    borderRadius: 14, border: '2px solid var(--accent)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '2.75rem', fontWeight: 800,
                    boxShadow: '0 0 24px var(--accent-glow)',
                    color: 'white',
                  }}>{d}</div>
                ))}
              </div>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                Share this PIN with your friends. It expires in 5 minutes.
              </p>
            </div>
          </div>

          {/* Room info */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem' }}>
            {/* Presence */}
            <div className="glass card" style={{ padding: '1.5rem', border: '1px solid var(--border)' }}>
              <h3 style={{ fontWeight: 700, marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span>👥</span> Participants ({sync.connectedPeers})
              </h3>
              <DeviceRow device="You (Host)" quality={quality} />
              {sync.connectedPeers > 1 && Array.from({ length: sync.connectedPeers - 1 }, (_, i) => (
                <DeviceRow key={i} device={`Guest ${i + 1}`} quality="connected" />
              ))}
            </div>

            {/* Now playing */}
            <div className="glass card" style={{ padding: '1.5rem', border: '1px solid var(--border)' }}>
              <h3 style={{ fontWeight: 700, marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span>🎵</span> Now Playing
              </h3>
              {currentTrack ? (
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={currentTrack.thumbnailUrl} alt="" style={{ width: 48, height: 48, borderRadius: 8, objectFit: 'cover' }} />
                  <div style={{ minWidth: 0 }}>
                    <p style={{ fontWeight: 600, fontSize: '0.875rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{currentTrack.title}</p>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>{currentTrack.channelTitle}</p>
                  </div>
                </div>
              ) : (
                <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>Search for a track on Discover →</p>
              )}
              <p style={{ color: 'var(--text-muted)', fontSize: '0.78rem', marginTop: '1rem', lineHeight: 1.5 }}>
                Use the player bar below to play, pause, and seek. All actions broadcast to guests automatically.
              </p>
            </div>
          </div>

          <button onClick={handleLeaveRoom} style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171', borderRadius: 10, padding: '0.75rem', cursor: 'pointer', fontWeight: 600, transition: 'background 0.2s' }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(239,68,68,0.22)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(239,68,68,0.12)')}
          >
            End Room
          </button>
        </div>
      )}

      {/* ── Guest view ───────────────────────────────────────────── */}
      {view === 'guest' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div className="glass" style={{ padding: '2.5rem', borderRadius: 20, border: '1px solid var(--green-dim)', textAlign: 'center' }}>
            <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>🎧</div>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: '0.5rem' }}>Joined Room</h2>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
              You&rsquo;re synced with the host. Playback is controlled remotely.
            </p>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', background: 'var(--green-dim)', padding: '0.4rem 1rem', borderRadius: 99, fontSize: '0.85rem', color: 'var(--green)', fontWeight: 600 }}>
              <span className="sync-dot" /> Live Sync · {sync.connectedPeers} listeners
            </div>
          </div>
          {currentTrack && (
            <div className="glass card" style={{ padding: '1.5rem', border: '1px solid var(--border)', display: 'flex', gap: '1rem', alignItems: 'center' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={currentTrack.thumbnailUrl} alt="" style={{ width: 56, height: 56, borderRadius: 10, objectFit: 'cover' }} />
              <div>
                <p style={{ fontWeight: 700 }}>{currentTrack.title}</p>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{currentTrack.channelTitle}</p>
              </div>
            </div>
          )}
          <button onClick={handleLeaveRoom} style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171', borderRadius: 10, padding: '0.75rem', cursor: 'pointer', fontWeight: 600 }}>
            Leave Room
          </button>
        </div>
      )}
    </div>
  );
}
