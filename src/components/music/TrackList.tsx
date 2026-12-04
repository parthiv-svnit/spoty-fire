'use client';

import { memo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Clock3, MoreHorizontal, Pause, Play } from 'lucide-react';
import { usePlayerStore } from '@/store/playerStore';
import { Artwork } from '@/components/ui/Artwork';
import type { MenuEntry, MenuPoint } from '@/components/ui/Menu';
import { pointFrom } from '@/components/ui/Menu';
import { playTracks } from '@/lib/playback';
import { formatDuration } from '@/lib/music/client';
import type { Track } from '@/lib/music/types';
import { ArtistLinks } from './ArtistLinks';
import { LikeButton } from './LikeButton';
import { TrackMenu } from './TrackMenu';
import { TrackViews } from './TrackViews';

export function Equalizer({ paused }: { paused?: boolean }) {
  return (
    <span className="eq" data-paused={paused} aria-label={paused ? 'Paused' : 'Now playing'}>
      <i /><i /><i />
    </span>
  );
}

interface RowProps {
  track: Track;
  index: number;
  showIndex: boolean;
  showArt: boolean;
  /** third column: album link (default) or custom content */
  column?: ReactNode | false;
  onPlay: () => void;
  menuExtra?: MenuEntry[];
  hideAlbum?: boolean;
  hideArtist?: boolean;
}

export const TrackRow = memo(function TrackRow({ track, index, showIndex, showArt, column, onPlay, menuExtra, hideAlbum, hideArtist }: RowProps) {
  const isCurrent = usePlayerStore((s) => s.currentTrack?.videoId === track.videoId);
  const isPlaying = usePlayerStore((s) => s.isPlaying && s.currentTrack?.videoId === track.videoId && !s.sync.localPaused);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const [menu, setMenu] = useState<MenuPoint | null>(null);

  const play = () => (isCurrent ? togglePlay() : onPlay());
  const col3 =
    column === false ? null : column !== undefined ? (
      <div className="tl-album">{column}</div>
    ) : (
      <div className="tl-album">
        {track.album?.id ? <Link href={`/album/${track.album.id}`} onClick={(e) => e.stopPropagation()}>{track.album.name}</Link> : track.album?.name ?? ''}
      </div>
    );

  return (
    <div
      className="tl-row"
      role="row"
      data-active={isCurrent}
      data-menu={Boolean(menu)}
      tabIndex={0}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a, button')) return;
        play();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) play();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      aria-label={`${track.title} by ${track.channelTitle}`}
    >
      {showIndex && (
        <div className="tl-index">
          {isCurrent ? <Equalizer paused={!isPlaying} /> : <span className="num tabular">{index + 1}</span>}
          <button type="button" className="tl-play" onClick={play} aria-label={isPlaying ? 'Pause' : `Play ${track.title}`} style={isCurrent ? { opacity: 0 } : undefined}>
            {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          </button>
        </div>
      )}
      <div className="tl-main">
        {showArt && (
          <Artwork src={track.thumbnailUrl} seed={track.videoId} className="tl-art" style={{ borderRadius: 6 }}>
            {!showIndex && (
              <button type="button" className="tl-art-play" onClick={play} aria-label={isPlaying ? 'Pause' : `Play ${track.title}`}>
                {isPlaying ? <Equalizer /> : <Play size={18} fill="currentColor" />}
              </button>
            )}
          </Artwork>
        )}
        <div className="tl-text">
          <div className="tl-title">
            <span>{track.title}</span>
            {track.explicit && <span className="explicit" title="Explicit">E</span>}
          </div>
          <div className="tl-sub">
            <ArtistLinks track={track} />
            <TrackViews track={track} prefix=" • " className="tl-views" />
          </div>
        </div>
      </div>
      {col3}
      <div className="tl-end">
        <LikeButton track={track} hoverOnly />
        <span className="tl-dur tabular">{formatDuration(track.duration)}</span>
        <button
          type="button"
          className="icon-btn sm hover-only"
          aria-label="More options"
          data-on={Boolean(menu)}
          onClick={(e) => setMenu(pointFrom(e.currentTarget))}
        >
          <MoreHorizontal size={18} />
        </button>
      </div>
      {menu && <TrackMenu at={menu} onClose={() => setMenu(null)} tracks={[track]} extra={menuExtra} hideAlbum={hideAlbum} hideArtist={hideArtist} />}
    </div>
  );
});

interface ListProps {
  tracks: Track[];
  /** label of the queue source, e.g. "Album · After Hours" */
  source?: string | null;
  showIndex?: boolean;
  showArt?: boolean;
  showHeader?: boolean;
  /** custom third column (e.g. "Date added"); false hides it */
  column?: { label: string; render: (t: Track, i: number) => ReactNode } | false;
  onPlay?: (index: number) => void;
  menuExtra?: (t: Track, i: number) => MenuEntry[];
  hideAlbum?: boolean;
  hideArtist?: boolean;
}

export function TrackList({ tracks, source = null, showIndex = true, showArt = true, showHeader = false, column, onPlay, menuExtra, hideAlbum, hideArtist }: ListProps) {
  const cols = column === false ? (showIndex ? 'compact' : 'noindex-compact') : showIndex ? undefined : 'noindex';
  return (
    <div className="tracklist" role="table" data-cols={cols}>
      {showHeader && (
        <div className="tl-head" role="row" style={cols === 'compact' ? { ['--tl-cols' as string]: '40px minmax(0,1fr) 120px' } : undefined}>
          {showIndex && <span style={{ textAlign: 'center' }}>#</span>}
          <span>Title</span>
          {column !== false && <span className="col-album">{column ? column.label : 'Album'}</span>}
          <span style={{ display: 'flex', justifyContent: 'flex-end', paddingRight: 38 }}><Clock3 size={15} /></span>
        </div>
      )}
      {tracks.map((t, i) => (
        <TrackRow
          key={`${t.videoId}-${i}`}
          track={t}
          index={i}
          showIndex={showIndex}
          showArt={showArt}
          column={column === false ? false : column ? column.render(t, i) : undefined}
          onPlay={() => (onPlay ? onPlay(i) : playTracks(tracks, i, source))}
          menuExtra={menuExtra?.(t, i)}
          hideAlbum={hideAlbum}
          hideArtist={hideArtist}
        />
      ))}
    </div>
  );
}
