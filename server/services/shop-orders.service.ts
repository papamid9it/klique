import "server-only";
import { Types } from "mongoose";
import { SHOP_ORDER_AUTO_DONE_MS, SHOP_ORDER_LINES_MAX, SHOP_ORDER_RECEIVED, SHOP_ORDER_REMIND_MS, SHOP_ORDER_SHOP_CONFIRM_MS, SHOP_ORDER_STAGES, shopOrderStageName, choiceExtra, comboKey, type ShopOptions, validChoice, withChoice } from "@/lib/shop";
import type { ShopOrderInfoDTO, ShopOrderListDTO, ShopOrderStageDTO } from "@/lib/types";
import { badRequest, conflict, forbidden, notFound } from "../http/errors";
import { rateLimitShared } from "../http/rate-limit";
import { Community } from "../models/Community";
import { Conversation, type IConversation } from "../models/Conversation";
import { Message } from "../models/Message";
import { ShopItem } from "../models/ShopItem";
import { ShopOrder, type IShopOrder, type ShopOrderStage } from "../models/ShopOrder";
import { User, type IUser } from "../models/User";
import { sid } from "./helpers";
import { notify } from "./push.service";
import { emitDm } from "./realtime";
import { SHOP_FIELDS, runsShop, shopChatClosed, shopChatName, shopRunners, type ShopCommunity } from "./shop-inbox.service";

/*
 * Orders for physical things (Dec 2026), made by the shop from a buyer's chat: the products, how many, the price agreed,
 * and a stage (New, Packed, Sent, Done; or Cancelled). Paying is outside Klique, as for every physical sale, so an order
 * records the agreement and takes no money. Each order shows as a card in the chat (both sides see its stage there),
 * in the shop's Orders tab and in the buyer's My purchases. The shop moves it along or cancels it; the buyer may cancel
 * while it's still New, and asks the shop after that. A cancelled order says who cancelled it and never counts.
 */

const PAGE = 30;
// the shop moves it to Packed and Sent; Done is the buyer's (Product received), or the shop's once it's been sent 3 days
const NEXT: Record<ShopOrderStage, ShopOrderStage[]> = { new: ["packed", "sent"], packed: ["sent"], sent: [], done: [], cancelled: [] };
const shopMayConfirm = (o: Pick<IShopOrder, "stage" | "sentAt">, now = Date.now()) => o.stage === "sent" && !!o.sentAt && +o.sentAt + SHOP_ORDER_SHOP_CONFIRM_MS <= now;

export function orderDto(o: IShopOrder, shop: Pick<ShopCommunity, "slug" | "name" | "shop" | "coverImage"> | null, side: "shop" | "buyer"): ShopOrderInfoDTO {
  return {
    id: sid(o._id),
    number: o.number,
    shop: shop ? { slug: shop.slug, name: shopChatName(shop), avatarUrl: shop.coverImage ?? null } : null,
    buyerName: o.buyerName || "A buyer",
    conversationId: sid(o.conversationId),
    lines: o.lines.map((l) => ({ itemId: l.itemId ? sid(l.itemId) : null, name: l.name, qty: l.qty, price: l.price, ...(l.choice?.length ? { choice: l.choice } : {}) })),
    total: o.total,
    note: o.note,
    stage: o.stage,
    history: o.history.map((h) => ({ stage: h.stage, at: h.at.toISOString() })),
    cancelledBy: o.cancelledBy,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    side,
    canCancel: o.stage !== "done" && o.stage !== "cancelled" && (side === "shop" || o.stage === "new"),
    next: side === "shop" ? (shopMayConfirm(o) ? ["done"] : NEXT[o.stage]) : [],
    canConfirm: side === "buyer" && o.stage === "sent",
    doneBy: o.doneBy ?? null,
    // sent: when the shop may confirm it itself (until then only the buyer finishes it)
    closesAt: o.stage === "sent" && o.sentAt ? new Date(+o.sentAt + SHOP_ORDER_SHOP_CONFIRM_MS).toISOString() : null,
  };
}

async function shopBySlug(slug: string): Promise<ShopCommunity> {
  const c = await Community.findOne({ slug }).select(SHOP_FIELDS).lean<ShopCommunity>();
  if (!c?.shop?.openedAt) throw notFound("We couldn't find that shop.");
  return c;
}

