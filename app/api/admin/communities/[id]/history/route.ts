import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { assertAdmin } from "@/server/services/admin.service";
import { communityHistory } from "@/server/services/shop-moderation.service";

/** A community's moderation history (newest first, `before` for more) and how many times each thing happened. */
export const GET = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  const { before } = readQuery(req, z.object({ before: z.string().max(40).optional() }));
  return communityHistory(params.id, before ?? null);
});
