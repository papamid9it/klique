"use client";

import { CommunityService } from "@/app/services/CommunityService";
import { CrewService } from "@/app/services/CrewService";
import { EventService } from "@/app/services/EventService";
import { warmApi, warmPagedApi } from "@/lib/hooks/useApi";

/*
 * The website's "instant" loading (Dec 2026, like the phone app's lib/instant): what's one click away is loaded
 * quietly ahead into the same cache the pages read, so they open with their content. Light on the server: nothing
 * again within a minute, live changes folded into one load at most every 10 seconds, only the community you're in,
 * and only while the tab is visible (or the desktop app is open). No new live (Ably) messages or channels.
 */

const MINUTE = 60_000;
const lastAt = new Map<string, number>();
const visible = () => typeof document === "undefined" || document.visibilityState === "visible" || "kliqueDesktop" in window;

/** Run it unless it ran in the last `fresh` ms. */
function once(id: string, run: () => void, fresh = MINUTE) {
  if (!visible() || Date.now() - (lastAt.get(id) ?? 0) < fresh) return;
  lastAt.set(id, Date.now());
  run();
}

/** The keys the community pages read as they open, with no filters picked (CrewsBoard, SpaceEvents, ShopPage). */
const KLIQUE_PAGE = 30;
const eventsParams = (slug: string) => ({ community: slug, sub: undefined, scope: "all" as const, past: false, q: undefined, date: "any" as const, price: "any" as const, format: "any" as const });

/**
 * You're in a community: its Shop, Events and Kliques are loaded quietly, so each opens at once. `part`: only that one
 * again (a live change there), at most every 10 seconds.
 */
export function communityAheadWeb(c: { slug: string; shop?: unknown; locked?: boolean }, part?: "shop" | "events" | "kliques") {
  if (c.locked) return;
  const slug = c.slug;
  const fresh = part ? 10_000 : MINUTE;
  if ((!part || part === "shop") && c.shop) once(`shop:${slug}`, () => warmApi(`shop:${slug}`, () => CommunityService.shop(slug)), fresh);
  if (!part || part === "events") {
    const params = eventsParams(slug);
    once(`events:${slug}`, () => warmPagedApi(`space-events:${JSON.stringify(params)}`, () => EventService.list({ ...params, page: 1 })), fresh);
  }
  if (!part || part === "kliques") {
    once(`kliques:${slug}`, () => {
      warmPagedApi(`kliques:${slug}::any:false:`, () => CrewService.list({ community: slug, limit: KLIQUE_PAGE, page: 1 }));
      warmApi(`crew-events:${slug}:`, () => EventService.list({ community: slug, page: 1 }));
    }, fresh);
  }
}

/** The Events page for your place, as it opens (no filters): loaded once the site is open, and again every 5 minutes at most. */
export function eventsPageAheadWeb(where: string) {
  once(`events-page:${where}`, () => warmPagedApi(`events:${where}::false:any:any::`, () => EventService.list({ where, price: "any", format: "any", date: "any", page: 1 })), 5 * MINUTE);
}
