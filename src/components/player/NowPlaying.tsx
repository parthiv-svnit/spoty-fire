'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import {
  ChevronDown, FileText, ListMusic, MicVocal, MoreHorizontal, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Sparkles, Trash2,
} from 'lucide-react';
import { usePlayerStore } from '@/store/playerStore';
import { setLocalPause } from '@/lib/syncClient';
import { api } from '@/lib/apiClient';
import { useTint } from '@/hooks/useTint';
import { useSwipe } from '@/hooks/useSwipe';
import { Artwork } from '@/components/ui/Artwork';
import { pointFrom, type MenuPoint } from '@/components/ui/Menu';
import { ArtistLinks } from '@/components/music/ArtistLinks';
import { LikeButton } from '@/components/music/LikeButton';
import { MediaCard } from '@/components/music/MediaCard';
import { TrackMenu } from '@/components/music/TrackMenu';
import { TrackViews } from '@/components/music/TrackViews';
import { openCredits } from '@/components/music/CreditsDialog';
import { itemKey, toTrackFromItem } from '@/lib/music/client';
import { skipNext, skipPrev, startRadio, toggleRoomPlayback } from '@/lib/playback';
import type { Shelf, Track } from '@/lib/music/types';
import { SeekBar, formatTime } from './SeekBar';
import { Visualizer } from './Visualizer';
import { Lyrics } from './SyncedLyrics';
import { QueueRow, UpNext } from './UpNext';
import { VolumeControl } from './PersistentPlayer';
import { useNowPlaying, type NowPlayingTab } from './nowPlayingStore';

/** Open / close slide: same duration and curve both ways. */
const NP_MS = 320;
const NP_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

interface Props {
  displayTime: number;
  duration: number;
  onSeek: (t: number) => void;
  blocked: boolean;
  buffering: boolean;
  onPlayPause: () => void;
}

