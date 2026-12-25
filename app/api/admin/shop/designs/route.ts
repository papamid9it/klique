import { randomBytes } from "node:crypto";
import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { setShopSetting } from "@/server/services/shop-setting";
import { isDrawnLook } from "@/lib/look-design";
import { view } from "../view";

/**
 * Admin → Shop → New look: made from a template (a drawn look, for its shapes, colours and font to start from), with
 * a name and a price. It starts as a draft only Admin sees; it joins the store when Admin puts it there.
 */
export const POST = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  const b = await readJson(req, z.object({ base: z.string().max(30).refine(isDrawnLook, "Pick a template"), name: z.string().trim().min(1).max(30), price: z.number().int().min(0).max(1_000_000) }));
  const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 18) || "look";
  const key = `my-${slug}-${randomBytes(3).toString("hex")}`;
  await setShopSetting({ designs: { [key]: { base: b.base, custom: true, name: b.name, desc: "", draft: true } }, looks: { [key]: { price: b.price, on: false } } });
  await logAction(viewer, "shop.looks", "points", null, "Shop", `New shop look “${b.name}” (from ${b.base})`, "/admin/shop");
  return { key, shop: await view() };
});
