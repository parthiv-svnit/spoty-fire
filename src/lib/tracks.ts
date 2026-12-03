/**
 * Shared track type + built-in fallback catalogue.
 *
 * FALLBACK_TRACKS is served whenever the YouTube Data API is unavailable (no key,
 * quota exceeded, network error). Every videoId below was verified to exist and to
 * match its title/artist.
 */
import type { Track } from './music/types';

export type { Track };

export type Genre = 'hits' | 'lofi' | 'pop' | 'indie';

export const thumb = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

const t = (videoId: string, title: string, channelTitle: string, genres: Genre[]) => ({
  videoId,
  title,
  channelTitle,
  thumbnailUrl: thumb(videoId),
  genres,
});

const CATALOGUE = [
  t('4NRXx6U8ABQ', 'Blinding Lights', 'The Weeknd', ['hits', 'pop']),
  t('JGwWNGJdvx8', 'Shape of You', 'Ed Sheeran', ['hits', 'pop']),
  t('kTJczUoc26U', 'STAY', 'The Kid LAROI & Justin Bieber', ['hits', 'pop']),
  t('H5v3kku4y6Q', 'As It Was', 'Harry Styles', ['hits', 'pop']),
  t('TUVcZfQe-Kw', 'Levitating (feat. DaBaby)', 'Dua Lipa', ['hits', 'pop']),
  t('Pkh8UtuejGw', 'Señorita', 'Shawn Mendes & Camila Cabello', ['hits', 'pop']),
  t('hT_nvWreIhg', 'Counting Stars', 'OneRepublic', ['hits', 'pop']),
  t('U3ASj1L6_sY', 'Easy On Me', 'Adele', ['hits', 'pop']),
  t('OPf0YbXqDm0', 'Uptown Funk (feat. Bruno Mars)', 'Mark Ronson', ['hits', 'pop']),
  t('gdZLi9oWNZg', 'Dynamite', 'BTS', ['hits', 'pop']),
  t('RlPNh_PBZb4', 'vampire', 'Olivia Rodrigo', ['hits', 'pop']),
  t('7wtfhZwyrcc', 'Believer', 'Imagine Dragons', ['hits']),
  t('nfWlot6h_JM', 'Shake It Off', 'Taylor Swift', ['pop']),
  t('CevxZvSJLk8', 'Roar', 'Katy Perry', ['pop']),
  t('fRh_vgS2dFE', 'Sorry', 'Justin Bieber', ['pop']),
  t('SlPhMPnQ58k', 'Memories', 'Maroon 5', ['pop']),
  t('2Vv-BfVoq4g', 'Perfect', 'Ed Sheeran', ['pop']),
  t('YQHsXMglC9A', 'Hello', 'Adele', ['pop']),
  t('0yW7w8F2TVA', "Say You Won't Let Go", 'James Arthur', ['pop']),
  t('60ItHLz5WEA', 'Faded', 'Alan Walker', ['hits']),
  t('h--P8HzYZ74', 'Stay (Lyric Video)', 'Zedd & Alessia Cara', ['pop']),
  t('mRD0-GxqHVo', 'Heat Waves', 'Glass Animals', ['indie', 'hits']),
  t('bpOSxM0rNPM', 'Do I Wanna Know?', 'Arctic Monkeys', ['indie']),
  t('sBzrzS1Ag_g', 'The Less I Know The Better', 'Tame Impala', ['indie']),
  t('sElE_BfQ67s', 'Apocalypse', 'Cigarettes After Sex', ['indie']),
  t('lTRiuFIWV54', '1 A.M Study Session [lofi hip hop]', 'Lofi Girl', ['lofi']),
  t('n61ULEU7CO0', 'Best of lofi hip hop 2021', 'Lofi Girl', ['lofi']),
  t('HGl75kurxok', 'Piano Ghibli Collection', 'Vangakuz', ['lofi']),
];

