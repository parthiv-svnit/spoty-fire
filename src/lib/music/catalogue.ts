/**
 * High-level catalogue API built on YouTube Music: search (with filters and live
 * suggestions), albums, artists, playlists, the home feed, radio and lyrics.
 * Every function returns plain, typed data; route handlers add fallbacks.
 */
import { innertube, type Locale } from './innertube';
import {
  arr, dig, find, isObj, isTrackItem, nav, parseAnyItem, parseListItem, parseMoodButtons, parsePanelVideo, parseShelf,
  runs, sectionContents, str, text, thumbnail, toTrack,
} from './parse';
import type {
  AlbumItem, AlbumPage, ArtistItem, ArtistPage, ArtistRef, HomeFeed, LyricsResult, MusicItem, PlaylistItem, PlaylistPage,
  SearchAllResult, SearchFilter, Shelf, SuggestResponse, Track, TrackItem,
} from './types';

const MIN = 60_000;
const TTL = {
  suggest: 10 * MIN,
  search: 20 * MIN,
  page: 6 * 60 * MIN,
  home: 30 * MIN,
  radio: 30 * MIN,
  lyrics: 24 * 60 * MIN,
};

/** Filter params, as sent by music.youtube.com's own filter chips. */
const FILTER_PARAMS: Record<Exclude<SearchFilter, 'all'>, string> = {
  songs: 'EgWKAQIIAWoSEAQQAxAFEAkQChAVEA4QEBAR',
  videos: 'EgWKAQIQAWoSEAQQAxAFEAkQChAVEA4QEBAR',
  albums: 'EgWKAQIYAWoSEAQQAxAFEAkQChAVEA4QEBAR',
  artists: 'EgWKAQIgAWoSEAQQAxAFEAkQChAVEA4QEBAR',
  playlists: 'EgeKAQQoAEABahIQBBADEAUQCRAKEBUQDhAQEBE=',
};

const filterType: Record<Exclude<SearchFilter, 'all'>, MusicItem['type'][]> = {
  songs: ['song'],
  videos: ['video'],
  albums: ['album'],
  artists: ['artist'],
  playlists: ['playlist'],
};