/** a product's stock count moves with its orders (Dec 2026): off once sent, back on if cancelled after that */
async function moveStock(o: IShopOrder, dir: -1 | 1) {
  for (const l of o.lines) {
    if (!l.itemId) continue;
    // read, work out, and write only if nobody changed it meanwhile (Dec 2026: two orders sent at the same moment both
    // read the same count and one of them was lost); a clash reads it again, a few times at most
    for (let tries = 0; tries < 5; tries++) {
      const it = await ShopItem.findOne({ _id: l.itemId, communityId: o.communityId }).select("stock soldOut kind options").lean<{ stock?: number | null; soldOut?: boolean; kind?: string; options?: ShopOptions | null }>();
      if (!it || it.kind === "digital") break;
      const same = { _id: l.itemId, stock: it.stock ?? null };
      // counted per size and colour (Dec 2026): that combination moves, and the product's count is them all together
      if (it.options?.stock && l.choice?.length && validChoice(it.options.groups, l.choice)) {
        const key = comboKey(l.choice);
        const stock = { ...it.options.stock, [key]: Math.max(0, (it.options.stock[key] ?? 0) + dir * l.qty) };
        const total = Object.values(stock).reduce((n, x) => n + x, 0);
        const r = await ShopItem.updateOne({ ...same, "options.stock": it.options.stock }, { $set: { "options.stock": stock, stock: total, ...(total === 0 ? { soldOut: true } : dir > 0 && it.soldOut && it.stock === 0 ? { soldOut: false } : {}) } });
        if (r.matchedCount) break;
        continue;
      }
      if (typeof it.stock !== "number" || it.options?.stock) break;
      const next = Math.max(0, it.stock + dir * l.qty);
      const r = await ShopItem.updateOne(same, { $set: { stock: next, ...(next === 0 ? { soldOut: true } : dir > 0 && it.soldOut && it.stock === 0 ? { soldOut: false } : {}) } });
      if (r.matchedCount) break;
    }
  }
}

/** a line in the chat about the order (its card is drawn from the order itself, always as it is now) */
async function postOrderLine(convo: Pick<IConversation, "_id" | "shop">, c: ShopCommunity, o: IShopOrder, by: IUser, fromShop: boolean, text: string) {
  const msg = await Message.create({ conversationId: convo._id, senderId: by._id, body: text, sticker: null, images: [], orderId: o._id, ...(fromShop ? { asShop: true } : {}) });
  const buyerId = convo.shop!.buyerId;
  await Conversation.updateOne({ _id: convo._id }, { $set: { lastMessage: { body: text.slice(0, 140), senderId: by._id, createdAt: msg.createdAt }, lastMessageAt: msg.createdAt }, $inc: fromShop ? { [`unread.${sid(buyerId)}`]: 1 } : { "unread.shop": 1 } });
  const runners = await shopRunners(c);
  emitDm([buyerId, ...runners], convo._id);
  const data = { type: "dm", conversationId: sid(convo._id), messageId: sid(msg._id) };
  if (fromShop) notify([buyerId], { title: shopChatName(c), body: text, data }, { category: "messages", ref: `dm:${sid(convo._id)}` });
  else notify(runners, { title: shopChatName(c), body: `${by.displayName}: ${text}`, data }, { actorId: by._id, category: "messages", ref: `shopdm:${sid(convo._id)}` });
}

const money = (n: number) => `₦${n.toLocaleString("en-NG")}`;

