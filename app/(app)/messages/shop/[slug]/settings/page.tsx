"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { ShopInboxService } from "@/app/services/ShopInboxService";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Switch, TextArea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { useApi } from "@/lib/hooks/useApi";
import { SHOP_INBOX_TEXT_MAX, SHOP_QUICK_LEN, SHOP_QUICK_MAX, shopAwayLine } from "@/lib/shop";
import type { ShopInboxSettingsDTO } from "@/lib/types";

type Draft = Pick<ShopInboxSettingsDTO, "autoReply" | "away" | "thanks" | "quick" | "runBy" | "runRoles" | "editRoles">;

/**
 * The shop inbox's settings (⚙ on the shop's page, Dec 2026): the auto-reply (once per chat a day), away mode, the
 * thank-you after a digital purchase, quick replies, who runs the shop (the owner only; products and messages, never
 * money), and buyers blocked from the shop.
 */
export default function ShopInboxSettingsPage() {
  const { slug } = useParams<{ slug: string }>();
  const toast = useToast();
  const s = useApi(() => ShopInboxService.settings(slug), [slug], { key: `shop-inbox-settings:${slug}` });
  const [d, setD] = useState<Draft | null>(null);
  const [newQuick, setNewQuick] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (s.data) setD({ autoReply: s.data.autoReply, away: s.data.away, thanks: s.data.thanks, quick: s.data.quick, runBy: s.data.runBy, runRoles: s.data.runRoles, editRoles: s.data.editRoles });
  }, [s.data]);
  if (s.loading && !s.data) return <div className="space-y-3 p-5"><Skeleton className="h-32" /><Skeleton className="h-32" /></div>;
  if (s.error || !s.data || !d) return <ErrorState message={s.error} onRetry={s.reload} />;
  const data = s.data;
  const save = async () => {
    setBusy(true);
    try {
      const res = await ShopInboxService.saveSettings(slug, { autoReply: d.autoReply, away: d.away, thanks: d.thanks, quick: d.quick, ...(data.canSetRunBy ? { runBy: d.runBy, runRoles: d.runBy === "roles" ? d.runRoles : [], editRoles: d.editRoles } : {}) });
      s.setData(res.data);
      toast("Saved", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const unblock = async (userId: string) => {
    try {
      await ShopInboxService.block(slug, userId, false);
      s.setData((x) => (x ? { ...x, blocked: x.blocked.filter((b) => b.id !== userId) } : x));
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const card = "space-y-4 rounded-[20px] border border-line bg-surface p-5";
  const h = "px-1 text-[12px] font-extrabold tracking-[0.08em] text-ink-muted uppercase";
  const addQuick = () => {
    const v = newQuick.trim().slice(0, SHOP_QUICK_LEN);
    if (!v || d.quick.includes(v) || d.quick.length >= SHOP_QUICK_MAX) return;
    setD({ ...d, quick: [...d.quick, v] });
    setNewQuick("");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-14 items-center gap-3 border-b border-line px-3 sm:px-5">
        <Link href={`/messages/shop/${slug}`} aria-label="Back to the shop's chats" className="inline-flex size-9 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
          <Icon name="arrow-left" size={18} />
        </Link>
        <h1 className="text-[16px] font-bold">Shop inbox settings</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-xl space-y-6">
          <section className="space-y-2">
            <h2 className={h}>Auto-reply</h2>
            <div className={card}>
              <Switch checked={d.autoReply.on} onChange={(on) => setD({ ...d, autoReply: { ...d.autoReply, on } })} label="Send an auto-reply" hint="Goes once per chat a day, marked as an auto-reply, while nobody from the shop has answered." />
              {d.autoReply.on ? <TextArea label="Message" value={d.autoReply.text} maxLength={SHOP_INBOX_TEXT_MAX} rows={2} onChange={(e) => setD({ ...d, autoReply: { ...d.autoReply, text: e.target.value } })} /> : null}
            </div>
          </section>
          <section className="space-y-2">
            <h2 className={h}>Away</h2>
            <div className={card}>
              <Switch checked={d.away.on} onChange={(on) => setD({ ...d, away: { ...d.away, on } })} label="Away mode" hint="Replaces the auto-reply so buyers know when to expect an answer." />
              {d.away.on ? (
                <>
                  <label className="block space-y-1.5 text-[14px]">
                    <span className="font-semibold">Back on</span>
                    <input type="date" value={d.away.until ? d.away.until.slice(0, 10) : ""} onChange={(e) => setD({ ...d, away: { ...d.away, until: e.target.value ? new Date(`${e.target.value}T09:00:00`).toISOString() : null } })} className="h-10 rounded-control border border-line bg-surface px-3" />
                  </label>
                  <TextArea label="Message (optional)" placeholder={shopAwayLine(null, d.away.until)} value={d.away.text} maxLength={SHOP_INBOX_TEXT_MAX} rows={2} onChange={(e) => setD({ ...d, away: { ...d.away, text: e.target.value } })} />
                </>
              ) : null}
            </div>
          </section>
          <section className="space-y-2">
            <h2 className={h}>After a digital purchase</h2>
            <div className={card}>
              <Switch checked={d.thanks.on} onChange={(on) => setD({ ...d, thanks: { ...d.thanks, on } })} label="Send a thank-you" hint="A message from the shop to the buyer right after they unlock something." />
              {d.thanks.on ? <TextArea label="Message" value={d.thanks.text} maxLength={SHOP_INBOX_TEXT_MAX} rows={2} onChange={(e) => setD({ ...d, thanks: { ...d.thanks, text: e.target.value } })} /> : null}
            </div>
          </section>
          <section className="space-y-2">
            <h2 className={h}>Quick replies</h2>
            <div className={card}>
              <p className="text-[13px] text-ink-muted">Shown above the message box in shop chats: one tap puts it in the box.</p>
              <div className="flex flex-wrap gap-2">
                {d.quick.map((x) => (
                  <span key={x} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[13px] font-semibold">
                    <span className="truncate">{x}</span>
                    <button type="button" aria-label={`Remove “${x}”`} onClick={() => setD({ ...d, quick: d.quick.filter((y) => y !== x) })} className="text-ink-muted hover:text-ink"><Icon name="x" size={12} /></button>
                  </span>
                ))}
              </div>
              {d.quick.length > SHOP_QUICK_MAX ? <p className="text-[13px] text-ink-muted">Shops have up to {SHOP_QUICK_MAX} quick replies now. Yours stay, but remove some to add a new one.</p> : null}
              {d.quick.length < SHOP_QUICK_MAX ? (
                <div className="flex gap-2">
                  <input value={newQuick} maxLength={SHOP_QUICK_LEN} placeholder="Delivery is ₦2,000" onChange={(e) => setNewQuick(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addQuick())} aria-label="New quick reply" className="h-10 min-w-0 flex-1 rounded-control bg-raised px-3 text-[14px] focus:outline-none focus:ring-1 focus:ring-accent-text" />
                  <Button size="sm" disabled={!newQuick.trim()} onClick={addQuick}><Icon name="plus" size={14} /> Add</Button>
                </div>
              ) : null}
            </div>
          </section>
          <section className="space-y-2">
            <h2 className={h}>Who runs the shop</h2>
            <div className={card}>
              <div role="radiogroup" aria-label="Who runs the shop" className="space-y-1">
                {([["owner", "Only me"], ["admins", "Me and the admins"], ["roles", "Me and roles I choose"]] as const).map(([k, label]) => (
                  <label key={k} className={cx("flex items-center gap-3 rounded-[12px] px-2 py-2", data.canSetRunBy ? "cursor-pointer hover:bg-raised" : "opacity-70")}>
                    <input type="radio" name="runBy" disabled={!data.canSetRunBy} checked={d.runBy === k} onChange={() => setD({ ...d, runBy: k })} className="size-4" />
                    <span className="text-[15px] font-semibold">{label}</span>
                  </label>
                ))}
              </div>
              {/* one or more: the admins are one of the choices, so a role can run it without them */}
              {d.runBy === "roles" ? (
                <div className="flex flex-wrap gap-2" aria-label="Roles that run the shop">
                  {[{ id: "admin", name: "Admins" }, ...data.roles].map((r) => {
                    const on = d.runRoles.includes(r.id);
                    return (
                      <button key={r.id} type="button" disabled={!data.canSetRunBy} aria-pressed={on} onClick={() => setD({ ...d, runRoles: on ? d.runRoles.filter((x) => x !== r.id) : [...d.runRoles, r.id] })} className={cx("h-8 rounded-full border px-3 text-[13px] font-semibold transition", on ? "border-ink bg-ink text-canvas" : "border-line hover:bg-raised")}>
                        {on ? "✓ " : ""}{r.name}
                      </button>
                    );
                  })}
                  {!d.runRoles.length ? <p className="w-full text-[13px] text-danger">Pick at least one.</p> : null}
                  {!data.roles.length ? <p className="w-full text-[13px] text-ink-muted">Make more roles in Roles to choose them here.</p> : null}
                </div>
              ) : null}
              <p className="text-[13px] text-ink-muted">They answer shop messages and make orders{d.editRoles ? "" : ", and add and edit products"}. Money is always yours alone: only you ask for a payout.{data.canSetRunBy ? "" : " Only the community's owner can change this."}</p>
            </div>
          </section>
          {/* Dec 2026 (Jonah): products, the look and the shop's settings can be kept to the admins and roles you choose */}
          <section className="space-y-2">
            <h2 className={h}>Who changes products</h2>
            <div className={card}>
              <label className={cx("flex items-center gap-3 rounded-[12px] px-2 py-2", data.canSetRunBy ? "cursor-pointer hover:bg-raised" : "opacity-70")}>
                <input type="checkbox" disabled={!data.canSetRunBy} checked={!!d.editRoles} onChange={(e) => setD({ ...d, editRoles: e.target.checked ? ["admin"] : null })} className="size-4" />
                <span>
                  <span className="block text-[15px] font-semibold">Only the admins and roles I choose</span>
                  <span className="block text-[13px] text-ink-muted">Off: everyone who runs the shop can add and edit products.</span>
                </span>
              </label>
              {d.editRoles ? (
                <div className="flex flex-wrap gap-2" aria-label="Who changes products">
                  {[{ id: "admin", name: "Admins" }, ...data.roles].map((r) => {
                    const on = d.editRoles!.includes(r.id);
                    return (
                      <button key={r.id} type="button" disabled={!data.canSetRunBy} aria-pressed={on} onClick={() => setD({ ...d, editRoles: on ? d.editRoles!.filter((x) => x !== r.id) : [...d.editRoles!, r.id] })} className={cx("h-8 rounded-full border px-3 text-[13px] font-semibold transition", on ? "border-ink bg-ink text-canvas" : "border-line hover:bg-raised")}>
                        {on ? "✓ " : ""}{r.name}
                      </button>
                    );
                  })}
                  {!d.editRoles.length ? <p className="w-full text-[13px] text-danger">Pick the admins or at least one role.</p> : null}
                </div>
              ) : null}
              <p className="text-[13px] text-ink-muted">They add, edit and remove products and change the shop&apos;s look. You always can.</p>
            </div>
          </section>
          {data.blocked.length ? (
            <section className="space-y-2">
              <h2 className={h}>Blocked from the shop</h2>
              <ul className={cx(card, "space-y-0 divide-y divide-line py-1")}>
                {data.blocked.map((b) => (
                  <li key={b.id} className="flex items-center gap-3 py-2.5">
                    <Avatar name={b.displayName} src={b.avatarUrl} size={36} />
                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{b.displayName}</span>
                    <Button size="sm" onClick={() => void unblock(b.id)}>Unblock</Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <Button variant="primary" loading={busy} onClick={() => void save()}>Save settings</Button>
        </div>
      </div>
    </div>
  );
}
