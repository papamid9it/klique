import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { notFound } from "@/server/http/errors";
import { assertAdmin } from "@/server/services/admin.service";
import { lookShops } from "@/server/services/look-usage.service";
import { isShopLookKey } from "@/lib/shop-looks";

/** Admin → Shop → a look: the communities using it now, or owning it without using it, a page at a time. */
export const GET = withApi<{ key: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  if (!isShopLookKey(params.key)) throw notFound("We don't know that look.");
  const q = readQuery(req, z.object({ tab: z.enum(["using", "owns"]).default("using"), q: z.string().max(60).default(""), cursor: z.string().max(40).optional() }));
  return lookShops(params.key, q.tab, q.q, q.cursor ?? null);
});
