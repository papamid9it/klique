import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { forgetPushToken } from "@/server/services/push.service";

// `agoMs`: how long ago the phone signed out, by its own clock (a phone's clock can be wrong; a duration isn't)
const body = z.object({ token: z.string().min(10).max(300), agoMs: z.number().int().min(0).max(90 * 86_400_000) });

/**
 * A phone that signed out while offline (or too slowly for the server to hear it) asks again later, signed out: its
 * own notification address is forgotten, so it stops getting the old account's notifications. Only a phone knows its
 * own address, and it's only forgotten if nobody signed in on that phone since (a newer registration wins).
 */
export const POST = withApi({ auth: "optional", limit: { name: "push-forget", max: 10, windowMs: 60_000 } }, async ({ req }) => {
  const { token, agoMs } = await readJson(req, body);
  // a little leeway for the time the request took
  return forgetPushToken(token, new Date(Date.now() - agoMs + 30_000));
});
