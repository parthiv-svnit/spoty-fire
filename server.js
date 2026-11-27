/**
 * server.js — Standalone Socket.io real-time sync server
 * Runs on port 3001 (separate from Next.js on 3000)
 *
 * Redis: Uses Upstash HTTP REST API via native fetch — no TCP, no ioredis.
 * This works everywhere including behind corporate firewalls blocking port 6379.
 *
 * Architecture:
 *  - Each "session" has one host + N guests
 *  - Host emits host_play / host_pause
 *  - Server stamps executeAt = now() + BROADCAST_DELAY_MS so all clients
 *    can schedule playback at the exact same server-clock millisecond
 *  - PIN pairing: 4-digit PIN stored in Upstash with 5-min TTL
 */
require('dotenv').config({ path: '.env' });
require('dotenv').config({ path: '.env.local', override: false });

const { createServer } = require('http');
const { Server }       = require('socket.io');
const { randomUUID }   = require('crypto');

// ── Config ────────────────────────────────────────────────────────────────────
const PORT               = process.env.SOCKET_PORT || 3001;
const BROADCAST_DELAY_MS = 150;
const PIN_TTL            = 300; // seconds
const PIN_PREFIX         = 'sf:pin:';
const SESSION_PREFIX     = 'sf:session:';

// ── Upstash Redis HTTP helper ─────────────────────────────────────────────────
const UPSTASH_URL   = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

if (!UPSTASH_URL || !UPSTASH_TOKEN) {
  console.warn('[Redis] UPSTASH_REDIS_REST_URL / TOKEN not set — PIN pairing will not persist.');
}

