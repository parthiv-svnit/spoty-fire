/**
 * Party-sync client: one module-level Socket.io connection (handlers registered once).
 *
 *  - Clock: bursts of `ntp_ping {t0}` → `ntp_pong {t0, serverTime}`; the offset comes
 *    from the lowest-RTT recent sample (least affected by queueing delay).
 *  - Timeline: the host publishes anchors (`host_anchor`); the server stores the latest
 *    and relays `sync_anchor` to guests. Every device — host included — follows the
 *    anchor with the sync controller (scheduled starts + tempo-pulse drift correction).
 *  - Guests report their measured offset (`sync_report`); the host sees `peer_stats`.
 */
import { io, type Socket } from 'socket.io-client';
import { DEFAULT_PERMS, usePlayerStore, type PeerStat, type QueuePos, type RoomPerms, type RoomQueue } from '@/store/playerStore';
import type { Track } from '@/lib/music/types';
import { useUserStore } from '@/store/userStore';
import { syncController, type Anchor } from '@/lib/syncController';
import { toast } from '@/components/ui/Toaster';

interface SessionAck {
  ok: boolean;
  error?: string;
  sessionId?: string;
  isHost?: boolean;
  pin?: string | null;
  hostKey?: string;
  peers?: number;
  anchor?: Anchor | null;
  queue?: RoomQueue | null;
  perms?: RoomPerms;
}

const NTP_INTERVAL_MS = 10_000;
const NTP_SAMPLES = 16;
const ACK_TIMEOUT_MS = 8000;
const RESUME_KEY = 'sf-sync-session';

let socket: Socket | null = null;
let initialized = false;
let samples: { offset: number; rtt: number }[] = [];
let hostKey: string | null = null;

const LOOPBACK = /^(localhost|127(?:\.\d+){3}|\[?::1\]?|0\.0\.0\.0)$/i;

/**
 * Where the sync server lives. Defaults to the page's own host on port 3001. A configured
 * URL that points at localhost is rewritten to the page's host when the page itself was
 * opened via a LAN address (e.g. http://192.168.1.20:3000 on a phone) — otherwise the
 * phone would look for the sync server on itself.
 */
function resolveSocketUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SOCKET_URL?.trim();
  if (typeof window === 'undefined') return configured || 'http://localhost:3001';
  const page = window.location;
  if (!configured) return `${page.protocol}//${page.hostname}:3001`;
  try {
    const url = new URL(configured);
    if (LOOPBACK.test(url.hostname) && !LOOPBACK.test(page.hostname)) {
      url.hostname = page.hostname;
      return url.toString().replace(/\/$/, '');
    }
  } catch {
    /* not a URL — use as-is */
  }
  return configured;
}

const store = () => usePlayerStore.getState();

/** Current time on the server's clock. */
export function serverNow(): number {
  return Date.now() + store().sync.clockOffset;
}

function identity(): { name: string; avatarUrl?: string; guestKey: string } {
  const user = useUserStore.getState().user;
  const avatar = user?.avatarUrl?.startsWith('https://') ? user.avatarUrl : undefined;
  return { name: deviceName(user ? user.displayName || user.username : undefined), avatarUrl: avatar, guestKey: deviceKey() };
}

/** Random, stable id of this browser: the host's permissions for this device follow it. */
function deviceKey(): string {
  const KEY = 'sf-device-key';
  try {
    let key = localStorage.getItem(KEY);
    if (!key || !/^[\w-]{8,64}$/.test(key)) {
      key = crypto.randomUUID();
      localStorage.setItem(KEY, key);
    }
    return key;
  } catch {
    return (deviceKeyFallback ??= `dev-${Math.random().toString(36).slice(2, 14)}`);
  }
}
let deviceKeyFallback: string | null = null;

function deviceName(user?: string): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  const device = `${browser}${os ? ` · ${os}` : ''}`;
  return user ? `${user} · ${device}` : device;
}

