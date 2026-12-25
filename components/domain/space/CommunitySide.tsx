"use client";

import Link from "next/link";
import { EventService } from "@/app/services/EventService";
import { Icon } from "@/components/ui/Icon";
import { formatDateShort, compactCount, eventDate } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import type { CommunityDTO } from "@/lib/types";

/**
 * The right side of a community's pages on wide screens (Dec 2026, the desktop polish): what it is, how many are in it
 * and online, and what's coming up, so a page with a few cards doesn't sit in an empty window. Boxes with nothing in
 * them don't show. Hidden below 1280px wide.
 */
export function CommunitySide({ c }: { c: CommunityDTO }) {
  const upcoming = useApi(() => EventService.list({ community: c.slug, scope: "all" }), [c.slug], { key: `side-events:${c.slug}` });
  const events = (upcoming.data?.items ?? []).slice(0, 3);
  const box = "rounded-card border border-line bg-surface p-4";
  return (
    <aside aria-label={`About ${c.name}`} className="hidden w-[300px] shrink-0 space-y-3 border-l border-line px-4 pt-5 pb-4 xl:block">
      <section className={box}>
        <h2 className="text-[15px] font-semibold">About</h2>
        {c.description && <p className="mt-1.5 line-clamp-5 text-[13.5px] leading-relaxed text-ink-muted">{c.description}</p>}
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-muted">
          {c.memberCount != null && (
            <span className="inline-flex items-center gap-1.5">
              <Icon name="users" size={13} /> {compactCount(c.memberCount)} {c.memberCount === 1 ? "member" : "members"}
            </span>
          )}
          {!!c.onlineCount && (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-success" /> {compactCount(c.onlineCount)} online
            </span>
          )}
        </p>
      </section>
      {events.length > 0 && (
        <section className={box}>
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">Coming up</h2>
            <Link href={`/communities/${c.slug}?view=events`} className="text-[13px] font-medium text-ink-muted hover:text-ink">
              See all
            </Link>
          </div>
          <ul className="mt-2 space-y-1">
            {events.map((e) => (
              <li key={e.id}>
                <Link href={`/events/${e.id}`} className="-mx-2 flex items-center gap-3 rounded-control px-2 py-2 hover:bg-raised">
                  <span className="flex size-10 shrink-0 flex-col items-center justify-center rounded-control bg-raised leading-none">
                    <span className="text-[10px] font-semibold text-ink-muted uppercase">{new Date(e.startsAt).toLocaleDateString("en-GB", { month: "short", timeZone: e.timeZone || undefined })}</span>
                    <span className="text-[15px] font-bold">{new Date(e.startsAt).toLocaleDateString("en-GB", { day: "numeric", timeZone: e.timeZone || undefined })}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold">{e.title}</span>
                    <span className="block truncate text-[12.5px] text-ink-muted">{eventDate(e)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