async function upstash(...args) {
  if (!UPSTASH_URL || !UPSTASH_TOKEN) return null;
  const url = `${UPSTASH_URL}/${args.map(encodeURIComponent).join('/')}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
  });
  const json = await res.json();
  return json.result;
}

async function rSet(key, value, exSeconds) {
  if (exSeconds) return upstash('SET', key, value, 'EX', exSeconds);
  return upstash('SET', key, value);
}

async function rGet(key) {
  return upstash('GET', key);
}

async function rExists(key) {
  const r = await upstash('EXISTS', key);
  return r === 1;
}

async function rDel(...keys) {
  return upstash('DEL', ...keys);
}

async function rHSet(key, ...fieldValues) {
  return upstash('HSET', key, ...fieldValues);
}

async function rExpire(key, seconds) {
  return upstash('EXPIRE', key, seconds);
}

// ── HTTP + Socket.io ──────────────────────────────────────────────────────────
const httpServer = createServer();
const io = new Server(httpServer, {
  cors: {
    origin: process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
    methods: ['GET', 'POST'],
  },
  transports: ['websocket', 'polling'],
});

// In-memory session map: sessionId → { hostSocketId, hostId, pin, peers: Set }
const sessions = new Map();

// ── Helpers ───────────────────────────────────────────────────────────────────
async function generatePin(sessionId) {
  let pin, attempts = 0;
  do {
    pin = String(Math.floor(1000 + Math.random() * 9000));
    attempts++;
    if (attempts > 100) throw new Error('PIN space exhausted');
  } while (await rExists(`${PIN_PREFIX}${pin}`));

  await rSet(`${PIN_PREFIX}${pin}`, sessionId, PIN_TTL);
  await rHSet(
    `${SESSION_PREFIX}${sessionId}`,
    'pin', pin,
    'hostId', '',
    'createdAt', String(Date.now())
  );
  await rExpire(`${SESSION_PREFIX}${sessionId}`, PIN_TTL);
  return pin;
}

async function cleanupSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return;
  if (session.pin) {
    await rDel(`${PIN_PREFIX}${session.pin}`, `${SESSION_PREFIX}${sessionId}`);
  }
  sessions.delete(sessionId);
}

// ── Socket handlers ───────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[+] ${socket.id}`);

  // NTP clock sync
  socket.on('ntp_ping', ({ t0 }) => {
    socket.emit('ntp_pong', { t0, serverTime: Date.now() });
  });

  // Create session (host)
  socket.on('create_session', async ({ hostId }) => {
    try {
      const sessionId = randomUUID();
      const pin       = await generatePin(sessionId);
      const peers     = new Set([socket.id]);

      sessions.set(sessionId, { hostSocketId: socket.id, hostId: hostId || null, pin, peers });
      socket.join(sessionId);
      socket.data.sessionId = sessionId;
      socket.data.isHost    = true;

      socket.emit('session_joined', { sessionId, isHost: true, pin, peers: peers.size });
      console.log(`[Session] Created ${sessionId} PIN:${pin}`);
    } catch (err) {
      console.error('[create_session]', err.message);
      socket.emit('error', { message: err.message });
    }
  });

  // Join by PIN (guest)
  socket.on('join_by_pin', async ({ pin, guestId }) => {
    try {
      const sessionId = await rGet(`${PIN_PREFIX}${pin}`);
      if (!sessionId) { socket.emit('error', { message: 'Invalid or expired PIN' }); return; }

      const session = sessions.get(sessionId);
      if (!session)  { socket.emit('error', { message: 'Session not found' }); return; }

      session.peers.add(socket.id);
      socket.join(sessionId);
      socket.data.sessionId = sessionId;
      socket.data.isHost    = false;

      socket.emit('session_joined', { sessionId, isHost: false, pin: null, peers: session.peers.size });
      io.to(sessionId).emit('peer_count', { count: session.peers.size });
      console.log(`[Session] Guest joined ${sessionId} peers:${session.peers.size}`);
    } catch (err) {
      console.error('[join_by_pin]', err.message);
      socket.emit('error', { message: err.message });
    }
  });

  // Host play
  socket.on('host_play', (payload) => {
    const { sessionId, videoId, title, channelTitle, thumbnailUrl, seekTo = 0 } = payload;
    const session = sessions.get(sessionId);
    if (!session || session.hostSocketId !== socket.id) {
      socket.emit('error', { message: 'Not authorised' });
      return;
    }
    const executeAt = Date.now() + BROADCAST_DELAY_MS;
    io.to(sessionId).emit('sync_playback', { videoId, title, channelTitle, thumbnailUrl, executeAt, seekTo });
    console.log(`[Sync] Play ${videoId} @${executeAt}`);
  });

  // Host pause
  socket.on('host_pause', ({ sessionId }) => {
    const session = sessions.get(sessionId);
    if (!session || session.hostSocketId !== socket.id) return;
    io.to(sessionId).emit('sync_pause');
  });

  // End session
  socket.on('end_session', async ({ sessionId }) => {
    const session = sessions.get(sessionId);
    if (!session || session.hostSocketId !== socket.id) return;
    io.to(sessionId).emit('session_ended');
    await cleanupSession(sessionId);
    console.log(`[Session] Ended ${sessionId}`);
  });

  // Disconnect
  socket.on('disconnect', async () => {
    const { sessionId, isHost } = socket.data || {};
    if (!sessionId) return;
    const session = sessions.get(sessionId);
    if (!session) return;
    session.peers.delete(socket.id);
    console.log(`[-] ${socket.id} left ${sessionId}`);
    if (isHost) {
      io.to(sessionId).emit('session_ended');
      await cleanupSession(sessionId);
    } else {
      io.to(sessionId).emit('peer_count', { count: session.peers.size });
    }
  });
});

// ── Start ─────────────────────────────────────────────────────────────────────
httpServer.listen(PORT, () => {
  console.log(`🔌 Socket.io sync server listening on http://localhost:${PORT}`);
  console.log(`   Redis: ${UPSTASH_URL ? 'Upstash HTTP ✓' : 'NOT CONFIGURED ⚠'}`);
});
