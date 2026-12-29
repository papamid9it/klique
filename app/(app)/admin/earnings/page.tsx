"use client";

import Link from "next/link";
import { useState } from "react";
import { AdminService } from "@/app/services/AdminService";
import { AdminHeader, AuditRow, groupAudit, Panel, Segmented, StatCard, Trend } from "@/components/domain/admin/AdminParts";
import { AdminGate } from "@/components/domain/admin/AdminShell";
import { TrendChart } from "@/components/domain/admin/TrendChart";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { pluralize } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import { EVENT_FINDER_ON } from "@/lib/constants";

/** whole naira (formatNaira says "Free" for 0, which reads wrong for money earned) */
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

type Series = "signups" | "posts" | "messages";
const SERIES: { id: Series; label: string; unit: string }[] = [
  { id: "signups", label: "Sign-ups", unit: "sign-ups" },
  { id: "posts", label: "Posts", unit: "posts" },
  { id: "messages", label: "Messages", unit: "messages" },
];
const RANGES = [
  { id: "7", label: "7d" },
  { id: "30", label: "30d" },
  { id: "90", label: "90d" },
];

/** Admin → Money → Earnings (Dec 2026): the numbers, the chart, home styles and recent admin activity that used to lead
 * the console's first page (Home leads with the to-do list now). */
function AdminEarningsPageContent() {
  const [days, setDays] = useState("30");
  const [series, setSeries] = useState<Series>("signups");
  const { data: o, loading, error, reload } = useApi(() => AdminService.overview(Number(days)), [days], { keepPrevious: true });

  if (!o) {
    return (
      <>
        <AdminHeader title="Earnings">How Klique is doing: people, communities, events and money, and what admins did lately.</AdminHeader>
        {loading ? (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-[76px] rounded-card" />
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-[118px] rounded-card" />
              ))}
            </div>
            <Skeleton className="h-80 rounded-card" />
          </div>
        ) : (
          <ErrorState message={error} onRetry={reload} />
        )}
      </>
    );
  }

  const s = SERIES.find((x) => x.id === series)!;
  const points = o.series.map((d) => ({ day: d.day, value: d[series] }));
  const periodTotal = points.reduce((n, d) => n + d.value, 0);
  const r = o.revenue;
  const recent = groupAudit(o.recent).slice(0, 8);

  return (
    <>
      <AdminHeader title="Earnings" actions={<Button size="sm" onClick={() => void reload()}>Refresh</Button>}>
        How Klique is doing: people, communities, events and money, and what admins did lately. (What needs you is on Home.)
      </AdminHeader>

      <div className="space-y-8">
        <section aria-labelledby="numbers">
          <h2 id="numbers" className="eyebrow mb-3">
            At a glance
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
            <StatCard icon="users" label="People" value={o.people.total} href="/admin/people" hint={<>{o.people.new7d} joined this week · <Trend now={o.people.new7d} before={o.people.newPrev7d} unit="" /></>} />
            <StatCard icon="message" label="Active this week" value={o.people.active7d} hint={<Trend now={o.people.active7d} before={o.people.activePrev7d} />} />
            <StatCard icon="hash" label="Communities" value={o.communities.total} href="/admin/communities" hint={`${o.communities.new7d} new this week · ${o.communities.large} with ${o.hostMinMembers}+ members`} />
            <StatCard icon="calendar" label="Upcoming events" value={o.events.upcoming} href="/admin/events" hint={`${o.events.thisWeek} in the next 7 days · ${o.events.created7d} posted this week`} />
            {/* two wide where the row would otherwise leave it on its own */}
            <StatCard
              className="sm:col-span-2 2xl:col-span-1"
              icon="coin"
              label="Revenue this month"
              value={naira(r.total)}
              hint={
                <>
                  <span className="block">
                    Hype {naira(r.hype)} · Ads {naira(r.ads)} · Fees {naira(r.fees)}
                  </span>
                  <Trend now={r.total} before={r.prevTotal} unit="vs this point last month" />
                </>
              }
            />
          </div>
          <div className="mt-3 rounded-card border border-line bg-surface p-4">
            <p className="text-sm font-semibold">Home style · last 30 days</p>
            <p className="mt-1 text-sm text-ink-muted">
              Casual {o.homeStyles.casual} · Communities {o.homeStyles.communities}
              {o.homeStyles.casual + o.homeStyles.communities ? ` (${Math.round((o.homeStyles.communities / (o.homeStyles.casual + o.homeStyles.communities)) * 100)}% Communities)` : ""}
            </p>
            <p className="mt-1 text-xs text-ink-muted">{o.homeStyles.byPlatform.map((p) => `${p.platform[0].toUpperCase()}${p.platform.slice(1)}: ${p.casual} Casual, ${p.communities} Communities`).join(" · ")}</p>
          </div>
          <p className="mt-3 text-xs text-ink-muted">
            <Link href="/admin/people?filter=suspended" className="hover:text-ink hover:underline">
              {pluralize(o.people.suspended, "suspended account")}
            </Link>{" "}
            ·{" "}
            <Link href="/admin/people?filter=unverified" className="hover:text-ink hover:underline">
              {pluralize(o.people.unverified, "unverified email")}
            </Link>{" "}
            {EVENT_FINDER_ON ? <> · {pluralize(o.events.imported, "imported event")}</> : null}
          </p>
        </section>

        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <Panel
            title="Activity"
            action={<span className="font-mono text-xs text-ink-muted">{`${periodTotal.toLocaleString()} ${s.unit} · ${o.days} days`}</span>}
          >
            <div className={cx("space-y-5 p-4 transition-opacity", loading && "opacity-60")}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Segmented label="What to chart" value={series} onChange={setSeries} options={SERIES} />
                <Segmented label="Period" value={days} onChange={setDays} options={RANGES} />
              </div>
              <TrendChart data={points} unit={s.unit} />
            </div>
          </Panel>
          <Panel
            title="Recent admin activity"
            action={
              <Button size="sm" variant="ghost" href="/admin/audit">
                View all <Icon name="chevron-right" size={13} />
              </Button>
            }
          >
            {recent.length ? (
              <ul className="divide-y divide-line">
                {recent.map(({ e, count }) => (
                  <AuditRow key={e.id} e={e} count={count} compact />
                ))}
              </ul>
            ) : (
              <p className="px-4 py-8 text-center text-sm text-ink-muted">Nothing yet. Everything admins do shows up here.</p>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

export default function AdminEarningsPage() {
  return (
    <AdminGate>
      <AdminEarningsPageContent />
    </AdminGate>
  );
}
