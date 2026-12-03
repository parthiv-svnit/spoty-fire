import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PageSkeleton } from '@/components/ui/Skeletons';
import { LibraryView } from '@/components/views/LibraryView';

export const metadata: Metadata = { title: 'Library' };

export default function LibraryPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LibraryView />
    </Suspense>
  );
}
