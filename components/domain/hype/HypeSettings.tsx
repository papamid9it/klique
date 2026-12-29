"use client";

import { useMoney } from "@/lib/hooks/useMoney";import { ANDROID_APP_URL } from "@/lib/constants";

import { Icon } from "@/components/ui/Icon";
import { useEffect, useState } from "react";
import { usePayNames, usePayWith } from "@/components/domain/payments/PayWith";
import { errorMessage } from "@/app/ApiCore";
import { HypeService } from "@/app/services/HypeService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { TextArea, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { CommunityService } from "@/app/services/CommunityService";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { formatDateShort } from "@/lib/format";
import { HYPE_NAIRA, hypeForNaira } from "@/lib/hype";
import { useApi } from "@/lib/hooks/useApi";
import type { HypeBalanceDTO } from "@/lib/types";

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
const hype = (n: number) => `${n.toLocaleString("en-NG")} Hype`;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-card border border-line bg-surface p-3.5">
      <p className="text-[12px] font-semibold tracking-wide text-ink-muted uppercase">{label}</p>
      <p className="mt-1 font-mono text-xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

/**
 * Settings → Hype: your balance, topping up (a pack or any amount up to ₦500,000), and the history. Hype pays for shop
 * looks, causes, digital unlocks and paid groups: it can't be cashed out or refunded.
 */
