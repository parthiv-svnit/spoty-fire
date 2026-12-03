import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './apiClient';

function make() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 15 * 60_000,
        refetchOnWindowFocus: false,
        // 4xx won't fix themselves; retry network / 5xx once.
        retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 1,
      },
    },
  });
}

let browserClient: QueryClient | undefined;

/** One client per server render, one shared client in the browser (also used outside React). */
export function getQueryClient(): QueryClient {
  if (typeof window === 'undefined') return make();
  browserClient ??= make();
  return browserClient;
}
