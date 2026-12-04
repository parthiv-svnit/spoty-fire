'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import QRCode from 'qrcode';
import {
  Copy, Crown, Eye, Gauge, Headphones, ListMusic, Lock, LogOut, Pause, Play, Power, Radio, SkipForward, Smartphone, Unlock, UserX, Users, Volume2, VolumeX, Wifi,
} from 'lucide-react';
import { useSocket } from '@/hooks/useSocket';
import { DEFAULT_PERMS, usePlayerStore, type PeerStat, type RoomPerms, type SyncStatus } from '@/store/playerStore';
import { useUserStore } from '@/store/userStore';
import { syncController } from '@/lib/syncController';
import { api } from '@/lib/apiClient';
import { useOrigin } from '@/hooks/useClient';
import { Artwork } from '@/components/ui/Artwork';
import { Avatar } from '@/components/ui/Avatar';
import { Dialog } from '@/components/ui/Dialog';
import { toast } from '@/components/ui/Toaster';
import { ArtistLinks } from '@/components/music/ArtistLinks';
import { VolumeControl } from '@/components/player/PersistentPlayer';
import { useNowPlaying } from '@/components/player/nowPlayingStore';

type Tone = 'good' | 'warn' | 'bad' | undefined;

function syncBadge(driftMs: number | null, status: SyncStatus, localPaused?: boolean): { tone: Tone; text: string } {
  if (localPaused || status === 'paused') return { tone: undefined, text: 'Paused on device' };
  if (status === 'buffering') return { tone: 'warn', text: 'Buffering' };
  if (status === 'preparing' || status === 'waiting') return { tone: 'warn', text: 'Getting ready' };
  if (driftMs === null) return { tone: undefined, text: status === 'idle' ? 'Idle' : 'Measuring' };
  const abs = Math.abs(driftMs);
  const t = `${abs} ms`;
  if (abs <= 15) return { tone: 'good', text: `In sync · ${t}` };
  if (abs <= 60) return { tone: 'warn', text: `Aligning · ${t}` };
  return { tone: 'bad', text: `Catching up · ${t}` };
}

function netLabel(rtt: number) {
  if (rtt <= 0) return 'measuring…';
  return `${rtt} ms ${rtt < 80 ? '· excellent' : rtt < 200 ? '· good' : '· slow'}`;
}

function StatusChip({ tone, text }: { tone: Tone; text: string }) {
  return (
    <span className="status-chip" data-tone={tone}>
      <i />
      {text}
    </span>
  );
}

function personOf(name: string) {
  const [who] = name.split(' · ');
  return { username: who || 'guest', displayName: who };
}

const PERM_LABELS: { key: keyof RoomPerms; label: string; verb: string; hint: string; icon: React.ReactNode }[] = [
  { key: 'view', label: 'See queue', verb: 'see the queue', hint: 'See the queue, autoplay and played songs', icon: <Eye size={14} /> },
  { key: 'queue', label: 'Edit queue', verb: 'edit the queue', hint: 'Add, remove and reorder songs in the queue', icon: <ListMusic size={14} /> },
  { key: 'playback', label: 'Control playback', verb: 'control playback', hint: 'Play songs, skip, seek and pause for everyone', icon: <SkipForward size={14} /> },
];

/** The host's per-guest permission switches. */
function PermToggles({ peerId, perms, who }: { peerId: string; perms: RoomPerms; who: string }) {
  const { setPeerPermissions } = useSocket();
  return (
    <div className="perm-toggles" role="group" aria-label={`What ${who} can change`}>
      {PERM_LABELS.map((p) => (
        <button
          key={p.key}
          type="button"
          className="perm-chip"
          aria-pressed={perms[p.key]}
          title={`${p.hint} — ${perms[p.key] ? 'allowed' : 'not allowed'}`}
          onClick={() => {
            setPeerPermissions(peerId, { [p.key]: !perms[p.key] });
            toast(`${who} ${perms[p.key] ? 'can no longer' : 'can now'} ${p.verb}`, 'success');
          }}
        >
          {perms[p.key] ? <Unlock size={13} /> : <Lock size={13} />}
          {p.icon}
          {p.label}
        </button>
      ))}
    </div>
  );
}

