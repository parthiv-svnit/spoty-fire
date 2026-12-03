'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import {
  ChevronDown, GripVertical, ListX, MicVocal, MoreHorizontal, Pause, Play, Radio, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Trash2, X,
} from 'lucide-react';
import { usePlayerStore } from '@/store/playerStore';
import { setLocalPause } from '@/lib/syncClient';
import { api } from '@/lib/apiClient';
import { useTint } from '@/hooks/useTint';
import { Artwork } from '@/components/ui/Artwork';
import { pointFrom, type MenuPoint } from '@/components/ui/Menu';
import { ArtistLinks } from '@/components/music/ArtistLinks';
import { LikeButton } from '@/components/music/LikeButton';
import { MediaCard } from '@/components/music/MediaCard';
import { TrackMenu } from '@/components/music/TrackMenu';
import { Equalizer } from '@/components/music/TrackList';
import { itemKey, toTrackFromItem, formatDuration } from '@/lib/music/client';
import { startRadio } from '@/lib/playback';
import type { LyricsResult, Shelf, Track } from '@/lib/music/types';
import { SeekBar, formatTime } from './SeekBar';
import { Visualizer } from './Visualizer';
import { VolumeControl } from './PersistentPlayer';
import { useNowPlaying, type NowPlayingTab } from './nowPlayingStore';

interface Props {
  displayTime: number;
  duration: number;
  onSeek: (t: number) => void;
  blocked: boolean;
  buffering: boolean;
  onPlayPause: () => void;
}

function QueueRow({
  track, index, current, onPlay, onRemove, draggable, dragging, onDragStart, onDragOver, onDrop, isDropTarget,
}: {
  track: Track;
  index?: number;
  current?: boolean;
  onPlay?: () => void;
  onRemove?: () => void;
  draggable?: boolean;
  dragging?: boolean;
  onDragStart?: () => void;
  onDragOver?: () => void;
  onDrop?: () => void;
  isDropTarget?: boolean;
}) {
  const [menu, setMenu] = useState<MenuPoint | null>(null);
  const isPlaying = usePlayerStore((s) => s.isPlaying && !s.sync.localPaused);
  return (
    <div
      className="q-row"
      data-current={current}
      data-drop={isDropTarget}
      draggable={draggable}
      style={dragging ? { opacity: 0.4 } : undefined}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        onDragStart?.();
      }}
      onDragOver={(e) => {
        if (!draggable) return;
        e.preventDefault();
        onDragOver?.();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop?.();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {draggable ? <GripVertical size={16} className="grip" /> : index !== undefined ? <span className="subtle tabular" style={{ width: 16, textAlign: 'center', fontSize: '0.78rem' }}>{index + 1}</span> : null}
      <Artwork src={track.thumbnailUrl} seed={track.videoId} style={{ width: 44, height: 44, borderRadius: 6 }}>
        {current && (
          <span className="tl-art-play" style={{ opacity: 1 }}>
            <Equalizer paused={!isPlaying} />
          </span>
        )}
      </Artwork>
      <button type="button" onClick={onPlay} disabled={!onPlay} style={{ flex: 1, minWidth: 0, textAlign: 'left', cursor: onPlay ? 'pointer' : 'default' }}>
        <div className="tl-title" style={current ? { color: 'var(--brand)' } : undefined}><span>{track.title}</span></div>
        <div className="tl-sub">{track.channelTitle}</div>
      </button>
      <span className="subtle small tabular">{formatDuration(track.duration)}</span>
      <div className="q-actions">
        {onRemove && (
          <button type="button" className="icon-btn sm" onClick={onRemove} aria-label={`Remove ${track.title} from queue`} title="Remove">
            <X size={16} />
          </button>
        )}
        <button type="button" className="icon-btn sm" aria-label="More options" onClick={(e) => setMenu(pointFrom(e.currentTarget))}>
          <MoreHorizontal size={16} />
        </button>
      </div>
      {menu && <TrackMenu at={menu} onClose={() => setMenu(null)} tracks={[track]} />}
    </div>
  );
}

