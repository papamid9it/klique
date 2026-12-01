import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { setShopSetting, shopSetting } from "@/server/services/shop-setting";

export const GET = withApi({ auth: "required" }, async ({ viewer }) => {
  assertAdmin(viewer);
  return shopSetting();
});

/** "Shop needs Pro": off, every community's shop is free; on, Pro (each community's first month free). */
export const PUT = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  const patch = await readJson(req, z.object({ needsPro: z.boolean() }));
  const next = await setShopSetting(patch);
  await logAction(viewer, "shop.needsPro", "points", null, "Shop", `Shop needs Pro ${patch.needsPro ? "on" : "off"}`, "/admin/plans");
  return next;
});
