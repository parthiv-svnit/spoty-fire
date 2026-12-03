'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { MicVocal, Pause, Play, Radio, Share2, Shuffle } from 'lucide-react';
import { useTint } from '@/hooks/useTint';
import { usePlayerStore } from '@/store/playerStore';
import { Empty } from '@/components/ui/Empty';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { TrackList } from '@/components/music/TrackList';
import { CatalogueShelf } from '@/components/music/Shelf';
import { artistQuery, copyLink, playItem, shuffleTracks } from '@/lib/playback';

export function ArtistView() {
  const { id } = useParams<{ id: string }>();
  const { data: artist, isPending, isError } = useQuery(artistQuery(id));
  const tint = useTint(artist?.thumbnailUrl);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const queueSource = usePlayerStore((s) => s.queueSource);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  if (isPending) return <><HeroSkeleton round /><div className="page"><RowsSkeleton /></div></>;
  if (isError || !artist) {
    return <div className="page"><Empty icon={<MicVocal size={26} />} title="Artist not found">This artist page isn’t available right now.</Empty></div>;
  }
  const mine = queueSource === `${artist.name} radio` || queueSource === `Artist · ${artist.name}`;
  const play = async () => {
    if (mine) return togglePlay();
    setBusy(true);
    await playItem({ type: 'artist', id: artist.id, name: artist.name, thumbnailUrl: artist.thumbnailUrl });
    setBusy(false);
  };

  return (
    <div style={{ ['--tint' as string]: tint }}>
      <header className="artist-hero fade-in">
        <div className="artist-hero-bg">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {artist.thumbnailUrl && <img src={artist.thumbnailUrl} alt="" referrerPolicy="no-referrer" />}
        </div>
        <div>
          <div className="hero-kind" style={{ marginBottom: 10 }}>Artist</div>
          <h1 className="artist-name">{artist.name}</h1>
          {artist.subscribers && <p style={{ color: 'rgba(255,255,255,0.8)', marginTop: 12, fontWeight: 600 }}>{artist.subscribers}</p>}
        </div>
      </header>

      <div className="actions-bar">
        <button type="button" className="play-fab" onClick={play} disabled={busy} aria-label={mine && isPlaying ? 'Pause' : 'Play'}>
          {busy ? <span className="spinner" /> : mine && isPlaying ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" style={{ marginLeft: 3 }} />}
        </button>
        <button type="button" className="btn btn-outline" onClick={() => shuffleTracks(artist.topSongs, `Artist · ${artist.name}`)} disabled={!artist.topSongs.length}>
          <Shuffle size={16} /> Shuffle
        </button>
        {artist.radioPlaylistId && (
          <button type="button" className="btn btn-outline hide-xs" onClick={play}><Radio size={16} /> Radio</button>
        )}
        <button type="button" className="icon-btn" onClick={() => void copyLink(`/artist/${artist.id}`)} aria-label="Share artist" title="Share"><Share2 size={20} /></button>
      </div>

      <div className="page" style={{ paddingTop: 0 }}>
        {artist.topSongs.length > 0 && (
          <section className="section" style={{ marginTop: 8 }}>
            <div className="section-head">
              <h2>Popular</h2>
              {artist.songsPlaylistId && <Link href={`/mix/${artist.songsPlaylistId}`} className="see-all">All songs</Link>}
            </div>
            <TrackList tracks={showAll ? artist.topSongs : artist.topSongs.slice(0, 5)} source={`Artist · ${artist.name}`} hideArtist />
            {artist.topSongs.length > 5 && (
              <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => setShowAll((v) => !v)}>
                {showAll ? 'Show less' : 'See more'}
              </button>
            )}
          </section>
        )}
        {artist.shelves.map((s) => <CatalogueShelf key={s.title} shelf={s} />)}
        {artist.description && (
          <section className="section">
            <div className="section-head"><h2>About</h2></div>
            <div className="panel" style={{ maxWidth: 860 }}>
              {artist.subscribers && <p style={{ color: 'var(--text)', fontWeight: 700, marginBottom: 10 }}>{artist.subscribers}</p>}
              <p style={{ whiteSpace: 'pre-line' }}>{artist.description}</p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
