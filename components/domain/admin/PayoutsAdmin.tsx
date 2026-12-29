"use client";

import Link from "next/link";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { MoneyService } from "@/app/services/MoneyService";
import { Badge, Panel } from "@/components/domain/admin/AdminParts";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { TextField } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";
import type { MoneyConfig } from "@/lib/money";
import type { PayoutDTO } from "@/lib/types";

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

/** One payout request: who, how much, where to send it; then Mark paid (with the transfer reference) or Turn down. */
function PayoutRow({ p, onDone }: { p: PayoutDTO; onDone: (p: PayoutDTO) => void }) {
  const toast = useToast();
  const [mode, setMode] = useState<"paid" | "rejected" | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function decide() {
    if (!mode) return;
    setBusy(true);
    try {
      const res = await MoneyService.decidePayout(p.id, mode, mode === "paid" ? { reference: text } : { note: text });
      toast(mode === "paid" ? "Marked paid. The owner has been told." : "Turned down. The money is back in their balance.", "success");
      onDone(res.data);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="space-y-3 px-4 py-4">
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          {/* outside Nigeria: the dollars (USDT) to send, locked at Google Play's rate when asked */}
          {p.usd ? (
            <p className="font-mono text-lg font-semibold">
              ${p.usd.toFixed(2)} USDT <span className="text-[13px] font-normal text-ink-muted">· {naira(p.amount)} at ₦{p.rate?.toLocaleString("en-NG")} = $1</span>
            </p>
          ) : (
            <p className="font-mono text-lg font-semibold">{naira(p.amount)}</p>
          )}
          <p className="text-[13px] text-ink-muted">
            <Link href={`/communities/${p.community?.slug}`} className="font-semibold text-ink hover:underline">
              {p.community?.name}
            </Link>
            {/* pay it on its day, once the app stores have paid Klique (Dec 2026) */}
            {p.dueOn ? <span className="font-semibold text-ink"> · due by {day(p.dueOn)}</span> : null}{" "}
            · asked by @{p.requestedBy?.handle} · {day(p.createdAt)} · <span className="font-mono">receipt KLQ-{p.id.slice(-8).toUpperCase()}</span>
          </p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-control border border-line bg-raised/40 px-3 py-2 text-[13px]">
          {p.bank.bankCode.startsWith("crypto:") ? (
            <>
              <dt className="text-ink-muted">Network</dt>
              <dd className="font-semibold">{p.bank.bankName}</dd>
              <dt className="text-ink-muted">Wallet</dt>
              <dd className="font-mono font-semibold break-all select-all">{p.bank.accountNumber}</dd>
            </>
          ) : (
            <>
              <dt className="text-ink-muted">Bank</dt>
              <dd className="font-semibold">{p.bank.bankName}</dd>
              <dt className="text-ink-muted">Account</dt>
              <dd className="font-mono font-semibold select-all">{p.bank.accountNumber}</dd>
              <dt className="text-ink-muted">Name</dt>
              <dd className="font-semibold">
                {p.bank.accountName}
                {p.bank.nameChecked === false && <span className="ml-2 rounded-full bg-danger/10 px-2 py-0.5 text-[11px] font-semibold text-danger">Name not checked</span>}
              </dd>
            </>
          )}
        </dl>
      </div>
      {p.status === "requested" ? (
        mode ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <TextField label={mode === "paid" ? (p.bank.bankCode.startsWith("crypto:") ? "Transaction hash" : "Transfer reference") : "Why (the owner sees this)"} value={text} onChange={(e) => setText(e.target.value)} maxLength={mode === "paid" ? 120 : 300} autoFocus />
            </div>
            <Button variant={mode === "paid" ? "primary" : "danger"} loading={busy} disabled={!text.trim()} onClick={() => void decide()} className="mb-0.5">
              {mode === "paid" ? "Mark paid" : "Turn down"}
            </Button>
            <Button onClick={() => (setMode(null), setText(""))} className="mb-0.5">
              Cancel
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {/* one plain question, the usual answer first (Dec 2026 redesign) */}
            <span className="w-full text-sm font-semibold">Have you sent this to their {p.bank.bankCode.startsWith("crypto:") ? "wallet" : "bank"}?</span>
            <Button variant="primary" size="sm" onClick={() => setMode("paid")}>
              I&apos;ve sent it
            </Button>
            <Button size="sm" onClick={() => setMode("rejected")}>
              Turn down
            </Button>
          </div>
        )
      ) : (
        <p className="flex items-center gap-2 text-[13px] text-ink-muted">
          <Badge tone={p.status === "paid" ? "good" : "bad"}>{p.status === "paid" ? "Paid" : "Turned down"}</Badge>
          {p.decidedAt && day(p.decidedAt)}
          {p.reference && <span className="font-mono">ref {p.reference}</span>}
          {p.status === "paid" ? <a href={`/receipt/payout/${p.id}`} className="font-semibold underline">Receipt</a> : null}
          {p.note && <span>· {p.note}</span>}
        </p>
      )}
    </li>
  );
}

