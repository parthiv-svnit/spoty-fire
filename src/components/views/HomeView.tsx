'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { Heart, Play, Radio, RefreshCw, Sparkles, Users } from 'lucide-react';
import { useHomeFeed } from '@/lib/music/hooks';
import { refreshForYou, useForYou, useOnRepeat } from '@/lib/music/useForYou';
import { useHydrated } from '@/hooks/useHydrated';
import { useClientHour } from '@/hooks/useClient';
import { useUserStore } from '@/store/userStore';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { Artwork } from '@/components/ui/Artwork';
import { CardsSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { CatalogueShelf, ShelfRow, isTrackListShelf } from '@/components/music/Shelf';
import { QuickPicks } from '@/components/music/QuickPicks';
import { MediaCard } from '@/components/music/MediaCard';
import { playTracks, startRadio } from '@/lib/playback';
import type { MoodCategory, Track } from '@/lib/music/types';

function greeting(hour: number) {
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function moodHref(m: MoodCategory) {
  return `/explore?mood=${encodeURIComponent(m.params)}&title=${encodeURIComponent(m.title)}`;
}

function Tile({ href, art, title, onPlay }: { href: string; art: React.ReactNode; title: string; onPlay: () => void }) {
  return (
    <div className="tile" style={{ position: 'relative' }}>
      <Link href={href} className="card-link" aria-label={title} />
      <div className="tile-art">{art}</div>
      <span className="truncate" style={{ flex: 1 }}>{title}</span>
      <button type="button" className="card-play" style={{ position: 'static', zIndex: 2 }} onClick={onPlay} aria-label={`Play ${title}`}>
        <Play size={16} fill="currentColor" style={{ marginLeft: 1 }} />
      </button>
    </div>
  );
}

export function HomeView() {
  const hydrated = useHydrated();
  const user = useUserStore((s) => s.user);
  const liked = useLibraryStore((s) => s.liked);
  const played = useLibraryStore((s) => s.played);
  const inRoom = usePlayerStore((s) => Boolean(s.sync.sessionId));
  const { data, isPending, isError } = useHomeFeed();
  const forYou = useForYou();
  const onRepeat = useOnRepeat();
  const personal = forYou.shelves;
  const [firstPersonal, ...restPersonal] = personal;
  const personalTitles = new Set(personal.map((s) => s.title.toLowerCase()));
  // The signed-out YouTube Music home has its own (generic) "Quick picks" — ours replaces it.
  const allGeneric = (data?.shelves ?? []).filter((s) => !(firstPersonal && personalTitles.has(s.title.toLowerCase())));
  // The trending song list stays near the top: first when signed out, right after Quick picks otherwise.
  const trending = allGeneric.find(isTrackListShelf);
  const generic = allGeneric.filter((s) => s !== trending);
  const trendingFirst = !user;
  // Time-of-day greeting is read on the client only (no clock during prerender).
  const hour = useClientHour();
  const hello = hour === null ? 'Welcome' : greeting(hour);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    return played.filter((t) => (seen.has(t.videoId) ? false : (seen.add(t.videoId), true))).slice(0, 14);
  }, [played]);

  const name = hydrated && user ? (user.displayName || user.username).split(' ')[0] : null;

  return (
    <div className="page">
      <section className="section">
        <h1 style={{ marginBottom: 18 }}>
          {hello}
          {name ? `, ${name}` : ''}
        </h1>
        {data?.moods.length ? (
          <div className="chips scroll" style={{ marginBottom: 22 }}>
            {data.moods.slice(0, 16).map((m) => (
              <Link key={m.params} href={moodHref(m)} className="chip">{m.title}</Link>
            ))}
          </div>
        ) : isPending ? (
          <div className="chips" style={{ marginBottom: 22 }}>
            {Array.from({ length: 8 }).map((_, i) => <div key={i} className="sk" style={{ width: 90, height: 34, borderRadius: 99 }} />)}
          </div>
        ) : null}

        {hydrated && (liked.length > 0 || recent.length > 0) && (
          <div className="tiles fade-in">
            {liked.length > 0 && (
              <Tile
                href="/liked"
                title="Liked songs"
                art={<span className="liked-thumb" style={{ width: 64, height: 64, display: 'grid' }}><Heart size={24} fill="#fff" /></span>}
                onPlay={() => playTracks(liked, 0, 'Liked songs')}
              />
            )}
            {recent.slice(0, liked.length ? 5 : 6).map((t: Track) => (
              <Tile
                key={t.videoId}
                href={t.album?.id ? `/album/${t.album.id}` : `/song/${t.videoId}`}
                title={t.title}
                art={<Artwork src={t.thumbnailUrl} seed={t.videoId} style={{ width: 64, height: 64 }} />}
                onPlay={() => void startRadio(t)}
              />
            ))}
          </div>
        )}
      </section>

      {trending && trendingFirst && <CatalogueShelf shelf={trending} first />}

      {forYou.isLoading && hydrated && !firstPersonal && (
        <section className="section">
          <div className="sk sk-text" style={{ width: 160, height: 22, marginBottom: 18 }} />
          <RowsSkeleton rows={4} />
        </section>
      )}

      {firstPersonal && (
        <div className="foryou-bar fade-in">
          <Sparkles size={16} />
          <span className="truncate">
            {hydrated && forYou.data?.basedOn.length ? <>Tuned to <b>{forYou.data.basedOn.join(', ')}</b> and what you play</> : 'Picked for you'}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={refreshForYou} aria-label="Refresh recommendations">
            <RefreshCw size={15} className={forYou.isFetching ? 'spin' : undefined} /> <span className="hide-xs">Refresh</span>
          </button>
        </div>
      )}
      {firstPersonal && <div className="feed-fade" data-fetching={forYou.isFetching}><CatalogueShelf shelf={firstPersonal} first={!trending || !trendingFirst} /></div>}

      {trending && !trendingFirst && <CatalogueShelf shelf={trending} />}

      {hydrated && recent.length > 6 && (
        <ShelfRow title="Listen again" strapline={name ?? undefined}>
          {recent.map((t) => <MediaCard key={t.videoId} item={{ ...t, type: t.kind === 'video' ? 'video' : 'song' }} />)}
        </ShelfRow>
      )}

      {restPersonal.length > 0 && (
        <div className="feed-fade" data-fetching={forYou.isFetching}>
          {restPersonal.map((shelf) => <CatalogueShelf key={shelf.title} shelf={shelf} />)}
        </div>
      )}

      {onRepeat.length >= 4 && <QuickPicks title="On repeat" strapline="Your most played lately" tracks={onRepeat} />}

      {isPending && (
        <>
          <section className="section">
            <div className="sk sk-text" style={{ width: 180, height: 22, marginBottom: 18 }} />
            <RowsSkeleton rows={4} />
          </section>
          <section className="section">
            <div className="sk sk-text" style={{ width: 220, height: 22, marginBottom: 18 }} />
            <CardsSkeleton />
          </section>
        </>
      )}

      {data?.notice && <p className="small subtle" style={{ marginTop: 20 }}>{data.notice}</p>}
      {isError && <p className="small subtle" style={{ marginTop: 20 }}>Couldn’t load recommendations. Check your connection and refresh.</p>}

      {generic.length > 0 && personal.length > 0 && (
        <div className="section-divider"><span>Trending &amp; new</span></div>
      )}
      {generic.map((shelf, i) => (
        <div key={shelf.title}>
          <CatalogueShelf shelf={shelf} first={i === 0 && !firstPersonal && !trending} />
          {i === 1 && !inRoom && (
            <section className="section">
              <div className="party-hero home-party">
                <div className="feature-icon" style={{ marginBottom: 0, width: 60, height: 60 }}><Users size={28} /></div>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <h2 style={{ fontSize: '1.5rem', marginBottom: 6 }}>Listen together, in perfect sync</h2>
                  <p>Start a room and every phone, laptop and speaker plays the same beat at the same moment — within milliseconds.</p>
                </div>
                <Link href="/sync" className="btn btn-light btn-lg"><Radio size={18} /> Start a room</Link>
              </div>
            </section>
          )}
        </div>
      ))}

      {hydrated && liked.length === 0 && !isPending && (
        <section className="section">
          <div className="panel" style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
            <Sparkles size={22} color="var(--brand)" />
            <div style={{ flex: 1, minWidth: 220 }}>
              <h3 style={{ marginBottom: 2 }}>Make it yours</h3>
              <p className="small">Tap the heart on songs you love — they’ll show up in Liked songs{user ? ' and on your profile' : ''}.</p>
            </div>
            {!user && <Link href="/signup" className="btn btn-outline">Create a free account</Link>}
          </div>
        </section>
      )}
    </div>
  );
}
