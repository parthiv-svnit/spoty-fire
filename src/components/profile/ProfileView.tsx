'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Globe2, Heart, History, Link2, ListMusic, Lock, MapPin, Settings, Share2, UserCheck, UserPlus, Users } from 'lucide-react';
import { api, ApiError } from '@/lib/apiClient';
import { useTint } from '@/hooks/useTint';
import { useUserStore } from '@/store/userStore';
import { Avatar } from '@/components/ui/Avatar';
import { Dialog } from '@/components/ui/Dialog';
import { Empty } from '@/components/ui/Empty';
import { toast } from '@/components/ui/Toaster';
import { PageSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { TrackList } from '@/components/music/TrackList';
import { PlaylistCard } from '@/components/views/LibraryView';
import { copyLink, playTracks } from '@/lib/playback';
import { VISIBILITY_LABEL, type ProfileResponse, type PublicUser, type Visibility } from '@/lib/users';
import type { Track } from '@/lib/music/types';

type Tab = 'playlists' | 'likes' | 'history';
const VIS_ICON = { PUBLIC: Globe2, FOLLOWERS: Users, PRIVATE: Lock };

function Locked({ visibility, what, name }: { visibility: Visibility; what: string; name: string }) {
  return (
    <div className="lock-card fade-in">
      <div className="lock-icon"><Lock size={22} /></div>
      <h3 style={{ color: 'var(--text)' }}>{visibility === 'FOLLOWERS' ? `Follow ${name} to see their ${what}` : `${name}’s ${what} ${what.endsWith('s') ? 'are' : 'is'} private`}</h3>
      <p className="small">{visibility === 'FOLLOWERS' ? 'Only followers can see this.' : 'Only they can see this.'}</p>
    </div>
  );
}

function FullList({ userId, kind, preview, source }: { userId: string; kind: 'likes' | 'history'; preview: Track[]; source: string }) {
  const [all, setAll] = useState(false);
  const q = useQuery({
    queryKey: ['profile', kind, userId],
    queryFn: () => api<{ tracks: (Track & { playedAt?: string; likedAt?: string })[] }>(`/api/users/${userId}/${kind}`).then((r) => r.tracks),
    enabled: all,
  });
  const tracks = all && q.data ? q.data : preview;
  if (!preview.length) {
    return (
      <Empty icon={kind === 'likes' ? <Heart size={26} /> : <History size={26} />} title={kind === 'likes' ? 'No liked songs yet' : 'Nothing played yet'} />
    );
  }
  return (
    <>
      <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => playTracks(tracks, 0, source)}>Play</button>
      </div>
      <TrackList tracks={tracks} source={source} />
      {!all && preview.length >= 12 && (
        <button type="button" className="btn btn-outline btn-sm" style={{ marginTop: 14 }} onClick={() => setAll(true)}>Show all</button>
      )}
      {all && q.isPending && <RowsSkeleton rows={4} />}
    </>
  );
}

function PeopleDialog({ userId, mode, onClose }: { userId: string; mode: 'followers' | 'following' | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['follows', userId],
    queryFn: () => api<{ followers: PublicUser[]; following: PublicUser[] }>(`/api/users/${userId}/follow`),
    enabled: Boolean(mode),
  });
  const list = mode ? q.data?.[mode] ?? [] : [];
  return (
    <Dialog open={Boolean(mode)} onClose={onClose} title={mode === 'followers' ? 'Followers' : 'Following'}>
      {q.isPending ? (
        <RowsSkeleton rows={3} />
      ) : list.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', margin: '0 -12px' }}>
          {list.map((u) => (
            <Link key={u.id} href={`/profile/${u.username}`} className="person" onClick={onClose}>
              <Avatar user={u} size={44} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }} className="truncate">{u.displayName || u.username}</div>
                <div className="small subtle">@{u.username}</div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <p className="muted">{mode === 'followers' ? 'No followers yet.' : 'Not following anyone yet.'}</p>
      )}
    </Dialog>
  );
}

