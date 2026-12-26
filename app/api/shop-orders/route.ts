import { withApi } from "@/server/http/api";
import { myOrders } from "@/server/services/shop-orders.service";

/** Your own orders from every shop (with My purchases), newest first; ?before= for the next page. */
export const GET = withApi({ auth: "required" }, async ({ req, viewer }) => myOrders(viewer, new URL(req.url).searchParams.get("before") ?? undefined));
