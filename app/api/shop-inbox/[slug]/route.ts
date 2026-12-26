import { withApi } from "@/server/http/api";
import { shopInbox } from "@/server/services/shop-inbox.service";

type P = { slug: string };

/** A shop's chats, newest first (?q= searches buyers and what was said last; ?before= for the next page). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const sp = new URL(req.url).searchParams;
  return shopInbox(viewer, params.slug, { q: sp.get("q") ?? undefined, before: sp.get("before") ?? undefined });
});
