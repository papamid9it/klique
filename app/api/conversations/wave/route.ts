import { readJson, withApi } from "@/server/http/api";
import { waveAt } from "@/server/services/messaging.service";
import { z } from "zod";

const schema = z.object({ handle: z.string().trim().min(1).max(40) });

/** Wave at someone (a message request with a 👋; one per request). Someone you already chat with: `chat` and the chat's id. */
export const POST = withApi({ auth: "required" }, async ({ req, viewer }) => {
  const { handle } = await readJson(req, schema);
  return waveAt(viewer, handle);
});
