import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { myPurchases } from "@/server/services/shop.service";

/** What you unlocked in shops, with its files (My purchases): a page at a time (`limit`, then `before`). */
export const GET = withApi({ auth: "required" }, async ({ req, viewer }) => {
  const q = readQuery(req, z.object({ before: z.string().max(40).optional(), limit: z.coerce.number().int().min(1).max(200).optional() }));
  return myPurchases(viewer, q);
});
