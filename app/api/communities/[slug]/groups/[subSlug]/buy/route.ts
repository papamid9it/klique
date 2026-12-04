import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { joinPaidGroup } from "@/server/services/subcommunities.service";

type P = { slug: string; subSlug: string };

/** the price shown when they tapped Join: a different one now is refused, so nobody pays a price they didn't see */
const body = z.object({ price: z.number().int().min(0).optional() });

/** Join a paid group by paying its price in Hype (once: leaving and coming back is free). */
export const POST = withApi<P, "required">({ auth: "required", limit: { name: "group-buy", max: 20, windowMs: 60 * 60_000 } }, async ({ req, params, viewer }) => {
  const { price } = await readJson(req, body).catch(() => ({ price: undefined }));
  return joinPaidGroup(viewer, params.slug, params.subSlug, price);
});
