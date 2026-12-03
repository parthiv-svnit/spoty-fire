'use client';

import { useEffect, useRef } from 'react';

/**
 * Animated spectrum visualizer on <canvas>.
 *
 * YouTube audio plays inside a cross-origin iframe, so browsers do not let us read
 * its samples (Web Audio can't tap it). The bars are therefore procedurally
 * generated — layered sine "bands" plus smoothed noise — and they rise/fall with
 * the play state so they feel connected to playback.
 */
export function Visualizer({ playing, seed = 'x', bars = 48, tint = '255, 255, 255' }: { playing: boolean; seed?: string; bars?: number; tint?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playingRef = useRef(playing);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    // Per-track character: derive band frequencies from the seed string.
    let h = 0;
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    const rand = () => ((h = (h * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const freqs = Array.from({ length: bars }, () => 0.6 + rand() * 2.4);
    const phases = Array.from({ length: bars }, () => rand() * Math.PI * 2);
    const levels = new Float32Array(bars);
    let energy = 0;
    let raf = 0;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const draw = (now: number) => {
      const t = now / 1000;
      const { width, height } = canvas.getBoundingClientRect();
      energy += ((playingRef.current ? 1 : 0.06) - energy) * 0.05;
      const beat = 0.75 + 0.25 * Math.max(0, Math.sin(t * Math.PI * 2 * 1.9)) ** 4;

      ctx.clearRect(0, 0, width, height);
      const gap = 3;
      const barW = Math.max(1, (width - gap * (bars - 1)) / bars);
      const grad = ctx.createLinearGradient(0, height, 0, 0);
      grad.addColorStop(0, `rgba(${tint}, 0.9)`);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0.55)');
      ctx.fillStyle = grad;

      for (let i = 0; i < bars; i++) {
        const tilt = 1 - (i / bars) * 0.55; // more energy in the low end
        const wave =
          0.5 + 0.3 * Math.sin(t * freqs[i] * 2 + phases[i]) + 0.2 * Math.sin(t * freqs[(i + 7) % bars] * 3.3 + phases[i] * 2);
        const target = reduceMotion ? 0.35 * tilt * energy : Math.max(0.04, wave * tilt * beat * energy);
        levels[i] += (target - levels[i]) * 0.18;
        const bh = Math.max(2, levels[i] * height);
        const x = i * (barW + gap);
        ctx.beginPath();
        ctx.roundRect(x, height - bh, barW, bh, Math.min(3, barW / 2));
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [seed, bars, tint]);

  return <canvas ref={canvasRef} aria-hidden="true" style={{ width: '100%', height: '100%', display: 'block' }} />;
}
