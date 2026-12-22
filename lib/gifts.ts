/**
 * Gifts, paid with Hype. Hype is back (Nov 2026) as a wallet used ONLY for gifts (no designs): 1 Hype = ₦10. It's
 * bought on the website with Paystack, or in the phone app with Apple or Google (consumable products `hype_<n>`),
 * and spent on gifts people send to posts, comments, board posts and community chat messages (never DMs or klique chats). The person who gets a gift
 * earns a share of its naira value (70% by default) as cash, paid out through Payouts after a hold. Klique keeps the
 * rest. Hype itself is never cash for the buyer: no refunds, no cashing out. Shared by the site, server and apps.
 *
 * The new balance lives in its own field (`User.giftHype`), never the old `User.hype`, so the one-off "Hype to Lite
 * days" migration (server/migrations/hype.ts) can never touch it.
 */

/*
 * Gifting (Awards) is switched off for now (30 Nov 2026: too early for a new app). One switch per place, shared by the
 * site, the server and the apps; the server enforces each one. Nothing is deleted: set one back to true to bring that
 * part back. (Awards inside communities, on chat messages, threads and board posts, were removed for good: no switch.)
 */
/** awards on posts */
export const GIFTS_POSTS_ENABLED = false;
/** awards on comments */
export const GIFTS_COMMENTS_ENABLED = false;
/** awards on a live stream (the streaming page) */
export const GIFTS_STREAM_ENABLED = false;
/** buying Hype (top-ups) and the Hype balance screens */
export const HYPE_ENABLED = true;
/** earning from awards you get, and asking for those earnings to be paid out */
export const GIFT_EARNINGS_ENABLED = false;

/** whether awards can go on this kind of thing (community chat messages and board posts never can: removed for good) */
export function giftsOnFor(type: string): boolean {
  return type === "post" ? GIFTS_POSTS_ENABLED : type === "comment" ? GIFTS_COMMENTS_ENABLED : type === "live" ? GIFTS_STREAM_ENABLED : false;
}
/** awards can be sent somewhere */
export const GIFTS_ANY_ENABLED = GIFTS_POSTS_ENABLED || GIFTS_COMMENTS_ENABLED || GIFTS_STREAM_ENABLED;

/** naira per Hype */
export const HYPE_NAIRA = 10;
/** the cheapest and dearest gift, naira */
export const GIFT_MIN_PRICE = 10;
export const GIFT_MAX_PRICE = 500_000;
/** the most someone can top up at once on the website, naira */
export const TOPUP_MAX = 500_000;
export const TOPUP_MIN = 100;
/**
 * Payouts (awards and community money alike) are sent on this day of the month, this many months after the request
 * (Dec 2026, Jonah): a request made in December is paid on 10 February. Google pays app sales around the 15th of the next
 * month and Apple about 45 days after its month ends, so the money is always in before it goes out.
 */
export const PAYOUT_DAY = 10;
export const PAYOUT_MONTHS_LATER = 2;
/** the payout window opens on this day of that month (Dec 2026): admins can send it any day from here to PAYOUT_DAY */
export const PAYOUT_WINDOW_START = 1;

/** "live": a live stream, to the person streaming (and shown in its live chat) */
export type GiftTargetType = "post" | "comment" | "topic" | "reply" | "live";
export const GIFT_TARGET_TYPES: GiftTargetType[] = ["post", "comment", "topic", "reply", "live"];
export const giftTargetKey = (t: { type: GiftTargetType; id: string }) => `${t.type}:${t.id}`;

/** A Hype pack in the phone app: its store product id and the Hype it gives (no custom amounts in the stores). */
export interface StoreHypePack {
  productId: string;
  hype: number;
  /** what the store charges, naira (set to match App Store Connect / Play Console; about 30% over the web price) */
  price: number;
  /** what Google Play charges for it in US dollars (Play Console's USD price): sets the naira-per-dollar rate used to
   *  show and pay earnings outside Nigeria (nairaPerUsd) */
  usd?: number;
}

/**
 * Naira per US dollar for earnings outside Nigeria, from Google Play's own prices: a pack's naira price over its dollar
 * price (the biggest pack with a dollar price set, the most exact). Null until a dollar price is set in Admin.
 */
export function nairaPerUsd(c: Pick<GiftConfig, "storePacks">): number | null {
  const priced = c.storePacks.filter((p) => p.usd && p.usd > 0).sort((a, b) => b.hype - a.hype);
  const p = priced[0];
  return p ? Math.round((p.price / p.usd!) * 100) / 100 : null;
}
/** naira to dollars at that rate, to the cent */
export const toUsd = (naira: number, rate: number) => Math.floor((naira / rate) * 100) / 100;

