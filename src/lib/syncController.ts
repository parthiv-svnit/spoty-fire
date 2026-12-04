/**
 * Sync controller — runs on EVERY device in a room (host included) and keeps the
 * local YouTube player locked to a shared timeline.
 *
 * Timeline ("anchor"): "track T is at media position P at server time S, playing or paused".
 * Every device computes its target position from the anchor and its NTP-calibrated
 * clock, so there is no "follow the host's last report" lag.
 *
 *  - Scheduled start: a play / seek / track change is anchored slightly in the future.
 *    Each device pre-buffers paused at the exact start position, then calls playVideo()
 *    early by its own learned start-up latency so audio begins on the same millisecond.
 *  - Drift correction: small offsets (> SOFT_MS) are removed with a short, exactly timed
 *    tempo pulse at 1.25× / 0.75× (pitch is preserved by the browser) — no seek, no gap.
 *    Large offsets (> HARD_MS, e.g. after a network stall) trigger a clean re-sync.
 *  - The host follows the same timeline; if the host itself stalls, it re-anchors and
 *    everyone follows the host's new position.
 *  - All timing runs on worker timers, so background tabs stay on schedule.
 */
import { usePlayerStore, type SyncStatus } from '@/store/playerStore';
import { engine, YT_STATE } from './playerEngine';
import { clearPrecise, preciseSleep, setPreciseAt, setPreciseInterval, setPreciseTimeout } from './preciseTimer';
import { FALLBACK_TRACKS, type Track } from './tracks';

export interface Anchor {
  track: Track | null;
  playing: boolean;
  /** timeline position (s) at `serverTime` */
  position: number;
  /** server-clock ms */
  serverTime: number;
  /** server-clock ms when the host issued this anchor (orders anchors) */
  issuedAt: number;
}

export type Role = 'host' | 'guest';

interface Hooks {
  publish: (anchor: Anchor) => void;
  report: (stats: { driftMs: number | null; status: SyncStatus }) => void;
}

// ── Tuning ────────────────────────────────────────────────────────────────────
const LOOP_MS = 100;
const SOFT_MS = 10; // correct offsets larger than this with a tempo pulse
const HARD_MS = 700; // beyond this, do a full re-sync
const SEEK_ONLY_MS = 60; // when the video has no alternative playback rates
const PULSE_MAX_MS = 3000;
const AFTER_PULSE_COOLDOWN_MS = 650; // wait for fresh telemetry before measuring again
const LEAD = { track: 1600, play: 450, pause: 250, seek: 900, resync: 700 } as const;
const LATENCY_KEY = 'sf-play-latency-ms';
const PENALTY_KEY = 'sf-rate-switch-penalty-ms';

// ── State ─────────────────────────────────────────────────────────────────────
let role: Role | null = null;
let hooks: Hooks | null = null;
let anchor: Anchor | null = null;
let gen = 0; // bumps on every new procedure; stale async work checks it and bails
let phase: 'idle' | 'preparing' | 'scheduled' | 'running' | 'paused' = 'idle';
let loopId = 0;
let startTimer = 0;
let pulseTimer = 0;
let pulseActive = false;
let cooldownUntil = 0;
let learnAfter: number | null = null;
let driftEma: number | null = null;
let lastStoreWrite = 0;
let lastReport = 0;
let status: SyncStatus = 'idle';
let playLatencyMs = 90;
let switchPenaltyMs = 25; // measured default; refined per device
let pendingPulse: { driftBeforeMs: number; commandedMs: number } | null = null;
let retryAt = 0;
let frozen = false; // debug: suspend automatic corrections
let readings: number[] = []; // drift samples since the last cooldown
let runBufferingSince = 0;
let unlocking = false;
/** Guest only: this device is paused locally (by its user or by the host) but stays in the room. */
let held = false;
const RUN_STALL_MS = 3000;
const READINGS_NEEDED = 5;
const debugLog: string[] = [];
const DEBUG = (() => {
  try {
    return typeof window !== 'undefined' && localStorage.getItem('sf-debug') === '1';
  } catch {
    return false;
  }
})();
function dlog(msg: string) {
  if (!DEBUG) return;
  debugLog.push(`${(Date.now() % 100000).toString().padStart(5, '0')} ${msg}`);
  if (debugLog.length > 300) debugLog.shift();
}
const RETRY_MS = 2500;

