/**
 * Personalised home shelves ("For you"), built from the listener's taste signals:
 * likes, listening history and playlist tracks.
 *
 * Seeds are sampled (weighted by score) with a per-session salt, so the feed changes
 * between sessions and on "Refresh", yet stays stable while browsing.
 */
import type { Locale } from './innertube';
import { getArtist, getRadio, getRelated, searchFiltered } from './catalogue';
import { isTrackItem } from './parse';
import { mulberry32, weightedSample, type TasteSignal } from './taste';
import type { ArtistItem, ArtistPage, ArtistRef, MusicItem, PlaylistItem, Shelf, Track, TrackItem } from './types';

export interface ForYouInput {
  signals: TasteSignal[];
  genres: string[];
  salt: number;
}

export interface ForYouFeed {
  shelves: Shelf[];
  /** names of the artists that shaped this feed (for the "Based on …" line) */
  basedOn: string[];
  /** some sources missed the time budget: ask again shortly (they will be cached by then) */
  partial?: boolean;
}

interface ArtistScore {
  ref: ArtistRef & { id: string };
  score: number;
  /** best-scoring song by this artist (seed for the artist's mix) */
  top: Track;
  topScore: number;
}

const asSong = (t: Track): TrackItem => ({ ...t, type: 'song' });

function shuffle<T>(list: T[], rand: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

/** "Starboy (feat. Daft Punk) [Official Video]" + "The Weeknd" → "starboy|the weeknd" (one entry per song). */
function songKey(t: Track): string {
  const title = t.title
    .toLowerCase()
    .replace(/\s*[([][^)\]]*[)\]]/g, '')
    .replace(/\s+(feat\.?|ft\.?)\s.*$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const artist = (t.artists?.[0]?.name ?? t.channelTitle).toLowerCase().replace(/\s*-\s*topic$|vevo$/g, '').trim();
  return `${title}|${artist}`;
}

function uniqueTracks(tracks: Track[], skip: Set<string>, limit: number): Track[] {
  const out: Track[] = [];
  for (const t of tracks) {
    const key = songKey(t);
    if (skip.has(t.videoId) || skip.has(key)) continue;
    skip.add(t.videoId);
    skip.add(key);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

/** Time budget per source: the feed never waits on the slowest request. */
const BUDGET_MS = 3000;

/**
 * Resolve to the value, or null on error / after the budget. A late request keeps running and
 * lands in the catalogue cache, so the client's follow-up request gets it instantly.
 */
function settle<T>(p: Promise<T>, late: { n: number }): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      late.n += 1;
      resolve(null);
    }, BUDGET_MS);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(null);
      },
    );
  });
}

