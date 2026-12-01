import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { getDecorShop, setDecor } from "@/server/services/shop.service";

type P = { slug: string };

/** The Shop button decorations on sale, their Hype prices, the owner's Hype, and the one on now (the owner). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => getDecorShop(viewer, params.slug));

/** Put one on for 30 days, paid with Hype (null takes it off). The owner only. */
export const PUT = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const body = await readJson(req, z.object({ key: z.string().max(20).nullable(), place: z.enum(["button", "page"]).optional() }));
  return setDecor(viewer, params.slug, body.key, body.place ?? "button");
});