const store = () => usePlayerStore.getState();
const serverNow = () => Date.now() + store().sync.clockOffset;
const toLocal = (serverMs: number) => serverMs - store().sync.clockOffset;
const outputOffset = () => store().outputOffsetMs / 1000;

function loadLatency() {
  try {
    const v = Number(localStorage.getItem(LATENCY_KEY));
    if (Number.isFinite(v) && v > 0 && v < 1000) playLatencyMs = v;
    const pen = localStorage.getItem(PENALTY_KEY);
    if (pen !== null && Number.isFinite(Number(pen))) switchPenaltyMs = Math.min(80, Math.max(0, Number(pen)));
  } catch {
    /* storage unavailable */
  }
}
function saveLatency() {
  try {
    localStorage.setItem(LATENCY_KEY, String(Math.round(playLatencyMs)));
  } catch {
    /* storage unavailable */
  }
}

/** Timeline position at server time `serverMs` (no device offset). */
function timelineAt(a: Anchor, serverMs: number): number {
  return a.playing ? a.position + (serverMs - a.serverTime) / 1000 : a.position;
}

/** Where THIS device's player should be at local wall-clock `localMs`. */
function targetAt(localMs: number): number | null {
  if (!anchor) return null;
  return anchor.playing ? timelineAt(anchor, localMs + store().sync.clockOffset) + outputOffset() : anchor.position;
}

function setStatus(next: SyncStatus, force = false) {
  if (next === status && !force) return;
  dlog(`status ${status} -> ${next}`);
  status = next;
  store().setSync({ status: next });
}

// ── Player commands (each invalidates position telemetry until the next report) ─
const cmd = {
  play() {
    dlog(`cmd play (yt=${engine.getState()})`);
    engine.invalidate();
    engine.call((p) => p.playVideo());
  },
  pause() {
    dlog(`cmd pause (yt=${engine.getState()})`);
    engine.invalidate();
    engine.call((p) => p.pauseVideo());
  },
  seek(t: number) {
    dlog(`cmd seek ${t.toFixed(3)} (yt=${engine.getState()})`);
    engine.invalidate();
    engine.call((p) => p.seekTo(Math.max(0, t), true));
  },
  rate(r: number) {
    dlog(`cmd rate ${r}`);
    engine.invalidate();
    engine.call((p) => p.setPlaybackRate(r));
  },
  restoreMute() {
    const muted = store().isMuted;
    engine.call((p) => (muted ? p.mute() : p.unMute()));
  },
};

async function waitFor(cond: () => boolean, timeoutMs: number, myGen: number): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (myGen !== gen) return false;
    if (cond()) return true;
    await preciseSleep(25);
  }
  return cond();
}

function stopPulse() {
  pendingPulse = null;
  clearPrecise(pulseTimer);
  pulseTimer = 0;
  if (pulseActive) {
    pulseActive = false;
    cmd.rate(1);
  }
}

/**
 * Load `track` (if needed) and leave it buffered and PAUSED at `pos`.
 * Loading happens muted so pre-buffering is silent and allowed by autoplay rules.
 */
/**
 * Waits for PLAYING (muted pre-buffer). Nudges loads that land in UNSTARTED/CUED, and
 * recovers YouTube's occasional post-seek stall: re-seek after 4 s of buffering, then
 * reload the video at that position after 9 s.
 */