// ── Session persistence (survives reloads within the tab) ─────────────────────
type Resume = { sessionId: string; isHost: boolean; pin: string | null; hostKey: string | null };
function saveResume(data: Resume) {
  try {
    sessionStorage.setItem(RESUME_KEY, JSON.stringify(data));
  } catch {
    /* storage unavailable */
  }
}
function loadResume(): Resume | null {
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function clearResume() {
  try {
    sessionStorage.removeItem(RESUME_KEY);
  } catch {
    /* storage unavailable */
  }
}

// ── Clock calibration ─────────────────────────────────────────────────────────
function ntpPing() {
  if (socket?.connected) socket.emit('ntp_ping', { t0: Date.now() });
}

function onNtpPong({ t0, serverTime }: { t0: number; serverTime: number }) {
  const t1 = Date.now();
  const rtt = t1 - t0;
  if (rtt < 0 || rtt > 10_000) return;
  samples.push({ offset: serverTime + rtt / 2 - t1, rtt });
  if (samples.length > NTP_SAMPLES) samples.shift();
  const best = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
  store().setSync({ clockOffset: Math.round(best.offset * 10) / 10, rtt: best.rtt });
}

function calibrateBurst(count = 8) {
  for (let i = 0; i < count; i++) setTimeout(ntpPing, i * 120);
}

// ── Host: translate local actions into timeline anchors ───────────────────────
function watchHostChanges() {
  usePlayerStore.subscribe((s, prev) => {
    if (!s.sync.sessionId || !s.sync.isHost || !syncController.active) return;
    if (s.currentTrack?.videoId !== prev.currentTrack?.videoId) syncController.hostAction('track');
    else if (s.seekRequest !== prev.seekRequest && s.seekRequest) syncController.hostAction('seek', s.seekRequest.time);
    else if (s.isPlaying !== prev.isPlaying) syncController.hostAction(s.isPlaying ? 'play' : 'pause');
  });
}

// ── Host: mirror the play order to guests ─────────────────────────────────────
let queueTimer: ReturnType<typeof setTimeout> | null = null;
function publishQueue(now = false) {
  const send = () => {
    queueTimer = null;
    const s = store();
    if (!s.sync.sessionId || !s.sync.isHost || !socket?.connected) return;
    const queue: RoomQueue = {
      history: s.history.slice(-40),
      current: s.currentTrack,
      queue: s.queue.slice(0, 200),
      autoQueue: s.autoplay ? s.autoQueue.slice(0, 30) : [],
      autoplay: s.autoplay,
      source: s.queueSource,
    };
    socket.emit('host_queue', { sessionId: s.sync.sessionId, queue });
  };
  if (queueTimer) clearTimeout(queueTimer);
  if (now) send();
  else queueTimer = setTimeout(send, 120);
}

function watchHostQueue() {
  usePlayerStore.subscribe((s, prev) => {
    if (!s.sync.sessionId || !s.sync.isHost) return;
    if (
      s.history !== prev.history || s.currentTrack !== prev.currentTrack || s.queue !== prev.queue ||
      s.autoQueue !== prev.autoQueue || s.autoplay !== prev.autoplay || s.queueSource !== prev.queueSource
    ) {
      publishQueue();
    }
  });
}

/**
 * Host: apply a guest's change (the sync server already checked the guest's permission).
 * Positions come from the guest's (possibly slightly older) copy, so each is checked against
 * the song it named and looked up by id when the list has moved since.
 */
async function applyGuestAction(from: { name: string }, action: string, args: Record<string, unknown>) {
  const s = store();
  const listOf = (list: QueuePos['list']) => (list === 'past' ? s.history : list === 'queue' ? s.queue : s.autoQueue);
  // Guests see only the last 40 played songs.
  const offset = (list: QueuePos['list']) => (list === 'past' ? Math.max(0, s.history.length - 40) : 0);
  const resolve = (pos: QueuePos, videoId: string): QueuePos | null => {
    const list = listOf(pos.list);
    const at = pos.index + offset(pos.list);
    if (list[at]?.videoId === videoId) return { list: pos.list, index: at };
    const found = list.findIndex((t) => t.videoId === videoId);
    return found === -1 ? null : { list: pos.list, index: found };
  };
  const who = from.name.split(' · ')[0];
  switch (action) {
    case 'add': {
      const tracks = args.tracks as Track[];
      if (args.next) s.addToQueueNext(tracks);
      else s.addToQueue(tracks);
      toast(`${who} added ${tracks.length > 1 ? `${tracks.length} songs` : `“${tracks[0].title}”`} to the queue`, 'info');
      break;
    }
    case 'remove': {
      const p = resolve(args.pos as QueuePos, args.videoId as string);
      if (!p) break;
      if (p.list === 'past') s.removeFromHistory(p.index);
      else if (p.list === 'queue') s.removeFromQueue(p.index);
      else s.removeFromAutoQueue(p.index);
      break;
    }
    case 'move': {
      const f = resolve(args.from as QueuePos, args.videoId as string);
      const to = args.to as QueuePos;
      if (f) s.moveQueueItem(f, { list: to.list, index: to.index + offset(to.list) });
      break;
    }
    case 'clear':
      s.clearQueue();
      break;
    case 'autoplay':
      if (s.autoplay !== Boolean(args.on)) s.toggleAutoplay();
      break;
    case 'play': {
      const p = resolve(args.pos as QueuePos, args.videoId as string);
      if (!p) break;
      if (p.list === 'past') s.playFromHistory(p.index);
      else if (p.list === 'queue') s.playFromQueue(p.index);
      else s.playFromAutoQueue(p.index);
      break;
    }
    case 'next':
      s.playNext();
      break;
    case 'prev':
      s.playPrev();
      break;
    case 'toggle':
      s.togglePlay();
      break;
    case 'seek':
      s.seek(Number(args.time));
      break;
    case 'playList': {
      const tracks = args.tracks as Track[];
      if (args.shuffle) s.shufflePlay(tracks, (args.source as string | null) ?? null);
      else s.playTrackList(tracks, Number(args.index) || 0, (args.source as string | null) ?? null);
      toast(`${who} started ${args.source ? `“${args.source}”` : 'a new list'}`, 'info');
      break;
    }
    case 'radio': {
      const track = args.track as Track;
      const { startRadio } = await import('@/lib/playback');
      await startRadio(track);
      toast(`${who} played “${track.title}”`, 'info');
      break;
    }
  }
}

/** Guests: tell the host right away when this device's volume / mute / pause changes. */
function watchGuestDevice() {
  let timer: ReturnType<typeof setTimeout> | null = null;
  usePlayerStore.subscribe((s, prev) => {
    if (!s.sync.sessionId || s.sync.isHost) return;
    if (s.volume === prev.volume && s.isMuted === prev.isMuted && s.sync.localPaused === prev.sync.localPaused) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => syncController.reportNow(), 120);
  });
}