function Related({ track }: { track: Track }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ['related', track.videoId],
    queryFn: () => api<{ shelves: Shelf[] }>(`/api/music/related?videoId=${encodeURIComponent(track.videoId)}`),
    staleTime: 30 * 60_000,
  });
  if (isPending) return <div style={{ padding: 16 }}><div className="sk" style={{ height: 240 }} /></div>;
  if (isError || !data?.shelves.length) return <div className="empty"><p>Nothing related found.</p></div>;
  return (
    <div style={{ padding: '4px 6px 10px' }}>
      {data.shelves.slice(0, 5).map((shelf) => {
        const tracks = shelf.items.filter((i) => i.type === 'song' || i.type === 'video');
        return (
          <div key={shelf.title} style={{ marginBottom: 22 }}>
            <div className="q-head" style={{ paddingLeft: 4 }}>{shelf.title}</div>
            {tracks.length >= shelf.items.length * 0.7 ? (
              tracks.slice(0, 8).map((t) => {
                const tr = toTrackFromItem(t as Track);
                return <QueueRow key={itemKey(t)} track={tr} onPlay={() => void startRadio(tr)} />;
              })
            ) : (
              <div className="card-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 14 }}>
                {shelf.items.slice(0, 6).map((item) => <MediaCard key={itemKey(item)} item={item} />)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function NowPlaying({ displayTime, duration, onSeek, blocked, buffering, onPlayPause }: Props) {
  const { hide, tab, setTab, sheet, setSheet } = useNowPlaying(
    useShallow((s) => ({ hide: s.hide, tab: s.tab, setTab: s.setTab, sheet: s.sheet, setSheet: s.setSheet })),
  );
  const { currentTrack, isPlaying, isShuffle, repeatMode, isGuest, localPaused, canControl, queueSource, toggleShuffle, cycleRepeatMode } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack, isPlaying: s.isPlaying, isShuffle: s.isShuffle, repeatMode: s.repeatMode, queueSource: s.queueSource,
      isGuest: Boolean(s.sync.sessionId && !s.sync.isHost), localPaused: s.sync.localPaused,
      // Guests skip / seek / pause the room only with the host's permission.
      canControl: !(s.sync.sessionId && !s.sync.isHost) || s.sync.perms.playback,
      toggleShuffle: s.toggleShuffle, cycleRepeatMode: s.cycleRepeatMode,
    })),
  );
  const [menu, setMenu] = useState<MenuPoint | null>(null);
  const [closing, setClosing] = useState(false);
  // Render the heavy side panel once the slide-in has finished, so the animation stays smooth.
  const [panelReady, setPanelReady] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setPanelReady(true), NP_MS - 40);
    return () => window.clearTimeout(t);
  }, []);
  const rootRef = useRef<HTMLDivElement>(null);
  const artRef = useRef<HTMLDivElement>(null);
  const tint = useTint(currentTrack?.thumbnailUrl);

  /** Slide the view away, then unmount it. */
  const close = () => {
    if (closing) return;
    setClosing(true);
    const el = rootRef.current;
    if (el) {
      // The mirror of the opening slide; continues from wherever a drag left it.
      el.style.animation = 'none';
      el.style.transition = `transform ${NP_MS}ms ${NP_EASE}`;
      el.style.transform = 'translate3d(0, 100%, 0)';
    }
    window.setTimeout(hide, NP_MS);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.menu, .overlay')) return;
      const s = useNowPlaying.getState();
      if (s.sheet && window.matchMedia('(max-width: 760px)').matches) s.setSheet(false);
      else hide();
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [hide]);

  useEffect(() => {
    if (!currentTrack) hide();
  }, [currentTrack, hide]);

  // Navigating (e.g. "Go to artist" from the menu) closes the full-screen view.
  const pathname = usePathname();
  const firstPath = useRef(pathname);
  useEffect(() => {
    if (pathname !== firstPath.current) hide();
  }, [pathname, hide]);

  // Phones: drag the header / artwork down to close; swipe the artwork for next / previous.
  const dragDown = useSwipe({ follow: 'down', target: () => rootRef.current, onDown: close, threshold: 70 });
  const artSwipe = useSwipe({
    follow: 'x',
    target: () => artRef.current,
    onLeft: () => canControl && skipNext(),
    onRight: () => canControl && skipPrev(),
    onDown: close,
  });
  const sheetSwipe = useSwipe({ onDown: () => setSheet(false), threshold: 50 });

  if (!currentTrack) return null;
  const playing = isPlaying && !(isGuest && localPaused);
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat;
  const TABS: { id: NowPlayingTab; label: string; icon: React.ReactNode }[] = [
    { id: 'queue', label: 'Up next', icon: <ListMusic size={18} /> },
    { id: 'lyrics', label: 'Lyrics', icon: <MicVocal size={18} /> },
    { id: 'related', label: 'Related', icon: <Sparkles size={18} /> },
  ];

  return (
    <div
      ref={rootRef}
      className="np"
      data-closing={closing}
      data-playing={playing}
      role="dialog"
      aria-modal="true"
      aria-label="Now playing"
      style={{ ['--tint' as string]: tint }}
    >
      <div className="np-bg" key={currentTrack.thumbnailUrl} style={{ backgroundImage: `url("${currentTrack.thumbnailUrl}")` }} />
      <div className="np-top" {...dragDown.handlers}>
        <span className="np-grabber" aria-hidden="true" />
        <button type="button" className="round-btn" onClick={close} aria-label="Close now playing" title="Close (Esc)">
          <ChevronDown size={22} />
        </button>
        <div className="np-from">
          <small>{isGuest ? 'Listening together' : 'Playing from'}</small>
          <b className="truncate">{isGuest ? 'Host’s room' : queueSource ?? 'Your queue'}</b>
        </div>
        <button type="button" className="round-btn" onClick={(e) => setMenu(pointFrom(e.currentTarget))} aria-label="More options">
          <MoreHorizontal size={20} />
        </button>
      </div>

      <div className="np-grid">
        <div className="np-left">
          <div className="np-art-wrap" ref={artRef} {...artSwipe.handlers}>
            <Artwork src={currentTrack.thumbnailUrl} seed={currentTrack.videoId} className="np-art" eager key={currentTrack.videoId} />
          </div>
          <div className="np-info">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="np-title" key={currentTrack.videoId}>
                {currentTrack.album?.id ? <Link href={`/album/${currentTrack.album.id}`} onClick={hide}>{currentTrack.title}</Link> : currentTrack.title}
              </div>
              <div className="np-artist" onClick={(e) => (e.target as HTMLElement).closest('a') && hide()}>
                <ArtistLinks track={currentTrack} />
                {currentTrack.album?.name && currentTrack.album.name !== currentTrack.title && <span className="subtle hide-xs"> • {currentTrack.album.name}</span>}
              </div>
              <div className="np-meta">
                <TrackViews track={currentTrack} className="np-views" />
                <button type="button" className="np-credits" onClick={() => openCredits(currentTrack)}>
                  <FileText size={13} /> Credits
                </button>
              </div>
            </div>
            <LikeButton track={currentTrack} size={24} className="icon-btn lg" />
          </div>
          <div className="np-controls">
            <div className="np-vis" aria-hidden="true">
              <Visualizer playing={playing && !buffering} seed={currentTrack.videoId} bars={56} tint={tint} />
            </div>
            <div className="progress np-progress">
              <SeekBar value={displayTime} max={duration} onCommit={onSeek} disabled={!canControl} label="Seek" live={playing} />
              <div className="np-times">
                <span className="time">{formatTime(displayTime)}</span>
                <span className="time">{formatTime(duration)}</span>
              </div>
            </div>
            <div className="np-buttons">
              <button type="button" className="icon-btn" data-on={isShuffle} onClick={toggleShuffle} disabled={isGuest} aria-label="Shuffle" aria-pressed={isShuffle}><Shuffle size={20} /></button>
              <button type="button" className="icon-btn lg" onClick={skipPrev} disabled={!canControl} aria-label="Previous"><SkipBack size={26} fill="currentColor" /></button>
              <button type="button" className="play-main" data-pulse={blocked} onClick={onPlayPause} aria-label={blocked ? 'Tap to start audio' : playing ? 'Pause' : 'Play'}>
                {buffering ? <span className="spinner" style={{ width: 26, height: 26 }} /> : playing && !blocked ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" style={{ marginLeft: 3 }} />}
              </button>
              <button type="button" className="icon-btn lg" onClick={skipNext} disabled={!canControl} aria-label="Next"><SkipForward size={26} fill="currentColor" /></button>
              <button type="button" className="icon-btn" data-on={repeatMode !== 'off'} onClick={cycleRepeatMode} disabled={isGuest} aria-label={`Repeat: ${repeatMode}`}><RepeatIcon size={20} /></button>
            </div>
            <div className="np-extra">
              <span className="hide-xs"><VolumeControl width={160} /></span>
              {isGuest && (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setLocalPause(!localPaused)}>
                  {localPaused ? 'Resume on this device' : 'Pause on this device'}
                </button>
              )}
              {isGuest && canControl && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={toggleRoomPlayback} title="Play / pause for everyone in the room">
                  {isPlaying ? 'Pause room' : 'Play room'}
                </button>
              )}
            </div>
          </div>
          {/* Phones: tabs open a bottom sheet over the player */}
          <div className="np-mtabs" role="tablist" aria-label="Now playing panels">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={sheet && tab === t.id} data-active={sheet && tab === t.id} onClick={() => setTab(t.id)}>
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="np-right" data-sheet={sheet}>
          <div className="np-sheet-head" {...sheetSwipe.handlers}>
            <span className="np-grabber" aria-hidden="true" />
            <div className="np-sheet-track">
              <Artwork src={currentTrack.thumbnailUrl} seed={currentTrack.videoId} style={{ width: 40, height: 40, borderRadius: 6 }} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="truncate" style={{ fontWeight: 700, fontSize: '0.9rem' }}>{currentTrack.title}</div>
                <div className="truncate subtle small">{currentTrack.channelTitle}</div>
              </div>
              <button type="button" className="play-main" style={{ width: 38, height: 38 }} onClick={onPlayPause} aria-label={playing ? 'Pause' : 'Play'}>
                {playing && !blocked ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />}
              </button>
              <button type="button" className="icon-btn" onClick={() => setSheet(false)} aria-label="Back to player"><ChevronDown size={22} /></button>
            </div>
          </div>
          <div className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="tab" data-active={tab === t.id} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="np-panel" role="tabpanel" data-lyrics-scroll data-tab={tab} key={tab}>
            {panelReady && tab === 'queue' && <UpNext />}
            {panelReady && tab === 'lyrics' && <Lyrics track={currentTrack} live />}
            {panelReady && tab === 'related' && <Related track={currentTrack} />}
          </div>
        </div>
      </div>
      {menu && (
        <TrackMenu
          at={menu}
          onClose={() => setMenu(null)}
          tracks={[currentTrack]}
          extra={isGuest ? [] : [{ label: 'Clear queue', icon: <Trash2 size={18} />, onSelect: () => usePlayerStore.getState().clearQueue() }]}
        />
      )}
    </div>
  );
}
