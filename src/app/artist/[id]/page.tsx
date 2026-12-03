import { Suspense } from 'react';
import type { Metadata } from 'next';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { ArtistView } from '@/components/views/ArtistView';

export const metadata: Metadata = { title: 'Artist' };

export default function ArtistPage() {
  return (
    <Suspense fallback={<><HeroSkeleton round /><div className="page"><RowsSkeleton /></div></>}>
      <ArtistView />
    </Suspense>
  );
}
