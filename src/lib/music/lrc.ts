/**
 * LRC parsing for time-synced lyrics.
 *
 * Supports plain LRC (`[mm:ss.xx]line`), several stamps per line, the `[offset:±ms]`
 * tag and enhanced / A2 word stamps (`[00:12.00]<00:12.00>word <00:12.40>word`).
 * Plain lines get estimated word timings so the UI can still sweep word by word.
 */
import type { LyricLine, LyricWord } from './types';

const LEADING_STAMP = /^\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/;
const WORD_STAMP = /<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>/g;

function seconds(min: string, sec: string): number {
  return Number(min) * 60 + Number(sec.replace(':', '.'));
}

/** Longest a single line stays "active" before a gap counts as an instrumental break. */
function lineCap(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.min(12, Math.max(3, words * 0.75 + 1.8));
}

/** Spread word start times across the sung part of a line, weighted by word length. */
function estimateWords(text: string, start: number, end: number): LyricWord[] {
  const parts = text.match(/\S+\s*/g) ?? [];
  if (!parts.length) return [];
  const weights = parts.map((p) => p.trim().length + 2);
  const total = weights.reduce((a, b) => a + b, 0);
  const chars = text.replace(/\s+/g, '').length;
  const span = Math.min(end - start, Math.max(1.2, chars * 0.085 + 0.4));
  let acc = 0;
  return parts.map((p, i) => {
    const w = { t: +(start + (span * acc) / total).toFixed(3), text: p };
    acc += weights[i];
    return w;
  });
}

export function parseLrc(lrc: string, duration?: number): LyricLine[] {
  let offset = 0;
  const raw: { t: number; text: string; words: LyricWord[] | null }[] = [];

  for (const rawLine of lrc.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const off = /^\[offset:\s*([+-]?\d+)\s*\]$/i.exec(line);
    if (off) {
      offset = Number(off[1]) / 1000;
      continue;
    }
    const stamps: number[] = [];
    let m: RegExpExecArray | null;
    let rest = line;
    // Leading stamps only: "[00:01.00][00:30.00]text"
    while ((m = LEADING_STAMP.exec(rest))) {
      stamps.push(seconds(m[1], m[2]));
      rest = rest.slice(m[0].length);
    }
    if (!stamps.length) continue; // metadata tags ([ar:…], [ti:…]) and junk

    // Enhanced word stamps
    let words: LyricWord[] | null = null;
    if (WORD_STAMP.test(rest)) {
      WORD_STAMP.lastIndex = 0;
      words = [];
      const pieces = rest.split(WORD_STAMP);
      // split() with 2 capture groups → [pre, min, sec, text, min, sec, text, …]
      for (let i = 1; i + 2 < pieces.length; i += 3) {
        const text = pieces[i + 2];
        if (!text.trim()) continue;
        words.push({ t: seconds(pieces[i], pieces[i + 1]), text });
      }
      rest = rest.replace(WORD_STAMP, '');
      if (!words.length) words = null;
    }
    const text = rest.replace(/\s+/g, ' ').trim();
    for (const t of stamps) raw.push({ t: Math.max(0, t - offset), text, words: words?.map((w) => ({ ...w, t: Math.max(0, w.t - offset) })) ?? null });
  }

  raw.sort((a, b) => a.t - b.t);
  const out: LyricLine[] = [];
  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i];
    if (!cur.text) continue; // empty stamped lines only mark the end of the previous line
    const next = raw[i + 1]?.t ?? (duration && duration > cur.t ? duration : cur.t + lineCap(cur.text));
    const end = Math.min(next, cur.t + lineCap(cur.text));
    const words = cur.words ?? estimateWords(cur.text, cur.t, Math.max(end, cur.t + 0.5));
    out.push({
      t: +cur.t.toFixed(3),
      end: +Math.max(end, cur.t + 0.5).toFixed(3),
      text: cur.text,
      words,
      ...(cur.words ? {} : { estimated: true }),
    });
  }
  return out;
}
