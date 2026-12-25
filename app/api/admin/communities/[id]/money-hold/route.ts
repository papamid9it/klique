import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { assertAdmin } from "@/server/services/admin.service";
import { setMoneyHold } from "@/server/services/shop-moderation.service";

/** Hold (or let go of) a community's money while a complaint is open: no payout asked for or paid meanwhile. */
export const PUT = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  const b = await readJson(req, z.object({ hold: z.boolean(), reason: z.string().trim().max(300).default("") }));
  return setMoneyHold(viewer, params.id, b.hold, b.reason);
});
