import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { getDecorShop, setDecor } from "@/server/services/shop.service";

type P = { slug: string };

/** Decorate (the owner): the shop looks on sale and their prices, the owner's Hype, what the shop owns and wears. */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => getDecorShop(viewer, params.slug));

/** The old 30-day decorations (removed Dec 2026): an older app putting one on is told they're no longer sold. */
export const PUT = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const body = await readJson(req, z.object({ key: z.string().max(20).nullable(), place: z.enum(["button", "page"]).optional() }));
  return setDecor(viewer, params.slug, body.key);
});