/** The shop makes an order in a buyer's chat: products from the shop (or written in), how many, the price agreed. */
export async function createOrder(viewer: IUser, slug: string, input: { conversationId: string; lines: { itemId?: string | null; name?: string; qty: number; price?: number; choice?: string[] | null }[]; note?: string }): Promise<ShopOrderInfoDTO> {
  const c = await shopBySlug(slug);
  if (!(await runsShop(viewer, c))) throw forbidden("Only the people who run this shop can make orders.");
  if (shopChatClosed(c)) throw forbidden("The shop is closed, so it can't take orders.");
  if (!Types.ObjectId.isValid(input.conversationId)) throw notFound("We couldn't find that chat.");
  const convo = await Conversation.findOne({ _id: input.conversationId, "shop.communityId": c._id }).lean<IConversation>();
  if (!convo?.shop) throw notFound("We couldn't find that chat.");
  if (!input.lines.length || input.lines.length > SHOP_ORDER_LINES_MAX) throw badRequest(`An order has 1 to ${SHOP_ORDER_LINES_MAX} lines.`);
  await rateLimitShared(`shop-order:${sid(c._id)}`, 60, 60 * 60_000);
  const ids = input.lines.map((l) => l.itemId).filter((x): x is string => !!x && Types.ObjectId.isValid(x));
  const items = new Map((await ShopItem.find({ _id: { $in: ids }, communityId: c._id, removedAt: null }).select("_id name price salePrice saleEndsAt options").lean<{ _id: Types.ObjectId; name: string; price: number; salePrice?: number | null; saleEndsAt?: Date | null; options?: ShopOptions | null }[]>()).map((x) => [sid(x._id), x]));
  const lines = input.lines.map((l) => {
    const it = l.itemId ? items.get(l.itemId) : undefined;
    const name = (l.name?.trim() || it?.name || "").slice(0, 120);
    if (!name) throw badRequest("Each line needs a product or a name.");
    // the size and colour picked (Dec 2026): one from each of the product's options, or none
    const choice = it && l.choice?.length && validChoice(it.options?.groups, l.choice) ? l.choice : null;
    if (it?.options?.groups?.length && l.choice?.length && !choice) throw badRequest(`Pick ${it.options.groups.map((g) => g.name.toLowerCase()).join(" and ")} for ${it.name} again: its options changed.`);
    const listed = it ? (it.salePrice != null && (!it.saleEndsAt || +it.saleEndsAt > Date.now()) ? it.salePrice : it.price) + choiceExtra(it.options?.groups, choice) : 0;
    const price = Math.max(0, Math.round(l.price ?? listed));
    const qty = Math.min(999, Math.max(1, Math.round(l.qty || 1)));
    return { itemId: it ? it._id : null, name, qty, price, ...(choice ? { choice } : {}) };
  });
  const total = lines.reduce((n, l) => n + l.qty * l.price, 0);
  const buyer = await User.findById(convo.shop.buyerId).select("displayName").lean<{ displayName: string }>();
  // the shop's next number (#1, #2… per shop)
  const seq = await Community.findOneAndUpdate({ _id: c._id }, { $inc: { "shop.orderSeq": 1 } }, { returnDocument: "after" }).select("shop.orderSeq").lean<{ shop?: { orderSeq?: number } }>();
  const order = (await ShopOrder.create({ communityId: c._id, number: seq?.shop?.orderSeq ?? 1, buyerId: convo.shop.buyerId, buyerName: buyer?.displayName ?? "", conversationId: convo._id, lines, total, note: (input.note ?? "").trim().slice(0, 500), stage: "new", history: [{ stage: "new", at: new Date(), byId: viewer._id }], createdById: viewer._id })).toObject() as IShopOrder;
  // live work again: the chat isn't done any more
  await Conversation.updateOne({ _id: convo._id }, { $set: { "shop.doneAt": null } });
  await postOrderLine(convo, c, order, viewer, true, `Order #${order.number} made: ${lines.map((l) => `${withChoice(l.name, l.choice)} × ${l.qty}`).join(", ").slice(0, 120)} · ${money(total)}. It's in Orders at the top.`);
  return orderDto(order, c, "shop");
}

async function loadOrder(viewer: IUser, id: string) {
  if (!Types.ObjectId.isValid(id)) throw notFound("We couldn't find that order.");
  const o = await ShopOrder.findById(id).lean<IShopOrder>();
  if (!o) throw notFound("We couldn't find that order.");
  const c = await Community.findById(o.communityId).select(SHOP_FIELDS).lean<ShopCommunity>();
  const buyer = sid(o.buyerId) === sid(viewer._id);
  const shopSide = !!c && (await runsShop(viewer, c));
  if (!buyer && !shopSide) throw notFound("We couldn't find that order.");
  return { o, c, side: shopSide ? ("shop" as const) : ("buyer" as const) };
}

/** One order (its buyer, or whoever runs the shop). */
export async function getOrder(viewer: IUser, id: string): Promise<ShopOrderInfoDTO> {
  const { o, c, side } = await loadOrder(viewer, id);
  return orderDto(o, c, side);
}

