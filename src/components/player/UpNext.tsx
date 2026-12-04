'use client';

import { memo, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { EyeOff, GripVertical, ListX, Lock, MoreHorizontal, Radio, Unlock, X } from 'lucide-react';
import { usePlayerStore, type QueuePos, type RoomPerms } from '@/store/playerStore';
import { sendGuestAction } from '@/lib/syncClient';
import { Artwork } from '@/components/ui/Artwork';
import { pointFrom, type MenuPoint } from '@/components/ui/Menu';
import { TrackMenu } from '@/components/music/TrackMenu';
import { TrackViews } from '@/components/music/TrackViews';
import { Equalizer } from '@/components/music/TrackList';
import { formatDuration } from '@/lib/music/client';
import type { Track } from '@/lib/music/types';

interface RowProps {
  track: Track;
  current?: boolean;
  onPlay?: () => void;
  onRemove?: () => void;
  /** pointer-down on the drag handle */
  onGrab?: (e: ReactPointerEvent<HTMLElement>) => void;
  /** drag-and-drop identity (list + index) */
  pos?: QueuePos;
  /** stable row identity (for animations) */
  rowKey?: string;
  /** keep the grip's space without a grip (aligns the current row with the others) */
  gripSpace?: boolean;
}

export const QueueRow = memo(function QueueRow({ track, current, onPlay, onRemove, onGrab, pos, rowKey, gripSpace }: RowProps) {
  const [menu, setMenu] = useState<MenuPoint | null>(null);
  const isPlaying = usePlayerStore((s) => s.isPlaying && !s.sync.localPaused);
  return (
    <div
      className="q-row"
      data-current={current}
      data-row={rowKey ? '' : undefined}
      data-dnd={pos ? '' : undefined}
      data-list={pos?.list}
      data-index={pos?.index}
      data-key={rowKey}
      aria-current={current || undefined}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {onGrab ? (
        <span className="grip" onPointerDown={onGrab} aria-label={`Drag to reorder ${track.title}`} role="button" tabIndex={-1}>
          <GripVertical size={16} />
        </span>
      ) : gripSpace ? (
        <span className="grip grip-space" aria-hidden="true" />
      ) : null}
      <Artwork src={track.thumbnailUrl} seed={track.videoId} style={{ width: 44, height: 44, borderRadius: 6 }}>
        {current && (
          <span className="tl-art-play" style={{ opacity: 1 }}>
            <Equalizer paused={!isPlaying} />
          </span>
        )}
      </Artwork>
      <button type="button" onClick={onPlay} disabled={!onPlay} className="q-main">
        <div className="tl-title"><span>{track.title}</span></div>
        <div className="tl-sub">{track.channelTitle}<TrackViews track={track} prefix=" • " /></div>
      </button>
      <span className="subtle small tabular q-dur">{formatDuration(track.duration)}</span>
      <div className="q-actions">
        {onRemove && (
          <button type="button" className="icon-btn sm" onClick={onRemove} aria-label={`Remove ${track.title}`} title="Remove">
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
});

const SHOW_PAST = 40;
const SHOW_AUTO = 30;
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

type Row =
  | { kind: 'track'; key: string; track: Track; pos: QueuePos | null; current: boolean }
  | { kind: 'sep'; key: string };

/** What the list can change; a missing op = not allowed (no grip / click / button). */
interface QueueOps {
  play?: (pos: QueuePos, videoId: string) => void;
  remove?: (pos: QueuePos, videoId: string) => void;
  move?: (from: QueuePos, to: QueuePos, videoId: string) => void;
  clear?: () => void;
  autoplay?: (on: boolean) => void;
}

const st = () => usePlayerStore.getState();

/** This device's own player. */
const LOCAL_OPS: QueueOps = {
  play: (pos) => (pos.list === 'past' ? st().playFromHistory(pos.index) : pos.list === 'queue' ? st().playFromQueue(pos.index) : st().playFromAutoQueue(pos.index)),
  remove: (pos) => (pos.list === 'past' ? st().removeFromHistory(pos.index) : pos.list === 'queue' ? st().removeFromQueue(pos.index) : st().removeFromAutoQueue(pos.index)),
  move: (from, to) => st().moveQueueItem(from, to),
  clear: () => st().clearQueue(),
  autoplay: (on) => {
    if (st().autoplay !== on) st().toggleAutoplay();
  },
};

/** Guest: edit the local mirror right away (instant UI), the host's update then confirms it. */
function editRoom(fn: (lists: { past: Track[]; queue: Track[]; auto: Track[] }) => void) {
  const room = st().sync.roomQueue;
  if (!room) return;
  const lists = { past: [...room.history], queue: [...room.queue], auto: [...room.autoQueue] };
  fn(lists);
  st().setSync({ roomQueue: { ...room, history: lists.past, queue: lists.queue, autoQueue: lists.auto } });
}

/** A guest's changes go to the host's player — each needs the host's permission. */
function guestOps(perms: RoomPerms): QueueOps {
  return {
    ...(perms.playback ? { play: (pos: QueuePos, videoId: string) => void sendGuestAction({ action: 'play', args: { pos, videoId } }) } : {}),
    ...(perms.queue
      ? {
          remove: (pos: QueuePos, videoId: string) => {
            editRoom((l) => void l[pos.list].splice(pos.index, 1));
            void sendGuestAction({ action: 'remove', args: { pos, videoId } });
          },
          move: (from: QueuePos, to: QueuePos, videoId: string) => {
            editRoom((l) => {
              const [item] = l[from.list].splice(from.index, 1);
              if (item) l[to.list].splice(Math.min(to.index, l[to.list].length), 0, item);
            });
            void sendGuestAction({ action: 'move', args: { from, to, videoId } });
          },
          clear: () => {
            editRoom((l) => void l.queue.splice(0));
            void sendGuestAction({ action: 'clear' });
          },
          autoplay: (on: boolean) => void sendGuestAction({ action: 'autoplay', args: { on } }),
        }
      : {}),
  };
}

/** Where each row is on screen (to animate rows from there after the list changes). */
function snapshot(root: HTMLElement | null): Map<string, number> {
  const tops = new Map<string, number>();
  root?.querySelectorAll<HTMLElement>('[data-key]').forEach((el) => tops.set(el.dataset.key!, el.getBoundingClientRect().top));
  return tops;
}

/**
 * The whole play order as one list — played songs, the current one (highlighted) and what's
 * next — followed by the autoplay suggestions. Playing any row only moves the highlight; the
 * order stays. Rows are dragged anywhere (also from autoplay into the list) and every change
 * animates (FLIP).
 */
export function UpNext() {
  const local = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack, queue: s.queue, autoQueue: s.autoQueue, autoplay: s.autoplay, history: s.history, queueSource: s.queueSource,
      isGuest: Boolean(s.sync.sessionId && !s.sync.isHost), perms: s.sync.perms, room: s.sync.roomQueue,
    })),
  );
  const { isGuest, perms, room } = local;
  // Guests see the host's list (mirrored live); what they can change follows their permissions.
  const currentTrack = isGuest ? (room?.current ?? local.currentTrack) : local.currentTrack;
  const history = isGuest ? (room?.history ?? []) : local.history;
  const queue = isGuest ? (room?.queue ?? []) : local.queue;
  const autoQueue = isGuest ? (room?.autoQueue ?? []) : local.autoQueue;
  const autoplay = isGuest ? (room?.autoplay ?? true) : local.autoplay;
  const queueSource = isGuest ? (room?.source ?? null) : local.queueSource;
  const ops = isGuest ? guestOps(perms) : LOCAL_OPS;
  const listRef = useRef<HTMLDivElement>(null);
  /** row positions captured just before a change (animated from in the next layout) */
  const before = useRef<Map<string, number> | null>(null);
  const firstLayout = useRef(true);
  /** only the latest played songs are listed above the current one */
  const pastStart = Math.max(0, history.length - SHOW_PAST);

  /** Run a store change with every row animating from where it was. */
  const animated = (fn: () => void, tops?: Map<string, number>) => {
    before.current = tops ?? snapshot(listRef.current);
    fn();
  };

  // FLIP every row that moved; keep the current song in view.
  useLayoutEffect(() => {
    const root = listRef.current;
    if (!root) return;
    const tops = before.current;
    before.current = null;
    if (tops) {
      root.querySelectorAll<HTMLElement>('[data-key]').forEach((el) => {
        const was = tops.get(el.dataset.key!);
        const dy = was === undefined ? 0 : was - el.getBoundingClientRect().top;
        if (was === undefined) {
          el.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
          return;
        }
        if (Math.abs(dy) < 1) return;
        el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 240, easing: EASE });
      });
    }
  });

  // Open scrolled to the current song; later, follow it only when it leaves the view.
  useLayoutEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>('[data-current="true"]');
    const scroller = row?.closest<HTMLElement>('.np-panel');
    if (!row || !scroller) return;
    const top = row.offsetTop - 56;
    if (firstLayout.current) {
      firstLayout.current = false;
      scroller.scrollTop = Math.max(0, top);
      return;
    }
    const r = row.getBoundingClientRect();
    const v = scroller.getBoundingClientRect();
    if (r.top < v.top + 40 || r.bottom > v.bottom - 40) scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, [currentTrack?.videoId]);

  const startDrag = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const container = listRef.current;
    const dragEl = e.currentTarget.closest<HTMLElement>('[data-dnd]');
    if (!container || !dragEl) return;
    e.preventDefault();
    const handle = e.currentTarget;
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const els = [...container.querySelectorAll<HTMLElement>('[data-row], [data-dnd-sep]')];
    const d = els.indexOf(dragEl);
    const rects = els.map((el) => el.getBoundingClientRect());
    const h = rects[d].height;
    const scroller = container.closest<HTMLElement>('.np-panel');
    const startScroll = scroller?.scrollTop ?? 0;
    const startY = e.clientY;
    let lastY = e.clientY;
    let slot = d;
    let raf = 0;

    dragEl.classList.add('q-dragging');
    document.body.classList.add('q-drag');
    window.getSelection()?.removeAllRanges();
    els.forEach((el, i) => {
      if (i !== d) el.style.transition = `transform 0.18s ${EASE}`;
    });

    const layout = () => {
      const scrolled = (scroller?.scrollTop ?? 0) - startScroll;
      const dy = lastY - startY + scrolled;
      dragEl.style.transform = `translateY(${dy}px) scale(1.02)`;
      const center = rects[d].top + h / 2 + dy;
      let s = d;
      for (let i = 0; i < d; i++) if (center < rects[i].top + rects[i].height / 2) { s = i; break; }
      for (let i = els.length - 1; i > d; i--) if (center > rects[i].top + rects[i].height / 2) { s = i; break; }
      slot = s;
      els.forEach((el, i) => {
        if (i === d) return;
        const shift = s < d && i >= s && i < d ? h : s > d && i > d && i <= s ? -h : 0;
        el.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };

    // Auto-scroll near the panel's edges.
    const autoScroll = () => {
      raf = requestAnimationFrame(autoScroll);
      if (!scroller) return;
      const r = scroller.getBoundingClientRect();
      const edge = 56;
      const v = lastY < r.top + edge ? -(r.top + edge - lastY) / 4 : lastY > r.bottom - edge ? (lastY - (r.bottom - edge)) / 4 : 0;
      if (v) {
        scroller.scrollTop += Math.max(-18, Math.min(18, v));
        layout();
      }
    };
    raf = requestAnimationFrame(autoScroll);

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      lastY = ev.clientY;
      layout();
    };
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      cancelAnimationFrame(raf);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', finish);
      handle.removeEventListener('pointercancel', finish);
      // Where everything is right now (dragged row included) — the drop animates from here.
      const tops = snapshot(container);
      dragEl.classList.remove('q-dragging');
      document.body.classList.remove('q-drag');
      els.forEach((el) => {
        el.style.transition = 'none';
        el.style.transform = '';
      });
      requestAnimationFrame(() => els.forEach((el) => (el.style.transition = '')));

      const settleBack = () => {
        // Dropped where it started: glide back from the release point.
        const was = tops.get(dragEl.dataset.key!);
        if (was !== undefined) {
          const dy = was - dragEl.getBoundingClientRect().top;
          if (Math.abs(dy) > 1) dragEl.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 200, easing: EASE });
        }
      };
      if (slot === d || ev.type === 'pointercancel') return settleBack();

      // New order of the flat list → which list and index the dragged row lands in.
      const order = els.filter((_, i) => i !== d);
      order.splice(slot, 0, dragEl);
      const p = order.indexOf(dragEl);
      const cur = order.findIndex((el) => el.dataset.current === 'true');
      const sep = order.findIndex((el) => el.hasAttribute('data-dnd-sep'));
      let to: QueuePos;
      if (cur !== -1 && p < cur) to = { list: 'past', index: pastStart + p };
      else if (sep === -1 || p < sep) to = { list: 'queue', index: p - cur - 1 };
      else to = { list: 'auto', index: p - sep - 1 };
      const list = dragEl.dataset.list;
      const from: QueuePos = { list: list === 'auto' ? 'auto' : list === 'past' ? 'past' : 'queue', index: Number(dragEl.dataset.index) };
      if (from.list === to.list && from.index === to.index) return settleBack();
      const moved = (from.list === 'past' ? history : from.list === 'queue' ? queue : autoQueue)[from.index - (from.list === 'past' ? pastStart : 0)];
      if (moved && ops.move) animated(() => ops.move!(from, to, moved.videoId), tops);
      else settleBack();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
  };


  // One flat list. Keys follow the song (not its section), so rows keep their identity when
  // the highlight moves or a song moves between sections — that's what makes it animate.
  const seen = new Map<string, number>();
  const keyFor = (t: Track) => {
    const n = seen.get(t.videoId) ?? 0;
    seen.set(t.videoId, n + 1);
    return `${t.videoId}:${n}`;
  };
  const rows: Row[] = [
    ...history.slice(pastStart).map((t, i): Row => ({ kind: 'track', key: keyFor(t), track: t, pos: { list: 'past', index: pastStart + i }, current: false })),
    ...(currentTrack ? [{ kind: 'track', key: keyFor(currentTrack), track: currentTrack, pos: null, current: true } satisfies Row] : []),
    ...queue.map((t, i): Row => ({ kind: 'track', key: keyFor(t), track: t, pos: { list: 'queue', index: i }, current: false })),
    { kind: 'sep', key: 'sep' },
    ...(autoplay ? autoQueue.slice(0, SHOW_AUTO).map((t, i): Row => ({ kind: 'track', key: keyFor(t), track: t, pos: { list: 'auto', index: i }, current: false })) : []),
  ];

  const canPlay = Boolean(ops.play);
  const canRemove = Boolean(ops.remove);
  const play = (pos: QueuePos, id: string) => animated(() => ops.play?.(pos, id));
  const remove = (pos: QueuePos, id: string) => animated(() => ops.remove?.(pos, id));
  const canEdit = Boolean(ops.move);

  // The host hid the queue from this guest: only what's playing now.
  if (isGuest && !perms.view) {
    return (
      <div className="upnext">
        <div className="q-perm"><EyeOff size={14} /><span>The host has hidden the queue</span></div>
        <div className="q-head q-top"><span>Now playing</span></div>
        {currentTrack ? <QueueRow track={currentTrack} current /> : <p className="small subtle q-empty">Waiting for the host to play something…</p>}
      </div>
    );
  }

  return (
    <div ref={listRef} className="upnext">
      {isGuest && (
        <div className="q-perm" data-any={perms.queue || perms.playback}>
          {perms.queue || perms.playback ? <Unlock size={14} /> : <Lock size={14} />}
          <span>
            {perms.queue && perms.playback
              ? 'The host lets you edit the queue and control playback'
              : perms.queue
                ? 'The host lets you edit the queue'
                : perms.playback
                  ? 'The host lets you play songs and control playback'
                  : 'The host’s queue · ask the host for permission to change it'}
          </span>
        </div>
      )}
      {isGuest && !room && !currentTrack && perms.view && <p className="small subtle q-empty">Waiting for the host to play something…</p>}
      <div className="q-head q-top">
        <span className="truncate">{queueSource ? <>Playing from <b>{queueSource}</b></> : isGuest ? 'Room queue' : 'Queue'}</span>
        {queue.length > 0 && ops.clear && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => animated(ops.clear!)} title="Remove the songs after the current one">
            <ListX size={15} /> Clear
          </button>
        )}
      </div>
      {rows.map((r) =>
        r.kind === 'sep' ? (
          <div key={r.key} data-key={r.key} className="q-head q-sep" data-dnd-sep={autoplay ? '' : undefined}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Radio size={14} /> Autoplay · similar songs</span>
            <button type="button" className="switch" role="switch" aria-checked={autoplay} aria-label="Autoplay similar songs" disabled={!ops.autoplay} onClick={() => ops.autoplay?.(!autoplay)} />
          </div>
        ) : (
          <QueueRow
            key={r.key}
            rowKey={r.key}
            track={r.track}
            current={r.current}
            pos={r.pos ?? undefined}
            onGrab={r.pos && canEdit ? startDrag : undefined}
            gripSpace={r.current && canEdit}
            onPlay={r.pos && canPlay ? () => play(r.pos!, r.track.videoId) : undefined}
            onRemove={r.pos && canRemove ? () => remove(r.pos!, r.track.videoId) : undefined}
          />
        ),
      )}
      {autoplay && autoQueue.length === 0 && !isGuest && (
        <div className="q-loading">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="sk" style={{ height: 44, margin: '6px 10px' }} />)}
        </div>
      )}
      {!autoplay && <p className="small subtle q-empty">Autoplay is off: playback stops after the last song.</p>}
    </div>
  );
}