function waitUntilPlaying(
  myGen: number,
  timeoutMs: number,
  extra: () => boolean = () => true,
  recover?: { videoId: string; pos: number },
) {
  let lastKick = Date.now();
  let bufferingSince = 0;
  let reseeked = false;
  let reloaded = false;
  return waitFor(() => {
    const st = engine.getState();
    const now = Date.now();
    if ((st === YT_STATE.UNSTARTED || st === YT_STATE.CUED) && now - lastKick > 1200) {
      lastKick = now;
      engine.call((p) => p.playVideo());
    }
    if (st === YT_STATE.BUFFERING) {
      bufferingSince ||= now;
      if (recover && !reseeked && now - bufferingSince > 4000) {
        reseeked = true;
        dlog('stall: re-seek');
        cmd.seek(recover.pos);
      } else if (recover && !reloaded && now - bufferingSince > 9000) {
        reloaded = true;
        dlog('stall: reload');
        engine.call((p) => {
          p.mute();
          p.loadVideoById({ videoId: recover.videoId, startSeconds: recover.pos });
        });
      }
    } else {
      bufferingSince = 0;
    }
    return st === YT_STATE.PLAYING && extra();
  }, timeoutMs, myGen);
}

async function seekPaused(pos: number, myGen: number) {
  cmd.seek(pos);
  // YouTube sends no position reports while paused: wait for the seek to settle instead.
  await preciseSleep(150);
  await waitFor(() => {
    const st = engine.getState();
    return st === YT_STATE.PAUSED || st === YT_STATE.CUED;
  }, 2500, myGen);
  await preciseSleep(60);
}

/**
 * Leave `track` buffered and PAUSED at `pos`, ready for an instant start.
 * A paused seek doesn't download anything, so whenever the data at `pos` may not be
 * buffered (new video, far seek) we play it briefly *muted* first, then pause and
 * rewind to `pos`. Muted playback is also always allowed by autoplay policies.
 */
async function prepare(track: Track, pos: number, myGen: number, allowWarm = true): Promise<boolean> {
  stopPulse();
  // A freshly opened page may receive the anchor before the YouTube player exists.
  await Promise.race([engine.whenReady(), preciseSleep(20000)]);
  if (myGen !== gen || !engine.player) return false;
  pos = Math.max(0, pos);

  const isNewVideo =
    engine.loadedVideoId !== track.videoId ||
    (engine.reportedVideoId !== null && engine.reportedVideoId !== track.videoId) ||
    // UNSTARTED means nothing usable is loaded (e.g. a failed reload): load it afresh.
    engine.getState() === YT_STATE.UNSTARTED;

  if (isNewVideo) {
    if (engine.getState() === YT_STATE.PLAYING) cmd.pause();
    engine.loadedVideoId = track.videoId;
    engine.invalidate();
    let sawTransition = false;
    const off = engine.onState((st) => {
      if (st !== YT_STATE.PLAYING) sawTransition = true;
    });
    dlog(`load ${track.videoId} @${pos.toFixed(3)}`);
    engine.call((p) => {
      p.mute();
      p.loadVideoById({ videoId: track.videoId, startSeconds: pos });
    });
    // Must be the NEW video that is playing — not the previous one still winding down.
    const started = await waitUntilPlaying(
      myGen,
      15000,
      () => (engine.reportedVideoId !== null ? engine.reportedVideoId === track.videoId : sawTransition),
      { videoId: track.videoId, pos },
    );
    off();
    if (myGen !== gen) return false;
    cmd.pause();
    if (!started) {
      cmd.restoreMute();
      return false; // couldn't start (e.g. hidden tab / blocked) — caller retries
    }
    await waitFor(() => engine.getState() === YT_STATE.PAUSED, 2000, myGen);
    await seekPaused(pos, myGen);
  } else {
    if (engine.getState() === YT_STATE.PLAYING || engine.getState() === YT_STATE.BUFFERING) {
      cmd.pause();
      await waitFor(() => engine.getState() === YT_STATE.PAUSED, 2000, myGen);
    }
    if (myGen !== gen) return false;
    const cur = engine.getCurrentTime();
    const dist = Math.abs(cur - pos);
    if (dist > 1.5 && allowWarm) {
      // Far seek: warm the buffer at `pos` with a short muted play.
      engine.call((p) => p.mute());
      await seekPaused(pos, myGen);
      if (myGen !== gen) return false;
      cmd.play();
      const warmed = await waitUntilPlaying(myGen, 14000, () => engine.precisePosition() !== null, {
        videoId: track.videoId,
        pos,
      });
      if (myGen !== gen) return false;
      if (!warmed) {
        cmd.pause();
        cmd.restoreMute();
        return false;
      }
      cmd.pause();
      await waitFor(() => engine.getState() === YT_STATE.PAUSED, 2000, myGen);
      await seekPaused(pos, myGen);
    } else if (dist > 0.012) {
      await seekPaused(pos, myGen);
    }
  }
  if (myGen !== gen) return false;
  cmd.restoreMute();
  return true;
}