function startController(isHost: boolean) {
  syncController.start(isHost ? 'host' : 'guest', {
    publish: (anchor) => {
      const { sessionId } = store().sync;
      if (socket?.connected && sessionId) socket.emit('host_anchor', { sessionId, anchor });
    },
    report: (stats) => {
      const s = store();
      const { sessionId, rtt, localPaused } = s.sync;
      if (socket?.connected && sessionId) {
        socket.emit('sync_report', { sessionId, ...stats, rttMs: rtt, localPaused, volume: s.volume, muted: s.isMuted });
      }
    },
  });
}

// ── Session lifecycle ─────────────────────────────────────────────────────────
function adoptSession(ack: SessionAck) {
  if (!ack.ok || !ack.sessionId) return;
  if (ack.hostKey) hostKey = ack.hostKey;
  const isHost = Boolean(ack.isHost);
  const wasActiveAs = syncController.active ? syncController.role : null;

  store().setSync({
    sessionId: ack.sessionId,
    isHost,
    pin: ack.pin ?? null,
    connectedPeers: ack.peers ?? 1,
    connectionQuality: 'connected',
  });
  saveResume({ sessionId: ack.sessionId, isHost, pin: ack.pin ?? null, hostKey });
  if (isHost) publishQueue(true);
  else store().setSync({ perms: ack.perms ?? DEFAULT_PERMS, roomQueue: ack.queue ?? null });

  if (wasActiveAs !== (isHost ? 'host' : 'guest')) startController(isHost);
  if (ack.anchor) syncController.applyAnchor(ack.anchor);
  else if (isHost) syncController.hostAction('init');
}

function endLocalSession() {
  syncController.stop();
  hostKey = null;
  clearResume();
  store().clearSync();
}