/**
 * The shop moves an order on (New → Packed → Sent; skipping Packed is fine). Done is the buyer's Product received;
 * the shop may confirm it only once it's been sent 3 days with no answer. The buyer hears each step in the chat.
 */
export async function setOrderStage(viewer: IUser, id: string, stage: ShopOrderStageDTO): Promise<ShopOrderInfoDTO> {
  const { o, c, side } = await loadOrder(viewer, id);
  if (side !== "shop" || !c) throw forbidden("Only the shop moves an order along.");
  if (stage === "done" && o.stage === "sent" && !shopMayConfirm(o)) throw forbidden(`The buyer confirms order #${o.number} when it arrives. If they don't answer, you can confirm it 3 days after you sent it.`);
  if (!SHOP_ORDER_STAGES.includes(stage) || stage === "cancelled" || !(NEXT[o.stage].includes(stage) || (stage === "done" && shopMayConfirm(o)))) throw conflict(o.stage === "done" || o.stage === "cancelled" ? `Order #${o.number} is already ${shopOrderStageName(o.stage).toLowerCase()}.` : `Order #${o.number} can't go back to ${shopOrderStageName(stage)}.`);
  const takesStock = !o.stockTaken && (stage === "sent" || stage === "done");
  const fresh = await ShopOrder.findOneAndUpdate({ _id: o._id, stage: o.stage }, { $set: { stage, ...(stage === "sent" ? { sentAt: new Date() } : {}), ...(stage === "done" ? { doneBy: "shop" } : {}), ...(takesStock ? { stockTaken: true } : {}) }, $push: { history: { stage, at: new Date(), byId: viewer._id } } }, { returnDocument: "after" }).lean<IShopOrder>();
  if (!fresh) throw conflict("It just changed. Have a look and try again.");
  if (takesStock) await moveStock(fresh, -1);
  if (stage === "done") void askForReview(fresh);
  const convo = await Conversation.findById(o.conversationId).select("_id shop").lean<IConversation>();
  // short lines in the chat (Dec 2026, Jonah): ordinary messages, so the buyer's phone pops them up
  const line = stage === "sent" ? `Order #${o.number} is on its way. Tap ${SHOP_ORDER_RECEIVED} when you have it.` : stage === "packed" ? `Order #${o.number} has been packed.` : `Order #${o.number} is done.`;
  if (convo?.shop) await postOrderLine(convo, c, fresh, viewer, true, line);
  return orderDto(fresh, c, side);
}

/** Cancel an order: the shop any time before Done; the buyer while it's still New. It says who, and never counts. */
export async function cancelOrder(viewer: IUser, id: string): Promise<ShopOrderInfoDTO> {
  const { o, c, side } = await loadOrder(viewer, id);
  if (o.stage === "done" || o.stage === "cancelled") throw conflict(`Order #${o.number} is already ${shopOrderStageName(o.stage).toLowerCase()}.`);
  if (side === "buyer" && o.stage !== "new") throw forbidden(`The shop has started on order #${o.number}. Message them to cancel it.`);
  const fresh = await ShopOrder.findOneAndUpdate({ _id: o._id, stage: o.stage }, { $set: { stage: "cancelled", cancelledBy: side, cancelledAt: new Date(), ...(o.stockTaken ? { stockTaken: false } : {}) }, $push: { history: { stage: "cancelled", at: new Date(), byId: viewer._id } } }, { returnDocument: "after" }).lean<IShopOrder>();
  if (!fresh) throw conflict("It just changed. Have a look and try again.");
  // it was sent: its stock goes back
  if (o.stockTaken) await moveStock(fresh, 1);
  const convo = await Conversation.findById(o.conversationId).select("_id shop").lean<IConversation>();
  if (convo?.shop && c) await postOrderLine(convo, c, fresh, viewer, side === "shop", side === "shop" ? `Order #${o.number} was cancelled by the shop.` : `Order #${o.number} was cancelled by the buyer.`);
  return orderDto(fresh, c, side);
}

/**
 * The Orders filter's dates (Dec 2026, Jonah): `from` and `to` (days, "YYYY-MM-DD", both included, in Lagos time) on
 * when an order was made, or on when it was finished (`by: "done"`: done orders only, by the day they ended).
 */
