"use client";

import { Linkified } from "@/components/ui/Linkified";
import { Avatar } from "@/components/ui/Avatar";
import Link from "next/link";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { SubcommunityService } from "@/app/services/SubcommunityService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Icon } from "@/components/ui/Icon";
import type { SubcommunityDTO } from "@/lib/types";
import { compactCount } from "@/lib/format";
import { groupJoinTerms } from "@/lib/shop";

/**
 * A paid group seen from outside (Dec 2026): what it is, how many are in, and Join for its price in Hype. Once paid,
 * it's yours for as long as the group exists (leaving and coming back is free).
 */
export function PaidGroupJoin({ slug, group, onJoined }: { slug: string; group: SubcommunityDTO; /** the group as it is now (after paying, or coming back) */ onJoined: (g?: SubcommunityDTO) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [short, setShort] = useState(false);
  // what they're agreeing to, before any Hype moves (Dec 2026): not for coming back to one they've paid for
  const [confirm, setConfirm] = useState(false);
  const join = async () => {
    setConfirm(false);
    setBusy(true);
    setShort(false);
    try {
      const r = await SubcommunityService.buy(slug, group.slug, group.price);
      toast(`You're in ${group.name}`, "success");
      onJoined(r.data);
    } catch (e) {
      if ((e as { code?: string }).code === "not_enough_hype") setShort(true);
      else {
        toast(errorMessage(e), "error");
        // the price changed: show the new one before they pay it
        if ((e as { code?: string }).code === "price_changed") onJoined();
      }
    }
    setBusy(false);
  };
  return (
    <section className="mx-auto max-w-md rounded-card bg-surface p-6 text-center">
      {group.imageUrl ? (
        <span className="mx-auto mb-4 inline-flex"><Avatar name={group.name} src={group.imageUrl} size={56} /></span>
      ) : (
        <span className="mx-auto mb-4 inline-flex size-14 items-center justify-center rounded-full bg-raised text-accent-text">
          <Icon name="coin" size={24} />
        </span>
      )}
      <p className="eyebrow">Paid group · {group.parent.name}</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-[-0.03em]">{group.name}</h1>
      {group.description && <p className="mx-auto mt-3 max-w-sm text-sm whitespace-pre-line text-ink-muted"><Linkified text={group.description} /></p>}
      {group.memberCount !== null && <p className="mt-3 text-sm text-ink-muted">{compactCount(group.memberCount)} {group.memberCount === 1 ? "member" : "members"}</p>}
      <Button variant="primary" className="mt-5 w-full" loading={busy} onClick={() => (group.paid ? void join() : setConfirm(true))}>
        {group.paid ? "Join again (already paid)" : `Join for ${group.price.toLocaleString("en-NG")} Hype${group.billing === "monthly" ? " a month" : ""}`}
      </Button>
      {short && (
        <p role="alert" className="mt-3 text-sm text-danger">
          You need {group.price.toLocaleString("en-NG")} Hype.{" "}
          <Link href="/settings?tab=hype" className="font-semibold underline">
            Get Hype
          </Link>
        </p>
      )}
      <p className="mt-4 text-xs text-ink-muted">{group.billing === "monthly" ? "Paid monthly from your Hype. It renews by itself; turn that off any time in the group's info and keep it to the end of the month." : "Pay once: it's yours for as long as the group exists. Leaving and coming back is free."}</p>
      <JoinTerms open={confirm} group={group} busy={busy} onClose={() => setConfirm(false)} onConfirm={() => void join()} />
    </section>
  );
}

/** The plain terms of a paid group, confirmed before paying: what, how often, when, that it renews, how to stop or leave. */
function JoinTerms({ open, group, busy, onClose, onConfirm }: { open: boolean; group: SubcommunityDTO; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const price = `${group.price.toLocaleString("en-NG")} Hype`;
  const monthly = group.billing === "monthly";
  const lines = groupJoinTerms(group.price, group.billing);
  return (
    <Modal open={open} onClose={onClose} title={`Join ${group.name}?`} description={monthly ? `${price} a month` : `${price}, once`}>
      <ul className="space-y-2 text-left text-sm">
        {lines.map((l) => (
          <li key={l} className="flex gap-2"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-ink-muted" />{l}</li>
        ))}
      </ul>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>Not now</Button>
        <Button variant="primary" loading={busy} onClick={onConfirm}>{`Pay ${price} and join`}</Button>
      </div>
    </Modal>
  );
}
