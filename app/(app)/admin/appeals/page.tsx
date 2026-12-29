"use client";

import { useAdmin } from "@/components/domain/admin/AdminShell";
import Link from "next/link";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { AdminService } from "@/app/services/AdminService";
import { AdminHeader } from "@/components/domain/admin/AdminParts";
import { AdminGate } from "@/components/domain/admin/AdminShell";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { useApi } from "@/lib/hooks/useApi";
import type { AdminAppealDTO } from "@/lib/types";

const KIND: Record<AdminAppealDTO["kind"], string> = { shop_closed: "Shop closed", takedown: "Product take-down", money_hold: "Money held", standing: "Community restricted or suspended" };

/** Admin → Appeals (Dec 2026): owners asking Klique to think again. Lift undoes the decision; Keep leaves it. */
function AppealsContent() {
  const toast = useToast();
  const [all, setAll] = useState(false);
  const { data, loading, error, reload, setData } = useApi(() => AdminService.appeals(all ? "all" : "open"), [all]);
  const [reply, setReply] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const { refresh: refreshCounts } = useAdmin();
  async function decide(a: AdminAppealDTO, lift: boolean) {
    setBusy(a.id);
    try {
      await AdminService.decideAppeal(a.id, lift, reply[a.id] ?? "");
      toast(lift ? "Lifted: the owner is told" : "Kept: the owner is told", "success");
      refreshCounts();
      setData((d) => (d ? { ...d, items: d.items.filter((x) => x.id !== a.id) } : d));
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(null);
  }
  return (
    <>
      <AdminHeader title="Appeals">Community owners asking Klique to think again about a closed shop, a product take-down or held money.</AdminHeader>
      <div className="mb-4 flex gap-1.5">
        {[false, true].map((v) => (
          <button key={String(v)} type="button" onClick={() => setAll(v)} className={cx("h-8 rounded-full px-3.5 text-[13px] font-semibold", all === v ? "bg-ink text-canvas" : "bg-raised")}>{v ? "All" : "Open"}</button>
        ))}
      </div>
      {loading ? <RowSkeleton /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.items.length ? <EmptyState icon="check" title="No appeals">Nothing waiting.</EmptyState> : (
        <ul className="space-y-3">
          {data.items.map((a) => (
            <li key={a.id} className="rounded-card border border-line bg-surface p-4">
              <p className="text-[12px] font-semibold text-ink-muted">{KIND[a.kind]} · <Link href={`/communities/${a.community.slug}`} className="underline">{a.community.name}</Link>{a.item ? ` · ${a.item.name}` : ""} · {new Date(a.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</p>
              <p className="mt-1 text-[13px] text-ink-muted">Klique&apos;s reason: {a.why || "—"}</p>
              <p className="mt-2 text-sm">&ldquo;{a.message}&rdquo;{a.by ? <span className="text-ink-muted"> — @{a.by.handle}</span> : null}</p>
              {a.status === "open" ? (
                <div className="mt-3 space-y-2">
                  <TextArea label="Reply (the owner gets it)" value={reply[a.id] ?? ""} onChange={(e) => setReply((r) => ({ ...r, [a.id]: e.target.value }))} maxLength={1000} />
                  <div className="flex gap-2">
                    <Button size="sm" variant="primary" loading={busy === a.id} onClick={() => void decide(a, true)}>Lift it</Button>
                    <Button size="sm" disabled={busy === a.id} onClick={() => void decide(a, false)}>Keep it</Button>
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-[13px] font-semibold">{a.status === "lifted" ? "Lifted" : "Kept"}{a.reply ? `: ${a.reply}` : ""}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function AdminAppealsPage() {
  return (
    <AdminGate>
      <AppealsContent />
    </AdminGate>
  );
}
