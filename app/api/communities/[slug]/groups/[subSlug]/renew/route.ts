import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { setGroupAutoRenew } from "@/server/services/subcommunities.service";

type P = { slug: string; subSlug: string };

/** A monthly paid group: your auto-renew on or off (off keeps access until the paid month ends). */
export const PATCH = withApi<P, "required">({ auth: "required", limit: { name: "group-renew", max: 30, windowMs: 60 * 60_000 } }, async ({ req, params, viewer }) => {
  const { autoRenew } = await readJson(req, z.object({ autoRenew: z.boolean() }));
  return setGroupAutoRenew(viewer, params.slug, params.subSlug, autoRenew);
});
