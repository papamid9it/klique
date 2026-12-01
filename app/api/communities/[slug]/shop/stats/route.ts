import { withApi } from "@/server/http/api";
import { getStats } from "@/server/services/shop.service";

type P = { slug: string };

/** The seller's dashboard numbers: the last 30 days of views and leads, and the best items (owner and admins). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => getStats(viewer, params.slug));
