import type { EventDTO } from "./types";
/**
 * Ad pricing and the words for each step, shared by the site admin's settings, the "Advertise" form and the
 * server (which always recomputes the price itself). Prices are per day, per placement, in naira; how far an
 * ad reaches multiplies it.
 */
/**
 * A video ad (your own ad): long enough to say something, short enough for a feed, like Snapchat's and Instagram's
 * (Dec 2026). The size is after the app shrinks it to 720p, where a minute is usually 20 to 40 MB.
 */
export const AD_VIDEO_MIN_SECONDS = 3;
export const AD_VIDEO_MAX_SECONDS = 60;
export const AD_VIDEO_MAX_MB = 100;

export type AdKind = "event" | "community" | "brand";

/**
 * Every placement there is: where it shows (like Meta's placements: "both" the website and the phone app, "web" the
 * website only, "app" the app only) and which kinds of ad it takes (Dec 2026): your own ad only in the feed; a
 * community at the top of community lists, in Discover and the feed (not For you: that row is for events, Dec 2026);
 * an event in the events list, For you,
 * event pages, a community's posts and the feed. In the app's feed every ad is full screen, like Snapchat's.
 */
export const ALL_AD_PLACEMENTS = [
  { id: "home-feed", on: "both", kinds: ["event", "community", "brand"], label: "Feed", hint: "Between posts in the feed on the website, and full screen between videos in the app. The most seen spot.", appLabel: "Feed", appHint: "Full screen between posts and videos, like Snapchat. The most seen spot." },
  { id: "for-you", on: "both", kinds: ["event"], label: "Homepage", hint: "The For you row on the app's Home, and among the events on the website's Home.", appLabel: "Homepage", appHint: "The For you row at the top of Home, and on the website's Home." },
  { id: "communities", on: "both", kinds: ["community"], label: "Communities lists", hint: "At the top of the communities list (Home in the phone app), in Discover, and in Communities for you on the website's Home.", appLabel: "Communities and Discover", appHint: "Now and then at the top of the communities list on Home, and in Discover, with a Join button." },
  { id: "events-list", on: "both", kinds: ["event"], label: "Events list", hint: "In the list on the Events page.", appLabel: "Events list", appHint: "In the list on the Events page." },
  { id: "event-page", on: "both", kinds: ["event"], label: "Event pages", hint: "On other events' pages, under the RSVP button.", appLabel: "Event pages", appHint: "On other events' pages, under the RSVP button." },
  { id: "community-page", on: "app", kinds: [] as string[], label: "Community posts (app)", hint: "Between posts in a community's Posts in the phone app.", appLabel: "Community posts", appHint: "Between posts as people scroll a community's Posts." },
  { id: "search", on: "both", kinds: ["event", "community"], label: "Search results", hint: "At the top of search results, when the search matches it.", appLabel: "Search results", appHint: "At the top of search results, when the search matches it." },
  { id: "home-rail", on: "web", kinds: ["community", "brand"], label: "Homepage side panel", hint: "The column beside the homepage. Website only, on big screens.", appLabel: "Homepage side panel", appHint: "" },
] as const;
/** shown in the phone app (on both, or the app only) */
export const APP_AD_PLACEMENTS = ALL_AD_PLACEMENTS.filter((p) => p.on !== "web");
/** the placements a kind of ad can use */
export const placementsFor = (kind: AdKind) => ALL_AD_PLACEMENTS.filter((p) => (p.kinds as readonly string[]).includes(kind));
/** a new ad's starting choice: the feed, plus the kind's own list */
export const defaultPlacements = (kind: AdKind): AdPlacement[] => (kind === "brand" ? ["home-feed"] : kind === "community" ? ["home-feed", "communities"] : ["home-feed", "events-list"]);
export type AdPlacement = (typeof ALL_AD_PLACEMENTS)[number]["id"];

/** The placements on sale: what Create ad, the price list and the server accept. */
export const AD_PLACEMENTS = ALL_AD_PLACEMENTS;

export const AD_REACHES = [
  { id: "city", label: "One city", hint: "People looking at events in that city." },
  { id: "region", label: "One state", hint: "Everyone in that state (or region)." },
  { id: "country", label: "Whole country", hint: "Everyone browsing that country." },
  { id: "world", label: "Everywhere", hint: "Everyone, wherever they are." },
] as const;
export type AdReach = (typeof AD_REACHES)[number]["id"];

