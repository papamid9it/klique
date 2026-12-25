import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { getShop, updateShop } from "@/server/services/shop.service";
import { SHOP_SIGN_MAX } from "@/lib/shop";

type P = { slug: string };

/** A community's Shop (anyone who can see the community, while it's open; its owner and admins always). */
export const GET = withApi<P, "optional">({ auth: "optional" }, async ({ params, viewer }) => getShop(viewer, params.slug));

/** Open or close it (the owner), the name on its sign, its tagline or its number (owner and admins). */
export const PATCH = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) =>
  updateShop(viewer, params.slug, await readJson(req, z.object({ on: z.boolean().optional(), name: z.string().max(30).optional(), signName: z.string().max(SHOP_SIGN_MAX).nullable().optional(), sale: z.object({ percent: z.number().int().min(5).max(90), startsAt: z.string().datetime().nullable().optional(), endsAt: z.string().datetime(), name: z.string().max(40).optional(), scope: z.enum(["all", "category", "items"]).default("all"), category: z.string().max(24).optional(), itemIds: z.array(z.string().max(40)).max(200).optional() }).nullable().optional(), delivery: z.object({ areas: z.string().max(160), fee: z.number().int().min(0).max(10_000_000).nullable(), pickup: z.string().max(160) }).nullable().optional(), tagline: z.string().max(80).optional(), phone: z.string().max(24).nullable().optional(), agreeTerms: z.boolean().optional() }))),
);
