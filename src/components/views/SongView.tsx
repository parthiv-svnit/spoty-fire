'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Music, Share2 } from 'lucide-react';
import { useTint } from '@/hooks/useTint';
import { Artwork } from '@/components/ui/Artwork';
import { Empty } from '@/components/ui/Empty';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { ActionsBar, Hero } from '@/components/music/Hero';
import { LikeButton } from '@/components/music/LikeButton';
import { TrackList } from '@/components/music/TrackList';
import { copyLink, playTracks, radioQuery } from '@/lib/playback';
import { artistsOf, formatDuration } from '@/lib/music/client';
import { api } from '@/lib/apiClient';
import type { LyricsResult } from '@/lib/music/types';

/** Shareable song page: the song, its lyrics and a radio of similar songs. */
export function SongView() {
  const { id } = useParams<{ id: string }>();
  const { data: radio, isPending, isError } = useQuery(radioQuery({ videoId: id }));
  const lyrics = useQuery({
    queryKey: ['lyrics', id],
    queryFn: () => api<LyricsResult>(`/api/music/lyrics?videoId=${encodeURIComponent(id)}`),
    staleTime: Infinity,
  });
  const song = radio?.find((t) => t.videoId === id) ?? radio?.[0];
  const tint = useTint(song?.thumbnailUrl);

  if (isPending) return <><HeroSkeleton /><div className="page"><RowsSkeleton /></div></>;
  if (isError || !song) return <div className="page"><Empty icon={<Music size={26} />} title="Song not found">It may be unavailable in your region.</Empty></div>;

  const rest = radio!.filter((t) => t.videoId !== song.videoId);
  const source = `${song.title} radio`;
  return (
    <div>
      <Hero
        tint={tint}
        art={<Artwork src={song.thumbnailUrl} seed={song.videoId} className="hero-art" eager />}
        kind={song.kind === 'video' ? 'Music video' : 'Song'}
        title={song.title}
        meta={
          <>
            <span>
              {artistsOf(song).map((a, i) => (
                <Fragment key={`${a.name}${i}`}>
                  {i > 0 && ', '}
                  {a.id ? <Link href={`/artist/${a.id}`}>{a.name}</Link> : <b>{a.name}</b>}
                </Fragment>
              ))}
            </span>
            {song.album && (
              <span className="dot">{song.album.id ? <Link href={`/album/${song.album.id}`}>{song.album.name}</Link> : song.album.name}</span>
            )}
            {song.duration ? <span className="dot">{formatDuration(song.duration)}</span> : null}
          </>
        }
      />
      <ActionsBar
        tracks={[song]}
        source={source}
        onPlay={() => playTracks([song, ...rest], 0, source)}
        extra={<LikeButton track={song} size={24} className="icon-btn lg" />}
        menuExtra={[{ label: 'Copy song link', icon: <Share2 size={18} />, onSelect: () => void copyLink(`/song/${song.videoId}`) }]}
      />
      <div className="page" style={{ paddingTop: 0, display: 'grid', gap: 32, gridTemplateColumns: lyrics.data?.lyrics ? 'minmax(0, 1.4fr) minmax(260px, 1fr)' : '1fr' }}>
        <section>
          <div className="section-head"><h2>Up next · similar songs</h2></div>
          <TrackList tracks={rest} onPlay={(i) => playTracks([song, ...rest], i + 1, source)} />
        </section>
        {lyrics.data?.lyrics && (
          <section>
            <div className="section-head"><h2>Lyrics</h2></div>
            <div className="panel" style={{ whiteSpace: 'pre-line', lineHeight: 1.8, color: 'var(--text)', fontWeight: 600, maxHeight: 640, overflow: 'auto' }}>
              {lyrics.data.lyrics}
              {lyrics.data.source && <p className="small subtle" style={{ marginTop: 16, fontWeight: 400 }}>{lyrics.data.source}</p>}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
