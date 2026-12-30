"use client";

import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import Link from "next/link";
import { useEffect, useState } from "react";
import ApiClient, { errorMessage } from "@/app/ApiCore";
import { CommunityService } from "@/app/services/CommunityService";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { useApi, useDebounced } from "@/lib/hooks/useApi";
import { choicePrice, money, ORDER_PERIODS, orderPeriodDays, type OrderPeriod, SHOP_ORDER_LINES_MAX, SHOP_ORDER_RECEIVED, shopOrderStageName, toPick, withChoice, type ShopOptionGroup } from "@/lib/shop";
import { cdn } from "@/lib/cdn";
import type { Envelope, ShopOrderInfoDTO, ShopOrderListDTO, ShopOrderStageDTO } from "@/lib/types";

const api = new ApiClient();
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const STEPS: ShopOrderStageDTO[] = ["new", "packed", "sent", "done"];

type OrderDatesQ = { by?: "made" | "done"; from?: string; to?: string };
const datesQuery = (q: OrderDatesQ) => ({ ...(q.by === "done" ? { by: "done" } : {}), ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}) });

/** what the Orders filter has on (Dec 2026): the stage, made or finished, and when */
type OrderFilter = { stage: ShopOrderStageDTO | "all"; by: "made" | "done"; period: OrderPeriod; from: string; to: string };
const NO_FILTER: OrderFilter = { stage: "all", by: "made", period: "any", from: "", to: "" };
const STAGE_CHOICES: { id: ShopOrderStageDTO | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "new", label: "New" },
  { id: "packed", label: "Packed" },
  { id: "sent", label: "Sent" },
  { id: "done", label: "Done" },
  { id: "cancelled", label: "Cancelled" },
];
/** the filter in words, for the line under the search ("Done · finished this month") */
function filterWords(f: OrderFilter): string | null {
  const when = f.period === "any" ? null : f.period === "custom" ? [f.from && `from ${day(f.from)}`, f.to && `to ${day(f.to)}`].filter(Boolean).join(" ") : ORDER_PERIODS.find((x) => x.id === f.period)!.label.toLowerCase();
  const parts = [f.by === "done" ? "Finished" : f.stage !== "all" ? STAGE_CHOICES.find((x) => x.id === f.stage)!.label : null, when ? `${f.by === "done" ? "" : "made "}${when}`.trim() : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** The Orders filter (Dec 2026, Jonah): one pop-up with the stage, made or finished, and a period or two dates. */
function OrdersFilter({ value, counts, onApply, onClose }: { value: OrderFilter; counts?: ShopOrderListDTO["counts"]; onApply: (f: OrderFilter) => void; onClose: () => void }) {
  const [f, setF] = useState(value);
  const set = (patch: Partial<OrderFilter>) => setF((x) => ({ ...x, ...patch }));
  const pill = (on: boolean, label: string, onClick: () => void, key: string) => (
    <button key={key} type="button" aria-pressed={on} onClick={onClick} className={cx("h-10 rounded-full border px-4 text-[14px] font-semibold transition", on ? "border-ink bg-ink text-canvas" : "border-line hover:bg-raised")}>{label}</button>
  );
  const head = "text-[12px] font-extrabold tracking-[0.06em] text-ink-muted uppercase";
  const field = "h-11 w-full rounded-control bg-raised px-3 text-[15px] focus:outline-none focus:ring-1 focus:ring-accent-text";
  return (
    <Modal open onClose={onClose} title="Filter orders" size="md">
      <div className="space-y-5">
        <section className="space-y-2">
          <p className={head}>Dates are for</p>
          <div className="grid grid-cols-2 gap-1 rounded-full bg-raised p-1">
            {(["made", "done"] as const).map((b) => (
              <button key={b} type="button" aria-pressed={f.by === b} onClick={() => set({ by: b })} className={cx("h-10 rounded-full text-[14px] font-bold", f.by === b ? "bg-ink text-canvas" : "text-ink-muted")}>{b === "made" ? "When it was made" : "When it was finished"}</button>
            ))}
          </div>
          {f.by === "done" ? <p className="text-[13px] text-ink-muted">Done orders only, by the day they finished.</p> : null}
        </section>
        <section className="space-y-2">
          <p className={head}>When</p>
          <div className="flex flex-wrap gap-2">{ORDER_PERIODS.map((x) => pill(f.period === x.id, x.label, () => set({ period: x.id }), x.id))}</div>
          {f.period === "custom" ? (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="space-y-1"><span className="block text-[13px] font-semibold">From</span><input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} className={field} /></label>
              <label className="space-y-1"><span className="block text-[13px] font-semibold">To</span><input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} className={field} /></label>
            </div>
          ) : null}
        </section>
        {f.by === "made" ? (
          <section className="space-y-2">
            <p className={head}>Stage</p>
            <div className="flex flex-wrap gap-2">{STAGE_CHOICES.map((x) => pill(f.stage === x.id, `${x.label}${x.id !== "all" && counts?.[x.id as ShopOrderStageDTO] ? ` · ${counts[x.id as ShopOrderStageDTO]}` : ""}`, () => set({ stage: x.id }), x.id))}</div>
          </section>
        ) : null}
        <div className="flex gap-2 border-t border-line pt-4">
          <Button onClick={() => setF(NO_FILTER)}>Clear</Button>
          <Button variant="primary" className="ml-auto" onClick={() => onApply(f)}>Show orders</Button>
        </div>
      </div>
    </Modal>
  );
}

