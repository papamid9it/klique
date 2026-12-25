import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { listReports } from "@/server/services/shop.service";

type P = { slug: string };

/** Reports on the shop's items, newest first (owner and admins), a page at a time (`limit`, then `before`). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const q = readQuery(req, z.object({ before: z.string().max(40).optional(), limit: z.coerce.number().int().min(1).max(200).optional() }));
  return listReports(viewer, params.slug, q);
});
