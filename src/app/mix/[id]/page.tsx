import { Suspense } from 'react';
import type { Metadata } from 'next';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { MixView } from '@/components/views/MixView';

export const metadata: Metadata = { title: 'Playlist' };

export default function MixPage() {
  return (
    <Suspense fallback={<><HeroSkeleton /><div className="page"><RowsSkeleton /></div></>}>
      <MixView />
    </Suspense>
  );
}
