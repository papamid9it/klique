import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { communityChatMedia } from "@/server/services/chat-media.service";

const query = z.object({
  kind: z.enum(["media", "links"]).default("media"),
  channel: z.string().trim().max(120).optional(),
  before: z.string().datetime().optional(),
});

/** The pictures (or links) shared in a community's chat rooms, newest first: members only (`?channel=` one room). */
export const GET = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { kind, channel, before } = readQuery(req, query);
  return communityChatMedia(viewer, params.slug, { kind, channel: channel || null, before: before ?? null });
});
