'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Clock3, MicVocal, Pause, Play, Radio, SearchX, Shuffle, Users, X } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { useTint } from '@/hooks/useTint';
import { useHomeFeed } from '@/lib/music/hooks';
import { usePlayerStore } from '@/store/playerStore';
import { Artwork } from '@/components/ui/Artwork';
import { Avatar } from '@/components/ui/Avatar';
import { Empty } from '@/components/ui/Empty';
import { CardsSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { ShelfRow } from '@/components/music/Shelf';
import { MediaCard } from '@/components/music/MediaCard';
import { TrackList } from '@/components/music/TrackList';
import { ArtistLinks } from '@/components/music/ArtistLinks';
import { itemHref, itemKey, itemTitle, toTrackFromItem } from '@/lib/music/client';
import { playItem, startRadio } from '@/lib/playback';
import { addRecentSearch, removeRecentSearch, useRecentSearches } from '@/lib/recentSearches';
import type { MusicItem, SearchFilter, SearchResponse, Track, TrackItem } from '@/lib/music/types';
import type { PublicUser } from '@/lib/users';
import { moodHref } from './HomeView';

type Filter = SearchFilter | 'profiles';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'videos', label: 'Videos' },
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'profiles', label: 'Profiles' },
];

function TopResult({ item }: { item: MusicItem }) {
  const tint = useTint(item.thumbnailUrl);
  const router = useRouter();
  const isTrack = item.type === 'song' || item.type === 'video';
  const isCurrent = usePlayerStore((s) => isTrack && s.currentTrack?.videoId === (item as TrackItem).videoId);
  const isPlaying = usePlayerStore((s) => s.isPlaying) && isCurrent;
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const [busy, setBusy] = useState(false);
  const href = itemHref(item);
  const kind =
    item.type === 'song' ? 'Song' : item.type === 'video' ? 'Video' : item.type === 'album' ? item.albumType ?? 'Album' : item.type === 'artist' ? 'Artist' : 'Playlist';

  const play = async (shuffle = false) => {
    if (isCurrent) return togglePlay();
    setBusy(true);
    await playItem(item, { shuffle });
    setBusy(false);
  };

  return (
    <div
      className="top-result fade-in"
      style={{ ['--tint' as string]: tint, cursor: href ? 'pointer' : 'default' }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a, button')) return;
        if (href) router.push(href);
        else void play();
      }}
    >
      <Artwork src={item.thumbnailUrl} seed={itemKey(item)} className={`tr-art${item.type === 'artist' ? ' round' : ''}`} eager icon={item.type === 'artist' ? <MicVocal size={30} /> : undefined} />
      <div style={{ minWidth: 0 }}>
        <div className="tr-title">{itemTitle(item)}</div>
        <div className="tr-meta" style={{ marginTop: 8 }}>
          <span className="kind-pill">{kind}</span>
          {isTrack ? (
            <span className="truncate"><ArtistLinks track={item as TrackItem} max={3} /></span>
          ) : item.type === 'album' ? (
            <span className="truncate">{item.artists.map((a) => a.name).join(', ')}{item.year ? ` • ${item.year}` : ''}</span>
          ) : item.type === 'artist' ? (
            <span>{item.subtitle}</span>
          ) : item.type === 'playlist' ? (
            <span className="truncate">{item.subtitle}</span>
          ) : null}
        </div>
      </div>
      <div className="tr-actions">
        <button type="button" className="btn btn-light" onClick={() => play()} disabled={busy}>
          {busy ? <span className="spinner" /> : isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        {item.type === 'artist' || item.type === 'album' || item.type === 'playlist' ? (
          <button type="button" className="btn btn-outline" onClick={() => play(true)} disabled={busy}><Shuffle size={16} /> Shuffle</button>
        ) : (
          <button type="button" className="btn btn-outline" onClick={() => void startRadio(toTrackFromItem(item as TrackItem), { announce: true })}><Radio size={16} /> Radio</button>
        )}
      </div>
    </div>
  );
}

