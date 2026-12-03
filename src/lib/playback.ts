/**
 * Playback actions used across the UI (cards, menus, search). Data comes from the
 * shared query cache, so pages and play buttons never fetch the same album twice.
 */
import { api } from './apiClient';
import { getQueryClient } from './queryClient';
import type { AlbumPage, ArtistPage, MusicItem, PlaylistPage, Track } from './music/types';
import { toTrackFromItem } from './music/client';
import { usePlayerStore } from '@/store/playerStore';
import { toast } from '@/components/ui/Toaster';

export const albumQuery = (id: string) => ({
  queryKey: ['album', id],
  queryFn: () => api<AlbumPage>(`/api/music/album/${encodeURIComponent(id)}`),
  staleTime: 30 * 60_000,
});
export const artistQuery = (id: string) => ({
  queryKey: ['artist', id],
  queryFn: () => api<ArtistPage>(`/api/music/artist/${encodeURIComponent(id)}`),
  staleTime: 30 * 60_000,
});
export const mixQuery = (id: string) => ({
  queryKey: ['mix', id],
  queryFn: () => api<PlaylistPage>(`/api/music/playlist/${encodeURIComponent(id)}`),
  staleTime: 15 * 60_000,
});
export const radioQuery = (opts: { videoId?: string; playlistId?: string }) => ({
  queryKey: ['radio', opts.videoId ?? '', opts.playlistId ?? ''],
  queryFn: () =>
    api<{ tracks: Track[] }>(
      `/api/music/radio?${opts.videoId ? `videoId=${encodeURIComponent(opts.videoId)}` : `playlistId=${encodeURIComponent(opts.playlistId!)}`}`,
    ).then((r) => r.tracks),
  staleTime: 10 * 60_000,
});

/** Guests in a party room follow the host and can't change what's playing. */
export function canChangeTrack(): boolean {
  const { sync } = usePlayerStore.getState();
  if (sync.sessionId && !sync.isHost) {
    toast('The host controls what plays in this room', 'info');
    return false;
  }
  return true;
}

export function playTracks(tracks: Track[], index = 0, source: string | null = null) {
  if (!tracks.length || !canChangeTrack()) return;
  usePlayerStore.getState().playTrackList(tracks, index, source);
}

export function shuffleTracks(tracks: Track[], source: string | null = null) {
  if (!tracks.length || !canChangeTrack()) return;
  usePlayerStore.getState().shufflePlay(tracks, source);
}

export function playSingle(track: Track) {
  if (!canChangeTrack()) return;
  usePlayerStore.getState().setTrack(track);
}

/** Play one song and keep going with similar songs (YouTube Music behaviour). */
export async function startRadio(track: Track, { announce = false } = {}) {
  if (!canChangeTrack()) return;
  const s = usePlayerStore.getState();
  s.playTrackList([track], 0, `${track.title} radio`);
  try {
    const tracks = await getQueryClient().fetchQuery(radioQuery({ videoId: track.videoId }));
    if (usePlayerStore.getState().currentTrack?.videoId !== track.videoId) return;
    usePlayerStore.getState().setAutoQueue(tracks.filter((t) => t.videoId !== track.videoId));
    if (announce) toast(`Started radio from “${track.title}”`, 'success');
  } catch {
    if (announce) toast('Couldn’t load similar songs right now', 'error');
  }
}

async function guard<T>(p: Promise<T>, what: string): Promise<T | null> {
  try {
    return await p;
  } catch {
    toast(`Couldn’t load this ${what}. Please try again.`, 'error');
    return null;
  }
}

/** Play (or shuffle) any catalogue item: song, album, playlist, artist. */
export async function playItem(item: MusicItem, { shuffle = false } = {}) {
  if (!canChangeTrack()) return;
  const run = shuffle ? shuffleTracks : (t: Track[], s: string | null) => playTracks(t, 0, s);
  switch (item.type) {
    case 'song':
    case 'video':
      await startRadio(toTrackFromItem(item));
      return;
    case 'album': {
      const album = await guard(getQueryClient().fetchQuery(albumQuery(item.id)), 'album');
      if (album?.tracks.length) run(album.tracks, `${album.albumType} · ${album.title}`);
      return;
    }
    case 'playlist': {
      const pl = await guard(getQueryClient().fetchQuery(mixQuery(item.id)), 'playlist');
      if (pl?.tracks.length) run(pl.tracks, `Playlist · ${pl.title}`);
      else if (pl) toast('This playlist is empty', 'info');
      return;
    }
    case 'artist': {
      const artist = await guard(getQueryClient().fetchQuery(artistQuery(item.id)), 'artist');
      if (!artist) return;
      if (artist.radioPlaylistId && !shuffle) {
        const tracks = await guard(getQueryClient().fetchQuery(radioQuery({ playlistId: artist.radioPlaylistId })), 'artist radio');
        if (tracks?.length) {
          playTracks(tracks, 0, `${artist.name} radio`);
          return;
        }
      }
      if (artist.topSongs.length) run(artist.topSongs, `Artist · ${artist.name}`);
      return;
    }
  }
}

/** Shareable link for an item / track. */
export function shareUrl(path: string) {
  return `${window.location.origin}${path}`;
}

export async function copyLink(path: string) {
  try {
    await navigator.clipboard.writeText(shareUrl(path));
    toast('Link copied to clipboard', 'success');
  } catch {
    toast('Couldn’t copy the link', 'error');
  }
}