/**
 * Pre-buffer at the right spot, then start exactly when the timeline says so.
 * A device that is too slow to make the scheduled instant (cold cache, slow network)
 * joins a little later — at the timeline's position for that later instant — so it
 * never drags the others. Retries reuse the buffer just warmed and allow more lead.
 */
/**
 * Host: the host's own audio is the reference. When its player can't start on time (slow
 * load) or stalls, move the shared timeline to where the host's audio really is — instead of
 * skipping ahead to "catch up" with a clock nobody heard. Guests follow the new anchor.
 */
function hostRebase(position: number, startInMs: number) {
  if (role !== 'host' || !anchor?.track) return;
  const now = serverNow();
  const next: Anchor = { track: anchor.track, playing: true, position: Math.max(0, position), serverTime: now + startInMs, issuedAt: now };
  dlog(`host rebase pos=${next.position.toFixed(2)} in=${startInMs}ms`);
  hooks?.publish(next);
  syncController.applyAnchor(next);
}

async function startPlayback(myGen: number): Promise<void> {
  const a = anchor;
  if (!a?.track || !a.playing) return;
  phase = 'preparing';
  setStatus('preparing');

  for (let attempt = 0; attempt < 4; attempt++) {
    let startLocal = toLocal(a.serverTime);
    const minLead = 220 + playLatencyMs;
    if (startLocal - Date.now() < minLead) {
      startLocal = Date.now() + LEAD.resync * (1 + attempt) + playLatencyMs; // joining late
    }
    const wantPos = targetAt(startLocal)!;

    const ok = await prepare(a.track, wantPos, myGen, attempt === 0);
    if (myGen !== gen) return;
    if (!ok) {
      setStatus('waiting');
      phase = 'idle';
      retryAt = Date.now() + RETRY_MS; // tick() retries; also on visibility change / unblock
      return;
    }

    // Where did the paused player actually land? Shift the start instant to match it exactly.
    const landed = engine.precisePosition() ?? wantPos;
    const startAt = startLocal + (landed - wantPos) * 1000;
    if (startAt - playLatencyMs - Date.now() < 30) {
      dlog(`start missed by ${Math.round(Date.now() - (startAt - playLatencyMs))}ms, attempt ${attempt}`);
      // Host: the song loaded slowly — start from where it is ready, a moment from now.
      if (role === 'host') return hostRebase(landed, LEAD.resync + playLatencyMs);
      continue; // guest: preparing took too long — aim for a later instant
    }

    phase = 'scheduled';
    setStatus('waiting');
    clearPrecise(startTimer);
    startTimer = setPreciseAt(() => {
      if (myGen !== gen) return;
      cmd.play();
      phase = 'running';
      learnAfter = startAt;
      readings = [];
      cooldownUntil = Date.now() + 1200; // let playback settle and telemetry arrive before correcting
    }, startAt - playLatencyMs);
    return;
  }
  // Could not make any instant — try again shortly.
  phase = 'idle';
  setStatus('waiting');
  retryAt = Date.now() + 500;
}

