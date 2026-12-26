"use client";

import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import Link from "next/link";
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
import { choicePrice, SHOP_ORDER_LINES_MAX, shopOrderStageName, toPick, withChoice, type ShopOptionGroup } from "@/lib/shop";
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
    <div className="w-[min(22rem,78vw)] space-y-2.5 rounded-[18px] border border-line bg-surface p-3.5 text-ink">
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
      {/* the buyer has it: Got it makes it Done (it closes by itself 3 days after it was sent) */}
      {order.canConfirm ? (
        <div className="space-y-1.5">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void act(() => OrdersApi.confirm(order.id), "Thanks! The order is done.")}>Got it</Button>
          {order.closesAt ? <p className="text-[12px] text-ink-muted">Tap Got it when it arrives. It closes as done on {new Date(order.closesAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}.</p> : null}
        </div>
      ) : null}
      {order.stage === "done" && order.doneBy ? <p className="text-[12px] text-ink-muted">{order.doneBy === "buyer" ? "The buyer got it" : order.doneBy === "auto" ? "Closed as done 3 days after it was sent" : "Marked done by the shop"}</p> : null}
      {order.next.length || order.canCancel ? (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {order.next.slice(0, 1).map((s) => (
            <Button key={s} size="sm" variant="primary" disabled={busy} onClick={() => void act(() => OrdersApi.stage(order.id, s), `Order #${order.number} is ${shopOrderStageName(s)}`)}>
              Mark {shopOrderStageName(s).toLowerCase()}
            </Button>
          ))}
          {order.next.includes("done") && order.next[0] !== "done" ? (
            <Button size="sm" disabled={busy} onClick={() => void act(() => OrdersApi.stage(order.id, "done"), `Order #${order.number} is done`)}>Mark done</Button>
          ) : null}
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

/** `groups`: the product's options (Dec 2026), `choice` what's picked of them (the price follows the pick) */
type Line = { itemId: string | null; name: string; qty: number; price: string; groups?: ShopOptionGroup[]; choice?: (string | null)[] };

/** Make an order in a buyer's chat: the shop's products (or a line written in), how many, the price agreed, a note. */
export function MakeOrder({ slug, conversationId, onClose, onMade }: { slug: string; conversationId: string; onClose: () => void; onMade: () => void }) {
  const toast = useToast();
  const shop = useApi(() => CommunityService.shop(slug), [slug], { key: `shop:${slug}` });
  const physical = (shop.data?.items ?? []).filter((x) => x.kind !== "digital" && !x.hidden);
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const total = lines.reduce((n, l) => n + l.qty * (Number(l.price) || 0), 0);
  // every product with options needs its pick
  const missing = lines.map((l) => (l.groups?.length ? toPick(l.groups, l.choice ?? []) : null)).find(Boolean) ?? null;
  const add = (l: Line) => lines.length < SHOP_ORDER_LINES_MAX && setLines((x) => [...x, l]);
  const make = async () => {
    setBusy(true);
    try {
      await OrdersApi.make(slug, { conversationId, lines: lines.map((l) => ({ itemId: l.itemId, name: l.name, qty: l.qty, price: Number(l.price) || 0, ...(l.groups?.length ? { choice: l.choice as string[] } : {}) })), note: note.trim() || undefined });
      toast("Order made. The buyer can see it in the chat.", "success");
      onMade();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const input = "h-9 rounded-control bg-raised px-2.5 text-[14px] focus:outline-none focus:ring-1 focus:ring-accent-text";
  return (
    <Modal open onClose={onClose} title="Make an order" description="What you've agreed with the buyer. They pay you directly; Klique doesn't take the payment." size="md">
      <div className="space-y-4">
        {physical.length ? (
          <div className="flex flex-wrap gap-2">
            {physical.slice(0, 30).map((x) => (
              <button key={x.id} type="button" onClick={() => add({ itemId: x.id, name: x.name, qty: 1, price: String(choicePrice(x, null)), ...(x.options?.groups?.length ? { groups: x.options.groups, choice: x.options.groups.map(() => null) } : {}) })} className="inline-flex h-8 items-center gap-1 rounded-full border border-line px-3 text-[13px] font-semibold hover:bg-raised">
                <Icon name="plus" size={12} /> {x.name}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex gap-2">
          <input value={custom} maxLength={120} placeholder="Or write a line, like “Delivery”" onChange={(e) => setCustom(e.target.value)} className={cx(input, "min-w-0 flex-1")} />
          <Button size="sm" disabled={!custom.trim()} onClick={() => (add({ itemId: null, name: custom.trim(), qty: 1, price: "" }), setCustom(""))}>Add</Button>
        </div>
        {lines.length ? (
          <ul className="divide-y divide-line rounded-[14px] border border-line">
            {lines.map((l, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 p-2.5 text-[14px]">
                <span className="min-w-0 flex-1 truncate font-semibold">{l.name}</span>
                <input aria-label="How many" inputMode="numeric" value={String(l.qty)} onChange={(e) => setLines((x) => x.map((y, k) => (k === i ? { ...y, qty: Math.max(1, Math.min(999, Number(e.target.value.replace(/\D/g, "")) || 1)) } : y)))} className={cx(input, "w-14 text-center")} />
                <span className="text-ink-muted">× ₦</span>
                <input aria-label="Price each" inputMode="numeric" value={l.price} placeholder="0" onChange={(e) => setLines((x) => x.map((y, k) => (k === i ? { ...y, price: e.target.value.replace(/\D/g, "") } : y)))} className={cx(input, "w-24")} />
                <button type="button" aria-label={`Remove ${l.name}`} onClick={() => setLines((x) => x.filter((_, k) => k !== i))} className="text-ink-muted hover:text-ink"><Icon name="x" size={14} /></button>
                {/* its size and colour: the price follows what's picked */}
                {l.groups?.length ? (
                  <div className="flex w-full flex-wrap gap-2">
                    {l.groups.map((g, gi) => (
                      <select key={g.name} aria-label={g.name} value={l.choice?.[gi] ?? ""} onChange={(e) => setLines((x) => x.map((y, k) => { if (k !== i) return y; const choice = (y.choice ?? []).map((c, j) => (j === gi ? e.target.value || null : c)); const it = physical.find((p) => p.id === y.itemId); return { ...y, choice, price: it ? String(choicePrice(it, choice)) : y.price }; }))} className={cx(input, "min-w-0 flex-1")}>
                        <option value="">{g.name}…</option>
                        {g.values.map((v) => <option key={v.label} value={v.label}>{v.label}</option>)}
                      </select>
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <p className="text-[13px] text-ink-muted">Pick a product, or write a line.</p>}
        <input value={note} maxLength={500} placeholder="A note, like “Paid on delivery · Lekki”" onChange={(e) => setNote(e.target.value)} className={cx(input, "w-full")} />
        <div className="flex items-center gap-3">
          <span className="font-mono text-[16px] font-bold">{naira(total)}</span>
          {missing ? <span className="text-[13px] text-danger">{missing}</span> : null}
          <Button variant="primary" className="ml-auto" loading={busy} disabled={!lines.length || !!missing} onClick={() => void make()}>Make the order</Button>
        </div>
      </div>
    </Modal>
  );
}

/** The shop's Orders tab: by stage, searchable by buyer or #number, newest first, a page at a time. */
export function ShopOrdersTab({ slug }: { slug: string }) {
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
        <EmptyState icon="bag" title={dq || stage !== "all" ? "No orders here" : "No orders yet"}>Make an order from a buyer&apos;s chat: tap “Make an order” above the message box.</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((o) => (
            <li key={o.id} className="flex flex-wrap items-start gap-3 px-4 py-3 sm:px-5">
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
                <div className="flex gap-2">
                  {o.next[0] ? <Button size="sm" variant="primary" onClick={() => void OrdersApi.stage(o.id, o.next[0]).then((r) => replace(r.data))}>Mark {shopOrderStageName(o.next[0]).toLowerCase()}</Button> : null}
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
          <li key={o.id} className="space-y-2 rounded-[18px] border border-line bg-surface p-3.5">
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
            <div className="flex flex-wrap gap-2">
              <Link href={`/messages/${o.conversationId}`} className="inline-flex h-8 items-center rounded-full border border-line px-3 text-[13px] font-semibold hover:bg-raised">Open the chat</Link>
              {o.canConfirm ? <Button size="sm" variant="primary" onClick={() => void OrdersApi.confirm(o.id).then((r) => replace(r.data))}>Got it</Button> : null}
              {o.canCancel ? <Button size="sm" onClick={() => window.confirm(`Cancel order #${o.number}?`) && void OrdersApi.cancel(o.id).then((r) => replace(r.data))}>Cancel</Button> : null}
            </div>
          </li>
        ))}
      </ul>
      {(moreLeft ?? list.data?.hasMore) ? <Button size="sm" onClick={() => void OrdersApi.mine(items[items.length - 1]?.createdAt).then((r) => (setMore((x) => [...x, ...r.data.items]), setMoreLeft(r.data.hasMore)))}>Load more</Button> : null}
    </section>
  );
}
