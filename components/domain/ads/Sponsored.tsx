"use client";

import { useDataSaver } from "@/lib/hooks/useDataSaver";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AdService } from "@/app/services/AdService";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { usePlace } from "@/components/providers/PlaceProvider";
import { cx } from "@/components/ui/cx";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { dateChip, formatDateShort, formatTime, goingText, membersText, dotted, hasTime, eventDate } from "@/lib/format";
import { eventPhoto } from "@/lib/fake";
import { useApi } from "@/lib/hooks/useApi";
import { placeShort } from "@/lib/places";
import type { AdDTO, AdSlot } from "@/lib/types";

/*
 * Ads, always marked "Sponsored" (or "Promoted" for events) with who paid, and reportable. Chosen by place,
 * scene and search words only. Three shapes: a card (event grids), a row (events list) and a box (side columns).
 */

/** the "Sponsored" / "Promoted" word on every ad (Dec 2026): Klique's lime, so ads are easy to tell apart; on a light
 *  page a deep green, where lime wouldn't read (as in the app). "Ad · Report" stays grey. */
export const AD_WORD = "text-[#c8f560] in-data-[scheme=light]:text-[#4d7c0f]";

/** Fetch the ad(s) for one spot; empty while loading or when nothing fits, so the page never waits on ads. */
export function useAds(slot: AdSlot, ctx: { interest?: string; q?: string; exclude?: string; count?: number } = {}, enabled = true, opts: { rotate?: boolean } = {}) {
  return useAdSlot(slot, ctx, enabled, opts).ads;
}

/** how often a spot that holds one ad moves on to the next (Dec 2026: every minute, Jonah) */
export const AD_TURN_MS = 60_000;

/**
 * The website's Home ad (Dec 2026): what's bought for "Homepage" (events), then "Communities lists", then the Feed,
 * one of them. Home has no posts for people signed in, so this is where those show on the website.
 */
export function useHomepageAd(enabled = true, opts: { communities?: boolean; events?: boolean } = {}): AdDTO | null {
  const withCommunities = opts.communities !== false;
  const withEvents = opts.events !== false;
  const [forYou] = useAds("for-you", { count: 1 }, enabled && withEvents, { rotate: true });
  const [community] = useAds("communities", { count: 1 }, enabled && withCommunities, { rotate: true });
  const [feed] = useAds("home-feed", { count: 1 }, enabled, { rotate: true });
  return (withEvents ? forYou : undefined) ?? (withCommunities ? community : undefined) ?? (feed && (withEvents || feed.kind !== "event") ? feed : undefined) ?? null;
}

/** Same, plus whether the answer is in: for a spot that would otherwise swap from one thing to another. */
export function useAdSlot(slot: AdSlot, ctx: { interest?: string; q?: string; exclude?: string; count?: number } = {}, enabled = true, opts: { rotate?: boolean } = {}) {
  const { where, ready: placeKnown } = usePlace();
  // kept per slot, so coming back to a page doesn't shuffle its ads in late (and move what's on screen)
  const { data, loading } = useApi(enabled ? () => AdService.forSlot(slot, { where, ...ctx }) : null, [slot, where, ctx.interest, ctx.q, ctx.exclude, ctx.count, enabled], { key: `ads:${slot}:${where}:${ctx.interest ?? ""}:${ctx.q ?? ""}:${ctx.exclude ?? ""}:${ctx.count ?? 1}`, wait: !placeKnown });
  // taking turns (Dec 2026): a spot with `rotate` asks for the next fair pick every 30 seconds while the tab is in
  // view, telling the server what it has just shown so another ad comes first. Nothing moves while the tab is hidden.
  const [turn, setTurn] = useState<AdDTO[] | null>(null);
  const seen = useRef<string[]>([]);
  const shown = turn ?? data ?? [];
  const shownIds = shown.map((a) => a.id).join(",");
  useEffect(() => {
    for (const id of shownIds.split(",").filter(Boolean)) seen.current = [...seen.current.filter((x) => x !== id), id].slice(-12);
  }, [shownIds]);
  useEffect(() => setTurn(null), [slot, where, ctx.interest, ctx.q, ctx.exclude]);
  useEffect(() => {
    if (!opts.rotate || !enabled || !placeKnown) return;
    const next = () =>
      AdService.forSlot(slot, { where, ...ctx, seen: seen.current.join(",") }).then(
        (r) => {
          if (r.data.length) setTurn(r.data);
        },
        () => {},
      );
    // back on a page whose answer was kept from before (nothing then, or an ad that has since ended): ask again now,
    // so an ad that has just started shows straight away, not 30 seconds later
    if (!loading) void next();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void next();
    }, AD_TURN_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.rotate, enabled, placeKnown, slot, where, ctx.interest, ctx.q, ctx.exclude, ctx.count]);
  return { ads: shown, ready: !enabled || !loading };
}

