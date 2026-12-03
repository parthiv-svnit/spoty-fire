'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/apiClient';
import { useUserStore } from '@/store/userStore';
import type { PlaylistSummary } from '@/lib/users';

export const MY_PLAYLISTS_KEY = ['playlists', 'mine'] as const;

/** The signed-in user's playlists (empty when signed out). */
export function useMyPlaylists() {
  const userId = useUserStore((s) => s.user?.id);
  return useQuery({
    queryKey: [...MY_PLAYLISTS_KEY, userId],
    queryFn: () => api<PlaylistSummary[]>('/api/playlists?mine=1'),
    enabled: Boolean(userId),
    staleTime: 30_000,
  });
}
