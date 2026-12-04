/**
 * Per-song extras: time-synced lyrics (LRCLIB), song credits and view counters
 * (YouTube Music). Each has its own small cache; failures degrade to "not available".
 */
import { innertube, type Locale } from './innertube';
import { arr, dig, isObj, runs, str, text } from './parse';
import { parseLrc } from './lrc';
import type { CreditSection, LyricLine } from './types';

const HOUR = 3_600_000;

interface Cached<T> {
  at: number;
  ttl: number;
  value: T;
}

function makeCache<T>(name: string, max: number) {
  const g = globalThis as unknown as Record<string, Map<string, Cached<T>> | undefined>;
  const map: Map<string, Cached<T>> = (g[name] ??= new Map());
  return {
    get(key: string): T | undefined {
      const hit = map.get(key);
      if (!hit) return undefined;
      if (Date.now() - hit.at > hit.ttl) {
        map.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key: string, value: T, ttl: number) {
      if (map.size >= max) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
      map.set(key, { at: Date.now(), ttl, value });
    },
  };
}

// ── Synced lyrics (LRCLIB) ───────────────────────────────────────────────────
export interface SyncedLyrics {
  lines: LyricLine[];
  plain: string | null;
  instrumental: boolean;
}

interface LrcLibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const lyricsCache = makeCache<SyncedLyrics | null>('sfSyncedLyricsCache', 800);
const LRCLIB = 'https://lrclib.net/api';
const LRCLIB_HEADERS = { 'User-Agent': 'Spoty-Fire/1.0 (music player; lyrics display)', Accept: 'application/json' };

/** "Song (Official Video) [Remastered] feat. X" → "Song" */
export function cleanTitle(title: string): string {
  return (
    title
      .replace(/\s*[([][^)\]]*\b(official|video|audio|lyrics?|lyrical|visuali[sz]er|music video|mv|hd|hq|4k|remaster(ed)?|live|from|feat\.?|ft\.?|with)\b[^)\]]*[)\]]/gi, '')
      .replace(/\s+(feat\.?|ft\.?)\s.+$/i, '')
      .replace(/\s*\|.*$/, '')
      .replace(/\s+/g, ' ')
      .trim() || title.trim()
  );
}

/** "Artist - Topic", "ArtistVEVO", "A, B & C" → "Artist" */
export function cleanArtist(artist: string): string {
  return artist
    .replace(/\s*-\s*topic$/i, '')
    .replace(/vevo$/i, '')
    .split(/\s*(?:,|&| x | feat\.? | ft\.? )\s*/i)[0]
    .trim();
}