/** Pause exactly at the anchor's instant, then make sure we rest on the anchor position. */
async function pausePlayback(myGen: number) {
  const a = anchor;
  if (!a?.track) return;
  stopPulse();
  phase = 'paused';
  const at = toLocal(a.serverTime);
  const sameAndPlaying = engine.loadedVideoId === a.track.videoId && engine.getState() === YT_STATE.PLAYING;

  if (sameAndPlaying && at > Date.now()) {
    clearPrecise(startTimer);
    startTimer = setPreciseAt(async () => {
      if (myGen !== gen) return;
      cmd.pause();
      await waitFor(() => engine.precisePosition() !== null, 1500, myGen);
      const p = engine.precisePosition();
      if (myGen === gen && p !== null && Math.abs(p - a.position) > 0.03) cmd.seek(a.position);
    }, at - 20);
  } else {
    await prepare(a.track, a.position, myGen);
  }
  if (myGen === gen) setStatus('in-sync');
}

function resync() {
  const my = ++gen;
  clearPrecise(startTimer);
  cooldownUntil = Date.now() + 2500;
  void startPlayback(my);
}

/** Learn this device's playVideo() → audio latency from how far off the last start was. */
function learnFromStart(driftSec: number) {
  learnAfter = null;
  if (Math.abs(driftSec) > 0.5) return;
  // behind (drift < 0) → we must call play earlier next time
  playLatencyMs = Math.min(800, Math.max(0, playLatencyMs - driftSec * 1000 * 0.7));
  saveLatency();
}

/**
 * Tempo-pulse correction. Measured on real players: every rate switch (to the pulse
 * rate and back) costs a near-constant lag (~25 ms, the "switch penalty"), regardless of
 * the rate or duration. So the effect of a pulse is  (rate - 1) * duration - penalty,
 * and we solve for the duration that produces exactly the shift we need. The penalty is
 * re-learned on this device from every pulse's measured result.
 */
function correct(driftSec: number) {
  const needMs = -driftSec * 1000; // positive = must move ahead
  const rates = engine.rates;
  const up = rates.filter((r) => r > 1).sort((a, b) => a - b)[0];
  const down = rates.filter((r) => r < 1).sort((a, b) => b - a)[0];

  // Required (rate - 1) * duration, once the switch penalty is accounted for.
  const gainMs = needMs + switchPenaltyMs;
  const rate = gainMs >= 0 ? up : down;
  if (!rate) {
    if (Math.abs(needMs) > SEEK_ONLY_MS) resync();
    return;
  }
  const durationMs = Math.min(PULSE_MAX_MS, Math.abs(gainMs / (rate - 1)));

  setStatus('correcting');
  pulseActive = true;
  pendingPulse = { driftBeforeMs: driftSec * 1000, commandedMs: (rate - 1) * durationMs };
  cmd.rate(rate);
  clearPrecise(pulseTimer);
  pulseTimer = setPreciseTimeout(() => {
    pulseTimer = 0;
    pulseActive = false;
    cmd.rate(1);
    cooldownUntil = Date.now() + AFTER_PULSE_COOLDOWN_MS;
  }, durationMs);
}

/** After a pulse settles: realized shift vs commanded → refine this device's switch penalty. */
function learnFromPulse(driftNowSec: number) {
  const p = pendingPulse;
  pendingPulse = null;
  if (!p) return;
  const realizedMs = -(driftNowSec * 1000 - p.driftBeforeMs); // how far we actually moved ahead
  const observed = p.commandedMs - realizedMs;
  if (!Number.isFinite(observed) || Math.abs(observed) > 120) return; // outlier (stall, seek)
  switchPenaltyMs = Math.min(80, Math.max(0, switchPenaltyMs * 0.75 + observed * 0.25));
  try {
    localStorage.setItem(PENALTY_KEY, String(Math.round(switchPenaltyMs * 10) / 10));
  } catch {
    /* storage unavailable */
  }
}

function sendReport() {
  hooks?.report({ driftMs: driftEma !== null && phase === 'running' && !held ? Math.round(driftEma * 1000) : null, status });
}

