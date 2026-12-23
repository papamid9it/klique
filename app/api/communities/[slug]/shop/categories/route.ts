import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { setCategories } from "@/server/services/shop.service";

type P = { slug: string };

/** The shop's categories, in order (owner and admins): `was` is a renamed one's old name, so its products follow. */
export const PUT = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const body = await readJson(req, z.object({ categories: z.array(z.object({ name: z.string().trim().min(1).max(24), was: z.string().max(60).nullable().optional() })).max(20) }));
  return setCategories(viewer, params.slug, body.categories);
});
