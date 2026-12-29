import { withApi } from "@/server/http/api";
import { shopSales } from "@/server/services/shop.service";

type P = { slug: string };

/** The shop's digital sales, newest first, a page at a time (`before`), with the owner's Refund on each. Owner only. */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => shopSales(viewer, params.slug, new URL(req.url).searchParams.get("before")));
