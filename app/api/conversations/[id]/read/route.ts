import { withApi } from "@/server/http/api";
import { markRead } from "@/server/services/messaging.service";

/** Mark a chat read. `{ upTo }` (an ISO time, optional): only if nothing newer came since (archiving a chat in a list). */
export const POST = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const body = (await req.json().catch(() => null)) as { upTo?: unknown } | null;
  const upTo = typeof body?.upTo === "string" && !Number.isNaN(Date.parse(body.upTo)) ? new Date(body.upTo) : undefined;
  return markRead(viewer, params.id, upTo);
});