function UpNext() {
  const { currentTrack, queue, autoQueue, autoplay, isGuest, queueSource, playFromQueue, playFromAutoQueue, removeFromQueue, reorderQueue, clearQueue, toggleAutoplay } =
    usePlayerStore(
      useShallow((s) => ({
        currentTrack: s.currentTrack, queue: s.queue, autoQueue: s.autoQueue, autoplay: s.autoplay, queueSource: s.queueSource,
        isGuest: Boolean(s.sync.sessionId && !s.sync.isHost),
        playFromQueue: s.playFromQueue, playFromAutoQueue: s.playFromAutoQueue, removeFromQueue: s.removeFromQueue,
        reorderQueue: s.reorderQueue, clearQueue: s.clearQueue, toggleAutoplay: s.toggleAutoplay,
      })),
    );
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  if (isGuest) {
    return (
      <div style={{ padding: '8px 4px' }}>
        <div className="q-head">Now playing in the room</div>
        {currentTrack ? <QueueRow track={currentTrack} current /> : <p className="small" style={{ padding: 10 }}>Waiting for the host to play something…</p>}
        <p className="small subtle" style={{ padding: '12px 10px' }}>The host controls the queue. You can pause or change the volume on this device anytime.</p>
      </div>
    );
  }

  return (
    <div>
      {currentTrack && (
        <>
          <div className="q-head">Now playing{queueSource ? <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 600 }} className="truncate">&nbsp;· {queueSource}</span> : null}</div>
          <QueueRow track={currentTrack} current />
        </>
      )}
      <div className="q-head">
        <span>Next in queue {queue.length > 0 && <span className="subtle">({queue.length})</span>}</span>
        {queue.length > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearQueue} style={{ textTransform: 'none', letterSpacing: 0 }}>
            <ListX size={15} /> Clear
          </button>
        )}
      </div>
      {queue.length === 0 && <p className="small subtle" style={{ padding: '4px 10px 8px' }}>Add songs with “Play next” or “Add to queue”.</p>}
      {queue.map((t, i) => (
        <QueueRow
          key={`${t.videoId}-${i}`}
          track={t}
          draggable
          dragging={drag === i}
          isDropTarget={over === i && drag !== null && drag !== i}
          onDragStart={() => setDrag(i)}
          onDragOver={() => setOver(i)}
          onDrop={() => {
            if (drag !== null) reorderQueue(drag, i);
            setDrag(null);
            setOver(null);
          }}
          onPlay={() => playFromQueue(i)}
          onRemove={() => removeFromQueue(i)}
        />
      ))}
      <div className="q-head" style={{ marginTop: 10 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Radio size={14} /> Autoplay · similar songs</span>
        <button type="button" className="switch" role="switch" aria-checked={autoplay} aria-label="Autoplay similar songs" onClick={toggleAutoplay} />
      </div>
      {autoplay ? (
        autoQueue.length ? (
          autoQueue.slice(0, 25).map((t, i) => <QueueRow key={`a-${t.videoId}`} track={t} onPlay={() => playFromAutoQueue(i)} />)
        ) : (
          <p className="small subtle" style={{ padding: '4px 10px' }}>Similar songs will appear here.</p>
        )
      ) : (
        <p className="small subtle" style={{ padding: '4px 10px' }}>When your queue ends, playback stops.</p>
      )}
    </div>
  );
}

