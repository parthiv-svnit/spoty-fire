import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PageSkeleton } from '@/components/ui/Skeletons';
import { ProfileView } from '@/components/profile/ProfileView';

export const metadata: Metadata = { title: 'Profile' };

// The profile id is only known at request time, so the client view streams in under Suspense.
export default function ProfilePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProfileView />
    </Suspense>
  );
}
