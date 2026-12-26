"use client";

import { useState } from "react";
import ApiClient from "@/app/ApiCore";
import { Panel, StatCard } from "@/components/domain/admin/AdminParts";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { useApi } from "@/lib/hooks/useApi";
import type { CommunityEarningsDTO, EarningsPeriod, EarningsSourceDTO, Envelope } from "@/lib/types";

const api = new ApiClient();
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const PERIODS: { id: EarningsPeriod; label: string }[] = [
  { id: "month", label: "This month" },
  { id: "last", label: "Last month" },
  { id: "3m", label: "3 months" },
  { id: "all", label: "All time" },
];
const KIND: Record<EarningsSourceDTO["kind"], string> = { shop: "Shop", group: "Paid group", cause: "Cause", other: "Other" };
const monthName = (key: string) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short" });

/**
 * Where the community's money came from (Dec 2026), on its Money page, for its owner only: the period's totals with
 * Klique's cut, the share from the shop, paid groups and causes, the last 6 months, and every product, group and
 * cause, best first, with this month against last. Read from its payments.
 */
export function EarningsPanel({ slug }: { slug: string }) {
  const [period, setPeriod] = useState<EarningsPeriod>("month");
  const q = useApi(() => api.get<Envelope<CommunityEarningsDTO>>(`/api/communities/${slug}/money/earnings`, { period }), [slug, period], { key: `earnings:${slug}:${period}`, keepPrevious: true });
  const d = q.data;
  const top = d ? Math.max(1, ...d.months.map((m) => m.net)) : 1;
  return (
    <Panel title="Earnings">
      <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3" role="radiogroup" aria-label="Period">
        {PERIODS.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={period === p.id} onClick={() => setPeriod(p.id)} className={cx("h-8 rounded-full px-3 text-[13px] font-semibold transition", period === p.id ? "bg-ink text-canvas" : "bg-raised text-ink hover:bg-line")}>
            {p.label}
          </button>
        ))}
        {/* for accounting (Dec 2026) */}
        <a href={`/api/communities/${slug}/money/earnings?period=${period}&csv=1`} className="ml-auto inline-flex h-8 items-center rounded-full border border-line px-3 text-[13px] font-semibold hover:bg-raised">Download CSV</a>
      </div>
      {q.loading && !d ? (
        <Skeleton className="m-4 h-48" />
      ) : q.error && !d ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : d ? (
        <div className="space-y-5 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="The community's share" value={naira(d.totals.net)} hint={`${d.totals.count} ${d.totals.count === 1 ? "payment" : "payments"}`} icon="coin" />
            <StatCard label="People paid" value={naira(d.totals.gross)} hint={`Klique's cut ${naira(d.totals.fee)}`} icon="ticket" />
            <StatCard label="Refunded" value={naira(d.totals.refunded)} hint="Not counted in the share" icon="arrow-left" />
          </div>
          {/* the share by source */}
          <div className="space-y-2">
            {(["shop", "group", "cause", "other"] as const).filter((k) => d.bySource[k] > 0 || k !== "other").map((k) => {
              const pct = d.totals.net ? Math.round((d.bySource[k] / d.totals.net) * 100) : 0;
              return (
                <div key={k} className="flex items-center gap-3 text-[13px]">
                  <span className="w-24 shrink-0 font-semibold">{k === "group" ? "Paid groups" : k === "cause" ? "Causes" : KIND[k]}</span>
                  <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-raised"><span className="block h-full rounded-full bg-ink" style={{ width: `${pct}%` }} /></span>
                  <span className="w-28 shrink-0 text-right font-mono">{naira(d.bySource[k])} · {pct}%</span>
                </div>
              );
            })}
          </div>
          {/* the last 6 months */}
          <div>
            <p className="mb-2 text-[12px] font-extrabold tracking-[0.08em] text-ink-muted uppercase">Last 6 months</p>
            <div className="flex h-28 items-end gap-2" aria-label="The community's share by month">
              {d.months.map((m) => (
                <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${monthName(m.month)}: ${naira(m.net)}`}>
                  <span className="w-full rounded-t-[6px] bg-ink" style={{ height: `${Math.max(2, (m.net / top) * 100)}%`, opacity: m.net ? 1 : 0.15 }} />
                  <span className="text-[11px] text-ink-muted">{monthName(m.month)}</span>
                </div>
              ))}
            </div>
          </div>
          {/* every source, best first */}
          {d.sources.length ? (
            <div>
              <p className="mb-1 text-[12px] font-extrabold tracking-[0.08em] text-ink-muted uppercase">What earned</p>
              <ul className="divide-y divide-line">
                {d.sources.map((s) => {
                  const up = s.thisMonth - s.lastMonth;
                  return (
                    <li key={`${s.kind}:${s.id ?? s.name}`} className="flex items-center gap-3 py-2.5 text-[14px]">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{s.name}</span>
                        <span className="block text-[12px] text-ink-muted">{KIND[s.kind]} · {s.count} {s.count === 1 ? "payment" : "payments"} · paid {naira(s.gross)}, Klique&apos;s cut {naira(s.fee)}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-mono font-semibold">{naira(s.net)}</span>
                        <span className={cx("block text-[12px]", up > 0 ? "text-[#1f8f4e]" : up < 0 ? "text-danger" : "text-ink-muted")}>{up === 0 ? "same as last month" : `${up > 0 ? "▲" : "▼"} ${naira(Math.abs(up))} vs last month`}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <p className="text-[14px] text-ink-muted">Nothing earned in this period yet.</p>
          )}
          <div className="grid gap-3 border-t border-line pt-4 text-[13px] sm:grid-cols-3">
            <p><span className="block text-ink-muted">Paid out to you</span><span className="font-mono text-[15px] font-semibold">{naira(d.money.paidOut)}</span></p>
            <p><span className="block text-ink-muted">Asked for, waiting</span><span className="font-mono text-[15px] font-semibold">{naira(d.money.requested)}</span></p>
            <p><span className="block text-ink-muted">Still to come</span><span className="font-mono text-[15px] font-semibold">{naira(d.money.available)}</span></p>
          </div>
          {/* the shop's orders: agreed and paid outside Klique, so apart from the money above */}
          {d.orders.done.count || d.orders.open.count || d.orders.cancelled.count ? (
            <div className="space-y-2 border-t border-line pt-4">
              <p className="text-[12px] font-extrabold tracking-[0.08em] text-ink-muted uppercase">Shop orders (paid outside Klique)</p>
              <div className="grid gap-3 text-[13px] sm:grid-cols-3">
                <p><span className="block text-ink-muted">Done</span><span className="font-mono text-[15px] font-semibold">{naira(d.orders.done.value)}</span><span className="block text-ink-muted">{d.orders.done.count} {d.orders.done.count === 1 ? "order" : "orders"}</span></p>
                <p><span className="block text-ink-muted">Still open</span><span className="font-mono text-[15px] font-semibold">{naira(d.orders.open.value)}</span><span className="block text-ink-muted">{d.orders.open.count} {d.orders.open.count === 1 ? "order" : "orders"}</span></p>
                <p><span className="block text-ink-muted">Cancelled</span><span className="font-mono text-[15px] font-semibold">{d.orders.cancelled.count}</span><span className="block text-ink-muted">not counted</span></p>
              </div>
              <p className="text-[12px] text-ink-muted">What you agreed with buyers. The money went straight to you, so Klique takes no cut and it isn&apos;t in your payouts.</p>
            </div>
          ) : null}
          {d.unlinked ? <p className="text-[12px] text-ink-muted">{d.unlinked} older group {d.unlinked === 1 ? "payment is" : "payments are"} counted in the totals but couldn&apos;t be matched to a group (it was renamed or removed).</p> : null}
        </div>
      ) : null}
    </Panel>
  );
}
