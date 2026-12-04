'use client';

import { useSyncExternalStore } from 'react';

/** Live `matchMedia` result (false during SSR / prerender). */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export const PHONE_QUERY = '(max-width: 760px)';
/** Phone-sized layout (matches the CSS breakpoint). */
export const usePhone = () => useMedia(PHONE_QUERY);
