import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { ownerRefund } from "@/server/services/admin-refunds.service";

const body = z.object({ paymentId: z.string().min(1).max(40), reason: z.string().trim().min(1).max(300), leaveGroup: z.boolean().optional() });

/** The community's owner refunds one of its Hype payments (a shop unlock or a paid group), with a reason the buyer sees. */
export const POST = withApi<{ slug: string }, "required">({ auth: "required", limit: { name: "owner-refund", max: 20, windowMs: 60 * 60_000 } }, async ({ req, params, viewer }) => {
  const input = await readJson(req, body);
  return ownerRefund(viewer, params.slug, input.paymentId, input.reason, !!input.leaveGroup);
});
