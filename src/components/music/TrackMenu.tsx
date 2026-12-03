'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft, ChevronRight, Disc3, Heart, ListEnd, ListMusic, ListPlus, Lock, LogIn, MicVocal, Plus, Radio, Share2,
} from 'lucide-react';
import { Menu, type MenuEntry, type MenuPoint } from '@/components/ui/Menu';
import { Artwork, Mosaic } from '@/components/ui/Artwork';
import { toast } from '@/components/ui/Toaster';
import { usePlayerStore } from '@/store/playerStore';
import { useLibraryStore } from '@/store/libraryStore';
import { useUserStore } from '@/store/userStore';
import { useMyPlaylists, MY_PLAYLISTS_KEY } from '@/hooks/useMyPlaylists';
import { api, ApiError } from '@/lib/apiClient';
import { copyLink, startRadio } from '@/lib/playback';
import { artistsOf } from '@/lib/music/client';
import type { Track } from '@/lib/music/types';
import { CreatePlaylistDialog } from './CreatePlaylistDialog';

interface Props {
  at: MenuPoint | null;
  onClose: () => void;
  /** one or more tracks (e.g. a whole album) */
  tracks: Track[];
  /** extra entries, e.g. "Remove from this playlist" */
  extra?: MenuEntry[];
  /** hide navigation entries that point at the current page */
  hideAlbum?: boolean;
  hideArtist?: boolean;
  title?: string;
}

export async function addTracksToPlaylist(playlistId: string, playlistTitle: string, tracks: Track[]) {
  try {
    const r = await api<{ added: number; skipped: number }>(`/api/playlists/${playlistId}/tracks`, { method: 'POST', body: { tracks } });
    toast(
      r.skipped ? `Added ${r.added} to “${playlistTitle}” (${r.skipped} already there)` : `Added to “${playlistTitle}”`,
      'success',
    );
    return true;
  } catch (err) {
    toast(err instanceof ApiError && err.status === 409 ? `Already in “${playlistTitle}”` : (err as Error).message, err instanceof ApiError && err.status === 409 ? 'info' : 'error');
    return false;
  }
}

/** Context menu for one track or a set of tracks. */
export function TrackMenu({ at, onClose, tracks, extra = [], hideAlbum, hideArtist, title }: Props) {
  const router = useRouter();
  const qc = useQueryClient();
  const [view, setView] = useState<'main' | 'playlists'>('main');
  const [creating, setCreating] = useState(false);
  const signedIn = useUserStore((s) => Boolean(s.user));
  const isGuest = usePlayerStore((s) => Boolean(s.sync.sessionId && !s.sync.isHost));
  const { data: playlists, isPending } = useMyPlaylists();
  const single = tracks.length === 1 ? tracks[0] : null;
  const liked = useLibraryStore((s) => (single ? s.liked.some((t) => t.videoId === single.videoId) : false));

  const close = () => {
    setView('main');
    onClose();
  };

  let items: MenuEntry[];
  if (view === 'playlists') {
    items = [
      { label: 'Back', icon: <ChevronLeft size={18} />, onSelect: () => setView('main'), keepOpen: true },
      { kind: 'sep' },
      ...(!signedIn
        ? [{ label: 'Log in to create playlists', icon: <LogIn size={18} />, href: '/login' } satisfies MenuEntry]
        : [
            // keepOpen: the dialog lives in this component, so the menu must not unmount it.
            { label: 'New playlist', icon: <Plus size={18} />, keepOpen: true, onSelect: () => setCreating(true) } satisfies MenuEntry,
            ...(isPending ? [{ kind: 'label', label: 'Loading playlists…' } satisfies MenuEntry] : []),
            ...(playlists?.length ? [{ kind: 'sep' } satisfies MenuEntry] : []),
            ...(playlists ?? []).map(
              (p): MenuEntry => ({
                label: p.title,
                icon: <Mosaic covers={p.covers} seed={p.id} className="" icon={<ListMusic size={12} />} />,
                end: p.isPublic ? undefined : <Lock size={13} />,
                onSelect: async () => {
                  if (await addTracksToPlaylist(p.id, p.title, tracks)) void qc.invalidateQueries({ queryKey: MY_PLAYLISTS_KEY });
                },
              }),
            ),
          ]),
    ];
  } else {
    const artists = single ? artistsOf(single).filter((a) => a.id).slice(0, 3) : [];
    items = [
      {
        label: 'Play next',
        icon: <ListEnd size={18} />,
        disabled: isGuest,
        onSelect: () => {
          usePlayerStore.getState().addToQueueNext(tracks);
          toast(tracks.length > 1 ? `${tracks.length} songs will play next` : 'Will play next', 'success');
        },
      },
      {
        label: 'Add to queue',
        icon: <ListPlus size={18} />,
        disabled: isGuest,
        onSelect: () => {
          usePlayerStore.getState().addToQueue(tracks);
          toast(tracks.length > 1 ? `Added ${tracks.length} songs to queue` : 'Added to queue', 'success');
        },
      },
      ...(single ? [{ label: 'Start radio', icon: <Radio size={18} />, disabled: isGuest, onSelect: () => void startRadio(single, { announce: true }) } satisfies MenuEntry] : []),
      { kind: 'sep' },
      { label: 'Add to playlist', icon: <ListMusic size={18} />, end: <ChevronRight size={16} />, keepOpen: true, onSelect: () => setView('playlists') },
      ...(single
        ? [
            {
              label: liked ? 'Remove from Liked songs' : 'Save to Liked songs',
              icon: <Heart size={18} fill={liked ? 'currentColor' : 'none'} />,
              onSelect: async () => {
                const now = await useLibraryStore.getState().toggleLike(single);
                toast(now ? 'Added to Liked songs' : 'Removed from Liked songs', 'success');
              },
            } satisfies MenuEntry,
          ]
        : []),
      ...(single && (!hideAlbum || !hideArtist) && (single.album?.id || artists.length) ? [{ kind: 'sep' } satisfies MenuEntry] : []),
      ...(single?.album?.id && !hideAlbum ? [{ label: 'Go to album', icon: <Disc3 size={18} />, onSelect: () => router.push(`/album/${single.album!.id}`) } satisfies MenuEntry] : []),
      ...(!hideArtist
        ? artists.map((a): MenuEntry => ({ label: artists.length > 1 ? `Go to ${a.name}` : 'Go to artist', icon: <MicVocal size={18} />, onSelect: () => router.push(`/artist/${a.id}`) }))
        : []),
      ...(single ? [{ label: 'Share', icon: <Share2 size={18} />, onSelect: () => void copyLink(`/song/${single.videoId}`) } satisfies MenuEntry] : []),
      ...(extra.length ? [{ kind: 'sep' } satisfies MenuEntry, ...extra] : []),
    ];
  }

  const header = single && view === 'main' ? (
    <div className="menu-head">
      <Artwork src={single.thumbnailUrl} seed={single.videoId} style={{ width: 40, height: 40, borderRadius: 6 }} />
      <div style={{ minWidth: 0 }}>
        <div className="truncate" style={{ fontWeight: 700, fontSize: '0.88rem' }}>{single.title}</div>
        <div className="truncate subtle small">{single.channelTitle}</div>
      </div>
    </div>
  ) : title && view === 'main' ? <div className="menu-label">{title}</div> : null;

  return (
    <>
      <Menu at={creating ? null : at} onClose={close} items={items} header={header} label="Song options" />
      <CreatePlaylistDialog
        open={creating}
        tracks={tracks}
        initialTitle={single ? '' : title ?? ''}
        onClose={() => {
          setCreating(false);
          close();
        }}
      />
    </>
  );
}
