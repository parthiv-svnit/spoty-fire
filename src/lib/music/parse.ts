/**
 * Parsers for YouTube Music's web (InnerTube) responses.
 *
 * The JSON is deeply nested and changes shape from time to time, so every accessor
 * here is defensive: unknown shapes yield `undefined` / empty arrays, never throw.
 * Items are classified by their navigation endpoint (page type / music video type)
 * first and by their subtitle label ("Song", "Album" …) second.
 */
import type { AlbumRef, ArtistRef, MoodCategory, MusicItem, Shelf, Track, TrackItem } from './types';

type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** Safe deep access: dig(o, 'a', 0, 'b'). */
export function dig(o: unknown, ...path: (string | number)[]): unknown {
  let cur: unknown = o;
  for (const key of path) {
    if (typeof key === 'number') {
      if (!Array.isArray(cur)) return undefined;
      cur = cur[key];
    } else {
      if (!isObj(cur)) return undefined;
      cur = cur[key];
    }
  }
  return cur;
}

export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** Depth-first search for the first value under `key` (bounded). */
export function find(o: unknown, key: string, depth = 12): unknown {
  if (depth < 0 || !o || typeof o !== 'object') return undefined;
  if (Array.isArray(o)) {
    for (const v of o) {
      const r = find(v, key, depth - 1);
      if (r !== undefined) return r;
    }
    return undefined;
  }
  if (key in (o as Obj)) return (o as Obj)[key];
  for (const v of Object.values(o as Obj)) {
    const r = find(v, key, depth - 1);
    if (r !== undefined) return r;
  }
  return undefined;
}

// ── Navigation endpoints ─────────────────────────────────────────────────────
export type Nav =
  | { kind: 'watch'; videoId: string; playlistId?: string; videoType?: string }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'browse'; browseId: string; pageType?: string; params?: string };

export function nav(endpoint: unknown): Nav | undefined {
  if (!isObj(endpoint)) return undefined;
  const watch = endpoint.watchEndpoint;
  if (isObj(watch) && str(watch.videoId)) {
    return {
      kind: 'watch',
      videoId: watch.videoId as string,
      playlistId: str(watch.playlistId),
      videoType: str(dig(watch, 'watchEndpointMusicSupportedConfigs', 'watchEndpointMusicConfig', 'musicVideoType')),
    };
  }
  const browse = endpoint.browseEndpoint;
  if (isObj(browse) && str(browse.browseId)) {
    return {
      kind: 'browse',
      browseId: browse.browseId as string,
      pageType: str(dig(browse, 'browseEndpointContextSupportedConfigs', 'browseEndpointContextMusicConfig', 'pageType')),
      params: str(browse.params),
    };
  }
  const wp = endpoint.watchPlaylistEndpoint;
  if (isObj(wp) && str(wp.playlistId)) return { kind: 'playlist', playlistId: wp.playlistId as string };
  return undefined;
}

// ── Text runs ────────────────────────────────────────────────────────────────
export interface Run {
  text: string;
  nav?: Nav;
}

export function runs(textObj: unknown): Run[] {
  const list = arr(dig(textObj, 'runs'));
  if (list.length) {
    return list.filter(isObj).map((r) => ({ text: str(r.text) ?? '', nav: nav(r.navigationEndpoint) }));
  }
  const simple = str(dig(textObj, 'simpleText'));
  return simple ? [{ text: simple }] : [];
}

export const text = (textObj: unknown): string => runs(textObj).map((r) => r.text).join('');

const SEP = /^\s*[•·]\s*$/;

/** Split runs on " • " separators into groups. */
function groups(rs: Run[]): Run[][] {
  const out: Run[][] = [[]];
  for (const r of rs) {
    if (SEP.test(r.text)) out.push([]);
    else out[out.length - 1].push(r);
  }
  return out.filter((g) => g.some((r) => r.text.trim()));
}

const groupText = (g: Run[]) => g.map((r) => r.text).join('').trim();

