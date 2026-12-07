"use client";

import { useState } from "react";
import { SwitchButton, TextField } from "@/components/ui/Field";
import { HYPE_NAIRA } from "@/lib/gifts";
import { PAID_GROUP_FEE_PERCENT, PAID_GROUP_MAX_HYPE } from "@/lib/shop";

/** What the community gets for one person joining at this price, in naira (after Klique's share). */
export const groupTake = (price: number) => Math.floor(price * HYPE_NAIRA * (1 - PAID_GROUP_FEE_PERCENT / 100));

/**
 * A paid group's price (Dec 2026, the community's owner only): off, or any Hype price. People in the community see it
 * with Join for that price; the community gets 90%, paid out with its other money.
 */
export function GroupPrice({ value, onChange, error, billing = "once", onBilling }: { value: number; onChange: (n: number) => void; error?: string; /** for good, or every month (auto-renewed from members' Hype) */ billing?: "once" | "monthly"; onBilling?: (b: "once" | "monthly") => void }) {
  // its own on/off: clearing the number to type another doesn't switch it off (0 when on means not paid yet)
  const [on, setOn] = useState(value > 0);
  return (
    <div className="space-y-3 rounded-card bg-raised/50 p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold">Paid group</p>
          <p className="text-xs text-ink-muted">Members of the community see it and join by paying in Hype. Its admins can still add people for free.</p>
        </div>
        <SwitchButton on={on} onChange={(v) => { setOn(v); onChange(v ? 100 : 0); }} label="Paid group" />
      </div>
      {on && (
        <>
          <TextField
            label="Price in Hype"
            inputMode="numeric"
            value={value ? String(value) : ""}
            placeholder="e.g. 100"
            onChange={(e) => onChange(Math.min(PAID_GROUP_MAX_HYPE, Number(e.target.value.replace(/\D/g, "")) || 0))}
            error={error}
          />
          {onBilling ? (
            <div role="radiogroup" aria-label="How often they pay" className="flex gap-2">
              {(["once", "monthly"] as const).map((b) => (
                <button key={b} type="button" role="radio" aria-checked={billing === b} onClick={() => onBilling(b)} className={`h-9 rounded-full px-4 text-[13px] font-bold ${billing === b ? "bg-ink text-canvas" : "bg-raised"}`}>{b === "once" ? "Pay once" : "Every month"}</button>
              ))}
            </div>
          ) : null}
          <p className="text-xs text-ink-muted">
            Your community gets ₦{groupTake(value).toLocaleString("en-NG")} for each {billing === "monthly" ? "person, every month" : "person who joins"} (Klique keeps {PAID_GROUP_FEE_PERCENT}%), paid out with your
            other money in Payouts. {billing === "monthly" ? "It renews by itself from their Hype each month; they can turn that off, and keep it to the end of the month they paid for." : "People pay once and keep it while the group exists."}
          </p>
        </>
      )}
    </div>
  );
}
