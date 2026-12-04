/**
 * Minimal YouTube Music web client (InnerTube, `WEB_REMIX`).
 *
 * Public, key-less endpoints used by music.youtube.com itself. Responses are cached
 * in memory (per region) and concurrent identical requests are de-duplicated.
 */
const BASE = 'https://music.youtube.com/youtubei/v1/';
const CLIENT_VERSION = process.env.YTMUSIC_CLIENT_VERSION || '1.20241127.01.00';
const TIMEOUT_MS = 9000;
const MAX_ENTRIES = 600;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export class MusicApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'MusicApiError';
  }
}

export type Endpoint = 'search' | 'browse' | 'next' | 'player' | 'music/get_search_suggestions';

interface Entry {
  at: number;
  ttl: number;
  value: unknown;
}

const g = globalThis as unknown as { sfMusicCache?: Map<string, Entry>; sfMusicInflight?: Map<string, Promise<unknown>> };
const cache: Map<string, Entry> = (g.sfMusicCache ??= new Map());
const inflight: Map<string, Promise<unknown>> = (g.sfMusicInflight ??= new Map());

export interface Locale {
  /** ISO country, e.g. "IN" */
  gl: string;
  /** language, e.g. "en" */
  hl: string;
}

/** Infer the listener's region: env override → CDN geo header → Accept-Language → US. */
export function localeFromHeaders(headers: Headers): Locale {
  const env = process.env.MUSIC_REGION?.trim().toUpperCase();
  const geo = (headers.get('x-vercel-ip-country') || headers.get('cf-ipcountry') || '').toUpperCase();
  const lang = headers.get('accept-language') || '';
  const m = /^([a-z]{2})(?:-([A-Z]{2}))?/i.exec(lang.split(',')[0]?.trim() ?? '');
  const fromLang = m?.[2]?.toUpperCase();
  const gl = [env, geo, fromLang].find((c) => c && /^[A-Z]{2}$/.test(c) && c !== 'XX') || 'US';
  return { gl, hl: 'en' };
}

/**
 * POST an InnerTube request. `ttlMs <= 0` skips the response cache (for large payloads such as
 * `player`, whose callers keep only a few fields in their own cache).
 */
export async function innertube<T = unknown>(endpoint: Endpoint, body: Record<string, unknown>, locale: Locale, ttlMs: number): Promise<T> {
  const key = `${endpoint}|${locale.gl}|${JSON.stringify(body)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) {
    // refresh LRU position
    cache.delete(key);
    cache.set(key, hit);
    return hit.value as T;
  }
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const request = (async () => {
    let res: Response;
    try {
      res = await fetch(`${BASE}${endpoint}?prettyPrint=false`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://music.youtube.com',
          Referer: 'https://music.youtube.com/',
          'User-Agent': USER_AGENT,
          'Accept-Language': `${locale.hl}-${locale.gl},${locale.hl};q=0.9`,
        },
        body: JSON.stringify({
          context: { client: { clientName: 'WEB_REMIX', clientVersion: CLIENT_VERSION, hl: locale.hl, gl: locale.gl } },
          ...body,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: 'no-store',
      });
    } catch (err) {
      throw new MusicApiError(`YouTube Music request failed: ${(err as Error).message}`, 0);
    }
    if (!res.ok) throw new MusicApiError(`YouTube Music HTTP ${res.status}`, res.status);
    const json = (await res.json().catch(() => null)) as T | null;
    if (!json) throw new MusicApiError('YouTube Music returned an invalid response', 502);

    if (ttlMs <= 0) return json;
    if (cache.size >= MAX_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { at: Date.now(), ttl: ttlMs, value: json });
    return json;
  })();

  inflight.set(key, request);
  try {
    return await request;
  } finally {
    inflight.delete(key);
  }
}
