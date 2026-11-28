'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { ReadonlyURLSearchParams } from 'next/navigation';

export interface ReplaceRouter {
  replace: (href: string, options?: { scroll?: boolean }) => void;
}

/**
 * Coordinates rapid consecutive query parameter updates without letting
 * intermediate Next.js searchParams commits clobber newer pending updates.
 */
export function useUrlQueryUpdater(
  pathname: string,
  searchParams: ReadonlyURLSearchParams,
  router: ReplaceRouter,
) {
  const latestQueryRef = useRef(searchParams.toString());
  const pendingQueryRef = useRef<string | null>(null);

  useEffect(() => {
    const current = searchParams.toString();
    if (pendingQueryRef.current !== null && current !== pendingQueryRef.current) {
      return;
    }
    pendingQueryRef.current = null;
    latestQueryRef.current = current;
  }, [searchParams]);

  return useCallback(
    (updates: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(latestQueryRef.current);
      if (resetPage) {
        next.delete('page');
      }
      for (const [key, value] of Object.entries(updates)) {
        if (
          value === null ||
          (key !== 'branch' && value.trim() === '') ||
          (key === 'page' && value === '1')
        ) {
          next.delete(key);
        } else {
          next.set(key, value);
        }
      }
      const query = next.toString();
      latestQueryRef.current = query;
      if (query === searchParams.toString()) {
        pendingQueryRef.current = null;
        return;
      }
      pendingQueryRef.current = query;
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );
}

