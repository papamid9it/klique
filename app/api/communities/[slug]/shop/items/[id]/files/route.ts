import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { addShopFile, removeShopFile } from "@/server/services/shop.service";

type P = { slug: string; id: string };

/** After the upload: the file joins the item (owner and admins). */
export const POST = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => addShopFile(viewer, params.slug, params.id, await readJson(req, z.object({ key: z.string().max(300), name: z.string().min(1).max(200), size: z.number().int().positive(), type: z.string().max(100) }))));

/** Take a file off the item and delete it: ?key= (owner and admins). */
export const DELETE = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => removeShopFile(viewer, params.slug, params.id, new URL(req.url).searchParams.get("key") ?? ""));
