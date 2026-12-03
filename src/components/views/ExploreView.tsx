'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { useHomeFeed } from '@/lib/music/hooks';
import { CardsSkeleton } from '@/components/ui/Skeletons';
import { CatalogueShelf } from '@/components/music/Shelf';
import { MediaCard } from '@/components/music/MediaCard';
import { itemKey } from '@/lib/music/client';
import type { Shelf } from '@/lib/music/types';
import { moodHref } from './HomeView';

function MoodPage({ params, title }: { params: string; title: string }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ['mood', params],
    queryFn: () => api<{ title: string; shelves: Shelf[] }>(`/api/music/mood?params=${encodeURIComponent(params)}`),
    staleTime: 30 * 60_000,
  });
  return (
    <div className="page">
      <section className="section">
        <Link href="/explore" className="btn btn-ghost btn-sm" style={{ marginLeft: -10, marginBottom: 8 }}><ChevronLeft size={16} /> Explore</Link>
        <h1>{data?.title ?? title}</h1>
      </section>
      {isPending && <section className="section"><CardsSkeleton /></section>}
      {isError && <p className="muted" style={{ marginTop: 24 }}>Couldn’t load this category. Please try again.</p>}
      {data?.shelves.map((s) => (
        <section className="section" key={s.title}>
          <div className="section-head"><h2>{s.title}</h2></div>
          <div className="card-grid">
            {s.items.map((item) => <MediaCard key={itemKey(item)} item={item} />)}
          </div>
        </section>
      ))}
    </div>
  );
}

export function ExploreView() {
  const sp = useSearchParams();
  const mood = sp.get('mood');
  const { data, isPending } = useHomeFeed();
  if (mood) return <MoodPage params={mood} title={sp.get('title') ?? 'Explore'} />;

  const releases = data?.shelves.filter((s) => /new|chart|top|trending/i.test(s.title)) ?? [];
  return (
    <div className="page">
      <section className="section">
        <h1 style={{ marginBottom: 8 }}>Explore</h1>
        <p>New releases, charts, and music for every moment.</p>
      </section>
      {isPending && <section className="section"><CardsSkeleton /></section>}
      {releases.map((s) => <CatalogueShelf key={s.title} shelf={s} />)}
      {data?.moods.length ? (
        <section className="section">
          <div className="section-head"><h2>Moods &amp; genres</h2></div>
          <div className="mood-grid">
            {data.moods.map((m) => (
              <Link key={m.params} href={moodHref(m)} className="mood" style={{ ['--mood' as string]: m.color }}>
                {m.title}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
