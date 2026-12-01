import "server-only";
import { SHOP_DECORATIONS, type ShopDecorKey } from "@/lib/shop";
import type { ShopDecorOfferDTO } from "@/lib/types";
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
export const SHOP_TRIAL_DAYS = 30;
/** `since`: when "Shop needs Pro" was last switched on (a shop opened before that gets its free month from then) */
type Saved = { needsPro: boolean; since?: string | null; decor?: Partial<Record<ShopDecorKey, { price?: number; on?: boolean }>> };
const DEFAULT: Saved = { needsPro: false, since: null, decor: {} };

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
  const next = { ...prev, ...patch, decor: { ...(prev.decor ?? {}), ...(patch.decor ?? {}) } };
  if (patch.needsPro && !prev.needsPro) next.since = new Date().toISOString();
  await AppSetting.updateOne({ _id: KEY }, { $set: { value: next } }, { upsert: true });
  cache = { at: Date.now(), value: next };
  return next;
}

/** Every decoration with its price (the admin's, else the default) and whether it's on sale. */
export function decorOffers(s: Saved): ShopDecorOfferDTO[] {
  return SHOP_DECORATIONS.map((d) => {
    const set = s.decor?.[d.key] ?? {};
    return { key: d.key, name: d.name, art: d.art, season: d.season, price: Math.max(1, Math.round(set.price ?? d.price)), on: set.on ?? true };
  });
}
