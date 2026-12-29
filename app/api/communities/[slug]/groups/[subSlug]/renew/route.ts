import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { seenGroupPrice, setGroupAutoRenew } from "@/server/services/subcommunities.service";

type P = { slug: string; subSlug: string };

/** A monthly paid group: your auto-renew on or off (off keeps access until the paid month ends), or the price notice seen. */
export const PATCH = withApi<P, "required">({ auth: "required", limit: { name: "group-renew", max: 30, windowMs: 60 * 60_000 } }, async ({ req, params, viewer }) => {
  // `seenPrice`: the price-change pop-up's "Keep it" (auto-renew stays as it is)
  const body = await readJson(req, z.union([z.object({ autoRenew: z.boolean() }), z.object({ seenPrice: z.literal(true) })]));
  if ("seenPrice" in body) return seenGroupPrice(viewer, params.slug, params.subSlug);
  return setGroupAutoRenew(viewer, params.slug, params.subSlug, body.autoRenew);
});
