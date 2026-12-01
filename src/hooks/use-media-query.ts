'use client';

import { useSyncExternalStore } from 'react';

/**
 * Theo dõi media query phía client mà không gây hydration mismatch.
 */
export function useMediaQuery(query: string, serverDefault = true): boolean {
  return useSyncExternalStore(
    (callback) => {
      if (typeof window === 'undefined') return () => {};
      const mediaQuery = window.matchMedia(query);
      mediaQuery.addEventListener('change', callback);
      return () => mediaQuery.removeEventListener('change', callback);
    },
    () => (typeof window !== 'undefined' ? window.matchMedia(query).matches : serverDefault),
    () => serverDefault
  );
}

export function useIsDesktop(): boolean {
  return useMediaQuery('(min-width: 768px)', true);
}
