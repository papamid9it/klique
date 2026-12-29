import "server-only";
import { Types } from "mongoose";
import { badRequest, conflict, forbidden, notFound } from "../http/errors";
import { rateLimitShared } from "../http/rate-limit";
import { Appeal, type IAppeal } from "../models/Appeal";
import { Community, type ICommunity } from "../models/Community";
import { Payment, Payout, type IPayment } from "../models/Money";
import { Report } from "../models/Safety";
import { ShopItem, ShopPurchase, type IShopItem, type IShopPurchase } from "../models/ShopItem";
import { User, type IUser } from "../models/User";
import { loadBriefs } from "../serializers";
import { sid } from "./helpers";
import { standingOf } from "../policies/standing";
import { notify } from "./push.service";
import { logAction } from "./admin.service";
import { resolveSpaceFor } from "./spaces.service";
import type { UserBrief } from "@/lib/types";

/*
 * Shop moderation (Dec 2026): refunds of digital purchases, holding a community's money while a complaint is open,
 * closing a shop, asking an owner to take a product down, the owner's appeals, buyers' purchase complaints, and each
 * community's moderation history (Admin's own log, AdminAction, by community).
 */

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const ownerHref = (c: Pick<ICommunity, "slug">) => `/communities/${c.slug}?settings=shop`;

/* ------------------------------ complaints ------------------------------ */

export const COMPLAINT_REASONS = [
  { id: "not_received", label: "I paid and got nothing" },
  { id: "broken", label: "The file or link doesn't work" },
  { id: "not_as_described", label: "It's not what was described" },
  { id: "other", label: "Something else" },
] as const;

/** A buyer's "Problem with this purchase": a report on the purchase itself, into Admin → Reports with the rest. */
export async function complainAboutPurchase(viewer: IUser, purchaseId: string, input: { reason: string; details?: string }) {
  const p = Types.ObjectId.isValid(purchaseId) ? await ShopPurchase.findOne({ _id: purchaseId, userId: viewer._id }).lean<IShopPurchase>() : null;
  if (!p) throw notFound("We couldn't find that purchase.");
  if (!COMPLAINT_REASONS.some((r) => r.id === input.reason)) throw badRequest("Pick what went wrong.");
  await rateLimitShared(`purchase-complaint:${sid(viewer._id)}`, 5, 24 * 60 * 60 * 1000);
  if (await Report.exists({ reporterId: viewer._id, targetType: "shopPurchase", targetId: p._id, status: { $in: ["open", "reviewing"] } })) throw conflict("You've already told us about this one. We'll let you know what happens.");
  await Report.create({ reporterId: viewer._id, targetType: "shopPurchase", targetId: p._id, communityId: p.communityId, reason: input.reason, details: (input.details ?? "").slice(0, 1000), priority: 0 });
  notify([viewer._id], { title: "We got your complaint", body: "Klique will look at it and tell you what happens.", data: { href: "/purchases" } }, { category: "admin", ref: `complaint:${sid(p._id)}` });
  return { received: true };
}

/** tell a buyer how their purchase complaint is going (each step, so they never have to come back to check) */
export async function tellComplainers(purchaseId: Types.ObjectId, title: string, body: string) {
  const rows = await Report.find({ targetType: "shopPurchase", targetId: purchaseId }).select("reporterId").lean<{ reporterId: Types.ObjectId }[]>();
  if (rows.length) notify([...new Set(rows.map((r) => sid(r.reporterId)))], { title, body, data: { href: "/purchases" } }, { category: "admin", ref: `complaint:${sid(purchaseId)}` });
}

/* -------------------------------- refunds -------------------------------- */

/**
 * The part of a refund that was paid with free Hype (Hype Klique gave, a test purchase) goes back as free Hype again
 * (Dec 2026: one rule for every refund), so buying and refunding never turns Hype Klique gave away into Hype that earns
 * a community money. Worked out from the payment as it was paid: only the paid part became the community's `net`.
 */
