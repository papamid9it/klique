import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { countItem } from "@/server/services/shop.service";

type P = { slug: string; id: string };

/** Counted for the seller's dashboard: an item opened, or Message / Call tapped. */
export const POST = withApi<P, "optional">({ auth: "optional" }, async ({ req, params, viewer }) => countItem(viewer, params.slug, params.id, (await readJson(req, z.object({ what: z.enum(["view", "tap"]) }))).what));
