import { withApi } from "@/server/http/api";
import { productPreview } from "@/server/services/shop.service";

type P = { slug: string; id: string };

/** A shared product link for someone who hasn't joined: that one product, with "Join to buy" (public communities only). */
export const GET = withApi<P, "optional">({ auth: "optional", limit: { name: "shop-preview", max: 120, windowMs: 60_000 } }, async ({ params, viewer }) => productPreview(viewer, params.slug, params.id));