function Lyrics({ track }: { track: Track }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ['lyrics', track.videoId],
    queryFn: () => api<LyricsResult>(`/api/music/lyrics?videoId=${encodeURIComponent(track.videoId)}`),
    staleTime: Infinity,
  });
  if (isPending) {
    return (
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {Array.from({ length: 9 }).map((_, i) => <div key={i} className="sk" style={{ height: 22, width: `${60 + ((i * 17) % 35)}%` }} />)}
      </div>
    );
  }
  if (isError || !data?.lyrics) {
    return (
      <div className="empty">
        <div className="empty-icon"><MicVocal size={26} /></div>
        <h3>No lyrics for this song</h3>
        <p>{isError ? 'Lyrics couldn’t be loaded right now.' : 'Lyrics aren’t available for this track yet.'}</p>
      </div>
    );
  }
  return (
    <>
      <div className="lyrics">{data.lyrics}</div>
      {data.source && <div className="lyrics-src">{data.source}</div>}
    </>
  );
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
  const { hide, tab, setTab } = useNowPlaying(useShallow((s) => ({ hide: s.hide, tab: s.tab, setTab: s.setTab })));
  const { currentTrack, isPlaying, isShuffle, repeatMode, isGuest, localPaused, queueSource, playNext, playPrev, toggleShuffle, cycleRepeatMode } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack, isPlaying: s.isPlaying, isShuffle: s.isShuffle, repeatMode: s.repeatMode, queueSource: s.queueSource,
      isGuest: Boolean(s.sync.sessionId && !s.sync.isHost), localPaused: s.sync.localPaused,
      playNext: s.playNext, playPrev: s.playPrev, toggleShuffle: s.toggleShuffle, cycleRepeatMode: s.cycleRepeatMode,
    })),
  );
  const [menu, setMenu] = useState<MenuPoint | null>(null);
  const tint = useTint(currentTrack?.thumbnailUrl);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.menu, .overlay')) hide();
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

  if (!currentTrack) return null;
  const playing = isPlaying && !(isGuest && localPaused);
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat;
  const TABS: { id: NowPlayingTab; label: string }[] = [
    { id: 'queue', label: 'Up next' },
    { id: 'lyrics', label: 'Lyrics' },
    { id: 'related', label: 'Related' },
  ];

  return (
    <div className="np" role="dialog" aria-modal="true" aria-label="Now playing" style={{ ['--tint' as string]: tint }}>
      <div className="np-bg" style={{ backgroundImage: `url("${currentTrack.thumbnailUrl}")` }} />
      <div className="np-top">
        <button type="button" className="round-btn" onClick={hide} aria-label="Close now playing" title="Close (Esc)">
          <ChevronDown size={22} />
        </button>
        <div className="np-from">
          <small>{isGuest ? 'Listening together' : 'Playing from'}</small>
          <b className="truncate" style={{ display: 'block', maxWidth: '50vw' }}>{isGuest ? 'Host’s room' : queueSource ?? 'Your queue'}</b>
        </div>
        <button type="button" className="round-btn" onClick={(e) => setMenu(pointFrom(e.currentTarget))} aria-label="More options">
          <MoreHorizontal size={20} />
        </button>
      </div>

      <div className="np-grid">
        <div className="np-left">
          <Artwork src={currentTrack.thumbnailUrl} seed={currentTrack.videoId} className="np-art" eager />
          <div className="np-info">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="np-title">{currentTrack.album?.id ? <Link href={`/album/${currentTrack.album.id}`} onClick={hide}>{currentTrack.title}</Link> : currentTrack.title}</div>
              <div className="np-artist" onClick={(e) => (e.target as HTMLElement).closest('a') && hide()}>
                <ArtistLinks track={currentTrack} />
                {currentTrack.album?.name && currentTrack.album.name !== currentTrack.title && <span className="subtle"> • {currentTrack.album.name}</span>}
              </div>
            </div>
            <LikeButton track={currentTrack} size={24} className="icon-btn lg" />
          </div>
          <div className="np-controls">
            <div style={{ height: 34, opacity: 0.6 }}>
              <Visualizer playing={playing && !buffering} seed={currentTrack.videoId} bars={56} tint={tint} />
            </div>
            <div className="progress" style={{ maxWidth: 'none' }}>
              <span className="time">{formatTime(displayTime)}</span>
              <SeekBar value={displayTime} max={duration} onCommit={onSeek} disabled={isGuest} label="Seek" />
              <span className="time">{formatTime(duration)}</span>
            </div>
            <div className="np-buttons">
              <button type="button" className="icon-btn" data-on={isShuffle} onClick={toggleShuffle} disabled={isGuest} aria-label="Shuffle" aria-pressed={isShuffle}><Shuffle size={20} /></button>
              <button type="button" className="icon-btn lg" onClick={playPrev} disabled={isGuest} aria-label="Previous"><SkipBack size={26} fill="currentColor" /></button>
              <button type="button" className="play-main" data-pulse={blocked} onClick={onPlayPause} aria-label={blocked ? 'Tap to start audio' : playing ? 'Pause' : 'Play'}>
                {buffering ? <span className="spinner" style={{ width: 26, height: 26 }} /> : playing && !blocked ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" style={{ marginLeft: 3 }} />}
              </button>
              <button type="button" className="icon-btn lg" onClick={() => playNext()} disabled={isGuest} aria-label="Next"><SkipForward size={26} fill="currentColor" /></button>
              <button type="button" className="icon-btn" data-on={repeatMode !== 'off'} onClick={cycleRepeatMode} disabled={isGuest} aria-label={`Repeat: ${repeatMode}`}><RepeatIcon size={20} /></button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10 }}>
              <VolumeControl width={160} />
              {isGuest && (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setLocalPause(!localPaused)}>
                  {localPaused ? 'Resume on this device' : 'Pause on this device'}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="np-right">
          <div className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="tab" data-active={tab === t.id} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="np-panel" role="tabpanel">
            {tab === 'queue' && <UpNext />}
            {tab === 'lyrics' && <Lyrics track={currentTrack} />}
            {tab === 'related' && <Related track={currentTrack} />}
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
