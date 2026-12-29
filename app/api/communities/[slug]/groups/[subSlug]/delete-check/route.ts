import { withApi } from "@/server/http/api";
import { groupDeleteCheck } from "@/server/services/subcommunities.service";

type P = { slug: string; subSlug: string };

/** Before deleting a paid group: how many people get Hype back, and how much (its owner or the community's). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => groupDeleteCheck(viewer, params.slug, params.subSlug));
