'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useUserStore } from '@/store/userStore';
import { useHydrated } from '@/hooks/useHydrated';
import { PageSkeleton } from '@/components/ui/Skeletons';

/** /profile → your own profile, or the login page. */
export function MyProfileRedirect() {
  const router = useRouter();
  const hydrated = useHydrated();
  const user = useUserStore((s) => s.user);
  const status = useUserStore((s) => s.status);
  useEffect(() => {
    if (!hydrated) return;
    if (user) router.replace(`/profile/${user.username}`);
    else if (status !== 'unknown') router.replace('/login?next=/profile');
  }, [hydrated, user, status, router]);
  return <PageSkeleton />;
}