/** A guest device row with the host's remote controls. */
function GuestDevice({ peer }: { peer: PeerStat }) {
  const { commandPeer } = useSocket();
  const [vol, setVol] = useState<number | null>(null);
  const [kick, setKick] = useState(false);
  const shownVol = vol ?? peer.volume ?? 0;
  const badge = syncBadge(peer.driftMs, peer.status, peer.localPaused);
  const [who, device] = peer.name.includes(' · ') ? peer.name.split(' · ') : [peer.name, ''];
  const muted = peer.muted || shownVol === 0;
  return (
    <div className="device">
      <Avatar user={{ ...personOf(peer.name), avatarUrl: peer.avatarUrl ?? null }} size={42} />
      <div style={{ minWidth: 0 }}>
        <div className="device-name"><span className="truncate">{who}</span></div>
        <div className="device-meta">
          <StatusChip {...badge} />
          {device && <span><Smartphone size={12} /> {device}</span>}
          {peer.rttMs > 0 && <span><Wifi size={12} /> {peer.rttMs} ms</span>}
        </div>
        <PermToggles peerId={peer.id} perms={peer.perms ?? DEFAULT_PERMS} who={who} />
      </div>
      <div className="device-controls">
        <button
          type="button"
          className="icon-btn"
          onClick={() => commandPeer(peer.id, peer.localPaused ? 'resume' : 'pause')}
          aria-label={peer.localPaused ? `Resume music on ${who}'s device` : `Pause music on ${who}'s device`}
          title={peer.localPaused ? 'Resume on this device' : 'Pause on this device'}
        >
          {peer.localPaused ? <Play size={18} fill="currentColor" /> : <Pause size={18} fill="currentColor" />}
        </button>
        <div className="device-vol">
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => commandPeer(peer.id, muted ? 'unmute' : 'mute')}
            aria-label={muted ? `Unmute ${who}` : `Mute ${who}`}
            title={muted ? 'Unmute' : 'Mute'}
          >
            {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
          <input
            type="range"
            className="range"
            min={0}
            max={100}
            value={peer.muted ? 0 : shownVol}
            disabled={peer.volume === null}
            aria-label={`${who}'s volume`}
            onChange={(e) => setVol(Number(e.target.value))}
            onPointerUp={() => {
              if (vol !== null) commandPeer(peer.id, 'volume', vol);
              setVol(null);
            }}
            onKeyUp={() => {
              if (vol !== null) commandPeer(peer.id, 'volume', vol);
              setVol(null);
            }}
            style={{ ['--fill' as string]: `${peer.muted ? 0 : shownVol}%` }}
          />
          <span className="small subtle tabular" style={{ minWidth: 26, textAlign: 'right' }}>{peer.volume === null ? '–' : peer.muted ? 0 : shownVol}</span>
        </div>
        <button type="button" className="icon-btn" onClick={() => setKick(true)} aria-label={`Remove ${who} from the room`} title="Remove from room">
          <UserX size={17} />
        </button>
      </div>
      <Dialog
        open={kick}
        onClose={() => setKick(false)}
        title={`Remove ${who}?`}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setKick(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={() => { commandPeer(peer.id, 'kick'); setKick(false); toast(`${who} was removed`, 'success'); }}>Remove</button>
          </>
        }
      >
        <p>They’ll leave the room. They can rejoin with the PIN while the room is open.</p>
      </Dialog>
    </div>
  );
}

