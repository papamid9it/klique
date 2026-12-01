import { z } from "zod";
import { SHOP_MAX_PHOTOS } from "@/lib/shop";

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
  images: z.array(z.string().max(600)).max(SHOP_MAX_PHOTOS).optional(),
  soldOut: z.boolean().optional(),
  hidden: z.boolean().optional(),
});
