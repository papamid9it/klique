import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { groupLeavers } from "@/server/services/subcommunities.service";

/** Who left the group, newest first (its owner, and the community's owner): `before` for the next page. */
export const GET = withApi<{ slug: string; subSlug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { before } = readQuery(req, z.object({ before: z.string().max(40).optional() }));
  return groupLeavers(viewer, params.slug, params.subSlug, before ?? null);
});
