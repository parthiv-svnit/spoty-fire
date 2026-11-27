/**
 * Redis client — uses @upstash/redis (HTTP REST client).
 * Stateless HTTP — works in Node.js, Vercel Edge, serverless, and
 * environments where outbound TCP port 6379 is blocked.
 *
 * The standalone server.js also uses this same approach via fetch.
 */
import { Redis } from '@upstash/redis';

// ── Singleton ────────────────────────────────────────────────────────────────
const globalForRedis = globalThis as unknown as {
  upstashRedis: Redis | undefined;
};

function createRedisClient(): Redis {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    // Graceful fallback during build — real errors will surface at runtime
    console.warn(
      '[Redis] UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN not set. Redis operations will fail at runtime.'
    );
  }

  return new Redis({
    url: url || 'https://placeholder.upstash.io',
    token: token || 'placeholder',
  });
}

export const redis = globalForRedis.upstashRedis ?? createRedisClient();

if (process.env.NODE_ENV !== 'production') globalForRedis.upstashRedis = redis;

// ── PIN helpers ──────────────────────────────────────────────────────────────
const PIN_TTL_SECONDS = 300; // 5 minutes
const PIN_PREFIX = 'sf:pin:';
const SESSION_PREFIX = 'sf:session:';

/** Generate a unique 4-digit PIN and store it with session data in Redis */
export async function createGuestPin(sessionId: string, hostId: string): Promise<string> {
  let pin: string;
  let attempts = 0;

  do {
    pin = Math.floor(1000 + Math.random() * 9000).toString();
    attempts++;
    if (attempts > 50) throw new Error('Could not allocate a unique PIN');
    const existing = await redis.get(`${PIN_PREFIX}${pin}`);
    if (!existing) break;
  } while (true);

  // Store PIN → sessionId mapping (5 min TTL)
  await redis.set(`${PIN_PREFIX}${pin}`, sessionId, { ex: PIN_TTL_SECONDS });

  // Store session metadata
  await redis.hset(`${SESSION_PREFIX}${sessionId}`, {
    hostId,
    pin,
    createdAt: Date.now().toString(),
  });
  await redis.expire(`${SESSION_PREFIX}${sessionId}`, PIN_TTL_SECONDS);

  return pin;
}

/** Validate a guest PIN → returns sessionId or null */
export async function validateGuestPin(pin: string): Promise<string | null> {
  return redis.get<string>(`${PIN_PREFIX}${pin}`);
}

/** Revoke a PIN when host ends session */
export async function revokeGuestPin(pin: string): Promise<void> {
  const sessionId = await redis.get<string>(`${PIN_PREFIX}${pin}`);
  if (sessionId) {
    await redis.del(`${PIN_PREFIX}${pin}`, `${SESSION_PREFIX}${sessionId}`);
  }
}
