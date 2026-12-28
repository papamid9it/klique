import { readQuery, withApi } from "@/server/http/api";
import { assertAdmin } from "@/server/services/admin.service";
import { adminHypeCsv, adminHypeReport } from "@/server/services/hype.service";
import { hypeReportQuery } from "@/server/validators/schemas";

/** Hype bought (`?from=&to=` dates, `group=day|month`); `csv=purchases` downloads a CSV instead. */
export const GET = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  const q = readQuery(req, hypeReportQuery);
  if (q.csv) {
    const body = await adminHypeCsv(q);
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="klique-hype-purchases-${q.from ?? "all"}-${q.to ?? "now"}.csv"`, "Cache-Control": "no-store" } });
  }
  return adminHypeReport(q);
});
