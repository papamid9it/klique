import { createHash } from "node:crypto";
import { z } from "zod";
import { clientIp, readJson, withApi } from "@/server/http/api";
import { countViews } from "@/server/services/feed.service";

const schema = z.object({ ids: z.array(z.string().regex(/^[a-f0-9]{24}$/i)).min(1).max(30) });

/** Posts someone really looked at (sent a few at a time): each counts as a view once a day. Signed out works too. */
export const POST = withApi({ auth: "optional", limit: { name: "post-views", max: 60, windowMs: 60_000 } }, async ({ req, viewer }) => {
  const { ids } = await readJson(req, schema);
  // signed out: counted by a hash of the address, never the address itself
  const ipKey = createHash("sha256").update(`klique-views:${clientIp(req)}`).digest("hex").slice(0, 24);
  return countViews(viewer ?? null, ipKey, ids);
});
