"use client";

import Link from "next/link";
import { AdminService } from "@/app/services/AdminService";
import { AdminHeader } from "@/components/domain/admin/AdminParts";
import { AdminGate, useAdmin } from "@/components/domain/admin/AdminShell";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/components/ui/cx";
import { EVENT_FINDER_ON } from "@/lib/constants";
import { useApi } from "@/lib/hooks/useApi";
import type { AdminSummaryDTO } from "@/lib/types";

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

/** "40 min", "5 h", "3 days": how long the oldest has waited */
function waited(iso: string | null): { text: string; late: boolean } | null {
  if (!iso) return null;
  const min = Math.max(1, Math.round((Date.now() - +new Date(iso)) / 60_000));
  if (min < 60) return { text: `${min} min`, late: min >= 30 };
  const h = Math.round(min / 60);
  if (h < 24) return { text: `${h} h`, late: h >= 6 };
  const d = Math.round(h / 24);
  return { text: `${d} ${d === 1 ? "day" : "days"}`, late: true };
}

type Todo = { key: string; n: number; title: string; what: string; href: string; oldest: string | null; urgent?: boolean; action: string };

/** Everything waiting on an admin, most urgent first: child safety, then urgent reports, then the rest oldest first. */
function todos(s: AdminSummaryDTO): Todo[] {
  const list: Todo[] = [];
  if (s.safety) list.push({ key: "safety", n: s.safety, title: s.safety === 1 ? "Child safety feedback" : "Child safety feedback", what: "Act on this first.", href: "/admin/feedback", oldest: s.oldest.feedback, urgent: true, action: "Open" });
  if (s.reports.open) list.push({ key: "reports", n: s.reports.open, title: "Reports", what: s.urgentReports ? `${s.urgentReports} urgent and already hidden · ${s.reports.open - s.urgentReports} others` : "Things people flagged, oldest first", href: "/admin/reports", oldest: s.oldest.reports, urgent: s.urgentReports > 0, action: "Review" });
  if (s.pendingPayouts) list.push({ key: "payouts", n: s.pendingPayouts, title: "Payouts to send", what: `${naira(s.payoutsWaiting)} in all`, href: "/admin/payouts", oldest: s.oldest.payouts, action: "Review" });
  if (s.pendingAds) list.push({ key: "ads", n: s.pendingAds, title: "Ad requests", what: "Waiting for your yes", href: "/admin/ads?view=requests", oldest: s.oldest.ads, action: "Review" });
  if (s.pendingVerification) list.push({ key: "verify", n: s.pendingVerification, title: "Communities asking for Verified", what: "Check them and say yes or no", href: "/admin/communities?view=verification", oldest: s.oldest.verification, action: "Review" });
  if (s.appeals) list.push({ key: "appeals", n: s.appeals, title: s.appeals === 1 ? "Appeal" : "Appeals", what: "Owners asking you to think again", href: "/admin/appeals", oldest: s.oldest.appeals, action: "Review" });
  if (s.feedback) list.push({ key: "feedback", n: s.feedback, title: "Feedback", what: "From Help & feedback", href: "/admin/feedback", oldest: s.oldest.feedback, action: "Read" });
  if (EVENT_FINDER_ON && s.pendingDrafts) list.push({ key: "drafts", n: s.pendingDrafts, title: "Events found", what: "From the event finder", href: "/admin/inbox", oldest: null, action: "Review" });
  return list;
}

/**
 * Admin → Home (Dec 2026 redesign): what needs you, most urgent first, each with how many and how long the oldest has
 * waited; then this week's few numbers. The chart, home styles and admin activity are in Money → Earnings and History.
 */