export type OrderDates = { by?: "made" | "done"; from?: string; to?: string };
const LAGOS = "+01:00";
function datesFilter(q: OrderDates): Record<string, unknown> {
  const day = (s: string | undefined, end: boolean) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T${end ? "23:59:59.999" : "00:00:00"}${LAGOS}`) : null);
  const from = day(q.from, false);
  const to = day(q.to, true);
  const range = from || to ? { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } : null;
  // a done order isn't changed after it ends, so its updatedAt is when it finished (as the earnings count it)
  if (q.by === "done") return { stage: "done", ...(range ? { updatedAt: range } : {}) };
  return range ? { createdAt: range } : {};
}

/**
 * "The next page" for the order lists (Dec 2026): `before` is the last one shown, as "<createdAt>|<id>", so two orders
 * made in the same millisecond can't drop one at a page boundary (the lists sort by createdAt, then id). A bare date
 * (older apps) still works.
 */
function addBefore(filter: Record<string, unknown>, before?: string) {
  if (!before) return;
  const [at, id] = before.split("|");
  const d = new Date(at);
  if (Number.isNaN(+d)) return;
  const cut = id && Types.ObjectId.isValid(id) ? { $or: [{ createdAt: { $lt: d } }, { createdAt: d, _id: { $lt: new Types.ObjectId(id) } }] } : { createdAt: { $lt: d } };
  filter.$and = [...((filter.$and as unknown[]) ?? []), cut];
}

/** The shop's Orders: by stage (or all), search by the buyer's name or the number, newest first, a page at a time. */
export async function listShopOrders(viewer: IUser, slug: string, q: { stage?: ShopOrderStageDTO | "all"; q?: string; before?: string } & OrderDates): Promise<ShopOrderListDTO> {
  const c = await shopBySlug(slug);
  if (!(await runsShop(viewer, c))) throw forbidden("Only the people who run this shop can see its orders.");
  // the dates first (Dec 2026): the stage counts follow them
  const dated: Record<string, unknown> = { communityId: c._id, ...datesFilter(q) };
  const filter: Record<string, unknown> = { ...dated };
  if (q.stage && q.stage !== "all") filter.stage = q.by === "done" ? "done" : q.stage;
  const words = q.q?.trim().replace(/^#/, "").slice(0, 60);
  if (words) filter.$or = [...(/^\d+$/.test(words) ? [{ number: Number(words) }] : []), { buyerName: new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }];
  addBefore(filter, q.before);
  const [rows, counts] = await Promise.all([
    ShopOrder.find(filter).sort({ createdAt: -1, _id: -1 }).limit(PAGE + 1).lean<IShopOrder[]>(),
    ShopOrder.aggregate<{ _id: ShopOrderStage; n: number }>([{ $match: dated }, { $group: { _id: "$stage", n: { $sum: 1 } } }]),
  ]);
  const by = Object.fromEntries(counts.map((x) => [x._id, x.n])) as Partial<Record<ShopOrderStage, number>>;
  return { items: rows.slice(0, PAGE).map((o) => orderDto(o, c, "shop")), hasMore: rows.length > PAGE, counts: { new: by.new ?? 0, packed: by.packed ?? 0, sent: by.sent ?? 0, done: by.done ?? 0, cancelled: by.cancelled ?? 0 } };
}

/** A buyer's own orders, every shop, newest first (with My purchases). */
export async function myOrders(viewer: IUser, before?: string): Promise<{ items: ShopOrderInfoDTO[]; hasMore: boolean }> {
  const filter: Record<string, unknown> = { buyerId: viewer._id };
  addBefore(filter, before);
  const rows = await ShopOrder.find(filter).sort({ createdAt: -1, _id: -1 }).limit(PAGE + 1).lean<IShopOrder[]>();
  const shops = new Map((await Community.find({ _id: { $in: rows.map((r) => r.communityId) } }).select(SHOP_FIELDS).lean<ShopCommunity[]>()).map((c) => [sid(c._id), c]));
  return { items: rows.slice(0, PAGE).map((o) => orderDto(o, shops.get(sid(o.communityId)) ?? null, "buyer")), hasMore: rows.length > PAGE };
}

/**
 * A chat's orders (Dec 2026), newest first, seen from one side: they live behind the Orders button at the top of the
 * chat (both sides), never as cards in it.
 */
export async function ordersIn(convo: Pick<IConversation, "_id" | "shop">, side: "shop" | "buyer", before?: string, size = PAGE): Promise<{ items: ShopOrderInfoDTO[]; hasMore: boolean }> {
  if (!convo.shop) return { items: [], hasMore: false };
  // the shop's index, narrowed to this chat; a page at a time (Dec 2026, like the shop's Orders), older via `before`
  const filter: Record<string, unknown> = { communityId: convo.shop.communityId, conversationId: convo._id };
  addBefore(filter, before);
  const n = Math.max(1, Math.min(300, Math.floor(size) || PAGE));
  const rows = await ShopOrder.find(filter).sort({ createdAt: -1, _id: -1 }).limit(n + 1).lean<IShopOrder[]>();
  if (!rows.length) return { items: [], hasMore: false };
  const c = await Community.findById(convo.shop.communityId).select(SHOP_FIELDS).lean<ShopCommunity>();
  return { items: rows.slice(0, n).map((o) => orderDto(o, c, side)), hasMore: rows.length > n };
}

/**
 * What the chat's Orders button needs whatever page is loaded (Dec 2026): how many orders are still going, and (the
 * buyer's side) the newest one on its way, which they're asked about.
 */
export async function ordersSummary(convo: Pick<IConversation, "_id" | "shop">, side: "shop" | "buyer"): Promise<{ open: number; arriving: ShopOrderInfoDTO | null }> {
  if (!convo.shop) return { open: 0, arriving: null };
  const where = { communityId: convo.shop.communityId, conversationId: convo._id };
  const [open, sent] = await Promise.all([
    ShopOrder.countDocuments({ ...where, stage: { $in: ["new", "packed", "sent"] } }),
    side === "buyer" ? ShopOrder.findOne({ ...where, stage: "sent" }).sort({ createdAt: -1 }).lean<IShopOrder>() : null,
  ]);
  const c = sent ? await Community.findById(convo.shop.communityId).select(SHOP_FIELDS).lean<ShopCommunity>() : null;
  return { open, arriving: sent ? orderDto(sent, c, side) : null };
}

/** The orders a chat's messages point at, as they are now, seen from one side. */

export async function ordersFor(ids: Types.ObjectId[], side: "shop" | "buyer"): Promise<Map<string, ShopOrderInfoDTO>> {
  if (!ids.length) return new Map();
  const rows = await ShopOrder.find({ _id: { $in: ids } }).lean<IShopOrder[]>();
  const shops = new Map((await Community.find({ _id: { $in: rows.map((r) => r.communityId) } }).select(SHOP_FIELDS).lean<ShopCommunity[]>()).map((c) => [sid(c._id), c]));
  return new Map(rows.map((o) => [sid(o._id), orderDto(o, shops.get(sid(o.communityId)) ?? null, side)]));
}

/**
 * A shop's orders in a period, for its owner's earnings (Dec 2026): how many and how much, by stage. Done orders are
 * the agreed sales; they were paid outside Klique, so they're shown apart from the money that came through Klique.
 * Cancelled ones are counted but never as earnings.
 */
export async function orderTotals(communityId: Types.ObjectId, from: Date | null, to: Date | null) {
  // a done or cancelled order counts in the period it ended (updatedAt: nothing changes an order after that); an open
  // one in the period it was made
  const within = (field: string) => (from || to ? { [field]: { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } } : {});
  const rows = await ShopOrder.aggregate<{ _id: ShopOrderStage; n: number; value: number }>([
    { $match: { communityId, $or: [{ stage: { $in: ["done", "cancelled"] }, ...within("updatedAt") }, { stage: { $in: ["new", "packed", "sent"] }, ...within("createdAt") }] } },
    { $group: { _id: "$stage", n: { $sum: 1 }, value: { $sum: "$total" } } },
  ]);
  const by = Object.fromEntries(rows.map((r) => [r._id, { count: r.n, value: r.value }])) as Partial<Record<ShopOrderStage, { count: number; value: number }>>;
  const zero = { count: 0, value: 0 };
  const open = (["new", "packed", "sent"] as const).reduce((a, k) => ({ count: a.count + (by[k]?.count ?? 0), value: a.value + (by[k]?.value ?? 0) }), zero);
  return { done: by.done ?? zero, open, cancelled: by.cancelled ?? zero };
}

/** The buyer has it: Product received on a sent order makes it Done (Dec 2026). */
export async function confirmOrder(viewer: IUser, id: string): Promise<ShopOrderInfoDTO> {
  const { o, c, side } = await loadOrder(viewer, id);
  if (side !== "buyer") throw forbidden("Only the buyer says they got it.");
  if (o.stage !== "sent") throw conflict(o.stage === "done" ? `Order #${o.number} is already done.` : `Order #${o.number} hasn't been sent yet.`);
  const fresh = await ShopOrder.findOneAndUpdate({ _id: o._id, stage: "sent" }, { $set: { stage: "done", doneBy: "buyer" }, $push: { history: { stage: "done", at: new Date(), byId: viewer._id } } }, { returnDocument: "after" }).lean<IShopOrder>();
  if (!fresh) throw conflict("It just changed. Have a look and try again.");
  const convo = await Conversation.findById(o.conversationId).select("_id shop").lean<IConversation>();
  if (convo?.shop && c) await postOrderLine(convo, c, fresh, viewer, false, `Order #${o.number} received. It's done.`);
  void askForReview(fresh);
  return orderDto(fresh, c, side);
}

