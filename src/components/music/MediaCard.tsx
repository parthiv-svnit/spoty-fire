'use client';

import { useState } from 'react';
import Link from 'next/link';
import { MicVocal, Pause, Play } from 'lucide-react';
import { Artwork } from '@/components/ui/Artwork';
import { pointFrom, type MenuPoint } from '@/components/ui/Menu';
import { usePlayerStore } from '@/store/playerStore';
import { playItem } from '@/lib/playback';
import { itemHref, itemKey, itemSubtitle, itemTitle, toTrackFromItem } from '@/lib/music/client';
import type { MusicItem } from '@/lib/music/types';
import { ArtistLinks } from './ArtistLinks';
import { TrackMenu } from './TrackMenu';

/** Square (or round, for artists / wide for videos) card with a hover play button. */
export function MediaCard({ item, priority }: { item: MusicItem; priority?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<MenuPoint | null>(null);
  const isTrack = item.type === 'song' || item.type === 'video';
  const isCurrent = usePlayerStore((s) => isTrack && s.currentTrack?.videoId === (item as { videoId: string }).videoId);
  const isPlaying = usePlayerStore((s) => s.isPlaying) && isCurrent;
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const href = itemHref(item);
  const round = item.type === 'artist';
  const wide = item.type === 'video';
  const title = itemTitle(item);

  const onPlay = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isCurrent) return togglePlay();
    setBusy(true);
    await playItem(item);
    setBusy(false);
  };

  return (
    <div
      className={`card${round ? ' artist' : ''}`}
      onContextMenu={(e) => {
        if (!isTrack) return;
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <div className={`card-art${round ? ' round' : ''}${wide ? ' wide' : ''}`}>
        <Artwork src={item.thumbnailUrl} seed={itemKey(item)} alt="" eager={priority} icon={round ? <MicVocal size={28} /> : undefined} />
        <button type="button" className="card-play" data-on={isCurrent || busy} onClick={onPlay} aria-label={isPlaying ? 'Pause' : `Play ${title}`}>
          {busy ? <span className="spinner" /> : isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />}
        </button>
      </div>
      <div style={{ minWidth: 0, width: '100%' }}>
        <div className="card-title" title={title}>{title}</div>
        <div className="card-sub">
          {isTrack ? (
            <>
              {item.type === 'video' ? 'Video • ' : ''}
              <ArtistLinks track={item} max={2} />
            </>
          ) : (
            itemSubtitle(item)
          )}
        </div>
      </div>
      {href ? (
        <Link href={href} className="card-link" aria-label={title} />
      ) : (
        <button
          type="button"
          className="card-link"
          aria-label={`Play ${title}`}
          onClick={onPlay}
          onKeyDown={(e) => {
            if (e.key === 'ContextMenu') setMenu(pointFrom(e.currentTarget, false));
          }}
        />
      )}
      {menu && isTrack && <TrackMenu at={menu} onClose={() => setMenu(null)} tracks={[toTrackFromItem(item)]} />}
    </div>
  );
}
