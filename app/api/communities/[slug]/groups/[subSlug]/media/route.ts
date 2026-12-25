import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { communityChatMedia } from "@/server/services/chat-media.service";

const query = z.object({
  kind: z.enum(["media", "links"]).default("media"),
  before: z.string().datetime().optional(),
});

/** The pictures (or links) shared in a group's own chat rooms, newest first: its members (and the community's owner). */
export const GET = withApi<{ slug: string; subSlug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { kind, before } = readQuery(req, query);
  return communityChatMedia(viewer, params.slug, { kind, before: before ?? null, sub: params.subSlug });
});
