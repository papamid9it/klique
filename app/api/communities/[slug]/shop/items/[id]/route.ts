import { readJson, withApi } from "@/server/http/api";
import { removeItem, updateItem } from "@/server/services/shop.service";
import { shopItemSchema } from "@/server/validators/shop";

type P = { slug: string; id: string };

/** Change an item, or hide / show it (owner and admins). */
export const PATCH = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => updateItem(viewer, params.slug, params.id, await readJson(req, shopItemSchema.partial())));

/** Remove an item (owner and admins). */
export const DELETE = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => removeItem(viewer, params.slug, params.id));