function AllResults({ q }: { q: string }) {
  const router = useRouter();
  const { data, isPending, isError } = useQuery({
    queryKey: ['search', 'all', q],
    queryFn: ({ signal }) => api<SearchResponse>(`/api/music/search?q=${encodeURIComponent(q)}&filter=all`, { signal }),
    staleTime: 5 * 60_000,
  });
  const people = useQuery({
    queryKey: ['people', q],
    queryFn: () => api<{ users: (PublicUser & { followers: number })[] }>(`/api/users?q=${encodeURIComponent(q)}`),
    staleTime: 60_000,
    retry: false,
  });

  if (isPending) {
    return (
      <div className="search-top">
        <div className="sk" style={{ height: 260, borderRadius: 16 }} />
        <RowsSkeleton rows={4} />
      </div>
    );
  }
  if (isError || !data?.all) return <Empty icon={<SearchX size={26} />} title="Search is unavailable">Please check your connection and try again.</Empty>;

  const { top, songs, videos, albums, artists, playlists } = data.all;
  const nothing = !top && !songs.length && !videos.length && !albums.length && !artists.length && !playlists.length;
  if (nothing) {
    return (
      <Empty icon={<SearchX size={26} />} title={`No results for “${q}”`}>
        Check the spelling, or try fewer or different keywords.
      </Empty>
    );
  }
  const songTracks = songs.map(toTrackFromItem);
  // If the top result is a video of a song, put the matching audio track first in Songs.
  return (
    <>
      {data.notice && <p className="small subtle" style={{ marginBottom: 12 }}>{data.notice}</p>}
      {data.correctedQuery && data.correctedQuery.toLowerCase() !== q.toLowerCase() && (
        <p className="did-you-mean">
          Did you mean <Link href={`/search?q=${encodeURIComponent(data.correctedQuery)}`}>{data.correctedQuery}</Link>?
        </p>
      )}
      <div className="search-top">
        <section>
          <div className="section-head"><h2>Top result</h2></div>
          {top ? <TopResult item={top} /> : null}
        </section>
        {songTracks.length > 0 && (
          <section style={{ minWidth: 0 }}>
            <div className="section-head">
              <h2>Songs</h2>
              <button type="button" className="see-all" onClick={() => router.push(`/search?q=${encodeURIComponent(q)}&filter=songs`)}>Show all</button>
            </div>
            <TrackList tracks={songTracks.slice(0, 4)} showIndex={false} column={false} onPlay={(i) => void startRadio(songTracks[i])} />
          </section>
        )}
      </div>
      {artists.length > 0 && (
        <ShelfRow title="Artists" moreHref={`/search?q=${encodeURIComponent(q)}&filter=artists`}>
          {artists.map((a) => <MediaCard key={a.id} item={a} />)}
        </ShelfRow>
      )}
      {albums.length > 0 && (
        <ShelfRow title="Albums" moreHref={`/search?q=${encodeURIComponent(q)}&filter=albums`}>
          {albums.map((a) => <MediaCard key={a.id} item={a} />)}
        </ShelfRow>
      )}
      {videos.length > 0 && (
        <ShelfRow title="Videos" cardWidth={300} moreHref={`/search?q=${encodeURIComponent(q)}&filter=videos`}>
          {videos.map((v) => <MediaCard key={v.videoId} item={v} />)}
        </ShelfRow>
      )}
      {playlists.length > 0 && (
        <ShelfRow title="Playlists" moreHref={`/search?q=${encodeURIComponent(q)}&filter=playlists`}>
          {playlists.map((p) => <MediaCard key={p.id} item={p} />)}
        </ShelfRow>
      )}
      {people.data?.users.length ? (
        <section className="section">
          <div className="section-head"><h2>Profiles</h2></div>
          <div className="card-grid">
            {people.data.users.slice(0, 6).map((u) => <PersonCard key={u.id} user={u} />)}
          </div>
        </section>
      ) : null}
    </>
  );
}

function PersonCard({ user }: { user: PublicUser & { followers?: number } }) {
  return (
    <Link href={`/profile/${user.username}`} className="card artist" style={{ padding: 4 }}>
      <Avatar user={user} size={150} />
      <div>
        <div className="card-title">{user.displayName || user.username}</div>
        <div className="card-sub">@{user.username}{user.followers !== undefined ? ` • ${user.followers} follower${user.followers === 1 ? '' : 's'}` : ''}</div>
      </div>
    </Link>
  );
}

