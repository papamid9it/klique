import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { discardUpload } from "@/server/services/uploads.service";

const body = z.object({ url: z.string().min(1).max(2000) });

/** A picked file dropped before sending: deleted now (only your own, unused, from the last day). */
export const POST = withApi({ auth: "required" }, async ({ req, viewer }) => {
  const { url } = await readJson(req, body);
  return discardUpload(viewer, url);
});