const subline = (ad: AdDTO) => (ad.event ? `${eventDate(ad.event)} · ${ad.event.online ? "Online" : ad.event.venue || placeShort(ad.event)}` : ad.body);

/** Where the ad leads: the event page for promoted events, the advertiser's site for brand ads. */
function AdLink({ ad, className, children, label }: { ad: AdDTO; className?: string; children: React.ReactNode; label?: string }) {
  const onClick = () => AdService.click(ad.id);
  if (ad.community)
    return (
      <Link href={`/communities/${ad.community.slug}`} onClick={onClick} className={className} aria-label={label}>
        {children}
      </Link>
    );
  if (ad.event)
    return (
      <Link href={`/events/${ad.event.id}`} onClick={onClick} className={className} aria-label={label}>
        {children}
      </Link>
    );
  return (
    <a href={ad.url ?? "#"} target="_blank" rel="noopener noreferrer sponsored" onClick={onClick} className={className} aria-label={label}>
      {children}
    </a>
  );
}

function Label({ ad, onReport }: { ad: AdDTO; onReport: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="eyebrow min-w-0 truncate">
        <span className={AD_WORD}>{ad.event ? "Promoted" : "Sponsored"}</span>
        {ad.advertiser ? ` · ${ad.advertiser}` : ""}
      </p>
      <button type="button" onClick={onReport} className="shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[12px] text-ink-muted hover:bg-raised hover:text-ink" aria-label={`Report this ad from ${ad.advertiser || "this advertiser"}`}>
        Ad · Report
      </button>
    </div>
  );
}

/**
 * Count one view when at least half the ad has been on screen (so a hidden side column, or an ad fetched and then
 * replaced, never counts). Previews in the editors have no real id and are never counted.
 */
function useSeen<T extends HTMLElement>(id: string) {
  const ref = useRef<T>(null);
  const counted = useRef<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || counted.current === id || !/^[a-f0-9]{24}$/.test(id) || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || counted.current === id) return;
        counted.current = id;
        AdService.view(id);
        io.disconnect();
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [id]);
  return ref;
}

function useReport(ad: AdDTO) {
  const [open, setOpen] = useState(false);
  return {
    open: () => setOpen(true),
    dialog: <ReportDialog open={open} onClose={() => setOpen(false)} targetType="ad" targetId={ad.id} subject="this ad" />,
  };
}

function Art({ ad, className }: { ad: AdDTO; className?: string }) {
  return ad.imageUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={ad.imageUrl} alt="" className={cx("object-cover", className)} loading="lazy" />
  ) : (
    <div className={cx("flex items-center justify-center bg-raised text-ink-muted", className)}>
      <Icon name={ad.event ? "calendar" : "megaphone"} size={22} />
    </div>
  );
}

/**
 * A video ad full screen in the website's feed (Dec 2026, as in the app, like Snapchat's): the whole video fitted on
 * black, playing muted while it's the one on screen (tap for sound), paused off screen; "Sponsored", who paid and
 * Report at the top, the headline and its button at the bottom.
 */
