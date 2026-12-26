"use client";

import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
import { choicePrice, money, SHOP_ORDER_LINES_MAX, SHOP_ORDER_RECEIVED, shopOrderStageName, toPick, withChoice, type ShopOptionGroup } from "@/lib/shop";
import { cdn } from "@/lib/cdn";
import type { Envelope, ShopOrderInfoDTO, ShopOrderListDTO, ShopOrderStageDTO } from "@/lib/types";

const api = new ApiClient();
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const STEPS: ShopOrderStageDTO[] = ["new", "packed", "sent", "done"];

export const OrdersApi = {
  list: (slug: string, q: { stage?: ShopOrderStageDTO | "all"; q?: string; before?: string }) => api.get<Envelope<ShopOrderListDTO>>(`/api/shop-inbox/${slug}/orders`, { ...(q.stage && q.stage !== "all" ? { stage: q.stage } : {}), ...(q.q ? { q: q.q } : {}), ...(q.before ? { before: q.before } : {}) }),
  make: (slug: string, body: { conversationId: string; lines: { itemId?: string | null; name?: string; qty: number; price?: number; choice?: string[] }[]; note?: string }) => api.post<Envelope<ShopOrderInfoDTO>>(`/api/shop-inbox/${slug}/orders`, body),
  stage: (id: string, stage: ShopOrderStageDTO) => api.patch<Envelope<ShopOrderInfoDTO>>(`/api/shop-orders/${id}`, { stage }),
  cancel: (id: string) => api.post<Envelope<ShopOrderInfoDTO>>(`/api/shop-orders/${id}/cancel`),
  confirm: (id: string) => api.post<Envelope<ShopOrderInfoDTO>>(`/api/shop-orders/${id}/confirm`),
  complain: (id: string, body: { reason: string; details?: string }) => api.post<Envelope<{ received: boolean }>>(`/api/shop-orders/${id}/complaint`, body),
  mine: (before?: string) => api.get<Envelope<{ items: ShopOrderInfoDTO[]; hasMore: boolean }>>("/api/shop-orders", before ? { before } : undefined),
};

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

/**
 * An order as a card (Dec 2026): its number, what's in it, the amount and its stage. The shop moves it on or cancels
 * it; the buyer can cancel while it's New. Payment is between them, outside Klique.
 */
