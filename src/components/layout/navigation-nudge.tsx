"use client";

import { useEffect, useReducer } from "react";

const EVERY_MS = 100;
const GIVE_UP_MS = 15_000;

/** The address a plain click on a link inside the app leads to, or null for any other click. */
function destination(event: MouseEvent): string | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(link instanceof HTMLAnchorElement) || link.origin !== location.origin) return null;
  if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return null;
  return link.href;
}

/**
 * Works around vercel/next.js#100436: a click on a link whose page was being
 * prefetched can load everything and then never show it, because React is not told
 * to try again. Any state update makes it try, so after a click this makes empty
 * ones until the address changes. Remove it once Next.js fixes the bug;
 * tests/e2e/navigation.spec.ts shows whether it is still needed.
 */
export function NavigationNudge() {
  const [, nudge] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const onClick = (event: MouseEvent) => {
      const to = destination(event);
      if (!to || to === location.href) return;
      clearInterval(timer);
      const from = location.href;
      const started = Date.now();
      timer = setInterval(() => {
        if (location.href !== from || Date.now() - started > GIVE_UP_MS) clearInterval(timer);
        else nudge();
      }, EVERY_MS);
    };
    // Capture: links inside menus stop the event before it reaches the document.
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clearInterval(timer);
    };
  }, []);

  return null;
}
