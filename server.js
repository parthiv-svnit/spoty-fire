/**
 * server.js — Standalone Socket.io real-time sync server (default port 3001).
 *
 *  - Each session has one host + N guests. Sessions live in memory; PINs are also
 *    mirrored to Upstash Redis (when configured) so the Next.js API can validate them.
 *  - The host publishes timeline anchors (`host_anchor`): "track T is at position P at
 *    server time S". Anchors for play / seek / track changes are scheduled slightly in
 *    the future so every device can pre-buffer and start on the same millisecond.
 *    The server stores the latest anchor and relays it (`sync_anchor`) to guests.
 *  - Late joiners receive the stored anchor and compute the current position themselves.
 *  - Guests report their measured offset (`sync_report`); the host receives `peer_stats`.
 *  - A host that drops (network blip, page reload) has HOST_GRACE_MS to resume with
 *    its private hostKey before the session is closed for everyone.
 *
 * Runs fine without Redis: PIN pairing then works purely in memory.
 */
require('dotenv').config({ path: '.env.local', quiet: true });
require('dotenv').config({ path: '.env', quiet: true });

const { createServer } = require('http');
const { Server } = require('socket.io');
const { randomUUID, randomBytes } = require('crypto');

// ── Config ────────────────────────────────────────────────────────────────────
const PORT = Number(process.env.SOCKET_PORT || process.env.PORT || 3001);
const IS_PROD = process.env.NODE_ENV === 'production';
const PIN_TTL = 300; // seconds; refreshed while the session is alive
const PIN_REFRESH_MS = 120_000;
const HOST_GRACE_MS = 30_000;
const JOIN_ATTEMPTS_PER_MIN = 12;
const PIN_PREFIX = 'sf:pin:';
const SESSION_PREFIX = 'sf:session:';

// ── Upstash Redis (HTTP REST, best-effort) ────────────────────────────────────
const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const REDIS_ENABLED = Boolean(UPSTASH_URL && UPSTASH_TOKEN);

async function upstash(...args) {
  if (!REDIS_ENABLED) return null;
  try {
    const res = await fetch(`${UPSTASH_URL}/${args.map((a) => encodeURIComponent(String(a))).join('/')}`, {
      headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
      signal: AbortSignal.timeout(4000),
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    return json.result;
  } catch (err) {
    if (Date.now() - lastRedisWarn > 60_000) {
      lastRedisWarn = Date.now();
      console.warn(`[Redis] Upstash ${args[0]} failed (${err.cause?.code || err.message}) — continuing with in-memory PINs.`);
    }
    return null;
  }
}
let lastRedisWarn = 0;

// ── CORS ──────────────────────────────────────────────────────────────────────
const allowedOrigins = (process.env.SOCKET_CORS_ORIGINS || process.env.NEXT_PUBLIC_APP_URL || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

function corsOrigin(origin, callback) {
  // Dev: allow any origin (LAN devices, alternate ports). Prod: explicit allow-list.
  if (!IS_PROD || !origin || allowedOrigins.includes(origin)) return callback(null, true);
  callback(new Error(`Origin ${origin} not allowed`), false);
}

// ── HTTP + Socket.io ──────────────────────────────────────────────────────────
const sessions = new Map(); // sessionId → Session
const pins = new Map(); // pin → sessionId

const httpServer = createServer((req, res) => {
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, sessions: sessions.size, redis: REDIS_ENABLED }));
    return;
  }
  res.writeHead(404).end();
});

const io = new Server(httpServer, {
  cors: { origin: corsOrigin, methods: ['GET', 'POST'] },
  transports: ['websocket', 'polling'],
  pingInterval: 10_000,
  pingTimeout: 8_000,
});

// ── Helpers ───────────────────────────────────────────────────────────────────
const isNonEmptyString = (v, max = 300) => typeof v === 'string' && v.length > 0 && v.length <= max;