/** How people outside Nigeria are paid: USDT to their own wallet (a site admin sends it). */
export const CRYPTO_NETWORKS = [
  // BEP-20 first: the one picked to start with (Dec 2026)
  { id: "usdt-bep20", name: "USDT on BNB Chain (BEP-20)", short: "USDT · BNB Chain", example: "0x…", pattern: /^0x[0-9a-fA-F]{40}$/ },
  { id: "usdt-trc20", name: "USDT on TRON (TRC-20)", short: "USDT · TRON", example: "T…", pattern: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ },
] as const;
export type CryptoNetwork = (typeof CRYPTO_NETWORKS)[number]["id"];
export const cryptoNetwork = (id: string | null | undefined) => CRYPTO_NETWORKS.find((n) => n.id === id || `crypto:${n.id}` === id) ?? null;

export interface GiftConfig {
  /** gifts can be sent at all */
  enabled: boolean;
  /** the receiver's share of a gift's naira value, percent (Klique keeps the rest) */
  receiverPercent: number;
  /** days a gift's earnings wait before they can be paid out */
  holdDays: number;
  /** the smallest payout request, naira */
  minPayout: number;
  /** website top-up packs, naira (any amount up to TOPUP_MAX is also allowed) */
  webPacks: number[];
  /** phone app packs */
  storePacks: StoreHypePack[];
  /** what Apple and Google keep of an in-app purchase, percent (for the revenue report) */
  storeFeePercent: { apple: number; google: number };
  /** who earns from awards they receive: at least this many points... */
  earnMinPoints: number;
  /** ...on Klique at least this many months... */
  earnMinMonths: number;
  /** ...and living in one of these countries (ISO codes). Awards to anyone else go to Klique in full. */
  earnCountries: string[];
}

export const DEFAULT_GIFT_CONFIG: GiftConfig = {
  enabled: true,
  receiverPercent: 70,
  holdDays: 7,
  minPayout: 20_000,
  webPacks: [500, 1000, 5000, 10_000, 50_000],
  storePacks: [
    { productId: "hype_50", hype: 50, price: 650 },
    { productId: "hype_100", hype: 100, price: 1300 },
    { productId: "hype_500", hype: 500, price: 6500 },
    { productId: "hype_1000", hype: 1000, price: 13_000 },
    { productId: "hype_5000", hype: 5000, price: 65_000 },
    { productId: "hype_10000", hype: 10_000, price: 130_000 },
    { productId: "hype_25000", hype: 25_000, price: 325_000 },
    // the biggest: covers the most given to a cause at once and the dearest award (both 40,000 Hype)
    { productId: "hype_40000", hype: 40_000, price: 520_000 },
  ],
  storeFeePercent: { apple: 15, google: 15 },
  earnMinPoints: 1000,
  earnMinMonths: 3,
  earnCountries: ["NG"],
};

const int = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);

/** Stored settings merged over the defaults, anything odd dropped. */
export function giftConfigOf(stored: unknown): GiftConfig {
  const s = (stored && typeof stored === "object" ? stored : {}) as Partial<GiftConfig>;
  const d = DEFAULT_GIFT_CONFIG;
  const webPacks = Array.isArray(s.webPacks) ? [...new Set(s.webPacks.map((n) => int(n, TOPUP_MIN, TOPUP_MAX, 0)).filter((n) => n > 0))].sort((a, b) => a - b) : d.webPacks;
  const storePacks = Array.isArray(s.storePacks)
    ? s.storePacks.filter((p) => p && /^hype_\d{1,7}$/.test(p.productId) && p.hype > 0).map((p) => ({ productId: p.productId, hype: int(p.hype, 1, 1_000_000, 1), price: int(p.price, 1, 100_000_000, p.hype * HYPE_NAIRA), ...(typeof p.usd === "number" && p.usd > 0 && p.usd < 100_000 ? { usd: Math.round(p.usd * 100) / 100 } : {}) }))
    : d.storePacks;
  return {
    enabled: typeof s.enabled === "boolean" ? s.enabled : d.enabled,
    receiverPercent: int(s.receiverPercent, 0, 100, d.receiverPercent),
    holdDays: int(s.holdDays, 0, 90, d.holdDays),
    minPayout: int(s.minPayout, 100, 10_000_000, d.minPayout),
    webPacks: webPacks.length ? webPacks : d.webPacks,
    storePacks: storePacks.sort((a, b) => a.hype - b.hype),
    storeFeePercent: { apple: int(s.storeFeePercent?.apple, 0, 50, d.storeFeePercent.apple), google: int(s.storeFeePercent?.google, 0, 50, d.storeFeePercent.google) },
    earnMinPoints: int(s.earnMinPoints, 0, 10_000_000, d.earnMinPoints),
    earnMinMonths: int(s.earnMinMonths, 0, 120, d.earnMinMonths),
    earnCountries: Array.isArray(s.earnCountries) ? [...new Set(s.earnCountries.filter((c) => typeof c === "string" && /^[A-Z]{2}$/.test(c)))] : d.earnCountries,
  };
}

