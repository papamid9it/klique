"use client";

import { Fragment, type ReactNode } from "react";
import { linkMatches } from "@/lib/automod";

/**
 * Plain text with clickable links (Dec 2026): written-out links and bare ones ("google.com", "www.x.com", opened as
 * https://), by the one rule in lib/automod linkMatches, so "e.g.", "1.2.3", "notes.txt" and emails stay text. Never
 * injects HTML.
 */
export function Linkified({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const l of linkMatches(text)) {
    if (l.start > last) out.push(text.slice(last, l.start));
    out.push(
      <a key={l.start} href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="break-all text-accent-text underline underline-offset-2 hover:opacity-80">
        {l.text}
      </a>,
    );
    last = l.end;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out.map((n, i) => (typeof n === "string" ? <Fragment key={`t${i}`}>{n}</Fragment> : n))}</>;
}
