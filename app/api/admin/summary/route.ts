import { withApi } from "@/server/http/api";
import { adminSummary, assertAdmin } from "@/server/services/admin.service";

// the counts change slowly and every admin's open tabs ask: one look a minute is enough
let cached: { at: number; data: Awaited<ReturnType<typeof adminSummary>> } | null = null;

export const GET = withApi({ auth: "required" }, async ({ viewer, req }) => {
  assertAdmin(viewer);
  // the admin console asks fresh (after acting on something); the account bar's badge takes the cached one
  const fresh = new URL(req.url).searchParams.get("fresh") === "1";
  if (!fresh && cached && Date.now() - cached.at < 60_000) return cached.data;
  const data = await adminSummary();
  cached = { at: Date.now(), data };
  return data;
});