export interface AdPricing {
  currency: "NGN";
  /** naira per day for each placement */
  perDay: Record<AdPlacement, number>;
  /** price multiplier for each reach */
  reach: Record<AdReach, number>;
  minDays: number;
  maxDays: number;
  /** an event's ad: what each interest after the first adds, as a share of the price (0.3 is 30% more each) */
  interestExtra: number;
}

/** The most interests one event's ad can target: past this it isn't really targeting anyone. */
export const MAX_AD_INTERESTS = 5;

export const DEFAULT_AD_PRICING: AdPricing = {
  currency: "NGN",
  perDay: { "home-feed": 10000, "for-you": 6000, communities: 5000, "events-list": 5000, "event-page": 3000, "community-page": 4000, search: 3000, "home-rail": 6000 },
  reach: { city: 1, region: 1.5, country: 2, world: 3 },
  minDays: 1,
  maxDays: 30,
  interestExtra: 0.3,
};

/**
 * Interests are free for now (Dec 2026, Jonah): Anyone or up to 5, at no extra cost. Set true to charge again: each
 * interest after the first then adds the admin's `interestExtra` share (Admin → Ads prices).
 */
export const INTERESTS_COST_EXTRA = false;

/** What this many interests multiply an ad's price by. */
export const adInterestFactor = (p: AdPricing, interests: number) => 1 + (p.interestExtra ?? 0) * (Math.max(1, interests) - 1);

/** Total in naira for these placements, this reach, this many days and interests (rounded to ₦100). */
export function adPrice(p: AdPricing, placements: AdPlacement[], reach: AdReach, days: number, interests = 1): number {
  const perDay = [...new Set(placements)].reduce((sum, id) => sum + (p.perDay[id] ?? 0), 0);
  return Math.round((perDay * (p.reach[reach] ?? 1) * days * adInterestFactor(p, interests)) / 100) * 100;
}

/**
 * Apple and Google only sell fixed prices, set up by hand in each store, so an ad bought in the phone app costs the
 * nearest of these at or above its price. Each is a consumable product called ads_<naira> in both stores.
 */
// Google Play's top price for one product in Nigeria is ₦610,000 (Dec 2026), so the list stops at ₦600,000: a dearer ad
// has no product and the app says it costs more than the app can charge (it's paid on the website instead)
export const AD_STORE_TIERS = [3000, 5000, 7500, 10000, 15000, 20000, 30000, 40000, 50000, 75000, 100000, 125000, 150000, 200000, 250000, 300000, 400000, 500000, 600000] as const;
export const adStoreTier = (amount: number): number | null => AD_STORE_TIERS.find((t) => t >= amount) ?? null;
export const adStoreProductId = (tier: number) => `ads_${tier}`;

/** Fill in anything missing from saved pricing with the defaults. */
export function pricingOf(stored: unknown): AdPricing {
  const s = (stored && typeof stored === "object" ? stored : {}) as Partial<AdPricing>;
  return {
    currency: "NGN",
    // only placements that still exist (older saved prices may name ones since removed)
    perDay: Object.fromEntries(Object.entries(DEFAULT_AD_PRICING.perDay).map(([id, v]) => [id, s.perDay?.[id as AdPlacement] ?? v])) as Record<AdPlacement, number>,
    reach: { ...DEFAULT_AD_PRICING.reach, ...(s.reach ?? {}) },
    minDays: s.minDays ?? DEFAULT_AD_PRICING.minDays,
    maxDays: s.maxDays ?? DEFAULT_AD_PRICING.maxDays,
    interestExtra: INTERESTS_COST_EXTRA ? (s.interestExtra ?? DEFAULT_AD_PRICING.interestExtra) : 0,
  };
}

/**
 * Can this event be advertised? Klique's own, or one in a public community: people who see the ad can open it and join
 * to go. A private community's, a group's and an 18+ community's stay with their members.
 */
export function canPromoteEvent(e: Pick<EventDTO, "community" | "subcommunity" | "isPast" | "review"> & { cancelled?: boolean }): boolean {
  if (!e.community || e.subcommunity || e.isPast || e.review || e.cancelled || e.community.adult) return false;
  return !!e.community.official || e.community.privacy === "public";
}
