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
import { sendGuestAction } from './syncClient';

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

/** In a listen-together room as a guest (the host's player plays for everyone)? */
function isRoomGuest(): boolean {
  const { sync } = usePlayerStore.getState();
  return Boolean(sync.sessionId && !sync.isHost);
}

/**
 * Guests change what plays only with the host's "control playback" permission — their
 * requests then go to the host's player. Everyone else plays locally.
 */
export function canChangeTrack(): boolean {
  const { sync } = usePlayerStore.getState();
  if (isRoomGuest() && !sync.perms.playback) {
    toast('The host controls what plays in this room', 'info');
    return false;
  }
  return true;
}

export function playTracks(tracks: Track[], index = 0, source: string | null = null) {
  if (!tracks.length || !canChangeTrack()) return;
  if (isRoomGuest()) return void sendGuestAction({ action: 'playList', args: { tracks: tracks.slice(0, 200), index: Math.min(index, 199), source } });
  usePlayerStore.getState().playTrackList(tracks, index, source);
}

export function shuffleTracks(tracks: Track[], source: string | null = null) {
  if (!tracks.length || !canChangeTrack()) return;
  if (isRoomGuest()) return void sendGuestAction({ action: 'playList', args: { tracks: tracks.slice(0, 200), index: 0, source, shuffle: true } });
  usePlayerStore.getState().shufflePlay(tracks, source);
}

export function playSingle(track: Track) {
  if (!canChangeTrack()) return;
  if (isRoomGuest()) return void sendGuestAction({ action: 'playList', args: { tracks: [track], index: 0, source: null } });
  usePlayerStore.getState().setTrack(track);
}

/** Next / previous / seek / play-pause: the room's player for guests allowed to control it. */
export function skipNext() {
  if (!isRoomGuest()) return usePlayerStore.getState().playNext();
  if (canChangeTrack()) void sendGuestAction({ action: 'next' });
}
export function skipPrev() {
  if (!isRoomGuest()) return usePlayerStore.getState().playPrev();
  if (canChangeTrack()) void sendGuestAction({ action: 'prev' });
}
export function seekTo(time: number) {
  if (!isRoomGuest()) return usePlayerStore.getState().seek(time);
  if (canChangeTrack()) void sendGuestAction({ action: 'seek', args: { time } });
}
/** Guests: play / pause the whole room (their own device has "Pause on this device"). */
export function toggleRoomPlayback() {
  if (!isRoomGuest()) return usePlayerStore.getState().togglePlay();
  if (canChangeTrack()) void sendGuestAction({ action: 'toggle' });
}

/** "Play next" / "Add to queue" — for guests, with the host's "edit queue" permission. */
export async function enqueue(tracks: Track[], next: boolean) {
  if (!tracks.length) return;
  const many = tracks.length > 1;
  if (isRoomGuest()) {
    if (!usePlayerStore.getState().sync.perms.queue) {
      toast('The host hasn’t let you edit the queue', 'info');
      return;
    }
    if (await sendGuestAction({ action: 'add', args: { tracks: tracks.slice(0, 200), next } })) {
      toast(next ? (many ? `${tracks.length} songs will play next in the room` : 'Will play next in the room') : many ? `Added ${tracks.length} songs to the room’s queue` : 'Added to the room’s queue', 'success');
    }
    return;
  }
  const s = usePlayerStore.getState();
  if (next) s.addToQueueNext(tracks);
  else s.addToQueue(tracks);
  toast(next ? (many ? `${tracks.length} songs will play next` : 'Will play next') : many ? `Added ${tracks.length} songs to queue` : 'Added to queue', 'success');
}

/** Play one song and keep going with similar songs (YouTube Music behaviour). */
export async function startRadio(track: Track, { announce = false } = {}) {
  if (!canChangeTrack()) return;
  if (isRoomGuest()) return void sendGuestAction({ action: 'radio', args: { track } });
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
