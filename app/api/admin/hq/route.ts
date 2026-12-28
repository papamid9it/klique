import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { hqSetting, setHqSetting } from "@/server/services/hq-setting";

export const GET = withApi({ auth: "required" }, async ({ viewer }) => {
  assertAdmin(viewer);
  return hqSetting();
});

/** Klique HQ: are new accounts put in it, and can people leave it (Admin → System). */
export const PUT = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  const patch = await readJson(req, z.object({ autoJoin: z.boolean().optional(), locked: z.boolean().optional() }));
  const next = await setHqSetting(patch);
  const what = [patch.autoJoin !== undefined && `new accounts added ${patch.autoJoin ? "on" : "off"}`, patch.locked !== undefined && `leaving ${patch.locked ? "blocked" : "allowed"}`].filter(Boolean).join(", ");
  await logAction(viewer, "hq.switch", "community", null, "Klique HQ", what, "/admin/system");
  return next;
});
