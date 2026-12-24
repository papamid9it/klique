"use client";

import { useEffect, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { SubcommunityService } from "@/app/services/SubcommunityService";
import { HypeTopUp } from "@/components/domain/money/Shop";
import { useToast } from "@/components/providers/ToastProvider";
import { SwitchButton } from "@/components/ui/Field";
import { cx } from "@/components/ui/cx";
import type { SubcommunityDTO } from "@/lib/types";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * A monthly paid group you're in (Dec 2026): when it renews and for how much, and auto-renew on or off (off keeps it
 * to the end of the paid month). Short of Hype on renewal day: a banner with Top up (and the top-up opens by itself
 * once, `prompt`), then Pay now.
 */
export function GroupRenewal({ g, prompt, className, onChanged }: { g: SubcommunityDTO; prompt?: boolean; className?: string; onChanged?: (g: SubcommunityDTO) => void }) {
  const toast = useToast();
  const [p, setP] = useState(g.pass ?? null);
  const [busy, setBusy] = useState(false);
  const [topUp, setTopUp] = useState(false);
  useEffect(() => setP(g.pass ?? null), [g.pass]);
  // lapsed: the top-up opens once on its own, so they see what's needed
  useEffect(() => {
    if (!prompt || !g.pass?.short || !g.pass.autoRenew) return;
    const key = `klique.groupTopup.${g.id}.${g.pass.until}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // no storage: it still opens
    }
    setTopUp(true);
  }, [prompt, g.id, g.pass]);
  if (!p || g.billing !== "monthly") return null;
  const set = async (on: boolean) => {
    setBusy(true);
    try {
      const next = (await SubcommunityService.autoRenew(g.parent.slug, g.slug, on)).data;
      setP(next.pass ?? null);
      onChanged?.(next);
      toast(on ? (p.short ? "Paid: you're in for another month" : "Auto-renew is on") : `Auto-renew is off. You keep it until ${day(p.until)}.`, "success");
    } catch (e) {
      if ((e as { code?: string }).code === "not_enough_hype") setTopUp(true);
      else toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  return (
    <div className={cx("space-y-3 rounded-card bg-raised/50 p-4", className)}>
      {p.short && p.autoRenew ? (
        <div role="alert" className="space-y-2 rounded-control bg-danger/10 p-3 text-[13px]">
          <p><b>{g.name} couldn&apos;t renew.</b> You need {g.price.toLocaleString("en-NG")} Hype. Top up by {p.graceUntil ? day(p.graceUntil) : "soon"} to keep your place.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setTopUp(true)} className="h-9 rounded-full bg-accent px-4 text-[13px] font-extrabold text-accent-ink">Top up</button>
            <button type="button" disabled={busy} onClick={() => void set(true)} className="h-9 rounded-full bg-raised px-4 text-[13px] font-bold disabled:opacity-50">Pay now</button>
          </div>
        </div>
      ) : null}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Auto-renew</p>
          <p className="text-xs text-ink-muted">
            {p.autoRenew ? `Renews on ${day(p.until)} for ${g.price.toLocaleString("en-NG")} Hype.` : `Ends on ${day(p.until)}. Turn this on to keep it.`}
          </p>
        </div>
        <SwitchButton on={p.autoRenew} onChange={(v) => void set(v)} label="Auto-renew" />
      </div>
      {topUp ? <HypeTopUp need={g.price} what={`to keep ${g.name}`} onClose={() => setTopUp(false)} /> : null}
    </div>
  );
}
