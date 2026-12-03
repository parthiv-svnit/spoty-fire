'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Globe2, ListMusic, Lock, Pencil, Plus, Share2, Trash2 } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { useTint } from '@/hooks/useTint';
import { useUserStore } from '@/store/userStore';
import { MY_PLAYLISTS_KEY } from '@/hooks/useMyPlaylists';
import { Mosaic } from '@/components/ui/Artwork';
import { Avatar } from '@/components/ui/Avatar';
import { Dialog } from '@/components/ui/Dialog';
import { Empty } from '@/components/ui/Empty';
import { toast } from '@/components/ui/Toaster';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { ActionsBar, Hero } from '@/components/music/Hero';
import { TrackList } from '@/components/music/TrackList';
import { VisibilityChoice } from '@/components/music/CreatePlaylistDialog';
import { copyLink, playTracks, shuffleTracks } from '@/lib/playback';
import { totalDuration } from '@/lib/music/client';
import type { Track } from '@/lib/music/types';
import type { PlaylistSummary } from '@/lib/users';

interface PlaylistDetail {
  id: string;
  title: string;
  description: string | null;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
  owner: { id: string; username: string; displayName: string; avatarUrl: string | null };
  tracks: (Track & { addedAt: string })[];
  isOwner: boolean;
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function EditDialog({ pl, open, onClose }: { pl: PlaylistDetail; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(pl.title);
  const [description, setDescription] = useState(pl.description ?? '');
  const [isPublic, setIsPublic] = useState(pl.isPublic);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await api(`/api/playlists/${pl.id}`, { method: 'PATCH', body: { title: title.trim(), description: description.trim(), isPublic } });
      await Promise.all([qc.invalidateQueries({ queryKey: ['playlist', pl.id] }), qc.invalidateQueries({ queryKey: MY_PLAYLISTS_KEY })]);
      toast('Playlist updated', 'success');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Edit details"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || !title.trim()}>{busy ? <span className="spinner" /> : 'Save'}</button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">Title <span className="counter">{title.length}/100</span></span>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value.slice(0, 100))} />
      </label>
      <label className="field">
        <span className="field-label">Description <span className="counter">{description.length}/300</span></span>
        <textarea className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value.slice(0, 300))} placeholder="Add an optional description" />
      </label>
      <div className="field">
        <span className="field-label">Visibility</span>
        <VisibilityChoice isPublic={isPublic} onChange={setIsPublic} />
      </div>
      {error && <p className="hint err">{error}</p>}
    </Dialog>
  );
}

