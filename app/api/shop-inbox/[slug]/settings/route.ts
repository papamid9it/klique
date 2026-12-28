import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { getShopInboxSettings, updateShopInboxSettings } from "@/server/services/shop-inbox.service";
import { SHOP_INBOX_TEXT_MAX, SHOP_QUICK_LEN, SHOP_QUICK_MAX } from "@/lib/shop";

type P = { slug: string };

const text = z.string().max(SHOP_INBOX_TEXT_MAX + 50);

/** The shop's inbox settings: auto-reply, away, the thank-you, quick replies, and who runs the shop. */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => getShopInboxSettings(viewer, params.slug));

export const PATCH = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) =>
  updateShopInboxSettings(
    viewer,
    params.slug,
    await readJson(
      req,
      z.object({
        autoReply: z.object({ on: z.boolean(), text }).optional(),
        away: z.object({ on: z.boolean(), text, until: z.string().datetime().nullable() }).optional(),
        thanks: z.object({ on: z.boolean(), text }).optional(),
        quick: z.array(z.string().max(SHOP_QUICK_LEN + 50)).max(SHOP_QUICK_MAX + 4).optional(),
        runBy: z.enum(["owner", "admins", "roles"]).optional(),
        runRoles: z.array(z.string().max(40)).max(50).optional(),
        editRoles: z.array(z.string().max(40)).max(50).nullable().optional(),
      }),
    ),
  ),
);
