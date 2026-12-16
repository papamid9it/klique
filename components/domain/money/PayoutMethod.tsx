"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { errorMessage, isApiError } from "@/app/ApiCore";
import { MoneyService } from "@/app/services/MoneyService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/components/ui/cx";
import { useApi } from "@/lib/hooks/useApi";
import { CRYPTO_NETWORKS } from "@/lib/gifts";

/**
 * Settings → Payout method (Dec 2026): where community money (causes, contributions, shop sales, paid groups) is paid,
 * one for all the communities you own. In Nigeria a Nigerian bank (the bank confirms the name) or crypto; outside
 * Nigeria USDT to a wallet. Award earnings are separate (Settings → Earnings).
 */
export function PayoutMethodTab() {
  const toast = useToast();
  const q = useApi(() => MoneyService.payoutMethod(), [], { key: "payout-method" });
  const banks = useApi(() => MoneyService.banks(), [], { key: "banks" });
  const list = banks.data ?? [];
  const m = q.data;
  const abroad = m?.payoutTo === "crypto";
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<"bank" | "crypto">("bank");
  const [bankCode, setBankCode] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [network, setNetwork] = useState<string>(CRYPTO_NETWORKS[0].id);
  const [address, setAddress] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  useEffect(() => {
    if (!m) return;
    setKind(abroad || m.method?.bankCode.startsWith("crypto:") ? "crypto" : "bank");
    if (!m.method) setEditing(true);
  }, [m, abroad]);
  if (!m) return <Skeleton className="h-48 w-full rounded-card" />;
  const crypto = abroad || kind === "crypto";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!agree) {
      toast("Tick that you agree the fees come out of your payout.", "error");
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      const res = await MoneyService.setPayoutMethod(crypto ? { network, address: address.trim(), agreeTerms: true } : { bankCode: bankCode || undefined, bankName: bankName.trim(), accountNumber: accountNumber.trim(), accountName: accountName.trim() || undefined, agreeTerms: true });
      q.setData(res.data);
      setEditing(false);
      toast("Payout method saved", "success");
    } catch (err) {
      if (isApiError(err) && err.errors) setErrors(err.errors);
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <p className="text-[14px] text-ink-muted">Where money from your communities is paid: causes, contributions, shop sales and paid groups. One for all the communities you own.</p>
      {!editing && m.method ? (
        <div className="rounded-card border border-line bg-surface p-5">
          <p className="text-[13px] text-ink-muted">Paid to</p>
          <p className="text-[17px] font-bold">{m.method.bankName}</p>
          <p className="text-[14px] text-ink-muted">
            {m.method.accountName} · {m.method.accountNumber}
          </p>
          <Button className="mt-3" size="sm" onClick={() => setEditing(true)}>Change</Button>
        </div>
      ) : (
        <form onSubmit={save} className="space-y-3 rounded-card border border-line bg-surface p-5">
          <fieldset disabled={busy} className="m-0 min-w-0 space-y-3 border-0 p-0">
            {abroad ? (
              <p className="text-[13px] text-ink-muted">Outside Nigeria, payouts are sent in USDT to your wallet, at the day&apos;s rate.</p>
            ) : (
              <div role="tablist" aria-label="Paid to" className="inline-flex rounded-full border border-line bg-canvas p-0.5">
                {(["bank", "crypto"] as const).map((k) => (
                  <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={cx("h-8 rounded-full px-3.5 text-[13px] font-semibold transition", kind === k ? "bg-ink text-canvas" : "text-ink-muted hover:text-ink")}>
                    {k === "bank" ? "Nigerian bank" : "Crypto (USDT)"}
                  </button>
                ))}
              </div>
            )}
            {crypto ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectField label="Network" value={network} onChange={(e) => setNetwork(e.target.value)} error={errors.network}>
                  {CRYPTO_NETWORKS.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                    </option>
                  ))}
                </SelectField>
                <TextField label="Wallet address" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={64} placeholder={CRYPTO_NETWORKS.find((n) => n.id === network)?.example} error={errors.address} />
                <p className="text-xs font-semibold text-danger sm:col-span-2">Check the network matches your wallet. Money sent on the wrong network can&apos;t be got back.</p>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {list.length ? (
                  <SelectField
                    label="Bank"
                    value={bankCode}
                    onChange={(e) => {
                      setBankCode(e.target.value);
                      setBankName(list.find((b) => b.code === e.target.value)?.name ?? "");
                    }}
                    error={errors.bankCode}
                  >
                    <option value="">Pick your bank</option>
                    {list.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.name}
                      </option>
                    ))}
                  </SelectField>
                ) : (
                  <TextField label="Bank" value={bankName} onChange={(e) => setBankName(e.target.value)} maxLength={80} error={errors.bankCode} />
                )}
                <TextField label="Account number" inputMode="numeric" maxLength={10} value={accountNumber} onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))} error={errors.accountNumber} />
                {!list.length && <TextField label="Name on the account" value={accountName} onChange={(e) => setAccountName(e.target.value)} maxLength={120} error={errors.accountName} />}
                {list.length > 0 && <p className="text-xs text-ink-muted sm:col-span-2">The name on the account comes from your bank, so a wrong number can&apos;t pay a stranger.</p>}
              </div>
            )}
            <p className="text-xs text-ink-muted">{crypto ? "The network (gas) fee is taken from your payout." : "Bank transfer charges are taken from your payout."} Klique keeps 10% of community payments.</p>
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-accent-text)]" />
              <span>
                I agree that {crypto ? "network fees" : "transfer charges"} come out of my payout, and that {crypto ? "a wrong network or wallet address" : "wrong bank details"} is my responsibility.{" "}
                <Link href="/terms/payments#payouts" className="underline">Terms</Link>
              </span>
            </label>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" loading={busy}>Save</Button>
              {m.method && <Button type="button" onClick={() => setEditing(false)}>Keep the one I have</Button>}
            </div>
          </fieldset>
        </form>
      )}
    </div>
  );
}