export async function freeHypeBack(userId: Types.ObjectId, pay: Pick<IPayment, "amount" | "fee" | "net">, hypeBack: number) {
  const base = pay.amount - (pay.fee ?? 0);
  if (base <= 0 || hypeBack <= 0) return 0;
  const free = Math.min(hypeBack, Math.max(0, Math.round(hypeBack * (1 - pay.net / base))));
  if (free) await User.updateOne({ _id: userId }, { $inc: { freeHype: free } });
  return free;
}

/**
 * A refund's share comes back off the community's money (shop refunds, and a deleted paid group's: one rule for both):
 *  - not in a payout (or in a turned-down one): off the payment itself (`full`: the caller marked it refunded, so it
 *    leaves the balance; a part: its net is smaller);
 *  - in a payout still waiting: that payout shrinks by the share (a crypto one's dollars too); a full refund's payment
 *    leaves it. Shrunk to nothing: it's turned down, its payments wait for the next one, and the earlier refunds it was
 *    taking out go back on the community;
 *  - already paid out: Klique covers it now and it's taken from the community's next payout (moneyOwedBack).
 * Returns the payout it was in, if any (its status as it was).
 */
export async function clawBackShare(pay: Pick<IPayment, "_id" | "communityId" | "payoutId">, share: number, full: boolean) {
  const payout = pay.payoutId ? await Payout.findById(pay.payoutId).select("status amount clawback rate").lean<{ _id: Types.ObjectId; status: string; amount: number; clawback?: number; rate?: number | null }>() : null;
  if (payout?.status === "requested") {
    const left = payout.amount - share;
    // only while it's still waiting: one sent at this very moment takes the share off the next payout instead
    const changed =
      left >= 1
        ? await Payout.updateOne({ _id: payout._id, status: "requested" }, { $set: { amount: left, ...(payout.rate ? { usd: Math.floor((left / payout.rate) * 100) / 100 } : {}) } })
        : await Payout.updateOne({ _id: payout._id, status: "requested" }, { $set: { status: "rejected", note: "A refund took it to nothing; what's left waits for the next payout." } });
    if (!changed.modifiedCount) {
      await Community.updateOne({ _id: pay.communityId }, { $inc: { moneyOwedBack: share } });
      return { ...payout, status: "paid" };
    }
    // the payout is smaller: this payment leaves it (all of it refunded) or is worth less in it (a part)
    await Payment.updateOne({ _id: pay._id }, full ? { $set: { payoutId: null } } : { $inc: { net: -share } });
    if (left < 1) {
      await Payment.updateMany({ payoutId: payout._id }, { $set: { payoutId: null } });
      if (payout.clawback) await Community.updateOne({ _id: pay.communityId }, { $inc: { moneyOwedBack: payout.clawback } });
    }
  } else if (payout?.status === "paid") {
    await Community.updateOne({ _id: pay.communityId }, { $inc: { moneyOwedBack: share } });
  } else if (!full) {
    await Payment.updateOne({ _id: pay._id }, { $inc: { net: -share } });
  }
  return payout;
}

/**
 * Give a digital purchase's Hype back to the buyer: once per purchase. The community's share comes back off it:
 *  - not paid out yet (or in a turned-down payout): the payment is marked refunded, so it leaves the balance;
 *  - in a payout still waiting: the payout shrinks by its share (what's left of a too-small payout waits for more);
 *  - already paid out: Klique has paid the refund itself, and it's taken from the community's next payout
 *    (moneyOwedBack). If the community never earns again, Klique is out of pocket by that share.
 * The buyer loses the item (it was refunded).
 */
