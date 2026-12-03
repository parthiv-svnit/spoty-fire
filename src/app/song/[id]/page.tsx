import { Suspense } from 'react';
import type { Metadata } from 'next';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { SongView } from '@/components/views/SongView';

export const metadata: Metadata = { title: 'Song' };

export default function SongPage() {
  return (
    <Suspense fallback={<><HeroSkeleton /><div className="page"><RowsSkeleton /></div></>}>
      <SongView />
    </Suspense>
  );
}
