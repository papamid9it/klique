import { withApi } from "@/server/http/api";
import { myShopInboxes } from "@/server/services/shop-inbox.service";

/** The shops you run, for the Shop button in Messages (Dec 2026), each with its own unread count. */
export const GET = withApi({ auth: "required" }, async ({ viewer }) => myShopInboxes(viewer));