export async function refundPurchase(admin: IUser, purchaseId: string, reason: string, by: "klique" | "owner" = "klique") {
  const p = Types.ObjectId.isValid(purchaseId) ? await ShopPurchase.findById(purchaseId).lean<IShopPurchase>() : null;
  if (!p) throw notFound("We couldn't find that purchase.");
  if (!p.hype || !p.paymentId) throw badRequest("It was free: there's no Hype to give back.");
  // once: claim the payment (paid → refunded) before anything moves
  let pay = await Payment.findOneAndUpdate({ _id: p.paymentId, status: "paid", refundedAt: null }, { $set: { status: "refunded", refundedAt: new Date() } }, { returnDocument: "before" }).lean<IPayment>();
  // a refund that stopped halfway (the payment was claimed, but the buyer's Hype never went back): finish it, without
  // touching the money side again (the purchase is only removed at the very end)
  let resumed = false;
  if (!pay) {
    const was = await Payment.findOne({ _id: p.paymentId, status: "refunded" }).lean<IPayment>();
    const { HypeEntry } = await import("../models/Hype");
    // only one that stopped a while ago: a refund claimed a moment ago is still going through (the owner and Klique
    // pressing at once), and finishing it here too would give the Hype back twice
    const fresh = !!was?.refundedAt && Date.now() - +was.refundedAt < 2 * 60_000;
    if (!was || fresh || (await HypeEntry.exists({ ref: `shop-refund:${sid(was._id)}` }))) throw conflict("It was already refunded.");
    pay = was;
    resumed = true;
  }
  const share = pay.net;
  const payout = resumed ? null : await clawBackShare(pay, share, true);
  const gifts = await import("./hype.service");
  await gifts.moveHype(p.userId, p.hype, "refund", `Refund: ${(pay.message || "a shop purchase").slice(0, 80)}`, `shop-refund:${sid(pay._id)}`, admin._id);
  if (!resumed) await freeHypeBack(p.userId, pay, p.hype);
  await ShopPurchase.deleteOne({ _id: p._id });
  await ShopItem.updateOne({ _id: p.itemId }, { $inc: { sales: -1, hypeEarned: -p.hype } });
  const c = await Community.findById(p.communityId).select("slug name ownerId").lean<Pick<ICommunity, "_id" | "slug" | "name" | "ownerId">>();
  // Klique's refunds and the owner's both land in the community's history in Admin (owner ones flagged by count there)
  await logAction(admin, by === "owner" ? "owner.refund" : "shop.refund", "community", p.communityId, c?.name ?? "A shop", `${p.hype.toLocaleString("en-NG")} Hype back to the buyer${by === "owner" ? ", by the owner" : ""}${payout?.status === "paid" ? " (after payout: from its next one)" : ""}. ${reason}`.trim(), c ? ownerHref(c) : null, p.communityId);
  // the buyer always hears (a refund from Admin → People has no complaint), and anyone else who complained about it
  const complainers = (await Report.find({ targetType: "shopPurchase", targetId: p._id }).select("reporterId").lean<{ reporterId: Types.ObjectId }[]>()).map((r) => sid(r.reporterId));
  notify([...new Set([sid(p.userId), ...complainers])], { title: "Your Hype is back", body: `${p.hype.toLocaleString("en-NG")} Hype was refunded for ${pay.message || "your purchase"}${by === "owner" && c ? ` by ${c.name}` : ""}.${reason ? ` ${reason}` : ""} It's in your Hype history.`, data: { href: "/purchases" } }, { category: "admin", ref: `complaint:${sid(p._id)}` });
  if (c && by === "klique") notify([c.ownerId], { title: `A purchase in ${c.name}'s shop was refunded`, body: `${p.hype.toLocaleString("en-NG")} Hype went back to the buyer${reason ? `: ${reason}` : ""}. Its share (${naira(share)}) comes off your earnings.`, data: { href: ownerHref(c) } }, { category: "admin", ref: `refund:${sid(pay._id)}` });
  return { refunded: p.hype, share };
}

/* ------------------------------- money hold ------------------------------- */

/** Hold (or let go of) a community's money while a complaint is open: no payout asked for or paid meanwhile. */
export async function setMoneyHold(admin: IUser, communityId: string, hold: boolean, reason: string) {
  const c = Types.ObjectId.isValid(communityId) ? await Community.findById(communityId).select("slug name ownerId moneyHold").lean<ICommunity>() : null;
  if (!c) throw notFound("We couldn't find that community.");
  if (hold && !reason.trim()) throw badRequest("Say why, so the owner knows.");
  await Community.updateOne({ _id: c._id }, { $set: { moneyHold: hold ? { reason: reason.trim().slice(0, 300), at: new Date(), by: admin._id } : null } });
  await logAction(admin, hold ? "money.hold" : "money.release", "community", c._id, c.name, reason.trim(), `/communities/${c.slug}?view=dashboard`, c._id);
  notify([c.ownerId], hold ? { title: `Klique is holding ${c.name}'s money for now`, body: `${reason.trim()} Nothing can be paid out until it's lifted. You can appeal in Money.`, data: { href: `/communities/${c.slug}?view=dashboard` } } : { title: `${c.name}'s money is free again`, body: "You can ask for a payout as usual.", data: { href: `/communities/${c.slug}?view=dashboard` } }, { category: "admin", ref: `money-hold:${sid(c._id)}` });
  return { held: hold };
}