export function OrderCard({ order, onChanged, compact }: { order: ShopOrderInfoDTO; onChanged?: (o: ShopOrderInfoDTO) => void; compact?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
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
  return (
    <div className="w-full space-y-2.5 rounded-[18px] border border-line bg-surface p-3.5 text-ink">
      <div className="flex items-center gap-2">
        <Icon name="bag" size={16} />
        <span className="font-bold">Order #{order.number}</span>
        <span className="ml-auto font-mono text-[15px] font-bold">{naira(order.total)}</span>
      </div>
      {!compact ? (
        <ul className="space-y-1 text-[13px]">
          {order.lines.map((l, i) => (
            <li key={i} className="flex gap-2">
              <span className="min-w-0 flex-1 truncate">{withChoice(l.name, l.choice)} × {l.qty}</span>
              <span className="font-mono text-ink-muted">{naira(l.qty * l.price)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {order.note && !compact ? <p className="text-[13px] text-ink-muted">{order.note}</p> : null}
      <OrderSteps stage={order.stage} />
      {order.stage === "cancelled" ? <p className="text-[12px] text-ink-muted">Cancelled by {order.cancelledBy === "buyer" ? "the buyer" : "the shop"}</p> : null}
      {/* the buyer has it: Product received makes it Done */}
      {order.canConfirm ? (
        <div className="space-y-1.5">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void act(() => OrdersApi.confirm(order.id), "Thanks! The order is done.")}>{SHOP_ORDER_RECEIVED}</Button>
          <p className="text-[12px] text-ink-muted">Tap it when the product arrives.</p>
        </div>
      ) : null}
      {/* the shop's side of a sent order: the buyer confirms it; the shop may, 3 days on */}
      {order.side === "shop" && order.stage === "sent" && !order.next.includes("done") && order.closesAt ? <p className="text-[12px] text-ink-muted">Waiting for the buyer to tap {SHOP_ORDER_RECEIVED}. If they don&apos;t, you can confirm it yourself from {new Date(order.closesAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}.</p> : null}
      {order.stage === "done" && order.doneBy ? <p className="text-[12px] text-ink-muted">{order.doneBy === "buyer" ? "The buyer received it" : order.doneBy === "auto" ? "Closed by itself 2 weeks after it was sent" : "Confirmed by the shop after 3 days with no answer"}</p> : null}
      {order.next.length || order.canCancel ? (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {order.next.slice(0, 1).map((s) => (
            <Button key={s} size="sm" variant="primary" disabled={busy} onClick={() => void act(() => OrdersApi.stage(order.id, s), `Order #${order.number} is ${shopOrderStageName(s)}`)}>
              {s === "done" ? "Confirm it arrived" : `Mark ${shopOrderStageName(s).toLowerCase()}`}
            </Button>
          ))}
          {order.canCancel ? (
            <Button size="sm" disabled={busy} onClick={() => window.confirm(`Cancel order #${order.number}?`) && void act(() => OrdersApi.cancel(order.id), `Order #${order.number} cancelled`)}>Cancel</Button>
          ) : null}
        </div>
      ) : order.side === "buyer" && order.stage !== "done" && order.stage !== "cancelled" ? (
        <p className="text-[12px] text-ink-muted">The shop has started on it. Message them to change or cancel it.</p>
      ) : null}
      {order.side === "buyer" ? (
        <p className="text-[12px] text-ink-muted">
          You pay the shop directly. Klique doesn&apos;t take the payment.{" "}
          <button type="button" onClick={() => setProblem(true)} className="font-semibold text-ink underline">Problem with this order</button>
        </p>
      ) : null}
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
 * and makes a new one at the bottom.
 */
export function ChatOrders({ orders, side, onClose, onChanged, onNew }: { orders: ShopOrderInfoDTO[]; side: "shop" | "buyer"; onClose: () => void; onChanged: () => void; onNew?: () => void }) {
  return (
    <Modal open onClose={onClose} title="Orders" description={side === "shop" ? "Every order in this chat, newest first." : "What you've ordered here and how far each one has got."} size="md">
      <div className="space-y-3">
        {orders.length ? orders.map((o) => <OrderCard key={o.id} order={o} onChanged={onChanged} />) : <p className="text-[14px] text-ink-muted">No orders in this chat yet.</p>}
        {onNew ? <Button variant="primary" className="w-full" onClick={onNew}><Icon name="plus" size={14} /> New order</Button> : null}
      </div>
    </Modal>
  );
}

/** The shop's Orders tab: by stage, searchable by buyer or #number, newest first, a page at a time. */
export function ShopOrdersTab({ slug }: { slug: string }) {
  const router = useRouter();
  const [stage, setStage] = useState<ShopOrderStageDTO | "all">("all");
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim());
  const list = useApi(() => OrdersApi.list(slug, { stage, q: dq || undefined }), [slug, stage, dq], { key: `shop-orders:${slug}:${stage}:${dq}`, keepPrevious: true });
  // another of you (or the buyer) moved an order: the list follows (every order step is a chat line, so a "dm" event)
  useRealtimeEvent(() => void list.reload(), { filter: (e) => e.type === "dm", debounceMs: 800 });
  const [more, setMore] = useState<ShopOrderInfoDTO[]>([]);
  const [moreLeft, setMoreLeft] = useState<boolean | null>(null);
  const [paged, setPaged] = useState(`${stage}:${dq}`);
  if (paged !== `${stage}:${dq}`) {
    setPaged(`${stage}:${dq}`);
    setMore([]);
    setMoreLeft(null);
  }
  const d = list.data;
  const items = [...(d?.items ?? []), ...more.filter((m) => !d?.items.some((x) => x.id === m.id))];
  const replace = (o: ShopOrderInfoDTO) => {
    list.setData((x) => (x ? { ...x, items: x.items.map((y) => (y.id === o.id ? o : y)) } : x));
    setMore((x) => x.map((y) => (y.id === o.id ? o : y)));
  };
  const loadMore = async () => {
    const last = items[items.length - 1];
    if (!last) return;
    const r = await OrdersApi.list(slug, { stage, q: dq || undefined, before: last.createdAt });
    setMore((x) => [...x, ...r.data.items]);
    setMoreLeft(r.data.hasMore);
  };
  const chip = (k: ShopOrderStageDTO | "all", label: string, n?: number) => (
    <button key={k} type="button" onClick={() => setStage(k)} aria-pressed={stage === k} className={cx("h-8 shrink-0 rounded-full px-3 text-[13px] font-semibold", stage === k ? "bg-ink text-canvas" : "bg-raised text-ink hover:bg-line")}>
      {label}{n ? ` ${n}` : ""}
    </button>
  );
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex gap-2 overflow-x-auto px-4 pt-3 sm:px-5">
        {chip("all", "All")}
        {chip("new", "New", d?.counts.new)}
        {chip("packed", "Packed", d?.counts.packed)}
        {chip("sent", "Sent", d?.counts.sent)}
        {chip("done", "Done", d?.counts.done)}
        {chip("cancelled", "Cancelled", d?.counts.cancelled)}
      </div>
      <div className="px-4 pt-3 sm:px-5">
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by buyer or #number" aria-label="Search orders" className="h-9 min-w-0 flex-1 rounded-control bg-raised px-3 text-[15px] focus:outline-none focus:ring-1 focus:ring-accent-text" />
          {/* every order, for accounting (Dec 2026) */}
          <a href={`/api/shop-inbox/${slug}/orders?csv=1`} className="inline-flex h-9 shrink-0 items-center rounded-full border border-line px-3 text-[13px] font-semibold hover:bg-raised">Download CSV</a>
        </div>
      </div>
      {list.loading && !d ? (
        <RowSkeleton rows={5} />
      ) : list.error && !d ? (
        <ErrorState message={list.error} onRetry={list.reload} />
      ) : !items.length ? (
        <EmptyState icon="bag" title={dq || stage !== "all" ? "No orders here" : "No orders yet"}>Make an order from a buyer&apos;s chat: tap Order at the top of the chat.</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((o) => (
            // the whole row opens the buyer's chat (Dec 2026, Jonah)
            <li key={o.id} onClick={() => router.push(`/messages/${o.conversationId}`)} className="flex cursor-pointer flex-wrap items-start gap-3 px-4 py-3 hover:bg-raised/60 sm:px-5">
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="flex flex-wrap items-baseline gap-x-2 text-[15px]">
                  <span className="font-bold">#{o.number}</span>
                  <span className="font-semibold">{o.buyerName}</span>
                  <span className="text-[12px] text-ink-muted">{day(o.createdAt)}</span>
                </p>
                <p className="truncate text-[13px] text-ink-muted">{o.lines.map((l) => `${withChoice(l.name, l.choice)} × ${l.qty}`).join(", ")}</p>
                <OrderSteps stage={o.stage} />
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <span className="font-mono text-[15px] font-bold">{naira(o.total)}</span>
                <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                  {o.next[0] ? <Button size="sm" variant="primary" onClick={() => void OrdersApi.stage(o.id, o.next[0]).then((r) => replace(r.data))}>{o.next[0] === "done" ? "Confirm it arrived" : `Mark ${shopOrderStageName(o.next[0]).toLowerCase()}`}</Button> : null}
                  <Link href={`/messages/${o.conversationId}`} className="inline-flex h-8 items-center rounded-full border border-line px-3 text-[13px] font-semibold hover:bg-raised">Open chat</Link>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {(moreLeft ?? d?.hasMore) ? <div className="flex justify-center p-4"><Button size="sm" onClick={() => void loadMore()}>Load more</Button></div> : null}
    </div>
  );
}

/** Your orders from every shop, with My purchases: each one's shop, what's in it, the amount and its stage. */
export function MyOrders() {
  const router = useRouter();
  const list = useApi(() => OrdersApi.mine(), [], { key: "my-orders" });
  const [more, setMore] = useState<ShopOrderInfoDTO[]>([]);
  const [moreLeft, setMoreLeft] = useState<boolean | null>(null);
  const items = [...(list.data?.items ?? []), ...more];
  if (!items.length) return null;
  const replace = (o: ShopOrderInfoDTO) => {
    list.setData((x) => (x ? { ...x, items: x.items.map((y) => (y.id === o.id ? o : y)) } : x));
    setMore((x) => x.map((y) => (y.id === o.id ? o : y)));
  };
  return (
    <section className="space-y-3">
      <h2 className="text-[17px] font-extrabold">Orders</h2>
      <ul className="space-y-3">
        {items.map((o) => (
          <li key={o.id} onClick={() => router.push(`/messages/${o.conversationId}`)} className="cursor-pointer space-y-2 rounded-[18px] border border-line bg-surface p-3.5 hover:bg-raised/40">
            <div className="flex items-center gap-2.5">
              <Avatar name={o.shop?.name ?? "Shop"} src={o.shop?.avatarUrl ?? null} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold">{o.shop?.name ?? "A shop"}</span>
                <span className="block text-[12px] text-ink-muted">Order #{o.number} · {day(o.createdAt)}</span>
              </span>
              <span className="font-mono text-[15px] font-bold">{naira(o.total)}</span>
            </div>
            <p className="text-[13px] text-ink-muted">{o.lines.map((l) => `${withChoice(l.name, l.choice)} × ${l.qty}`).join(", ")}</p>
            <OrderSteps stage={o.stage} />
            <div className="flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
              <Link href={`/messages/${o.conversationId}`} className="inline-flex h-8 items-center rounded-full border border-line px-3 text-[13px] font-semibold hover:bg-raised">Open the chat</Link>
              {o.canConfirm ? <Button size="sm" variant="primary" onClick={() => void OrdersApi.confirm(o.id).then((r) => replace(r.data))}>{SHOP_ORDER_RECEIVED}</Button> : null}
              {o.canCancel ? <Button size="sm" onClick={() => window.confirm(`Cancel order #${o.number}?`) && void OrdersApi.cancel(o.id).then((r) => replace(r.data))}>Cancel</Button> : null}
            </div>
          </li>
        ))}
      </ul>
      {(moreLeft ?? list.data?.hasMore) ? <Button size="sm" onClick={() => void OrdersApi.mine(items[items.length - 1]?.createdAt).then((r) => (setMore((x) => [...x, ...r.data.items]), setMoreLeft(r.data.hasMore)))}>Load more</Button> : null}
    </section>
  );
}
