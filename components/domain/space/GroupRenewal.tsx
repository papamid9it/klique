"use client";

import { useEffect, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { SubcommunityService } from "@/app/services/SubcommunityService";
import { HypeTopUp } from "@/components/domain/money/Shop";
import { useToast } from "@/components/providers/ToastProvider";
import { SwitchButton } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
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
          <p><b>{g.name} couldn&apos;t renew.</b> You need {(p.price ?? g.price).toLocaleString("en-NG")} Hype. Top up by {p.graceUntil ? day(p.graceUntil) : "soon"} to keep your place.</p>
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
            {p.autoRenew ? `Renews on ${day(p.until)} for ${(p.price ?? g.price).toLocaleString("en-NG")} Hype.` : `Ends on ${day(p.until)}. Turn this on to keep it.`}
          </p>
        </div>
        <SwitchButton on={p.autoRenew} onChange={(v) => void set(v)} label="Auto-renew" />
      </div>
      {topUp ? <HypeTopUp need={p.price ?? g.price} what={`to keep ${g.name}`} onClose={() => setTopUp(false)} /> : null}
    </div>
  );
}

/**
 * The group's price changed (Dec 2026): once, when they open the group, what it was, what it will be and from when,
 * with Keep it or Turn off auto-renew. Either answer means it isn't shown again.
 */
export function GroupPriceNotice({ g, onChanged }: { g: SubcommunityDTO; onChanged?: (g: SubcommunityDTO) => void }) {
  const toast = useToast();
  const n = g.pass?.priceNotice ?? null;
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState<"keep" | "off" | null>(null);
  if (!n || !open) return null;
  const rise = n.to > n.from;
  const answer = async (how: "keep" | "off") => {
    setBusy(how);
    try {
      const next = (how === "keep" ? await SubcommunityService.seenPrice(g.parent.slug, g.slug) : await SubcommunityService.autoRenew(g.parent.slug, g.slug, false)).data;
      if (how === "off") toast(`Auto-renew is off. You keep it until ${day(next.pass?.until ?? g.pass!.until)}.`, "success");
      setOpen(false);
      onChanged?.(next);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(null);
  };
  return (
    <Modal open onClose={() => void answer("keep")} title={`${g.name}'s price is changing`} description={`${n.from.toLocaleString("en-NG")} → ${n.to.toLocaleString("en-NG")} Hype a month`}>
      <p className="text-sm">
        {rise
          ? `From ${day(n.startsOn)} it's ${n.to.toLocaleString("en-NG")} Hype a month. Until then you pay ${n.from.toLocaleString("en-NG")} as before.`
          : `It's ${n.to.toLocaleString("en-NG")} Hype a month from your next renewal, on ${day(n.startsOn)}.`}{" "}
        {g.pass?.autoRenew ? "You can turn off auto-renew and keep the group to the end of the month you paid for." : "Auto-renew is off, so nothing more is taken."}
      </p>
      <div className="mt-5 flex justify-end gap-2">
        {g.pass?.autoRenew ? <Button loading={busy === "off"} disabled={!!busy} onClick={() => void answer("off")}>Turn off auto-renew</Button> : null}
        <Button variant="primary" loading={busy === "keep"} disabled={!!busy} onClick={() => void answer("keep")}>{g.pass?.autoRenew ? "Keep it" : "OK"}</Button>
      </div>
    </Modal>
  );
}

/**
 * Deleting a paid group gives Hype back (Dec 2026): the line the delete warning shows, worked out when it opens.
 * Monthly: the unused part of the month for everyone with one running. Pay once: all of it, to anyone who paid in the
 * last 30 days, nothing to anyone earlier.
 */
export function useGroupDeleteLine(slug: string, subSlug: string | null, open: boolean, paid: boolean): string {
  const [line, setLine] = useState("This can't be undone.");
  useEffect(() => {
    if (!open || !subSlug || !paid) return;
    let on = true;
    SubcommunityService.deleteCheck(slug, subSlug).then(
      (r) => {
        if (!on) return;
        const { people, hype, billing } = r.data;
        const who = people === 1 ? "1 person gets" : `${people.toLocaleString("en-NG")} people get`;
        const total = `${hype.toLocaleString("en-NG")} Hype`;
        setLine(
          billing === "monthly"
            ? people
              ? `This can't be undone. ${who} back the days they haven't used (${total} in all), straight away. It comes off the community's earnings.`
              : "This can't be undone. Nobody has a month running, so there's nothing to refund."
            : people
              ? `This can't be undone. Anyone who paid in the last 30 days gets all of it back: ${who} ${total} in all, off the community's earnings. People who paid earlier get nothing back.`
              : "This can't be undone. Nobody paid in the last 30 days, so there's nothing to refund.",
        );
      },
      () => on && setLine("This can't be undone. People with a month running, or who paid in the last 30 days, get their Hype back."),
    );
    return () => {
      on = false;
    };
  }, [slug, subSlug, open, paid]);
  return line;
}
