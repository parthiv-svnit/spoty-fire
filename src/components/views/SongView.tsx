'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { FileText, Music, Share2 } from 'lucide-react';
import { useTint } from '@/hooks/useTint';
import { Artwork } from '@/components/ui/Artwork';
import { Empty } from '@/components/ui/Empty';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { ActionsBar, Hero } from '@/components/music/Hero';
import { LikeButton } from '@/components/music/LikeButton';
import { TrackList } from '@/components/music/TrackList';
import { TrackViews } from '@/components/music/TrackViews';
import { openCredits } from '@/components/music/CreditsDialog';
import { Lyrics, lyricsQuery } from '@/components/player/SyncedLyrics';
import { usePlayerStore } from '@/store/playerStore';
import { copyLink, playTracks, radioQuery } from '@/lib/playback';
import { artistsOf, formatDuration } from '@/lib/music/client';

/** Shareable song page: the song, its lyrics and a radio of similar songs. */
export function SongView() {
  const { id } = useParams<{ id: string }>();
  const { data: radio, isPending, isError } = useQuery(radioQuery({ videoId: id }));
  const song = radio?.find((t) => t.videoId === id) ?? radio?.[0];
  const lyrics = useQuery({ ...lyricsQuery(song ?? { videoId: id, title: '', channelTitle: '' }), enabled: Boolean(song) });
  const isCurrent = usePlayerStore((s) => Boolean(song) && s.currentTrack?.videoId === song?.videoId);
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
            <TrackViews track={song} prefix="" className="dot" />
          </>
        }
      />
      <ActionsBar
        tracks={[song]}
        source={source}
        onPlay={() => playTracks([song, ...rest], 0, source)}
        extra={
          <>
            <LikeButton track={song} size={24} className="icon-btn lg" />
            <button type="button" className="btn btn-outline btn-sm" onClick={() => openCredits(song)}>
              <FileText size={15} /> Credits
            </button>
          </>
        }
        menuExtra={[{ label: 'Copy song link', icon: <Share2 size={18} />, onSelect: () => void copyLink(`/song/${song.videoId}`) }]}
      />
      <div className="page song-grid" data-lyrics={Boolean(lyrics.data?.lyrics || lyrics.data?.lines?.length)}>
        <section>
          <div className="section-head"><h2>Up next · similar songs</h2></div>
          <TrackList tracks={rest} onPlay={(i) => playTracks([song, ...rest], i + 1, source)} />
        </section>
        {(lyrics.data?.lyrics || lyrics.data?.lines?.length) && (
          <section>
            <div className="section-head">
              <h2>Lyrics</h2>
              {lyrics.data.lines?.length ? <span className="kind-pill">{isCurrent ? 'Live' : 'Synced'}</span> : null}
            </div>
            <div className="panel song-lyrics" data-lyrics-scroll>
              <Lyrics track={song} live={isCurrent} />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
