/** Client-safe helpers for catalogue items (no server imports). */
import type { ArtistRef, MusicItem, Track, TrackItem } from './types';

export function toTrackFromItem(item: TrackItem | Track): Track {
  const t: Track = { videoId: item.videoId, title: item.title, channelTitle: item.channelTitle, thumbnailUrl: item.thumbnailUrl };
  if (item.artists?.length) t.artists = item.artists;
  if (item.album) t.album = item.album;
  if (item.duration) t.duration = item.duration;
  if (item.explicit) t.explicit = true;
  if (item.kind) t.kind = item.kind;
  if (item.plays) t.plays = item.plays;
  return t;
}

export const isTrackLike = (i: MusicItem): i is TrackItem => i.type === 'song' || i.type === 'video';

export function itemHref(item: MusicItem): string | null {
  switch (item.type) {
    case 'album':
      return `/album/${item.id}`;
    case 'artist':
      return `/artist/${item.id}`;
    case 'playlist':
      return `/mix/${item.id}`;
    default:
      return item.album?.id ? `/album/${item.album.id}` : null;
  }
}

export function itemTitle(item: MusicItem): string {
  return item.type === 'artist' ? item.name : item.title;
}

export function itemKey(item: MusicItem): string {
  return 'videoId' in item ? `t:${item.videoId}` : `${item.type}:${item.id}`;
}

export function artistsOf(t: Track): ArtistRef[] {
  if (t.artists?.length) return t.artists;
  return t.channelTitle ? [{ name: t.channelTitle }] : [];
}

/** "Song • Artist • 3:20" style subtitle for a catalogue item. */
export function itemSubtitle(item: MusicItem): string {
  switch (item.type) {
    case 'song':
      return [item.channelTitle, item.album?.name].filter(Boolean).join(' • ');
    case 'video':
      return [item.channelTitle, item.plays].filter(Boolean).join(' • ');
    case 'album':
      return [item.albumType, item.artists.map((a) => a.name).join(', '), item.year].filter(Boolean).join(' • ');
    case 'artist':
      return item.subtitle ?? 'Artist';
    case 'playlist':
      return item.subtitle ?? 'Playlist';
  }
}

export function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const s = Math.floor(sec % 60);
  const m = Math.floor(sec / 60) % 60;
  const h = Math.floor(sec / 3600);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function totalDuration(tracks: Track[]): string {
  const total = tracks.reduce((a, t) => a + (t.duration ?? 0), 0);
  if (!total) return '';
  const h = Math.floor(total / 3600);
  const m = Math.round((total % 3600) / 60);
  return h ? `${h} hr ${m} min` : `${m} min`;
}
