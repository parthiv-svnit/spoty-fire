'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LocateFixed, MicVocal, Minus, Plus } from 'lucide-react';
import { usePlayerStore } from '@/store/playerStore';
import { engine } from '@/lib/playerEngine';
import { api } from '@/lib/apiClient';
import { artistsOf } from '@/lib/music/client';
import type { LyricLine, LyricsResult, Track } from '@/lib/music/types';

export const lyricsQuery = (track: Pick<Track, 'videoId' | 'title' | 'channelTitle' | 'artists' | 'album' | 'duration'>) => ({
  queryKey: ['lyrics', track.videoId],
  queryFn: () => {
    const p = new URLSearchParams({ videoId: track.videoId, title: track.title, artist: artistsOf(track as Track)[0]?.name ?? track.channelTitle });
    if (track.album?.name && track.album.name !== track.title) p.set('album', track.album.name);
    if (track.duration) p.set('duration', String(Math.round(track.duration)));
    return api<LyricsResult>(`/api/music/lyrics?${p}`);
  },
  staleTime: Infinity,
  gcTime: 60 * 60_000,
});

/** Instrumental breaks longer than this get an animated "…" marker. */
const GAP = 4.5;
/** Pause auto-scroll for this long after the listener scrolls by hand. */
const MANUAL_SCROLL_MS = 3500;

type Row = { kind: 'line'; line: LyricLine; index: number } | { kind: 'gap'; from: number; to: number };

function buildRows(lines: LyricLine[]): Row[] {
  const rows: Row[] = [];
  let prevEnd = 0;
  lines.forEach((line, index) => {
    if (line.t - prevEnd >= GAP) rows.push({ kind: 'gap', from: prevEnd, to: line.t });
    rows.push({ kind: 'line', line, index });
    prevEnd = Math.max(prevEnd, line.end);
  });
  return rows;
}

/** Index of the last line that has started at time `t` (−1 before the first). */
function lineAt(lines: LyricLine[], t: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= t) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  return el?.closest<HTMLElement>('[data-lyrics-scroll]') ?? null;
}

