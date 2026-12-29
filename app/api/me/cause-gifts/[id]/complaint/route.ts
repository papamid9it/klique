import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { complainAboutGift } from "@/server/services/causes.service";

/** "Problem with this gift?": the giver tells Klique (Admin → Reports), and hears how it goes. */
export const POST = withApi<{ id: string }, "required">({ auth: "required", limit: { name: "gift-complaint", max: 10, windowMs: 60 * 60_000 } }, async ({ req, params, viewer }) =>
  complainAboutGift(viewer, params.id, await readJson(req, z.object({ reason: z.string().max(40), details: z.string().max(1000).optional() }))),
);
