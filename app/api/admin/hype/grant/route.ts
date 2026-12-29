import { readJson, withApi } from "@/server/http/api";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { adminGrantHype } from "@/server/services/hype.service";
import { hypeGrantSchema } from "@/server/validators/schemas";

/** Give someone Hype (or take it back): for refunds and support. */
export const POST = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  const b = await readJson(req, hypeGrantSchema);
  const out = await adminGrantHype(viewer, b.userId, b.amount, b.note);
  // in the audit log, like taking Hype away (Dec 2026: Admin → People gives it now)
  const { Types } = await import("mongoose");
  if (Types.ObjectId.isValid(b.userId)) {
    const { User } = await import("@/server/models/User");
    const who = await User.findById(b.userId).select("handle").lean<{ handle: string }>();
    await logAction(viewer, b.amount >= 0 ? "hype.grant" : "hype.remove", "user", new Types.ObjectId(b.userId), who ? `@${who.handle}` : "Someone", `${b.amount >= 0 ? "+" : "−"}${Math.abs(b.amount)} Hype (free Hype)${b.note ? ` · ${b.note}` : ""}`, null);
  }
  return out;
});