export function ProfileView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useUserStore((s) => s.user);
  const [tab, setTab] = useState<Tab>('playlists');
  const [people, setPeople] = useState<'followers' | 'following' | null>(null);
  const [busy, setBusy] = useState(false);
  const key = ['profile', id, me?.id ?? null];
  const { data, isPending, isError, error } = useQuery({
    queryKey: key,
    queryFn: () => api<ProfileResponse>(`/api/users/${encodeURIComponent(id)}`),
  });
  const tint = useTint(data?.user.avatarUrl?.startsWith('https') ? data.user.avatarUrl : data?.playlists[0]?.covers[0]);

  if (isPending) return <PageSkeleton />;
  if (isError || !data) {
    const status = error instanceof ApiError ? error.status : 0;
    return (
      <div className="page">
        <Empty icon={<Users size={26} />} title={status === 404 ? 'This profile doesn’t exist' : 'Profile unavailable'}>
          {status === 404 ? 'The link may be broken, or the account was deleted.' : (error as Error)?.message}
        </Empty>
      </div>
    );
  }

  const { user, counts, isSelf } = data;
  const name = user.displayName || user.username;
  const first = name.split(' ')[0];
  const joined = new Date(user.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const follow = async () => {
    if (!me) return router.push(`/login?next=/profile/${user.username}`);
    setBusy(true);
    try {
      const r = await api<{ following: boolean; followers: number }>(`/api/users/${user.id}/follow`, { method: 'POST' });
      qc.setQueryData<ProfileResponse>(key, (old) => (old ? { ...old, isFollowing: r.following, counts: { ...old.counts, followers: r.followers } } : old));
      // Followers-only sections may have just become visible.
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ['follows', user.id] });
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const TABS: { id: Tab; label: string; icon: typeof ListMusic; vis?: Visibility; count?: number }[] = [
    { id: 'playlists', label: 'Playlists', icon: ListMusic, count: counts.playlists },
    { id: 'likes', label: 'Liked songs', icon: Heart, vis: data.likes.visibility, count: data.likes.visible ? counts.likes : undefined },
    { id: 'history', label: 'Recently played', icon: History, vis: data.history.visibility },
  ];

  return (
    <div style={{ ['--tint' as string]: tint }}>
      <div className="hero" style={{ paddingBottom: 0, minHeight: 120, background: 'linear-gradient(180deg, rgba(var(--tint),0.45), transparent)' }} />
      <div className="page" style={{ marginTop: -70 }}>
        <section className="profile-hero fade-up">
          <Avatar user={user} size={168} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="profile-name">
              <h1>{name}</h1>
              {user.pronouns && <span className="vis-badge">{user.pronouns}</span>}
            </div>
            <div className="profile-handle">@{user.username}{data.followsYou && <span className="vis-badge" style={{ marginLeft: 8 }}>Follows you</span>}</div>
            <div className="stats">
              <button type="button" className="stat" onClick={() => setTab('playlists')}><b>{counts.playlists}</b><span>{counts.playlists === 1 ? 'playlist' : 'playlists'}</span></button>
              <button type="button" className="stat" onClick={() => setPeople('followers')}><b>{counts.followers}</b><span>{counts.followers === 1 ? 'follower' : 'followers'}</span></button>
              <button type="button" className="stat" onClick={() => setPeople('following')}><b>{counts.following}</b><span>following</span></button>
              {data.likes.visible && <button type="button" className="stat" onClick={() => setTab('likes')}><b>{counts.likes}</b><span>liked songs</span></button>}
            </div>
            {user.bio && <p className="profile-bio">{user.bio}</p>}
            <div className="profile-links">
              {user.location && <span><MapPin size={14} /> {user.location}</span>}
              {user.website && (
                <a href={user.website} target="_blank" rel="noopener noreferrer nofollow"><Link2 size={14} /> {user.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>
              )}
              <span><CalendarDays size={14} /> Joined {joined}</span>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
              {isSelf ? (
                <Link href="/settings" className="btn btn-outline"><Settings size={16} /> Edit profile</Link>
              ) : (
                <button type="button" className={`btn ${data.isFollowing ? 'btn-outline' : 'btn-primary'}`} onClick={follow} disabled={busy}>
                  {busy ? <span className="spinner" /> : data.isFollowing ? <><UserCheck size={16} /> Following</> : <><UserPlus size={16} /> {data.followsYou ? 'Follow back' : 'Follow'}</>}
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={() => void copyLink(`/profile/${user.username}`)}><Share2 size={16} /> Share</button>
            </div>
          </div>
        </section>

        <div className="tabs" role="tablist">
          {TABS.map((t) => {
            const VisIcon = t.vis ? VIS_ICON[t.vis] : null;
            return (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="tab" data-active={tab === t.id} onClick={() => setTab(t.id)}>
                <t.icon size={16} /> {t.label}
                {t.count !== undefined && <span className="count">{t.count}</span>}
                {isSelf && VisIcon && t.vis !== 'PUBLIC' && <span title={`Visible to: ${VISIBILITY_LABEL[t.vis!]}`}><VisIcon size={13} /></span>}
              </button>
            );
          })}
        </div>

        {isSelf && tab !== 'playlists' && (
          <p className="small" style={{ marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
            Visible to: <b style={{ color: 'var(--text)' }}>{VISIBILITY_LABEL[tab === 'likes' ? data.likes.visibility : data.history.visibility]}</b>
            <Link href="/settings#privacy" className="link" style={{ textDecoration: 'underline' }}>Change</Link>
          </p>
        )}

        {tab === 'playlists' &&
          (data.playlists.length ? (
            <div className="card-grid">{data.playlists.map((p) => <PlaylistCard key={p.id} p={p} />)}</div>
          ) : (
            <Empty icon={<ListMusic size={26} />} title={isSelf ? 'You haven’t made any playlists yet' : `${first} has no public playlists`} action={isSelf ? <Link href="/library" className="btn btn-light">Create a playlist</Link> : undefined} />
          ))}
        {tab === 'likes' &&
          (data.likes.visible ? (
            <FullList userId={user.id} kind="likes" preview={data.likes.preview} source={`${first}’s liked songs`} />
          ) : (
            <Locked visibility={data.likes.visibility} what="liked songs" name={first} />
          ))}
        {tab === 'history' &&
          (data.history.visible ? (
            <FullList userId={user.id} kind="history" preview={data.history.preview} source={`${first}’s recently played`} />
          ) : (
            <Locked visibility={data.history.visibility} what="listening history" name={first} />
          ))}
      </div>
      <PeopleDialog userId={user.id} mode={people} onClose={() => setPeople(null)} />
    </div>
  );
}
