import { Types } from "mongoose";
import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { notFound } from "@/server/http/errors";
import { User } from "@/server/models/User";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { adminRemoveHype } from "@/server/services/gifts.service";

const body = z.object({ amount: z.union([z.literal("all"), z.number().int().min(1).max(10_000_000)]), reason: z.string().trim().min(1).max(300) });

/** Take someone's Hype away (a number, or all of it), with a reason they see. Site admins; logged. */
export const POST = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  if (!Types.ObjectId.isValid(params.id)) throw notFound("We couldn't find that person.");
  const input = await readJson(req, body);
  const user = await User.findById(params.id).select("_id handle").lean<{ _id: Types.ObjectId; handle: string }>();
  if (!user) throw notFound("We couldn't find that person.");
  const out = await adminRemoveHype(viewer, params.id, input.amount, input.reason);
  await logAction(viewer, "hype.remove", "user", user._id, `@${user.handle}`, `${out.removed} Hype: ${input.reason}`, null);
  return out;
});
