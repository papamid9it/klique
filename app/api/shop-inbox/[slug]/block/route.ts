import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { setShopBlock } from "@/server/services/shop-inbox.service";

/** Block a buyer from messaging the shop (not from the community), or unblock them. */
export const POST = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const body = await readJson(req, z.object({ userId: z.string().max(40), on: z.boolean() }));
  return setShopBlock(viewer, params.slug, body.userId, body.on);
});
