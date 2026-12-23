'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export function useTabParam<T extends string>(
  param: string,
  allowed: readonly T[],
  fallback: T,
): [T, (next: T) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const raw = searchParams.get(param);
  const fromUrl =
    raw && (allowed as readonly string[]).includes(raw)
      ? (raw as T)
      : fallback;
  const [tab, setTabState] = useState<T>(fromUrl);

  useEffect(() => {
    setTabState(fromUrl);
  }, [fromUrl]);

  const setTab = useCallback(
    (next: T) => {
      setTabState(next);
      const params = new URLSearchParams(searchParams.toString());
      if (next === fallback) {
        params.delete(param);
      } else {
        params.set(param, next);
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [fallback, param, pathname, router, searchParams],
  );

  return [tab, setTab];
}