function AdminHomeContent() {
  const { summary: s } = useAdmin();
  const { data: o } = useApi(() => AdminService.overview(7), [], { key: "admin-overview-7" });
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Lagos" });
  const list = s ? todos(s) : [];
  const total = list.reduce((n, t) => n + t.n, 0);
  const urgent = list.filter((t) => t.urgent).reduce((n, t) => n + (t.key === "reports" ? s!.urgentReports : t.n), 0);
  return (
    <>
      <AdminHeader title={!s ? "Home" : total ? `${total} ${total === 1 ? "thing needs" : "things need"} you` : "You're all caught up"}>
        {today}
        {s && total ? ` · ${urgent ? `${urgent} urgent. ` : ""}${s.pendingPayouts ? `Payouts waiting add up to ${naira(s.payoutsWaiting)}.` : ""}` : ""}
      </AdminHeader>
      <div className="space-y-8">
        {!s ? (
          <Skeleton className="h-64 rounded-card" />
        ) : list.length ? (
          <ul className="overflow-hidden rounded-card border border-line bg-surface">
            {list.map((t) => {
              const age = waited(t.oldest);
              return (
                <li key={t.key} className={cx("border-b border-line last:border-b-0", t.urgent && "bg-danger/[0.06]")}>
                  <Link href={t.href} className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-4 px-4 py-3.5 hover:bg-raised/40 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto_auto]">
                    <span className={cx("text-right font-mono text-[22px] leading-none font-bold tabular-nums", t.urgent && "text-danger")}>{t.n}</span>
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold">{t.title}</span>
                      <span className="block truncate text-[13px] text-ink-muted">{t.what}</span>
                    </span>
                    <span className={cx("hidden text-[12px] whitespace-nowrap sm:block", age?.late ? "font-semibold text-ink" : "text-ink-muted")}>{age ? (t.n > 1 ? `Oldest ${age.text}` : `${age.text} ago`) : ""}</span>
                    <span className={cx("rounded-full border px-3 py-1 text-[13px] font-semibold whitespace-nowrap", t.urgent ? "border-accent bg-accent text-accent-ink" : "border-line")}>{t.action}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="flex items-center gap-3 rounded-card border border-line bg-surface px-4 py-3.5 text-sm">
            <span className="inline-flex size-8 items-center justify-center rounded-full bg-raised text-success">
              <Icon name="check" size={15} />
            </span>
            Nothing is waiting on you.
          </p>
        )}

        <section aria-labelledby="week">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 id="week" className="eyebrow">This week</h2>
            <Link href="/admin/earnings" className="text-[13px] font-semibold text-ink-muted hover:text-ink">More in Earnings</Link>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {o ? (
              <>
                <Stat label="New people" value={o.people.new7d.toLocaleString("en-NG")} now={o.people.new7d} before={o.people.newPrev7d} />
                <Stat label="Active people" value={o.people.active7d.toLocaleString("en-NG")} now={o.people.active7d} before={o.people.activePrev7d} />
                <Stat label="New communities" value={o.communities.new7d.toLocaleString("en-NG")} />
                <Stat label="Earned this month" value={naira(o.revenue.total)} now={o.revenue.total} before={o.revenue.prevTotal} />
              </>
            ) : (
              Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[84px] rounded-card" />)
            )}
          </div>
        </section>
      </div>
    </>
  );
}

function Stat({ label, value, now, before }: { label: string; value: string; now?: number; before?: number }) {
  const pct = now !== undefined && before ? Math.round(((now - before) / before) * 100) : null;
  return (
    <div className="rounded-card border border-line bg-surface px-4 py-3">
      <span className="text-[13px] text-ink-muted">{label}</span>
      <b className="block font-mono text-[24px] leading-tight font-bold tabular-nums">{value}</b>
      {pct !== null ? <span className={cx("text-[12px] font-semibold", pct >= 0 ? "text-success" : "text-danger")}>{pct >= 0 ? "↑" : "↓"} {Math.abs(pct)}% on last week</span> : null}
    </div>
  );
}

export default function AdminHomePage() {
  return (
    <AdminGate>
      <AdminHomeContent />
    </AdminGate>
  );
}