function sanitizeTrack(track) {
  if (!track || typeof track !== 'object') return null;
  const { videoId, title, channelTitle, thumbnailUrl } = track;
  if (!isNonEmptyString(videoId, 20) || !/^[\w-]+$/.test(videoId)) return null;
  const out = {
    videoId,
    title: String(title || '').slice(0, 300),
    channelTitle: String(channelTitle || '').slice(0, 200),
    thumbnailUrl: /^https:\/\//.test(String(thumbnailUrl || '')) ? String(thumbnailUrl).slice(0, 600) : '',
  };
  if (Array.isArray(track.artists)) {
    out.artists = track.artists
      .filter((a) => a && typeof a.name === 'string')
      .slice(0, 10)
      .map((a) => ({ name: a.name.slice(0, 120), ...(typeof a.id === 'string' ? { id: a.id.slice(0, 64) } : {}) }));
  }
  if (track.album && typeof track.album.name === 'string') {
    out.album = { name: track.album.name.slice(0, 200), ...(typeof track.album.id === 'string' ? { id: track.album.id.slice(0, 64) } : {}) };
  }
  if (Number.isFinite(track.duration) && track.duration > 0) out.duration = Math.min(Math.round(track.duration), 86400);
  if (track.explicit === true) out.explicit = true;
  if (track.kind === 'song' || track.kind === 'video') out.kind = track.kind;
  return out;
}

function sanitizeAnchor(a) {
  if (!a || typeof a !== 'object') return null;
  const position = Number(a.position);
  const serverTime = Number(a.serverTime);
  const issuedAt = Number(a.issuedAt);
  const now = Date.now();
  if (!Number.isFinite(position) || !Number.isFinite(serverTime) || !Number.isFinite(issuedAt)) return null;
  // Reject anchors with absurd timestamps (bad client clock / tampering).
  if (Math.abs(serverTime - now) > 60_000 || Math.abs(issuedAt - now) > 60_000) return null;
  return {
    track: sanitizeTrack(a.track),
    playing: Boolean(a.playing),
    position: Math.max(0, Math.min(position, 24 * 3600)),
    serverTime,
    issuedAt,
  };
}

// ── Shared queue + guest permissions ─────────────────────────────────────────
// Guests see the queue by default; changing anything needs the host's permission.
const DEFAULT_PERMS = Object.freeze({ view: true, queue: false, playback: false });
/** Which permission each guest action needs. */
const ACTION_PERM = {
  add: 'queue', remove: 'queue', move: 'queue', clear: 'queue', autoplay: 'queue',
  play: 'playback', next: 'playback', prev: 'playback', toggle: 'playback', seek: 'playback', playList: 'playback', radio: 'playback',
};
const LISTS = ['past', 'queue', 'auto'];

function sanitizeTracks(list, max) {
  return (Array.isArray(list) ? list : []).slice(0, max).map(sanitizeTrack).filter(Boolean);
}

function sanitizeQueue(q) {
  if (!q || typeof q !== 'object') return null;
  return {
    history: sanitizeTracks(q.history, 40),
    current: sanitizeTrack(q.current),
    queue: sanitizeTracks(q.queue, 200),
    autoQueue: sanitizeTracks(q.autoQueue, 30),
    autoplay: q.autoplay !== false,
    source: typeof q.source === 'string' ? q.source.slice(0, 200) : null,
  };
}

function sanitizePos(p) {
  if (!p || typeof p !== 'object' || !LISTS.includes(p.list)) return null;
  const index = Math.floor(Number(p.index));
  return Number.isFinite(index) && index >= 0 && index < 1000 ? { list: p.list, index } : null;
}

/** Validate a guest action's arguments (the host applies them to its own player). */
function sanitizeArgs(action, a) {
  const args = a && typeof a === 'object' ? a : {};
  const videoId = typeof args.videoId === 'string' && /^[\w-]{6,20}$/.test(args.videoId) ? args.videoId : null;
  switch (action) {
    case 'add': {
      const tracks = sanitizeTracks(args.tracks, 200);
      return tracks.length ? { tracks, next: args.next === true } : null;
    }
    case 'remove':
    case 'play': {
      const pos = sanitizePos(args.pos);
      return pos && videoId ? { pos, videoId } : null;
    }
    case 'move': {
      const from = sanitizePos(args.from);
      const to = sanitizePos(args.to);
      return from && to && videoId ? { from, to, videoId } : null;
    }
    case 'seek': {
      const time = Number(args.time);
      return Number.isFinite(time) && time >= 0 ? { time: Math.min(time, 24 * 3600) } : null;
    }
    case 'autoplay':
      return { on: args.on === true };
    case 'playList': {
      const tracks = sanitizeTracks(args.tracks, 200);
      const index = Math.max(0, Math.min(Math.floor(Number(args.index) || 0), tracks.length - 1));
      return tracks.length
        ? { tracks, index, shuffle: args.shuffle === true, source: typeof args.source === 'string' ? args.source.slice(0, 200) : null }
        : null;
    }
    case 'radio': {
      const track = sanitizeTrack(args.track);
      return track ? { track } : null;
    }
    default:
      return {};
  }
}

