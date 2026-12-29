import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { appeal } from "@/server/services/shop-moderation.service";

/** The community's owner appeals Klique's decision: the shop closed, a product's take-down, its money held, or the community restricted or suspended. */
export const POST = withApi<{ slug: string }, "required">({ auth: "required", limit: { name: "appeal", max: 10, windowMs: 60 * 60_000 } }, async ({ req, params, viewer }) =>
  appeal(viewer, params.slug, await readJson(req, z.object({ kind: z.enum(["shop_closed", "takedown", "money_hold", "standing"]), itemId: z.string().max(40).nullable().optional(), message: z.string().trim().min(1).max(1000) }))),
);
