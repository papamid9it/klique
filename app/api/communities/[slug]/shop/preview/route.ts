import { withApi } from "@/server/http/api";
import { shopPreview } from "@/server/services/shop.service";

type P = { slug: string };

/** The shop before joining: a public community's shop for someone who hasn't joined (its look, the count and the first four). */
export const GET = withApi<P, "optional">({ auth: "optional", limit: { name: "shop-list-preview", max: 60, windowMs: 60_000 } }, async ({ params, viewer }) => shopPreview(viewer, params.slug));
