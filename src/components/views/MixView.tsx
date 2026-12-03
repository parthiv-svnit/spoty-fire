'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ListMusic, Plus, Share2 } from 'lucide-react';
import { useTint } from '@/hooks/useTint';
import { useUserStore } from '@/store/userStore';
import { Artwork } from '@/components/ui/Artwork';
import { Empty } from '@/components/ui/Empty';
import { toast } from '@/components/ui/Toaster';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { ActionsBar, Hero } from '@/components/music/Hero';
import { TrackList } from '@/components/music/TrackList';
import { copyLink, mixQuery, playTracks, shuffleTracks } from '@/lib/playback';
import { totalDuration } from '@/lib/music/client';
import { api } from '@/lib/apiClient';
import { MY_PLAYLISTS_KEY } from '@/hooks/useMyPlaylists';
import type { PlaylistSummary } from '@/lib/users';

export function MixView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const user = useUserStore((s) => s.user);
  const { data: pl, isPending, isError } = useQuery(mixQuery(id));
  const tint = useTint(pl?.thumbnailUrl);
  const [saving, setSaving] = useState(false);

  if (isPending) return <><HeroSkeleton /><div className="page"><RowsSkeleton /></div></>;
  if (isError || !pl) {
    return <div className="page"><Empty icon={<ListMusic size={26} />} title="Playlist not found">It may be private or no longer available.</Empty></div>;
  }
  const source = `Playlist · ${pl.title}`;
  const duration = totalDuration(pl.tracks);

  const saveCopy = async () => {
    if (!user) {
      router.push('/login');
      return;
    }
    setSaving(true);
    try {
      const created = await api<PlaylistSummary>('/api/playlists', {
        method: 'POST',
        body: { title: pl.title.slice(0, 100), description: pl.description?.slice(0, 300), isPublic: false, tracks: pl.tracks.slice(0, 500) },
      });
      await qc.invalidateQueries({ queryKey: MY_PLAYLISTS_KEY });
      toast(`Saved “${created.title}” to your library (private)`, 'success', { label: 'Open', onClick: () => router.push(`/playlist/${created.id}`) });
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ ['--tint' as string]: tint }}>
      <Hero
        tint={tint}
        art={<Artwork src={pl.thumbnailUrl} seed={pl.id} className="hero-art" eager icon={<ListMusic size={40} />} />}
        kind="Playlist"
        title={pl.title}
        description={pl.description}
        meta={
          <>
            {pl.author && <b>{pl.author}</b>}
            <span className={pl.author ? 'dot' : ''}>{pl.stats ?? `${pl.tracks.length} songs${duration ? `, ${duration}` : ''}`}</span>
          </>
        }
      />
      <ActionsBar
        tracks={pl.tracks}
        source={source}
        onPlay={() => playTracks(pl.tracks, 0, source)}
        onShuffle={() => shuffleTracks(pl.tracks, source)}
        menuTitle={pl.title}
        menuExtra={[{ label: 'Share playlist', icon: <Share2 size={18} />, onSelect: () => void copyLink(`/mix/${pl.id}`) }]}
        extra={
          <button type="button" className="btn btn-outline" onClick={saveCopy} disabled={saving || !pl.tracks.length} title="Save a copy to your library">
            {saving ? <span className="spinner" /> : <Plus size={16} />} Save to library
          </button>
        }
      />
      <div className="page" style={{ paddingTop: 0 }}>
        {pl.tracks.length ? (
          <TrackList tracks={pl.tracks} source={source} showHeader />
        ) : (
          <Empty icon={<ListMusic size={26} />} title="This playlist is empty" />
        )}
      </div>
    </div>
  );
}