export function SponsoredVideo({ ad, active }: { ad: AdDTO; active: boolean }) {
  const report = useReport(ad);
  const seen = useSeen<HTMLElement>(ad.id);
  const video = useRef<HTMLVideoElement>(null);
  const [sound, setSound] = useState(false);
  // data saver (Dec 2026): the ad's still only, until it's tapped
  const saver = useDataSaver().on;
  const [tapped, setTapped] = useState(false);
  const plays = !saver || tapped;
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (active && plays) void v.play().catch(() => {});
    else {
      v.pause();
      v.currentTime = 0;
    }
  }, [active, plays]);
  return (
    <section ref={seen} aria-label="Sponsored" className="relative flex h-dvh w-full shrink-0 snap-start snap-always items-center justify-center bg-black">
      <video ref={video} src={plays ? (ad.videoUrl ?? undefined) : undefined} poster={ad.imageUrl ?? undefined} muted={!sound} loop playsInline preload={plays ? "metadata" : "none"} className="h-full w-full object-contain" onClick={() => (plays ? setSound((x) => !x) : setTapped(true))} />
      {!plays ? <button type="button" aria-label="Play the video" onClick={() => setTapped(true)} className="absolute top-1/2 left-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white"><Icon name="play" size={26} /></button> : null}
      <div className="absolute inset-x-4 top-4 flex items-center gap-2 text-white">
        <span className="rounded-full bg-[#c8f560] px-2.5 py-0.5 text-[12px] font-extrabold text-black">Sponsored</span>
        {ad.advertiser && <span className="min-w-0 truncate text-sm font-semibold">{ad.advertiser}</span>}
        <button type="button" onClick={report.open} className="ml-auto rounded-full bg-black/50 px-2 py-1 font-mono text-[12px] text-white/80 hover:text-white" aria-label={`Report this ad from ${ad.advertiser || ad.title}`}>
          Ad · Report
        </button>
      </div>
      <button type="button" onClick={() => setSound((x) => !x)} aria-label={sound ? "Mute" : "Turn sound on"} className="absolute right-4 bottom-28 inline-flex size-10 items-center justify-center rounded-full bg-black/55 text-white">
        <Icon name={sound ? "volume" : "volumeoff"} size={18} />
      </button>
      <div className="absolute inset-x-4 bottom-6 flex flex-col gap-3 text-white">
        <p className="text-lg font-bold drop-shadow">{ad.title}</p>
        <AdLink ad={ad} className="inline-flex h-12 w-full items-center justify-center rounded-full bg-[#c8f560] text-[15px] font-bold text-black">
          {ad.ctaLabel}
        </AdLink>
      </div>
      {report.dialog}
    </section>
  );
}

/** Same footprint as an event card, for the home feed and search results. */
export function SponsoredCard({ ad }: { ad: AdDTO }) {
  const report = useReport(ad);
  const seen = useSeen<HTMLElement>(ad.id);
  return (
    <article ref={seen} className="flex flex-col overflow-hidden rounded-card border border-line bg-surface">
      <AdLink ad={ad} className="block" label={ad.title}>
        <Art ad={ad} className="aspect-[16/9] w-full" />
      </AdLink>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex-1">
          <Label ad={ad} onReport={report.open} />
          <h3 className="mt-1.5 text-[17px] leading-snug font-semibold tracking-[-0.02em]">
            <AdLink ad={ad} className="hover:underline">
              {ad.title}
            </AdLink>
          </h3>
          {subline(ad) && <p className="mt-1.5 line-clamp-2 text-[13px] text-ink-muted">{subline(ad)}</p>}
        </div>
        <div className="mt-3.5 flex justify-end border-t border-line pt-3">
          <AdLink ad={ad} className="inline-flex h-8 items-center gap-1 rounded-full bg-ink px-3.5 text-[13px] font-semibold text-canvas hover:opacity-90">
            {ad.ctaLabel} <Icon name="arrowdown" size={12} className="-rotate-[135deg]" />
          </AdLink>
        </div>
      </div>
      {report.dialog}
    </article>
  );
}

