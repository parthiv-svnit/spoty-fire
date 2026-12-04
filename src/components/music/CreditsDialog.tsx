'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { create } from 'zustand';
import { BadgeCheck, Disc3, Eye, FileText, Mic2, PenLine, SlidersHorizontal, Users } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { Artwork } from '@/components/ui/Artwork';
import { api } from '@/lib/apiClient';
import { artistsOf, formatDuration } from '@/lib/music/client';
import { formatCount } from '@/lib/music/views';
import type { SongCredits, Track } from '@/lib/music/types';
import { ArtistLinks } from './ArtistLinks';

interface CreditsUi {
  track: Track | null;
  open: (track: Track) => void;
  close: () => void;
}

/** Global "View song credits" dialog state (one dialog for the whole app). */
export const useCredits = create<CreditsUi>()((set) => ({
  track: null,
  open: (track) => set({ track }),
  close: () => set({ track: null }),
}));

export const openCredits = (track: Track) => useCredits.getState().open(track);

export const creditsQuery = (videoId: string) => ({
  queryKey: ['credits', videoId],
  queryFn: () => api<SongCredits>(`/api/music/credits?videoId=${encodeURIComponent(videoId)}`),
  staleTime: 6 * 60 * 60_000,
});

function iconFor(label: string) {
  if (/perform/i.test(label)) return <Mic2 size={16} />;
  if (/writ|compos|lyric/i.test(label)) return <PenLine size={16} />;
  if (/produc|engineer|mix|master/i.test(label)) return <SlidersHorizontal size={16} />;
  if (/metadata|source|label|provided/i.test(label)) return <BadgeCheck size={16} />;
  return <Users size={16} />;
}

function Body({ track }: { track: Track }) {
  const { data, isPending, isError } = useQuery(creditsQuery(track.videoId));
  const artistIds = new Map(artistsOf(track).filter((a) => a.id).map((a) => [a.name.toLowerCase(), a.id!]));
  const views = data?.views ?? null;

  return (
    <>
      <div className="credits-head">
        <Artwork src={track.thumbnailUrl} seed={track.videoId} className="credits-art" eager />
        <div style={{ minWidth: 0 }}>
          <div className="credits-title">{track.title}</div>
          <div className="credits-sub"><ArtistLinks track={track} /></div>
          <div className="credits-chips">
            <span className="kind-pill">{track.kind === 'video' ? 'Video' : 'Song'}</span>
            {track.duration ? <span className="kind-pill">{formatDuration(track.duration)}</span> : null}
            {views ? (
              <span className="kind-pill" title={`${views.toLocaleString('en')} ${track.kind === 'video' ? 'views' : 'plays'}`}>
                <Eye size={12} /> {formatCount(views)} {track.kind === 'video' ? 'views' : 'plays'}
              </span>
            ) : isPending ? (
              <span className="sk" style={{ width: 84, height: 22, borderRadius: 99 }} />
            ) : null}
          </div>
        </div>
      </div>

      {isPending ? (
        <div className="credits-list">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="credit">
              <div className="sk sk-text" style={{ width: 90 }} />
              <div className="sk sk-text" style={{ width: `${50 + i * 10}%`, height: 16, marginTop: 8 }} />
            </div>
          ))}
        </div>
      ) : isError || !data?.sections.length ? (
        <div className="credits-empty">
          <FileText size={22} />
          <p>{isError ? 'Credits couldn’t be loaded right now.' : 'No credits are available for this upload.'}</p>
        </div>
      ) : (
        <dl className="credits-list">
          {data.sections.map((s) => (
            <div key={s.label} className="credit">
              <dt>{iconFor(s.label)} {s.label}</dt>
              {s.names.map((name) => {
                const id = artistIds.get(name.toLowerCase());
                return (
                  <dd key={name}>
                    {id ? <Link href={`/artist/${id}`} onClick={() => useCredits.getState().close()}>{name}</Link> : name}
                  </dd>
                );
              })}
            </div>
          ))}
        </dl>
      )}
      {track.album?.name && (
        <div className="credits-album">
          <Disc3 size={15} />
          <span className="truncate">
            From {track.album.id ? <Link href={`/album/${track.album.id}`} onClick={() => useCredits.getState().close()}>{track.album.name}</Link> : track.album.name}
          </span>
        </div>
      )}
    </>
  );
}

/** Mounted once (in Providers). */
export function CreditsHost() {
  const track = useCredits((s) => s.track);
  const close = useCredits((s) => s.close);
  return (
    <Dialog open={Boolean(track)} onClose={close} title="Song credits" width={460}>
      {track && <Body track={track} />}
    </Dialog>
  );
}
