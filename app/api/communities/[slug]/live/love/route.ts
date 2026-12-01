import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { loveStream, streamLoves } from "@/server/services/live.service";

const schema = z.object({ liveId: z.string().trim().max(40), count: z.number().int().min(1).max(20).optional() });

/** Love the live stream (a few heart taps at once as `count`): the new total, sent to everyone watching too. */
export const POST = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => loveStream(viewer, params.slug, await readJson(req, schema)));

/** The loves so far (`?liveId=`): for screens without the live connection, every few seconds. */
export const GET = withApi<{ slug: string }, "optional">({ auth: "optional" }, async ({ req, params, viewer }) => streamLoves(viewer, params.slug, req.nextUrl.searchParams.get("liveId") ?? ""));
