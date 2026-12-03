'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe2, Heart, History, ListMusic, Lock, Plus, Trash2, Users } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { useHydrated } from '@/hooks/useHydrated';
import { useMyPlaylists } from '@/hooks/useMyPlaylists';
import { useUserStore } from '@/store/userStore';
import { useLibraryStore } from '@/store/libraryStore';
import { Mosaic } from '@/components/ui/Artwork';
import { Empty } from '@/components/ui/Empty';
import { Dialog } from '@/components/ui/Dialog';
import { toast } from '@/components/ui/Toaster';
import { CardsSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { TrackList } from '@/components/music/TrackList';
import { CreatePlaylistDialog } from '@/components/music/CreatePlaylistDialog';
import { playTracks } from '@/lib/playback';
import { VISIBILITY_LABEL, type PlaylistSummary, type Visibility } from '@/lib/users';
import type { Track } from '@/lib/music/types';

type Tab = 'playlists' | 'liked' | 'history';
const VIS_ICON = { PUBLIC: Globe2, FOLLOWERS: Users, PRIVATE: Lock };

export function PlaylistCard({ p }: { p: PlaylistSummary }) {
  return (
    <div className="card">
      <div className="card-art"><Mosaic covers={p.covers} seed={p.id} icon={<ListMusic size={34} />} /></div>
      <div>
        <div className="card-title">{p.title}</div>
        <div className="card-sub" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          {p.isPublic ? <Globe2 size={12} /> : <Lock size={12} />}
          {p.isPublic ? 'Public' : 'Private'} • {p.trackCount} song{p.trackCount === 1 ? '' : 's'}
        </div>
      </div>
      <Link href={`/playlist/${p.id}`} className="card-link" aria-label={p.title} />
    </div>
  );
}

function VisibilityNote({ v, what }: { v: Visibility; what: string }) {
  const Icon = VIS_ICON[v];
  return (
    <Link href="/settings#privacy" className="vis-badge" title={`Change who can see your ${what}`}>
      <Icon size={12} /> Visible to: {VISIBILITY_LABEL[v]}
    </Link>
  );
}

function PlaylistsTab() {
  const user = useUserStore((s) => s.user);
  const liked = useLibraryStore((s) => s.liked);
  const { data, isPending } = useMyPlaylists();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <div className="card-grid">
        <button type="button" className="card" onClick={() => setCreating(true)} disabled={!user} title={user ? 'Create playlist' : 'Log in to create playlists'}>
          <div className="card-art" style={{ display: 'grid', placeItems: 'center', border: '1px dashed var(--line-strong)', background: 'transparent', boxShadow: 'none' }}>
            <Plus size={40} color="var(--text-2)" />
          </div>
          <div><div className="card-title">New playlist</div><div className="card-sub">{user ? 'Public or private' : 'Log in first'}</div></div>
        </button>
        <div className="card">
          <div className="card-art liked-thumb"><Heart size={46} fill="#fff" /></div>
          <div><div className="card-title">Liked songs</div><div className="card-sub">{liked.length} song{liked.length === 1 ? '' : 's'}</div></div>
          <Link href="/liked" className="card-link" aria-label="Liked songs" />
        </div>
        {data?.map((p) => <PlaylistCard key={p.id} p={p} />)}
      </div>
      {user && isPending && <div style={{ marginTop: 24 }}><CardsSkeleton count={4} /></div>}
      {!user && (
        <div className="panel" style={{ marginTop: 28, display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <h3>Your playlists live in your account</h3>
            <p className="small">Log in or sign up to create public and private playlists and access them on every device.</p>
          </div>
          <Link href="/login" className="btn btn-light">Log in</Link>
          <Link href="/signup" className="btn btn-outline">Sign up</Link>
        </div>
      )}
      <CreatePlaylistDialog open={creating} onClose={() => setCreating(false)} navigate />
    </>
  );
}

function LikedTab() {
  const liked = useLibraryStore((s) => s.liked);
  const user = useUserStore((s) => s.user);
  if (!liked.length) {
    return <Empty icon={<Heart size={26} />} title="No liked songs yet">Tap the heart on any song to save it here.</Empty>;
  }
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => playTracks(liked, 0, 'Liked songs')}>Play all</button>
        <Link href="/liked" className="btn btn-outline btn-sm">Open</Link>
        {user && <VisibilityNote v={user.likesVisibility} what="liked songs" />}
      </div>
      <TrackList tracks={liked} source="Liked songs" />
    </>
  );
}

function HistoryTab() {
  const qc = useQueryClient();
  const user = useUserStore((s) => s.user);
  const local = useLibraryStore((s) => s.played);
  const clearLocal = useLibraryStore((s) => s.clearPlayed);
  const [confirm, setConfirm] = useState(false);
  const server = useQuery({
    queryKey: ['history', user?.id],
    queryFn: () => api<{ tracks: (Track & { id: string; playedAt: string })[] }>('/api/me/history?limit=200').then((r) => r.tracks),
    enabled: Boolean(user),
  });
  const tracks: (Track & { playedAt: string })[] = user && server.data ? server.data : local;
  const fmt = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  const clear = async () => {
    setConfirm(false);
    clearLocal();
    if (user) {
      try {
        await api('/api/me/history', { method: 'DELETE' });
        await qc.invalidateQueries({ queryKey: ['history'] });
      } catch (err) {
        toast((err as Error).message, 'error');
        return;
      }
    }
    toast('Listening history cleared', 'success');
  };

  if (user && server.isPending) return <RowsSkeleton />;
  if (!tracks.length) return <Empty icon={<History size={26} />} title="Nothing played yet">Songs you listen to for more than a few seconds show up here.</Empty>;
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        {user && <VisibilityNote v={user.historyVisibility} what="listening history" />}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(true)}><Trash2 size={15} /> Clear history</button>
      </div>
      <TrackList tracks={tracks} source="Recently played" column={{ label: 'Played', render: (t) => fmt((t as Track & { playedAt: string }).playedAt) }} />
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Clear listening history?"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirm(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={clear}>Clear</button>
          </>
        }
      >
        <p>This removes everything you’ve played{user ? ' from your account and this device' : ' on this device'}.</p>
      </Dialog>
    </>
  );
}

export function LibraryView() {
  const sp = useSearchParams();
  const router = useRouter();
  const hydrated = useHydrated();
  const raw = sp.get('tab');
  const tab: Tab = raw === 'liked' || raw === 'history' ? raw : 'playlists';
  const TABS: { id: Tab; label: string }[] = [
    { id: 'playlists', label: 'Playlists' },
    { id: 'liked', label: 'Liked songs' },
    { id: 'history', label: 'History' },
  ];
  return (
    <div className="page">
      <section className="section">
        <h1 style={{ marginBottom: 18 }}>Your library</h1>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="tab" data-active={tab === t.id} onClick={() => router.replace(t.id === 'playlists' ? '/library' : `/library?tab=${t.id}`, { scroll: false })}>
              {t.label}
            </button>
          ))}
        </div>
        {!hydrated ? <CardsSkeleton /> : tab === 'playlists' ? <PlaylistsTab /> : tab === 'liked' ? <LikedTab /> : <HistoryTab />}
      </section>
    </div>
  );
}
