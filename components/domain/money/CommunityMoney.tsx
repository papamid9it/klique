"use client";

import { OwnerRefund } from "./OwnerRefund";
import { payoutDayFor, payoutDayLabel } from "@/lib/hype";
import Link from "next/link";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { MoneyService } from "@/app/services/MoneyService";
import { Panel, StatCard } from "@/components/domain/admin/AdminParts";
import { EarningsPanel } from "./Earnings";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/domain/admin/AdminParts";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { relativeStamp } from "@/lib/format";
import { useApi, useNow } from "@/lib/hooks/useApi";
import type { CommunityMoneyDTO } from "@/lib/types";

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
const useMoney = (slug: string) => useApi(() => MoneyService.money(slug), [slug], { key: `money:${slug}` });

/** How far a goal is: a bar, what's raised and the goal. */
function GoalBar({ raised, goal, className }: { raised: number; goal: number; className?: string }) {
  const pct = Math.min(100, Math.round((raised / goal) * 100));
  return (
    <div className={className}>
      <div className="h-2 overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={raised} aria-label="Raised so far">
        <div className="h-full rounded-full bg-gradient-to-r from-[#e8b923] to-[#f7d774]" style={{ width: `${Math.max(2, pct)}%` }} />
      </div>
      <p className="mt-1 flex justify-between font-mono text-[12px] text-ink-muted">
        <span>
          <span className="font-semibold text-ink">{naira(raised)}</span> raised
        </span>
        <span>
          {pct}% of {naira(goal)}
        </span>
      </p>
    </div>
  );
}

/** The payout form: the saved account, or a new one (its name comes from the bank when payments are set up). */
function PayoutForm({ slug, data, onDone }: { slug: string; data: CommunityMoneyDTO; onDone: (d: CommunityMoneyDTO) => void }) {
  // paid to your own payout method (Settings → Payout method, Dec 2026): one for all the communities you own
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const usable = !!data.bank && (data.payoutTo !== "crypto" || data.bank.bankCode.startsWith("crypto:"));
  async function ask() {
    setBusy(true);
    try {
      const res = await MoneyService.requestPayout(slug, { useSaved: true });
      toast(`Payout of ${naira(data.available)} requested. We'll tell you when it's sent.`, "success");
      onDone(res.data);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }
  if (!usable || !data.bank) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-muted">Add where to be paid first.</p>
        <Button href="/settings#payout" variant="primary">Set up payout method</Button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-card border border-line bg-surface p-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-ink-muted">Paid to</p>
          <p className="truncate text-sm font-semibold">
            {data.bank.bankName} {data.bank.accountNumber}
          </p>
        </div>
        <Link href="/settings#payout" className="text-sm font-semibold hover:underline">Change</Link>
      </div>
      <Button variant="primary" loading={busy} disabled={data.available < data.minPayout} onClick={() => void ask()}>
        Ask for {naira(data.available)}
      </Button>
      <p className="text-xs text-ink-muted">{data.bank.bankCode?.startsWith("crypto:") ? "The network (gas) fee is taken from your payout." : "Bank transfer charges are taken from your payout."}</p>
      <p className="text-xs text-ink-muted">If you ask now, it&apos;s paid {payoutDayLabel(payoutDayFor(new Date()))}. Payouts go out between the 1st and 10th of the month after next.</p>
      {data.available < data.minPayout && <p className="text-xs text-ink-muted">The smallest payout is {naira(data.minPayout)}.</p>}
    </div>
  );
}

const STATUS: Record<string, { label: string; tone: "good" | "neutral" | "bad" }> = { requested: { label: "Waiting", tone: "neutral" }, paid: { label: "Paid", tone: "good" }, rejected: { label: "Turned down", tone: "bad" } };

/** Settings → Payouts: the balance, asking for it to be paid to a bank (the owner), and every payout so far. */
/** the parts of "Ready to pay out", by where the money came from */
const AVAILABLE_PARTS = [["donation", "Causes and donations"], ["shop", "Shop sales"], ["group", "Paid groups"]] as const;

