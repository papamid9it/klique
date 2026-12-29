import { withApi } from "@/server/http/api";
import { realtimeToken } from "@/server/services/realtime";

/** Listen-only Ably token for the signed-in person. 503 when realtime isn't configured: clients then just poll. */
// `rooms`: the rooms open right now (Dec 2026: each room has its own channel), a new token each time one opens
export const GET = withApi({ auth: "required", limit: { name: "rt-token", max: 150, windowMs: 10 * 60_000 } }, async ({ req, viewer }) =>
  realtimeToken(viewer, (new URL(req.url).searchParams.get("rooms") ?? "").split(",").filter(Boolean)),
);