/** Payout requests by status. Waiting ones come oldest first. */
export function PayoutsList({ status }: { status: "requested" | "paid" | "rejected" }) {
  const { data, loading, error, reload, setData } = useApi(() => MoneyService.adminPayouts(status), [status], { key: `admin-payouts:${status}` });
  // older ones, 50 at a time (Dec 2026: no admin list loads whole)
  const [ended, setEnded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMore = async () => {
    const last = data?.[data.length - 1];
    if (!last?.createdAt || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = (await MoneyService.adminPayouts(status, last.createdAt)).data;
      setData((list) => [...(list ?? []), ...r.filter((x) => !(list ?? []).some((y) => y.id === x.id))]);
      if (r.length < 50) setEnded(true);
    } catch {
      // no signal: try again with the button
    }
    setLoadingMore(false);
  };
  const canMore = !!data && data.length >= 50 && !ended;
  if (loading && !data) return <Skeleton className="h-64 w-full rounded-card" />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data.length)
    return (
      <EmptyState icon="coin" title={status === "requested" ? "Nothing waiting" : "None yet"}>
        {status === "requested" ? "When a community owner asks for their balance, it shows here with the bank details." : "Payouts show here once they're decided."}
      </EmptyState>
    );
  return (
    <div className="space-y-3">
      {/* the list being looked at, as a file Excel opens (bank details kept exactly as typed) */}
      <div className="flex justify-end">
        <Button size="sm" href={`/api/admin/payouts?status=${status}&csv=1`}>
          <Icon name="download" size={14} /> Download for Excel
        </Button>
      </div>
    <Panel>
      <ul className="divide-y divide-line">
        {data.map((p) => (
          <PayoutRow key={p.id} p={p} onDone={(next) => setData((list) => (status === "requested" ? (list ?? []).filter((x) => x.id !== next.id) : (list ?? []).map((x) => (x.id === next.id ? next : x))))} />
        ))}
      </ul>
    </Panel>
      {canMore ? (
        <div className="flex justify-center">
          <Button size="sm" loading={loadingMore} onClick={() => void loadMore()}>
            See more
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Klique's fees and the smallest payout. */
export function FeesSettings() {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => MoneyService.config(), [], { key: "admin-money-config" });
  const [draft, setDraft] = useState<MoneyConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const c = draft ?? data;
  if (loading && !c) return <Skeleton className="h-48 w-full rounded-card" />;
  if (error || !c) return <ErrorState message={error} onRetry={reload} />;
  const n = (v: string) => Number(v) || 0;

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      setData((await MoneyService.setConfig(draft)).data);
      setDraft(null);
      toast("Saved. Payments already made keep the fee they had.", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Fees">
      <div className="space-y-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Donations (%)" type="number" min={0} max={50} step={0.5} value={String(c.donationFeePercent)} onChange={(e) => setDraft({ ...c, donationFeePercent: n(e.target.value) })} />
          <TextField label="Smallest payout, all community money (₦)" type="number" min={100} value={String(c.minPayout)} onChange={(e) => setDraft({ ...c, minPayout: n(e.target.value) })} />
        </div>
        <p className="text-sm text-ink-muted">Klique&apos;s share of each payment. It&apos;s fixed when someone pays, so changing it never touches money already paid.</p>
        {/* causes: what communities raise Hype for (they replaced donations) */}
        <div className="border-t border-line pt-4">
          <p className="mb-3 text-sm font-semibold">Causes</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <TextField label="Klique's share (%)" type="number" min={0} max={90} step={0.5} value={String(c.causeFeePercent)} onChange={(e) => setDraft({ ...c, causeFeePercent: n(e.target.value) })} />
            <TextField label="1 Hype is worth (₦)" type="number" min={0.01} step={0.01} value={String(c.causeNairaPerHype)} onChange={(e) => setDraft({ ...c, causeNairaPerHype: n(e.target.value) })} hint="To the community, before Klique's share" />
            <TextField label="Open at members" type="number" min={0} value={String(c.causeMinMembers)} onChange={(e) => setDraft({ ...c, causeMinMembers: n(e.target.value) })} />
            <TextField label="Community at least (days old)" type="number" min={0} value={String(c.causeMinDays)} onChange={(e) => setDraft({ ...c, causeMinDays: n(e.target.value) })} />
          </div>
          <p className="mt-2 text-sm text-ink-muted">
            A gift of 100 Hype gives the community ₦{Math.floor(100 * c.causeNairaPerHype * (1 - c.causeFeePercent / 100)).toLocaleString("en-NG")} after Klique&apos;s share. Both are fixed when it&apos;s given. Communities make causes once they have this many members and are this old.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => void save()} loading={busy} disabled={!draft}>
            Save
          </Button>
          {draft && <Button variant="ghost" onClick={() => setDraft(null)}>Undo</Button>}
        </div>
      </div>
    </Panel>
  );
}
