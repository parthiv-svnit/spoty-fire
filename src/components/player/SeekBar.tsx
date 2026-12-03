'use client';

import { useState } from 'react';

export const formatTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, '0');
  return h > 0 ? `${h}:${m.toString().padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

interface Props {
  value: number;
  max: number;
  onCommit: (value: number) => void;
  disabled?: boolean;
  label: string;
  className?: string;
}

/**
 * Range slider that scrubs locally and only commits on release, so dragging
 * doesn't fire dozens of seeks (and sync broadcasts) per second.
 */
export function SeekBar({ value, max, onCommit, disabled, label, className = 'range' }: Props) {
  const [scrub, setScrub] = useState<number | null>(null);
  const shown = scrub ?? value;
  const safeMax = max > 0 ? max : 1;
  const pct = Math.min(100, (shown / safeMax) * 100);

  const commit = () => {
    if (scrub !== null) {
      onCommit(scrub);
      setScrub(null);
    }
  };

  return (
    <input
      type="range"
      className={className}
      aria-label={label}
      aria-valuetext={formatTime(shown)}
      min={0}
      max={safeMax}
      step={0.1}
      value={Math.min(shown, safeMax)}
      disabled={disabled || max <= 0}
      onChange={(e) => setScrub(parseFloat(e.target.value))}
      onPointerUp={commit}
      onKeyUp={commit}
      onBlur={commit}
      style={{ ['--fill' as string]: `${pct}%` }}
    />
  );
}
