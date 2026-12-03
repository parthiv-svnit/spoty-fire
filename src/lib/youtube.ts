import type { Track } from './tracks';

const YT_BASE = 'https://www.googleapis.com/youtube/v3';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // search costs 100 quota units — cache generously
const CACHE_MAX_ENTRIES = 200;
const REQUEST_TIMEOUT_MS = 8000;

export class YouTubeApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly reason?: string,
  ) {
    super(message);
    this.name = 'YouTubeApiError';
  }
}

interface YouTubeSearchItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: Record<string, { url?: string } | undefined>;
  };
}

interface YouTubeSearchResponse {
  items?: YouTubeSearchItem[];
  error?: { message?: string; errors?: { reason?: string }[] };
}

// Small in-memory LRU-ish cache — saves a lot of quota (search costs 100 units).
const globalForYT = globalThis as unknown as { sfYTCache?: Map<string, { at: number; tracks: Track[] }> };
const cache = (globalForYT.sfYTCache ??= new Map());

/** YouTube returns titles HTML-escaped (`&amp;`, `&#39;` …). */
export function decodeEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Search YouTube (Music category, embeddable videos only). Throws YouTubeApiError on failure. */
export async function searchYouTube(query: string, maxResults = 20): Promise<Track[]> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new YouTubeApiError('YOUTUBE_API_KEY is not set', 0, 'missingKey');

  const cacheKey = `${query.toLowerCase()}|${maxResults}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.tracks;

  const params = new URLSearchParams({
    part: 'snippet',
    q: query,
    type: 'video',
    videoCategoryId: '10', // Music
    videoEmbeddable: 'true', // only videos the IFrame player can actually play
    videoSyndicated: 'true',
    maxResults: String(maxResults),
    key: apiKey,
  });

  let res: Response;
  try {
    res = await fetch(`${YT_BASE}/search?${params}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (err) {
    throw new YouTubeApiError(`YouTube request failed: ${(err as Error).message}`, 0, 'network');
  }

  const data = (await res.json().catch(() => ({}))) as YouTubeSearchResponse;
  if (!res.ok) {
    const reason = data.error?.errors?.[0]?.reason;
    throw new YouTubeApiError(data.error?.message || `YouTube API HTTP ${res.status}`, res.status, reason);
  }

  const tracks: Track[] = (data.items ?? [])
    .filter((item) => item.id?.videoId && item.snippet)
    .map((item) => {
      const thumbs = item.snippet!.thumbnails ?? {};
      return {
        videoId: item.id!.videoId!,
        title: decodeEntities(item.snippet!.title ?? 'Untitled'),
        channelTitle: decodeEntities(item.snippet!.channelTitle ?? ''),
        thumbnailUrl:
          thumbs.high?.url || thumbs.medium?.url || thumbs.default?.url ||
          `https://i.ytimg.com/vi/${item.id!.videoId}/hqdefault.jpg`,
      };
    });

  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(cacheKey, { at: Date.now(), tracks });
  return tracks;
}
