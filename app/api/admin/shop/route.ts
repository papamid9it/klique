import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { decorOffers, setShopSetting, shopSetting } from "@/server/services/shop-setting";
import type { AdminShopDTO } from "@/lib/types";

const view = async (): Promise<AdminShopDTO> => {
  const s = await shopSetting();
  return { needsPro: s.needsPro, decor: decorOffers(s) };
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
      decor: z.record(z.enum(["santa", "snow", "lights", "hearts", "crown", "party", "moon"]), z.object({ price: z.number().int().min(1).max(1_000_000).optional(), on: z.boolean().optional() })).optional(),
    }),
  );
  await setShopSetting(patch);
  if (patch.needsPro !== undefined) await logAction(viewer, "shop.needsPro", "points", null, "Shop", `Shop needs Pro ${patch.needsPro ? "on" : "off"}`, "/admin/plans");
  if (patch.decor) await logAction(viewer, "shop.decor", "points", null, "Shop", `Shop decorations: ${Object.keys(patch.decor).join(", ")}`, "/admin/plans");
  return view();
});
