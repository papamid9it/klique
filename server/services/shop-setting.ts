import "server-only";
import { SHOP_CURRENCIES, SHOP_DECORATIONS, SHOP_STORAGE_DEFAULTS, type ShopCurrency, type ShopDecorKey } from "@/lib/shop";
import type { ShopDecorOfferDTO, ShopLookOfferDTO } from "@/lib/types";
import { LOOK_PART_PRICES, LOOK_PARTS, SHOP_LOOKS, type LookPart, type LookPrices } from "@/lib/shop-looks";
import { AppSetting } from "../models/AppSetting";

/*
 * The Shop's switches in the admin console (Admin → Plans → Shop).
 * - "Shop needs Pro". Off (the start): any community can open a shop for free. On: a community needs its owner on
 *   Pro, except each community's first month of shop (from when it was first opened, or from when the switch went on
 *   for a shop already open then) is free.
 * - Decorations for the Shop button (lib/shop SHOP_DECORATIONS): each one's Hype price for 30 days, and on or off.
 * Read on every shop page: kept for half a minute per server.
 */

const KEY = "shop";
/** the free trial, in days, unless Admin → Plans → Shop says otherwise */
export const SHOP_TRIAL_DAYS = 30;
/**
 * `needsPro`: on from the start (Dec 2026: the Shop is a Pro feature; an admin can switch it off). `since`: when it
 * was last switched on (a shop opened before that gets its trial from then). `trialDays`: each community's free days.
 */
/**
 * `storage`: each plan's room for digital files, in bytes (Dec 2026: 500 MB / 2 GB / 10 GB). `rates`: naira per unit of
 * each currency sellers price in (digital items are sold in Hype, worked out from these).
 * The Shop is free for every community since Dec 2026 (Jonah): `needsPro` is kept but never applied (see shop.service
 * access) and the admin switch for it is gone.
 */
type Saved = { needsPro: boolean; since?: string | null; trialDays?: number; decor?: Partial<Record<ShopDecorKey, { price?: number; on?: boolean }>>; /** shop looks (lib/shop-looks): each look's full price and whether it's sold */ looks?: Record<string, { price?: number; on?: boolean }>; /** each part's price */ parts?: Partial<Record<LookPart, { price?: number }>>; storage?: Partial<Record<"free" | "lite" | "pro", number>>; rates?: Partial<Record<ShopCurrency, number>> };
const DEFAULT: Saved = { needsPro: false, since: null, trialDays: SHOP_TRIAL_DAYS, decor: {} };

/** each plan's room for digital files (the admin's, else the default) */
export const storageCaps = (s: Saved) => ({ free: s.storage?.free ?? SHOP_STORAGE_DEFAULTS.free, lite: s.storage?.lite ?? SHOP_STORAGE_DEFAULTS.lite, pro: s.storage?.pro ?? SHOP_STORAGE_DEFAULTS.pro });
/** naira per unit of each currency (the admin's, else the default) */
export const currencyRates = (s: Saved): Record<ShopCurrency, number> => Object.fromEntries(SHOP_CURRENCIES.map((c) => [c.id, s.rates?.[c.id] ?? c.naira])) as Record<ShopCurrency, number>;

let cache: { at: number; value: Saved } | null = null;

export async function shopSetting(): Promise<Saved> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const row = await AppSetting.findById(KEY).lean<{ value?: Partial<Saved> }>();
  const value = { ...DEFAULT, ...(row?.value ?? {}) };
  cache = { at: Date.now(), value };
  return value;
}

export async function setShopSetting(patch: Partial<Saved>): Promise<Saved> {
  const prev = await shopSetting();
  const next = { ...prev, ...patch, decor: { ...(prev.decor ?? {}), ...(patch.decor ?? {}) }, looks: { ...(prev.looks ?? {}), ...Object.fromEntries(Object.entries(patch.looks ?? {}).map(([k, v]) => [k, { ...(prev.looks?.[k] ?? {}), ...v }])) }, parts: { ...(prev.parts ?? {}), ...(patch.parts ?? {}) }, storage: { ...(prev.storage ?? {}), ...(patch.storage ?? {}) }, rates: { ...(prev.rates ?? {}), ...(patch.rates ?? {}) } };
  if (patch.needsPro && !prev.needsPro) next.since = new Date().toISOString();
  await AppSetting.updateOne({ _id: KEY }, { $set: { value: next } }, { upsert: true });
  cache = { at: Date.now(), value: next };
  return next;
}

/** Every decoration with its price (the admin's, else the default) and whether it's on sale. */
export function decorOffers(s: Saved): ShopDecorOfferDTO[] {
  return SHOP_DECORATIONS.map((d) => {
    const set = s.decor?.[d.key] ?? {};
    return { key: d.key, name: d.name, art: d.art, season: d.season, price: Math.max(0, Math.round(set.price ?? d.price)), on: set.on ?? true, place: d.place };
  });
}

/** Every shop look with its price (the admin's, else the default) and whether it's sold (Dec 2026). */
export function lookOffers(s: Saved): ShopLookOfferDTO[] {
  return SHOP_LOOKS.map((l) => ({ key: l.key, name: l.name, desc: l.desc, price: Math.max(0, Math.round(s.looks?.[l.key]?.price ?? l.price)), on: s.looks?.[l.key]?.on ?? true }));
}
/** The price list the server charges from: each look's full price and each part's (a free look's parts are free). */
export function lookPrices(s: Saved): LookPrices {
  return {
    look: Object.fromEntries(lookOffers(s).map((o) => [o.key, o.price])),
    part: Object.fromEntries(LOOK_PARTS.map((p) => [p, Math.max(0, Math.round(s.parts?.[p]?.price ?? LOOK_PART_PRICES[p]))])) as Record<LookPart, number>,
  };
}
