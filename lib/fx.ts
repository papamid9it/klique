/**
 * Money in two currencies (Dec 2026): people in Nigeria see and pay naira; everyone else sees and pays US dollars.
 * Everything is still stored in naira. One rate turns naira into dollars: an admin's own number when set, else the
 * live one fetched every day (open.er-api.com, with currency-api as the backup). Plans and Hype have clean dollar
 * prices of their own (Admin → Plans), so nobody pays $3.5714; the rest (shop, earnings, payouts, ads) uses the rate.
 * Copied to the app by `npm run sync`.
 */

export type Currency = "NGN" | "USD";

/** fixed dollar prices, set by an admin */
export interface UsdPrices {
  /** Lite and Pro, a month */
  lite: number;
  pro: number;
  /** 100 Hype (packs scale from it, then round to a clean price) */
  hype100: number;
}

export interface FxConfig {
  /** naira for one dollar, as used everywhere right now */
  nairaPerUsd: number;
  /** where that number came from */
  source: "admin" | "live" | "default";
  /** the admin's own rate (null: use the live one) */
  override: number | null;
  /** the last live rate fetched, and when */
  live: { rate: number; at: string; from: string } | null;
  usd: UsdPrices;
}

/** before any live rate has been fetched */
export const DEFAULT_NAIRA_PER_USD = 1400;
export const DEFAULT_USD_PRICES: UsdPrices = { lite: 1.49, pro: 3.99, hype100: 0.79 };
/** a day's live rate that moves more than this from the last one is ignored (a bad feed must never misprice things) */
export const FX_MAX_DAILY_JUMP = 0.15;
/** the credit the live rate's provider asks for, shown small where dollar conversions are */
export const FX_CREDIT = "Rates by ExchangeRate-API";

/** the currency someone pays in, from their country */
export const currencyFor = (country?: string | null): Currency => ((country ?? "").toUpperCase() === "NG" || !country ? "NGN" : "USD");

/** naira as dollars at a rate, to the cent */
export const toUsdAmount = (naira: number, rate: number) => Math.round((naira / rate) * 100) / 100;

/** a clean price: up to the next .49 or .99 (from $1), or whole cents below a dollar */
export function cleanUsd(usd: number): number {
  if (usd <= 0) return 0;
  if (usd < 1) return Math.max(0.29, Math.ceil(usd * 100) / 100);
  const whole = Math.floor(usd);
  const cents = usd - whole;
  return cents <= 0.49 ? whole + 0.49 : whole + 0.99;
}

/** a Hype pack's dollar price, from the fixed price of 100 Hype */
export const hypeUsd = (hype: number, usd: UsdPrices) => cleanUsd((hype / 100) * usd.hype100);

/** "₦5,000" or "$3.99" */
export function formatMoney(amount: number, currency: Currency): string {
  if (currency === "USD") return `$${amount.toLocaleString("en-US", { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

/** a naira amount shown in someone's currency (no fixed dollar price: the rate) */
export const showNaira = (naira: number, currency: Currency, rate: number) => (currency === "USD" ? formatMoney(toUsdAmount(naira, rate), "USD") : formatMoney(naira, "NGN"));
