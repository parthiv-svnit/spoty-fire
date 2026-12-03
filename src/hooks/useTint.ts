'use client';

import { useEffect, useState } from 'react';

const cache = new Map<string, string>();
const FALLBACK = '255, 90, 54';

/** Smaller, CORS-friendly variant of a Google / YouTube artwork URL for sampling. */
function sampleUrl(src: string) {
  return src.replace(/=w\d+-h\d+[^&?#]*$/, '=w60-h60-l90-rj').replace(/\/(hq|sd|maxres|hq720)default\.jpg.*$/, '/mqdefault.jpg');
}

/** Pick a vivid, readable colour from an image (ignores near-black/white/grey pixels). */
function extract(img: HTMLImageElement): string | null {
  const c = document.createElement('canvas');
  const size = 24;
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  let r = 0, g = 0, b = 0, wsum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const R = data[i], G = data[i + 1], B = data[i + 2];
    const max = Math.max(R, G, B), min = Math.min(R, G, B);
    const sat = max === 0 ? 0 : (max - min) / max;
    const lum = (max + min) / 510;
    if (lum < 0.08 || lum > 0.95) continue;
    const w = 0.15 + sat * sat * 3;
    r += R * w; g += G * w; b += B * w; wsum += w;
  }
  if (!wsum) return null;
  r /= wsum; g /= wsum; b /= wsum;
  // Normalise brightness so text on top stays readable.
  const max = Math.max(r, g, b) || 1;
  const k = Math.min(1.6, 190 / max);
  return [r, g, b].map((v) => Math.round(Math.min(235, v * k))).join(', ');
}

/** "r, g, b" tint sampled from artwork (for hero gradients / now playing). */
export function useTint(src: string | null | undefined): string {
  const [tint, setTint] = useState<string>(() => (src && cache.get(src)) || FALLBACK);
  const [shown, setShown] = useState(src);
  if (shown !== src) {
    setShown(src);
    setTint((src && cache.get(src)) || FALLBACK);
  }

  useEffect(() => {
    if (!src || cache.has(src)) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      if (cancelled) return;
      try {
        const t = extract(img);
        if (t) {
          cache.set(src, t);
          setTint(t);
        }
      } catch {
        /* tainted canvas — keep fallback */
      }
    };
    img.src = sampleUrl(src);
    return () => {
      cancelled = true;
    };
  }, [src]);

  return tint;
}
