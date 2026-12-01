import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { conversationMedia } from "@/server/services/chat-media.service";

const query = z.object({ kind: z.enum(["media", "links"]).default("media"), before: z.string().datetime().optional() });

/** The pictures (or links) shared in a DM or group chat, newest first: its members only. */
export const GET = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { kind, before } = readQuery(req, query);
  return conversationMedia(viewer, params.id, { kind, before: before ?? null });
});
