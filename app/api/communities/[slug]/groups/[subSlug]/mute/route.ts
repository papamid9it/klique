import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { setGroupMuted } from "@/server/services/communities.service";

const body = z.object({ muted: z.boolean() });

/** Your own mute for this group: no notifications from its rooms, and they don't count as new. */
export const PUT = withApi<{ slug: string; subSlug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => setGroupMuted(viewer, params.slug, params.subSlug, (await readJson(req, body)).muted));