/**
 * The job (with the other reminders): 2 days after Sent the buyer is reminded once in the chat to tap Product
 * received (from day 3 the shop may confirm it itself); as a last resort, a sent order nobody finished closes as done
 * 14 days after Sent, recorded as closed by itself, so no order sits open forever.
 */
export async function runOrderClosing(now = new Date()): Promise<number> {
  const soon = await ShopOrder.find({ stage: "sent", sentAt: { $lte: new Date(+now - SHOP_ORDER_REMIND_MS) }, remindedAt: null }).limit(200).lean<IShopOrder[]>();
  for (const o of soon) {
    const claimed = await ShopOrder.updateOne({ _id: o._id, remindedAt: null }, { $set: { remindedAt: now } });
    if (!claimed.modifiedCount) continue;
    const [c, convo] = await Promise.all([Community.findById(o.communityId).select(SHOP_FIELDS).lean<ShopCommunity>(), Conversation.findById(o.conversationId).select("_id shop").lean<IConversation>()]);
    const owner = c ? await User.findById(c.ownerId).lean<IUser>() : null;
    // a line in the chat, like the others (its push is the reminder)
    if (convo?.shop && c && owner) await postOrderLine(convo, c, o, owner, true, `Did order #${o.number} arrive? Tap ${SHOP_ORDER_RECEIVED} at the top of this chat.`);
  }
  const due = await ShopOrder.find({ stage: "sent", sentAt: { $lte: new Date(+now - SHOP_ORDER_AUTO_DONE_MS) } }).limit(200).lean<IShopOrder[]>();
  let closed = 0;
  for (const o of due) {
    const fresh = await ShopOrder.findOneAndUpdate({ _id: o._id, stage: "sent" }, { $set: { stage: "done", doneBy: "auto" }, $push: { history: { stage: "done", at: now, byId: o.createdById } } }, { returnDocument: "after" }).lean<IShopOrder>();
    if (!fresh) continue;
    closed++;
    const [c, convo] = await Promise.all([Community.findById(o.communityId).select(SHOP_FIELDS).lean<ShopCommunity>(), Conversation.findById(o.conversationId).select("_id shop").lean<IConversation>()]);
    const owner = c ? await User.findById(c.ownerId).lean<IUser>() : null;
    if (convo?.shop && c && owner) await postOrderLine(convo, c, fresh, owner, true, `Order #${o.number} closed as done by itself, 2 weeks after it was sent.`);
    void askForReview(fresh);
  }
  return closed;
}

