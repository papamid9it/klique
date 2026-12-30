import { withApi } from "@/server/http/api";
import { chatOrdersPage } from "@/server/services/messaging.service";

/** A shop chat's orders, a page at a time (Dec 2026): `?before=<the oldest one shown's createdAt>` for the next. */
export const GET = withApi<{ id: string }, "required">({ auth: "required", limit: { name: "chat-orders", max: 60, windowMs: 60_000 } }, async ({ req, params, viewer }) => {
  const sp = new URL(req.url).searchParams;
  const before = sp.get("before") ?? undefined;
  // `size`: refreshing the older pages already showing in one go (up to 300)
  return chatOrdersPage(viewer, params.id, before && before.length <= 80 ? before : undefined, Number(sp.get("size")) || undefined);
});
