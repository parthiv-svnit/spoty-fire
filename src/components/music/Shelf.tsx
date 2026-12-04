'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MusicItem, Shelf as ShelfData, TrackItem } from '@/lib/music/types';
import { itemKey } from '@/lib/music/client';
import { MediaCard } from './MediaCard';
import { QuickPicks } from './QuickPicks';

interface Props {
  title: string;
  strapline?: string;
  moreHref?: string;
  children: ReactNode;
  /** card width, e.g. 184 / 280 for videos */
  cardWidth?: number;
}

/** Horizontally scrolling row with arrow buttons (desktop) and snap scrolling (touch). */
export function ShelfRow({ title, strapline, moreHref, children, cardWidth = 184 }: Props) {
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

  const scroll = (dir: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };

  return (
    <section className="section shelf">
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
      <div ref={ref} className="shelf-track" style={{ ['--card-w' as string]: `${cardWidth}px` }}>
        {children}
      </div>
    </section>
  );
}

/** Render a catalogue shelf: songs → quick-pick grid, videos → wide cards, others → cards. */
/** Trending / chart shelves of songs or music videos read best as a song list. */
export function isTrackListShelf(shelf: ShelfData) {
  if (!/trending|top songs|chart/i.test(shelf.title)) return false;
  const tracks = shelf.items.filter((i) => i.type === 'song' || i.type === 'video').length;
  return tracks >= 6 && tracks >= shelf.items.length * 0.8;
}

export function CatalogueShelf({ shelf, first }: { shelf: ShelfData; first?: boolean }) {
  const songs = shelf.items.filter((i): i is TrackItem => i.type === 'song');
  if (isTrackListShelf(shelf)) {
    const tracks = shelf.items.filter((i): i is TrackItem => i.type === 'song' || i.type === 'video');
    return <QuickPicks title={shelf.title} strapline={shelf.strapline} tracks={tracks} moreHref={shelf.moreHref} />;
  }
  if (songs.length >= 6 && songs.length >= shelf.items.length * 0.8) {
    return <QuickPicks title={shelf.title} strapline={shelf.strapline} tracks={songs} moreHref={shelf.moreHref} />;
  }
  const videos = shelf.items.every((i) => i.type === 'video');
  return (
    <ShelfRow title={shelf.title} strapline={shelf.strapline} moreHref={shelf.moreHref} cardWidth={videos ? 300 : 184}>
      {shelf.items.map((item: MusicItem, i) => (
        <MediaCard key={itemKey(item)} item={item} priority={first && i < 6} />
      ))}
    </ShelfRow>
  );
}