/** Same footprint as an event row, for the events list. */
export function SponsoredRow({ ad }: { ad: AdDTO }) {
  const report = useReport(ad);
  const seen = useSeen<HTMLElement>(ad.id);
  return (
    <article ref={seen} className="flex items-center gap-3.5 rounded-card border border-line bg-surface p-3 sm:gap-4 sm:p-3.5">
      <AdLink ad={ad} className="shrink-0" label={ad.title}>
        <Art ad={ad} className="size-14 rounded-xl sm:size-[4.5rem]" />
      </AdLink>
      <div className="min-w-0 flex-1">
        <Label ad={ad} onReport={report.open} />
        <h3 className="mt-0.5 truncate text-[16px] font-semibold tracking-[-0.02em]">
          <AdLink ad={ad} className="hover:underline">
            {ad.title}
          </AdLink>
        </h3>
        {subline(ad) && <p className="mt-0.5 truncate text-[12.5px] text-ink-muted">{subline(ad)}</p>}
      </div>
      <AdLink ad={ad} className="hidden h-9 shrink-0 items-center rounded-full border border-line px-3.5 text-[13px] font-semibold hover:bg-raised sm:inline-flex">
        {ad.ctaLabel}
      </AdLink>
      {report.dialog}
    </article>
  );
}

/** A compact box for side columns (home rail, event page). */
export function SponsoredBox({ ad, image = true }: { ad: AdDTO; image?: boolean }) {
  const report = useReport(ad);
  const seen = useSeen<HTMLElement>(ad.id);
  return (
    <section ref={seen} aria-label="Sponsored" className="rounded-card border border-line bg-surface p-4">
      {image && ad.imageUrl && (
        <AdLink ad={ad} className="mb-3 block" label={ad.title}>
          <Art ad={ad} className="aspect-[2/1] w-full rounded-xl" />
        </AdLink>
      )}
      <Label ad={ad} onReport={report.open} />
      <p className="mt-1.5 text-[15px] leading-snug font-semibold">
        <AdLink ad={ad} className="hover:underline">
          {ad.title}
        </AdLink>
      </p>
      {subline(ad) && <p className="mt-1 text-[12.5px] text-ink-muted">{subline(ad)}</p>}
      <AdLink ad={ad} className="mt-3 inline-flex h-8 items-center rounded-full bg-ink px-3.5 text-[13px] font-semibold text-canvas hover:opacity-90">
        {ad.ctaLabel}
      </AdLink>
      {report.dialog}
    </section>
  );
}

/**
 * A promoted event as one tile among the website Home's next events (Dec 2026), in the same look as the tiles around
 * it, with a small "Promoted · Ad · Report" line. Views and taps count as for any ad.
 */
export function SponsoredEventTile({ ad, fill }: { ad: AdDTO; /** stand at the full height beside the poster (one or two tiles) */ fill?: boolean }) {
  const report = useReport(ad);
  const seen = useSeen<HTMLLIElement>(ad.id);
  const e = ad.event;
  if (!e) return null;
  const d = dateChip(e.startsAt, e.timeZone);
  return (
    <li ref={seen} className="min-w-0">
      <div className={cx("group overflow-hidden rounded-card border border-line bg-surface transition hover:border-ink-muted/60", fill && "min-[1440px]:flex min-[1440px]:h-full min-[1440px]:flex-col")}>
        <AdLink ad={ad} className={cx("block", fill && "min-[1440px]:min-h-0 min-[1440px]:flex-1")} label={`${e.title}, promoted`}>
          <Cover src={ad.imageUrl ?? eventPhoto(e.id, e.coverImage)} seed={e.id} interest={e.interest} className={cx("aspect-[16/9] w-full !rounded-none", fill && "min-[1440px]:aspect-auto min-[1440px]:h-full")} />
        </AdLink>
        <span className="block p-3">
          <AdLink ad={ad} className="block truncate text-[14px] font-semibold hover:underline">
            {e.title}
          </AdLink>
          <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[12.5px] text-ink-muted">
            <span className={cx("shrink-0 font-mono text-[11px] tracking-[.06em] uppercase", AD_WORD)}>Promoted</span>
            <span className="min-w-0 truncate">· {dotted(`${d.weekday}${hasTime(e) ? ` ${formatTime(e.startsAt, e.timeZone)}` : ""}`, goingText(e.goingCount))}</span>
            <button type="button" onClick={report.open} className="ml-auto shrink-0 rounded-full px-1 font-mono text-[11px] hover:bg-raised hover:text-ink" aria-label={`Report this ad from ${ad.advertiser || e.title}`}>
              Ad · Report
            </button>
          </span>
        </span>
      </div>
      {report.dialog}
    </li>
  );
}

