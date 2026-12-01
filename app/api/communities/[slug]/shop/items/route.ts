import { readJson, withApi } from "@/server/http/api";
import { addItem } from "@/server/services/shop.service";
import { shopItemSchema } from "@/server/validators/shop";

type P = { slug: string };

/** Add an item to the Shop (owner and admins). */
export const POST = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => addItem(viewer, params.slug, await readJson(req, shopItemSchema)));
