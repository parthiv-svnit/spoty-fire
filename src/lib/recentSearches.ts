import { useSyncExternalStore } from 'react';

const KEY = 'sf-recent-searches';
const EVENT = 'sf-recent-searches';
const MAX = 8;
const EMPTY: string[] = [];

export function getRecentSearches(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function write(list: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* storage unavailable */
  }
}

export function addRecentSearch(q: string) {
  const query = q.trim();
  if (!query) return;
  write([query, ...getRecentSearches().filter((x) => x.toLowerCase() !== query.toLowerCase())]);
}

export function removeRecentSearch(q: string) {
  write(getRecentSearches().filter((x) => x !== q));
}

// ── React binding (stable snapshots; empty on the server) ────────────────────
let cachedRaw: string | null = null;
let cachedList: string[] = EMPTY;

function snapshot(): string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return EMPTY;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedList = getRecentSearches();
  }
  return cachedList;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

export function useRecentSearches(): string[] {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}