/* ------------------------------- shop closed ------------------------------- */

/** Klique closes (or reopens) a community's shop, with a reason, until a date or until lifted. */
export async function setShopClosed(admin: IUser, communityId: string, close: boolean, reason: string, until: Date | null) {
  const c = Types.ObjectId.isValid(communityId) ? await Community.findById(communityId).select("slug name ownerId").lean<ICommunity>() : null;
  if (!c) throw notFound("We couldn't find that community.");
  if (close && !reason.trim()) throw badRequest("Say why, so the owner knows.");
  if (until && +until <= Date.now()) throw badRequest("Pick a date in the future, or leave it until you lift it.");
  await Community.updateOne({ _id: c._id }, { $set: { shopClosed: close ? { reason: reason.trim().slice(0, 300), until, at: new Date(), by: admin._id } : null } });
  await logAction(admin, close ? "shop.close" : "shop.reopen", "community", c._id, c.name, `${reason.trim()}${close && until ? ` (until ${until.toISOString().slice(0, 10)})` : ""}`, ownerHref(c), c._id);
  notify([c.ownerId], close ? { title: `Klique closed ${c.name}'s shop`, body: `${reason.trim()}${until ? ` Until ${until.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.` : ""} You can appeal in Shop settings.`, data: { href: ownerHref(c) } } : { title: `${c.name}'s shop is open again`, body: "Buyers can see it and message it as before.", data: { href: ownerHref(c) } }, { category: "admin", ref: `shop-closed:${sid(c._id)}` });
  return { closed: close };
}

/** Klique's closure, while it lasts (a date that's gone lifts it by itself). */
export const shopClosedNow = (c: Pick<ICommunity, "shopClosed">) => (c.shopClosed && (!c.shopClosed.until || +new Date(c.shopClosed.until) > Date.now()) ? c.shopClosed : null);

/* -------------------------------- take-down -------------------------------- */

/** Ask the owner to take a product down: it's hidden from buyers at once; they remove it, or fix it and appeal (editing alone doesn't bring it back). */
export async function askTakedown(admin: IUser, itemId: string, reason: string) {
  const x = Types.ObjectId.isValid(itemId) ? await ShopItem.findById(itemId).select("communityId name removedAt").lean<IShopItem>() : null;
  if (!x || x.removedAt) throw notFound("That product is gone.");
  if (!reason.trim()) throw badRequest("Say why, so the owner knows.");
  const c = await Community.findById(x.communityId).select("slug name ownerId").lean<ICommunity>();
  await ShopItem.updateOne({ _id: x._id }, { $set: { takedown: { reason: reason.trim().slice(0, 300), at: new Date(), by: admin._id } } });
  await logAction(admin, "shop.takedown", "community", x.communityId, c?.name ?? "A shop", `Asked to take down “${x.name}”: ${reason.trim()}`, c ? ownerHref(c) : null, x.communityId);
  if (c) notify([c.ownerId], { title: `Klique asked you to take down “${x.name}”`, body: `${reason.trim()} It's hidden from buyers until Klique lifts it. Remove it, or fix it and appeal so Klique can look again.`, data: { href: ownerHref(c) } }, { category: "admin", ref: `takedown:${sid(x._id)}` });
  return { asked: true };
}

/* --------------------------------- appeals --------------------------------- */

/** The community's owner asks Klique to think again (one open appeal per decision). */
export async function appeal(viewer: IUser, slug: string, input: { kind: IAppeal["kind"]; itemId?: string | null; message: string }) {
  const { space, access } = await resolveSpaceFor(viewer, slug);
  if (access.role !== "owner") throw forbidden("Only the community's owner can appeal.");
  const c = space.community;
  const itemId = input.kind === "takedown" && input.itemId && Types.ObjectId.isValid(input.itemId) ? new Types.ObjectId(input.itemId) : null;
  const live = input.kind === "standing" ? !!standingOf(c) : input.kind === "shop_closed" ? !!shopClosedNow(c) : input.kind === "money_hold" ? !!c.moneyHold : !!(itemId && (await ShopItem.exists({ _id: itemId, communityId: c._id, takedown: { $ne: null } })));
  if (!live) throw badRequest("There's nothing to appeal: it was already lifted.");
  if (!input.message.trim()) throw badRequest("Tell Klique why.");
  if (await Appeal.exists({ communityId: c._id, kind: input.kind, itemId, status: "open" })) throw conflict("Your appeal is with Klique. You'll hear back.");
  await rateLimitShared(`appeal:${sid(viewer._id)}`, 5, 24 * 60 * 60 * 1000);
  await Appeal.create({ communityId: c._id, kind: input.kind, itemId, byId: viewer._id, message: input.message.trim().slice(0, 1000) });
  return { sent: true };
}

export type AppealDTO = { id: string; community: { id: string; slug: string; name: string }; kind: IAppeal["kind"]; item: { id: string; name: string } | null; by: UserBrief | null; message: string; status: IAppeal["status"]; reply: string; createdAt: string; decidedAt: string | null; why: string };

/** Admin: appeals, open first (newest first), a page at a time. */
export async function listAppeals(status: "open" | "all", before?: string | null): Promise<{ items: AppealDTO[]; next: string | null }> {
  const d = before ? new Date(before) : null;
  const rows = await Appeal.find({ ...(status === "open" ? { status: "open" } : {}), ...(d && !Number.isNaN(+d) ? { createdAt: { $lt: d } } : {}) }).sort({ createdAt: -1 }).limit(31).lean<IAppeal[]>();
  const page = rows.slice(0, 30);
  const [cs, items, by] = await Promise.all([
    Community.find({ _id: { $in: page.map((a) => a.communityId) } }).select("slug name shopClosed moneyHold").lean<ICommunity[]>(),
    ShopItem.find({ _id: { $in: page.map((a) => a.itemId).filter(Boolean) } }).select("name takedown").lean<IShopItem[]>(),
    loadBriefs(page.map((a) => a.byId)),
  ]);
  const cOf = new Map(cs.map((c) => [sid(c._id), c]));
  const iOf = new Map(items.map((x) => [sid(x._id), x]));
  return {
    items: page.map((a) => {
      const c = cOf.get(sid(a.communityId));
      const x = a.itemId ? iOf.get(sid(a.itemId)) : undefined;
      const why = a.kind === "shop_closed" ? (c?.shopClosed?.reason ?? "") : a.kind === "money_hold" ? (c?.moneyHold?.reason ?? "") : (x?.takedown?.reason ?? "");
      return { id: sid(a._id), community: { id: sid(a.communityId), slug: c?.slug ?? "", name: c?.name ?? "A deleted community" }, kind: a.kind, item: x ? { id: sid(x._id), name: x.name } : null, by: by.get(sid(a.byId)) ?? null, message: a.message, status: a.status, reply: a.reply, createdAt: a.createdAt.toISOString(), decidedAt: a.decidedAt?.toISOString() ?? null, why };
    }),
    next: rows.length > 30 ? page[page.length - 1].createdAt.toISOString() : null,
  };
}

/** Admin decides an appeal: lift (undo the decision) or keep it, with a reply the owner gets. */
export async function decideAppeal(admin: IUser, id: string, lift: boolean, reply: string) {
  const a = Types.ObjectId.isValid(id) ? await Appeal.findOneAndUpdate({ _id: id, status: "open" }, { $set: { status: lift ? "lifted" : "kept", reply: reply.trim().slice(0, 1000), decidedBy: admin._id, decidedAt: new Date() } }, { returnDocument: "after" }).lean<IAppeal>() : null;
  if (!a) throw conflict("That appeal was already decided.");
  const c = await Community.findById(a.communityId).select("slug name ownerId").lean<ICommunity>();
  if (lift) {
    if (a.kind === "shop_closed") await Community.updateOne({ _id: a.communityId }, { $set: { shopClosed: null } });
    if (a.kind === "money_hold") await Community.updateOne({ _id: a.communityId }, { $set: { moneyHold: null } });
    if (a.kind === "takedown" && a.itemId) await ShopItem.updateOne({ _id: a.itemId }, { $set: { takedown: null } });
    // the community restricted or suspended by Klique (Dec 2026): back to normal at once
    if (a.kind === "standing") await Community.updateOne({ _id: a.communityId }, { $set: { standing: null } });
  }
  const what = a.kind === "standing" ? `the limits on ${c?.name ?? "your community"}` : a.kind === "shop_closed" ? "your shop's closure" : a.kind === "money_hold" ? "the hold on your money" : "the take-down";
  await logAction(admin, lift ? "appeal.lift" : "appeal.keep", "community", a.communityId, c?.name ?? "A community", `Appeal on ${what}: ${reply.trim() || (lift ? "lifted" : "kept")}`, c ? ownerHref(c) : null, a.communityId);
  if (c) notify([a.byId], { title: lift ? `Your appeal worked: ${what} is lifted` : `Klique kept ${what}`, body: reply.trim() || (lift ? "Everything is back as it was." : "It stays as it is."), data: { href: a.kind === "standing" ? `/communities/${c.slug}` : ownerHref(c) } }, { category: "admin", ref: `appeal:${sid(a._id)}` });
  return { status: a.status };
}

/* ------------------------------- history ------------------------------- */

/** A community's moderation history in Admin (newest first, a page at a time), and how many of each kind. */
export async function communityHistory(communityId: string, before?: string | null) {
  if (!Types.ObjectId.isValid(communityId)) throw notFound("We couldn't find that community.");
  const { AdminAction } = await import("../models/AdminAction");
  const cid = new Types.ObjectId(communityId);
  const scope = { $or: [{ communityId: cid }, { targetType: "community" as const, targetId: cid }] };
  const d = before ? new Date(before) : null;
  // reports people sent about anything in it (its posts, chat, products, the community itself), and complaints
  const [reports, complaints, ownerRefunds] = await Promise.all([
    Report.countDocuments({ $or: [{ communityId: cid }, { targetType: "community", targetId: cid }] }),
    Report.countDocuments({ communityId: cid, targetType: "shopPurchase" }),
    // the owner's own refunds in the last 30 days (Dec 2026): a lot of them stands out here
    Payment.aggregate<{ n: number; hype: number }>([{ $match: { communityId: cid, refundedById: { $ne: null }, refundedAt: { $gte: new Date(Date.now() - 30 * 86_400_000) } } }, { $group: { _id: null, n: { $sum: 1 }, hype: { $sum: "$hype" } } }]),
  ]);
  const [rows, counts, appeals] = await Promise.all([
    AdminAction.find({ ...scope, ...(d && !Number.isNaN(+d) ? { createdAt: { $lt: d } } : {}) }).sort({ createdAt: -1 }).limit(31).lean(),
    AdminAction.aggregate<{ _id: string; n: number }>([{ $match: scope }, { $group: { _id: "$action", n: { $sum: 1 } } }]),
    Appeal.countDocuments({ communityId: cid }),
  ]);
  const page = rows.slice(0, 30);
  const admins = await loadBriefs(page.map((r) => r.adminId));
  return {
    items: page.map((r) => ({ id: sid(r._id), action: r.action, note: r.note, label: r.targetLabel, by: admins.get(sid(r.adminId)) ?? null, at: r.createdAt.toISOString() })),
    next: rows.length > 30 ? page[page.length - 1].createdAt.toISOString() : null,
    counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) as Record<string, number>,
    appeals,
    reports,
    complaints,
    /** the owner's refunds in 30 days, and `unusual` from 5 (a pattern worth a look) */
    ownerRefunds: { n: ownerRefunds[0]?.n ?? 0, hype: ownerRefunds[0]?.hype ?? 0, unusual: (ownerRefunds[0]?.n ?? 0) >= 5 },
  };
}
