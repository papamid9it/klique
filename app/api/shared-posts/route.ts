import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { sharedPostsFor } from "@/server/services/shared-post.service";

const schema = z.object({ ids: z.array(z.string().regex(/^[a-f0-9]{24}$/i)).min(1).max(50) });

/**
 * Cards for Klique posts shared in chats, as the viewer may see them (a message that just arrived live, which never
 * carries one). Anything they can't see comes back { ok: false } with nothing else.
 */
export const POST = withApi({ auth: "required", limit: { name: "shared-posts", max: 60, windowMs: 60_000 } }, async ({ req, viewer }) => {
  const { ids } = await readJson(req, schema);
  return Object.fromEntries(await sharedPostsFor(viewer, ids));
});