/**
 * Any ad as one row of a list (Dec 2026: the website's Home), like the rows around it: a small picture, the name, a
 * short line with a mono "Sponsored · Ad · Report", and its button. No big picture card. Views and taps count as for
 * any ad. `thumb` false leaves the picture out (a list of names only, like Communities for you).
 */
export function SponsoredListRow({ ad, className, thumb = true }: { ad: AdDTO; className?: string; thumb?: boolean }) {
  const report = useReport(ad);
  const seen = useSeen<HTMLLIElement>(ad.id);
  const c = ad.community;
  const name = c?.name ?? ad.title;
  return (
    <li ref={seen} className={cx("flex items-center gap-3", className)}>
      {thumb &&
        (c ? (
          <AdLink ad={ad} className="shrink-0" label={name}>
            <Cover src={ad.imageUrl ?? c.coverImage} seed={c.id} interest={c.interest} className="size-11 rounded-control" />
          </AdLink>
        ) : (
          <AdLink ad={ad} className="shrink-0" label={name}>
            <Art ad={ad} className="size-11 rounded-control" />
          </AdLink>
        ))}
      <span className="min-w-0 flex-1">
        <AdLink ad={ad} className="block truncate text-sm font-semibold hover:underline" label={`${name}, sponsored`}>
          {name}
        </AdLink>
        <span className="flex min-w-0 items-center gap-1 font-mono text-[11px] tracking-[.06em] text-ink-muted uppercase">
          <span className={cx("shrink-0", AD_WORD)}>{ad.event ? "Promoted" : "Sponsored"}</span>
          {!c && (subline(ad) || ad.body) ? <span className="min-w-0 truncate normal-case tracking-normal">· {subline(ad) || ad.body}</span> : null}
          <button type="button" onClick={report.open} className="shrink-0 rounded-full px-1 normal-case tracking-normal hover:bg-raised hover:text-ink" aria-label={`Report this ad from ${ad.advertiser || name}`}>
            · Ad · Report
          </button>
        </span>
      </span>
      <AdLink ad={ad} className="inline-flex h-9 shrink-0 items-center rounded-full bg-raised px-4 text-[13px] font-extrabold text-ink hover:opacity-90">
        {ad.ctaLabel}
      </AdLink>
      {report.dialog}
    </li>
  );
}

/** A sponsored community on the Communities page ("Sponsored communities"): a card like the others, marked Sponsored. */
export function SponsoredCommunity({ ad }: { ad: AdDTO }) {
  const report = useReport(ad);
  const seen = useSeen<HTMLElement>(ad.id);
  const c = ad.community;
  if (!c) return null;
  return (
    <article ref={seen} className="flex flex-col overflow-hidden rounded-card border border-line bg-surface transition hover:border-ink-muted/50">
      <AdLink ad={ad} className="block" label={`${c.name}, sponsored community`}>
        <Cover src={ad.imageUrl ?? c.coverImage} seed={c.id} interest={c.interest} className="aspect-[16/9]" />
      </AdLink>
      <div className="flex flex-1 flex-col p-4">
        <Label ad={ad} onReport={report.open} />
        <h3 className="mt-1.5 text-[17px] leading-snug font-semibold tracking-[-0.02em]">
          <AdLink ad={ad} className="hover:underline">
            {c.name}
          </AdLink>
        </h3>
        {ad.body && <p className="mt-1 line-clamp-2 text-[13px] text-ink-muted">{ad.body}</p>}
        <div className="mt-3.5 flex items-center justify-between border-t border-line pt-3">
          <span className="font-mono text-[12px] text-ink-muted">{c.memberCount != null ? membersText(c.memberCount) : ""}</span>
          <AdLink ad={ad} className="inline-flex h-8 items-center gap-1 rounded-full bg-ink px-3.5 text-[13px] font-semibold text-canvas hover:opacity-90">
            {ad.ctaLabel}
          </AdLink>
        </div>
      </div>
      {report.dialog}
    </article>
  );
}
