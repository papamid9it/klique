import { withApi } from "@/server/http/api";
import { cancelOrder } from "@/server/services/shop-orders.service";

/** Cancel it: the shop before it's done, its buyer while it's still New. */
export const POST = withApi<{ id: string }, "required">({ auth: "required" }, async ({ params, viewer }) => cancelOrder(viewer, params.id));
