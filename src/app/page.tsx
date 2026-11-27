'use client';

import { useState, useEffect } from 'react';
import { usePlayerStore, Track } from '@/store/playerStore';

// ── Track card ─────────────────────────────────────────────────────────────
function TrackCard({ track, isActive }: { track: Track; isActive: boolean }) {
  const { setTrack, addToQueue } = usePlayerStore();

  return (
    <div
      className={`track-card${isActive ? ' active' : ''}`}
      onClick={() => setTrack(track)}
      style={{ userSelect: 'none' }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={track.thumbnailUrl} alt={track.title} className="track-thumb" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{
          color: 'var(--text-primary)', fontWeight: 500, fontSize: '0.875rem',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {track.title}
        </p>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{track.channelTitle}</p>
      </div>
      {isActive ? (
        <div className="playing-bars"><span /><span /><span /></div>
      ) : (
        <button
          onClick={(e) => { e.stopPropagation(); addToQueue(track); }}
          className="btn-ghost"
          style={{ padding: '0.3rem 0.75rem', fontSize: '0.75rem', flexShrink: 0 }}
          title="Add to queue"
        >+ Queue</button>
      )}
    </div>
  );
}

// ── Skeleton ───────────────────────────────────────────────────────────────
function SkeletonCard({ delay = 0 }: { delay?: number }) {
  return (
    <div style={{
      height: 66, borderRadius: 8,
      background: 'linear-gradient(90deg, var(--bg-card) 25%, var(--bg-elevated) 50%, var(--bg-card) 75%)',
      backgroundSize: '200% 100%',
      animation: `shimmer 1.5s ${delay}s infinite`,
    }} />
  );
}

const FEATURED_QUERIES = ['Top hits 2024', 'Chill lofi beats', 'Pop anthems', 'Indie vibes'];

// ── Mock fallback — always displayed if API fails ─────────────────────────
const FALLBACK_TRACKS: Track[] = [
  { videoId: 'JGwWNGJdvx8', title: 'Shape of You', channelTitle: 'Ed Sheeran', thumbnailUrl: 'https://i.ytimg.com/vi/JGwWNGJdvx8/hqdefault.jpg' },
  { videoId: 'kTJczUoc26U', title: 'Senorita', channelTitle: 'Shawn Mendes & Camila Cabello', thumbnailUrl: 'https://i.ytimg.com/vi/kTJczUoc26U/hqdefault.jpg' },
  { videoId: 'hT_nvWreIhg', title: 'Counting Stars', channelTitle: 'OneRepublic', thumbnailUrl: 'https://i.ytimg.com/vi/hT_nvWreIhg/hqdefault.jpg' },
  { videoId: 'Y8a6Y5b_xXw', title: 'Levitating', channelTitle: 'Dua Lipa', thumbnailUrl: 'https://i.ytimg.com/vi/Y8a6Y5b_xXw/hqdefault.jpg' },
  { videoId: '60ItHLz5WEA', title: 'As It Was', channelTitle: 'Harry Styles', thumbnailUrl: 'https://i.ytimg.com/vi/60ItHLz5WEA/hqdefault.jpg' },
  { videoId: 'RlPNh_PBZb4', title: 'Stay', channelTitle: 'The Kid LAROI & Justin Bieber', thumbnailUrl: 'https://i.ytimg.com/vi/RlPNh_PBZb4/hqdefault.jpg' },
  { videoId: 'h--P8HzYZ74', title: 'Easy On Me', channelTitle: 'Adele', thumbnailUrl: 'https://i.ytimg.com/vi/h--P8HzYZ74/hqdefault.jpg' },
  { videoId: 'OPf0YbXqDm0', title: 'Uptown Funk', channelTitle: 'Mark Ronson ft. Bruno Mars', thumbnailUrl: 'https://i.ytimg.com/vi/OPf0YbXqDm0/hqdefault.jpg' },
  { videoId: 'SlPhMPnQ58k', title: 'Dynamite', channelTitle: 'BTS', thumbnailUrl: 'https://i.ytimg.com/vi/SlPhMPnQ58k/hqdefault.jpg' },
  { videoId: 'nfWlot6h_JM', title: 'Shake It Off', channelTitle: 'Taylor Swift', thumbnailUrl: 'https://i.ytimg.com/vi/nfWlot6h_JM/hqdefault.jpg' },
  { videoId: 'CevxZvSJLk8', title: 'Roar', channelTitle: 'Katy Perry', thumbnailUrl: 'https://i.ytimg.com/vi/CevxZvSJLk8/hqdefault.jpg' },
  { videoId: 'fRh_vgS2dFE', title: 'Sorry', channelTitle: 'Justin Bieber', thumbnailUrl: 'https://i.ytimg.com/vi/fRh_vgS2dFE/hqdefault.jpg' },
];

// ── Page component ─────────────────────────────────────────────────────────
export default function HomePage() {
  const [query, setQuery]         = useState('');
  const [submitted, setSubmitted] = useState('Top hits 2024');
  const [tracks, setTracks]       = useState<Track[]>([]);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState('');

  // Plain fetch — avoids TanStack Query hydration mismatch entirely
  const currentTrack = usePlayerStore((s) => s.currentTrack);

  useEffect(() => {
    if (!submitted) return;
    let cancelled = false;
    setLoading(true);
    setError('');

    fetch(`/api/search?q=${encodeURIComponent(submitted)}&limit=24`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.tracks && data.tracks.length > 0) {
          setTracks(data.tracks);
        } else {
          // API returned nothing — use fallback
          setTracks(FALLBACK_TRACKS);
          setError('Using offline playlist (YouTube API quota may be exceeded).');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setTracks(FALLBACK_TRACKS);
        setError('Could not reach search API. Showing offline playlist.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [submitted]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) setSubmitted(query.trim());
  };

  return (
    <div style={{ padding: '2rem 2.5rem', maxWidth: 1100 }}>
      {/* ── Hero ──────────────────────────────────────────────────── */}
      <section className="fade-up" style={{ marginBottom: '2.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.5rem' }}>
          <div className="hero-wave">
            <span /><span /><span /><span /><span />
          </div>
          <h1>Discover & <span className="gradient-text">Sync</span></h1>
        </div>
        <p style={{ maxWidth: 520, marginBottom: '1.75rem' }}>
          Search millions of tracks via YouTube. Play instantly or share a live session with friends using a 4-digit PIN.
        </p>

        {/* Search bar */}
        <form onSubmit={handleSearch} style={{ display: 'flex', gap: '0.75rem', maxWidth: 540 }}>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search for any song, artist or album…"
            id="search-input"
            style={{
              flex: 1, padding: '0.75rem 1.25rem',
              background: 'var(--bg-card)', border: '1px solid var(--border)',
              borderRadius: '99px', color: 'var(--text-primary)',
              fontSize: '0.95rem', outline: 'none', transition: 'border-color 0.2s',
            }}
            onFocus={(e) => (e.target.style.borderColor = 'var(--accent)')}
            onBlur={(e) => (e.target.style.borderColor = 'var(--border)')}
          />
          <button type="submit" className="btn-primary" id="search-btn">Search</button>
        </form>

        {/* Featured chips */}
        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', flexWrap: 'wrap' }}>
          {FEATURED_QUERIES.map((q) => (
            <button
              key={q} className="tag"
              style={{ cursor: 'pointer', border: 'none' }}
              onClick={() => { setQuery(q); setSubmitted(q); }}
            >{q}</button>
          ))}
        </div>
      </section>

      {/* ── Results ───────────────────────────────────────────────── */}
      <section className="fade-up-2">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
          <h2>{submitted ? `Results for "${submitted}"` : 'Trending'}</h2>
          {error && (
            <span style={{ color: '#f59e0b', fontSize: '0.75rem', maxWidth: 300, textAlign: 'right' }}>{error}</span>
          )}
        </div>

        {loading ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: '0.5rem' }}>
            {Array.from({ length: 12 }).map((_, i) => <SkeletonCard key={i} delay={i * 0.04} />)}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))', gap: '0.4rem' }}>
            {tracks.map((track) => (
              <TrackCard
                key={track.videoId}
                track={track}
                isActive={currentTrack?.videoId === track.videoId}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
