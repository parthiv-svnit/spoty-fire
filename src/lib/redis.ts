/**
 * Redis access via @upstash/redis (HTTP REST) — works on Node, serverless and Edge,
 * and behind firewalls that block TCP 6379.
 *
 * When UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are not set, a small
 * in-process store with TTL support is used instead, so the app keeps working in
 * local development without any Redis at all.
 */
import { Redis } from '@upstash/redis';

export const PIN_TTL_SECONDS = 300;
export const PIN_PREFIX = 'sf:pin:';
export const SESSION_PREFIX = 'sf:session:';

interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  del(...keys: string[]): Promise<void>;
  hset(key: string, data: Record<string, string>, ttlSeconds: number): Promise<void>;
}

class MemoryKV implements KV {
  private store = new Map<string, { value: string; expiresAt: number }>();

  private read(key: string) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async get(key: string) {
    return this.read(key);
  }
  async set(key: string, value: string, ttlSeconds: number) {
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }
  async setIfAbsent(key: string, value: string, ttlSeconds: number) {
    if (this.read(key) !== null) return false;
    await this.set(key, value, ttlSeconds);
    return true;
  }
  async del(...keys: string[]) {
    for (const k of keys) this.store.delete(k);
  }
  async hset(key: string, data: Record<string, string>, ttlSeconds: number) {
    await this.set(key, JSON.stringify(data), ttlSeconds);
  }
}

class UpstashKV implements KV {
  constructor(private redis: Redis) {}

  async get(key: string) {
    const v = await this.redis.get<string | number>(key);
    return v === null || v === undefined ? null : String(v);
  }
  async set(key: string, value: string, ttlSeconds: number) {
    await this.redis.set(key, value, { ex: ttlSeconds });
  }
  async setIfAbsent(key: string, value: string, ttlSeconds: number) {
    const res = await this.redis.set(key, value, { ex: ttlSeconds, nx: true });
    return res === 'OK';
  }
  async del(...keys: string[]) {
    if (keys.length) await this.redis.del(...keys);
  }
  async hset(key: string, data: Record<string, string>, ttlSeconds: number) {
    await this.redis.hset(key, data);
    await this.redis.expire(key, ttlSeconds);
  }
}

/**
 * Upstash with an in-memory safety net: if Upstash is unreachable (network error,
 * deleted database, bad token) the operation is served from memory instead of failing.
 */
class ResilientKV implements KV {
  private memory = new MemoryKV();
  private lastWarn = 0;

  constructor(private primary: KV) {}

  private async run<T>(op: string, fn: (kv: KV) => Promise<T>): Promise<T> {
    try {
      return await fn(this.primary);
    } catch (err) {
      if (Date.now() - this.lastWarn > 60_000) {
        this.lastWarn = Date.now();
        const reason = err instanceof Error ? (err.cause as { code?: string } | undefined)?.code ?? err.message : String(err);
        console.warn(`[Redis] Upstash ${op} failed (${reason}) — using in-memory fallback.`);
      }
      return fn(this.memory);
    }
  }

  get(key: string) {
    return this.run('GET', (kv) => kv.get(key));
  }
  set(key: string, value: string, ttl: number) {
    return this.run('SET', (kv) => kv.set(key, value, ttl));
  }
  setIfAbsent(key: string, value: string, ttl: number) {
    return this.run('SET NX', (kv) => kv.setIfAbsent(key, value, ttl));
  }
  del(...keys: string[]) {
    return this.run('DEL', (kv) => kv.del(...keys));
  }
  hset(key: string, data: Record<string, string>, ttl: number) {
    return this.run('HSET', (kv) => kv.hset(key, data, ttl));
  }
}

const globalForRedis = globalThis as unknown as { sfKV?: KV };

export function isRedisConfigured(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

function getKV(): KV {
  if (!globalForRedis.sfKV) {
    globalForRedis.sfKV = isRedisConfigured()
      ? new ResilientKV(
          new UpstashKV(
            new Redis({
              url: process.env.UPSTASH_REDIS_REST_URL!,
              token: process.env.UPSTASH_REDIS_REST_TOKEN!,
              retry: { retries: 1, backoff: () => 200 },
            }),
          ),
        )
      : new MemoryKV();
  }
  return globalForRedis.sfKV;
}

// ── PIN helpers ──────────────────────────────────────────────────────────────

export function isValidPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4}$/.test(pin);
}

/** Allocate a unique 4-digit PIN for a session (atomic via SET NX). */
export async function createGuestPin(sessionId: string, hostId: string): Promise<string> {
  const kv = getKV();
  for (let attempt = 0; attempt < 50; attempt++) {
    const pin = Math.floor(1000 + Math.random() * 9000).toString();
    if (await kv.setIfAbsent(`${PIN_PREFIX}${pin}`, sessionId, PIN_TTL_SECONDS)) {
      await kv.hset(
        `${SESSION_PREFIX}${sessionId}`,
        { hostId, pin, createdAt: Date.now().toString() },
        PIN_TTL_SECONDS,
      );
      return pin;
    }
  }
  throw new Error('Could not allocate a unique PIN');
}

/** Resolve a guest PIN to its sessionId, or null if unknown/expired. */
export async function validateGuestPin(pin: string): Promise<string | null> {
  return getKV().get(`${PIN_PREFIX}${pin}`);
}

/** Revoke a PIN (and its session metadata) when the host ends the session. */
export async function revokeGuestPin(pin: string): Promise<void> {
  const kv = getKV();
  const sessionId = await kv.get(`${PIN_PREFIX}${pin}`);
  await kv.del(`${PIN_PREFIX}${pin}`, ...(sessionId ? [`${SESSION_PREFIX}${sessionId}`] : []));
}
