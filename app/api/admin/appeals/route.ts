import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { assertAdmin } from "@/server/services/admin.service";
import { listAppeals } from "@/server/services/shop-moderation.service";

/** Owners' appeals (shop closed, a take-down, money held): open ones, or all; `before` for more. */
export const GET = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  const q = readQuery(req, z.object({ status: z.enum(["open", "all"]).default("open"), before: z.string().max(40).optional() }));
  return listAppeals(q.status, q.before ?? null);
});
