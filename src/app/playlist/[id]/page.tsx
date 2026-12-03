import { Suspense } from 'react';
import type { Metadata } from 'next';
import { HeroSkeleton, RowsSkeleton } from '@/components/ui/Skeletons';
import { PlaylistView } from '@/components/views/PlaylistView';

export const metadata: Metadata = { title: 'Playlist' };

// The playlist id is only known at request time, so the client view streams in under Suspense.
export default function PlaylistPage() {
  return (
    <Suspense fallback={<><HeroSkeleton /><div className="page"><RowsSkeleton /></div></>}>
      <PlaylistView />
    </Suspense>
  );
}