export const OrdersApi = {
  list: (slug: string, q: { stage?: ShopOrderStageDTO | "all"; q?: string; before?: string } & OrderDatesQ) => api.get<Envelope<ShopOrderListDTO>>(`/api/shop-inbox/${slug}/orders`, { ...(q.stage && q.stage !== "all" ? { stage: q.stage } : {}), ...(q.q ? { q: q.q } : {}), ...(q.before ? { before: q.before } : {}), ...datesQuery(q) }),
  make: (slug: string, body: { conversationId: string; lines: { itemId?: string | null; name?: string; qty: number; price?: number; choice?: string[] }[]; note?: string }) => api.post<Envelope<ShopOrderInfoDTO>>(`/api/shop-inbox/${slug}/orders`, body),
  stage: (id: string, stage: ShopOrderStageDTO) => api.patch<Envelope<ShopOrderInfoDTO>>(`/api/shop-orders/${id}`, { stage }),
  cancel: (id: string) => api.post<Envelope<ShopOrderInfoDTO>>(`/api/shop-orders/${id}/cancel`),
  confirm: (id: string) => api.post<Envelope<ShopOrderInfoDTO>>(`/api/shop-orders/${id}/confirm`),
  complain: (id: string, body: { reason: string; details?: string }) => api.post<Envelope<{ received: boolean }>>(`/api/shop-orders/${id}/complaint`, body),
  mine: (before?: string) => api.get<Envelope<{ items: ShopOrderInfoDTO[]; hasMore: boolean }>>("/api/shop-orders", before ? { before } : undefined),
  /** a shop chat's next page of orders (Dec 2026) */
  inChat: (conversationId: string, before: string, size?: number) => api.get<Envelope<{ items: ShopOrderInfoDTO[]; hasMore: boolean }>>(`/api/conversations/${conversationId}/orders`, { before, ...(size ? { size: String(size) } : {}) }),
};

/** an order's stage as a pill read at a glance (Dec 2026): a coloured dot and its word */
export function StagePill({ stage }: { stage: ShopOrderStageDTO }) {
  const look: Record<ShopOrderStageDTO, { label: string; dot: string }> = {
    new: { label: "New", dot: "bg-accent-text" },
    packed: { label: "Packed", dot: "bg-accent2-text" },
    sent: { label: "On its way", dot: "bg-ink" },
    done: { label: "Received", dot: "bg-success" },
    cancelled: { label: "Cancelled", dot: "bg-danger" },
  };
  const x = look[stage];
  return (
    <span aria-label={`Stage: ${x.label}`} className={cx("inline-flex h-6 items-center gap-1.5 rounded-full bg-raised px-2.5 text-[12px] font-extrabold", stage === "cancelled" ? "text-danger" : "text-ink")}>
      <span className={cx("size-2 rounded-full", x.dot)} />
      {x.label}
    </span>
  );
}

/** "Today, 14:20", "Yesterday, 09:05", or "26 Dec" */
const whenMade = (iso: string) => {
  const d = new Date(iso);
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return days === 0 ? `Today, ${time}` : days === 1 ? `Yesterday, ${time}` : day(iso);
};
const itemsLine = (o: ShopOrderInfoDTO) => {
  const n = o.lines.reduce((k, l) => k + l.qty, 0);
  return `${n} ${n === 1 ? "item" : "items"} · ${o.lines.map((l) => withChoice(l.name, l.choice)).join(", ")}`;
};

/**
 * One order in a list (Dec 2026, redone for Jonah, as in the app): its number (the shop's list) or the shop's picture
 * (yours), who and what, when it was made, and on the right the total with its stage as a pill. The row opens the chat.
 */
