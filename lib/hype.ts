/**
 * Hype: Klique's in-app currency, 1 Hype = ₦10. It's bought on the website (Paystack, Flutterwave, OPay) or in the
 * phone app with Apple or Google (consumable products `hype_<n>`), and spent on shop looks, causes, digital unlocks
 * and paid groups. Hype is never cash for the buyer: no refunds, no cashing out. Shared by the site, server and apps.
 *
 * The balance lives in `User.giftHype` (its name from when Hype paid for awards), never the old `User.hype`, so the
 * one-off "Hype to Lite days" migration (server/migrations/hype.ts) can never touch it.
 *
 * Awards (gifts on posts, comments and live streams, and the earnings and payouts from them) were removed for good in
 * Dec 2026. Their old records stay in the database, unread.
 */

/** buying Hype (top-ups) and the Hype balance screens */
export const HYPE_ENABLED = true;

/** naira per Hype */
export const HYPE_NAIRA = 10;
/** the most someone can top up at once on the website, naira */
export const TOPUP_MAX = 500_000;
export const TOPUP_MIN = 100;
/**
 * Payouts (community money) are sent on this day of the month, this many months after the request (Dec 2026, Jonah):
 * a request made in December is paid on 10 February. Google pays app sales around the 15th of the next month and Apple
 * about 45 days after its month ends, so the money is always in before it goes out.
 */
export const PAYOUT_DAY = 10;
export const PAYOUT_MONTHS_LATER = 2;
/** the payout window opens on this day of that month (Dec 2026): admins can send it any day from here to PAYOUT_DAY */
export const PAYOUT_WINDOW_START = 1;

/** A Hype pack in the phone app: its store product id and the Hype it gives (no custom amounts in the stores). */
export interface StoreHypePack {
  productId: string;
  hype: number;
  /** what the store charges, naira (set to match App Store Connect / Play Console; about 30% over the web price) */
  price: number;
  /** what Google Play charges for it in US dollars (Play Console's USD price), kept for the record */
  usd?: number;
}

/** How people outside Nigeria are paid: USDT to their own wallet (a site admin sends it). */
export const CRYPTO_NETWORKS = [
  // BEP-20 first: the one picked to start with (Dec 2026)
  { id: "usdt-bep20", name: "USDT on BNB Chain (BEP-20)", short: "USDT · BNB Chain", example: "0x…", pattern: /^0x[0-9a-fA-F]{40}$/ },
  { id: "usdt-trc20", name: "USDT on TRON (TRC-20)", short: "USDT · TRON", example: "T…", pattern: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ },
] as const;
export type CryptoNetwork = (typeof CRYPTO_NETWORKS)[number]["id"];
export const cryptoNetwork = (id: string | null | undefined) => CRYPTO_NETWORKS.find((n) => n.id === id || `crypto:${n.id}` === id) ?? null;

/** Admin → Hype: the packs on sale and what the stores keep. */
export interface HypeConfig {
  /** website top-up packs, naira (any amount up to TOPUP_MAX is also allowed) */
  webPacks: number[];
  /** phone app packs */
  storePacks: StoreHypePack[];
  /** what Apple and Google keep of an in-app purchase, percent (for the revenue report) */
  storeFeePercent: { apple: number; google: number };
}

export const DEFAULT_HYPE_CONFIG: HypeConfig = {
  webPacks: [500, 1000, 5000, 10_000, 50_000],
  storePacks: [
    { productId: "hype_50", hype: 50, price: 650 },
    { productId: "hype_100", hype: 100, price: 1300 },
    { productId: "hype_500", hype: 500, price: 6500 },
    { productId: "hype_1000", hype: 1000, price: 13_000 },
    { productId: "hype_5000", hype: 5000, price: 65_000 },
    { productId: "hype_10000", hype: 10_000, price: 130_000 },
    { productId: "hype_25000", hype: 25_000, price: 325_000 },
    // the biggest: covers the most given to a cause at once (40,000 Hype)
    { productId: "hype_40000", hype: 40_000, price: 520_000 },
  ],
  storeFeePercent: { apple: 15, google: 15 },
};

const int = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);

/** Stored settings merged over the defaults, anything odd dropped (old award settings in the same row are ignored). */
export function hypeConfigOf(stored: unknown): HypeConfig {
  const s = (stored && typeof stored === "object" ? stored : {}) as Partial<HypeConfig>;
  const d = DEFAULT_HYPE_CONFIG;
  const webPacks = Array.isArray(s.webPacks) ? [...new Set(s.webPacks.map((n) => int(n, TOPUP_MIN, TOPUP_MAX, 0)).filter((n) => n > 0))].sort((a, b) => a - b) : d.webPacks;
  const storePacks = Array.isArray(s.storePacks)
    ? s.storePacks.filter((p) => p && /^hype_\d{1,7}$/.test(p.productId) && p.hype > 0).map((p) => ({ productId: p.productId, hype: int(p.hype, 1, 1_000_000, 1), price: int(p.price, 1, 100_000_000, p.hype * HYPE_NAIRA), ...(typeof p.usd === "number" && p.usd > 0 && p.usd < 100_000 ? { usd: Math.round(p.usd * 100) / 100 } : {}) }))
    : d.storePacks;
  return {
    webPacks: webPacks.length ? webPacks : d.webPacks,
    storePacks: storePacks.sort((a, b) => a.hype - b.hype),
    storeFeePercent: { apple: int(s.storeFeePercent?.apple, 0, 50, d.storeFeePercent.apple), google: int(s.storeFeePercent?.google, 0, 50, d.storeFeePercent.google) },
  };
}

/** Hype for a naira top-up on the website. */
export const hypeForNaira = (naira: number) => Math.floor(naira / HYPE_NAIRA);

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
