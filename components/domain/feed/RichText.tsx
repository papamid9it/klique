"use client";

import { Formatted } from "@/components/ui/Formatted";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { ProfileTrigger } from "@/components/providers/ProfileCardProvider";
import { VerifiedCheck } from "@/components/ui/VerifiedCheck";
import type { TextRefsDTO } from "@/lib/types";
import { richTokens } from "@/lib/automod";

/**
 * A post's or comment's text: links open in a new tab, @people open their card, @communities are a chip (with the
 * verified badge) to the community; a #word is plain text (no #tags any more). Only names the server resolved (`refs`) become links:
 * anything else stays plain text. Never injects HTML.
 */
export function RichText({ text, refs, formatted }: { text: string; refs?: TextRefsDTO | null; /** bold, italic and so on: posts, not their comments */ formatted?: boolean }) {
  if (formatted) return <Formatted text={text} plain={(t) => <PlainRichText text={t} refs={refs} />} />;
  return <PlainRichText text={text} refs={refs} />;
}

function PlainRichText({ text, refs }: { text: string; refs?: TextRefsDTO | null }) {
  const people = new Map((refs?.users ?? []).map((u) => [u.handle.toLowerCase(), u]));
  const communities = new Map((refs?.communities ?? []).map((c) => [c.slug.toLowerCase(), c]));
  const out: ReactNode[] = [];
  let last = 0;
  // links (bare ones like google.com too), @names and #words: the one rule in lib/automod (Dec 2026)
  for (const tk of richTokens(text)) {
    const at = tk.start;
    if (at > last) out.push(text.slice(last, at));
    const raw = text.slice(tk.start, tk.end);
    if (tk.link) {
      out.push(
        <a key={at} href={tk.link.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="break-all text-accent-text underline underline-offset-2 hover:opacity-80">
          {raw}
        </a>,
      );
    } else if (tk.mention) {
      const key = tk.mention.toLowerCase();
      const person = people.get(key);
      const community = communities.get(key);
      if (person) {
        out.push(
          <ProfileTrigger key={at} handle={person.handle} className="font-semibold text-accent-text hover:underline">
            @{person.handle}
          </ProfileTrigger>,
        );
      } else if (community) {
        out.push(
          <Link key={at} href={`/communities/${community.slug}`} className="inline-flex items-center gap-1 rounded-full bg-raised px-2 py-px align-baseline text-[0.92em] font-semibold text-ink hover:underline">
            {community.name}
            <VerifiedCheck on={community.verified} size={12} />
          </Link>,
        );
      } else out.push(raw);
    } else {
      // no #tags any more (posts carry their community's tag): a #word is just text
      out.push(raw);
    }
    last = tk.end;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out.map((n, i) => (typeof n === "string" ? <Fragment key={`t${i}`}>{n}</Fragment> : n))}</>;
}
