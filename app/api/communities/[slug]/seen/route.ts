import { readJson, withApi } from "@/server/http/api";
import { markSeen } from "@/server/services/communities.service";
import { z } from "zod";

const schema = z.object({ part: z.enum(["shop", "events", "kliques", "posts"]) });

/** You opened the community's Shop, Events or Kliques: its "something new" dot goes (Dec 2026). */
export const POST = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { part } = await readJson(req, schema);
  return markSeen(viewer, params.slug, part);
});