type CatalogueEntry = (typeof CATALOGUE)[number];
const toTrack = (c: CatalogueEntry): Track => ({
  videoId: c.videoId,
  title: c.title,
  channelTitle: c.channelTitle,
  thumbnailUrl: c.thumbnailUrl,
});

export const FALLBACK_TRACKS: Track[] = CATALOGUE.map(toTrack);

export interface Category {
  label: string;
  query: string;
  genre: Genre;
}

export const CATEGORIES: Category[] = [
  { label: 'Top Hits', query: 'top hits', genre: 'hits' },
  { label: 'Chill Lofi', query: 'chill lofi beats', genre: 'lofi' },
  { label: 'Pop Anthems', query: 'pop anthems', genre: 'pop' },
  { label: 'Indie Vibes', query: 'indie vibes', genre: 'indie' },
];

const GENRE_KEYWORDS: Record<Genre, string[]> = {
  hits: ['hit', 'top', 'trending', 'chart', 'popular'],
  lofi: ['lofi', 'lo-fi', 'chill', 'study', 'relax', 'sleep', 'piano'],
  pop: ['pop', 'anthem', 'dance'],
  indie: ['indie', 'alternative', 'alt', 'rock'],
};

/**
 * Offline search over the built-in catalogue: matches title/artist first, then
 * genre keywords, and finally returns the whole catalogue so results are never empty.
 */
export function searchFallback(query: string, limit = 24): Track[] {
  const q = query.trim().toLowerCase();

  if (q) {
    const terms = q.split(/\s+/).filter(Boolean);
    const direct = CATALOGUE.filter((c) => {
      const hay = `${c.title} ${c.channelTitle}`.toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
    if (direct.length) return direct.slice(0, limit).map(toTrack);

    const genres = (Object.keys(GENRE_KEYWORDS) as Genre[]).filter((g) =>
      GENRE_KEYWORDS[g].some((kw) => q.includes(kw)),
    );
    if (genres.length) {
      const byGenre = CATALOGUE.filter((c) => c.genres.some((g) => genres.includes(g)));
      if (byGenre.length) return byGenre.slice(0, limit).map(toTrack);
    }
  }
  return FALLBACK_TRACKS.slice(0, limit);
}

const VIDEO_ID_RE = /^[\w-]{6,20}$/;

export function isTrack(value: unknown): value is Track {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.videoId === 'string' &&
    VIDEO_ID_RE.test(v.videoId) &&
    typeof v.title === 'string' &&
    typeof v.channelTitle === 'string' &&
    typeof v.thumbnailUrl === 'string'
  );
}

const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);

/** Validate + normalise an untrusted track (API bodies, socket payloads). Returns null if invalid. */
export function sanitizeTrack(value: unknown): Track | null {
  if (!isTrack(value)) return null;
  const v = value as unknown as Record<string, unknown>;
  const track: Track = {
    videoId: value.videoId,
    title: value.title.slice(0, 300),
    channelTitle: value.channelTitle.slice(0, 200),
    thumbnailUrl: /^https:\/\//.test(value.thumbnailUrl) ? value.thumbnailUrl.slice(0, 600) : '',
  };
  if (Array.isArray(v.artists)) {
    const artists = v.artists
      .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object' && typeof (a as Record<string, unknown>).name === 'string')
      .slice(0, 10)
      .map((a) => ({ name: clip(a.name, 120)!, ...(typeof a.id === 'string' ? { id: clip(a.id, 64) } : {}) }));
    if (artists.length) track.artists = artists;
  }
  if (v.album && typeof v.album === 'object' && typeof (v.album as Record<string, unknown>).name === 'string') {
    const a = v.album as Record<string, unknown>;
    track.album = { name: clip(a.name, 200)!, ...(typeof a.id === 'string' ? { id: clip(a.id, 64) } : {}) };
  }
  if (typeof v.duration === 'number' && Number.isFinite(v.duration) && v.duration > 0) track.duration = Math.min(Math.round(v.duration), 86400);
  if (v.explicit === true) track.explicit = true;
  if (v.kind === 'song' || v.kind === 'video') track.kind = v.kind;
  return track;
}
