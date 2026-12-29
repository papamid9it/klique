import { Types } from "mongoose";
import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { notFound } from "@/server/http/errors";
import { assertAdmin } from "@/server/services/admin.service";
import { refundCauseGift } from "@/server/services/admin-refunds.service";

const body = z.object({ reason: z.string().trim().min(1).max(300) });

/** Refund one gift to a cause, from its supporters list (site admins only; once, logged; the giver sees the reason). */
export const POST = withApi<{ id: string }, "required">({ auth: "required", limit: { name: "admin-refund", max: 60, windowMs: 60 * 60_000 } }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  if (!Types.ObjectId.isValid(params.id)) throw notFound("We couldn't find that gift.");
  const input = await readJson(req, body);
  return refundCauseGift(viewer, new Types.ObjectId(params.id), input.reason);
});
