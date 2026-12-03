'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/apiClient';
import type { HomeFeed } from './types';

export function useHomeFeed() {
  return useQuery({
    queryKey: ['home'],
    queryFn: () => api<HomeFeed & { notice?: string }>('/api/music/home'),
    staleTime: 15 * 60_000,
  });
}
