import type { EventDTO } from "./types";
/**
 * Ad pricing and the words for each step, shared by the site admin's settings, the "Advertise" form and the
 * server (which always recomputes the price itself). Prices are per day, per placement, in naira; how far an
 * ad reaches multiplies it.
 */
/** Every placement there is. */
export const ALL_AD_PLACEMENTS = [
  { id: "home-feed", label: "Homepage feed", hint: "Between posts in the home feed, every few posts. The most seen spot." },
  { id: "home-rail", label: "Homepage side panel", hint: "The column beside the homepage on big screens." },
  { id: "events-list", label: "Events page", hint: "In the list on the Events page." },
  { id: "event-page", label: "Event pages", hint: "On other events' pages, under the RSVP button." },
  { id: "search", label: "Search results", hint: "At the top of search results." },
] as const;
export type AdPlacement = (typeof ALL_AD_PLACEMENTS)[number]["id"];

/** The placements on sale: what Create ad, the price list and the server accept. */
export const AD_PLACEMENTS = ALL_AD_PLACEMENTS;

export const AD_REACHES = [
  { id: "city", label: "One city", hint: "People looking at events in that city." },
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
  perDay: { "home-feed": 10000, "home-rail": 6000, "events-list": 5000, "event-page": 3000, search: 3000 },
  reach: { city: 1, country: 2, world: 3 },
  minDays: 1,
  maxDays: 30,
  interestExtra: 0.3,
};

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
    interestExtra: s.interestExtra ?? DEFAULT_AD_PRICING.interestExtra,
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