/** A gift's price in Hype (its naira price ÷ ₦10, never below 1). */
/** the dearest an award may be (naira): 40,000 Hype, the biggest store pack, so one purchase always covers any award */
export const GIFT_PRICE_MAX = 400_000;
export const giftHype = (priceNaira: number) => Math.max(1, Math.ceil(priceNaira / HYPE_NAIRA));
/** Hype for a naira top-up on the website. */
export const hypeForNaira = (naira: number) => Math.floor(naira / HYPE_NAIRA);
/** The receiver's share of a gift, naira (whole naira, rounded down). */
export const receiverShare = (priceNaira: number, percent: number) => Math.floor((priceNaira * percent) / 100);

/**
 * The gifts every new catalogue starts with, cheapest first. `art` is our own drawing in public/gifts: the .svg moves a
 * little (the tray and the send burst) and a still .png of it sits next to it (everywhere else, and in the phone app).
 * The emoji is only a text stand-in, for notifications.
 */
export const DEFAULT_GIFTS: { slug: string; name: string; emoji: string; price: number; art: string }[] = [
  { slug: "heart", name: "Heart", emoji: "❤️", price: 10, art: "/gifts/heart.svg" },
  { slug: "laughing", name: "Laughing", emoji: "😆", price: 20, art: "/gifts/laughing.svg" },
  { slug: "not-impressed", name: "Not impressed", emoji: "😑", price: 20, art: "/gifts/not-impressed.svg" },
  { slug: "holding-laughter", name: "Holding laughter", emoji: "🤭", price: 20, art: "/gifts/holding-laughter.svg" },
  { slug: "laugh-crying", name: "Laugh crying", emoji: "😂", price: 30, art: "/gifts/laugh-crying.svg" },
  { slug: "shy", name: "Shy", emoji: "☺️", price: 30, art: "/gifts/shy.svg" },
  { slug: "rose", name: "Rose", emoji: "🌹", price: 50, art: "/gifts/rose.svg" },
  { slug: "heart-eyes", name: "Heart eyes", emoji: "😍", price: 50, art: "/gifts/heart-eyes.svg" },
  { slug: "popcorn", name: "Popcorn", emoji: "🍿", price: 50, art: "/gifts/popcorn.svg" },
  { slug: "fire", name: "Fire", emoji: "🔥", price: 100, art: "/gifts/fire.svg" },
  { slug: "mind-blown", name: "Mind blown", emoji: "🤯", price: 100, art: "/gifts/mind-blown.svg" },
  { slug: "clap", name: "Clap", emoji: "👏", price: 200, art: "/gifts/clap.svg" },
  { slug: "jollof", name: "Jollof pot", emoji: "🍲", price: 200, art: "/gifts/jollof.svg" },
  { slug: "suya", name: "Suya", emoji: "🍢", price: 300, art: "/gifts/suya.svg" },
  { slug: "party", name: "Party", emoji: "🎉", price: 500, art: "/gifts/party.svg" },
  { slug: "trophy", name: "Trophy", emoji: "🏆", price: 1000, art: "/gifts/trophy.svg" },
  { slug: "golden-poop", name: "Golden poop", emoji: "💩", price: 1000, art: "/gifts/golden-poop.svg" },
  { slug: "talking-drum", name: "Talking drum", emoji: "🥁", price: 2000, art: "/gifts/talking-drum.svg" },
  { slug: "crown", name: "Crown", emoji: "👑", price: 5000, art: "/gifts/crown.svg" },
  { slug: "diamond", name: "Diamond", emoji: "💎", price: 10_000, art: "/gifts/diamond.svg" },
  { slug: "danfo", name: "Danfo", emoji: "🚐", price: 20_000, art: "/gifts/danfo.svg" },
  { slug: "diamonds", name: "Diamonds", emoji: "💎", price: 30_000, art: "/gifts/diamonds.svg" },
  { slug: "rocket", name: "Rocket", emoji: "🚀", price: 50_000, art: "/gifts/rocket.svg" },
  { slug: "lion", name: "Lion", emoji: "🦁", price: 100_000, art: "/gifts/lion.svg" },
  { slug: "castle", name: "Castle", emoji: "🏰", price: 500_000, art: "/gifts/castle.svg" },
];