function Synced({ lines, canSeek, footer }: { lines: LyricLine[]; canSeek: boolean; footer: React.ReactNode }) {
  const rows = useMemo(() => buildRows(lines), [lines]);
  const root = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const offsetRef = useRef(0);
  const manualAt = useRef(0);
  const [detached, setDetached] = useState(false);
  const seek = usePlayerStore((s) => s.seek);

  useEffect(() => {
    offsetRef.current = offset;
  }, [offset]);

  useEffect(() => {
    const el = root.current;
    const scroller = scrollParent(el);
    if (!el) return;
    const lineEls = [...el.querySelectorAll<HTMLElement>('[data-line]')];
    const gapEls = [...el.querySelectorAll<HTMLElement>('[data-gap]')];
    let active = -2;
    let raf = 0;
    let lastScrollTarget = -1;
    let programmaticUntil = 0;

    const scrollTo = (target: HTMLElement, smooth: boolean) => {
      if (!scroller) return;
      const top = target.offsetTop - scroller.clientHeight * 0.36 + target.offsetHeight / 2;
      programmaticUntil = performance.now() + 900;
      scroller.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
    };

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const t = engine.getCurrentTime() + offsetRef.current;
      const idx = lineAt(lines, t);
      const cur = idx >= 0 && t < lines[idx].end ? idx : -1;

      if (cur !== active) {
        const prev = active;
        active = cur;
        for (let i = 0; i < lineEls.length; i++) {
          const state = i === cur ? 'active' : i <= idx ? 'past' : 'next';
          if (lineEls[i].dataset.state !== state) lineEls[i].dataset.state = state;
          if (i !== cur && i === prev) {
            // Finish the sweep on the line that just ended.
            for (const w of lineEls[i].querySelectorAll<HTMLElement>('[data-w]')) w.style.setProperty('--p', '1');
          }
        }
        // Lines that were rewound past get reset.
        for (let i = Math.max(0, idx + 1); i < lineEls.length; i++) {
          if (lineEls[i].dataset.reset !== '1') {
            for (const w of lineEls[i].querySelectorAll<HTMLElement>('[data-w]')) w.style.setProperty('--p', '0');
            lineEls[i].dataset.reset = '1';
          }
        }
        if (idx >= 0) for (let i = 0; i <= idx; i++) delete lineEls[i].dataset.reset;
        const follow = cur >= 0 ? cur : idx + 1;
        const target = lineEls[Math.min(Math.max(follow, 0), lineEls.length - 1)];
        if (target && follow !== lastScrollTarget && performance.now() - manualAt.current > MANUAL_SCROLL_MS) {
          scrollTo(target, lastScrollTarget !== -1);
          lastScrollTarget = follow;
        }
      }

      // Word sweep on the active line.
      if (cur >= 0) {
        const line = lines[cur];
        const words = lineEls[cur].querySelectorAll<HTMLElement>('[data-w]');
        for (let i = 0; i < line.words.length && i < words.length; i++) {
          const w = line.words[i];
          const end = line.words[i + 1]?.t ?? Math.min(line.end, w.t + Math.max(0.6, (line.end - w.t) * 0.8));
          const p = t <= w.t ? 0 : t >= end ? 1 : (t - w.t) / Math.max(0.05, end - w.t);
          words[i].style.setProperty('--p', p.toFixed(3));
        }
      }

      // Instrumental gaps: three dots that fill up over the break.
      for (const g of gapEls) {
        const from = Number(g.dataset.from);
        const to = Number(g.dataset.to);
        const on = t >= from && t < to;
        if ((g.dataset.on === '1') !== on) g.dataset.on = on ? '1' : '0';
        if (on) g.style.setProperty('--p', ((t - from) / (to - from)).toFixed(3));
      }
    };
    raf = requestAnimationFrame(tick);

    const onManual = () => {
      if (performance.now() < programmaticUntil) return;
      manualAt.current = performance.now();
      setDetached(true);
    };
    const reattach = setInterval(() => {
      if (manualAt.current && performance.now() - manualAt.current > MANUAL_SCROLL_MS) {
        manualAt.current = 0;
        lastScrollTarget = -2; // force a scroll back to the current line
        active = -2;
        setDetached(false);
      }
    }, 500);
    scroller?.addEventListener('wheel', onManual, { passive: true });
    scroller?.addEventListener('touchmove', onManual, { passive: true });
    scroller?.addEventListener('keydown', onManual);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(reattach);
      scroller?.removeEventListener('wheel', onManual);
      scroller?.removeEventListener('touchmove', onManual);
      scroller?.removeEventListener('keydown', onManual);
    };
  }, [lines, rows]);

  const recenter = () => {
    manualAt.current = performance.now() - MANUAL_SCROLL_MS - 1;
  };

  return (
    <div className="lyr" ref={root} data-seek={canSeek}>
      <div className="lyr-lines">
        {rows.map((r) =>
          r.kind === 'gap' ? (
            <div key={`g${r.from}`} className="lyr-gap" data-gap data-from={r.from} data-to={r.to} aria-hidden="true">
              <i /><i /><i />
            </div>
          ) : (
            <p
              key={`l${r.index}`}
              className="lyr-line"
              data-line
              data-state="next"
              onClick={canSeek ? () => seek(Math.max(0, r.line.t - offsetRef.current - 0.05)) : undefined}
            >
              {r.line.words.map((w, i) => <span key={i} className="lyr-w" data-w>{w.text}</span>)}
            </p>
          ),
        )}
      </div>
      <div className="lyr-foot">
        {footer}
        <div className="lyr-offset" role="group" aria-label="Lyrics timing">
          <button type="button" className="icon-btn sm" onClick={() => setOffset((o) => +(o - 0.25).toFixed(2))} aria-label="Lyrics earlier" title="Show lyrics earlier">
            <Minus size={14} />
          </button>
          <span className="tabular">{offset === 0 ? 'In sync' : `${offset > 0 ? '+' : ''}${offset.toFixed(2)}s`}</span>
          <button type="button" className="icon-btn sm" onClick={() => setOffset((o) => +(o + 0.25).toFixed(2))} aria-label="Lyrics later" title="Show lyrics later">
            <Plus size={14} />
          </button>
        </div>
      </div>
      {detached && (
        <button type="button" className="lyr-recenter" onClick={recenter}>
          <LocateFixed size={16} /> Back to current line
        </button>
      )}
    </div>
  );
}

export function LyricsSkeleton() {
  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
      {Array.from({ length: 9 }).map((_, i) => <div key={i} className="sk" style={{ height: 24, width: `${55 + ((i * 17) % 40)}%` }} />)}
    </div>
  );
}

/**
 * Lyrics for a track. When the track is the one playing and synced lines exist, lines
 * light up in time and each word sweeps as it's sung; tap a line to jump there.
 */
export function Lyrics({ track, live }: { track: Track; live: boolean }) {
  const { data, isPending, isError } = useQuery(lyricsQuery(track));
  const canSeek = usePlayerStore((s) => !(s.sync.sessionId && !s.sync.isHost));

  if (isPending) return <LyricsSkeleton />;
  if (data?.instrumental) {
    return (
      <div className="empty">
        <div className="empty-icon"><MicVocal size={26} /></div>
        <h3>Instrumental</h3>
        <p>Just enjoy the music — this one has no lyrics.</p>
      </div>
    );
  }
  if (isError || (!data?.lyrics && !data?.lines?.length)) {
    return (
      <div className="empty">
        <div className="empty-icon"><MicVocal size={26} /></div>
        <h3>No lyrics for this song</h3>
        <p>{isError ? 'Lyrics couldn’t be loaded right now.' : 'Lyrics aren’t available for this track yet.'}</p>
      </div>
    );
  }
  const credit = (
    <div className="lyrics-src">
      {data.lines?.length && live ? data.syncedSource : data.source ?? data.syncedSource}
    </div>
  );
  if (live && data.lines?.length) return <Synced key={track.videoId} lines={data.lines} canSeek={canSeek} footer={credit} />;
  return (
    <>
      <div className="lyrics">{data.lyrics ?? data.lines?.map((l) => l.text).join('\n')}</div>
      {credit}
    </>
  );
}
