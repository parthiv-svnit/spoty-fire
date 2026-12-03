'use client';

import { useState, type ReactNode } from 'react';
import { MoreHorizontal, Pause, Play, Shuffle } from 'lucide-react';
import { pointFrom, type MenuEntry, type MenuPoint } from '@/components/ui/Menu';
import { usePlayerStore } from '@/store/playerStore';
import type { Track } from '@/lib/music/types';
import { TrackMenu } from './TrackMenu';

interface HeroProps {
  tint: string;
  art: ReactNode;
  kind: ReactNode;
  title: string;
  meta?: ReactNode;
  description?: string | null;
}

export function Hero({ tint, art, kind, title, meta, description }: HeroProps) {
  return (
    <header className="hero fade-in" style={{ ['--tint' as string]: tint }}>
      {art}
      <div className="hero-body">
        <div className="hero-kind">{kind}</div>
        <h1 className={`hero-title${title.length > 28 ? ' long' : ''}`}>{title}</h1>
        {description && <p className="hero-desc">{description}</p>}
        {meta && <div className="hero-meta">{meta}</div>}
      </div>
    </header>
  );
}

interface ActionsProps {
  tracks: Track[];
  source: string;
  onPlay: () => void;
  onShuffle?: () => void;
  extra?: ReactNode;
  menuTitle?: string;
  menuExtra?: MenuEntry[];
}

/** Play / shuffle / add-all / more — the action row under a hero. */
export function ActionsBar({ tracks, source, onPlay, onShuffle, extra, menuTitle, menuExtra }: ActionsProps) {
  const [menu, setMenu] = useState<MenuPoint | null>(null);
  const queueSource = usePlayerStore((s) => s.queueSource);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const playingThis = queueSource === source && isPlaying;
  return (
    <div className="actions-bar">
      <button
        type="button"
        className="play-fab"
        onClick={() => (queueSource === source ? togglePlay() : onPlay())}
        disabled={!tracks.length}
        aria-label={playingThis ? 'Pause' : 'Play'}
      >
        {playingThis ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" style={{ marginLeft: 3 }} />}
      </button>
      {onShuffle && (
        <button type="button" className="icon-btn" onClick={onShuffle} disabled={!tracks.length} aria-label="Shuffle play" title="Shuffle play">
          <Shuffle size={22} />
        </button>
      )}
      {extra}
      <button type="button" className="icon-btn" onClick={(e) => setMenu(pointFrom(e.currentTarget, false))} disabled={!tracks.length} aria-label="More options" title="More options">
        <MoreHorizontal size={24} />
      </button>
      {menu && <TrackMenu at={menu} onClose={() => setMenu(null)} tracks={tracks} title={menuTitle} extra={menuExtra} />}
    </div>
  );
}