export function PlaylistView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const user = useUserStore((s) => s.user);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { data: pl, isPending, isError, error } = useQuery({
    queryKey: ['playlist', id, user?.id ?? null],
    queryFn: () => api<PlaylistDetail>(`/api/playlists/${encodeURIComponent(id)}`),
  });
  const tint = useTint(pl?.tracks[0]?.thumbnailUrl);

  if (isPending) return <><HeroSkeleton /><div className="page"><RowsSkeleton /></div></>;
  if (isError || !pl) {
    return (
      <div className="page">
        <Empty icon={<ListMusic size={26} />} title="Playlist not found">
          {(error as Error | null)?.message?.includes('Database') ? (error as Error).message : 'It may be private, or it was deleted.'}
        </Empty>
      </div>
    );
  }

  const source = `Playlist · ${pl.title}`;
  const tracks = pl.tracks;
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['playlist', id] }), qc.invalidateQueries({ queryKey: MY_PLAYLISTS_KEY })]);

  const remove = async (t: Track) => {
    try {
      await api(`/api/playlists/${pl.id}/tracks?trackId=${encodeURIComponent(t.videoId)}`, { method: 'DELETE' });
      await refresh();
      toast(`Removed from “${pl.title}”`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  const move = async (from: number, to: number) => {
    if (to < 0 || to >= tracks.length) return;
    const ids = tracks.map((t) => t.videoId);
    const [m] = ids.splice(from, 1);
    ids.splice(to, 0, m);
    qc.setQueryData<PlaylistDetail>(['playlist', id, user?.id ?? null], (old) =>
      old ? { ...old, tracks: ids.map((vid) => old.tracks.find((t) => t.videoId === vid)!) } : old,
    );
    try {
      await api(`/api/playlists/${pl.id}/tracks`, { method: 'PATCH', body: { trackIds: ids } });
    } catch (err) {
      toast((err as Error).message, 'error');
      await refresh();
    }
  };
  const destroy = async () => {
    try {
      await api(`/api/playlists/${pl.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: MY_PLAYLISTS_KEY });
      toast(`Deleted “${pl.title}”`, 'success');
      router.push('/library');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  const saveCopy = async () => {
    if (!user) return router.push('/login');
    try {
      const created = await api<PlaylistSummary>('/api/playlists', { method: 'POST', body: { title: pl.title, description: pl.description ?? undefined, isPublic: false, tracks } });
      await qc.invalidateQueries({ queryKey: MY_PLAYLISTS_KEY });
      toast('Saved a private copy to your library', 'success', { label: 'Open', onClick: () => router.push(`/playlist/${created.id}`) });
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  const duration = totalDuration(tracks);

  return (
    <div>
      <Hero
        tint={tint}
        art={<Mosaic covers={tracks.slice(0, 4).map((t) => t.thumbnailUrl)} seed={pl.id} className="hero-art" icon={<ListMusic size={44} />} />}
        kind={<>{pl.isPublic ? <Globe2 size={14} /> : <Lock size={14} />} {pl.isPublic ? 'Public playlist' : 'Private playlist'}</>}
        title={pl.title}
        description={pl.description}
        meta={
          <>
            <Avatar user={pl.owner} size={24} />
            <Link href={`/profile/${pl.owner.username}`}>{pl.owner.displayName || pl.owner.username}</Link>
            <span className="dot">{tracks.length} song{tracks.length === 1 ? '' : 's'}{duration ? `, ${duration}` : ''}</span>
          </>
        }
      />
      <ActionsBar
        tracks={tracks}
        source={source}
        onPlay={() => playTracks(tracks, 0, source)}
        onShuffle={() => shuffleTracks(tracks, source)}
        menuTitle={pl.title}
        menuExtra={[
          { label: 'Share playlist', icon: <Share2 size={18} />, onSelect: () => void copyLink(`/playlist/${pl.id}`), disabled: !pl.isPublic },
          ...(pl.isOwner
            ? [
                { label: 'Edit details', icon: <Pencil size={18} />, onSelect: () => setEditing(true) },
                { label: 'Delete playlist', icon: <Trash2 size={18} />, danger: true, onSelect: () => setDeleting(true) },
              ]
            : []),
        ]}
        extra={
          pl.isOwner ? (
            <button type="button" className="btn btn-outline" onClick={() => setEditing(true)}><Pencil size={15} /> Edit</button>
          ) : (
            <button type="button" className="btn btn-outline" onClick={saveCopy} disabled={!tracks.length}><Plus size={16} /> Save to library</button>
          )
        }
      />
      <div className="page" style={{ paddingTop: 0 }}>
        {tracks.length ? (
          <TrackList
            tracks={tracks}
            source={source}
            showHeader
            column={{ label: 'Date added', render: (t) => fmtDate((t as Track & { addedAt: string }).addedAt) }}
            menuExtra={
              pl.isOwner
                ? (t, i) => [
                    ...(i > 0 ? [{ label: 'Move up', icon: <ArrowUp size={18} />, onSelect: () => void move(i, i - 1) }] : []),
                    ...(i < tracks.length - 1 ? [{ label: 'Move down', icon: <ArrowDown size={18} />, onSelect: () => void move(i, i + 1) }] : []),
                    { label: 'Remove from this playlist', icon: <Trash2 size={18} />, danger: true, onSelect: () => void remove(t) },
                  ]
                : undefined
            }
          />
        ) : (
          <Empty icon={<ListMusic size={26} />} title={pl.isOwner ? 'Let’s find something for your playlist' : 'This playlist is empty'}>
            {pl.isOwner ? 'Search for songs and use “Add to playlist” from the ⋯ menu.' : undefined}
          </Empty>
        )}
      </div>
      {pl.isOwner && editing && <EditDialog pl={pl} open={editing} onClose={() => setEditing(false)} />}
      <Dialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete playlist?"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDeleting(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={destroy}>Delete</button>
          </>
        }
      >
        <p>This will permanently delete <b style={{ color: 'var(--text)' }}>{pl.title}</b>. This can’t be undone.</p>
      </Dialog>
    </div>
  );
}