/** Our own gift drawings: the still picture for a moving one (public/gifts/x.svg → x.png). Uploads pass through. */
export const giftArtStill = (url: string | null) => (url && /^\/gifts\/[\w-]+\.svg$/.test(url) ? url.replace(/\.svg$/, ".png") : url);

/**
 * The payout day for a request made at `at`: requests made in a month are paid on the 10th, two months on (December →
 * 10 February). Lagos time is close enough to UTC for a calendar day; we use UTC dates throughout.
 */
export function payoutDayFor(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + PAYOUT_MONTHS_LATER, PAYOUT_DAY));
}
/**
 * When it's paid, as people see it: the payout window, "between 1 and 10 February" (Dec 2026; admins send it any day in
 * it, by the 10th). An older single day: "on 3 December". Used after a verb: "Paid between 1 and 10 February".
 */
export const payoutDayLabel = (d: Date | string) => {
  const at = new Date(d);
  const month = at.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  return at.getUTCDate() === PAYOUT_DAY ? `between ${PAYOUT_WINDOW_START} and ${PAYOUT_DAY} ${month}` : `on ${at.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}`;
};

/**
 * How big the celebration is when you send a gift (the burst from the gift button): bigger gifts, a bigger moment.
 * Naira prices: under `medium` small, under `large` medium, from `large` up large.
 */
export const GIFT_BURST = { medium: 500, large: 10_000 } as const;
export type GiftBurstTier = "small" | "medium" | "large";
export const burstTier = (priceNaira: number): GiftBurstTier => (priceNaira >= GIFT_BURST.large ? "large" : priceNaira >= GIFT_BURST.medium ? "medium" : "small");
/** particles and length per tier (kept small: it must never slow anything down) */
export const BURST_SPEC: Record<GiftBurstTier, { particles: number; ms: number; scale: number }> = {
  small: { particles: 10, ms: 1200, scale: 2.4 },
  medium: { particles: 14, ms: 1400, scale: 3 },
  large: { particles: 18, ms: 1600, scale: 3.6 },
};

/** Whether someone earns from the awards they receive now, and what's missing if not (the server decides with this). */
export interface EarningStatus {
  eligible: boolean;
  points: number;
  /** whole months on Klique */
  months: number;
  country: string;
  minPoints: number;
  minMonths: number;
  countries: string[];
  missing: { points: boolean; months: boolean; country: boolean };
}

/** Whole calendar months from `from` to `now`. */
export function monthsBetween(from: Date, now: Date): number {
  let m = (now.getUTCFullYear() - from.getUTCFullYear()) * 12 + (now.getUTCMonth() - from.getUTCMonth());
  if (now.getUTCDate() < from.getUTCDate()) m -= 1;
  return Math.max(0, m);
}

export function earningStatus(u: { points?: number | null; createdAt: Date | string; country?: string | null }, c: Pick<GiftConfig, "earnMinPoints" | "earnMinMonths" | "earnCountries">, now = new Date()): EarningStatus {
  const points = u.points ?? 0;
  const months = monthsBetween(new Date(u.createdAt), now);
  const country = (u.country ?? "").toUpperCase();
  const missing = { points: points < c.earnMinPoints, months: months < c.earnMinMonths, country: !country || !c.earnCountries.includes(country) };
  return { eligible: !missing.points && !missing.months && !missing.country, points, months, country, minPoints: c.earnMinPoints, minMonths: c.earnMinMonths, countries: c.earnCountries, missing };
}

/** Plain words for Settings → Earnings when someone doesn't earn yet; null when they do. */
export function earningText(e: EarningStatus): string | null {
  if (e.eligible) return null;
  if (e.missing.country) return `${e.countries.length === 1 && e.countries[0] === "NG" ? "Earning from awards is only available in Nigeria for now." : "Earning from awards isn't open where you live yet."} You can still send and receive awards. (Your country is in Settings, Profile.)`;
  const need: string[] = [];
  if (e.missing.points) need.push(`${e.minPoints.toLocaleString("en-NG")} points`);
  if (e.missing.months) need.push(`${e.minMonths} ${e.minMonths === 1 ? "month" : "months"} on Klique`);
  const joined = e.months === 0 ? "joined less than a month ago" : `joined ${e.months} ${e.months === 1 ? "month" : "months"} ago`;
  return `You start earning from awards at ${need.join(" and ")}. You have ${e.points.toLocaleString("en-NG")} points and ${joined}. Awards you get before then still show, but don't earn.`;
}
