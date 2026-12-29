import { readQuery, withApi } from "@/server/http/api";
import { assertAdmin } from "@/server/services/admin.service";
import { adminPayouts, adminPayoutsCsv } from "@/server/services/money.service";
import { payoutListQuery } from "@/server/validators/schemas";

/** Payout requests (waiting first), with full bank details. `csv=1` downloads them for Excel instead. */
export const GET = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  const q = readQuery(req, payoutListQuery);
  if (q.csv) {
    const body = await adminPayoutsCsv(q.status);
    const today = new Date().toISOString().slice(0, 10);
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="klique-payouts-${q.status}-${today}.csv"`, "Cache-Control": "no-store" } });
  }
  return adminPayouts(q.status, q.cursor);
});
