"use client";

import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * A form that starts clean every time its page is opened again (Dec 2026). With cacheComponents on, Next keeps a page
 * you've left alive in the background (React's Activity) and shows it again as you left it: after "Send for review",
 * Create ad came back with the last ad still filled in and its button still spinning. Effects run again when a kept
 * page is shown, so a second run means "opened again": the children start over. `id` starts over too when it changes
 * (e.g. ?edit=a then ?edit=b on the same page).
 */
export function FreshEachVisit({ id = "", children }: { id?: string; children: ReactNode }) {
  const [visit, setVisit] = useState(0);
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (shown.current) setVisit((v) => v + 1);
    shown.current = true;
  }, []);
  return <Fragment key={`${id}:${visit}`}>{children}</Fragment>;
}
