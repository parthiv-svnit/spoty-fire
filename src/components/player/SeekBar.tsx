'use client';

import { useEffect, useRef, useState } from 'react';
import { engine } from '@/lib/playerEngine';
import { onSeekFlash } from '@/lib/hud';

export const formatTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, '0');
  return h > 0 ? `${h}:${m.toString().padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** Call `fn(currentTime)` every animation frame while `active`. */
function useFrame(active: boolean, fn: (t: number) => void) {
  const cb = useRef(fn);
  useEffect(() => {
    cb.current = fn;
  });
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const loop = () => {
      cb.current(engine.getCurrentTime());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active]);
}

interface Props {
  value: number;
  max: number;
  onCommit: (value: number) => void;
  disabled?: boolean;
  label: string;
  className?: string;
  /** animate the fill every frame from the live player position (smooth progress) */
  live?: boolean;
}

/**
 * Range slider that scrubs locally and only commits on release, so dragging
 * doesn't fire dozens of seeks (and sync broadcasts) per second.
 */
export function SeekBar({ value, max, onCommit, disabled, label, className = 'range', live = false }: Props) {
  const [scrub, setScrub] = useState<number | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = scrub ?? value;
  const safeMax = max > 0 ? max : 1;
  const pct = Math.min(100, (shown / safeMax) * 100);

  useFrame(live && scrub === null && max > 0, (t) => {
    ref.current?.style.setProperty('--fill', `${Math.min(100, Math.max(0, (t / safeMax) * 100))}%`);
  });

  const commit = () => {
    if (scrub !== null) {
      onCommit(scrub);
      setScrub(null);
    }
  };

  // The native thumb travels between half a thumb-width from each edge.
  const THUMB = 12;
  const hideTip = () => {
    clearTimeout(hideTimer.current);
    if (tipRef.current) tipRef.current.dataset.show = 'false';
    ref.current?.style.setProperty('--hover', '0%');
  };
  /** Show the bubble at `frac` of the bar, then fade it after `ms` (while not dragging). */
  const showTip = (frac: number, text: string, ms: number, kind: 'hover' | 'jump') => {
    const el = ref.current;
    const tip = tipRef.current;
    if (!el || !tip) return;
    const w = el.getBoundingClientRect().width;
    tip.textContent = text;
    tip.dataset.kind = kind;
    tip.style.left = `${Math.min(w - 22, Math.max(22, THUMB / 2 + frac * (w - THUMB)))}px`;
    tip.dataset.show = 'true';
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (el.dataset.scrubbing !== 'true') hideTip();
    }, ms);
  };

  /** Hover / drag: time under the cursor + lighter fill up to it (no re-renders). */
  const preview = (clientX: number) => {
    const el = ref.current;
    if (!el || max <= 0 || disabled) return hideTip();
    const r = el.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - r.left - THUMB / 2) / Math.max(1, r.width - THUMB)));
    el.style.setProperty('--hover', `${frac * 100}%`);
    // Brief: it fades once the cursor rests (it comes back as soon as it moves).
    showTip(frac, formatTime(frac * max), 1100, 'hover');
  };

  // ←/→ from the keyboard: jump the fill there at once and flash the new time on the bar.
  useEffect(
    () =>
      onSeekFlash(({ time, delta }) => {
        const el = ref.current;
        if (!el || max <= 0 || el.offsetParent === null) return;
        const frac = Math.min(1, Math.max(0, time / max));
        el.style.setProperty('--fill', `${frac * 100}%`);
        el.classList.remove('seek-jump');
        void el.offsetWidth; // restart the pulse
        el.classList.add('seek-jump');
        showTip(frac, `${delta > 0 ? '+' : '−'}${Math.abs(delta)}s · ${formatTime(time)}`, 900, 'jump');
      }),
    // showTip only touches refs; re-subscribing when the length changes is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [max],
  );
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  return (
    <span className="seek">
      <span ref={tipRef} className="seek-tip" data-show="false" aria-hidden="true" />
    <input
      ref={ref}
      type="range"
      className={`${className} seek-range`}
      aria-label={label}
      aria-valuetext={formatTime(shown)}
      min={0}
      max={safeMax}
      step={0.1}
      value={Math.min(shown, safeMax)}
      disabled={disabled || max <= 0}
      data-scrubbing={scrub !== null}
      onChange={(e) => setScrub(parseFloat(e.target.value))}
      onPointerMove={(e) => preview(e.clientX)}
      onPointerDown={(e) => preview(e.clientX)}
      onPointerLeave={(e) => {
        if (!e.buttons) hideTip();
      }}
      onPointerUp={(e) => {
        commit();
        if (e.pointerType !== 'mouse') hideTip();
      }}
      onPointerCancel={hideTip}
      onAnimationEnd={(e) => e.currentTarget.classList.remove('seek-jump')}
      onKeyUp={commit}
      onBlur={() => {
        commit();
        hideTip();
      }}
      style={{ ['--fill' as string]: `${pct}%` }}
    />
    </span>
  );
}

/** Thin progress line (mobile mini player), updated every frame. */
export function LiveProgress({ max, active }: { max: number; active: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useFrame(active && max > 0, (t) => {
    if (ref.current) ref.current.style.transform = `scaleX(${Math.min(1, Math.max(0, t / max))})`;
  });
  return (
    <div className="mini-progress" aria-hidden="true">
      <i ref={ref} />
    </div>
  );
}
