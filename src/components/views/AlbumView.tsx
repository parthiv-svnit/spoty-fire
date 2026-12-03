'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Disc3, Share2 } from 'lucide-react';
import { useTint } from '@/hooks/useTint';
import { Artwork } from '@/components/ui/Artwork';
import { Empty } from '@/components/ui/Empty';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { ActionsBar, Hero } from '@/components/music/Hero';
import { TrackList } from '@/components/music/TrackList';
import { CatalogueShelf } from '@/components/music/Shelf';
import { albumQuery, copyLink, playTracks, shuffleTracks } from '@/lib/playback';
import { totalDuration } from '@/lib/music/client';

export function AlbumView() {
  const { id } = useParams<{ id: string }>();
  const { data: album, isPending, isError } = useQuery(albumQuery(id));
  const tint = useTint(album?.thumbnailUrl);

  if (isPending) return <><HeroSkeleton /><div className="page"><RowsSkeleton /></div></>;
  if (isError || !album) {
    return <div className="page"><Empty icon={<Disc3 size={26} />} title="Album not found">It may have been removed or isn’t available in your region.</Empty></div>;
  }
  const source = `${album.albumType} · ${album.title}`;
  const duration = totalDuration(album.tracks);

  return (
    <div style={{ ['--tint' as string]: tint }}>
      <Hero
        tint={tint}
        art={<Artwork src={album.thumbnailUrl} seed={album.id} className="hero-art" eager />}
        kind={album.albumType}
        title={album.title}
        meta={
          <>
            <span>
              {album.artists.map((a, i) => (
                <Fragment key={`${a.name}${i}`}>
                  {i > 0 && ', '}
                  {a.id ? <Link href={`/artist/${a.id}`}>{a.name}</Link> : <b>{a.name}</b>}
                </Fragment>
              ))}
            </span>
            {album.year && <span className="dot">{album.year}</span>}
            {(album.stats || album.tracks.length > 0) && (
              <span className="dot">{album.stats ?? `${album.tracks.length} songs${duration ? `, ${duration}` : ''}`}</span>
            )}
          </>
        }
      />
      <ActionsBar
        tracks={album.tracks}
        source={source}
        onPlay={() => playTracks(album.tracks, 0, source)}
        onShuffle={() => shuffleTracks(album.tracks, source)}
        menuTitle={album.title}
        menuExtra={[{ label: 'Share album', icon: <Share2 size={18} />, onSelect: () => void copyLink(`/album/${album.id}`) }]}
      />
      <div className="page" style={{ paddingTop: 0 }}>
        <TrackList tracks={album.tracks} source={source} showArt={false} showHeader column={false} hideAlbum />
        {album.description && (
          <p className="small" style={{ marginTop: 24, maxWidth: 760, whiteSpace: 'pre-line' }}>{album.description}</p>
        )}
        {album.shelves.map((s) => <CatalogueShelf key={s.title} shelf={s} />)}
      </div>
    </div>
  );
}
