import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PageSkeleton } from '@/components/ui/Skeletons';
import { PartyView } from '@/components/party/PartyView';

export const metadata: Metadata = { title: 'Listen together' };

export default function SyncPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PartyView />
    </Suspense>
  );
}
