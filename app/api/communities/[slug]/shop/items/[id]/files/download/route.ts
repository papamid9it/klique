import { withApi } from "@/server/http/api";
import { downloadShopFile } from "@/server/services/shop.service";

type P = { slug: string; id: string };

/** A 5-minute download link for one file: ?key= (people who unlocked it, and the owner and admins). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => downloadShopFile(viewer, params.slug, params.id, new URL(req.url).searchParams.get("key") ?? ""));
