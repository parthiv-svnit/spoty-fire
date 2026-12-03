/**
 * Timers that keep firing on time in background tabs.
 *
 * Browsers clamp main-thread setTimeout/setInterval in hidden tabs to ~1 s (or
 * worse), which would wreck scheduled synchronized starts. Timers running inside a
 * dedicated Web Worker are not throttled that way, so we run them there and
 * post back to the main thread. Falls back to regular timers if Workers are unavailable.
 */

type Callback = () => void;

const WORKER_SRC = `
const timers = new Map();
onmessage = (e) => {
  const { op, id, ms } = e.data;
  if (op === 'clear') { clearTimeout(timers.get(id)); clearInterval(timers.get(id)); timers.delete(id); return; }
  if (op === 'timeout') timers.set(id, setTimeout(() => { timers.delete(id); postMessage(id); }, ms));
  if (op === 'interval') timers.set(id, setInterval(() => postMessage(id), ms));
};`;

let worker: Worker | null = null;
let workerFailed = false;
let nextId = 1;
const callbacks = new Map<number, { cb: Callback; repeat: boolean }>();
const fallbacks = new Map<number, ReturnType<typeof setTimeout>>();

function getWorker(): Worker | null {
  if (worker || workerFailed || typeof window === 'undefined') return worker;
  try {
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = (e: MessageEvent<number>) => {
      const entry = callbacks.get(e.data);
      if (!entry) return;
      if (!entry.repeat) callbacks.delete(e.data);
      entry.cb();
    };
  } catch {
    workerFailed = true;
    worker = null;
  }
  return worker;
}

/** Fire `cb` after `ms` milliseconds. Returns an id for clearPrecise(). */
export function setPreciseTimeout(cb: Callback, ms: number): number {
  const id = nextId++;
  const w = getWorker();
  if (w) {
    callbacks.set(id, { cb, repeat: false });
    w.postMessage({ op: 'timeout', id, ms: Math.max(0, ms) });
  } else {
    fallbacks.set(id, setTimeout(cb, Math.max(0, ms)));
  }
  return id;
}

/** Fire `cb` at wall-clock time `atMs` (Date.now() scale). */
export function setPreciseAt(cb: Callback, atMs: number): number {
  return setPreciseTimeout(cb, atMs - Date.now());
}

export function setPreciseInterval(cb: Callback, ms: number): number {
  const id = nextId++;
  const w = getWorker();
  if (w) {
    callbacks.set(id, { cb, repeat: true });
    w.postMessage({ op: 'interval', id, ms });
  } else {
    fallbacks.set(id, setInterval(cb, ms));
  }
  return id;
}

export function clearPrecise(id: number | null | undefined) {
  if (!id) return;
  callbacks.delete(id);
  worker?.postMessage({ op: 'clear', id });
  const fb = fallbacks.get(id);
  if (fb !== undefined) {
    clearTimeout(fb);
    clearInterval(fb);
    fallbacks.delete(id);
  }
}

/** Promise that resolves after `ms` (background-tab safe). */
export const preciseSleep = (ms: number) => new Promise<void>((resolve) => setPreciseTimeout(resolve, ms));
