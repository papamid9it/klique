import { Types } from "mongoose";
import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { notFound } from "@/server/http/errors";
import { User } from "@/server/models/User";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { removePlan } from "@/server/services/subscriptions.service";

const body = z.object({ reason: z.string().trim().max(300).default("") });

/** Take someone's Lite or Pro plan away: Free straight away (site admins; logged, and they're told). */
export const POST = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  if (!Types.ObjectId.isValid(params.id)) throw notFound("We couldn't find that person.");
  const input = await readJson(req, body);
  const user = await User.findById(params.id).select("_id handle plan").lean<{ _id: Types.ObjectId; handle: string; plan: string }>();
  if (!user) throw notFound("We couldn't find that person.");
  const out = await removePlan(viewer, user._id, input.reason);
  await logAction(viewer, "plans.remove", "user", user._id, `@${user.handle}`, `${user.plan}${input.reason ? `: ${input.reason}` : ""}`, null);
  return out;
});