function emitWithAck(event: string, payload: object): Promise<SessionAck> {
  return new Promise((resolve) => {
    const sock = getSocket();
    if (!sock.connected) {
      resolve({ ok: false, error: 'Not connected to the sync server' });
      return;
    }
    sock.timeout(ACK_TIMEOUT_MS).emit(event, payload, (err: Error | null, res: SessionAck) => {
      resolve(err ? { ok: false, error: 'The sync server did not respond. Please try again.' } : res);
    });
  });
}

async function tryResume() {
  const s = store();
  const saved: Resume | null = s.sync.sessionId
    ? { sessionId: s.sync.sessionId, isHost: s.sync.isHost, pin: s.sync.pin, hostKey }
    : loadResume();
  if (!saved) return;
  if (saved.hostKey) hostKey = saved.hostKey;

  const ack = await emitWithAck('resume_session', { sessionId: saved.sessionId, hostKey: saved.hostKey, ...identity() });
  if (ack.ok) adoptSession(ack);
  else endLocalSession();
}

// ── Socket setup ──────────────────────────────────────────────────────────────
function getSocket(): Socket {
  if (!socket) {
    socket = io(resolveSocketUrl(), {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
      timeout: 10_000,
    });
  }
  return socket;
}

/** Idempotent: connects and wires all handlers on first call (browser only). */
export function initSync() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const sock = getSocket();

  sock.on('connect', () => {
    samples = [];
    store().setSocketConnected(true);
    store().setSync({ connectionQuality: 'connected' });
    calibrateBurst();
    // Resume after the first calibration samples so scheduled starts use a good offset.
    setTimeout(() => void tryResume(), 400);
  });
  sock.on('disconnect', () => {
    store().setSocketConnected(false);
    store().setSync({ connectionQuality: store().sync.sessionId ? 'reconnecting' : 'disconnected' });
  });
  sock.io.on('reconnect_attempt', () => {
    if (store().sync.sessionId) store().setSync({ connectionQuality: 'reconnecting' });
  });
  sock.on('connect_error', () => {
    if (!store().sync.sessionId) store().setSync({ connectionQuality: 'disconnected' });
  });

  sock.on('ntp_pong', onNtpPong);
  sock.on('sync_anchor', (anchor: Anchor) => {
    if (!store().sync.isHost) syncController.applyAnchor(anchor);
  });
  sock.on('peer_count', ({ count }: { count: number }) => store().setSync({ connectedPeers: count }));
  sock.on('peer_stats', ({ peers }: { peers: PeerStat[] }) => store().setSync({ peers }));
  sock.on('room_queue', (queue: RoomQueue | null) => {
    if (store().sync.sessionId && !store().sync.isHost) store().setSync({ roomQueue: queue });
  });
  sock.on('permissions', ({ perms }: { perms: RoomPerms }) => {
    const before = store().sync.perms;
    store().setSync({ perms });
    const granted = [perms.queue && !before.queue && 'edit the queue', perms.playback && !before.playback && 'control playback'].filter(Boolean);
    const revoked = [!perms.queue && before.queue && 'edit the queue', !perms.playback && before.playback && 'control playback'].filter(Boolean);
    if (perms.view !== before.view) toast(perms.view ? 'The host shared the queue with you' : 'The host hid the queue', 'info');
    if (granted.length) toast(`The host lets you ${granted.join(' and ')}`, 'success');
    else if (revoked.length) toast(`You can no longer ${revoked.join(' or ')}`, 'info');
  });
  sock.on('guest_action', ({ from, action, args }: { from: { name: string }; action: string; args: Record<string, unknown> }) => {
    if (store().sync.isHost) void applyGuestAction(from, action, args ?? {});
  });
  sock.on('session_ended', ({ reason }: { reason?: string } = {}) => {
    const wasIn = Boolean(store().sync.sessionId);
    endLocalSession();
    if (wasIn && reason) toast(reason.charAt(0).toUpperCase() + reason.slice(1), 'info');
  });
  sock.on('remote_command', ({ action, value }: { action: string; value?: number }) => {
    const s = store();
    if (!s.sync.sessionId || s.sync.isHost) return;
    switch (action) {
      case 'pause':
        syncController.setHold(true);
        toast('The host paused music on this device', 'info');
        break;
      case 'resume':
        syncController.setHold(false);
        toast('The host resumed music on this device', 'info');
        break;
      case 'volume':
        if (typeof value === 'number') s.setVolume(value);
        break;
      case 'mute':
        if (!s.isMuted) s.toggleMute();
        toast('The host muted this device', 'info');
        break;
      case 'unmute':
        if (s.isMuted) s.toggleMute();
        break;
    }
    syncController.reportNow();
  });

  setInterval(ntpPing, NTP_INTERVAL_MS);
  watchHostChanges();
  watchHostQueue();
  watchGuestDevice();
  sock.connect();
}