function tick() {
  if (!role || !anchor) return;
  const now = Date.now();
  if (held) {
    if (role === 'guest' && now - lastReport > 2000) {
      lastReport = now;
      sendReport();
    }
    return;
  }
  let drift: number | null = null;

  // A start that couldn't happen (player not ready, tab hidden, blocked): keep retrying.
  if (phase === 'idle' && anchor.playing && anchor.track && retryAt && now >= retryAt) {
    retryAt = 0;
    resync();
    return;
  }

  if (phase === 'running' && anchor.playing && !pulseActive) {
    const state = engine.getState();
    if (state === YT_STATE.BUFFERING) {
      setStatus('buffering');
      runBufferingSince ||= now;
      // The host waits for its own audio (the timeline is rebased when it resumes);
      // a guest stuck mid-song rebuilds playback at the timeline position.
      if (role === 'guest' && now - runBufferingSince > RUN_STALL_MS && now >= cooldownUntil) {
        // Stuck mid-song: rebuild playback at the timeline position instead of waiting forever.
        dlog('stall while running: resync');
        runBufferingSince = 0;
        resync();
        return;
      }
    } else {
      runBufferingSince = 0;
    }
    const pos = state === YT_STATE.PLAYING ? engine.precisePosition(now) : null;
    const target = targetAt(now);
    if (pos !== null && target !== null) {
      drift = pos - target;
      if (now < cooldownUntil) {
        readings = [];
      } else {
        readings.push(drift);
        if (readings.length > READINGS_NEEDED) readings.shift();
      }

      // Act on the median of several readings — a single noisy sample never triggers a pulse.
      if (readings.length >= READINGS_NEEDED) {
        const median = [...readings].sort((a, b) => a - b)[READINGS_NEEDED >> 1];
        if (learnAfter !== null) learnFromStart(median);
        if (pendingPulse) learnFromPulse(median);

        if (!frozen) {
          const ms = Math.abs(median) * 1000;
          // Guests follow the shared timeline. A host that fell behind (its player buffered)
          // moves the timeline to its real position instead of skipping the part not heard.
          if (ms > HARD_MS && role === 'host' && median < 0 && pos !== null) hostRebase(pos, 0);
          else if (ms > HARD_MS) resync();
          else if (ms > SOFT_MS) correct(median);
          else setStatus('in-sync');
          if (ms > SOFT_MS) readings = [];
        }
      }
    }
  }

  if (drift !== null) driftEma = driftEma === null ? drift : driftEma * 0.6 + drift * 0.4;
  if (now - lastStoreWrite > 500) {
    lastStoreWrite = now;
    const driftMs = phase === 'running' && driftEma !== null ? Math.round(driftEma * 1000) : null;
    if (driftMs !== store().sync.driftMs) store().setSync({ driftMs });
  }
  if (role === 'guest' && now - lastReport > 2000) {
    lastReport = now;
    sendReport();
  }
}

/**
 * Activate this tab's player with a short, silent (muted) play while the tab is visible,
 * so later starts / track changes also work after the user switches away. Skipped if the
 * player has already played or a real start is in progress.
 */
async function unlockPlayback() {
  if (engine.hasPlayed || document.visibilityState !== 'visible') return;
  await Promise.race([engine.whenReady(), preciseSleep(20000)]);
  if (engine.hasPlayed || !engine.player || anchor?.playing || phase !== 'idle') return;
  // Never replace a track the user already has loaded outside a room — nor the host's
  // (starting the room was a user gesture in a visible tab, so playback is allowed anyway).
  if ((!role || role === 'host') && store().currentTrack) return;
  if (unlocking) return;
  unlocking = true;
  const my = gen; // any new anchor bumps gen and takes over
  const warm = store().currentTrack ?? FALLBACK_TRACKS[0];
  dlog(`unlock with ${warm.videoId}`);
  engine.loadedVideoId = warm.videoId;
  engine.call((p) => {
    p.mute();
    p.loadVideoById({ videoId: warm.videoId, startSeconds: 0 });
  });
  try {
    await waitUntilPlaying(my, 10000);
    if (my !== gen) return; // a real anchor arrived — its own (muted) prepare handles playback
    cmd.pause();
    cmd.restoreMute();
  } finally {
    unlocking = false;
  }
}