function dedupe<T extends MusicItem>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const key = isTrackItem(i) ? `t:${i.videoId}` : `${i.type}:${i.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ── Search ───────────────────────────────────────────────────────────────────
function parseTopCard(card: unknown): { top: MusicItem | null; extras: MusicItem[] } {
  if (!isObj(card)) return { top: null, extras: [] };
  const titleRuns = runs(card.title);
  const title = titleRuns.map((r) => r.text).join('').trim();
  const n = titleRuns.find((r) => r.nav)?.nav ?? nav(dig(card, 'onTap'));
  const thumb = thumbnail(card.thumbnail);
  const subRuns = runs(card.subtitle);
  const extras = arr(card.contents)
    .map((c) => parseAnyItem(c))
    .filter((x): x is MusicItem => x !== null);

  let top: MusicItem | null = null;
  if (title && n) {
    // Reuse the list-item parser by synthesising a compatible renderer.
    top = parseListItem({
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: titleRuns.map((r) => ({ text: r.text, navigationEndpoint: endpointOf(r.nav) })) } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: subRuns.map((r) => ({ text: r.text, navigationEndpoint: endpointOf(r.nav) })) } } },
      ],
      thumbnail: card.thumbnail,
      navigationEndpoint: n.kind === 'browse' ? endpointOf(n) : undefined,
      badges: card.subtitleBadges,
    });
    if (top && 'thumbnailUrl' in top && !top.thumbnailUrl) top.thumbnailUrl = thumb;
  }
  return { top, extras };
}

/** Rebuild a navigation endpoint object from a parsed Nav (for parser reuse). */
function endpointOf(n: ReturnType<typeof nav>): Record<string, unknown> | undefined {
  if (!n) return undefined;
  if (n.kind === 'watch') {
    return {
      watchEndpoint: {
        videoId: n.videoId,
        playlistId: n.playlistId,
        watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: n.videoType } },
      },
    };
  }
  if (n.kind === 'browse') {
    return {
      browseEndpoint: {
        browseId: n.browseId,
        params: n.params,
        browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: n.pageType } },
      },
    };
  }
  return { watchPlaylistEndpoint: { playlistId: n.playlistId } };
}

function searchSections(json: unknown): unknown[] {
  const tabs = arr(dig(json, 'contents', 'tabbedSearchResultsRenderer', 'tabs'));
  const tab = tabs.find((t) => dig(t, 'tabRenderer', 'selected')) ?? tabs[0];
  return arr(dig(tab, 'tabRenderer', 'content', 'sectionListRenderer', 'contents'));
}

function correctedQuery(sections: unknown[]): string | undefined {
  for (const s of sections) {
    const dym = find(s, 'didYouMeanRenderer', 4) ?? find(s, 'showingResultsForRenderer', 4);
    if (isObj(dym)) {
      const q = text(dym.correctedQuery) || text(dym.correctedQueryEndpoint);
      if (q) return q;
    }
  }
  return undefined;
}

export async function searchAll(query: string, locale: Locale): Promise<{ all: SearchAllResult; correctedQuery?: string }> {
  const json = await innertube('search', { query }, locale, TTL.search);
  const sections = searchSections(json);
  let top: MusicItem | null = null;
  const items: MusicItem[] = [];

  for (const s of sections) {
    if (!isObj(s)) continue;
    if (s.musicCardShelfRenderer) {
      const card = parseTopCard(s.musicCardShelfRenderer);
      top = card.top;
      // Items under an artist's card omit the artist name — it's implied by the card.
      const cardArtist = top?.type === 'artist' ? { name: top.name, id: top.id } : null;
      for (const extra of card.extras) {
        if (cardArtist && isTrackItem(extra) && !extra.artists?.length) {
          extra.artists = [cardArtist];
          extra.channelTitle = cardArtist.name;
        } else if (cardArtist && extra.type === 'album' && !extra.artists.length) {
          extra.artists = [cardArtist];
        }
        items.push(extra);
      }
    } else if (s.itemSectionRenderer || s.musicShelfRenderer) {
      const list = arr(dig(s, 'itemSectionRenderer', 'contents')).concat(arr(dig(s, 'musicShelfRenderer', 'contents')));
      for (const c of list) {
        const item = parseAnyItem(c);
        if (item) items.push(item);
      }
    }
  }

  // No explicit top card → the first song or artist is the best match.
  const all = dedupe(items);
  if (!top) top = all.find((i) => i.type === 'song' || i.type === 'artist') ?? all[0] ?? null;
  const notTop = (i: MusicItem) =>
    !top || (isTrackItem(i) && isTrackItem(top) ? i.videoId !== top.videoId : !('id' in i && 'id' in top && i.id === top.id));

  const pick = <T extends MusicItem>(type: MusicItem['type']) => all.filter((i) => i.type === type && notTop(i)) as T[];
  return {
    all: {
      top,
      songs: pick<TrackItem>('song'),
      videos: pick<TrackItem>('video'),
      albums: pick<AlbumItem>('album'),
      artists: pick<ArtistItem>('artist'),
      playlists: pick<PlaylistItem>('playlist'),
    },
    correctedQuery: correctedQuery(sections),
  };
}

function shelfContinuation(shelf: unknown): string | null {
  return (
    str(dig(shelf, 'continuations', 0, 'nextContinuationData', 'continuation')) ??
    str(find(dig(shelf, 'contents'), 'token', 6)) ??
    null
  );
}

export async function searchFiltered(
  query: string,
  filter: Exclude<SearchFilter, 'all'>,
  locale: Locale,
  continuation?: string,
): Promise<{ items: MusicItem[]; continuation: string | null; correctedQuery?: string }> {
  const allowed = filterType[filter];
  if (continuation) {
    const json = await innertube('search', { continuation }, locale, TTL.search);
    const cont = dig(json, 'continuationContents', 'musicShelfContinuation');
    const list = arr(dig(cont, 'contents')).concat(
      arr(dig(json, 'onResponseReceivedCommands', 0, 'appendContinuationItemsAction', 'continuationItems')),
    );
    const items = list.map((c) => parseAnyItem(c)).filter((i): i is MusicItem => !!i && allowed.includes(i.type));
    return { items: dedupe(items), continuation: shelfContinuation(cont) };
  }
  const json = await innertube('search', { query, params: FILTER_PARAMS[filter] }, locale, TTL.search);
  const sections = searchSections(json);
  const items: MusicItem[] = [];
  let next: string | null = null;
  for (const s of sections) {
    const shelf = dig(s, 'musicShelfRenderer');
    if (!isObj(shelf)) continue;
    for (const c of arr(shelf.contents)) {
      const item = parseAnyItem(c);
      if (item && allowed.includes(item.type)) items.push(item);
    }
    next ??= shelfContinuation(shelf);
  }
  return { items: dedupe(items), continuation: next, correctedQuery: correctedQuery(sections) };
}

export async function suggest(input: string, locale: Locale): Promise<SuggestResponse> {
  const json = await innertube('music/get_search_suggestions', { input }, locale, TTL.suggest);
  const queries: string[] = [];
  const items: MusicItem[] = [];
  for (const section of arr(dig(json, 'contents'))) {
    for (const c of arr(dig(section, 'searchSuggestionsSectionRenderer', 'contents'))) {
      if (!isObj(c)) continue;
      const s = c.searchSuggestionRenderer ?? c.historySuggestionRenderer;
      if (isObj(s)) {
        const q = str(dig(s, 'navigationEndpoint', 'searchEndpoint', 'query')) ?? text(s.suggestion);
        if (q) queries.push(q);
        continue;
      }
      const item = parseAnyItem(c);
      if (item) items.push(item);
    }
  }
  return { queries: [...new Set(queries)].slice(0, 8), items: dedupe(items).slice(0, 6) };
}

// ── Album ────────────────────────────────────────────────────────────────────
function responsiveHeader(json: unknown): Record<string, unknown> | undefined {
  const two = dig(json, 'contents', 'twoColumnBrowseResultsRenderer');
  const h =
    dig(two, 'tabs', 0, 'tabRenderer', 'content', 'sectionListRenderer', 'contents', 0, 'musicResponsiveHeaderRenderer') ??
    dig(json, 'header', 'musicDetailHeaderRenderer') ??
    dig(json, 'header', 'musicResponsiveHeaderRenderer');
  return isObj(h) ? h : undefined;
}

function secondaryContents(json: unknown): unknown[] {
  return arr(dig(json, 'contents', 'twoColumnBrowseResultsRenderer', 'secondaryContents', 'sectionListRenderer', 'contents'))
    .concat(sectionContents(json));
}

function headerArtists(h: Record<string, unknown>): ArtistRef[] {
  const rs = runs(h.straplineTextOne).concat(runs(h.subtitle));
  const out: ArtistRef[] = [];
  for (const r of rs) {
    if (r.nav?.kind === 'browse' && r.nav.pageType?.includes('ARTIST')) out.push({ name: r.text, id: r.nav.browseId });
  }
  if (!out.length) {
    const strap = text(h.straplineTextOne).trim();
    if (strap) out.push(...strap.split(/\s*(?:,|&)\s*/).filter(Boolean).map((name) => ({ name })));
  }
  return out;
}

export async function getAlbum(id: string, locale: Locale): Promise<AlbumPage> {
  const json = await innertube('browse', { browseId: id }, locale, TTL.page);
  const h = responsiveHeader(json);
  if (!h) throw new Error('Album not found');
  const title = text(h.title).trim();
  const subtitle = runs(h.subtitle).map((r) => r.text).join('');
  const parts = subtitle.split(/\s*[•·]\s*/).filter(Boolean);
  const artists = headerArtists(h);
  const art = thumbnail(h.thumbnail, 720);
  const albumRef = { name: title, id };

  const sections = secondaryContents(json);
  const tracks: Track[] = [];
  const shelves: Shelf[] = [];
  for (const s of sections) {
    const shelf = dig(s, 'musicShelfRenderer');
    if (isObj(shelf) && !tracks.length) {
      for (const c of arr(shelf.contents)) {
        const item = parseAnyItem(c);
        if (!isTrackItem(item)) continue;
        const t = toTrack(item);
        tracks.push({
          ...t,
          kind: 'song',
          artists: t.artists?.length ? t.artists : artists,
          channelTitle: t.artists?.length ? t.channelTitle : artists.map((a) => a.name).join(', '),
          thumbnailUrl: art || t.thumbnailUrl,
          album: albumRef,
        });
      }
      continue;
    }
    const other = parseShelf(s);
    if (other) shelves.push(other);
  }

  const playlistId =
    str(find(dig(h, 'buttons'), 'playlistId', 10)) ??
    str(dig(sections, 0, 'musicShelfRenderer', 'contents', 0, 'musicResponsiveListItemRenderer', 'flexColumns', 0,
      'musicResponsiveListItemFlexColumnRenderer', 'text', 'runs', 0, 'navigationEndpoint', 'watchEndpoint', 'playlistId'));

  return {
    id,
    title,
    albumType: parts[0] || 'Album',
    year: parts.find((p) => /^\d{4}$/.test(p)),
    artists,
    thumbnailUrl: art,
    description: text(dig(h, 'description', 'musicDescriptionShelfRenderer', 'description')) || undefined,
    stats: text(h.secondSubtitle) || undefined,
    playlistId: playlistId?.startsWith('OLAK') ? playlistId : undefined,
    tracks,
    shelves,
  };
}

// ── Artist ───────────────────────────────────────────────────────────────────
export async function getArtist(id: string, locale: Locale): Promise<ArtistPage> {
  const json = await innertube('browse', { browseId: id }, locale, TTL.page);
  const header = dig(json, 'header', 'musicImmersiveHeaderRenderer') ?? dig(json, 'header', 'musicVisualHeaderRenderer');
  if (!isObj(header)) throw new Error('Artist not found');
  const name = text(header.title).trim();
  const subs =
    text(dig(header, 'subscriptionButton', 'subscribeButtonRenderer', 'longSubscriberCountText')) ||
    text(dig(header, 'subscriptionButton', 'subscribeButtonRenderer', 'subscriberCountText')) ||
    text(header.monthlyListenerCount);
  let description = text(header.description) || undefined;

  const radio = nav(dig(header, 'startRadioButton', 'buttonRenderer', 'navigationEndpoint'));
  const topSongs: Track[] = [];
  const shelves: Shelf[] = [];
  let songsPlaylistId: string | undefined;

  for (const s of sectionContents(json)) {
    const shelf = dig(s, 'musicShelfRenderer');
    if (isObj(shelf) && !topSongs.length) {
      for (const c of arr(shelf.contents)) {
        const item = parseAnyItem(c);
        if (isTrackItem(item)) topSongs.push(toTrack(item));
      }
      const more = nav(shelf.bottomEndpoint) ?? runs(shelf.title).find((r) => r.nav)?.nav;
      if (more?.kind === 'browse' && more.browseId.startsWith('VL')) songsPlaylistId = more.browseId.slice(2);
      continue;
    }
    const descShelf = dig(s, 'musicDescriptionShelfRenderer');
    if (isObj(descShelf)) {
      description ??= text(descShelf.description) || undefined;
      continue;
    }
    const other = parseShelf(s);
    if (other) {
      // Albums / singles on an artist's page omit the (implied) artist.
      for (const item of other.items) {
        if (item.type === 'album' && !item.artists.length) item.artists = [{ name, id }];
        if (isTrackItem(item) && !item.artists?.length) {
          item.artists = [{ name, id }];
          item.channelTitle = name;
        }
      }
      shelves.push(other);
    }
  }

  return {
    id,
    name,
    thumbnailUrl: thumbnail(header.thumbnail, 1200),
    description,
    subscribers: subs || undefined,
    songsPlaylistId,
    radioPlaylistId: radio?.kind === 'playlist' ? radio.playlistId : radio?.kind === 'watch' ? radio.playlistId : undefined,
    topSongs,
    shelves,
  };
}

// ── Playlist (YouTube Music) ─────────────────────────────────────────────────
function playlistItems(json: unknown): { tracks: Track[]; continuation: string | null } {
  const lists: unknown[] = [];
  let continuation: string | null = null;
  const shelf =
    dig(json, 'contents', 'twoColumnBrowseResultsRenderer', 'secondaryContents', 'sectionListRenderer', 'contents', 0, 'musicPlaylistShelfRenderer') ??
    dig(sectionContents(json), 0, 'musicPlaylistShelfRenderer') ??
    dig(json, 'continuationContents', 'musicPlaylistShelfContinuation');
  if (isObj(shelf)) {
    lists.push(...arr(shelf.contents));
    continuation = str(dig(shelf, 'continuations', 0, 'nextContinuationData', 'continuation')) ?? null;
  }
  lists.push(...arr(dig(json, 'onResponseReceivedActions', 0, 'appendContinuationItemsAction', 'continuationItems')));
  const tracks: Track[] = [];
  for (const c of lists) {
    if (isObj(c) && c.continuationItemRenderer) {
      continuation = str(find(c.continuationItemRenderer, 'token', 6)) ?? continuation;
      continue;
    }
    const item = parseAnyItem(c);
    if (isTrackItem(item)) tracks.push(toTrack(item));
  }
  return { tracks, continuation };
}

/** Radio mixes (`RDAMVM<videoId>`, `RDCLAK…` radios) can't be browsed — build the page from the radio queue. */
async function getRadioMix(id: string, locale: Locale): Promise<PlaylistPage> {
  const seedId = id.startsWith('RDAMVM') ? id.slice(6) : undefined;
  const tracks = await getRadio(seedId ? { videoId: seedId, playlistId: id } : { playlistId: id }, locale);
  if (!tracks.length) throw new Error('Mix not found');
  const seed = tracks.find((t) => t.videoId === seedId) ?? tracks[0];
  const lead = seed.artists?.[0]?.name ?? seed.channelTitle;
  const names = [...new Set(tracks.flatMap((t) => (t.artists?.length ? t.artists.map((a) => a.name) : [t.channelTitle])).filter(Boolean))];
  const others = names.filter((n) => n !== lead).slice(0, 3);
  return {
    id,
    title: lead ? `${lead} Mix` : `${seed.title} Mix`,
    author: 'Spoty-Fire',
    description: `A mix of ${[lead, ...others].filter(Boolean).join(', ')} and more — made from “${seed.title}”.`,
    thumbnailUrl: seed.thumbnailUrl,
    stats: `${tracks.length} songs`,
    tracks,
  };
}

export async function getPlaylist(id: string, locale: Locale, maxTracks = 300): Promise<PlaylistPage> {
  if (id.startsWith('RDAMVM')) return getRadioMix(id, locale);
  const browseId = id.startsWith('VL') ? id : `VL${id}`;
  const json = await innertube('browse', { browseId }, locale, TTL.page);
  // Other radio ids (RDEM…, RDAT…) don't always browse: fall back to their radio queue.
  if (id.startsWith('RD') && !playlistItems(json).tracks.length) return getRadioMix(id, locale);
  const h = responsiveHeader(json) ?? (isObj(dig(json, 'header', 'musicEditablePlaylistDetailHeaderRenderer')) ? (dig(json, 'header', 'musicEditablePlaylistDetailHeaderRenderer', 'header', 'musicDetailHeaderRenderer') as Record<string, unknown>) : undefined);
  let { tracks, continuation } = playlistItems(json);

  for (let page = 0; continuation && tracks.length < maxTracks && page < 4; page++) {
    const more = await innertube('browse', { continuation }, locale, TTL.page).catch(() => null);
    if (!more) break;
    const next = playlistItems(more);
    tracks = tracks.concat(next.tracks);
    continuation = next.continuation;
  }

  const seen = new Set<string>();
  tracks = tracks.filter((t) => (seen.has(t.videoId) ? false : (seen.add(t.videoId), true))).slice(0, maxTracks);

  return {
    id: browseId.slice(2),
    title: h ? text(h.title).trim() : 'Playlist',
    author: h ? text(h.straplineTextOne).trim() || runs(h.subtitle).filter((r) => r.nav).map((r) => r.text).join(', ') || undefined : undefined,
    description: h ? text(dig(h, 'description', 'musicDescriptionShelfRenderer', 'description')) || text(h.description) || undefined : undefined,
    thumbnailUrl: h ? thumbnail(h.thumbnail, 720) : tracks[0]?.thumbnailUrl ?? '',
    stats: h ? text(h.secondSubtitle) || undefined : undefined,
    tracks,
  };
}

// ── Home & moods ─────────────────────────────────────────────────────────────
const SKIP_SHELVES = /episode|podcast|moods? & genres|languages/i;

export async function getHome(locale: Locale): Promise<HomeFeed> {
  const [home, explore, charts] = await Promise.all(
    ['FEmusic_home', 'FEmusic_explore', 'FEmusic_charts'].map((browseId) =>
      innertube('browse', { browseId }, locale, TTL.home).catch(() => null),
    ),
  );
  const take = (json: unknown) =>
    sectionContents(json)
      .map((s) => parseShelf(s))
      .filter((s): s is Shelf => !!s && !SKIP_SHELVES.test(s.title));

  const homeShelves = take(home);
  const exploreShelves = take(explore);
  const chartShelves = take(charts);
  const byTitle = (list: Shelf[], re: RegExp) => list.filter((s) => re.test(s.title));

  const ordered = [
    ...homeShelves.slice(0, 1),
    ...byTitle(exploreShelves, /trending/i),
    ...byTitle(exploreShelves, /new albums/i),
    ...homeShelves.slice(1),
    ...byTitle(chartShelves, /top artists/i),
    ...byTitle(chartShelves, /video charts/i),
    ...exploreShelves,
    ...chartShelves,
  ];
  const seen = new Set<string>();
  const shelves = ordered.filter((s) => (seen.has(s.title) ? false : (seen.add(s.title), true)));

  // Mood / genre buttons live in a carousel on Explore.
  const moodCarousel = sectionContents(explore)
    .map((s) => dig(s, 'musicCarouselShelfRenderer'))
    .find((c) => /moods/i.test(text(dig(c, 'header', 'musicCarouselShelfBasicHeaderRenderer', 'title'))));
  let moods = parseMoodButtons(arr(dig(moodCarousel, 'contents')));
  if (!moods.length) moods = await getMoods(locale).catch(() => []);
  return { shelves, moods };
}

export async function getMoods(locale: Locale) {
  const json = await innertube('browse', { browseId: 'FEmusic_moods_and_genres' }, locale, TTL.home);
  return sectionContents(json).flatMap((s) => parseMoodButtons(arr(dig(s, 'gridRenderer', 'items'))));
}

export async function getMoodCategory(params: string, locale: Locale): Promise<{ title: string; shelves: Shelf[] }> {
  const json = await innertube('browse', { browseId: 'FEmusic_moods_and_genres_category', params }, locale, TTL.home);
  const title = text(dig(json, 'header', 'musicHeaderRenderer', 'title')) || 'Explore';
  const shelves: Shelf[] = [];
  for (const s of sectionContents(json)) {
    const grid = dig(s, 'gridRenderer');
    if (isObj(grid)) {
      const items = arr(grid.items).map((c) => parseAnyItem(c)).filter((x): x is MusicItem => x !== null);
      if (items.length) shelves.push({ title: text(dig(grid, 'header', 'gridHeaderRenderer', 'title')) || title, items });
      continue;
    }
    const shelf = parseShelf(s);
    if (shelf) shelves.push(shelf);
  }
  return { title, shelves };
}

// ── Radio, lyrics, related ───────────────────────────────────────────────────
function watchTabs(json: unknown): unknown[] {
  return arr(dig(json, 'contents', 'singleColumnMusicWatchNextResultsRenderer', 'tabbedRenderer', 'watchNextTabbedResultsRenderer', 'tabs'));
}

/** "Up next" radio for a song (or a radio / album playlist). The seed track comes first when present. */
export async function getRadio(opts: { videoId?: string; playlistId?: string }, locale: Locale): Promise<Track[]> {
  const body: Record<string, unknown> = { isAudioOnly: true, enablePersistentPlaylistPanel: true, tunerSettingValue: 'AUTOMIX_SETTING_NORMAL' };
  if (opts.videoId) {
    body.videoId = opts.videoId;
    body.playlistId = opts.playlistId ?? `RDAMVM${opts.videoId}`;
  } else if (opts.playlistId) {
    body.playlistId = opts.playlistId;
  } else {
    return [];
  }
  const json = await innertube('next', body, locale, TTL.radio);
  const panel = dig(watchTabs(json), 0, 'tabRenderer', 'content', 'musicQueueRenderer', 'content', 'playlistPanelRenderer', 'contents');
  const tracks: Track[] = [];
  for (const c of arr(panel)) {
    const inner = dig(c, 'playlistPanelVideoWrapperRenderer', 'primaryRenderer') ?? c;
    const t = parsePanelVideo(inner);
    if (t) tracks.push(t);
  }
  const seen = new Set<string>();
  return tracks.filter((t) => (seen.has(t.videoId) ? false : (seen.add(t.videoId), true)));
}

async function watchTabBrowseId(videoId: string, prefix: string, locale: Locale): Promise<string | undefined> {
  const json = await innertube('next', { videoId, isAudioOnly: true }, locale, TTL.lyrics);
  for (const tab of watchTabs(json)) {
    const id = str(dig(tab, 'tabRenderer', 'endpoint', 'browseEndpoint', 'browseId'));
    if (id?.startsWith(prefix)) return id;
  }
  return undefined;
}

export async function getLyrics(videoId: string, locale: Locale): Promise<LyricsResult> {
  const browseId = await watchTabBrowseId(videoId, 'MPLY', locale);
  if (!browseId) return { lyrics: null };
  const json = await innertube('browse', { browseId }, locale, TTL.lyrics);
  const shelf = find(dig(json, 'contents'), 'musicDescriptionShelfRenderer', 8);
  const lyrics = text(dig(shelf, 'description')).trim();
  const source = text(dig(shelf, 'footer')).trim();
  return lyrics ? { lyrics, source: source || undefined } : { lyrics: null };
}

export async function getRelated(videoId: string, locale: Locale): Promise<Shelf[]> {
  const browseId = await watchTabBrowseId(videoId, 'MPTR', locale);
  if (!browseId) return [];
  const json = await innertube('browse', { browseId }, locale, TTL.lyrics);
  return arr(dig(json, 'contents', 'sectionListRenderer', 'contents'))
    .map((s) => parseShelf(s))
    .filter((s): s is Shelf => s !== null);
}

/**
 * Some labels block embedded playback of the audio-only upload. Find another
 * playable version (official video / lyric video) of the same song.
 */
export async function findAlternative(track: Pick<Track, 'videoId' | 'title' | 'channelTitle'>, exclude: string[], locale: Locale): Promise<Track | null> {
  // Strip "(From …)", "(Official Video)" etc. so the search finds every upload of the song.
  const title = track.title.replace(/\s*[([](official|from|lyric|audio|video|full)[^)\]]*[)\]]/gi, '').trim() || track.title;
  const q = `${title} ${track.channelTitle}`.trim();
  const skip = new Set([track.videoId, ...exclude]);
  // Lyric / fan uploads are usually embeddable even when the label's own upload isn't.
  const attempts: [string, 'videos' | 'songs'][] = [[`${q} lyrics`, 'videos'], [q, 'videos'], [`${q} audio`, 'videos'], [q, 'songs']];
  for (const [query, filter] of attempts) {
    const { items } = await searchFiltered(query, filter, locale).catch(() => ({ items: [] as MusicItem[] }));
    const alt = items.find((i): i is TrackItem => isTrackItem(i) && !skip.has(i.videoId) && (!i.duration || i.duration < 20 * 60));
    if (alt) return toTrack(alt);
  }
  return null;
}
