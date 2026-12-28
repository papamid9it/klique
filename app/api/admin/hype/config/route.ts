import { readJson, withApi } from "@/server/http/api";
import { assertAdmin } from "@/server/services/admin.service";
import { getHypeConfig, setHypeConfig } from "@/server/services/hype.service";
import { hypeConfigSchema } from "@/server/validators/schemas";

/** The Hype packs on sale and what Apple and Google keep. */
export const GET = withApi({ auth: "required" }, async ({ viewer }) => {
  assertAdmin(viewer);
  return getHypeConfig();
});

export const PATCH = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  return setHypeConfig(await readJson(req, hypeConfigSchema));
});
