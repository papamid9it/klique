import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { setShopChatDone } from "@/server/services/shop-inbox.service";

/** Mark a shop chat as done, or not. */
export const PATCH = withApi<{ slug: string; id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const body = await readJson(req, z.object({ done: z.boolean() }));
  return setShopChatDone(viewer, params.slug, params.id, body.done);
});