function onVisibility() {
  if (document.visibilityState !== 'visible' || !role || held) return;
  if (!anchor?.playing) {
    void unlockPlayback();
    return;
  }
  // Hidden tabs may not have been allowed to start playback — catch up immediately.
  if (engine.getState() !== YT_STATE.PLAYING || phase !== 'running') resync();
}

// ── Public API ────────────────────────────────────────────────────────────────
export const syncController = {
  start(nextRole: Role, nextHooks: Hooks) {
    if (role) this.stop();
    loadLatency();
    role = nextRole;
    hooks = nextHooks;
    driftEma = null;
    loopId = setPreciseInterval(tick, LOOP_MS);
    document.addEventListener('visibilitychange', onVisibility);
    if (DEBUG) engine.onState((st) => dlog(`yt -> ${st}`));
    void unlockPlayback();
  },

  stop() {
    gen++;
    clearPrecise(loopId);
    clearPrecise(startTimer);
    stopPulse();
    document.removeEventListener('visibilitychange', onVisibility);
    role = null;
    hooks = null;
    anchor = null;
    phase = 'idle';
    learnAfter = null;
    status = 'idle';
    if (held) {
      held = false;
      store().setSync({ localPaused: false });
    }
  },

  get active() {
    return role !== null;
  },
  get role() {
    return role;
  },
  /** True while pre-buffering / waiting for a scheduled start (not "blocked"). */
  get busy() {
    return phase === 'preparing' || phase === 'scheduled';
  },
  get anchor() {
    return anchor;
  },

  /** Apply a timeline anchor (from the host, or the host's own). */
  applyAnchor(next: Anchor) {
    if (!role) return;
    dlog(`anchor ${next.playing ? 'play' : 'pause'} pos=${next.position.toFixed(3)} in=${Math.round(toLocal(next.serverTime) - Date.now())}ms phase=${phase}`);
    if (anchor && next.issuedAt < anchor.issuedAt) return; // out-of-order
    anchor = next;

    if (role === 'guest') {
      if (next.track) store().loadRemoteTrack(next.track, next.playing);
      else store().setIsPlaying(false);
    }

    // Paused on this device: remember the timeline, start nothing. Resuming rejoins it.
    if (held) {
      gen++;
      return;
    }

    if (!next.track) {
      gen++;
      stopPulse();
      cmd.pause();
      phase = 'idle';
      setStatus('idle');
      return;
    }

    if (!next.playing) {
      void pausePlayback(++gen);
      return;
    }

    // Already playing this track close to the new timeline? Just adopt it — the loop fine-tunes.
    const startLocal = toLocal(next.serverTime);
    if (
      (phase === 'running' || phase === 'idle') &&
      engine.loadedVideoId === next.track.videoId &&
      engine.getState() === YT_STATE.PLAYING &&
      startLocal <= Date.now() + 50
    ) {
      const pos = engine.getCurrentTime();
      const target = targetAt(Date.now());
      if (target !== null && Math.abs(pos - target) < 0.3) {
        phase = 'running';
        return;
      }
    }

    const my = ++gen;
    clearPrecise(startTimer);
    void startPlayback(my);
  },

  /** Host: turn a local action into a timeline anchor, publish it and apply it here too. */
  hostAction(kind: 'init' | 'track' | 'play' | 'pause' | 'seek', seekTo?: number) {
    if (role !== 'host') return;
    const s = store();
    const now = serverNow();
    const cur = anchor;
    let next: Anchor;

    switch (kind) {
      case 'init': {
        const audible =
          s.isPlaying && engine.getState() === YT_STATE.PLAYING && engine.loadedVideoId === s.currentTrack?.videoId;
        if (audible) {
          // Already playing: everyone joins at the host's current position, right now.
          next = { track: s.currentTrack, playing: true, position: Math.max(0, engine.getCurrentTime() - outputOffset()), serverTime: now, issuedAt: now };
        } else {
          // Host pressed play but audio hasn't started yet (slow network, autoplay): follow the
          // intent with a scheduled start so the whole room begins together.
          const playing = Boolean(s.isPlaying && s.currentTrack);
          next = { track: s.currentTrack, playing, position: Math.max(0, engine.getCurrentTime()), serverTime: now + (playing ? LEAD.track : 0), issuedAt: now };
        }
        break;
      }
      case 'track':
        next = { track: s.currentTrack, playing: s.isPlaying, position: 0, serverTime: now + (s.isPlaying ? LEAD.track : 0), issuedAt: now };
        break;
      case 'play': {
        const pos = cur && cur.track?.videoId === s.currentTrack?.videoId ? timelineAt(cur, now) : engine.getCurrentTime();
        next = { track: s.currentTrack, playing: true, position: pos, serverTime: now + LEAD.play, issuedAt: now };
        break;
      }
      case 'pause': {
        const at = now + LEAD.pause;
        const pos = cur?.playing ? timelineAt(cur, at) : (cur?.position ?? engine.getCurrentTime());
        next = { track: s.currentTrack, playing: false, position: pos, serverTime: at, issuedAt: now };
        break;
      }
      case 'seek':
        next = { track: s.currentTrack, playing: s.isPlaying, position: Math.max(0, seekTo ?? 0), serverTime: now + (s.isPlaying ? LEAD.seek : 0), issuedAt: now };
        break;
    }
    hooks?.publish(next);
    this.applyAnchor(next);
  },

  /**
   * Silently activate this tab's player while it is visible (muted play, then pause), so
   * synced playback can later start even if the user switches to another tab. Call it as
   * soon as the Sync Room opens.
   */
  unlock() {
    void unlockPlayback();
  },

  get held() {
    return held;
  },

  /**
   * Guest: pause / resume playback on THIS device only. The device stays in the room
   * and keeps tracking the shared timeline, so resuming lands exactly in sync.
   */
  setHold(next: boolean) {
    if (role !== 'guest' || held === next) return;
    held = next;
    store().setSync({ localPaused: next });
    if (next) {
      gen++;
      clearPrecise(startTimer);
      stopPulse();
      retryAt = 0;
      cmd.pause();
      phase = 'idle';
      driftEma = null;
      setStatus('paused');
    } else if (anchor?.track) {
      if (anchor.playing) resync();
      else void pausePlayback(++gen);
    } else {
      setStatus('idle');
    }
    sendReport();
  },

  /** Send this device's stats to the host right away (e.g. after a volume change). */
  reportNow() {
    if (role === 'guest') sendReport();
  },

  /** User gesture (e.g. "tap to start audio"): retry the start right now. */
  resyncNow() {
    if (!role || !anchor || held) return;
    if (anchor.playing) resync();
    else void pausePlayback(++gen);
  },

  /** Best estimate of the timeline position now (for UI / prev-track logic). */
  timelinePosition(): number | null {
    return anchor ? timelineAt(anchor, serverNow()) : null;
  },
};

// Opt-in diagnostics: localStorage.setItem('sf-debug', '1') exposes window.__sfSync.
if (typeof window !== 'undefined') {
  try {
    if (localStorage.getItem('sf-debug') === '1') {
      (window as unknown as { __sfSync: unknown }).__sfSync = {
        state: () => ({
          role, phase, status, anchor, playLatencyMs, switchPenaltyMs, pulseActive,
          loadedVideoId: engine.loadedVideoId, ytState: engine.getState(),
          precise: engine.precisePosition(), rates: engine.rates,
          target: targetAt(Date.now()), clockOffset: store().sync.clockOffset,
          driftMs: driftEma === null ? null : Math.round(driftEma * 1000),
        }),
        freeze: (v: boolean) => { frozen = v; },
        log: () => debugLog.slice(),
        pulse: (rate: number, ms: number) => {
          cmd.rate(rate);
          setPreciseTimeout(() => cmd.rate(1), ms);
        },
      };
    }
  } catch {
    /* storage unavailable */
  }
}