function OrderRow({ o, mine, extra }: { o: ShopOrderInfoDTO; mine?: boolean; extra?: React.ReactNode }) {
  return (
    <Link href={`/messages/${o.conversationId}`} className="flex gap-3 px-4 py-3.5 transition hover:bg-raised/60 sm:px-5">
      {mine ? (
        <Avatar name={o.shop?.name ?? "Shop"} src={o.shop?.avatarUrl ?? null} size={46} />
      ) : (
        <span className="flex size-[46px] shrink-0 flex-col items-center justify-center rounded-[14px] bg-raised leading-none">
          <span className="text-[9px] font-bold tracking-wide text-ink-muted">ORDER</span>
          <span className="mt-0.5 text-[15px] font-extrabold">#{o.number}</span>
        </span>
      )}
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="block truncate text-[15px] font-extrabold">{mine ? (o.shop?.name ?? "A shop") : o.buyerName}</span>
        <span className="block truncate text-[13.5px]">{itemsLine(o)}</span>
        <span className="block truncate text-[12.5px] text-ink-muted">{mine ? `Order #${o.number} · ${whenMade(o.createdAt)}` : whenMade(o.createdAt)}</span>
        {extra}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-2">
        <span className={cx("font-mono text-[16px] font-bold", o.stage === "cancelled" && "text-ink-muted line-through")}>{naira(o.total)}</span>
        <StagePill stage={o.stage} />
      </span>
    </Link>
  );
}

/** its stage as a row of steps (New · Packed · Sent · Done), the current one filled; Cancelled on its own */
export function OrderSteps({ stage }: { stage: ShopOrderStageDTO }) {
  if (stage === "cancelled") return <span className="rounded-full bg-danger/10 px-2.5 py-0.5 text-[12px] font-bold text-danger">Cancelled</span>;
  const at = STEPS.indexOf(stage);
  return (
    <span className="flex flex-wrap items-center gap-1 text-[12px] font-semibold">
      {STEPS.map((s, i) => (
        <span key={s} className={cx("rounded-full px-2 py-0.5", i <= at ? "bg-ink text-canvas" : "bg-raised text-ink-muted")}>{shopOrderStageName(s)}</span>
      ))}
    </span>
  );
}

/** where an order is, as a track (Dec 2026): New, Packed, Sent, Received, dots joined by a line, the reached ones filled */
export function OrderTrack({ stage }: { stage: ShopOrderStageDTO }) {
  if (stage === "cancelled") return <p className="flex items-center gap-2 rounded-[12px] bg-raised px-3 py-2 text-[14px] font-bold text-danger"><Icon name="x" size={14} /> Cancelled</p>;
  const at = STEPS.indexOf(stage);
  const names = ["New", "Packed", "Sent", "Received"];
  return (
    <div aria-label={`Stage: ${names[at]}`} className="space-y-1.5">
      <div className="flex items-center">
        {STEPS.map((s, i) => (
          <span key={s} className={cx("flex items-center", i > 0 && "flex-1")}>
            {i ? <span className={cx("h-0.5 flex-1", i <= at ? "bg-ink" : "bg-line")} /> : null}
            <span className={cx("size-3.5 shrink-0 rounded-full border-2", i <= at ? "border-ink bg-ink" : "border-line bg-surface")} />
          </span>
        ))}
      </div>
      <div className="flex justify-between text-[12px]">
        {names.map((n, i) => <span key={n} className={cx(i === at ? "font-extrabold" : "font-medium", i <= at ? "text-ink" : "text-ink-muted")}>{n}</span>)}
      </div>
    </div>
  );
}

/**
 * An order (Dec 2026, redone for Jonah), as in the app: its number, who and when, the total, what's in it, the note,
 * where it is on a track, and one full-width button for the next step (Mark as packed, Mark as sent; the buyer's
 * Product received), with Cancel and Problem with this order behind the ⋯ beside it.
 */