/** A buyer's "Problem with this order" (Dec 2026): to Klique, with the order attached, as a purchase complaint is. */
export async function complainAboutOrder(viewer: IUser, id: string, input: { reason: string; details?: string }) {
  const { o, side } = await loadOrder(viewer, id);
  if (side !== "buyer") throw forbidden("Only the buyer can report a problem with an order.");
  const { COMPLAINT_REASONS } = await import("./shop-moderation.service");
  if (!COMPLAINT_REASONS.some((r) => r.id === input.reason)) throw badRequest("Pick what went wrong.");
  const { Report } = await import("../models/Safety");
  await rateLimitShared(`order-complaint:${sid(viewer._id)}`, 5, 24 * 60 * 60 * 1000);
  if (await Report.exists({ reporterId: viewer._id, targetType: "shopOrder", targetId: o._id, status: { $in: ["open", "reviewing"] } })) throw conflict("You've already told us about this one. We'll let you know what happens.");
  await Report.create({ reporterId: viewer._id, targetType: "shopOrder", targetId: o._id, communityId: o.communityId, reason: input.reason, details: (input.details ?? "").slice(0, 1000), priority: 0 });
  notify([viewer._id], { title: "We got your report", body: `Klique will look at order #${o.number} and tell you what happens.`, data: { type: "dm", conversationId: sid(o.conversationId) } }, { category: "shop", ref: `order-complaint:${sid(o._id)}` });
  // the shop's people are told too (not what was said): they can sort it out with the buyer
  const shop = await Community.findById(o.communityId).select(SHOP_FIELDS).lean<ShopCommunity>();
  if (shop) notify(await shopRunners(shop), { title: `${shopChatName(shop)}: a problem with order #${o.number}`, body: `${viewer.displayName} told Klique about a problem with it. Open the chat to sort it out.`, data: { type: "dm", conversationId: sid(o.conversationId) } }, { category: "admin", ref: `order-complaint-shop:${sid(o._id)}` });
  return { received: true };
}

