import { z } from "zod";

/** A Shop item from its owner or an admin (only physical ones for now; digital, with Hype, later). */
export const shopItemSchema = z.object({
  kind: z.enum(["physical", "digital"]).optional(),
  name: z.string().min(2).max(60),
  description: z.string().max(600).optional(),
  price: z.number().int().min(0).max(100_000_000),
  imageUrl: z.string().max(600).nullable().optional(),
  hidden: z.boolean().optional(),
});
