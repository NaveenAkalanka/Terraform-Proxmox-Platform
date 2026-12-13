import { useSyncExternalStore } from 'react';

const subscribers = new Map<string, (cb: () => void) => () => void>();

function subscribeTo(query: string) {
  const cached = subscribers.get(query);
  if (cached) return cached;
  const fn = (cb: () => void) => {
    const mql = window.matchMedia(query);
    mql.addEventListener('change', cb);
    return () => mql.removeEventListener('change', cb);
  };
  subscribers.set(query, fn);
  return fn;
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(subscribeTo(query), () => window.matchMedia(query).matches, () => false);
}

export const useIsDesktop = () => useMediaQuery('(min-width: 1024px)');
export const usePrefersReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)');
