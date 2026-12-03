import { Suspense } from 'react';
import type { Metadata } from 'next';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { AlbumView } from '@/components/views/AlbumView';

export const metadata: Metadata = { title: 'Album' };

export default function AlbumPage() {
  return (
    <Suspense fallback={<><HeroSkeleton /><div className="page"><RowsSkeleton /></div></>}>
      <AlbumView />
    </Suspense>
  );
}
