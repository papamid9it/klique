import { Types } from "mongoose";
import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { notFound } from "@/server/http/errors";
import { assertAdmin } from "@/server/services/admin.service";
import { listSpends, refundSpend } from "@/server/services/admin-refunds.service";

const oid = (id: string) => {
  if (!Types.ObjectId.isValid(id)) throw notFound("We couldn't find that person.");
  return new Types.ObjectId(id);
};

/** Their recent Hype spends (shop, paid groups, shop looks), each refundable once. Site admins. */
export const GET = withApi<{ id: string }, "required">({ auth: "required" }, async ({ params, viewer }) => {
  assertAdmin(viewer);
  return listSpends(oid(params.id));
});

const body = z.object({ entryId: z.string().min(1).max(40), reason: z.string().trim().min(1).max(300), leaveGroup: z.boolean().optional() });

/** Refund one: a reason they see; a group payment can take them out of the group too. Logged. */
export const POST = withApi<{ id: string }, "required">({ auth: "required", limit: { name: "admin-refund", max: 60, windowMs: 60 * 60_000 } }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  const input = await readJson(req, body);
  return refundSpend(viewer, oid(params.id), input.entryId, input.reason, !!input.leaveGroup);
});
