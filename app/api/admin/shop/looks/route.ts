import { withApi } from "@/server/http/api";
import { assertAdmin } from "@/server/services/admin.service";
import { lookUsage } from "@/server/services/look-usage.service";

/** Admin → Shop: how many shops use each look now, and how many own it without using it (read only). */
export const GET = withApi({ auth: "required" }, async ({ viewer }) => {
  assertAdmin(viewer);
  return lookUsage();
});
