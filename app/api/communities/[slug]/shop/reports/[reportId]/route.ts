import { withApi } from "@/server/http/api";
import { dismissReport } from "@/server/services/shop.service";

type P = { slug: string; reportId: string };

/** Dismiss a report (owner and admins). */
export const DELETE = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => dismissReport(viewer, params.slug, params.reportId));
