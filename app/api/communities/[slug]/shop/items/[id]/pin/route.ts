import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { setPin } from "@/server/services/shop.service";

type P = { slug: string; id: string };

/** Pin a product to the top of the shop, unpin it, or move it among the pins (owner and admins; at most 4). */
export const PUT = withApi<P, "required">({ auth: "required", limit: { name: "shop-pin", max: 120, windowMs: 60 * 60_000 } }, async ({ req, params, viewer }) =>
  setPin(viewer, params.slug, params.id, await readJson(req, z.object({ action: z.enum(["pin", "unpin", "earlier", "later"]), replace: z.string().max(24).nullable().optional() }))),
);
