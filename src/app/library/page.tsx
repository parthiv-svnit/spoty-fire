'use client';

import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { usePlayerStore } from '@/store/playerStore';
import Link from 'next/link';

export default function LibraryPage() {
  const { queue, currentTrack, setTrack, removeFromQueue } = usePlayerStore();

  return (
    <div style={{ padding: '2rem 2.5rem', maxWidth: 800 }}>
      <h1 className="fade-up" style={{ marginBottom: '0.5rem' }}>
        ♪ <span className="gradient-text">Library</span>
      </h1>
      <p className="fade-up" style={{ marginBottom: '2rem' }}>
        Your queue and saved tracks live here.
      </p>

      {/* Queue */}
      <section className="fade-up-2">
        <h2 style={{ marginBottom: '1rem' }}>
          Queue
          {queue.length > 0 && (
            <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: '1rem', marginLeft: '0.75rem' }}>
              {queue.length} track{queue.length !== 1 ? 's' : ''}
            </span>
          )}
        </h2>

        {queue.length === 0 ? (
          <div
            style={{
              padding: '3rem',
              textAlign: 'center',
              background: 'var(--bg-card)',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--border)',
            }}
          >
            <p style={{ fontSize: '2.5rem', marginBottom: '1rem' }}>🎵</p>
            <h3 style={{ marginBottom: '0.5rem' }}>Your queue is empty</h3>
            <p style={{ marginBottom: '1.25rem' }}>
              Search for music on the Discover page and add tracks here.
            </p>
            <Link href="/" className="btn-primary" style={{ textDecoration: 'none' }}>
              Go to Discover
            </Link>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            {queue.map((track, idx) => (
              <div
                key={`${track.videoId}-${idx}`}
                className={`track-card${currentTrack?.videoId === track.videoId ? ' active' : ''}`}
                onClick={() => setTrack(track)}
              >
                <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem', minWidth: 20 }}>
                  {idx + 1}
                </span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={track.thumbnailUrl} alt={track.title} className="track-thumb" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p
                    style={{
                      color: 'var(--text-primary)',
                      fontWeight: 500,
                      fontSize: '0.875rem',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {track.title}
                  </p>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                    {track.channelTitle}
                  </p>
                </div>
                {currentTrack?.videoId === track.videoId ? (
                  <div className="playing-bars">
                    <span /><span /><span />
                  </div>
                ) : (
                  <button
                    onClick={(e) => { e.stopPropagation(); removeFromQueue(track.videoId); }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      fontSize: '1rem',
                      padding: '0.25rem',
                    }}
                    title="Remove from queue"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
