"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { EventService } from "@/app/services/EventService";
import { DesktopPrompt } from "@/components/domain/DesktopPrompt";
import { JoinButton } from "@/components/domain/JoinButton";
import { HeaderIcons } from "@/components/layout/HeaderIcons";
import { ScopeButton } from "@/components/domain/places/ScopeButton";
import { PlansCard, RailFooter, RailSearch } from "@/components/layout/RightRail";
import { crewHref } from "@/components/domain/crews/parts";
import { useToast } from "@/components/providers/ToastProvider";
import { useAuth } from "@/components/providers/AuthProvider";
import { usePlace } from "@/components/providers/PlaceProvider";
import { Cover } from "@/components/ui/Cover";
import { cx } from "@/components/ui/cx";
import { eventPhoto } from "@/lib/fake";
import { compactCount, dateChip, formatDateShort, formatTime, goingText, membersShown } from "@/lib/format";
import { useNow } from "@/lib/hooks/useApi";
import { useHomeKliques } from "./useHomeKliques";
import { SponsoredBox, SponsoredEventTile, SponsoredListRow, useAds, useHomepageAd } from "@/components/domain/ads/Sponsored";
import type { AdDTO, CommunityCardDTO, EventDTO, MyCommunityDTO } from "@/lib/types";

/** a small section label */
const LABEL = "text-[13px] font-semibold text-ink-muted";
/** a small "All events →" link */
const MORE = "mt-3 inline-block text-[13px] font-semibold text-ink-muted hover:text-ink";
const ROW = "flex min-h-11 items-center gap-3 border-b border-line py-2";

/**
 * Communities home on big screens, "city poster": a huge "LAGOS THIS WEEK" with a few counts, the featured event as
 * a poster beside the next four, then your communities and communities for you; kliques, the desktop app and plans
 * sit in the right panel (CityPosterRail), or under the poster below 1280px.
 * Square corners, mono labels and 1px lines, in the mood's colours. Phones keep the plain layout.
 */
