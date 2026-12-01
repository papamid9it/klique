import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { SHOP_TRIAL_DAYS, decorOffers, setShopSetting, shopSetting } from "@/server/services/shop-setting";
import type { AdminShopDTO } from "@/lib/types";
import { isShopDecorKey } from "@/lib/shop";

const view = async (): Promise<AdminShopDTO> => {
  const s = await shopSetting();
  return { needsPro: s.needsPro, trialDays: s.trialDays ?? SHOP_TRIAL_DAYS, decor: decorOffers(s) };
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
      decor: z.record(z.string().max(20).refine(isShopDecorKey, "No such decoration"), z.object({ price: z.number().int().min(1).max(1_000_000).optional(), on: z.boolean().optional() })).optional(),
    }),
  );
  await setShopSetting(patch);
  if (patch.needsPro !== undefined) await logAction(viewer, "shop.needsPro", "points", null, "Shop", `Shop needs Pro ${patch.needsPro ? "on" : "off"}`, "/admin/plans");
  if (patch.trialDays !== undefined) await logAction(viewer, "shop.trialDays", "points", null, "Shop", `Shop free trial: ${patch.trialDays} days`, "/admin/plans");
  if (patch.decor) await logAction(viewer, "shop.decor", "points", null, "Shop", `Shop decorations: ${Object.keys(patch.decor).join(", ")}`, "/admin/plans");
  return view();
});
