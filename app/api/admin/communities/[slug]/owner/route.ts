import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { adminHandOver, assertAdmin } from "@/server/services/admin.service";

/** Klique hands a community over to one of its members (a suspended owner's). Site admins; logged. */
export const POST = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  assertAdmin(viewer);
  const { handle } = await readJson(req, z.object({ handle: z.string().trim().min(2).max(40) }));
  return adminHandOver(viewer, params.slug, handle);
});
