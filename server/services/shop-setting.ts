import "server-only";
import { SHOP_STORAGE_DEFAULTS } from "@/lib/shop";
import type { ShopLookOfferDTO } from "@/lib/types";
import { LOOK_PART_PRICES, LOOK_PARTS, SHOP_LOOKS, type LookPart, type LookPrices } from "@/lib/shop-looks";
import { setLookDesigns, type LookDesign } from "@/lib/look-design";
import { AppSetting } from "../models/AppSetting";

/*
 * The Shop's switches in the admin console (Admin → Shop; under Plans before Dec 2026).
 * - "Shop needs Pro". Off (the start): any community can open a shop for free. On: a community needs its owner on
 *   Pro, except each community's first month of shop (from when it was first opened, or from when the switch went on
 *   for a shop already open then) is free.
 * - Shop looks (lib/shop-looks): each look's price and whether it's sold, and each part's price.
 * - Each plan's room for digital files.
 * Read on every shop page: kept for half a minute per server.
 */

const KEY = "shop";
/** the free trial, in days, unless Admin → Shop says otherwise */
export const SHOP_TRIAL_DAYS = 30;
/**
 * `needsPro`: on from the start (Dec 2026: the Shop is a Pro feature; an admin can switch it off). `since`: when it
 * was last switched on (a shop opened before that gets its trial from then). `trialDays`: each community's free days.
 */
/**
 * `storage`: each plan's room for digital files, in bytes (Dec 2026: 500 MB / 2 GB / 10 GB). (An older saved setting
 * may still hold `decor` and `rates`, from the removed decorations and older currencies: never read.)
 * The Shop is free for every community since Dec 2026 (Jonah): `needsPro` is kept but never applied (see shop.service
 * access) and the admin switch for it is gone.
 */
type Saved = { needsPro: boolean; since?: string | null; trialDays?: number; /** shop looks (lib/shop-looks): each look's full price and whether it's sold */ looks?: Record<string, { price?: number; on?: boolean; /** the admin's own name and line for it (Admin → Shop) */ name?: string; desc?: string }>; /** each part's price */ parts?: Partial<Record<LookPart, { price?: number }>>; storage?: Partial<Record<"free" | "lite" | "pro", number>>; /** looks made or changed in Admin → Shop (lib/look-design), by look key */ designs?: Record<string, LookDesign> };
const DEFAULT: Saved = { needsPro: false, since: null, trialDays: SHOP_TRIAL_DAYS };

/** each plan's room for digital files (the admin's, else the default) */
export const storageCaps = (s: Saved) => ({ free: s.storage?.free ?? SHOP_STORAGE_DEFAULTS.free, lite: s.storage?.lite ?? SHOP_STORAGE_DEFAULTS.lite, pro: s.storage?.pro ?? SHOP_STORAGE_DEFAULTS.pro });

let cache: { at: number; value: Saved } | null = null;

export async function shopSetting(): Promise<Saved> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const row = await AppSetting.findById(KEY).lean<{ value?: Partial<Saved> }>();
  const value = { ...DEFAULT, ...(row?.value ?? {}) };
  // the looks made or changed in Admin → Shop join the drawn ones (lib/look-design)
  setLookDesigns(value.designs ?? {});
  cache = { at: Date.now(), value };
  return value;
}

export async function setShopSetting(patch: Partial<Omit<Saved, "designs">> & { designs?: Record<string, LookDesign | null> }): Promise<Saved> {
  const prev = await shopSetting();
  // a design replaced whole, or (null) taken away: a drawn look back to how it ships
  const designs = { ...(prev.designs ?? {}) };
  for (const [k, d] of Object.entries(patch.designs ?? {})) {
    if (d) designs[k] = d;
    else delete designs[k];
  }
  const next = { ...prev, ...patch, looks: { ...(prev.looks ?? {}), ...Object.fromEntries(Object.entries(patch.looks ?? {}).map(([k, v]) => [k, { ...(prev.looks?.[k] ?? {}), ...v }])) }, parts: { ...(prev.parts ?? {}), ...(patch.parts ?? {}) }, storage: { ...(prev.storage ?? {}), ...(patch.storage ?? {}) }, designs };
  if (patch.needsPro && !prev.needsPro) next.since = new Date().toISOString();
  await AppSetting.updateOne({ _id: KEY }, { $set: { value: next } }, { upsert: true });
  setLookDesigns(designs);
  cache = { at: Date.now(), value: next };
  return next;
}

/** Every shop look with its price (the admin's, else the default) and whether it's sold (Dec 2026). */
export function lookOffers(s: Saved): ShopLookOfferDTO[] {
  return SHOP_LOOKS.map((l) => ({ key: l.key, name: s.looks?.[l.key]?.name || l.name, desc: s.looks?.[l.key]?.desc ?? l.desc, price: Math.max(0, Math.round(s.looks?.[l.key]?.price ?? l.price)), on: s.looks?.[l.key]?.on ?? !s.designs?.[l.key]?.draft }));
}
/** The price list the server charges from: each look's full price and each part's (a free look's parts are free). */
export function lookPrices(s: Saved): LookPrices {
  return {
    look: Object.fromEntries(lookOffers(s).map((o) => [o.key, o.price])),
    part: Object.fromEntries(LOOK_PARTS.map((p) => [p, Math.max(0, Math.round(s.parts?.[p]?.price ?? LOOK_PART_PRICES[p]))])) as Record<LookPart, number>,
  };
}
