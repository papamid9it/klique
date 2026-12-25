import { readJson, withApi } from "@/server/http/api";
import { badRequest, notFound } from "@/server/http/errors";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { setShopSetting, shopSetting } from "@/server/services/shop-setting";
import { lookDesignSchema } from "@/server/validators/look-design";
import { isCustomLookKey, isDrawnLook } from "@/lib/look-design";
import { shopLook } from "@/lib/shop-looks";
import { view } from "../../view";

/**
 * Admin → Shop → a look's colours, font, front, pieces and button (lib/look-design), saved whole. It changes the look
 * for every shop wearing it at once; nobody pays again. DELETE: a drawn look back to how it ships (a new look can't be
 * deleted, only taken out of the store, so the shops that have it keep it).
 */
export const PUT = withApi<{ key: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  const k = params.key;
  const s = await shopSetting();
  const custom = isCustomLookKey(k) && !!s.designs?.[k];
  if (!custom && !isDrawnLook(k)) throw notFound("We don't know that look.");
  const d = await readJson(req, lookDesignSchema);
  if (!custom && d.base !== k) throw badRequest("A drawn look keeps its own template.");
  await setShopSetting({ designs: { [k]: { ...d, custom: custom || undefined, ...(custom ? {} : { name: undefined, desc: undefined, draft: undefined }) } } });
  await logAction(viewer, "shop.looks", "points", null, "Shop", `Shop look ${shopLook(k)?.name ?? k}: design changed`, "/admin/shop");
  return view();
});

export const DELETE = withApi<{ key: string }, "required">({ auth: "required" }, async ({ params, viewer }) => {
  assertAdmin(viewer);
  const k = params.key;
  if (!isDrawnLook(k)) throw badRequest("A new look can't be deleted: take it out of the store instead, and shops that have it keep it.");
  await setShopSetting({ designs: { [k]: null } });
  await logAction(viewer, "shop.looks", "points", null, "Shop", `Shop look ${shopLook(k)?.name ?? k}: back to its own design`, "/admin/shop");
  return view();
});
