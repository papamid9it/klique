import { withApi } from "@/server/http/api";
import { commandsHere } from "@/server/services/bots.service";

/** Slash commands from this community's bots (for the "/" menu). ?channel=<slug>&sub=<group>: only the ones allowed in that room. */
export const GET = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => commandsHere(viewer, params.slug, { channel: req.nextUrl.searchParams.get("channel"), sub: req.nextUrl.searchParams.get("sub") }));
