import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { signShopFile } from "@/server/services/shop.service";

type P = { slug: string; id: string };

/** A digital item's file: a 10-minute link to put it in the private store (owner and admins). */
export const POST = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => signShopFile(viewer, params.slug, params.id, await readJson(req, z.object({ name: z.string().min(1).max(200), type: z.string().max(100), size: z.number().int().positive() }))));