export async function getForYou({ signals, genres, salt }: ForYouInput, locale: Locale): Promise<ForYouFeed> {
  const rand = mulberry32(salt || 1);
  const late = { n: 0 };

  // ── Aggregate ──────────────────────────────────────────────────────────────
  const songs = new Map<string, { track: Track; score: number }>();
  const artists = new Map<string, ArtistScore>();
  for (const { track, w } of signals) {
    const cur = songs.get(track.videoId);
    if (cur) cur.score += w;
    else songs.set(track.videoId, { track, score: w });
    const refs = (track.artists ?? []).filter((a): a is ArtistRef & { id: string } => Boolean(a.id && a.id.startsWith('UC')));
    refs.forEach((ref, i) => {
      const share = i === 0 ? w : w * 0.5; // featured artists count half
      const a = artists.get(ref.id);
      if (a) {
        a.score += share;
        if (w > a.topScore) {
          a.top = track;
          a.topScore = w;
        }
      } else {
        artists.set(ref.id, { ref, score: share, top: track, topScore: w });
      }
    });
  }
  const topSongs = [...songs.values()].sort((a, b) => b.score - a.score);
  const topArtists = [...artists.values()].sort((a, b) => b.score - a.score);
  const known = new Set(songs.keys());

  const songSeeds = weightedSample(topSongs.slice(0, 18).map((s) => ({ item: s.track, score: s.score })), 4, rand);
  const artistSeeds = weightedSample(topArtists.slice(0, 10).map((a) => ({ item: a, score: a.score })), 3, rand);
  // A different song each refresh (any of the sampled favourites).
  const relatedSeed = songSeeds.length ? songSeeds[Math.floor(rand() * songSeeds.length)] : undefined;
  const coldStart = songs.size < 6;
  const genrePicks = weightedSample(genres.slice(0, 8).map((g) => ({ item: g, score: 1 })), coldStart ? 3 : 1, rand);

  // ── Fetch (in parallel; any part may fail) ────────────────────────────────
  const [radios, related, artistPages, genreShelves] = await Promise.all([
    Promise.all(songSeeds.slice(0, 4).map((s) => settle(getRadio({ videoId: s.videoId }, locale), late))),
    relatedSeed ? settle(getRelated(relatedSeed.videoId, locale), late) : Promise.resolve(null),
    Promise.all(artistSeeds.map((a) => settle(getArtist(a.ref.id, locale), late))),
    Promise.all(
      genrePicks.map(async (g) => {
        const r = await settle(searchFiltered(`${g} hits`, 'playlists', locale), late);
        return r?.items.length ? ({ title: `${g} for you`, strapline: 'Because you like', items: r.items.slice(0, 12) } satisfies Shelf) : null;
      }),
    ),
  ]);

  const shelves: Shelf[] = [];
  const shown = new Set<string>();

  // 1. Quick picks: a blend of radios started from your favourite songs, with a few familiar ones.
  const radioLists = radios.map((r, i) => (r ?? []).filter((t) => t.videoId !== songSeeds[i]?.videoId));
  const knownKeys = new Set([...songs.values()].map((s) => songKey(s.track)));
  const taken = new Set<string>();
  const fresh = uniqueTracks(interleave(radioLists).filter((t) => !known.has(t.videoId) && !knownKeys.has(songKey(t))), taken, 80);
  const familiar = uniqueTracks(interleave(radioLists).filter((t) => known.has(t.videoId)), taken, 4);
  // Show a salted sample of the pool; the client reshuffles the pool on "Refresh".
  const quick = shuffle(fresh, rand).slice(0, 24);
  familiar.forEach((t, i) => quick.splice(Math.min(quick.length, 3 + i * 5), 0, t));
  if (quick.length >= 8) {
    shelves.push({ title: 'Quick picks', strapline: 'Start radio from a song', items: quick.slice(0, 24).map(asSong), pool: [...fresh, ...familiar].map(asSong) });
    quick.slice(0, 24).forEach((t) => shown.add(t.videoId));
  }

  // 2. Your mixes: one endless radio per favourite artist.
  const mixArtists = weightedSample(topArtists.slice(0, 12).map((a) => ({ item: a, score: a.score })), 6, rand);
  if (mixArtists.length >= 2) {
    const mixes: PlaylistItem[] = mixArtists.map((a, i) => ({
      type: 'playlist',
      id: `RDAMVM${a.top.videoId}`,
      title: `${a.ref.name} Mix`,
      subtitle: i === 0 ? 'Your top artist and similar music' : `${a.ref.name} and similar artists`,
      thumbnailUrl: a.top.thumbnailUrl,
    }));
    shelves.push({ title: 'Your mixes', strapline: 'Made for you', items: mixes });
  }

  // 3. Because you listened to …
  if (relatedSeed && related?.length) {
    const like = related.find((s) => /might also like|similar songs/i.test(s.title)) ?? related.find((s) => s.items.some(isTrackItem));
    const tracks = (like?.items ?? []).filter(isTrackItem).filter((t) => !shown.has(t.videoId));
    if (tracks.length >= 4) {
      const all = tracks.map((t) => ({ ...t, type: 'song' as const }));
      shelves.push({ title: relatedSeed.title, strapline: 'Because you listened to', items: shuffle(all, rand).slice(0, 16), pool: all });
      tracks.forEach((t) => shown.add(t.videoId));
    }
    const similar = related.find((s) => /similar artists/i.test(s.title))?.items.filter((i): i is ArtistItem => i.type === 'artist');
    if (similar?.length) {
      const name = relatedSeed.artists?.[0]?.name ?? relatedSeed.channelTitle;
      shelves.push({ title: name ? `Artists like ${name}` : 'Similar artists', strapline: 'Discover', items: similar.slice(0, 12) });
    }
    const playlists = related.find((s) => /recommended playlists/i.test(s.title))?.items.filter((i) => i.type === 'playlist');
    if (playlists?.length) shelves.push({ title: 'Playlists for you', strapline: 'Based on your listening', items: playlists.slice(0, 12) });
  }

  // 4. From the artists you love: latest releases, top songs, and who their fans like.
  const pages = artistPages.filter((p): p is ArtistPage => p !== null);
  const releases: MusicItem[][] = pages.map((p) => {
    const singles = p.shelves.find((s) => /singles/i.test(s.title))?.items ?? [];
    const albums = p.shelves.find((s) => /^albums$/i.test(s.title))?.items ?? [];
    return [...singles.slice(0, 3), ...albums.slice(0, 2)];
  });
  const seenRelease = new Set<string>();
  const latest = interleave(releases).filter((i) => i.type === 'album' && (seenRelease.has(i.id) ? false : (seenRelease.add(i.id), true)));
  if (latest.length >= 3) shelves.push({ title: 'From artists you love', strapline: 'Latest releases', items: latest.slice(0, 14) });

  const firstPage = pages[0];
  if (firstPage?.topSongs.length) {
    const tracks = firstPage.topSongs.filter((t) => !shown.has(t.videoId));
    if (tracks.length >= 4) {
      shelves.push({ title: `More from ${firstPage.name}`, strapline: 'Because you listen to', items: tracks.slice(0, 16).map(asSong), moreHref: `/artist/${firstPage.id}` });
      tracks.forEach((t) => shown.add(t.videoId));
    }
  }
  const fans = pages.find((p) => p !== firstPage) ?? firstPage;
  const fansLike = fans?.shelves.find((s) => /fans might also like/i.test(s.title))?.items.filter((i): i is ArtistItem => i.type === 'artist');
  if (fans && fansLike?.length) shelves.push({ title: `Fans of ${fans.name} also like`, strapline: 'Discover', items: fansLike.slice(0, 12) });

  // 5. Genres picked at sign-up (more of them for a fresh account).
  for (const g of genreShelves) if (g) shelves.push(g);

  const seenTitle = new Set<string>();
  return {
    shelves: shelves.filter((s) => s.items.length && (seenTitle.has(s.title) ? false : (seenTitle.add(s.title), true))),
    basedOn: topArtists.slice(0, 3).map((a) => a.ref.name),
    ...(late.n ? { partial: true } : {}),
  };
}