export function PayoutsSettings({ slug }: { slug: string }) {
  const { data, loading, error, reload, setData } = useMoney(slug);
  const now = useNow();
  if (loading && !data) return <Skeleton className="h-64 w-full rounded-card" />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  const waiting = data.payouts.some((p) => p.status === "requested");
  return (
    <div className="space-y-5">
      {/* Klique holding it while a complaint is settled, and refunds coming off the next payout (Dec 2026) */}
      {data.held ? (
        <div className="rounded-[18px] border border-danger/30 bg-danger/5 p-3.5">
          <p className="text-[14px] font-bold">Klique is holding your money for now</p>
          <p className="mt-0.5 text-[13px] text-ink-muted">{data.held.reason} No payout until it&apos;s lifted. You can appeal from Shop settings.</p>
        </div>
      ) : null}
      {data.owedBack ? <p className="rounded-[14px] bg-raised px-3.5 py-2.5 text-[13px] text-ink-muted">{naira(data.owedBack)} of refunds Klique made after your last payout comes off your next one.</p> : null}
      {/* where it came from (Dec 2026): the owner's own figures */}
      {data.canRequestPayout ? <EarningsPanel slug={slug} /> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Ready to pay out" value={naira(data.available)} hint="After Klique's 10%" icon="coin" />
        <StatCard label="Requested" value={naira(data.requested)} hint="Waiting to be sent" icon="clock" />
        <StatCard label="Paid out" value={naira(data.paidOut)} hint="So far" icon="check" />
      </div>
      {data.availableBy && data.available > 0 && (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-card border border-line bg-surface p-4 text-[13px] sm:grid-cols-3">
          {AVAILABLE_PARTS.map(([k, label]) => (
            <li key={k} className="flex justify-between gap-2 sm:flex-col sm:justify-start">
              <span className="text-ink-muted">{label}</span>
              <span className="font-semibold">{naira(data.availableBy![k])}</span>
            </li>
          ))}
        </ul>
      )}
      {(data.paidGroups ?? []).length > 0 && (
        <Panel title="Paid groups">
          <ul className="divide-y divide-line">
            {data.paidGroups!.map((g) => (
              <li key={g.slug} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold">{g.name}</span>
                  <span className="block text-[12px] text-ink-muted">{g.price.toLocaleString("en-NG")} Hype to join · {g.sales.toLocaleString("en-NG")} paid</span>
                </span>
                <span className="font-mono text-[14px] font-semibold">{g.hype.toLocaleString("en-NG")} Hype</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel title="Ask for a payout">
        <div className="p-4">
          {!data.canRequestPayout ? (
            <p className="text-sm text-ink-muted">Only the community&apos;s owner can ask for a payout.</p>
          ) : data.payoutsPaused ? (
            <p className="text-sm text-ink-muted">Payouts are paused by Klique for now. What your community raised is kept, and you can ask once they&apos;re back.</p>
          ) : waiting ? (
            <p className="text-sm text-ink-muted">
              {(() => {
                const due = data.payouts.find((p) => p.status === "requested")?.dueOn;
                return due ? `Your payout is sent ${payoutDayLabel(due)}. You can ask again once it's been sent.` : "A payout is on its way. You can ask again once it's been sent.";
              })()}
            </p>
          ) : (
            <PayoutForm slug={slug} data={data} onDone={setData} />
          )}
        </div>
      </Panel>
      <Panel title="Payouts">
        {data.payouts.length === 0 ? (
          <p className="p-4 text-sm text-ink-muted">None yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.payouts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-mono text-[14px] font-semibold">{naira(p.amount)}</span>
                  <span className="block truncate text-[12px] text-ink-muted">
                    {p.bank.bankName} {p.bank.accountNumber} · {now ? relativeStamp(p.createdAt, now) : ""}
                    {p.reference && ` · ref ${p.reference}`}
                  </span>
                  {p.status === "rejected" && p.note && <span className="block text-[12px] text-danger">{p.note}</span>}
                </span>
                {/* a paid one's receipt, to keep or save as a PDF (Dec 2026) */}
                {p.status === "paid" ? <a href={`/receipt/payout/${p.id}`} className="text-[13px] font-semibold underline">Receipt</a> : null}
                <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="text-xs text-ink-muted">
        Klique keeps {data.fees.donationPercent}%.{" "}
        <Link href="/terms/payments" className="font-semibold text-ink underline">
          Payment terms
        </Link>
      </p>
    </div>
  );
}

/** On the dashboard: what's come in, the balance, and the latest payments. */
export function MoneySummary({ slug }: { slug: string }) {
  const { data, loading, reload } = useMoney(slug);
  const now = useNow();
  if (loading && !data) return <Skeleton className="h-40 w-full rounded-card" />;
  // the money is the owner's to see (admins get no figures: paidGroups only comes with them)
  if (!data || !data.paidGroups) return null;
  return (
    <Panel
      title="Money"
      action={
        <Link href={`/communities/${slug}?settings=payouts`} className="text-[13px] font-semibold text-accent-text hover:underline">
          Payouts
        </Link>
      }
    >
      <div className="grid gap-3 p-4 sm:grid-cols-3">
        <StatCard label="Ready to pay out" value={naira(data.available)} hint={data.requested ? `${naira(data.requested)} requested` : "After Klique's fee"} icon="coin" />
        <StatCard label="Causes" value={naira(data.totals.donations)} hint={`${data.buttons.filter((b) => b.active).length} running`} icon="heart" />
        <StatCard label="Last 30 days" value={naira(data.totals.last30)} hint="All kinds" icon="ticket" />
      </div>
      {data.buttons.some((b) => b.goal && b.active) && (
        <div className="space-y-3 border-t border-line px-4 py-3">
          {data.buttons
            .filter((b) => b.goal && b.active)
            .map((b) => (
              <div key={b.id}>
                <p className="text-[13px] font-semibold">{b.title}</p>
                <GoalBar raised={b.raised} goal={b.goal!} className="mt-1" />
              </div>
            ))}
        </div>
      )}
      {data.recent.length > 0 ? (
        <ul className="divide-y divide-line border-t border-line">
          {data.recent.slice(0, 8).map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
              <Avatar name={p.user.displayName} src={p.user.avatarUrl} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]">
                  <span className="font-semibold">{p.user.displayName}</span> <span className="text-ink-muted">{p.kind === "donation" ? "gave to" : "paid for"}</span> {p.forTitle}
                </span>
                <span className="block font-mono text-[12px] text-ink-muted">{now ? relativeStamp(p.createdAt, now) : ""}</span>
              </span>
              <span className="font-mono text-[13px] font-semibold">{p.status === "refunded" ? <s className="text-ink-muted">{naira(p.amount)}</s> : naira(p.net)}</span>
              {p.refund ? <OwnerRefund slug={slug} paymentId={p.id} refund={p.refund} buyer={p.user.displayName} what={p.forTitle} group={p.kind === "group"} onDone={() => void reload()} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-line p-4 text-sm text-ink-muted">
          Nothing yet.{" "}
          <Link href={`/communities/${slug}?settings=donations`} className="font-semibold text-accent-text hover:underline">
            Start a cause
          </Link>{" "}
          that members can give Hype to.
        </p>
      )}
    </Panel>
  );
}
