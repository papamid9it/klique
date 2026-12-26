import { z } from "zod";
import { SHOP_LINK_LABEL_MAX, SHOP_LINK_URL_MAX, SHOP_LINKS_MAX, SHOP_MAX_PHOTOS, SHOP_OPTION_GROUPS_MAX, SHOP_OPTION_VALUES_MAX, SHOP_OLD_MAX_PHOTOS } from "@/lib/shop";

/** A Shop item from its owner or an admin (lib/shop has the rules). */
export const shopItemSchema = z.object({
  kind: z.enum(["physical", "digital"]).optional(),
  name: z.string().min(2).max(60),
  description: z.string().max(600).optional(),
  category: z.string().max(24).optional(),
  price: z.number().int().min(0).max(100_000_000),
  salePrice: z.number().int().min(0).max(100_000_000).nullable().optional(),
  saleEndsAt: z.string().max(40).nullable().optional(),
  imageUrl: z.string().max(600).nullable().optional(),
  images: z.array(z.string().max(600)).max(SHOP_OLD_MAX_PHOTOS).optional(),
  soldOut: z.boolean().optional(),
  /** how many are left (physical, Dec 2026); null: not counted. At 0 it's sold out by itself */
  stock: z.number().int().min(0).max(100_000).nullable().optional(),
  /** physical: Size, Colour… (Dec 2026; lib/shop cleanShopOptions); null takes them off */
  options: z
    .object({
      groups: z.array(z.object({ name: z.string().max(40), values: z.array(z.object({ label: z.string().max(40), extra: z.number().min(0).max(100_000_000).default(0), image: z.string().max(600).nullable().optional() })).max(SHOP_OPTION_VALUES_MAX) })).max(SHOP_OPTION_GROUPS_MAX),
      stock: z.record(z.string().max(100), z.number().int().min(0).max(100_000)).nullable().optional(),
    })
    .nullable()
    .optional(),
  hidden: z.boolean().optional(),
  /** where to get it, more about it: a button each, with its own label */
  /** digital: the link buyers get once they unlock it (private); "" or null clears it */
  unlockUrl: z.string().trim().max(SHOP_LINK_URL_MAX).nullable().optional(),
  links: z.array(z.object({ label: z.string().max(SHOP_LINK_LABEL_MAX).default(""), url: z.string().max(SHOP_LINK_URL_MAX) })).max(SHOP_LINKS_MAX, `Up to ${SHOP_LINKS_MAX} links`).optional(),
});
