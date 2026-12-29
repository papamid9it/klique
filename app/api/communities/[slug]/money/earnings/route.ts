import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { communityEarnings } from "@/server/services/money.service";

const cell = (v: unknown) => {
  let t = String(v ?? "");
  // a product or cause name starting with = + - @ would run as a formula in Excel or Sheets (Dec 2026): kept as text
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n']/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** What the community has earned, by where it came from (its owner only). `period`: month, last, 3m or all; `csv=1` downloads it. */
export const GET = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { period, csv } = readQuery(req, z.object({ period: z.enum(["month", "last", "3m", "all"]).default("month"), csv: z.string().optional() }));
  const d = await communityEarnings(viewer, params.slug, period);
  if (!csv) return d;
  // for accounting (Dec 2026): every source, then the totals, then the shop's orders (paid outside Klique)
  const rows = [
    ["Source", "Kind", "Payments", "People paid (NGN)", "Klique's cut (NGN)", "Community's share (NGN)", "This month (NGN)", "Last month (NGN)"],
    ...d.sources.map((s) => [s.name, s.kind, s.count, s.gross, s.fee, s.net, s.thisMonth, s.lastMonth]),
    [],
    ["Total", "", d.totals.count, d.totals.gross, d.totals.fee, d.totals.net, "", ""],
    ["Refunded (not counted)", "", "", "", "", d.totals.refunded, "", ""],
    [],
    ["Shop orders (paid outside Klique)", "", "Orders", "Value (NGN)"],
    ["Done", "", d.orders.done.count, d.orders.done.value],
    ["Still open", "", d.orders.open.count, d.orders.open.value],
    ["Cancelled (not counted)", "", d.orders.cancelled.count, d.orders.cancelled.value],
  ];
  const body = rows.map((r) => r.map(cell).join(",")).join("\n");
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${params.slug}-earnings-${period}-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" } });
});