async function lrclib<T>(path: string): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${LRCLIB}${path}`, { headers: LRCLIB_HEADERS, signal: AbortSignal.timeout(6000), cache: 'no-store' });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`LRCLIB HTTP ${res.status}`);
      return (await res.json()) as T;
    } catch (err) {
      if (attempt === 1) throw err;
    }
  }
  return null;
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function pickBest(records: LrcLibRecord[], title: string, artist: string, duration?: number): LrcLibRecord | null {
  const t = norm(title);
  const a = norm(artist);
  let best: { r: LrcLibRecord; score: number } | null = null;
  for (const r of records) {
    if (!r.syncedLyrics && !r.instrumental) continue;
    let score = 0;
    const rt = norm(r.trackName ?? '');
    const ra = norm(r.artistName ?? '');
    if (rt === t) score += 4;
    else if (rt.includes(t) || t.includes(rt)) score += 2;
    else continue;
    if (a && (ra.includes(a) || a.includes(ra))) score += 3;
    if (duration && r.duration) {
      const diff = Math.abs(r.duration - duration);
      if (diff <= 2) score += 3;
      else if (diff <= 6) score += 1;
      else if (diff > 20) score -= 4;
    }
    if (r.syncedLyrics) score += 1;
    if (!best || score > best.score) best = { r, score };
  }
  return best && best.score >= 4 ? best.r : null;
}

/** Find time-synced lyrics for a song. Returns null when none exist (cached as well). */
export async function getSyncedLyrics(q: { title: string; artist: string; album?: string; duration?: number }): Promise<SyncedLyrics | null> {
  const title = cleanTitle(q.title);
  const artist = cleanArtist(q.artist);
  if (!title) return null;
  const dur = q.duration && q.duration > 0 ? Math.round(q.duration) : undefined;
  const key = `${norm(title)}|${norm(artist)}|${dur ? Math.round(dur / 4) : ''}`;
  const hit = lyricsCache.get(key);
  if (hit !== undefined) return hit;

  let record: LrcLibRecord | null = null;
  if (artist && dur) {
    const p = new URLSearchParams({ track_name: title, artist_name: artist, duration: String(dur) });
    if (q.album) p.set('album_name', q.album);
    record = await lrclib<LrcLibRecord>(`/get?${p}`).catch(() => null);
    if (record && !record.syncedLyrics && !record.instrumental) record = null;
  }
  if (!record) {
    const p = new URLSearchParams({ track_name: title, ...(artist ? { artist_name: artist } : {}) });
    let list = await lrclib<LrcLibRecord[]>(`/search?${p}`);
    if (!list?.length && artist) list = await lrclib<LrcLibRecord[]>(`/search?${new URLSearchParams({ q: `${title} ${artist}` })}`);
    record = pickBest(list ?? [], title, artist, dur);
  }

  const result: SyncedLyrics | null = record
    ? {
        lines: record.syncedLyrics ? parseLrc(record.syncedLyrics, record.duration ?? dur) : [],
        plain: record.plainLyrics?.trim() || null,
        instrumental: Boolean(record.instrumental),
      }
    : null;
  const usable = result && (result.lines.length || result.instrumental) ? result : null;
  lyricsCache.set(key, usable, usable ? 24 * HOUR : 2 * HOUR);
  return usable;
}

// ── Credits ──────────────────────────────────────────────────────────────────
const creditsCache = makeCache<CreditSection[]>('sfCreditsCache', 1500);

/** "View song credits": performed by / written by / produced by / source. */
export async function getCredits(videoId: string, locale: Locale): Promise<CreditSection[]> {
  const hit = creditsCache.get(videoId);
  if (hit) return hit;
  const json = await innertube('browse', { browseId: `MPTC${videoId}` }, locale, 0);
  const actions = arr(dig(json, 'onResponseReceivedActions'));
  const dialog =
    actions.map((a) => dig(a, 'openPopupAction', 'popup', 'dismissableDialogRenderer')).find(isObj) ??
    dig(json, 'contents', 'dismissableDialogRenderer');
  const sections: CreditSection[] = [];
  for (const s of arr(dig(dialog, 'sections'))) {
    const sec = dig(s, 'dismissableDialogContentSectionRenderer');
    if (!isObj(sec)) continue;
    const label = text(sec.title).trim();
    const names = runs(sec.subtitle)
      .map((r) => r.text)
      .join('')
      .split('\n')
      .map((n) => n.trim())
      .filter(Boolean);
    if (label && names.length) sections.push({ label, names: [...new Set(names)] });
  }
  creditsCache.set(videoId, sections, sections.length ? 24 * HOUR : HOUR);
  return sections;
}

// ── View counts ──────────────────────────────────────────────────────────────
const viewsCache = makeCache<number | null>('sfViewsCache', 8000);

async function viewsFromDataApi(ids: string[]): Promise<Map<string, number>> {
  const key = process.env.YOUTUBE_API_KEY;
  const out = new Map<string, number>();
  if (!key || !ids.length) return out;
  const params = new URLSearchParams({ part: 'statistics', id: ids.join(','), key, maxResults: '50' });
  const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?${params}`, { signal: AbortSignal.timeout(6000), cache: 'no-store' });
  if (!res.ok) throw new Error(`YouTube Data API HTTP ${res.status}`);
  const json = (await res.json()) as { items?: { id?: string; statistics?: { viewCount?: string } }[] };
  for (const item of json.items ?? []) {
    const n = Number(item.statistics?.viewCount);
    if (item.id && Number.isFinite(n)) out.set(item.id, n);
  }
  return out;
}

async function viewsFromPlayer(videoId: string, locale: Locale): Promise<number | null> {
  const json = await innertube('player', { videoId }, locale, 0);
  const n = Number(str(dig(json, 'videoDetails', 'viewCount')));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Run `fn` over `items` with at most `limit` in flight. */
async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

/** View counters for up to 50 videos (Data API when configured, else YouTube Music's player). */
export async function getViewCounts(ids: string[], locale: Locale): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  const missing: string[] = [];
  for (const id of new Set(ids)) {
    const hit = viewsCache.get(id);
    if (hit !== undefined) out[id] = hit;
    else missing.push(id);
  }
  if (!missing.length) return out;

  const fromApi = await viewsFromDataApi(missing).catch(() => new Map<string, number>());
  const rest: string[] = [];
  for (const id of missing) {
    const n = fromApi.get(id);
    if (n !== undefined) {
      out[id] = n;
      viewsCache.set(id, n, 6 * HOUR);
    } else {
      rest.push(id);
    }
  }
  await pool(rest, 6, async (id) => {
    const n = await viewsFromPlayer(id, locale).catch(() => undefined);
    if (n === undefined) return; // transient failure: don't cache, don't report
    out[id] = n;
    viewsCache.set(id, n, n === null ? HOUR : 6 * HOUR);
  });
  return out;
}
