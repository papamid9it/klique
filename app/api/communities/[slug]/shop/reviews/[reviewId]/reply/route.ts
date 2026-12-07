import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { replyToReview } from "@/server/services/shop-reviews.service";
import { SHOP_REPLY_MAX } from "@/lib/shop";

type P = { slug: string; reviewId: string };

/** The shop's owner or an admin answers a review, once. */
export const POST = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) =>
  replyToReview(viewer, params.slug, params.reviewId, (await readJson(req, z.object({ text: z.string().min(1).max(SHOP_REPLY_MAX) }))).text),
);
