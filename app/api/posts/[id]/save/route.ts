import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { postCommunitySlug, setSaved } from "@/server/services/feed.service";
import { resolveSpaceFor } from "@/server/services/spaces.service";

const schema = z.object({ saved: z.boolean() });

/** Save a post for later, or unsave it. Only you see your saves. */
export const PUT = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { saved } = await readJson(req, schema);
  const { space, access } = await resolveSpaceFor(viewer, await postCommunitySlug(params.id));
  return setSaved(viewer, space, access, params.id, saved);
});
