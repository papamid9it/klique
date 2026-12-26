import { withApi } from "@/server/http/api";
import { messageShop } from "@/server/services/shop-inbox.service";

/** "Message the shop": the buyer's chat with the shop (Dec 2026), made when they first write. */
export const POST = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ params, viewer }) => messageShop(viewer, params.slug));
