import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { complainAboutPurchase } from "@/server/services/shop-moderation.service";

/** "Problem with this purchase": the buyer tells Klique (Admin → Reports), and hears how it goes. */
export const POST = withApi<{ id: string }, "required">({ auth: "required", limit: { name: "purchase-complaint", max: 10, windowMs: 60 * 60_000 } }, async ({ req, params, viewer }) =>
  complainAboutPurchase(viewer, params.id, await readJson(req, z.object({ reason: z.string().max(40), details: z.string().max(1000).optional() }))),
);
