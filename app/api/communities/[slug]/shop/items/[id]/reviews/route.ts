import { z } from "zod";
import { readJson, readQuery, withApi } from "@/server/http/api";
import { deleteReview, itemReviews, writeReview } from "@/server/services/shop-reviews.service";
import { SHOP_REVIEW_MAX } from "@/lib/shop";

type P = { slug: string; id: string };

/** An item's reviews (GET, a page at a time), writing or changing yours (POST), and taking yours down (DELETE). */
export const GET = withApi<P>({ auth: "optional", limit: { name: "shop-reviews", max: 120, windowMs: 60_000 } }, async ({ req, params, viewer }) => {
  const q = readQuery(req, z.object({ before: z.string().max(24).optional(), stars: z.coerce.number().int().min(1).max(5).optional() }));
  return itemReviews(viewer, params.slug, params.id, q);
});

export const POST = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) =>
  writeReview(viewer, params.slug, params.id, await readJson(req, z.object({ stars: z.number().int().min(1).max(5), body: z.string().max(SHOP_REVIEW_MAX).optional() }))),
);

export const DELETE = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => deleteReview(viewer, params.slug, params.id));