export function CityPoster({
  events,
  loading,
  onChange,
  weekCount,
  forming,
  mine,
  suggested,
  ad,
}: {
  /** the Homepage ad (lib/ads), when one is running for this person */
  ad?: AdDTO | null;
  events: EventDTO[];
  loading: boolean;
  onChange: () => void;
  /** events here in the next 7 days (null: not known) */
  weekCount: number | null;
  /** kliques heading to this week's events */
  forming: number;
  mine: MyCommunityDTO[];
  mineLoading: boolean;
  suggested: CommunityCardDTO[];
}) {
  const toast = useToast();
  const { requireAuth } = useAuth();
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState<Record<string, CommunityCardDTO>>({});
  // one ad on Home (Dec 2026: never the same one twice): the side panel's, or else the Homepage one. Under 1280px
  // there's no side panel, so it comes with the desktop app and plans below
  // (event ads go among the events above, never here)
  const [sideAd] = useAds("home-rail", {}, true, { rotate: true });
  const railAd = (sideAd?.kind === "brand" ? sideAd : null) ?? (ad?.kind === "brand" ? ad : null);
  // a sponsored community (lib/ads "Communities lists") is the first row of Communities for you (Dec 2026); the same
  // community isn't listed twice
  const [listAd] = useAds("communities", { count: 1 }, true, { rotate: true });
  const sponsoredC = listAd?.community ?? null;
  const forYouList = suggested.filter((c) => c.id !== sponsoredC?.id).slice(0, sponsoredC ? 3 : 4);
  const top = events[0];
  // the next four after the featured one, by date
  // a promoted event (lib/ads "Homepage") is the first of the next four tiles (Dec 2026): never the big poster, and
  // an event already shown here isn't shown twice
  const [eventAd] = useAds("for-you", { count: 1 }, true, { rotate: true });
  const promoted = eventAd?.event && eventAd.event.id !== events[0]?.id ? eventAd : null;
  const next = events
    .slice(1)
    .filter((e) => e.id !== promoted?.event?.id)
    .sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt))
    .slice(0, promoted ? 3 : 4);
  const { label: placeLabel } = usePlace();
  // how many small tiles sit beside the poster: one or two stand at its full height
  const smalls = next.length + (promoted ? 1 : 0);
  const fill = smalls > 0 && smalls <= 2;

  // counts we already have: events this week, kliques heading to them, your communities with something new this week
  const now = useNow();
  const weekAgo = now ? +now - 7 * 24 * 60 * 60 * 1000 : Infinity;
  const active = mine.filter((c) => c.unreadCount > 0 || c.mentions > 0 || (!!c.lastActivityAt && +new Date(c.lastActivityAt) > weekAgo)).length;
  const stats = [
    weekCount ? `${weekCount} ${weekCount === 1 ? "event" : "events"}` : null,
    forming ? `${forming} ${forming === 1 ? "klique" : "kliques"} forming` : null,
    mine.length && active ? `${active} of your communities active` : null,
  ].filter(Boolean);

  async function going(e: EventDTO) {
    // signed out: sign in first (Home is the same for everyone, Dec 2026)
    if (!requireAuth()) return;
    setBusy(true);
    try {
      await EventService.rsvp(e.id);
      onChange();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hidden lg:block">
      {/* the heading, with the counts on the right */}
      {/* app-sized (Dec 2026, the desktop polish): the title, the place beside it and the counts in one line */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line pb-4">
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.01em] text-ink">This week</h1>
        {/* the place it's for, beside the title (it used to sit in the left panel) */}
        <ScopeButton variant="pill" className="max-w-[14rem]" />
        {stats.length > 0 && <p className="text-[13px] text-ink-muted">{stats.join(" · ")}</p>}
      </header>

      {/* the featured event as a poster, the next four beside it */}
      <div className={cx("mt-6 grid gap-6", smalls === 1 ? "min-[1440px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : smalls > 1 || (loading && !top) ? "min-[1440px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "")}>
        {loading && !top ? (
          <div className="skeleton h-[420px] !rounded-hero" aria-hidden="true" />
        ) : !top ? (
          // nothing this week: one line, not a big empty box (Dec 2026, the desktop polish)
          <div className="flex items-center gap-4 rounded-card border border-line px-5 py-4 min-[1440px]:col-span-2">
            <p className="min-w-0 flex-1 text-sm text-ink-muted">Nothing coming up this week. Events from your communities and your city show here.</p>
            <Link href="/events" className="inline-flex h-9 shrink-0 items-center rounded-full bg-accent px-4 text-[13px] font-extrabold text-accent-ink">
              Find events
            </Link>
          </div>
        ) : (
          <article data-hero="" className="relative h-[420px] overflow-hidden bg-black">
            <Link href={`/events/${top.id}`} aria-label={top.title} className="absolute inset-0">
              <Cover src={eventPhoto(top.id, top.coverImage)} seed={top.id} interest={top.interest} className="absolute inset-0 !rounded-none" />
              <span aria-hidden className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,.88)_0%,rgba(0,0,0,.45)_38%,transparent_68%)]" />
            </Link>
            <span className="pointer-events-none absolute top-4 left-4 rounded-full bg-white px-3 py-1 text-[12px] font-extrabold text-black">{formatDateShort(top.startsAt)}</span>
            <div className="pointer-events-none absolute inset-x-6 bottom-6 flex flex-wrap items-end gap-x-6 gap-y-4 text-white">
              <div className="min-w-0 flex-[1_1_320px]">
                <h2 className="line-clamp-2 font-display text-[clamp(30px,3.2vw,48px)] leading-[.92] font-black tracking-[-0.02em] uppercase">{top.title}</h2>
                <p className="mt-2 truncate text-sm text-white/80">{[!top.online && top.venue, top.community?.name, goingText(top.goingCount)].filter(Boolean).join(" · ")}</p>
              </div>
              {top.viewer.rsvp === "going" ? (
                <Link href={`/events/${top.id}`} className="pointer-events-auto inline-flex h-11 shrink-0 items-center rounded-full bg-white/20 px-5 text-sm font-extrabold text-white backdrop-blur-md">
                  You&apos;re going
                </Link>
              ) : (
                <button type="button" disabled={busy} onClick={() => void going(top)} className="pointer-events-auto inline-flex h-11 shrink-0 items-center rounded-full bg-accent px-5 text-sm font-extrabold text-accent-ink transition hover:opacity-90 disabled:opacity-60">
                  I&apos;m going
                </button>
              )}
            </div>
          </article>
        )}

        {/* the next four as a grid of small cards (Dec 2026, the desktop polish); nothing shown when there are none */}
        {(loading && !top) || next.length || promoted ? (
          <section aria-label="Next events" className="min-w-0">
            {loading && !top ? (
              <div className="grid grid-cols-2 gap-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="skeleton h-[190px] !rounded-card" />
                ))}
              </div>
            ) : (
              // one or two: they stand beside the poster at its height (Dec 2026: no empty slots); three or more: a grid
              <ol className={cx("grid gap-3", fill ? "grid-cols-2 max-[1439px]:grid-cols-2 min-[1440px]:h-[420px] min-[1440px]:grid-cols-1 min-[1440px]:auto-rows-fr" : "grid-cols-2 max-[1439px]:grid-cols-4", smalls === 3 && "min-[1440px]:[&>li:first-child]:col-span-2")}>
                {promoted && <SponsoredEventTile ad={promoted} fill={fill} />}
                {next.map((e) => {
                  const d = dateChip(e.startsAt, e.timeZone);
                  return (
                    <li key={e.id} className="min-w-0">
                      <Link href={`/events/${e.id}`} className={cx("group block overflow-hidden rounded-card border border-line bg-surface transition hover:border-ink-muted/60", fill && "min-[1440px]:flex min-[1440px]:h-full min-[1440px]:flex-col")}>
                        <Cover src={eventPhoto(e.id, e.coverImage)} seed={e.id} interest={e.interest} className={cx("aspect-[16/9] w-full !rounded-none", fill && "min-[1440px]:aspect-auto min-[1440px]:min-h-0 min-[1440px]:flex-1")} />
                        <span className="block p-3">
                          <span className="block truncate text-[14px] font-semibold group-hover:underline">{e.title}</span>
                          <span className="mt-0.5 block truncate text-[12.5px] text-ink-muted">
                            {d.weekday} {formatTime(e.startsAt, e.timeZone)} · {goingText(e.goingCount)}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
            <Link href="/events" className={MORE}>
              All events →
            </Link>
          </section>
        ) : null}
      </div>

      {/* a quiet week (fewer than 3 events): say so, and offer to make something (Dec 2026) */}
      {!loading && events.length < 3 && (
        <div className="mt-8 flex flex-wrap items-center gap-4 rounded-card border border-line bg-surface px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">{placeLabel && placeLabel !== "Everywhere" ? `Quiet week in ${placeLabel}` : "Quiet week near you"}</p>
            <p className="text-sm text-ink-muted">Be the first: post an event, or start a klique and get people together.</p>
          </div>
          <Link href="/events/new" className="inline-flex h-9 shrink-0 items-center rounded-full bg-accent px-4 text-[13px] font-extrabold text-accent-ink">Post an event</Link>
          <Link href="/kliques?start=1" className="inline-flex h-9 shrink-0 items-center rounded-full bg-raised px-4 text-[13px] font-extrabold text-ink">Start a klique</Link>
        </div>
      )}

      {/* communities for you · kliques (yours are on the rail now) */}
      <div className="mt-10 grid grid-cols-2 gap-x-8 gap-y-10 border-t border-line pt-6">
        {(suggested.length > 0 || !!sponsoredC) && (
        <section aria-labelledby="poster-for-you" className="min-w-0">
          <h2 id="poster-for-you" className={`${LABEL} mb-2`}>
            Communities for you
          </h2>
          {forYouList.length || sponsoredC ? (
            <ul>
              {forYouList.map((c, i) => (
                <Fragment key={c.id}>
                {i === 0 && listAd && sponsoredC ? <SponsoredListRow ad={listAd} className={ROW} thumb={false} /> : null}
                <li className={ROW}>
                  <Link href={`/communities/${c.slug}`} className="min-w-0 flex-1 truncate text-sm font-semibold hover:underline">
                    {c.name}
                  </Link>
                  {c.memberCount != null && <span className="shrink-0 text-[13px] text-ink-muted tabular-nums">{membersShown(c.memberCount) ? compactCount(c.memberCount) : "New"}</span>}
                  {/* the usual join rules (public, request, points), drawn as a square outlined button */}
                  <span className="shrink-0 [&_button]:!h-9 [&_button]:!rounded-full [&_button]:!border-0 [&_button]:!bg-raised [&_button]:!px-4 [&_button]:!text-[13px] [&_button]:!font-extrabold [&_button]:!text-ink [&_button]:!shadow-none [&_span[role=img]]:!rounded-none">
                    <JoinButton community={joined[c.id] ?? c} onChange={(n) => setJoined((j) => ({ ...j, [c.id]: n }))} />
                  </span>
                </li>
                </Fragment>
              ))}
              {/* no suggestions at all: just the sponsored one */}
              {!forYouList.length && listAd && sponsoredC ? <SponsoredListRow ad={listAd} className={ROW} thumb={false} /> : null}
            </ul>
          ) : null}
        </section>
        )}

        {/* big screens: in the right panel instead */}
        <PosterKliques className="xl:hidden" />
      </div>

      {/* below 1280px there's no right panel: the desktop app and plans come here */}
      {/* no side panel under 1280px: its ad comes here, as a list row (not a big picture card) */}
      {railAd && (
        <ul className="mt-10 border-t border-line xl:hidden">
          <SponsoredListRow ad={railAd} className={ROW} />
        </ul>
      )}
      <div className="mt-10 grid grid-cols-2 items-start gap-4 *:!rounded-card xl:hidden">
        <DesktopPrompt />
        <PlansCard />
      </div>
      <RailFooter className="mt-6 xl:hidden" />
    </div>
  );
}

/** Kliques: yours first, then ones to join, each with n/max in the accent colour; then Start a klique. */
function PosterKliques({ className }: { className?: string }) {
  const { forYou } = useHomeKliques();
  return (
    <section aria-labelledby="poster-kliques" className={cx("min-w-0", className)}>
      <h2 id="poster-kliques" className={`${LABEL} mb-2`}>
        Kliques
      </h2>
      {forYou.length ? (
        <ul>
          {forYou.slice(0, 3).map((k) => (
            <li key={k.id}>
              <Link href={crewHref(k)} className={ROW}>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold hover:underline">{k.title}</span>
                <span className="shrink-0 font-mono text-[12px] text-accent-text tabular-nums">
                  {k.memberCount}/{k.maxMembers}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <Link href="/kliques?start=1" className="mt-4 flex h-11 items-center justify-center rounded-full bg-ink text-sm font-extrabold text-canvas transition hover:opacity-90">
        Start a klique
      </Link>
    </section>
  );
}

/**
 * Communities home's right panel (1280px and wider): kliques, the desktop app (website only) and plans, with the
 * "built for your city" line pinned at the bottom. Narrower screens show these under the poster instead.
 */
export function CityPosterRail() {
  // one ad: the side panel's, or else the Homepage one (lib/ads)
  const [side] = useAds("home-rail", {}, true, { rotate: true });
  // brand ads only: events go among the events and communities are a row of Communities for you, so none shows twice
  const sideAd = side?.kind === "brand" ? side : null;
  const homeAd = useHomepageAd(!sideAd, { communities: false, events: false });
  const railAd = sideAd ?? homeAd;
  return (
    <aside aria-label="Kliques and more" className="sticky top-0 hidden h-dvh flex-col border-l border-line xl:flex">
      <div className="no-bar flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pt-7 pb-4 [&>*]:shrink-0">
        {/* search, then Notifications, at the top (messages are in the panel beside the rail) */}
        <div className="flex items-center gap-1">
          <RailSearch placeholder="Search Klique" />
          <HeaderIcons />
        </div>
        <PosterKliques />
        {/* the shared cards, with the poster's square corners; the side panel's ad (lib/ads "home-rail") first */}
        <div className="flex flex-col gap-4 *:!rounded-card">
          {railAd && <SponsoredBox ad={railAd} />}
          <DesktopPrompt />
          <PlansCard />
        </div>
      </div>
      <RailFooter className="shrink-0 px-6 pt-3 pb-7" />
    </aside>
  );
}
