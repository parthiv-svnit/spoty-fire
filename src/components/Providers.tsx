'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { getQueryClient } from '@/lib/queryClient';
import { Toaster } from './ui/Toaster';
import { AppEffects } from './AppEffects';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={getQueryClient()}>
      {children}
      <AppEffects />
      <Toaster />
    </QueryClientProvider>
  );
}