function permsOf(session, socket) {
  return session.perms.get(socket.data.guestKey || socket.id) || DEFAULT_PERMS;
}

const STATUSES = ['idle', 'preparing', 'in-sync', 'correcting', 'buffering', 'waiting', 'paused'];

function sendPeerStats(session) {
  if (!session.hostSocketId) return;
  const peers = [];
  for (const socketId of session.peers) {
    if (socketId === session.hostSocketId) continue;
    const peer = io.sockets.sockets.get(socketId);
    const st = session.stats.get(socketId);
    peers.push({
      id: socketId,
      name: (peer && peer.data.name) || 'Guest',
      avatarUrl: (peer && peer.data.avatarUrl) || null,
      driftMs: st ? st.driftMs : null,
      rttMs: st ? st.rttMs : 0,
      status: st ? st.status : 'waiting',
      localPaused: st ? st.localPaused : false,
      volume: st ? st.volume : null,
      muted: st ? st.muted : false,
      joinedAt: (peer && peer.data.joinedAt) || Date.now(),
      perms: peer ? permsOf(session, peer) : DEFAULT_PERMS,
    });
  }
  io.to(session.hostSocketId).emit('peer_stats', { peers });
}

/** Accept a display name + optional https avatar from the client. */
function setIdentity(socket, { name, avatarUrl, guestKey }) {
  if (isNonEmptyString(name, 80)) socket.data.name = name;
  if (typeof avatarUrl === 'string' && /^https:\/\/\S{4,500}$/.test(avatarUrl)) socket.data.avatarUrl = avatarUrl;
  // Stable per-device key: a guest keeps its permissions across reloads and reconnects.
  if (typeof guestKey === 'string' && /^[\w-]{8,64}$/.test(guestKey)) socket.data.guestKey = guestKey;
}

async function allocatePin(sessionId) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const pin = String(Math.floor(1000 + Math.random() * 9000));
    if (pins.has(pin)) continue;
    if (REDIS_ENABLED) {
      const ok = await upstash('SET', `${PIN_PREFIX}${pin}`, sessionId, 'EX', PIN_TTL, 'NX');
      // null with Redis reachable means the PIN is taken by another server instance
      if (ok === null && (await upstash('EXISTS', `${PIN_PREFIX}${pin}`)) === 1) continue;
    }
    pins.set(pin, sessionId);
    return pin;
  }
  throw new Error('No free PINs right now — please try again');
}

function refreshPinTtl(session) {
  if (!REDIS_ENABLED) return;
  void upstash('EXPIRE', `${PIN_PREFIX}${session.pin}`, PIN_TTL);
  void upstash('EXPIRE', `${SESSION_PREFIX}${session.id}`, PIN_TTL);
}

function broadcastPeers(session) {
  io.to(session.id).emit('peer_count', { count: session.peers.size });
}

async function closeSession(sessionId, reason) {
  const session = sessions.get(sessionId);
  if (!session) return;
  sessions.delete(sessionId);
  pins.delete(session.pin);
  clearInterval(session.pinRefresh);
  clearTimeout(session.graceTimer);

  io.to(sessionId).emit('session_ended', { reason });
  for (const socketId of session.peers) {
    const peer = io.sockets.sockets.get(socketId);
    if (peer) {
      peer.leave(sessionId);
      peer.data.sessionId = null;
      peer.data.isHost = false;
    }
  }
  await upstash('DEL', `${PIN_PREFIX}${session.pin}`, `${SESSION_PREFIX}${sessionId}`);
  console.log(`[Session] Closed ${sessionId} (${reason})`);
}

function detachFromSession(socket) {
  const { sessionId, isHost } = socket.data;
  if (!sessionId) return;
  const session = sessions.get(sessionId);
  socket.leave(sessionId);
  socket.data.sessionId = null;
  socket.data.isHost = false;
  if (!session) return;
  session.peers.delete(socket.id);
  session.stats.delete(socket.id);
  if (isHost && session.hostSocketId === socket.id) session.hostSocketId = null;
  broadcastPeers(session);
  sendPeerStats(session);
}

