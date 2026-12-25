import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { assertAdmin } from "@/server/services/admin.service";
import { decideAppeal } from "@/server/services/shop-moderation.service";

/** Lift (undo the decision) or keep it, with a reply the owner gets. */
export const POST = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  const b = await readJson(req, z.object({ lift: z.boolean(), reply: z.string().trim().max(1000).default("") }));
  return decideAppeal(viewer, params.id, b.lift, b.reply);
});
