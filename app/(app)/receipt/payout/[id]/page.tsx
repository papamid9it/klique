"use client";

import { useParams } from "next/navigation";
import ApiClient from "@/app/ApiCore";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";
import type { Envelope } from "@/lib/types";

const api = new ApiClient();
type Receipt = {
  receiptNo: string;
  community: { name: string; slug: string };
  requestedAt: string;
  paidAt: string | null;
  reference: string;
  amount: number;
  usd: number | null;
  rate: number | null;
  parts: { name: string; count: number; gross: number; fee: number; net: number }[];
  kliqueCut: number;
  gross: number;
  refundsTakenBack: number;
  sentTo: { bankName: string; accountName: string; account: string };
};
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "—");

/** A payout's receipt (Dec 2026): to keep, print or save as a PDF (the browser's Print → Save as PDF). */
export default function PayoutReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const { data: r, loading, error, reload } = useApi(() => api.get<Envelope<Receipt>>(`/api/payouts/${id}/receipt`), [id]);
  if (loading && !r) return <Skeleton className="mx-auto mt-10 h-96 max-w-xl rounded-card" />;
  if (error || !r) return <div className="mx-auto max-w-xl p-6"><ErrorState message={error} onRetry={reload} /></div>;
  const line = (k: string, v: string, strong?: boolean) => (
    <div className="flex justify-between gap-4 py-1.5 text-[14px]"><span className="text-ink-muted">{k}</span><span className={strong ? "font-bold" : ""}>{v}</span></div>
  );
  return (
    <div className="mx-auto max-w-xl px-4 py-8 print:p-0">
      <div className="mb-4 flex justify-end gap-2 print:hidden">
        <Button size="sm" onClick={() => window.print()}><Icon name="download" size={14} /> Print or save as PDF</Button>
      </div>
      <article className="rounded-card border border-line bg-surface p-6 print:border-0">
        <p className="font-mono text-[11px] font-bold tracking-[0.08em] text-ink-muted uppercase">Klique · Payout receipt</p>
        <h1 className="mt-2 text-2xl font-bold">{naira(r.amount)}{r.usd ? <span className="ml-2 text-base font-semibold text-ink-muted">(${r.usd.toLocaleString("en-US")} USDT)</span> : null}</h1>
        <p className="text-[14px] text-ink-muted">Paid to {r.community.name}</p>
        <div className="mt-5 divide-y divide-line">
          <div className="pb-2">
            {line("Receipt", r.receiptNo)}
            {line("Transfer reference", r.reference || "—")}
            {line("Asked for", day(r.requestedAt))}
            {line("Paid", day(r.paidAt))}
          </div>
          <div className="py-2">
            <p className="py-1 text-[12px] font-bold uppercase tracking-wide text-ink-muted">What it was made of</p>
            {r.parts.map((p) => line(`${p.name} (${p.count})`, naira(p.gross)))}
            {line("Klique's cut", `− ${naira(r.kliqueCut)}`)}
            {r.refundsTakenBack ? line("Refunds taken back", `− ${naira(r.refundsTakenBack)}`) : null}
            {line("Paid out", naira(r.amount), true)}
          </div>
          <div className="pt-2">
            <p className="py-1 text-[12px] font-bold uppercase tracking-wide text-ink-muted">Sent to</p>
            {line(r.sentTo.bankName, `${r.sentTo.accountName} · ${r.sentTo.account}`)}
            {r.rate ? line("Rate", `₦${r.rate.toLocaleString("en-NG")} to $1`) : null}
          </div>
        </div>
      </article>
    </div>
  );
}