function attachGuest(socket, session) {
  if (!session.peers.has(socket.id)) socket.data.joinedAt = Date.now();
  session.peers.add(socket.id);
  socket.join(session.id);
  socket.data.sessionId = session.id;
  socket.data.isHost = false;
  broadcastPeers(session);
  sendPeerStats(session);
  return {
    ok: true, sessionId: session.id, isHost: false, pin: null, peers: session.peers.size, anchor: session.anchor,
    queue: permsOf(session, socket).view ? session.queue : null, perms: permsOf(session, socket),
  };
}

/** Wrap a handler: tolerate missing payload/ack, and never let an exception escape. */
function handler(fn) {
  return async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      await fn(payload && typeof payload === 'object' ? payload : {}, reply);
    } catch (err) {
      console.error('[socket]', err);
      reply({ ok: false, error: err.message || 'Server error' });
    }
  };
}

// ── Socket handlers ───────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  socket.data.sessionId = null;
  socket.data.isHost = false;
  socket.data.joinAttempts = [];

  // NTP clock sync
  socket.on('ntp_ping', (payload) => {
    const t0 = payload && Number(payload.t0);
    if (Number.isFinite(t0)) socket.emit('ntp_pong', { t0, serverTime: Date.now() });
  });

  socket.on('create_session', handler(async ({ hostId }, reply) => {
    if (socket.data.sessionId) {
      if (socket.data.isHost) await closeSession(socket.data.sessionId, 'host started a new room');
      else detachFromSession(socket);
    }
    const sessionId = randomUUID();
    const pin = await allocatePin(sessionId);
    const hostKey = randomBytes(24).toString('base64url');
    const session = {
      id: sessionId,
      pin,
      hostKey,
      hostId: isNonEmptyString(hostId, 64) ? hostId : null,
      hostSocketId: socket.id,
      peers: new Set([socket.id]),
      anchor: null,
      /** the host's play order, mirrored to guests */
      queue: null,
      /** guestKey → { queue, playback } */
      perms: new Map(),
      stats: new Map(),
      graceTimer: null,
      pinRefresh: null,
    };
    session.pinRefresh = setInterval(() => refreshPinTtl(session), PIN_REFRESH_MS);
    sessions.set(sessionId, session);
    await upstash('HSET', `${SESSION_PREFIX}${sessionId}`, 'pin', pin, 'hostId', session.hostId || '', 'createdAt', String(Date.now()));
    await upstash('EXPIRE', `${SESSION_PREFIX}${sessionId}`, PIN_TTL);

    socket.join(sessionId);
    socket.data.sessionId = sessionId;
    socket.data.isHost = true;
    reply({ ok: true, sessionId, isHost: true, pin, hostKey, peers: 1 });
    console.log(`[Session] Created ${sessionId} PIN ${pin}`);
  }));

  socket.on('join_by_pin', handler(async ({ pin, name, avatarUrl, guestKey }, reply) => {
    setIdentity(socket, { name, avatarUrl, guestKey });
    const now = Date.now();
    socket.data.joinAttempts = socket.data.joinAttempts.filter((t) => now - t < 60_000);
    if (socket.data.joinAttempts.length >= JOIN_ATTEMPTS_PER_MIN) {
      return reply({ ok: false, error: 'Too many attempts. Please wait a minute and try again.' });
    }
    socket.data.joinAttempts.push(now);

    if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) return reply({ ok: false, error: 'PIN must be 4 digits' });
    const sessionId = pins.get(pin) || (await upstash('GET', `${PIN_PREFIX}${pin}`));
    const session = sessionId && sessions.get(sessionId);
    if (!session) return reply({ ok: false, error: 'Invalid or expired PIN. Please check and retry.' });
    if (session.hostSocketId === socket.id) return reply({ ok: false, error: 'You are hosting this room.' });

    if (socket.data.sessionId && socket.data.sessionId !== session.id) {
      if (socket.data.isHost) await closeSession(socket.data.sessionId, 'host joined another room');
      else detachFromSession(socket);
    }
    reply(attachGuest(socket, session));
    console.log(`[Session] Guest joined ${session.id} (${session.peers.size} peers)`);
  }));

  // Re-attach after a reconnect or page reload.
  socket.on('resume_session', handler(async ({ sessionId, hostKey, name, avatarUrl, guestKey }, reply) => {
    setIdentity(socket, { name, avatarUrl, guestKey });
    const session = isNonEmptyString(sessionId, 64) && sessions.get(sessionId);
    if (!session) return reply({ ok: false, error: 'Session has ended' });

    if (isNonEmptyString(hostKey, 100) && hostKey === session.hostKey) {
      if (session.hostSocketId && session.hostSocketId !== socket.id) {
        const old = io.sockets.sockets.get(session.hostSocketId);
        if (old) detachFromSession(old);
      }
      clearTimeout(session.graceTimer);
      session.graceTimer = null;
      session.hostSocketId = socket.id;
      session.peers.add(socket.id);
      socket.join(session.id);
      socket.data.sessionId = session.id;
      socket.data.isHost = true;
      broadcastPeers(session);
      sendPeerStats(session);
      return reply({ ok: true, sessionId: session.id, isHost: true, pin: session.pin, hostKey, peers: session.peers.size, anchor: session.anchor });
    }
    reply(attachGuest(socket, session));
  }));

  socket.on('host_anchor', (payload) => {
    if (!payload || typeof payload !== 'object') return;
    const session = sessions.get(payload.sessionId);
    if (!session || session.hostSocketId !== socket.id) return;
    const anchor = sanitizeAnchor(payload.anchor);
    if (!anchor) return;
    if (session.anchor && anchor.issuedAt < session.anchor.issuedAt) return; // stale
    session.anchor = anchor;
    socket.to(session.id).emit('sync_anchor', anchor);
  });

  socket.on('sync_report', (payload) => {
    if (!payload || typeof payload !== 'object') return;
    const session = sessions.get(payload.sessionId);
    if (!session || !session.peers.has(socket.id) || session.hostSocketId === socket.id) return;
    const driftMs = Number(payload.driftMs);
    const rttMs = Number(payload.rttMs);
    const status = STATUSES.includes(payload.status) ? payload.status : 'waiting';
    const volume = Number(payload.volume);
    session.stats.set(socket.id, {
      driftMs: Number.isFinite(driftMs) && payload.driftMs !== null ? Math.round(driftMs) : null,
      rttMs: Number.isFinite(rttMs) ? Math.round(rttMs) : 0,
      status,
      localPaused: payload.localPaused === true,
      volume: Number.isFinite(volume) ? Math.max(0, Math.min(100, Math.round(volume))) : null,
      muted: payload.muted === true,
    });
    sendPeerStats(session);
  });

  // Host → one guest's device: pause / resume / volume / mute / unmute / kick.
  socket.on('peer_command', (payload) => {
    if (!payload || typeof payload !== 'object') return;
    const session = sessions.get(payload.sessionId);
    if (!session || session.hostSocketId !== socket.id) return;
    const targets = payload.peerId === '*'
      ? [...session.peers].filter((id) => id !== socket.id)
      : session.peers.has(payload.peerId) && payload.peerId !== socket.id ? [payload.peerId] : [];
    const action = payload.action;
    if (!['pause', 'resume', 'volume', 'mute', 'unmute', 'kick'].includes(action)) return;
    for (const target of targets) {
      const peer = io.sockets.sockets.get(target);
      if (!peer) continue;
      if (action === 'kick') {
        peer.emit('session_ended', { reason: 'The host removed you from the room' });
        detachFromSession(peer);
        continue;
      }
      const value = action === 'volume' ? Math.max(0, Math.min(100, Math.round(Number(payload.value) || 0))) : undefined;
      peer.emit('remote_command', { action, value });
    }
  });

  // Host → everyone: the current play order (history · current · queue · autoplay).
  socket.on('host_queue', (payload) => {
    if (!payload || typeof payload !== 'object') return;
    const session = sessions.get(payload.sessionId);
    if (!session || session.hostSocketId !== socket.id) return;
    const queue = sanitizeQueue(payload.queue);
    if (!queue) return;
    session.queue = queue;
    // Only to guests allowed to see it (the host can hide the queue per guest).
    for (const id of session.peers) {
      if (id === socket.id) continue;
      const peer = io.sockets.sockets.get(id);
      if (peer && permsOf(session, peer).view) peer.emit('room_queue', queue);
    }
  });

  // Host → one guest (or '*' = every guest): what they may change.
  socket.on('peer_permissions', (payload) => {
    if (!payload || typeof payload !== 'object') return;
    const session = sessions.get(payload.sessionId);
    if (!session || session.hostSocketId !== socket.id) return;
    const p = payload.perms && typeof payload.perms === 'object' ? payload.perms : {};
    const targets = payload.peerId === '*'
      ? [...session.peers].filter((id) => id !== socket.id)
      : session.peers.has(payload.peerId) && payload.peerId !== socket.id ? [payload.peerId] : [];
    for (const target of targets) {
      const peer = io.sockets.sockets.get(target);
      if (!peer) continue;
      const before = permsOf(session, peer);
      const perms = {
        view: typeof p.view === 'boolean' ? p.view : before.view,
        queue: typeof p.queue === 'boolean' ? p.queue : before.queue,
        playback: typeof p.playback === 'boolean' ? p.playback : before.playback,
      };
      session.perms.set(peer.data.guestKey || peer.id, perms);
      peer.emit('permissions', { perms });
      if (perms.view !== before.view) peer.emit('room_queue', perms.view ? session.queue : null);
    }
    sendPeerStats(session);
  });

  // Guest → host: change the shared queue / playback (only with the host's permission).
  socket.on('guest_action', handler(async ({ sessionId, action, args }, reply) => {
    const session = sessions.get(sessionId);
    if (!session || !session.peers.has(socket.id) || session.hostSocketId === socket.id) return reply({ ok: false, error: 'Not in this room' });
    const need = ACTION_PERM[action];
    if (!need) return reply({ ok: false, error: 'Unknown action' });
    if (!permsOf(session, socket)[need]) {
      return reply({ ok: false, error: need === 'queue' ? 'The host hasn’t let you edit the queue' : 'The host hasn’t let you control playback' });
    }
    if (!session.hostSocketId) return reply({ ok: false, error: 'The host is reconnecting — try again in a moment' });
    const clean = sanitizeArgs(action, args);
    if (!clean) return reply({ ok: false, error: 'Invalid request' });
    io.to(session.hostSocketId).emit('guest_action', { from: { id: socket.id, name: socket.data.name || 'A guest' }, action, args: clean });
    reply({ ok: true });
  }));

  socket.on('leave_session', () => detachFromSession(socket));

  socket.on('end_session', handler(async ({ sessionId }) => {
    const session = sessions.get(sessionId);
    if (session && session.hostSocketId === socket.id) await closeSession(sessionId, 'host ended the room');
  }));

  socket.on('disconnect', () => {
    const { sessionId, isHost } = socket.data;
    const session = sessionId && sessions.get(sessionId);
    if (!session) return;
    session.peers.delete(socket.id);
    session.stats.delete(socket.id);
    if (isHost && session.hostSocketId === socket.id) {
      session.hostSocketId = null;
      clearTimeout(session.graceTimer);
      session.graceTimer = setTimeout(() => closeSession(session.id, 'host disconnected'), HOST_GRACE_MS);
    }
    broadcastPeers(session);
    sendPeerStats(session);
  });
});

// ── Start / stop ──────────────────────────────────────────────────────────────
httpServer.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`❌ Port ${PORT} is already in use. Is another sync server running? Set SOCKET_PORT to change it.`);
    process.exit(1);
  }
  throw err;
});

httpServer.listen(PORT, () => {
  console.log(`🔌 Socket.io sync server listening on http://localhost:${PORT}`);
  console.log(`   Redis: ${REDIS_ENABLED ? 'Upstash configured (falls back to in-memory PINs if unreachable)' : 'not configured — using in-memory PINs'}`);
  if (REDIS_ENABLED) {
    upstash('PING').then((r) => console.log(`   Upstash: ${r === 'PONG' ? 'reachable ✓' : 'UNREACHABLE — check UPSTASH_REDIS_REST_URL'}`));
  }
  if (IS_PROD) console.log(`   Allowed origins: ${allowedOrigins.join(', ') || '(none — set SOCKET_CORS_ORIGINS)'}`);
});

function shutdown() {
  console.log('Shutting down sync server…');
  io.emit('session_ended', { reason: 'server restarting' });
  io.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
