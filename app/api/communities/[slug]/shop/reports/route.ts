import { withApi } from "@/server/http/api";
import { listReports } from "@/server/services/shop.service";

type P = { slug: string };

/** Reports on the shop's items, newest first (owner and admins). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => listReports(viewer, params.slug));
