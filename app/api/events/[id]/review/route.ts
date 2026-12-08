import { readJson, withApi } from "@/server/http/api";
import { declineAllFrom, reviewEvent } from "@/server/services/events.service";
import { eventReviewSchema } from "@/server/validators/schemas";

type P = { id: string };

/**
 * The space's owner or an admin approves a member's event, or turns it down with a reason; "reject_all" turns down
 * every suggestion that member has waiting in the community (answers { declined }).
 */
export const POST = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { decision, reason } = await readJson(req, eventReviewSchema);
  if (decision === "reject_all") return declineAllFrom(viewer, params.id, reason);
  return reviewEvent(viewer, params.id, decision, reason);
});