function ThisDevice({ title = 'This device' }: { title?: string }) {
  const { driftMs, status, clockOffset, rtt, localPaused } = usePlayerStore(
    useShallow((s) => ({ driftMs: s.sync.driftMs, status: s.sync.status, clockOffset: s.sync.clockOffset, rtt: s.sync.rtt, localPaused: s.sync.localPaused })),
  );
  const outputOffsetMs = usePlayerStore((s) => s.outputOffsetMs);
  const setOutputOffset = usePlayerStore((s) => s.setOutputOffset);
  const b = syncBadge(driftMs, status, localPaused);
  const pct = ((outputOffsetMs + 300) / 600) * 100;
  return (
    <div className="panel">
      <div className="panel-head"><h3><Gauge size={18} /> {title}</h3><StatusChip {...b} /></div>
      <dl className="kv">
        <dt>Network</dt><dd>{netLabel(rtt)}</dd>
        <dt>Clock offset</dt><dd>{clockOffset >= 0 ? '+' : ''}{clockOffset} ms (compensated)</dd>
      </dl>
      <label className="field" style={{ marginTop: 18 }}>
        <span className="field-label">
          Speaker delay compensation
          <span className="counter" style={{ color: 'var(--text)' }}>{outputOffsetMs > 0 ? '+' : ''}{outputOffsetMs} ms</span>
        </span>
        <input type="range" className="range" min={-300} max={300} step={5} value={outputOffsetMs} onChange={(e) => setOutputOffset(Number(e.target.value))} aria-label="Speaker delay compensation in milliseconds" style={{ ['--fill' as string]: `${pct}%` }} />
        <span className="hint">Bluetooth speaker or headphones sound late? Slide right until this device lines up (usually +150–250 ms).</span>
      </label>
      {outputOffsetMs !== 0 && <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => setOutputOffset(0)}>Reset</button>}
    </div>
  );
}

function NowPlayingCard() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  if (!currentTrack) {
    return (
      <div className="panel" style={{ textAlign: 'center', padding: 32 }}>
        <p>Nothing playing yet.</p>
        <Link href="/" className="btn btn-light" style={{ marginTop: 12 }}>Pick a song</Link>
      </div>
    );
  }
  return (
    <div className="panel" style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
      <Artwork src={currentTrack.thumbnailUrl} seed={currentTrack.videoId} style={{ width: 76, height: 76, borderRadius: 10 }} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="small subtle" style={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{isPlaying ? 'Playing for everyone' : 'Paused for everyone'}</div>
        <div style={{ fontWeight: 800, fontSize: '1.1rem' }} className="truncate">{currentTrack.title}</div>
        <div className="small truncate"><ArtistLinks track={currentTrack} /></div>
      </div>
    </div>
  );
}

