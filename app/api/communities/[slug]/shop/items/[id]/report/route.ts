import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { reportItem } from "@/server/services/shop.service";

type P = { slug: string; id: string };

/** A buyer reports an item to the community's owner and admins (not to Klique). */
export const POST = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => reportItem(viewer, params.slug, params.id, await readJson(req, z.object({ reason: z.string().max(40), details: z.string().max(500).optional() }))));
