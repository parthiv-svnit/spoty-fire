'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowUpLeft, Clock3, MicVocal, Play, Search, X } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { useDebounced } from '@/hooks/useDebounced';
import { Artwork } from '@/components/ui/Artwork';
import { startRadio } from '@/lib/playback';
import { itemHref, itemKey, itemSubtitle, itemTitle, toTrackFromItem } from '@/lib/music/client';
import { addRecentSearch, removeRecentSearch, useRecentSearches } from '@/lib/recentSearches';
import type { MusicItem, SuggestResponse } from '@/lib/music/types';

type Option = { kind: 'query'; q: string; recent?: boolean } | { kind: 'item'; item: MusicItem };

function Highlight({ text, query }: { text: string; query: string }) {
  const i = text.toLowerCase().indexOf(query.toLowerCase().trim());
  if (!query.trim() || i !== 0) return <span>{text}</span>;
  const n = query.trim().length;
  return (
    <span>
      <b style={{ color: 'var(--text)' }}>{text.slice(0, n)}</b>
      {text.slice(n)}
    </span>
  );
}

/** Reads ?q= when on /search so the box shows the current query. */
function useUrlQuery() {
  const pathname = usePathname();
  const sp = useSearchParams();
  return pathname === '/search' ? (sp.get('q') ?? '') : '';
}

export function SearchBox() {
  const router = useRouter();
  const urlQuery = useUrlQuery();
  const [value, setValue] = useState(urlQuery);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const recent = useRecentSearches();
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Follow the URL (e.g. back/forward between searches).
  const [shownUrl, setShownUrl] = useState(urlQuery);
  if (shownUrl !== urlQuery) {
    setShownUrl(urlQuery);
    setValue(urlQuery);
  }

  const debounced = useDebounced(value.trim(), 110);
  const { data, isFetching } = useQuery({
    queryKey: ['suggest', debounced.toLowerCase()],
    queryFn: ({ signal }) => api<SuggestResponse>(`/api/music/suggest?q=${encodeURIComponent(debounced)}`, { signal }),
    enabled: open && debounced.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });

  const options: Option[] = useMemo(() => {
    if (!value.trim()) return recent.map((q) => ({ kind: 'query', q, recent: true }));
    const qs: Option[] = (data?.queries ?? []).slice(0, 6).map((q) => ({ kind: 'query', q }));
    const items: Option[] = (data?.items ?? []).map((item) => ({ kind: 'item', item }));
    return [...qs, ...items];
  }, [value, recent, data]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const go = (q: string) => {
    const query = q.trim();
    if (!query) return;
    addRecentSearch(query);
    setValue(query);
    setOpen(false);
    inputRef.current?.blur();
    router.push(`/search?q=${encodeURIComponent(query)}`);
  };

  const choose = (opt: Option) => {
    if (opt.kind === 'query') return go(opt.q);
    const item = opt.item;
    addRecentSearch(value);
    setOpen(false);
    if (item.type === 'song' || item.type === 'video') {
      void startRadio(toTrackFromItem(item));
      return;
    }
    const href = itemHref(item);
    if (href) router.push(href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (options.length ? (a + 1) % options.length : -1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (options.length ? (a - 1 + options.length) % options.length : -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && active >= 0 && options[active]) choose(options[active]);
      else go(value);
    } else if (e.key === 'Escape') {
      if (open) setOpen(false);
      else inputRef.current?.blur();
    }
  };

  const showPop = open && options.length > 0;
  const firstItem = options.findIndex((o) => o.kind === 'item');

  return (
    <div className="searchbox" ref={wrapRef}>
      <div className="searchbox-field">
        <Search size={19} />
        <input
          ref={inputRef}
          id="global-search"
          type="search"
          value={value}
          placeholder="Search songs, albums, artists"
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-expanded={showPop}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          maxLength={150}
        />
        {isFetching && value.trim() && <span className="spinner" style={{ width: 14, height: 14, color: 'var(--text-3)' }} />}
        {value && (
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Clear search"
            onClick={() => {
              setValue('');
              setActive(-1);
              inputRef.current?.focus();
            }}
          >
            <X size={17} />
          </button>
        )}
      </div>

      {showPop && (
        <div className="search-pop" id={listId} role="listbox">
          {!value.trim() && <div className="sugg-label">Recent searches</div>}
          {options.map((opt, i) => {
            if (opt.kind === 'query') {
              return (
                <div key={`q${opt.q}`} style={{ display: 'flex', alignItems: 'center' }}>
                  <button
                    type="button"
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={active === i}
                    className="sugg-q"
                    data-active={active === i}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(opt)}
                  >
                    {opt.recent ? <Clock3 size={18} /> : <Search size={18} />}
                    <Highlight text={opt.q} query={value} />
                  </button>
                  {opt.recent ? (
                    <button
                      type="button"
                      className="icon-btn sm"
                      aria-label={`Remove ${opt.q} from recent searches`}
                      onClick={() => removeRecentSearch(opt.q)}
                    >
                      <X size={15} />
                    </button>
                  ) : (
                    <button type="button" className="icon-btn sm" aria-label={`Fill in ${opt.q}`} onClick={() => { setValue(opt.q); inputRef.current?.focus(); }}>
                      <ArrowUpLeft size={16} />
                    </button>
                  )}
                </div>
              );
            }
            const item = opt.item;
            const isTrack = item.type === 'song' || item.type === 'video';
            return (
              <div key={itemKey(item)}>
                {i === firstItem && i > 0 && <div className="sugg-sep" />}
                <button
                  type="button"
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={active === i}
                  className="sugg-item"
                  data-active={active === i}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(opt)}
                >
                  <Artwork
                    src={item.thumbnailUrl}
                    seed={itemKey(item)}
                    className={`sugg-art${item.type === 'artist' ? ' round' : ''}`}
                    icon={item.type === 'artist' ? <MicVocal size={18} /> : undefined}
                  />
                  <span style={{ minWidth: 0 }}>
                    <div className="t truncate">{itemTitle(item)}</div>
                    <div className="s truncate">
                      {item.type === 'song' ? 'Song' : item.type === 'video' ? 'Video' : item.type === 'album' ? item.albumType ?? 'Album' : item.type === 'artist' ? 'Artist' : 'Playlist'}
                      {item.type !== 'artist' && ` • ${itemSubtitle(item).replace(/^(Album|Single|EP) • /, '')}`}
                    </div>
                  </span>
                  {isTrack && <span className="sugg-play" aria-hidden="true"><Play size={16} fill="currentColor" /></span>}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