function Qr({ text }: { text: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let off = false;
    QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0a0a0c', light: '#ffffff' } })
      .then((s) => !off && setSvg(s))
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [text]);
  // SVG markup is generated locally by the qrcode library (no user HTML).
  return <div className="qr" aria-label="QR code to join this room" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function HostRoom() {
  const { sync, leaveSession, commandPeer, setPeerPermissions } = useSocket();
  const user = useUserStore((s) => s.user);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const health = useQuery({ queryKey: ['health'], queryFn: () => api<{ lan: string[] }>('/api/health'), staleTime: Infinity });
  const origin = useOrigin();
  // Phones can't open "localhost", and some songs won't play on raw-IP pages: share a hostname.
  const ipHost = /^https?:\/\/(\d{1,3}(?:\.\d{1,3}){3})(:\d+)?$/.exec(origin);
  const base = /\/\/(localhost|127\.)/.test(origin) && health.data?.lan[0]
    ? health.data.lan[0]
    : ipHost
      ? `${origin.startsWith('https') ? 'https' : 'http'}://${ipHost[1].replace(/\./g, '-')}.nip.io${ipHost[2] ?? ''}`
      : origin;
  const joinUrl = sync.pin && base ? `${base}/sync?join=${sync.pin}` : '';
  const anyPlaying = sync.peers.some((p) => !p.localPaused);
  const allMuted = sync.peers.length > 0 && sync.peers.every((p) => p.muted || p.volume === 0);
  const everyone = (key: keyof RoomPerms) => sync.peers.length > 0 && sync.peers.every((p) => p.perms?.[key]);

  return (
    <>
      <div className="party-hero fade-in" style={{ display: 'flex', gap: 32, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div className="hero-kind" style={{ marginBottom: 12 }}><i className="live-dot" style={{ color: 'var(--success)' }} /> Your room is live</div>
          <div className="pin-display" aria-label={`Room PIN ${sync.pin ?? ''}`}>
            {(sync.pin ?? '····').split('').map((d, i) => <span key={i}>{d}</span>)}
          </div>
          <p style={{ marginTop: 16 }}>Friends open Spoty-Fire → <b style={{ color: 'var(--text)' }}>Listen together</b> → enter this PIN, or scan the code.</p>
          <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-light" onClick={() => navigator.clipboard.writeText(sync.pin ?? '').then(() => toast('PIN copied', 'success'), () => toast('Couldn’t copy', 'error'))}>
              <Copy size={16} /> Copy PIN
            </button>
            {joinUrl && (
              <button type="button" className="btn btn-outline" onClick={() => navigator.clipboard.writeText(joinUrl).then(() => toast('Invite link copied', 'success'), () => toast('Couldn’t copy', 'error'))}>
                Copy invite link
              </button>
            )}
          </div>
        </div>
        {joinUrl && <Qr text={joinUrl} />}
      </div>

      <div className="room-grid">
        <div className="panel">
          <div className="panel-head">
            <h3><Users size={18} /> Devices <span className="subtle" style={{ fontWeight: 600 }}>({sync.connectedPeers})</span></h3>
            {sync.peers.length > 0 && (
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => commandPeer('*', anyPlaying ? 'pause' : 'resume')}>
                  {anyPlaying ? <><Pause size={14} /> Pause all</> : <><Play size={14} /> Resume all</>}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => commandPeer('*', allMuted ? 'unmute' : 'mute')}>
                  {allMuted ? <><Volume2 size={14} /> Unmute all</> : <><VolumeX size={14} /> Mute all</>}
                </button>
              </div>
            )}
          </div>
          {sync.peers.length > 1 && (
            <div className="perm-all">
              <span className="small subtle">Everyone:</span>
              {PERM_LABELS.map((p) => {
                const on = everyone(p.key);
                return (
                  <button
                    key={p.key}
                    type="button"
                    className="perm-chip"
                    aria-pressed={on}
                    onClick={() => {
                      setPeerPermissions('*', { [p.key]: !on });
                      toast(`${on ? 'Guests can no longer' : 'Every guest can now'} ${p.verb}`, 'success');
                    }}
                  >
                    {on ? <Unlock size={13} /> : <Lock size={13} />}
                    {p.icon}
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}
          <div className="device">
            <Avatar user={user ?? { username: 'you', displayName: 'You' }} size={42} />
            <div style={{ minWidth: 0 }}>
              <div className="device-name">You <Crown size={14} color="var(--warning)" /></div>
              <div className="device-meta"><StatusChip {...syncBadge(sync.driftMs, sync.status)} /><span>Host · controls playback</span></div>
            </div>
            <div className="device-controls"><VolumeControl width={110} /></div>
          </div>
          {sync.peers.map((p) => <GuestDevice key={p.id} peer={p} />)}
          {sync.peers.length === 0 && (
            <div className="empty" style={{ padding: '28px 12px' }}>
              <Smartphone size={26} color="var(--text-3)" />
              <p className="small">Waiting for friends to join… Share the PIN or QR code.</p>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <NowPlayingCard />
          <p className="small subtle" style={{ padding: '0 4px' }}>Play, pause, seek and skip from the player — every device follows within milliseconds. You can pause, mute or set the volume of any guest’s device from this list.</p>
          <ThisDevice />
          <button type="button" className="btn btn-danger" onClick={() => setConfirmEnd(true)}><Power size={16} /> End room for everyone</button>
        </div>
      </div>
      <Dialog
        open={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        title="End this room?"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmEnd(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={() => { leaveSession(); setConfirmEnd(false); toast('Room ended', 'success'); }}>End room</button>
          </>
        }
      >
        <p>Everyone will be disconnected and the PIN stops working.</p>
      </Dialog>
    </>
  );
}

function GuestRoom() {
  const { sync, leaveSession, setLocalPause } = useSocket();
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const paused = sync.localPaused;
  return (
    <>
      <div className="party-hero fade-in" style={{ display: 'flex', gap: 28, alignItems: 'center', flexWrap: 'wrap' }}>
        {currentTrack ? (
          <Artwork src={currentTrack.thumbnailUrl} seed={currentTrack.videoId} style={{ width: 150, height: 150, borderRadius: 14, boxShadow: 'var(--shadow-lg)' }} />
        ) : (
          <div className="feature-icon" style={{ width: 150, height: 150, borderRadius: 14, marginBottom: 0 }}><Headphones size={48} /></div>
        )}
        <div style={{ flex: 1, minWidth: 240 }}>
          <div className="hero-kind" style={{ marginBottom: 10 }}><i className="live-dot" style={{ color: 'var(--success)' }} /> Listening together · {sync.connectedPeers} device{sync.connectedPeers === 1 ? '' : 's'}</div>
          <h1 style={{ fontSize: 'clamp(1.6rem, 3.4vw, 2.4rem)' }} className="truncate">{currentTrack ? currentTrack.title : 'Waiting for the host…'}</h1>
          {currentTrack && <p style={{ marginTop: 6 }}><ArtistLinks track={currentTrack} /></p>}
          <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="btn btn-light btn-lg" onClick={() => setLocalPause(!paused)} disabled={!currentTrack}>
              {paused ? <><Play size={18} fill="currentColor" /> Resume on this device</> : <><Pause size={18} fill="currentColor" /> Pause on this device</>}
            </button>
            <VolumeControl width={120} />
          </div>
          <p className="small subtle" style={{ marginTop: 12 }}>
            {paused ? 'Paused here only — the room keeps playing. Resume to jump back in, perfectly in sync.' : isPlaying ? (sync.perms.playback ? 'You can control the room’s music. Pausing here won’t affect anyone else.' : 'The host controls the music. Pausing here won’t affect anyone else.') : 'The music is paused for the room.'}
          </p>
        </div>
      </div>
      <div className="room-grid">
        <ThisDevice title="Your sync" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="panel">
            <h3 style={{ marginBottom: 10 }}>What you can do</h3>
            <div className="perm-list">
              {PERM_LABELS.map((p) => (
                <div key={p.key} className="perm-line" data-on={sync.perms[p.key]}>
                  {sync.perms[p.key] ? <Unlock size={15} /> : <Lock size={15} />}
                  <div>
                    <b>{p.label}</b>
                    <span className="small subtle">{sync.perms[p.key] ? p.hint : p.key === 'view' ? 'The host has hidden the queue' : 'Only the host can do this — ask them for permission'}</span>
                  </div>
                </div>
              ))}
            </div>
            <button type="button" className="btn btn-outline btn-sm" style={{ marginTop: 14 }} onClick={() => useNowPlaying.getState().show('queue')} disabled={!currentTrack}>
              <ListMusic size={15} /> {sync.perms.queue || sync.perms.playback ? 'Open the queue' : 'See the queue'}
            </button>
          </div>
          <div className="panel">
            <h3 style={{ marginBottom: 8 }}>How it works</h3>
            <p className="small">Every device plays from a shared, clock-calibrated timeline. You can pause or change the volume on your own device anytime — and so can the host.</p>
          </div>
          <button type="button" className="btn btn-outline" onClick={leaveSession}><LogOut size={16} /> Leave room</button>
        </div>
      </div>
    </>
  );
}

function Lobby() {
  const router = useRouter();
  const sp = useSearchParams();
  const { isConnected, createSession, joinByPin } = useSocket();
  const user = useUserStore((s) => s.user);
  const [pin, setPin] = useState(['', '', '', '']);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'host' | 'join' | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const autoJoin = useRef(sp.get('join'));

  const submit = async (code: string) => {
    if (!/^\d{4}$/.test(code) || busy) return;
    setBusy('join');
    setError('');
    const res = await joinByPin(code, user?.id);
    setBusy(null);
    if (!res.ok) {
      setError(res.error ?? 'Couldn’t join the room');
      setPin(['', '', '', '']);
      inputs.current[0]?.focus();
    } else {
      toast('You joined the room 🎧', 'success');
      router.replace('/sync');
    }
  };

  // ?join=1234 (invite link / QR): fill in and join as soon as we're connected.
  useEffect(() => {
    const code = autoJoin.current;
    if (!code || !/^\d{4}$/.test(code) || !isConnected) return;
    autoJoin.current = null;
    setPin(code.split(''));
    void submit(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected]);

  const onDigit = (i: number, raw: string) => {
    const digits = raw.replace(/\D/g, '');
    if (digits.length > 1) {
      const next = digits.slice(0, 4).padEnd(4, ' ').split('').map((d) => d.trim());
      setPin(next);
      setError('');
      const code = next.join('');
      if (code.length === 4) void submit(code);
      else inputs.current[Math.min(code.length, 3)]?.focus();
      return;
    }
    const next = [...pin];
    next[i] = digits;
    setPin(next);
    setError('');
    if (digits && i < 3) inputs.current[i + 1]?.focus();
    if (digits && next.every(Boolean)) void submit(next.join(''));
  };

  const host = async () => {
    setBusy('host');
    const res = await createSession(user?.id);
    setBusy(null);
    if (!res.ok) toast(res.error ?? 'Couldn’t start a room', 'error');
  };

  return (
    <>
      <div className="party-hero fade-in">
        <div className="hero-kind" style={{ marginBottom: 14 }}><Radio size={14} /> Listen together</div>
        <h1>One song. Every device. Perfectly in sync.</h1>
        <p style={{ maxWidth: 600, marginTop: 14 }}>
          Turn phones, laptops and speakers into one sound system. Clock-calibrated playback keeps every device within a few milliseconds — and the host can control each one.
        </p>
        <div className="status-chip" data-tone={isConnected ? 'good' : 'warn'} style={{ marginTop: 18 }}>
          <i /> {isConnected ? 'Connected to the sync server' : 'Connecting to the sync server…'}
        </div>
        {!isConnected && <p className="small subtle" style={{ marginTop: 8 }}>Make sure the sync server is running (<code>npm run dev:all</code>).</p>}
      </div>
      <div className="party-cards">
        <div className="panel">
          <div className="feature-icon"><Crown size={22} /></div>
          <h2 style={{ fontSize: '1.3rem', marginBottom: 6 }}>Host a room</h2>
          <p style={{ marginBottom: 22 }}>Get a 4-digit PIN. You choose the music; pause, mute or adjust any guest’s volume from your device list.</p>
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={host} disabled={!isConnected || busy !== null}>
            {busy === 'host' ? <span className="spinner" /> : <><Radio size={18} /> Start a room</>}
          </button>
        </div>
        <div className="panel">
          <div className="feature-icon"><Headphones size={22} /></div>
          <h2 style={{ fontSize: '1.3rem', marginBottom: 6 }}>Join a room</h2>
          <p style={{ marginBottom: 18 }}>Enter the PIN from your host.</p>
          <div className="pin-boxes" style={{ marginBottom: 16 }}>
            {pin.map((d, i) => (
              <input
                key={i}
                ref={(el) => {
                  inputs.current[i] = el;
                }}
                className="pin-box"
                value={d}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={i === 0 ? 4 : 1}
                aria-label={`PIN digit ${i + 1}`}
                aria-invalid={Boolean(error)}
                disabled={!isConnected || busy === 'join'}
                onChange={(e) => onDigit(i, e.target.value)}
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Backspace' && !pin[i] && i > 0) inputs.current[i - 1]?.focus();
                  if (e.key === 'ArrowLeft' && i > 0) inputs.current[i - 1]?.focus();
                  if (e.key === 'ArrowRight' && i < 3) inputs.current[i + 1]?.focus();
                  if (e.key === 'Enter') void submit(pin.join(''));
                }}
              />
            ))}
          </div>
          {error && <p className="hint err" style={{ justifyContent: 'center', marginBottom: 12 }} role="alert">{error}</p>}
          <button type="button" className="btn btn-light btn-lg btn-block" onClick={() => submit(pin.join(''))} disabled={!isConnected || pin.join('').length !== 4 || busy !== null}>
            {busy === 'join' ? <span className="spinner" /> : 'Join room'}
          </button>
        </div>
      </div>
    </>
  );
}

export function PartyView() {
  const { sync } = useSocket();
  // Activate this tab's player now, while it's visible: browsers won't START media in a
  // background tab, so this lets synced playback begin even after you switch tabs.
  useEffect(() => {
    syncController.unlock();
  }, []);
  return (
    <div className="page" style={{ maxWidth: 1180 }}>
      <section className="section">
        {!sync.sessionId ? <Lobby /> : sync.isHost ? <HostRoom /> : <GuestRoom />}
      </section>
    </div>
  );
}