export function OrderCard({ order, onChanged }: { order: ShopOrderInfoDTO; onChanged?: (o: ShopOrderInfoDTO) => void; compact?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const [menu, setMenu] = useState(false);
  const act = async (run: () => Promise<{ data: ShopOrderInfoDTO }>, done: string) => {
    setBusy(true);
    try {
      const r = await run();
      onChanged?.(r.data);
      toast(done, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const next = order.next[0];
  const main = order.canConfirm
    ? { label: SHOP_ORDER_RECEIVED, run: () => void act(() => OrdersApi.confirm(order.id), "Thanks! The order is done.") }
    : next
      ? { label: next === "done" ? "Confirm it arrived" : `Mark as ${shopOrderStageName(next).toLowerCase()}`, run: () => void act(() => OrdersApi.stage(order.id, next), `Order #${order.number} is ${next === "done" ? "done" : shopOrderStageName(next).toLowerCase()}`) }
      : null;
  const more = [
    ...(order.canCancel ? [{ label: "Cancel order", danger: true, run: () => window.confirm(`Cancel order #${order.number}?`) && void act(() => OrdersApi.cancel(order.id), `Order #${order.number} cancelled`) }] : []),
    ...(order.side === "buyer" ? [{ label: "Problem with this order", danger: false, run: () => setProblem(true) }] : []),
  ];
  const hint =
    order.side === "shop" && order.stage === "sent" && !order.next.includes("done") && order.closesAt
      ? `Waiting for the buyer to tap ${SHOP_ORDER_RECEIVED}. If they don't, you can confirm it yourself from ${new Date(order.closesAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}.`
      : order.canConfirm
        ? "Tap it when the product arrives."
        : order.stage === "done" && order.doneBy
          ? order.doneBy === "buyer" ? "The buyer received it." : order.doneBy === "auto" ? "Closed by itself 2 weeks after it was sent." : "Confirmed by the shop after 3 days with no answer."
          : order.stage === "cancelled"
            ? `Cancelled by ${order.cancelledBy === "buyer" ? "the buyer" : "the shop"}.`
            : order.side === "buyer" && !order.canCancel
              ? "The shop has started on it. Message them to change or cancel it."
              : null;
  return (
    <div className="w-full overflow-hidden rounded-[20px] border border-line bg-surface text-ink">
      <div className="flex items-start gap-3 p-4 pb-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-raised"><Icon name="bag" size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-extrabold">Order #{order.number}</span>
          <span className="block truncate text-[13px] text-ink-muted">{order.side === "shop" ? order.buyerName : (order.shop?.name ?? "The shop")} · {day(order.createdAt)}</span>
        </span>
        <span className="text-right">
          <span className="block text-[12px] text-ink-muted">Total</span>
          <span className="font-mono text-[18px] font-bold">{naira(order.total)}</span>
        </span>
      </div>
      <ul className="mx-4 divide-y divide-line border-y border-line">
        {order.lines.map((l, i) => (
          <li key={i} className="flex items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">{withChoice(l.name, l.choice)}</span>
              <span className="block text-[13px] text-ink-muted">{l.qty} × {naira(l.price)}</span>
            </span>
            <span className="font-mono text-[15px] font-semibold">{naira(l.qty * l.price)}</span>
          </li>
        ))}
      </ul>
      <div className="space-y-3.5 p-4">
        {order.note ? <p className="flex gap-2 rounded-[12px] bg-raised p-2.5 text-[14px]"><Icon name="edit" size={14} className="mt-0.5 shrink-0 text-ink-muted" /> {order.note}</p> : null}
        <OrderTrack stage={order.stage} />
        {main || more.length ? (
          <div className="relative flex gap-2">
            {main ? <Button variant="primary" className="h-12 flex-1 text-[15px]" loading={busy} onClick={main.run}>{main.label}</Button> : <span className="flex-1" />}
            {more.length ? (
              <>
                <button type="button" aria-label={`More for order ${order.number}`} aria-expanded={menu} onClick={() => setMenu((m) => !m)} className="grid size-12 shrink-0 place-items-center rounded-full border border-line hover:bg-raised"><Icon name="more" size={18} /></button>
                {menu ? (
                  <>
                    <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 cursor-default" onClick={() => setMenu(false)} />
                    <ul className="absolute right-0 bottom-14 z-40 w-56 overflow-hidden rounded-[16px] bg-surface p-1.5 shadow-lg ring-1 ring-line">
                      {more.map((m) => (
                        <li key={m.label}><button type="button" onClick={() => (setMenu(false), m.run())} className={cx("w-full rounded-[10px] px-3 py-2 text-left text-[14px] font-semibold hover:bg-raised", m.danger && "text-danger")}>{m.label}</button></li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
        {hint ? <p className="text-[13px] text-ink-muted">{hint}</p> : null}
        {order.side === "buyer" ? <p className="text-[12px] text-ink-muted">You pay the shop directly. Klique doesn&apos;t take the payment.</p> : null}
      </div>
      {problem ? <OrderProblem order={order} onClose={() => setProblem(false)} /> : null}
    </div>
  );
}

const ORDER_PROBLEMS = [
  { id: "not_received", label: "It didn't arrive" },
  { id: "not_as_described", label: "It's not what was agreed" },
  { id: "other", label: "Something else" },
];

/** "Problem with this order": to Klique, with the order attached (the same as a purchase complaint). */
function OrderProblem({ order, onClose }: { order: ShopOrderInfoDTO; onClose: () => void }) {
  const toast = useToast();
  const [why, setWhy] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await OrdersApi.complain(order.id, { reason: why, details: details.trim() || undefined });
      toast("Sent. Klique will tell you what happens.", "success");
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} title="Problem with this order" size="sm">
      <div className="space-y-3">
        <p className="text-[14px] text-ink-muted">Order #{order.number}{order.shop ? ` from ${order.shop.name}` : ""}. Klique looks at it and tells you what happens. You paid the shop directly, so Klique can&apos;t refund it, but it can act on the shop.</p>
        <div className="flex flex-wrap gap-2">
          {ORDER_PROBLEMS.map((r) => (
            <button key={r.id} type="button" aria-pressed={why === r.id} onClick={() => setWhy(r.id)} className={cx("h-8 rounded-full border px-3 text-[13px] font-semibold", why === r.id ? "border-ink bg-ink text-canvas" : "border-line hover:bg-raised")}>{r.label}</button>
          ))}
        </div>
        <textarea value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)} placeholder="What happened (optional)" className="min-h-20 w-full rounded-control bg-raised p-3 text-[14px] focus:outline-none focus:ring-1 focus:ring-accent-text" />
        <Button variant="primary" disabled={!why || busy} loading={busy} onClick={() => void send()}>Send to Klique</Button>
      </div>
    </Modal>
  );
}

/** a line of an order: what's typed, and the product it matches when one is picked (its options and price) */
type Line = { key: number; itemId: string | null; name: string; qty: number; price: string; groups?: ShopOptionGroup[]; choice?: (string | null)[] };
const blank = (key: number): Line => ({ key, itemId: null, name: "", qty: 1, price: "" });

/**
 * Make an order in a buyer's chat (Dec 2026, redone): each line is a product's name typed in, with the shop's matching
 * products shown as you type (picking one fills its price and asks for its options); a name nothing matches is used
 * as it is. How many and the price each sit under it, then a note and the total.
 */
export function MakeOrder({ slug, conversationId, onClose, onMade }: { slug: string; conversationId: string; onClose: () => void; onMade: () => void }) {
  const toast = useToast();
  const shop = useApi(() => CommunityService.shop(slug), [slug], { key: `shop:${slug}` });
  const physical = (shop.data?.items ?? []).filter((x) => x.kind !== "digital" && !x.hidden);
  const [lines, setLines] = useState<Line[]>([blank(1)]);
  const [focus, setFocus] = useState<number | null>(1);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const filled = lines.filter((l) => l.name.trim());
  const total = filled.reduce((n, l) => n + l.qty * (Number(l.price) || 0), 0);
  const missing = filled.map((l) => (l.groups?.length ? toPick(l.groups, l.choice ?? []) : null)).find(Boolean) ?? null;
  const put = (key: number, patch: Partial<Line>) => setLines((x) => x.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const matches = (q: string) => {
    const w = q.trim().toLowerCase();
    return w ? physical.filter((x) => x.name.toLowerCase().includes(w)).slice(0, 6) : [];
  };
  const make = async () => {
    setBusy(true);
    try {
      await OrdersApi.make(slug, { conversationId, lines: filled.map((l) => ({ itemId: l.itemId, name: l.name.trim(), qty: l.qty, price: Number(l.price) || 0, ...(l.groups?.length ? { choice: l.choice as string[] } : {}) })), note: note.trim() || undefined });
      toast("Order made. The buyer can see it in Orders at the top of the chat.", "success");
      onMade();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const input = "h-11 w-full rounded-control bg-raised px-3 text-[15px] focus:outline-none focus:ring-1 focus:ring-accent-text";
  return (
    <Modal open onClose={onClose} title="Make an order" description="What you've agreed with the buyer. They pay you directly; Klique doesn't take the payment." size="md">
      <div className="flex min-h-[min(34rem,70dvh)] flex-col gap-4">
        <ol className="space-y-3">
          {lines.map((l, n) => {
            const found = focus === l.key && !l.itemId ? matches(l.name) : [];
            return (
              <li key={l.key} className="space-y-2.5 rounded-[16px] border border-line p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-extrabold tracking-[0.06em] text-ink-muted uppercase">Product {lines.length > 1 ? n + 1 : ""}</span>
                  {lines.length > 1 ? <button type="button" aria-label={`Remove ${l.name || "this product"}`} onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))} className="text-[13px] font-semibold text-ink-muted hover:text-ink">Remove</button> : null}
                </div>
                <div className="relative">
                  <input
                    aria-label="Product name"
                    value={l.name}
                    maxLength={120}
                    placeholder="Type the product's name"
                    autoFocus={n === 0}
                    onFocus={() => setFocus(l.key)}
                    onBlur={() => setTimeout(() => setFocus((f) => (f === l.key ? null : f)), 150)}
                    onChange={(e) => put(l.key, { name: e.target.value, itemId: null, groups: undefined, choice: undefined })}
                    className={input}
                  />
                  {l.itemId ? <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[12px] font-semibold text-ink-muted">From your shop</span> : null}
                  {/* the shop's products with that name, as they type; none: the typed name is used */}
                  {found.length ? (
                    <ul role="listbox" className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-[14px] border border-line bg-surface shadow-lg">
                      {found.map((x) => (
                        <li key={x.id}>
                          <button type="button" role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={() => (put(l.key, { itemId: x.id, name: x.name, price: String(choicePrice(x, null)), ...(x.options?.groups?.length ? { groups: x.options.groups, choice: x.options.groups.map(() => null) } : { groups: undefined, choice: undefined }) }), setFocus(null))} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-raised">
                            <span className="size-9 shrink-0 overflow-hidden rounded-[8px] bg-raised">{x.images[0] ? <img src={cdn(x.images[0].split("#")[0], { w: 80 })} alt="" className="size-full object-cover" /> : null}</span>
                            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{x.name}</span>
                            <span className="shrink-0 font-mono text-[13px] text-ink-muted">{money(choicePrice(x, null), x.currency)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                {/* its size and colour: the price follows what's picked */}
                {l.groups?.length ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {l.groups.map((g, gi) => (
                      <select key={g.name} aria-label={g.name} value={l.choice?.[gi] ?? ""} onChange={(e) => { const choice = (l.choice ?? []).map((c, j) => (j === gi ? e.target.value || null : c)); const it = physical.find((x) => x.id === l.itemId); put(l.key, { choice, ...(it ? { price: String(choicePrice(it, choice)) } : {}) }); }} className={input}>
                        <option value="">{g.name}…</option>
                        {g.values.map((v) => <option key={v.label} value={v.label}>{v.label}</option>)}
                      </select>
                    ))}
                  </div>
                ) : null}
                <div className="grid grid-cols-[auto_1fr] gap-3">
                  <label className="space-y-1">
                    <span className="block text-[13px] font-semibold">How many</span>
                    <span className="flex h-11 items-center rounded-control bg-raised">
                      <button type="button" aria-label="One less" onClick={() => put(l.key, { qty: Math.max(1, l.qty - 1) })} className="grid h-11 w-10 place-items-center text-[18px] font-bold">−</button>
                      <input aria-label="How many" inputMode="numeric" value={String(l.qty)} onChange={(e) => put(l.key, { qty: Math.max(1, Math.min(999, Number(e.target.value.replace(/\D/g, "")) || 1)) })} className="w-10 bg-transparent text-center text-[15px] font-semibold focus:outline-none" />
                      <button type="button" aria-label="One more" onClick={() => put(l.key, { qty: Math.min(999, l.qty + 1) })} className="grid h-11 w-10 place-items-center text-[18px] font-bold">+</button>
                    </span>
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[13px] font-semibold">Price each (₦)</span>
                    <input inputMode="numeric" value={l.price} placeholder="0" onChange={(e) => put(l.key, { price: e.target.value.replace(/\D/g, "").slice(0, 9) })} className={input} />
                  </label>
                </div>
              </li>
            );
          })}
        </ol>
        {lines.length < SHOP_ORDER_LINES_MAX ? (
          <button type="button" onClick={() => { const key = Math.max(...lines.map((l) => l.key)) + 1; setLines((x) => [...x, blank(key)]); setFocus(key); }} className="inline-flex h-10 items-center gap-1.5 self-start rounded-full border border-line px-4 text-[14px] font-bold hover:bg-raised"><Icon name="plus" size={14} /> Add another product</button>
        ) : null}
        <label className="space-y-1">
          <span className="block text-[13px] font-semibold">Note (optional)</span>
          <textarea value={note} maxLength={500} placeholder="Like “Paid on delivery · Lekki”" onChange={(e) => setNote(e.target.value)} className="min-h-20 w-full rounded-control bg-raised p-3 text-[15px] focus:outline-none focus:ring-1 focus:ring-accent-text" />
        </label>
        <div className="mt-auto flex items-center gap-3 border-t border-line pt-4">
          <span>
            <span className="block text-[12px] text-ink-muted">Total</span>
            <span className="font-mono text-[18px] font-bold">{naira(total)}</span>
          </span>
          {missing ? <span className="text-[13px] text-danger">{missing}</span> : null}
          <Button variant="primary" className="ml-auto" loading={busy} disabled={!filled.length || !!missing} onClick={() => void make()}>Make the order</Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * A chat's orders (Dec 2026, Jonah), behind the Orders button at its top, for the buyer and the shop: every order in
 * the chat, newest first, scrolling; the buyer follows each one and taps Product received, the shop moves them on
 * and makes a new one with New order at the top.
 */
export function ChatOrders({ orders, side, onClose, onChanged, onNew, conversationId, more = false }: { orders: ShopOrderInfoDTO[]; side: "shop" | "buyer"; onClose: () => void; onChanged: () => void; onNew?: () => void; /** for "See more" (Dec 2026): the chat, and whether there's more past the first page */ conversationId?: string; more?: boolean }) {
  // older pages, kept as the first page refreshes (an order moved on reloads the chat)
  const [older, setOlder] = useState<ShopOrderInfoDTO[]>([]);
  const [hasMore, setHasMore] = useState<boolean | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const toast = useToast();
  // the first page as it is now, then every older one seen so far, newest first: a new order pushing one off the first
  // page keeps it here (it was seen), so nothing goes missing between the pages
  useEffect(() => {
    if (older.length) setOlder((l) => [...l.filter((x) => !orders.some((o) => o.id === x.id)), ...orders.filter((o) => !l.some((x) => x.id === o.id))]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders]);
  // the chat's orders changed (an order moved on, by either side): the older pages already showing are fetched again
  // in one go, so every one on screen shows its stage now, not only the first page's
  useEffect(() => {
    const first = orders[orders.length - 1];
    if (!older.length || !conversationId || !first) return;
    const cut = `${first.createdAt}|${first.id}`;
    let live = true;
    void (async () => {
      try {
        const r = (await OrdersApi.inChat(conversationId, cut, older.length)).data;
        if (live) setOlder((l) => l.map((x) => r.items.find((y) => y.id === x.id) ?? x));
      } catch {
        /* the next change tries again */
      }
    })();
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders]);
  const shown = [...orders, ...older.filter((x) => !orders.some((o) => o.id === x.id))].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const canMore = (hasMore ?? more) && !!conversationId;
  const loadMore = async () => {
    const last = shown[shown.length - 1];
    if (!last || !conversationId || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = (await OrdersApi.inChat(conversationId, `${last.createdAt}|${last.id}`)).data;
      setOlder((l) => [...l, ...r.items.filter((x) => !l.some((y) => y.id === x.id))]);
      setHasMore(r.hasMore);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setLoadingMore(false);
  };
  return (
    <Modal open onClose={onClose} title="Orders" description={side === "shop" ? "Every order in this chat, newest first." : "What you've ordered here and how far each one has got."} size="md">
      <div className="space-y-3">
        {/* the shop's New order at the top (Dec 2026, Jonah): never a scroll past every old order to make one */}
        {onNew ? <Button variant="primary" className="w-full" onClick={onNew}><Icon name="plus" size={14} /> New order</Button> : null}
        {shown.length ? shown.map((o) => <OrderCard key={o.id} order={o} onChanged={(next) => (setOlder((l) => l.map((x) => (x.id === next.id ? next : x))), onChanged())} />) : <p className="text-[14px] text-ink-muted">No orders in this chat yet.</p>}
        {/* the next page, under the rest (the place you're at stays put; New order stays at the top) */}
        {canMore ? <Button size="sm" className="w-full" loading={loadingMore} onClick={() => void loadMore()}>See more</Button> : null}
      </div>
    </Modal>
  );
}

/** The shop's Orders tab: by stage, searchable by buyer or #number, newest first, a page at a time. */
export function ShopOrdersTab({ slug }: { slug: string }) {
  // the filter (Dec 2026): stage, made or finished, and when, all in one pop-up
  const [filter, setFilter] = useState<OrderFilter>(NO_FILTER);
  const [filtering, setFiltering] = useState(false);
  const stage = filter.by === "done" ? "all" : filter.stage;
  const dates = { by: filter.by, ...orderPeriodDays(filter.period, { from: filter.from, to: filter.to }) };
  const fkey = `${stage}:${dates.by}:${dates.from ?? ""}:${dates.to ?? ""}`;
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim());
  const list = useApi(() => OrdersApi.list(slug, { stage, q: dq || undefined, ...dates }), [slug, fkey, dq], { key: `shop-orders:${slug}:${fkey}:${dq}`, keepPrevious: true });
  const on = filterWords(filter);
  const csv = `/api/shop-inbox/${slug}/orders?${new URLSearchParams({ csv: "1", ...(stage !== "all" ? { stage } : {}), ...datesQuery(dates) }).toString()}`;
  // another of you (or the buyer) moved an order: the list follows (every order step is a chat line, so a "dm" event)
  useRealtimeEvent(() => void list.reload(), { filter: (e) => e.type === "dm", debounceMs: 800 });
  const [more, setMore] = useState<ShopOrderInfoDTO[]>([]);
  const [moreLeft, setMoreLeft] = useState<boolean | null>(null);
  const [paged, setPaged] = useState(`${fkey}:${dq}`);
  if (paged !== `${fkey}:${dq}`) {
    setPaged(`${fkey}:${dq}`);
    setMore([]);
    setMoreLeft(null);
  }
  const d = list.data;
  const items = [...(d?.items ?? []), ...more.filter((m) => !d?.items.some((x) => x.id === m.id))];
  const loadMore = async () => {
    const last = items[items.length - 1];
    if (!last) return;
    const r = await OrdersApi.list(slug, { stage, q: dq || undefined, before: `${last.createdAt}|${last.id}`, ...dates });
    setMore((x) => [...x, ...r.data.items]);
    setMoreLeft(r.data.hasMore);
  };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="space-y-2 px-4 pt-3 sm:px-5">
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by buyer or #number" aria-label="Search orders" className="h-10 min-w-0 flex-1 rounded-control bg-raised px-3 text-[15px] focus:outline-none focus:ring-1 focus:ring-accent-text" />
          <button type="button" onClick={() => setFiltering(true)} aria-label={on ? `Filter: ${on}` : "Filter"} className={cx("relative inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[14px] font-semibold", on ? "border-ink" : "border-line hover:bg-raised")}>
            <Icon name="sliders" size={15} /> Filter
            {on ? <span className="absolute -top-1 -right-1 size-2.5 rounded-full bg-ink ring-2 ring-canvas" /> : null}
          </button>
          {/* the orders shown, for accounting (Dec 2026) */}
          <a href={csv} className="inline-flex h-10 shrink-0 items-center rounded-full border border-line px-3 text-[13px] font-semibold hover:bg-raised">CSV</a>
        </div>
        {on ? (
          <p className="flex items-center gap-2 text-[13px]">
            <span className="font-semibold">{on}</span>
            <button type="button" onClick={() => setFilter(NO_FILTER)} className="text-ink-muted underline hover:text-ink">Clear</button>
          </p>
        ) : null}
      </div>
      {filtering ? <OrdersFilter value={filter} counts={d?.counts} onClose={() => setFiltering(false)} onApply={(f) => (setFilter(f), setFiltering(false))} /> : null}
      {list.loading && !d ? (
        <RowSkeleton rows={5} />
      ) : list.error && !d ? (
        <ErrorState message={list.error} onRetry={list.reload} />
      ) : !items.length ? (
        dq || on ? (
          // a filter or a search that matches nothing: says so, and clears in one click
          <EmptyState icon="search" title={dq ? `No orders match “${dq}”` : "No orders match this filter"} action={<Button size="sm" onClick={() => (setFilter(NO_FILTER), setQ(""))}>Clear</Button>}>Try another name or number, or a wider date.</EmptyState>
        ) : (
          <EmptyState icon="bag" title="No orders yet">When you agree a sale in a buyer&apos;s chat, click Order at the top of the chat to make one.</EmptyState>
        )
      ) : (
        <ul className="divide-y divide-line [&>li>a]:pl-4">
          {items.map((o) => (
            // the whole row opens the buyer's chat (Dec 2026, Jonah); the order moves along there
            <li key={o.id}><OrderRow o={o} /></li>
          ))}
        </ul>
      )}
      {(moreLeft ?? d?.hasMore) ? <div className="flex justify-center p-4"><Button size="sm" onClick={() => void loadMore()}>Load more</Button></div> : null}
    </div>
  );
}

/** Your orders from every shop, with My purchases: each one's shop, what's in it, the amount and its stage. */
export function MyOrders({ empty }: { /** shown on its own (My purchases → Orders): say so when there are none */ empty?: boolean } = {}) {
  const list = useApi(() => OrdersApi.mine(), [], { key: "my-orders" });
  const [more, setMore] = useState<ShopOrderInfoDTO[]>([]);
  const [moreLeft, setMoreLeft] = useState<boolean | null>(null);
  const items = [...(list.data?.items ?? []), ...more];
  if (!items.length && empty && !list.data) return list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : <RowSkeleton rows={3} />;
  if (!items.length) return empty && list.data ? <EmptyState icon="bag" title="No orders yet">When a shop makes an order for you in its chat, it shows here with where it&apos;s up to.</EmptyState> : null;
  const replace = (o: ShopOrderInfoDTO) => {
    list.setData((x) => (x ? { ...x, items: x.items.map((y) => (y.id === o.id ? o : y)) } : x));
    setMore((x) => x.map((y) => (y.id === o.id ? o : y)));
  };
  return (
    <section className="space-y-3">
      <h2 className="text-[17px] font-extrabold">Orders</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-[18px] border border-line bg-surface">
        {items.map((o) => (
          <li key={o.id}>
            <OrderRow
              o={o}
              mine
              extra={
                // on its way: confirm it right here too
                o.canConfirm ? (
                  <span className="block pt-1.5" onClick={(e) => (e.preventDefault(), e.stopPropagation())}>
                    <Button size="sm" variant="primary" onClick={() => void OrdersApi.confirm(o.id).then((r) => replace(r.data))}>{SHOP_ORDER_RECEIVED}</Button>
                  </span>
                ) : null
              }
            />
          </li>
        ))}
      </ul>
      {(moreLeft ?? list.data?.hasMore) ? <Button size="sm" onClick={() => void OrdersApi.mine(items.length ? `${items[items.length - 1].createdAt}|${items[items.length - 1].id}` : undefined).then((r) => (setMore((x) => [...x, ...r.data.items]), setMoreLeft(r.data.hasMore)))}>Load more</Button> : null}
    </section>
  );
}
