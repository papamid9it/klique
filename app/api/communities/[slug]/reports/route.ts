import { withApi } from "@/server/http/api";
import { communityReports } from "@/server/services/admin.service";

/** Reports about things inside this community, for its owner and admins (never who reported). ?before= for the next page. */
export const GET = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) =>
  communityReports(viewer, params.slug, { before: new URL(req.url).searchParams.get("before") }),
);
