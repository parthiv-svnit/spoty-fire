'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, MoreHorizontal, Play } from 'lucide-react';
import { Artwork } from '@/components/ui/Artwork';
import { pointFrom, type MenuPoint } from '@/components/ui/Menu';
import { usePlayerStore } from '@/store/playerStore';
import { startRadio } from '@/lib/playback';
import type { Track } from '@/lib/music/types';
import { ArtistLinks } from './ArtistLinks';
import { Equalizer } from './TrackList';
import { TrackMenu } from './TrackMenu';
import { LikeButton } from './LikeButton';
import { TrackViews } from './TrackViews';

function QuickItem({ track }: { track: Track }) {
  const [menu, setMenu] = useState<MenuPoint | null>(null);
  const isCurrent = usePlayerStore((s) => s.currentTrack?.videoId === track.videoId);
  const isPlaying = usePlayerStore((s) => s.isPlaying) && isCurrent;
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const play = () => (isCurrent ? togglePlay() : void startRadio(track));
  return (
    <div
      className="quick-item"
      data-menu={Boolean(menu)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <Artwork src={track.thumbnailUrl} seed={track.videoId} className="tl-art" style={{ borderRadius: 6 }}>
        <button type="button" className="tl-art-play" onClick={play} aria-label={`Play ${track.title}`} style={isCurrent ? { opacity: 1 } : undefined}>
          {isCurrent ? <Equalizer paused={!isPlaying} /> : <Play size={18} fill="currentColor" />}
        </button>
      </Artwork>
      <button type="button" onClick={play} style={{ minWidth: 0, textAlign: 'left', flex: 1 }} aria-label={`Play ${track.title}`}>
        <div className="tl-title" style={isCurrent ? { color: 'var(--brand)' } : undefined}>
          <span>{track.title}</span>
          {track.explicit && <span className="explicit">E</span>}
        </div>
        <div className="tl-sub" onClick={(e) => e.stopPropagation()}>
          <ArtistLinks track={track} max={2} />
          {track.album?.name && track.album.name !== track.title ? (
            <span className="hide-xs"> • {track.album.id ? <Link href={`/album/${track.album.id}`}>{track.album.name}</Link> : track.album.name}</span>
          ) : null}
          <TrackViews track={track} prefix=" • " />
        </div>
      </button>
      <div className="end">
        <LikeButton track={track} />
        <button type="button" className="icon-btn sm" aria-label="More options" onClick={(e) => setMenu(pointFrom(e.currentTarget))}>
          <MoreHorizontal size={18} />
        </button>
      </div>
      {menu && <TrackMenu at={menu} onClose={() => setMenu(null)} tracks={[track]} />}
    </div>
  );
}

/** YouTube Music style "Quick picks": songs laid out in columns of four. */
export function QuickPicks({ title, strapline, tracks, moreHref }: { title: string; strapline?: string; tracks: Track[]; moreHref?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setEdges({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 });
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);
  const scroll = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.9, behavior: 'smooth' });
  return (
    <section className="section">
      <div className="section-head">
        <div style={{ minWidth: 0 }}>
          {strapline && <div className="strap">{strapline}</div>}
          <h2 className="truncate">{title}</h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {moreHref && <Link href={moreHref} className="see-all">Show all</Link>}
          {!(edges.start && edges.end) && (
            <div className="shelf-arrows">
              <button type="button" className="round-btn" onClick={() => scroll(-1)} disabled={edges.start} aria-label="Scroll left"><ChevronLeft size={18} /></button>
              <button type="button" className="round-btn" onClick={() => scroll(1)} disabled={edges.end} aria-label="Scroll right"><ChevronRight size={18} /></button>
            </div>
          )}
        </div>
      </div>
      <div ref={ref} className="quick-grid">
        {tracks.map((t) => <QuickItem key={t.videoId} track={t} />)}
      </div>
    </section>
  );
}