export function HypeTab() {
  const money = useMoney();
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => HypeService.wallet(), [], { key: "hype-wallet" });
  const [amount, setAmount] = useState("");
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const payWith = usePayWith();
  const payNames = usePayNames();
  // "Problem with this gift?" (a gift's id): Klique looks at it in Admin → Reports
  const [complaint, setComplaint] = useState<string | null>(null);

  // back from Paystack: check the payment and show the new balance
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("hype_ref");
    if (!ref) return;
    HypeService.verify(ref).then(
      (r) => {
        toast(r.data.paid ? `${hype(r.data.hype)} added` : "Your payment hasn't come through yet. It'll show here once it does.", r.data.paid ? "success" : undefined);
        void reload();
      },
      (e) => toast(errorMessage(e), "error"),
    );
    window.history.replaceState(null, "", window.location.pathname + "?tab=hype");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function buy(n: number) {
    setBusy(n);
    try {
      const res = await HypeService.topup(n, payWith.provider);
      window.location.href = res.data.authorizationUrl;
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(null);
    }
  }

  async function more(d: HypeBalanceDTO) {
    const last = d.history[d.history.length - 1];
    if (!last) return;
    const res = await HypeService.wallet(last.createdAt);
    setData({ ...d, history: [...d.history, ...res.data.history], hasMore: res.data.hasMore });
  }

  if (loading && !data) return <Skeleton className="h-64 w-full rounded-card" />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  const typed = Math.round(Number(amount) || 0);
  const typedOk = typed >= data.customMin && typed <= data.customMax && typed % HYPE_NAIRA === 0;
  // the pack picked (the second, usually 100 Hype, to start with); a typed amount takes over while it's valid
  const chosenNaira = pick ?? data.webPacks[1]?.naira ?? data.webPacks[0]?.naira ?? null;
  const buyNaira = typedOk ? typed : amount ? null : chosenNaira;
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <Stat label="Your Hype" value={hype(data.balance)} hint={`1 Hype is ₦${HYPE_NAIRA}. Use it for community causes and shop looks.`} />
        <Stat label="Worth" value={naira(data.balance * data.hypeNaira)} hint="Give it to a cause in a community you care about." />
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Top up</h2>
        {/* paying on the website is off (Admin → System): Hype is bought in the phone app */}
        {!data.canBuyWeb && (
          <p className="text-sm text-ink-muted">
            For now, buy Hype in the Klique app.{" "}
            <a href={ANDROID_APP_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-text hover:underline">Get the app</a>
          </p>
        )}
        {/* pick a pack (or type an amount); nothing is charged until the button below, as on Plans */}
        <div role="radiogroup" aria-label="Choose a Hype pack" className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {data.webPacks.map((p) => {
            const on = !typedOk && chosenNaira === p.naira;
            return (
              <button
                key={p.naira}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={busy !== null}
                onClick={() => (setAmount(""), setPick(p.naira))}
                className={cx("relative flex min-h-24 flex-col justify-between rounded-card border-2 p-3 text-left transition disabled:opacity-50", on ? "border-accent-text bg-raised" : "border-line bg-surface hover:border-ink-muted/50")}
              >
                <span className="flex items-start justify-between">
                  <span className="eyebrow">Hype</span>
                  <span className={cx("inline-flex size-5 items-center justify-center rounded-full", on ? "bg-accent-text text-canvas" : "border-2 border-line")} aria-hidden="true">
                    {on && <Icon name="check" size={12} />}
                  </span>
                </span>
                <span>
                  <span className="block font-mono text-xl font-semibold tabular-nums">{p.hype.toLocaleString("en-NG")}</span>
                  <span className="block text-xs text-ink-muted">{money.hype(p.hype, p.naira)}</span>
                </span>
              </button>
            );
          })}
        </div>
        {/* outside Nigeria: the packs only, at their fixed dollar prices (lib/fx) */}
        {!money.usd && <div className="w-48">
          <TextField label="Or any amount (₦)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} placeholder="2500" />
        </div>}
        {data.canBuyWeb && payWith.picker}
        <Button type="button" variant="primary" className="w-full" disabled={!data.canBuyWeb || !buyNaira || busy !== null} loading={busy !== null} onClick={() => buyNaira && void buy(buyNaira)}>
          {buyNaira ? `Get ${hype(hypeForNaira(buyNaira))} · ${money.hype(hypeForNaira(buyNaira), buyNaira)}` : "Pick a pack"}
        </Button>
        <p className="text-xs text-ink-muted">
          {money.usd ? "Paid in US dollars" : <>Any amount from {naira(data.customMin)} to {naira(data.customMax)}, in steps of ₦{HYPE_NAIRA}. Paid</>} securely with {payNames}. Hype can&apos;t be refunded or cashed out. See the{" "}
          <a href="/terms/payments#hype" className="underline">
            payment terms
          </a>
          .
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold">History</h2>
        {data.history.length === 0 ? (
          <p className="text-sm text-ink-muted">Nothing yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-card border border-line bg-surface">
            {data.history.map((h) => (
              <li key={h.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{h.note}</span>
                  {/* a gift to a cause (Dec 2026): tell Klique about a problem with it (Admin → Reports, refundable there) */}
                  {h.giftId ? <button type="button" onClick={() => setComplaint(h.giftId!)} className="text-[12px] text-ink-muted underline-offset-2 hover:text-ink hover:underline">Problem with this contribution?</button> : null}
                </span>
                <span className={cx("font-mono tabular-nums", h.amount > 0 ? "text-success" : "text-ink-muted")}>
                  {h.amount > 0 ? "+" : ""}
                  {h.amount.toLocaleString("en-NG")}
                </span>
                <span className="w-24 text-right text-xs text-ink-muted">{formatDateShort(h.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
        {data.hasMore && (
          <Button size="sm" className="mt-2" onClick={() => void more(data)}>
            Show more
          </Button>
        )}
      </section>
      {complaint ? <GiftComplaint giftId={complaint} onClose={() => setComplaint(null)} /> : null}
    </div>
  );
}

const GIFT_REASONS = [
  { id: "mistake", label: "I contributed by mistake, or the wrong amount" },
  { id: "not_me", label: "I didn't make this contribution" },
  { id: "misleading", label: "The cause isn't what it said" },
  { id: "other", label: "Something else" },
];

/** "Problem with this gift?": what went wrong, to Klique (Admin → Reports); they hear how it goes. Like a purchase's. */
function GiftComplaint({ giftId, onClose }: { giftId: string; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!reason || busy) return;
    setBusy(true);
    try {
      await CommunityService.complainGift(giftId, { reason, details: details.trim() || undefined });
      toast("Sent. Klique will look at it and tell you what happens.", "success");
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} title="Problem with this contribution" description="Klique looks at it. Contributions are only refunded for mistakes and fraud." size="sm">
      <div className="space-y-2">
        {GIFT_REASONS.map((r) => (
          <label key={r.id} className="flex items-center gap-2.5 text-sm">
            <input type="radio" name="gift-reason" checked={reason === r.id} onChange={() => setReason(r.id)} className="size-4 accent-[var(--color-accent-text)]" />
            {r.label}
          </label>
        ))}
        <TextArea label="Anything else (optional)" value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)} />
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!reason} onClick={() => void send()}>Send</Button>
      </div>
    </Modal>
  );
}
