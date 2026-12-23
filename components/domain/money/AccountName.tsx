"use client";

import { useEffect, useState } from "react";
import { MoneyService, type AccountLookupDTO } from "@/app/services/MoneyService";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { cx } from "@/components/ui/cx";

/** a pasted or typed account number: its digits only (spaces and dashes go), at most 10 */
export const accountDigits = (raw: string) => raw.replace(/\D/g, "").slice(0, 10);

/**
 * The name on a Nigerian account, from the bank (through Flutterwave) once a bank is picked and the 10 digits are in
 * (Dec 2026, shared by Payout method and Earnings). A short wait so a quick change doesn't ask twice; an answer for
 * an older bank or number is dropped. When the bank can't be asked, the name is typed (an admin checks it).
 */
export function useAccountName(bankCode: string, accountNumber: string, opts: { off?: boolean; hasBanks: boolean }) {
  const [lookup, setLookup] = useState<AccountLookupDTO | "checking" | null>(null);
  const [recheck, setRecheck] = useState(0);
  const { off, hasBanks } = opts;
  useEffect(() => {
    setLookup(null);
    if (off || !/^\d{10}$/.test(accountNumber)) return;
    if (!hasBanks) return setLookup({ status: "unavailable" });
    if (!bankCode) return;
    let live = true;
    setLookup("checking");
    const timer = setTimeout(() => {
      MoneyService.resolveAccount(bankCode, accountNumber).then((r) => live && setLookup(r.data), () => live && setLookup({ status: "unavailable" }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [off, bankCode, accountNumber, hasBanks, recheck]);
  const found = lookup && lookup !== "checking" && lookup.status === "found" ? lookup.accountName : null;
  const typed = lookup !== "checking" && lookup?.status === "unavailable";
  const notFound = lookup !== "checking" && lookup?.status === "not_found";
  return { lookup, found, typed, notFound, checking: lookup === "checking", again: () => setRecheck((n) => n + 1) };
}

/** The account name box: the bank's answer (read only), or a field to type it when the bank can't be asked. */
export function AccountNameField({ l, name, onName, error }: { l: ReturnType<typeof useAccountName>; name: string; onName: (v: string) => void; error?: string }) {
  if (l.typed) {
    return <TextField label="Account name" hint="We couldn't ask your bank just now. Type the name exactly as the bank has it; it's checked before we pay." value={name} onChange={(e) => onName(e.target.value)} maxLength={120} error={error} />;
  }
  return (
    <div>
      <p className="mb-1 text-[13px] font-medium">Account name</p>
      <div className="flex h-11 items-center gap-2 rounded-xl border border-line bg-canvas px-3 text-[14px]" aria-live="polite">
        {l.checking ? <span className="size-4 animate-spin rounded-full border-2 border-ink-muted border-t-transparent" aria-hidden="true" /> : l.found ? <span className="font-bold text-success" aria-hidden="true">✓</span> : null}
        <span className={cx("min-w-0 flex-1 truncate", l.found ? "font-semibold" : "text-ink-muted")}>{l.checking ? "Checking with your bank…" : (l.found ?? "Shows here once the bank and 10 digits are in")}</span>
        {l.notFound && (
          <Button type="button" size="sm" variant="ghost" onClick={l.again}>
            Try again
          </Button>
        )}
      </div>
      {l.notFound && <p className="mt-1 text-xs font-semibold text-danger">That account number isn&apos;t at this bank. Check both.</p>}
    </div>
  );
}
