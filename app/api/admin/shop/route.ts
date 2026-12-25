import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { SHOP_TRIAL_DAYS, lookOffers, lookPrices, setShopSetting, shopSetting, storageCaps } from "@/server/services/shop-setting";
import { isShopLookKey, shopLook } from "@/lib/shop-looks";
import type { AdminShopDTO } from "@/lib/types";

const view = async (): Promise<AdminShopDTO> => {
  const s = await shopSetting();
  return { needsPro: s.needsPro, trialDays: s.trialDays ?? SHOP_TRIAL_DAYS, looks: lookOffers(s), partPrices: lookPrices(s).part, storage: storageCaps(s) };
};

export const GET = withApi({ auth: "required" }, async ({ viewer }) => {
  assertAdmin(viewer);
  return view();
});

/**
 * "Shop needs Pro" (off: every community's shop is free; on: Pro, each community's first month free), the free days,
 * the shop looks' prices and each plan's room for files. (The old decorations and older currency rates were removed in
 * Dec 2026: an older admin page sending them has them ignored.)
 */
export const PUT = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  const patch = await readJson(
    req,
    z.object({
      needsPro: z.boolean().optional(),
      trialDays: z.number().int().min(0).max(365).optional(),
      // shop looks: each look's price (paid once) and whether it's sold now; each single part's price
      looks: z.record(z.string().max(30).refine(isShopLookKey, "No such look"), z.object({ price: z.number().int().min(0).max(1_000_000).optional(), on: z.boolean().optional(), name: z.string().trim().min(1).max(30).optional(), desc: z.string().trim().max(90).optional() })).optional(),
      parts: z.object({ front: z.object({ price: z.number().int().min(0).max(1_000_000) }).optional(), back: z.object({ price: z.number().int().min(0).max(1_000_000) }).optional(), cards: z.object({ price: z.number().int().min(0).max(1_000_000) }).optional(), tags: z.object({ price: z.number().int().min(0).max(1_000_000) }).optional(), btn: z.object({ price: z.number().int().min(0).max(1_000_000) }).optional() }).optional(),
      // each plan's room for digital files, in bytes (50 MB to 1 TB)
      storage: z.object({ free: z.number().int().min(50 * 1024 * 1024).max(1024 ** 4).optional(), lite: z.number().int().min(50 * 1024 * 1024).max(1024 ** 4).optional(), pro: z.number().int().min(50 * 1024 * 1024).max(1024 ** 4).optional() }).optional(),
    }),
  );
  await setShopSetting(patch);
  if (patch.needsPro !== undefined) await logAction(viewer, "shop.needsPro", "points", null, "Shop", `Shop needs Pro ${patch.needsPro ? "on" : "off"}`, "/admin/shop");
  if (patch.trialDays !== undefined) await logAction(viewer, "shop.trialDays", "points", null, "Shop", `Shop free trial: ${patch.trialDays} days`, "/admin/shop");
  if (patch.storage) await logAction(viewer, "shop.storage", "points", null, "Shop", "Shop file storage per plan changed", "/admin/shop");
  // each look changed, said plainly (Admin → Shop)
  for (const [k, v] of Object.entries(patch.looks ?? {})) {
    const what = [v.price !== undefined ? `price ${v.price ? `${v.price} Hype` : "free"}` : null, v.on !== undefined ? (v.on ? "back in the store" : "taken out of the store") : null, v.name !== undefined ? `named “${v.name}”` : null, v.desc !== undefined ? "description changed" : null].filter(Boolean).join(", ");
    if (what) await logAction(viewer, "shop.looks", "points", null, "Shop", `Shop look ${shopLook(k)?.name ?? k}: ${what}`, "/admin/shop");
  }
  if (patch.parts) await logAction(viewer, "shop.looks", "points", null, "Shop", "Shop look part prices changed", "/admin/shop");
  return view();
});
