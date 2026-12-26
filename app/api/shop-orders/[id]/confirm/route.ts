import { withApi } from "@/server/http/api";
import { confirmOrder } from "@/server/services/shop-orders.service";

/** The buyer got it: a sent order becomes Done. */
export const POST = withApi<{ id: string }, "required">({ auth: "required" }, async ({ params, viewer }) => confirmOrder(viewer, params.id));
