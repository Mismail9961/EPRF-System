"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Fetches a page once the pointer has rested on its link, so the click finds it
 * ready. The short wait means sweeping across a list fetches nothing.
 */
export function usePrefetchIntent() {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = useCallback(() => clearTimeout(timer.current), []);
  useEffect(() => cancel, [cancel]);

  return useCallback(
    (href: string) => ({
      onPointerEnter: () => {
        cancel();
        timer.current = setTimeout(() => router.prefetch(href), 80);
      },
      onPointerLeave: cancel,
    }),
    [cancel, router],
  );
}