// ── Public actions ────────────────────────────────────────────────────────────
export async function createSession(hostId?: string): Promise<SessionAck> {
  calibrateBurst(4);
  const ack = await emitWithAck('create_session', { hostId: hostId ?? null });
  if (ack.ok) adoptSession(ack);
  return ack;
}

export async function joinByPin(pin: string, guestId?: string): Promise<SessionAck> {
  calibrateBurst(4);
  const ack = await emitWithAck('join_by_pin', { pin, guestId: guestId ?? null, ...identity() });
  if (ack.ok) adoptSession(ack);
  return ack;
}

/** Host: control one guest's device (or every guest with peerId '*'). */
export function commandPeer(peerId: string, action: 'pause' | 'resume' | 'volume' | 'mute' | 'unmute' | 'kick', value?: number) {
  const { sessionId, isHost } = store().sync;
  if (!sessionId || !isHost || !socket?.connected) return false;
  socket.emit('peer_command', { sessionId, peerId, action, value });
  // Optimistic UI: reflect the change until the guest's next report arrives.
  if (action !== 'kick') {
    const peers = store().sync.peers.map((p) =>
      peerId !== '*' && p.id !== peerId
        ? p
        : {
            ...p,
            ...(action === 'pause' ? { localPaused: true, status: 'paused' as const } : {}),
            ...(action === 'resume' ? { localPaused: false } : {}),
            ...(action === 'volume' && typeof value === 'number' ? { volume: value, muted: false } : {}),
            ...(action === 'mute' ? { muted: true } : {}),
            ...(action === 'unmute' ? { muted: false } : {}),
          },
    );
    store().setSync({ peers });
  } else {
    store().setSync({ peers: store().sync.peers.filter((p) => p.id !== peerId) });
  }
  return true;
}

/** Host: what one guest (or every guest with '*') may change. */
export function setPeerPermissions(peerId: string, perms: Partial<RoomPerms>) {
  const { sessionId, isHost } = store().sync;
  if (!sessionId || !isHost || !socket?.connected) return false;
  socket.emit('peer_permissions', { sessionId, peerId, perms });
  // Optimistic: the next peer_stats confirms it.
  store().setSync({
    peers: store().sync.peers.map((p) => (peerId === '*' || p.id === peerId ? { ...p, perms: { ...DEFAULT_PERMS, ...p.perms, ...perms } } : p)),
  });
  return true;
}

export type GuestAction =
  | { action: 'add'; args: { tracks: Track[]; next: boolean } }
  | { action: 'remove' | 'play'; args: { pos: QueuePos; videoId: string } }
  | { action: 'move'; args: { from: QueuePos; to: QueuePos; videoId: string } }
  | { action: 'seek'; args: { time: number } }
  | { action: 'autoplay'; args: { on: boolean } }
  | { action: 'playList'; args: { tracks: Track[]; index: number; source: string | null; shuffle?: boolean } }
  | { action: 'radio'; args: { track: Track } }
  | { action: 'clear' | 'next' | 'prev' | 'toggle'; args?: undefined };

/** Guest: ask the host's player to change something (needs the host's permission). */
export async function sendGuestAction({ action, args }: GuestAction): Promise<boolean> {
  const { sessionId, isHost } = store().sync;
  if (!sessionId || isHost) return false;
  const ack = await emitWithAck('guest_action', { sessionId, action, args: args ?? {} });
  if (!ack.ok) toast(ack.error ?? 'The host’s player didn’t respond', 'error');
  return ack.ok;
}

/** Guest: pause / resume playback on this device only. */
export function setLocalPause(paused: boolean) {
  syncController.setHold(paused);
}

/** Host ends the room for everyone; guest just leaves. */
export function leaveSession() {
  const { sessionId, isHost } = store().sync;
  if (sessionId && socket?.connected) socket.emit(isHost ? 'end_session' : 'leave_session', { sessionId });
  endLocalSession();
}
