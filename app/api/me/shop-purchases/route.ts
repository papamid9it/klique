import { withApi } from "@/server/http/api";
import { myPurchases } from "@/server/services/shop.service";

/** What you unlocked in shops, with its files (My purchases). */
export const GET = withApi({ auth: "required" }, async ({ viewer }) => myPurchases(viewer));
