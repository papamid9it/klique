import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { setConversationMute } from "@/server/services/messaging.service";

const schema = z.object({ for: z.enum(["8h", "week", "always"]).nullable() });

/** Mute a DM or group chat for yourself (8 hours, a week, always), or unmute it (`for: null`). */
export const PUT = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => setConversationMute(viewer, params.id, (await readJson(req, schema)).for));
