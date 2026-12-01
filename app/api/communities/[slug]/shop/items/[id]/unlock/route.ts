import { withApi } from "@/server/http/api";
import { unlockItem } from "@/server/services/shop.service";

type P = { slug: string; id: string };

/** Unlock a digital item with Hype (free ones for nothing): once, no refunds. */
export const POST = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => unlockItem(viewer, params.slug, params.id));