// ── Thumbnails ───────────────────────────────────────────────────────────────
/** Pick the largest thumbnail and request a crisp size from Google's image CDN. */
export function thumbnail(o: unknown, size = 544): string {
  const list =
    arr(dig(o, 'musicThumbnailRenderer', 'thumbnail', 'thumbnails')).length
      ? arr(dig(o, 'musicThumbnailRenderer', 'thumbnail', 'thumbnails'))
      : arr(dig(o, 'thumbnails')).length
        ? arr(dig(o, 'thumbnails'))
        : arr(find(o, 'thumbnails', 6));
  let best: { url: string; w: number } | null = null;
  for (const t of list) {
    const url = str(dig(t, 'url'));
    const w = Number(dig(t, 'width')) || 0;
    if (url && (!best || w >= best.w)) best = { url, w };
  }
  if (!best) return '';
  return upscale(best.url, size);
}

export function upscale(url: string, size = 544): string {
  let u = url.startsWith('//') ? `https:${url}` : url;
  if (/googleusercontent\.com|ggpht\.com/.test(u)) {
    u = u.replace(/=w\d+-h\d+[^&?#]*$/, `=w${size}-h${size}-l90-rj`).replace(/=s\d+[^&?#]*$/, `=s${size}`);
  }
  return u;
}

// ── Classification helpers ───────────────────────────────────────────────────
const TYPE_LABELS: Record<string, MusicItem['type'] | 'skip'> = {
  song: 'song',
  video: 'video',
  album: 'album',
  single: 'album',
  ep: 'album',
  artist: 'artist',
  playlist: 'playlist',
  episode: 'skip',
  podcast: 'skip',
  profile: 'skip',
  station: 'skip',
};

function typeFromPageType(pageType?: string): MusicItem['type'] | 'skip' | undefined {
  switch (pageType) {
    case 'MUSIC_PAGE_TYPE_ARTIST':
    case 'MUSIC_PAGE_TYPE_LIBRARY_ARTIST':
      return 'artist';
    case 'MUSIC_PAGE_TYPE_ALBUM':
    case 'MUSIC_PAGE_TYPE_AUDIOBOOK':
      return 'album';
    case 'MUSIC_PAGE_TYPE_PLAYLIST':
      return 'playlist';
    case undefined:
      return undefined;
    default:
      return 'skip'; // user channels, podcasts, …
  }
}

function typeFromVideoType(videoType?: string): 'song' | 'video' | 'skip' | undefined {
  if (!videoType) return undefined;
  if (videoType === 'MUSIC_VIDEO_TYPE_ATV') return 'song';
  if (videoType === 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE') return 'skip';
  return 'video';
}

const DURATION_RE = /^(\d+:)?\d{1,2}:\d{2}$/;
export function parseDuration(s?: string): number | undefined {
  if (!s || !DURATION_RE.test(s.trim())) return undefined;
  return s.trim().split(':').reduce((acc, p) => acc * 60 + Number(p), 0);
}

interface SubtitleInfo {
  label?: string;
  artists: ArtistRef[];
  album?: AlbumRef;
  year?: string;
  duration?: number;
  plays?: string;
  other: string[];
}

/** Interpret subtitle runs like "Song • The Weeknd & ROSALÍA • After Hours • 3:20 • 60M plays". */
function parseSubtitle(rs: Run[], { firstGroupIsArtists = false } = {}): SubtitleInfo {
  const info: SubtitleInfo = { artists: [], other: [] };
  const gs = groups(rs);
  gs.forEach((g, i) => {
    const t = groupText(g);
    if (i === 0 && TYPE_LABELS[t.toLowerCase()] !== undefined) {
      info.label = t;
      return;
    }
    const artistRuns = g.filter((r) => r.nav?.kind === 'browse' && typeFromPageType(r.nav.pageType) === 'artist');
    const albumRun = g.find((r) => r.nav?.kind === 'browse' && r.nav.pageType === 'MUSIC_PAGE_TYPE_ALBUM');
    if (albumRun && albumRun.nav?.kind === 'browse') {
      info.album = { name: albumRun.text, id: albumRun.nav.browseId };
    } else if (artistRuns.length) {
      for (const r of artistRuns) {
        if (r.nav?.kind === 'browse') info.artists.push({ name: r.text, id: r.nav.browseId });
      }
      // Artists without links in the same group ("A & B" where only A is linked)
      const linked = new Set(artistRuns.map((r) => r.text));
      for (const r of g) {
        const name = r.text.trim();
        if (name && !linked.has(r.text) && !/^(,|&|and|x|feat\.?|ft\.?)$/i.test(name) && !/^[,&\s]+$/.test(r.text)) {
          info.artists.push({ name });
        }
      }
    } else if (DURATION_RE.test(t)) {
      info.duration = parseDuration(t);
    } else if (/^\d{4}$/.test(t)) {
      info.year = t;
    } else if (/\b(plays|views|play|view)$/i.test(t)) {
      info.plays = t;
    } else if (
      !info.artists.length &&
      (firstGroupIsArtists ? i === 0 : info.label === 'Song' || info.label === 'Video' || info.label === 'Single' || info.label === 'Album' || info.label === 'EP')
    ) {
      // Unlinked artist names (e.g. "Song • Boostereo, Solven & Elle Blue")
      info.artists = t.split(/\s*(?:,|&)\s*/).filter(Boolean).map((name) => ({ name }));
    } else {
      info.other.push(t);
    }
  });
  return info;
}

const artistLine = (artists: ArtistRef[]) => artists.map((a) => a.name).join(', ');

function stripVL(id: string) {
  return id.startsWith('VL') ? id.slice(2) : id;
}

function isExplicit(o: unknown): boolean {
  return JSON.stringify(dig(o, 'badges') ?? dig(o, 'subtitleBadges') ?? '').includes('MUSIC_EXPLICIT_BADGE');
}

// ── Item parsers ─────────────────────────────────────────────────────────────
function makeTrack(
  base: { videoId: string; title: string; thumb: string; sub: SubtitleInfo; explicit: boolean },
  type: 'song' | 'video',
): TrackItem {
  const artists = base.sub.artists;
  return {
    type,
    kind: type,
    videoId: base.videoId,
    title: base.title,
    channelTitle: artistLine(artists) || base.sub.other[0] || '',
    thumbnailUrl: base.thumb || `https://i.ytimg.com/vi/${base.videoId}/hqdefault.jpg`,
    ...(artists.length ? { artists } : {}),
    ...(base.sub.album ? { album: base.sub.album } : {}),
    ...(base.sub.duration ? { duration: base.sub.duration } : {}),
    ...(base.explicit ? { explicit: true } : {}),
    ...(base.sub.plays ? { plays: base.sub.plays } : {}),
  };
}

/** musicResponsiveListItemRenderer → item (songs, videos, albums, artists, playlists). */
export function parseListItem(r: unknown, ctx: { firstGroupIsArtists?: boolean } = {}): MusicItem | null {
  if (!isObj(r)) return null;
  const cols = arr(r.flexColumns).map((c) => dig(c, 'musicResponsiveListItemFlexColumnRenderer', 'text'));
  const titleRuns = runs(cols[0]);
  const title = titleRuns.map((x) => x.text).join('').trim();
  if (!title) return null;

  // Subtitle = all remaining flex columns joined with separators.
  const subRuns: Run[] = [];
  cols.slice(1).forEach((c, i) => {
    const rs = runs(c);
    if (!rs.length) return;
    if (i > 0 && subRuns.length) subRuns.push({ text: ' • ' });
    subRuns.push(...rs);
  });
  const fixed = arr(r.fixedColumns).map((c) => text(dig(c, 'musicResponsiveListItemFixedColumnRenderer', 'text')));
  for (const f of fixed) if (f) subRuns.push({ text: ' • ' }, { text: f });

  const sub = parseSubtitle(subRuns, ctx);
  const thumb = thumbnail(r.thumbnail);
  const explicit = isExplicit(r);

  const playNav = nav(dig(r, 'overlay', 'musicItemThumbnailOverlayRenderer', 'content', 'musicPlayButtonRenderer', 'playNavigationEndpoint'));
  const titleNav = titleRuns.find((x) => x.nav)?.nav;
  const ownNav = nav(r.navigationEndpoint);
  const videoId =
    (titleNav?.kind === 'watch' ? titleNav.videoId : undefined) ??
    (playNav?.kind === 'watch' ? playNav.videoId : undefined) ??
    str(dig(r, 'playlistItemData', 'videoId'));
  const videoType =
    (titleNav?.kind === 'watch' ? titleNav.videoType : undefined) ?? (playNav?.kind === 'watch' ? playNav.videoType : undefined);
  const labelType = sub.label ? TYPE_LABELS[sub.label.toLowerCase()] : undefined;

  if (ownNav?.kind === 'browse') {
    const t = typeFromPageType(ownNav.pageType) ?? labelType;
    if (t === 'artist') {
      return { type: 'artist', id: ownNav.browseId, name: title, thumbnailUrl: thumb, subtitle: sub.other.join(' • ') || undefined };
    }
    if (t === 'album') {
      return {
        type: 'album', id: ownNav.browseId, title, artists: sub.artists, albumType: sub.label ?? 'Album',
        year: sub.year, thumbnailUrl: thumb, ...(explicit ? { explicit } : {}),
      };
    }
    if (t === 'playlist') {
      const subtitle = groups(subRuns).map(groupText).filter((g) => g.toLowerCase() !== 'playlist').join(' • ');
      return { type: 'playlist', id: stripVL(ownNav.browseId), title, subtitle: subtitle || undefined, thumbnailUrl: thumb };
    }
    return null;
  }

  if (videoId) {
    // YouTube tags some playlist songs as podcast episodes; a linked artist means it's music.
    const hasArtist = sub.artists.some((a) => a.id);
    const vt = typeFromVideoType(videoType);
    const t = (vt === 'skip' && hasArtist ? 'song' : vt) ?? (labelType === 'song' || labelType === 'video' ? labelType : 'song');
    if (t === 'skip' || labelType === 'skip') return null;
    return makeTrack({ videoId, title, thumb, sub, explicit }, t);
  }
  return null;
}

/** musicTwoRowItemRenderer → item (carousels: albums, playlists, artists, videos). */
export function parseTwoRowItem(r: unknown): MusicItem | null {
  if (!isObj(r)) return null;
  const titleRuns = runs(r.title);
  const title = titleRuns.map((x) => x.text).join('').trim();
  if (!title) return null;
  const subRuns = runs(r.subtitle);
  const thumb = thumbnail(r.thumbnailRenderer);
  const n = nav(r.navigationEndpoint) ?? titleRuns.find((x) => x.nav)?.nav;
  const explicit = isExplicit(r);
  if (!n) return null;

  if (n.kind === 'watch') {
    const sub = parseSubtitle(subRuns, { firstGroupIsArtists: true });
    const t = typeFromVideoType(n.videoType) ?? 'video';
    if (t === 'skip') return null;
    return makeTrack({ videoId: n.videoId, title, thumb, sub, explicit }, t);
  }
  if (n.kind !== 'browse') return null;
  const t = typeFromPageType(n.pageType);
  if (t === 'artist') {
    return { type: 'artist', id: n.browseId, name: title, thumbnailUrl: thumb, subtitle: text(r.subtitle) || undefined };
  }
  if (t === 'album') {
    const sub = parseSubtitle(subRuns);
    return {
      type: 'album', id: n.browseId, title, artists: sub.artists, albumType: sub.label ?? 'Album',
      year: sub.year, thumbnailUrl: thumb, ...(explicit ? { explicit } : {}),
    };
  }
  if (t === 'playlist') {
    return { type: 'playlist', id: stripVL(n.browseId), title, subtitle: text(r.subtitle) || undefined, thumbnailUrl: thumb };
  }
  return null;
}

/** playlistPanelVideoRenderer (radio / up next) → track. */
export function parsePanelVideo(r: unknown): Track | null {
  const v = isObj(r) && isObj(r.playlistPanelVideoRenderer) ? r.playlistPanelVideoRenderer : r;
  if (!isObj(v)) return null;
  const n = nav(v.navigationEndpoint);
  const videoId = str(v.videoId) ?? (n?.kind === 'watch' ? n.videoId : undefined);
  const title = text(v.title).trim();
  if (!videoId || !title) return null;
  const sub = parseSubtitle(runs(v.longBylineText), { firstGroupIsArtists: true });
  const duration = parseDuration(text(v.lengthText));
  const t = n?.kind === 'watch' ? typeFromVideoType(n.videoType) : undefined;
  if (t === 'skip') return null;
  return toTrack(
    makeTrack(
      { videoId, title, thumb: thumbnail(v.thumbnail), sub: { ...sub, duration: duration ?? sub.duration }, explicit: isExplicit(v) },
      t ?? 'song',
    ),
  );
}

/** Any item renderer wrapper → item. */
export function parseAnyItem(wrapper: unknown, ctx: { firstGroupIsArtists?: boolean } = {}): MusicItem | null {
  if (!isObj(wrapper)) return null;
  if (wrapper.musicResponsiveListItemRenderer) return parseListItem(wrapper.musicResponsiveListItemRenderer, ctx);
  if (wrapper.musicTwoRowItemRenderer) return parseTwoRowItem(wrapper.musicTwoRowItemRenderer);
  if (wrapper.playlistPanelVideoRenderer) {
    const t = parsePanelVideo(wrapper);
    return t ? { ...t, type: t.kind ?? 'song' } : null;
  }
  return null;
}

/** Item → plain Track (drops the `type` tag). */
export function toTrack(item: Track): Track {
  const track: Track = {
    videoId: item.videoId,
    title: item.title,
    channelTitle: item.channelTitle,
    thumbnailUrl: item.thumbnailUrl,
  };
  if (item.artists?.length) track.artists = item.artists;
  if (item.album) track.album = item.album;
  if (item.duration) track.duration = item.duration;
  if (item.explicit) track.explicit = true;
  if (item.kind) track.kind = item.kind;
  if (item.plays) track.plays = item.plays;
  return track;
}

export const isTrackItem = (i: MusicItem | null | undefined): i is TrackItem => !!i && (i.type === 'song' || i.type === 'video');

// ── Shelves ──────────────────────────────────────────────────────────────────
function moreHref(n: Nav | undefined): string | undefined {
  if (n?.kind !== 'browse') return undefined;
  if (n.pageType === 'MUSIC_PAGE_TYPE_PLAYLIST' || n.browseId.startsWith('VL')) return `/mix/${stripVL(n.browseId)}`;
  if (n.pageType === 'MUSIC_PAGE_TYPE_ARTIST') return `/artist/${n.browseId}`;
  return undefined;
}

/** musicCarouselShelfRenderer / musicShelfRenderer → Shelf (null if empty or unsupported). */
export function parseShelf(section: unknown): Shelf | null {
  if (!isObj(section)) return null;
  const carousel = section.musicCarouselShelfRenderer;
  if (isObj(carousel)) {
    const header = dig(carousel, 'header', 'musicCarouselShelfBasicHeaderRenderer');
    const titleRuns = runs(dig(header, 'title'));
    const title = titleRuns.map((r) => r.text).join('').trim();
    const items = arr(carousel.contents)
      .map((c) => parseAnyItem(c, { firstGroupIsArtists: true }))
      .filter((x): x is MusicItem => x !== null);
    if (!title || !items.length) return null;
    return {
      title,
      strapline: text(dig(header, 'strapline')) || undefined,
      items,
      moreHref: moreHref(titleRuns.find((r) => r.nav)?.nav ?? nav(dig(header, 'moreContentButton', 'buttonRenderer', 'navigationEndpoint'))),
    };
  }
  const shelf = section.musicShelfRenderer;
  if (isObj(shelf)) {
    const title = text(shelf.title).trim();
    const items = arr(shelf.contents)
      .map((c) => parseAnyItem(c))
      .filter((x): x is MusicItem => x !== null);
    if (!items.length) return null;
    return { title, items, moreHref: moreHref(nav(shelf.bottomEndpoint) ?? runs(shelf.title).find((r) => r.nav)?.nav) };
  }
  return null;
}

export function sectionContents(root: unknown): unknown[] {
  return arr(
    dig(root, 'contents', 'singleColumnBrowseResultsRenderer', 'tabs', 0, 'tabRenderer', 'content', 'sectionListRenderer', 'contents'),
  );
}

export function parseMoodButtons(items: unknown[]): MoodCategory[] {
  const out: MoodCategory[] = [];
  for (const it of items) {
    const b = dig(it, 'musicNavigationButtonRenderer');
    if (!isObj(b)) continue;
    const title = text(b.buttonText).trim();
    const n = nav(dig(b, 'clickCommand'));
    const colorNum = Number(dig(b, 'solid', 'leftStripeColor'));
    if (!title || n?.kind !== 'browse' || !n.params) continue;
    const rgb = Number.isFinite(colorNum) ? (colorNum >>> 0) & 0xffffff : 0x777777;
    out.push({ title, params: n.params, color: `#${rgb.toString(16).padStart(6, '0')}` });
  }
  return out;
}
