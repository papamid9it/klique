"use client";

import { HeaderIcons } from "./HeaderIcons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { DiscoverService } from "@/app/services/DiscoverService";
import { CommunityRow } from "@/components/domain/CommunityRow";
import { SponsoredBox, useAds } from "@/components/domain/ads/Sponsored";
import { usePlace } from "@/components/providers/PlaceProvider";
import { Icon } from "@/components/ui/Icon";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { useApi } from "@/lib/hooks/useApi";
import { DesktopPrompt } from "@/components/domain/DesktopPrompt";
import { ScopeButton } from "@/components/domain/places/ScopeButton";

export function RightRail() {
  const { where, ready } = usePlace();
  const { data, loading, error } = useApi(() => DiscoverService.discover(where), [where], { key: `discover:${where}`, wait: !ready });

  const [railAd] = useAds("home-rail", {}, true, { rotate: true });
  const picks = data?.suggestedCommunities.filter((c) => !c.viewer.isMember).slice(0, 3) ?? [];

  return (
    // the suggestions scroll; the "built for your city" line stays pinned at the bottom, below them (never over them)
    <aside data-right-rail="" className="sticky top-0 hidden h-dvh flex-col border-l border-line xl:flex" aria-label="Suggestions">
      {/* each card keeps its full height (never squeezed or clipped); the list scrolls instead, with the thin scrollbar that shows on hover */}
      <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-6 pt-7 pb-4 [&>*]:shrink-0">
      <div className="flex items-center gap-1">
      <RailSearch placeholder="Search Klique" />
      {/* Notifications: the top right of the page on Home (messages are in the panel beside the rail) */}
      <HeaderIcons />
      </div>
      {/* the place the home feed is for (it used to sit in the left panel) */}
      <ScopeButton variant="pill" className="self-start" />

      <section aria-labelledby="rail-communities">
        <h2 id="rail-communities" className="mb-3 text-base font-semibold tracking-tight">
          Communities for you
        </h2>
        {loading && !data ? (
          <RowSkeleton rows={3} />
        ) : error ? (
          <p className="text-sm text-ink-muted">Couldn&apos;t load suggestions right now.</p>
        ) : picks.length ? (
          <ul className="divide-y divide-line">
            {picks.map((c) => (
              <li key={c.id}>
                <CommunityRow community={c} compact />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-muted">You&apos;re in every community here. Start a new one?</p>
        )}
      </section>

      {railAd && <SponsoredBox ad={railAd} />}

      <DesktopPrompt />

      <PlansCard />
      </div>
      <RailFooter className="shrink-0 px-6 pt-3 pb-7" />
    </aside>
  );
}

/**
 * The Lite and Pro card, opening the pricing page (the right rail, and Communities home's side column). Closable for good
 * (Dec 2026, the desktop polish: it was there on every visit), and never shown to someone already on a paid plan.
 */
export function PlansCard() {
  const { user } = useAuth();
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(PLANS_CARD_KEY) === "closed");
    } catch {
      setHidden(false);
    }
  }, []);
  if (hidden || (user?.badge && user.badge !== "team")) return null;
  const close = () => {
    setHidden(true);
    try {
      localStorage.setItem(PLANS_CARD_KEY, "closed");
    } catch {
      /* hidden for this visit */
    }
  };
  return (
    <div className="relative">
      <Link href="/pricing" className="group block rounded-card border border-line bg-surface p-5 transition hover:border-ink-muted/60" aria-labelledby="rail-pro">
        <p className="flex items-center gap-2">
          <span className="rounded-full bg-accent px-1.5 py-px text-[12px] font-bold tracking-wide text-accent-ink">PRO</span>
          <span className="rounded-full border border-accent-text/60 px-1.5 py-px text-[12px] font-bold tracking-wide text-accent-text">LITE</span>
        </p>
        <h2 id="rail-pro" className="mt-2.5 pr-6 text-[15px] leading-snug font-semibold">
          Start more kliques, show more of you.
        </h2>
        <p className="mt-1 text-[13px] text-ink-muted">More kliques, more profile photos and videos, and a badge by your name.</p>
        <span className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold group-hover:underline">
          See plans <Icon name="arrow-up-right" size={13} />
        </span>
      </Link>
      <button type="button" onClick={close} aria-label="Close the plans card" title="Close" className="absolute top-3 right-3 inline-flex size-7 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}

const PLANS_CARD_KEY = "klique.plansCard";

/** "klique. is built for your city · Change the mood". */
export function RailFooter({ className = "" }: { className?: string }) {
  return (
    <p className={`eyebrow leading-relaxed normal-case ${className}`}>
      klique. is built for your city{" "}
      <Link href="/settings#appearance" className="underline underline-offset-2 hover:text-ink">
        Change the mood
      </Link>
      .
    </p>
  );
}

/** "Search scenes, people, events" at the top of Home's right panel: Enter opens the search page. */
export function RailSearch({ placeholder = "Search scenes, people, events" }: { /** a shorter one where the box is narrow */ placeholder?: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form
      className="min-w-0 flex-1"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
      }}
    >
      <label htmlFor="rail-search" className="sr-only">
        Search scenes, people, events
      </label>
      <div className="relative">
        <Icon name="search" size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-muted" />
        <input
          id="rail-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          className="h-11 w-full rounded-control border border-line bg-surface pr-3 pl-10 text-sm text-ink placeholder:text-ink-muted/80 focus:border-accent-text"
        />
      </div>
    </form>
  );
}
