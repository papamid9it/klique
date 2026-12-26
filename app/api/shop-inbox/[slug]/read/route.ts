import { withApi } from "@/server/http/api";
import { markShopRead } from "@/server/services/shop-inbox.service";

/** Mark all as read: every chat in the shop's inbox. */
export const POST = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ params, viewer }) => markShopRead(viewer, params.slug));
