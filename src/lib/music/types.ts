/**
 * Domain types for the music catalogue (search, albums, artists, playlists, radio).
 * `Track` is the playable unit shared by the player, the queue, playlists and sync.
 */
export interface ArtistRef {
  name: string;
  /** YouTube Music browse id (channel id, `UC…`) when known */
  id?: string;
}

export interface AlbumRef {
  name: string;
  /** YouTube Music browse id (`MPREb_…`) when known */
  id?: string;
}

export interface Track {
  videoId: string;
  title: string;
  /** Display string for the artist(s) — always present (kept for older data / sync peers). */
  channelTitle: string;
  thumbnailUrl: string;
  artists?: ArtistRef[];
  album?: AlbumRef;
  /** seconds */
  duration?: number;
  explicit?: boolean;
  /** 'song' = audio track, 'video' = music video / upload */
  kind?: 'song' | 'video';
}

export type TrackItem = Track & { type: 'song' | 'video'; plays?: string };

export interface AlbumItem {
  type: 'album';
  id: string;
  title: string;
  artists: ArtistRef[];
  /** Album / Single / EP */
  albumType?: string;
  year?: string;
  thumbnailUrl: string;
  explicit?: boolean;
}

export interface ArtistItem {
  type: 'artist';
  id: string;
  name: string;
  thumbnailUrl: string;
  /** e.g. "6.6M subscribers" / "250M monthly audience" */
  subtitle?: string;
}

export interface PlaylistItem {
  type: 'playlist';
  /** playlist id without the `VL` browse prefix */
  id: string;
  title: string;
  /** e.g. "YouTube Music • 98 songs" */
  subtitle?: string;
  thumbnailUrl: string;
}

export type MusicItem = TrackItem | AlbumItem | ArtistItem | PlaylistItem;

export interface Shelf {
  title: string;
  /** optional subtitle / strapline above the title */
  strapline?: string;
  items: MusicItem[];
  /** route of a "see all" page in our app */
  moreHref?: string;
}

export interface MoodCategory {
  title: string;
  /** browse params (opaque) */
  params: string;
  color: string;
}

export const SEARCH_FILTERS = ['all', 'songs', 'videos', 'albums', 'artists', 'playlists'] as const;
export type SearchFilter = (typeof SEARCH_FILTERS)[number];

export interface SearchAllResult {
  top: MusicItem | null;
  songs: TrackItem[];
  videos: TrackItem[];
  albums: AlbumItem[];
  artists: ArtistItem[];
  playlists: PlaylistItem[];
}

export interface SearchResponse {
  query: string;
  filter: SearchFilter;
  source: 'ytmusic' | 'youtube' | 'fallback';
  notice?: string;
  /** filter = all */
  all?: SearchAllResult;
  /** any other filter */
  items?: MusicItem[];
  continuation?: string | null;
  /** "Did you mean" correction, when YouTube Music offers one */
  correctedQuery?: string;
}

export interface SuggestResponse {
  queries: string[];
  items: MusicItem[];
}

export interface AlbumPage {
  id: string;
  title: string;
  albumType: string;
  year?: string;
  artists: ArtistRef[];
  thumbnailUrl: string;
  description?: string;
  /** "12 songs • 43 minutes" */
  stats?: string;
  /** audio playlist id (`OLAK5uy_…`) */
  playlistId?: string;
  tracks: Track[];
  shelves: Shelf[];
}

export interface ArtistPage {
  id: string;
  name: string;
  thumbnailUrl: string;
  description?: string;
  subscribers?: string;
  /** playlist id of the artist's full song list, when available */
  songsPlaylistId?: string;
  /** artist radio playlist id */
  radioPlaylistId?: string;
  topSongs: Track[];
  shelves: Shelf[];
}

export interface PlaylistPage {
  id: string;
  title: string;
  author?: string;
  description?: string;
  thumbnailUrl: string;
  stats?: string;
  tracks: Track[];
}

export interface HomeFeed {
  shelves: Shelf[];
  moods: MoodCategory[];
}

export interface LyricsResult {
  lyrics: string | null;
  source?: string;
}
