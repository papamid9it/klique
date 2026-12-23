"use client";

import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { softNavigate } from "@/lib/nav";

// the addresses this tab put pages on (a section, then a room in it), so each Back steps back instead of leaving
const pushed: string[] = [];

/**
 * A list row's own page, in the address (Dec 2026): `?settings=rooms&page=<id>`. Opening one adds a history step, so
 * the browser's Back returns to the list; the page's "‹ Back" does the same. A link straight to a page still opens it,
 * and its Back then goes to the list.
 */
export function useSubPage(key = "page") {
  const sp = useSearchParams();
  const page = sp.get(key);
  const open = useCallback(
    (id: string) => {
      const url = new URL(window.location.href);
      url.searchParams.set(key, id);
      const href = url.pathname + url.search;
      pushed.push(href);
      softNavigate(href);
    },
    [key],
  );
  const back = useCallback(() => {
    const url = new URL(window.location.href);
    const at = pushed.lastIndexOf(url.pathname + url.search);
    if (at >= 0) {
      pushed.length = at;
      window.history.back();
      return;
    }
    url.searchParams.delete(key);
    softNavigate(url.pathname + url.search, { replace: true });
  }, [key]);
  return { page, open, back };
}
