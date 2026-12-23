import "server-only";
import { headers } from "next/headers";
import { z } from "zod";
import { cleanUsd, currencyFor, DEFAULT_NAIRA_PER_USD, DEFAULT_USD_PRICES, FX_MAX_DAILY_JUMP, type Currency, type FxConfig, type UsdPrices } from "@/lib/fx";
import { AppSetting } from "../models/AppSetting";
import type { IUser } from "../models/User";

/**
 * The naira-dollar rate and the fixed dollar prices (lib/fx). An admin's own rate wins while it's set; otherwise the
 * live one, fetched once a day by the daily cron: open.er-api.com (ExchangeRate-API, free, no key, asks for a credit),
 * else fawazahmed0's currency-api (jsDelivr, then its pages.dev mirror). The last good rate is kept when both fail,
 * and a day's rate more than 15% away from the last one is ignored.
 */

const KEY = "fx";
type Saved = { override?: number | null; live?: { rate: number; at: string; from: string } | null; usd?: Partial<UsdPrices>; /** a big jump seen once, waiting to be seen again before it's believed */ pending?: { rate: number; at: string } | null };

let cache: { at: number; value: FxConfig } | null = null;

const usdPrice = z.number().min(0.29).max(10_000);
export const fxUpdateSchema = z.object({
  override: z.union([z.number().min(100).max(100_000), z.null()]).optional(),
  usd: z.object({ lite: usdPrice, pro: usdPrice, hype100: usdPrice }).partial().optional(),
});

function build(s: Saved | undefined): FxConfig {
  const live = s?.live && s.live.rate > 0 ? s.live : null;
  const override = s?.override && s.override > 0 ? s.override : null;
  return {
    nairaPerUsd: override ?? live?.rate ?? DEFAULT_NAIRA_PER_USD,
    source: override ? "admin" : live ? "live" : "default",
    override,
    live,
    usd: { ...DEFAULT_USD_PRICES, ...(s?.usd ?? {}) },
  };
}

/** read on most pages that show money: kept a minute per server */
export async function getFx(): Promise<FxConfig> {
  if (cache && Date.now() - cache.at < 60_000) return cache.value;
  const row = await AppSetting.findById(KEY).lean<{ value?: Saved }>();
  const value = build(row?.value);
  cache = { at: Date.now(), value };
  return value;
}

export const getNairaPerUsd = async () => (await getFx()).nairaPerUsd;

/** Admin → Plans: their own rate (null: back to the live one) and the fixed dollar prices. */
export async function setFx(input: z.infer<typeof fxUpdateSchema>): Promise<FxConfig> {
  const row = await AppSetting.findById(KEY).lean<{ value?: Saved }>();
  const prev = row?.value ?? {};
  const next: Saved = { ...prev, ...(input.override !== undefined ? { override: input.override } : {}), usd: { ...(prev.usd ?? {}), ...(input.usd ?? {}) } };
  await AppSetting.updateOne({ _id: KEY }, { $set: { value: next } }, { upsert: true });
  cache = null;
  return build(next);
}

async function fetchRate(url: string, pick: (j: unknown) => unknown): Promise<number | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { Accept: "application/json" }, cache: "no-store" });
    if (!res.ok) return null;
    const n = Number(pick(await res.json()));
    return Number.isFinite(n) && n > 100 && n < 100_000 ? n : null;
  } catch {
    return null;
  }
}

/** The daily cron: fetch today's rate (main, then backups) and keep it unless it's missing or jumped too far. */
export async function refreshFx(): Promise<{ rate: number | null; from: string | null; kept: boolean }> {
  type J = Record<string, Record<string, number>>;
  const sources: [string, string, (j: unknown) => unknown][] = [
    ["open.er-api.com", "https://open.er-api.com/v6/latest/USD", (j) => (j as { rates?: Record<string, number> }).rates?.NGN],
    ["currency-api (jsDelivr)", "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json", (j) => (j as J).usd?.ngn],
    ["currency-api (pages.dev)", "https://latest.currency-api.pages.dev/v1/currencies/usd.json", (j) => (j as J).usd?.ngn],
  ];
  let found: { rate: number; from: string } | null = null;
  for (const [from, url, pick] of sources) {
    const rate = await fetchRate(url, pick);
    if (rate) {
      found = { rate: Math.round(rate * 100) / 100, from };
      break;
    }
  }
  if (!found) return { rate: null, from: null, kept: true };
  const row = await AppSetting.findById(KEY).lean<{ value?: Saved }>();
  const prev = row?.value ?? {};
  const last = prev.live?.rate;
  // a big jump is believed only when the next fetch (a day later, or "Fetch today's rate") agrees within 3%: one bad
  // feed can't misprice everything, and a real devaluation still comes through
  const confirmed = !!prev.pending && Math.abs(found.rate - prev.pending.rate) / prev.pending.rate <= 0.03;
  if (last && Math.abs(found.rate - last) / last > FX_MAX_DAILY_JUMP && !confirmed) {
    console.warn(`[fx] held back a jump from ${last} to ${found.rate} (${found.from}) until it's seen again`);
    await AppSetting.updateOne({ _id: KEY }, { $set: { value: { ...prev, pending: { rate: found.rate, at: new Date().toISOString() } } } }, { upsert: true });
    return { rate: found.rate, from: found.from, kept: true };
  }
  await AppSetting.updateOne({ _id: KEY }, { $set: { value: { ...prev, pending: null, live: { rate: found.rate, at: new Date().toISOString(), from: found.from } } } }, { upsert: true });
  cache = null;
  return { rate: found.rate, from: found.from, kept: false };
}

/**
 * The currency someone pays and sees prices in: where they're connecting from (Vercel's country header), else the
 * country on their profile. Nigeria: naira; anywhere else: dollars.
 */
export async function viewerCurrency(viewer?: Pick<IUser, "country"> | null): Promise<Currency> {
  let country: string | null = null;
  try {
    country = (await headers()).get("x-vercel-ip-country");
  } catch {
    // not in a request (a job): the profile decides
  }
  return currencyFor(country || viewer?.country || null);
}

/**
 * What a checkout asks for (Dec 2026): naira in Nigeria; anywhere else dollars, at its fixed price when it has one
 * (plans, Hype), else the naira at today's rate, rounded up to a clean price. Locked into the checkout record, so the
 * payment is checked against exactly this.
 */
export async function chargeFor(viewer: Pick<IUser, "country">, naira: number, fixedUsd?: number | null): Promise<{ currency: "USD"; minor: number; usd: number } | null> {
  if ((await viewerCurrency(viewer)) !== "USD") return null;
  const usd = fixedUsd && fixedUsd > 0 ? fixedUsd : cleanUsd(naira / (await getNairaPerUsd()));
  return { currency: "USD", minor: Math.round(usd * 100), usd };
}

/** Was it paid in full? Dollars against the dollar charge; otherwise naira (kobo) against the naira amount. */
export function paidInFull(paid: { amount: number; currency: string }, naira: number, charge?: { currency: "USD"; minor: number } | null): boolean {
  if (charge) return paid.currency === "USD" && paid.amount >= charge.minor;
  return paid.currency === "NGN" && paid.amount >= naira * 100;
}