/**
 * Once an order is done (the buyer got it, or it closed after 3 days, or the shop marked it), the buyer is asked once,
 * gently, to review what they got: a single notification to its first product, never again for that order.
 */
async function askForReview(o: IShopOrder) {
  try {
    const first = o.lines.find((l) => l.itemId);
    if (!first) return;
    const claimed = await ShopOrder.updateOne({ _id: o._id, reviewAskedAt: null }, { $set: { reviewAskedAt: new Date() } });
    if (!claimed.modifiedCount) return;
    const { ShopReview } = await import("../models/ShopItem");
    if (await ShopReview.exists({ itemId: first.itemId, userId: o.buyerId })) return;
    const c = await Community.findById(o.communityId).select("slug").lean<{ slug: string }>();
    if (!c) return;
    notify([o.buyerId], { title: `How was ${first.name}?`, body: "Leave a review to help others in the community.", data: { href: `/communities/${c.slug}/shop?item=${sid(first.itemId!)}` } }, { category: "community", ref: `order-review:${sid(o._id)}` });
  } catch {
    /* a review ask is a nicety: never in the way */
  }
}

const csvCell = (v: unknown) => {
  let t = String(v ?? "");
  // a name or note starting with = + - @ would run as a formula in Excel or Sheets (Dec 2026: a buyer's name or a
  // product written in could): kept as text, as the payouts CSV already does. Numbers stay numbers
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n']/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** The shop's orders as a CSV (Dec 2026, for accounting): the orders the filter shows (every one without), newest first. */
export async function shopOrdersCsv(viewer: IUser, slug: string, q: { stage?: ShopOrderStageDTO | "all" } & OrderDates = {}): Promise<string> {
  const c = await shopBySlug(slug);
  if (!(await runsShop(viewer, c))) throw forbidden("Only the people who run this shop can see its orders.");
  const rows = await ShopOrder.find({ communityId: c._id, ...datesFilter(q), ...(q.stage && q.stage !== "all" ? { stage: q.by === "done" ? "done" : q.stage } : {}) }).sort({ createdAt: -1 }).limit(20_000).lean<IShopOrder[]>();
  const head = ["Order", "Made", "Buyer", "Items", "Total (NGN)", "Stage", "Sent", "Finished", "How it finished", "Cancelled by", "Note"];
  const lines = rows.map((o) => {
    const doneAt = o.history.find((h) => h.stage === "done")?.at;
    return [`#${o.number}`, o.createdAt.toISOString().slice(0, 10), o.buyerName, o.lines.map((l) => `${withChoice(l.name, l.choice)} x${l.qty} @${l.price}`).join("; "), o.total, shopOrderStageName(o.stage), o.sentAt ? new Date(o.sentAt).toISOString().slice(0, 10) : "", doneAt ? new Date(doneAt).toISOString().slice(0, 10) : "", o.doneBy === "buyer" ? "buyer confirmed" : o.doneBy === "auto" ? "closed after 3 days" : o.doneBy === "shop" ? "shop marked done" : "", o.cancelledBy ?? "", o.note]
      .map(csvCell)
      .join(",");
  });
  return [head.join(","), ...lines].join("\n");
}
