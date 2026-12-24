import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { SHOP_TRIAL_DAYS, currencyRates, decorOffers, lookOffers, lookPrices, setShopSetting, shopSetting, storageCaps } from "@/server/services/shop-setting";
import { isShopLookKey } from "@/lib/shop-looks";
import type { AdminShopDTO } from "@/lib/types";
import { isShopCurrency, isShopDecorKey } from "@/lib/shop";

const view = async (): Promise<AdminShopDTO> => {
  const s = await shopSetting();
  return { needsPro: s.needsPro, trialDays: s.trialDays ?? SHOP_TRIAL_DAYS, decor: decorOffers(s), looks: lookOffers(s), partPrices: lookPrices(s).part, storage: storageCaps(s), rates: currencyRates(s) };
};

export const GET = withApi({ auth: "required" }, async ({ viewer }) => {
  assertAdmin(viewer);
  return view();
});

/**
 * "Shop needs Pro" (off: every community's shop is free; on: Pro, each community's first month free), and the Shop
 * button decorations: each one's Hype price for 30 days, and on or off.
 */
export const PUT = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  const patch = await readJson(
    req,
    z.object({
      needsPro: z.boolean().optional(),
      trialDays: z.number().int().min(0).max(365).optional(),
      decor: z.record(z.string().max(20).refine(isShopDecorKey, "No such decoration"), z.object({ price: z.number().int().min(0).max(1_000_000).optional(), on: z.boolean().optional() })).optional(),
      // shop looks: each look's price (paid once) and whether it's sold now; each single part's price
      looks: z.record(z.string().max(30).refine(isShopLookKey, "No such look"), z.object({ price: z.number().int().min(0).max(1_000_000).optional(), on: z.boolean().optional() })).optional(),
      parts: z.object({ front: z.object({ price: z.number().int().min(0).max(1_000_000) }).optional(), back: z.object({ price: z.number().int().min(0).max(1_000_000) }).optional(), cards: z.object({ price: z.number().int().min(0).max(1_000_000) }).optional(), tags: z.object({ price: z.number().int().min(0).max(1_000_000) }).optional(), btn: z.object({ price: z.number().int().min(0).max(1_000_000) }).optional() }).optional(),
      // each plan's room for digital files, in bytes (50 MB to 1 TB)
      storage: z.object({ free: z.number().int().min(50 * 1024 * 1024).max(1024 ** 4).optional(), lite: z.number().int().min(50 * 1024 * 1024).max(1024 ** 4).optional(), pro: z.number().int().min(50 * 1024 * 1024).max(1024 ** 4).optional() }).optional(),
      // naira per unit of a currency
      rates: z.record(z.string().max(3).refine(isShopCurrency, "No such currency"), z.number().positive().max(1_000_000)).optional(),
    }),
  );
  await setShopSetting(patch);
  if (patch.needsPro !== undefined) await logAction(viewer, "shop.needsPro", "points", null, "Shop", `Shop needs Pro ${patch.needsPro ? "on" : "off"}`, "/admin/plans");
  if (patch.trialDays !== undefined) await logAction(viewer, "shop.trialDays", "points", null, "Shop", `Shop free trial: ${patch.trialDays} days`, "/admin/plans");
  if (patch.storage) await logAction(viewer, "shop.storage", "points", null, "Shop", "Shop file storage per plan changed", "/admin/plans");
  if (patch.looks || patch.parts) await logAction(viewer, "shop.looks", "points", null, "Shop", "Shop look prices changed", "/admin/plans");
  if (patch.rates) await logAction(viewer, "shop.rates", "points", null, "Shop", `Shop currency rates: ${Object.keys(patch.rates).join(", ")}`, "/admin/plans");
  if (patch.decor) await logAction(viewer, "shop.decor", "points", null, "Shop", `Shop decorations: ${Object.keys(patch.decor).join(", ")}`, "/admin/plans");
  return view();
});
