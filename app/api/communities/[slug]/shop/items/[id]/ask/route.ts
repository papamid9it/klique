import { withApi } from "@/server/http/api";
import { askSeller } from "@/server/services/shop.service";

/** Message the seller about this item: "Hi, I'm interested in …", once per buyer and item; then just the chat. */
export const POST = withApi<{ slug: string; id: string }, "required">({ auth: "required" }, async ({ params, viewer }) => askSeller(viewer, params.slug, params.id));