function FilteredResults({ q, filter }: { q: string; filter: Exclude<SearchFilter, 'all'> }) {
  const query = useInfiniteQuery({
    queryKey: ['search', filter, q],
    queryFn: ({ pageParam, signal }) =>
      api<SearchResponse>(`/api/music/search?q=${encodeURIComponent(q)}&filter=${filter}${pageParam ? `&c=${encodeURIComponent(pageParam)}` : ''}`, { signal }),
    initialPageParam: '' as string,
    getNextPageParam: (last) => last.continuation || undefined,
    staleTime: 5 * 60_000,
  });
  const items = query.data?.pages.flatMap((p) => p.items ?? []) ?? [];
  const seen = new Set<string>();
  const unique = items.filter((i) => (seen.has(itemKey(i)) ? false : (seen.add(itemKey(i)), true)));

  if (query.isPending) return filter === 'songs' || filter === 'videos' ? <RowsSkeleton rows={10} /> : <CardsSkeleton count={8} round={filter === 'artists'} />;
  if (query.isError) return <Empty icon={<SearchX size={26} />} title="Search is unavailable">Please try again in a moment.</Empty>;
  if (!unique.length) return <Empty icon={<SearchX size={26} />} title={`No ${filter} found for “${q}”`}>Try a different spelling or keyword.</Empty>;

  const tracks: Track[] = unique.filter((i): i is TrackItem => i.type === 'song' || i.type === 'video').map(toTrackFromItem);
  return (
    <>
      {filter === 'songs' || filter === 'videos' ? (
        <TrackList
          tracks={tracks}
          showHeader
          showIndex={false}
          column={filter === 'videos' ? false : undefined}
          onPlay={(i) => void startRadio(tracks[i])}
        />
      ) : (
        <div className="card-grid">
          {unique.map((item) => <MediaCard key={itemKey(item)} item={item} />)}
        </div>
      )}
      {query.hasNextPage && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 28 }}>
          <button type="button" className="btn btn-outline" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
            {query.isFetchingNextPage ? <span className="spinner" /> : 'Load more'}
          </button>
        </div>
      )}
    </>
  );
}

function ProfileResults({ q }: { q: string }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ['people', q],
    queryFn: () => api<{ users: (PublicUser & { followers: number })[] }>(`/api/users?q=${encodeURIComponent(q)}`),
    staleTime: 60_000,
    retry: false,
  });
  if (isPending) return <CardsSkeleton round />;
  if (isError) return <Empty icon={<Users size={26} />} title="Profiles are unavailable">Accounts need the database to be configured.</Empty>;
  if (!data.users.length) return <Empty icon={<Users size={26} />} title={`No profiles match “${q}”`} />;
  return <div className="card-grid">{data.users.map((u) => <PersonCard key={u.id} user={u} />)}</div>;
}

function Browse() {
  const router = useRouter();
  const recent = useRecentSearches();
  const { data } = useHomeFeed();
  return (
    <div className="page">
      {recent.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Recent searches</h2></div>
          <div className="chips">
            {recent.map((q) => (
              <span key={q} className="chip" style={{ paddingRight: 6 }}>
                <button type="button" onClick={() => router.push(`/search?q=${encodeURIComponent(q)}`)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Clock3 size={14} /> {q}
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  style={{ width: 22, height: 22 }}
                  aria-label={`Remove ${q}`}
                  onClick={() => removeRecentSearch(q)}
                >
                  <X size={13} />
                </button>
              </span>
            ))}
          </div>
        </section>
      )}
      <section className="section">
        <div className="section-head"><h2>Browse all</h2></div>
        {data?.moods.length ? (
          <div className="mood-grid">
            {data.moods.map((m) => (
              <Link key={m.params} href={moodHref(m)} className="mood" style={{ ['--mood' as string]: m.color }}>{m.title}</Link>
            ))}
          </div>
        ) : (
          <CardsSkeleton />
        )}
      </section>
    </div>
  );
}

export function SearchView() {
  const sp = useSearchParams();
  const router = useRouter();
  const q = (sp.get('q') ?? '').trim();
  const raw = sp.get('filter') ?? 'all';
  const filter: Filter = FILTERS.some((f) => f.id === raw) ? (raw as Filter) : 'all';

  useEffect(() => {
    if (q) addRecentSearch(q);
  }, [q]);

  if (!q) return <Browse />;

  return (
    <div className="page">
      <div className="chips scroll" style={{ margin: '12px 0 26px' }} role="tablist" aria-label="Filter results">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className="chip"
            data-active={filter === f.id}
            onClick={() => router.replace(`/search?q=${encodeURIComponent(q)}${f.id === 'all' ? '' : `&filter=${f.id}`}`, { scroll: false })}
          >
            {f.label}
          </button>
        ))}
      </div>
      {filter === 'all' ? <AllResults q={q} /> : filter === 'profiles' ? <ProfileResults q={q} /> : <FilteredResults key={`${filter}:${q}`} q={q} filter={filter} />}
    </div>
  );
}
