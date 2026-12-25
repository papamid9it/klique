import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { assertAdmin } from "@/server/services/admin.service";
import { setShopClosed } from "@/server/services/shop-moderation.service";

/** Close (or reopen) a community's shop: a reason, until a date or until lifted. */
export const PUT = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  const b = await readJson(req, z.object({ close: z.boolean(), reason: z.string().trim().max(300).default(""), until: z.string().datetime().nullable().optional() }));
  return setShopClosed(viewer, params.id, b.close, b.reason, b.until ? new Date(b.until) : null);
});
