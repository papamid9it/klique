"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { MoneyService } from "@/app/services/MoneyService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import type { OwnerRefundDTO } from "@/lib/types";

/**
 * The community owner's Refund on one Hype payment (Dec 2026): a shop unlock or a paid group, within 30 days and not
 * paid out yet. A reason the buyer sees; for a group, whether to take them out of it too. Refunded once, then it says so;
 * one that can't be says why when tapped.
 */
export function OwnerRefund({ slug, paymentId, refund, buyer, what, group, onDone }: { slug: string; paymentId: string; refund: OwnerRefundDTO; buyer: string; what: string; group?: boolean; onDone: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [leave, setLeave] = useState(false);
  const [busy, setBusy] = useState(false);
  if (refund.state === "done") return <span className="text-[12px] font-semibold text-ink-muted">Refunded</span>;
  const go = async () => {
    if (!reason.trim()) return toast("Say why: they see it.", "error");
    setBusy(true);
    try {
      const r = await MoneyService.refund(slug, paymentId, reason.trim(), group && leave);
      toast(`${r.data.refunded.toLocaleString("en-NG")} Hype went back to ${buyer}`, "success");
      setOpen(false);
      onDone();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => (refund.state === "can" ? setOpen(true) : toast(refund.why, "error"))}
        className={`h-8 rounded-full px-3 text-[12px] font-bold ${refund.state === "can" ? "bg-raised hover:bg-line" : "text-ink-muted"}`}
      >
        Refund
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Refund ${buyer}?`} description={what}>
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">Their Hype goes back to them straight away, and its share comes off your earnings. A payment can be refunded once.</p>
          <TextArea label="Why" hint="They see this." value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          {group ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={leave} onChange={(e) => setLeave(e.target.checked)} className="size-4 accent-[var(--accent-text)]" />
              Also take them out of the group
            </label>
          ) : null}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="danger" loading={busy} onClick={() => void go()}>Refund</Button>
        </div>
      </Modal>
    </>
  );
}
