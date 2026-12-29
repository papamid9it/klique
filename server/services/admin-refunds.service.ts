import "server-only";
import { Types } from "mongoose";
import { badRequest, conflict, forbidden, notFound } from "../http/errors";
import { ChannelMember } from "../models/Channel";
import { Community, type ICommunity } from "../models/Community";
import { HypeEntry, type IHypeEntry } from "../models/Hype";
import { Membership } from "../models/Membership";
import { Payment, type IPayment } from "../models/Money";
import { ShopPurchase } from "../models/ShopItem";
import { GroupPass, Subcommunity } from "../models/Subcommunity";
import type { IUser } from "../models/User";
import { logAction } from "./admin.service";
import { recountMembers, sid } from "./helpers";
import type { AdminSpendDTO, OwnerRefundDTO } from "@/lib/types";
import { notify } from "./push.service";
import { clawBackShare, freeHypeBack, refundPurchase } from "./shop-moderation.service";

/*
 * A site admin puts right a Hype payment someone complains about (Dec 2026, Admin → People → their Hype spends): one
 * Refund on each spend, a reason required, once. One path for the money (shop-moderation): the community's share comes
 * back as a shop refund's does, the free-Hype part goes back as free Hype, the person and the owner are told, and it's
 * in the audit log. Shop purchases go through refundPurchase itself; a group payment can also take them out of the
 * group; a shop look is Klique's own money, so only the Hype goes back (and the shop loses the look). Top-ups, plans
 * and ads are refunded where their money is (Paystack, Apple, Google).
 */

type SpendKind = AdminSpendDTO["kind"];

const LIMIT = 40;
const kindOf = (ref: string | null): SpendKind | null => (ref?.startsWith("shop-look:") ? "look" : ref?.startsWith("shop:") ? "shop" : ref?.startsWith("group:") ? "group" : ref?.startsWith("cause:") ? "cause" : null);
const payIdOf = (ref: string) => {
  const id = ref.slice(ref.indexOf(":") + 1);
  return Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;
};
/** a group payment's group, from its reference (kgp_<group>_<person>[_<month>]) */
const groupOf = (reference: string) => {
  const id = reference.split("_")[1];
  return id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;
};

/** Their recent Hype spends that can be refunded here, newest first, each saying whether it already was. */
export async function listSpends(userId: Types.ObjectId): Promise<AdminSpendDTO[]> {
  const rows = await HypeEntry.find({ userId, amount: { $lt: 0 }, kind: { $in: ["shop", "group", "cause"] } }).sort({ createdAt: -1 }).limit(LIMIT).lean<IHypeEntry[]>();
  const spends = rows.flatMap((r) => (kindOf(r.ref) ? [{ r, kind: kindOf(r.ref)! }] : []));
  const payIds = spends.filter((x) => x.kind !== "look").flatMap((x) => (payIdOf(x.r.ref!) ? [payIdOf(x.r.ref!)!] : []));
  const [pays, refundLines] = await Promise.all([
    Payment.find({ _id: { $in: payIds } }).select("_id status refundedAt reference").lean<Pick<IPayment, "_id" | "status" | "refundedAt" | "reference">[]>(),
    HypeEntry.find({ userId, kind: "refund", ref: { $in: spends.map((x) => (x.kind === "look" ? `look-refund:${sid(x.r._id)}` : `${x.kind}-refund:${sid(payIdOf(x.r.ref!) ?? x.r._id)}`)) } }).select("ref").lean<{ ref: string }[]>(),
  ]);
  const pay = new Map(pays.map((p) => [sid(p._id), p]));
  const back = new Set(refundLines.map((x) => x.ref));
  const groups = [...new Set(pays.flatMap((p) => (p.reference?.startsWith("kgp_") && groupOf(p.reference) ? [sid(groupOf(p.reference)!)] : [])))];
  const inGroups = new Set((await Membership.find({ userId, subcommunityId: { $in: groups.map((g) => new Types.ObjectId(g)) }, status: "active" }).select("subcommunityId").lean<{ subcommunityId: Types.ObjectId }[]>()).map((m) => sid(m.subcommunityId)));
  return spends.map(({ r, kind }) => {
    const p = kind === "look" ? null : pay.get(sid(payIdOf(r.ref!) ?? r._id));
    const refunded = kind === "look" ? back.has(`look-refund:${sid(r._id)}`) : !p || p.status === "refunded" || !!p.refundedAt || back.has(`${kind}-refund:${sid(p._id)}`);
    const g = kind === "group" && p?.reference ? groupOf(p.reference) : null;
    return { id: sid(r._id), kind, note: r.note, hype: -r.amount, at: r.createdAt.toISOString(), refunded, ...(g ? { inGroup: inGroups.has(sid(g)) } : {}) };
  });
}

/** Refund one spend of theirs. A group payment: `leaveGroup` takes them out of the group too. */
export async function refundSpend(admin: IUser, userId: Types.ObjectId, entryId: string, reason: string, leaveGroup = false): Promise<{ refunded: number }> {
  const why = reason.trim();
  if (!why) throw badRequest("Say why: they see it.");
  const entry = Types.ObjectId.isValid(entryId) ? await HypeEntry.findOne({ _id: entryId, userId, amount: { $lt: 0 } }).lean<IHypeEntry>() : null;
  const kind = entry ? kindOf(entry.ref) : null;
  if (!entry || !kind) throw notFound("We couldn't find that payment.");
  if (kind === "shop") {
    const payId = payIdOf(entry.ref!);
    const purchase = payId ? await ShopPurchase.findOne({ paymentId: payId, userId }).select("_id").lean<{ _id: Types.ObjectId }>() : null;
    if (!purchase) throw conflict("It was already refunded.");
    return { refunded: (await refundPurchase(admin, sid(purchase._id), why)).refunded };
  }
  if (kind === "group") return refundGroupPayment(admin, userId, payIdOf(entry.ref!), why, leaveGroup);
  if (kind === "cause") return refundCauseGift(admin, payIdOf(entry.ref!), why, userId);
  return refundLook(admin, userId, entry, why);
}

/**
 * A gift to a cause, taken back by Klique (Dec 2026, Jonah: site admins only, for mistakes and fraud; gifts are
 * otherwise never refunded). The same money path as a group payment's: claimed once (paid → refunded) before anything
 * moves, so two admins at once refund it once; the community's share comes off its earnings, or its next payout if it
 * was paid out; the free-Hype part goes back as free Hype. It leaves the cause's total, and its supporters when it was
 * their only gift. Its goal isn't announced again if the total drops below and climbs back (goalReachedFor stays).
 * The owner is told a gift was refunded, never who gave it when it was anonymous.
 */
export async function refundCauseGift(admin: IUser, payId: Types.ObjectId | null, why: string, userId?: Types.ObjectId, by: "klique" | "owner" = "klique") {
  // a deleted account: nobody to give the Hype back to, so nothing moves (the community keeps its share)
  const giver = payId ? await Payment.findById(payId).select("userId").lean<{ userId: Types.ObjectId }>() : null;
  const { User } = await import("../models/User");
  if (giver && !(await User.exists({ _id: giver.userId }))) throw forbidden("That person's account is gone, so there's no one to give the Hype back to.");
  const pay = payId ? await Payment.findOneAndUpdate({ _id: payId, kind: "donation", status: "paid", refundedAt: null, ...(userId ? { userId } : {}) }, { $set: { status: "refunded", refundedAt: new Date() } }, { returnDocument: "before" }).lean<IPayment>() : null;
  if (!pay) throw conflict("It was already refunded.");
  const hype = pay.hype ?? 0;
  if (!hype) throw badRequest("There's no Hype to give back.");
  await Payment.updateOne({ _id: pay._id }, { $set: { refundAmount: pay.amount } });
  const payout = await clawBackShare(pay, pay.net, true);
  const gifts = await import("./hype.service");
  const { DonationButton } = await import("../models/Money");
  const cause = pay.buttonId ? await DonationButton.findById(pay.buttonId).select("title label").lean<{ title: string; label?: string }>() : null;
  const what = cause ? cause.label || cause.title : "a cause";
  await gifts.moveHype(pay.userId, hype, "refund", `Refund: contribution to ${what}`.slice(0, 100), `cause-refund:${sid(pay._id)}`, admin._id);
  await freeHypeBack(pay.userId, pay, hype);
  if (pay.buttonId) {
    // still a supporter while another gift of theirs stands
    const another = await Payment.exists({ buttonId: pay.buttonId, userId: pay.userId, status: "paid", _id: { $ne: pay._id } });
    // never below nothing, whatever the counts were
    await DonationButton.updateOne({ _id: pay.buttonId }, [{ $set: { raisedHype: { $max: [0, { $subtract: [{ $ifNull: ["$raisedHype", 0] }, hype] }] }, raised: { $max: [0, { $subtract: [{ $ifNull: ["$raised", 0] }, pay.amount] }] }, ...(another ? {} : { donors: { $max: [0, { $subtract: [{ $ifNull: ["$donors", 0] }, 1] }] } }) } }], { updatePipeline: true });
  }
  // any open complaint about it is settled by this refund (the giver hears "Your Hype is back" below)
  const { Report } = await import("../models/Safety");
  await Report.updateMany({ targetType: "causeGift", targetId: pay._id, status: { $in: ["open", "reviewing"] } }, { $set: { status: "actioned" } });
  const anonymous = pay.message === "anonymous";
  const c = await Community.findById(pay.communityId).select("slug name ownerId").lean<Pick<ICommunity, "_id" | "slug" | "name" | "ownerId">>();
  await logAction(admin, by === "owner" ? "owner.refund" : "cause.refund", "community", pay.communityId, c?.name ?? "A community", `${hype.toLocaleString("en-NG")} Hype back for a contribution to ${what}${anonymous ? " (given anonymously)" : ""}${by === "owner" ? ", by the owner" : ""}${payout?.status === "paid" ? " (after payout: from its next one)" : ""}. ${why}`, c ? `/communities/${c.slug}?settings=payouts` : null, pay.communityId);
  notify([pay.userId], { title: "Your Hype is back", body: `${hype.toLocaleString("en-NG")} Hype was refunded for your contribution to ${what}${by === "owner" && c ? ` by ${c.name}` : ""}. ${why} It's in your Hype history.`, data: { href: "/settings?tab=hype" } }, { category: "points", ref: `refund:${sid(pay._id)}` });
  // the owner (when Klique did it): that a gift was refunded, never who gave it
  if (c && by === "klique") notify([c.ownerId], { title: `A contribution to ${what} was refunded`, body: `${hype.toLocaleString("en-NG")} Hype went back to the contributor. Its share comes off ${c.name}'s earnings.`, data: { href: `/communities/${c.slug}?settings=payouts` } }, { category: "admin", ref: `money:${sid(c._id)}` });
  return { refunded: hype };
}

async function refundGroupPayment(admin: IUser, userId: Types.ObjectId, payId: Types.ObjectId | null, why: string, leaveGroup: boolean, by: "klique" | "owner" = "klique") {
  // once: the payment is claimed (paid → refunded) before anything moves
  const pay = payId ? await Payment.findOneAndUpdate({ _id: payId, userId, status: "paid", refundedAt: null }, { $set: { status: "refunded", refundedAt: new Date() } }, { returnDocument: "before" }).lean<IPayment>() : null;
  if (!pay) throw conflict("It was already refunded.");
  const hype = pay.hype ?? 0;
  if (!hype) throw badRequest("It was free: there's no Hype to give back.");
  await Payment.updateOne({ _id: pay._id }, { $set: { refundAmount: pay.amount } });
  const payout = await clawBackShare(pay, pay.net, true);
  const gifts = await import("./hype.service");
  await gifts.moveHype(userId, hype, "refund", `Refund: ${(pay.message || "a paid group").slice(0, 80)}`, `group-refund:${sid(pay._id)}`, admin._id);
  await freeHypeBack(userId, pay, hype);
  const subId = groupOf(pay.reference);
  const sub = subId ? await Subcommunity.findById(subId).select("_id name slug communityId").lean<{ _id: Types.ObjectId; name: string; slug: string; communityId: Types.ObjectId }>() : null;
  if (sub && leaveGroup) {
    // out of the group (members only: its owner and admins run it), and nothing more to renew
    const gone = await Membership.deleteOne({ userId, subcommunityId: sub._id, role: "member" });
    if (gone.deletedCount) {
      await ChannelMember.deleteMany({ userId, subcommunityId: sub._id });
      await recountMembers(sub.communityId, sub._id);
    }
    await GroupPass.deleteOne({ subcommunityId: sub._id, userId });
  } else if (sub) {
    // staying: what they paid for is theirs as before, but this payment no longer renews by itself
    await GroupPass.updateOne({ subcommunityId: sub._id, userId, paymentId: pay._id }, { $set: { autoRenew: false } });
  }
  const c = await Community.findById(pay.communityId).select("slug name ownerId").lean<Pick<ICommunity, "_id" | "slug" | "name" | "ownerId">>();
  const what = sub?.name ?? (pay.message || "a paid group");
  await logAction(admin, by === "owner" ? "owner.refund" : "group.refund", "community", pay.communityId, c?.name ?? "A community", `${hype.toLocaleString("en-NG")} Hype back for ${what}${by === "owner" ? ", by the owner" : ""}${leaveGroup ? " (taken out of the group)" : ""}${payout?.status === "paid" ? " (after payout: from its next one)" : ""}. ${why}`, c ? `/communities/${c.slug}?settings=payouts` : null, pay.communityId);
  notify([userId], { title: "Your Hype is back", body: `${hype.toLocaleString("en-NG")} Hype was refunded for ${what}${by === "owner" && c ? ` by ${c.name}` : ""}. ${why}${leaveGroup ? " You're no longer in the group." : ""} It's in your Hype history.`, data: { href: "/settings?tab=hype" } }, { category: "points", ref: `refund:${sid(pay._id)}` });
  if (c && by === "klique") notify([c.ownerId], { title: `A payment for ${what} was refunded`, body: `${hype.toLocaleString("en-NG")} Hype went back to the member: ${why} Its share comes off ${c.name}'s earnings.`, data: { href: `/communities/${c.slug}?settings=payouts` } }, { category: "admin", ref: `money:${sid(c._id)}` });
  return { refunded: hype };
}

/** A shop look (Klique's own money, no community share): the Hype back, and the shop no longer has the look. */
async function refundLook(admin: IUser, userId: Types.ObjectId, entry: IHypeEntry, why: string) {
  const hype = -entry.amount;
  const ref = `look-refund:${sid(entry._id)}`;
  // once: the spend line is claimed first (two admins pressing at once: one refund)
  const claimed = await HypeEntry.updateOne({ _id: entry._id, refundedAt: { $exists: false } }, { $set: { refundedAt: new Date() } });
  if (!claimed.modifiedCount || (await HypeEntry.exists({ userId, kind: "refund", ref }))) throw conflict("It was already refunded.");
  // shop-look:<community>:<look:part,look:part> (the parts have colons of their own)
  const rest = entry.ref!.slice("shop-look:".length);
  const cid = rest.slice(0, rest.indexOf(":"));
  const list = rest.slice(rest.indexOf(":") + 1);
  const grants = (list ?? "").split(",").filter(Boolean);
  const gifts = await import("./hype.service");
  // the history line is the claim (one per spend: a second refund finds it)
  const balance = await gifts.moveHype(userId, hype, "refund", `Refund: ${entry.note.slice(0, 80)}`, ref, admin._id);
  if (balance === null) {
    await HypeEntry.updateOne({ _id: entry._id }, { $unset: { refundedAt: 1 } });
    throw conflict("That couldn't go through. Try again.");
  }
  if (entry.free) await (await import("../models/User")).User.updateOne({ _id: userId }, { $inc: { freeHype: Math.min(entry.free, hype) } });
  const c = Types.ObjectId.isValid(cid) ? await Community.findById(cid).select("slug name ownerId shop").lean<ICommunity>() : null;
  if (c && grants.length) {
    // the shop loses those parts (stops wearing them too), and what was paid towards each look comes off
    const on = (c.shop?.look?.on ?? {}) as Record<string, string | null>;
    const looks = new Set(grants.map((g) => g.split(":")[0]));
    const off = Object.fromEntries(Object.entries(on).filter(([, k]) => k && looks.has(k)).map(([part]) => [`shop.look.on.${part}`, null]));
    const paid = (c.shop?.look?.paid ?? {}) as Record<string, number>;
    const byLook = entry.looks ?? Object.fromEntries([...looks].map((k) => [k, Math.floor(hype / looks.size)]));
    const less = Object.fromEntries(Object.entries(byLook).map(([k, n]) => [`shop.look.paid.${k}`, Math.max(0, (paid[k] ?? 0) - n)]));
    await Community.updateOne({ _id: c._id }, { $pull: { "shop.look.owned": { $in: grants } }, $set: { ...off, ...less, "shop.lookRev": Date.now() } });
  }
  await logAction(admin, "look.refund", "community", c?._id ?? userId, c?.name ?? "A shop", `${hype.toLocaleString("en-NG")} Hype back for ${entry.note}. ${why}`, c ? `/communities/${c.slug}` : null, c?._id ?? null);
  notify([userId], { title: "Your Hype is back", body: `${hype.toLocaleString("en-NG")} Hype was refunded for ${entry.note}. ${why} It's in your Hype history.`, data: { href: "/settings?tab=hype" } }, { category: "points", ref: ref });
  if (c && sid(c.ownerId) !== sid(userId)) notify([c.ownerId], { title: `A shop look for ${c.name} was refunded`, body: `${hype.toLocaleString("en-NG")} Hype went back: ${why} The shop no longer has it.`, data: { href: `/communities/${c.slug}` } }, { category: "admin", ref: ref });
  return { refunded: hype };
}

/* ------------------------------- the owner's refunds ------------------------------- */

/** an owner refunds within this long of the purchase */
export const OWNER_REFUND_DAYS = 30;
/** at most this many a day per community */
export const OWNER_REFUNDS_PER_DAY = 10;
const PAID_OUT_WHY = "Paid out to you already, so it can't be refunded here. The buyer can report it to Klique.";

/**
 * Which of a community's payments its owner can refund now (Dec 2026): shop unlocks and paid group payments in Hype,
 * within 30 days, not refunded, and not paid out already (a payout still waiting is fine: it gets smaller).
 */
export async function refundStates(communityId: Types.ObjectId, pays: Pick<IPayment, "_id" | "kind" | "status" | "refundedAt" | "hype" | "paidAt" | "createdAt" | "payoutId">[]): Promise<Map<string, OwnerRefundDTO>> {
  const out = new Map<string, OwnerRefundDTO>();
  const mine = pays.filter((p) => p.kind === "shop" || p.kind === "group" || p.kind === "donation");
  if (!mine.length) return out;
  const { Payout } = await import("../models/Money");
  const paidOut = new Set((await Payout.find({ _id: { $in: mine.flatMap((p) => (p.payoutId ? [p.payoutId] : [])) }, status: "paid" }).select("_id").lean<{ _id: Types.ObjectId }[]>()).map((x) => sid(x._id)));
  const today = await Payment.countDocuments({ communityId, refundedById: { $ne: null }, refundedAt: { $gte: new Date(Date.now() - 86_400_000) } });
  for (const p of mine) {
    const at = p.paidAt ?? p.createdAt;
    out.set(
      sid(p._id),
      p.status === "refunded" || p.refundedAt
        ? { state: "done" }
        : !p.hype
          ? { state: "no", why: "It was free." }
          : p.payoutId && paidOut.has(sid(p.payoutId))
            ? { state: "no", why: PAID_OUT_WHY }
            : Date.now() - +at > OWNER_REFUND_DAYS * 86_400_000
              ? { state: "no", why: `Older than ${OWNER_REFUND_DAYS} days.` }
              : today >= OWNER_REFUNDS_PER_DAY
                ? { state: "no", why: `You've refunded ${OWNER_REFUNDS_PER_DAY} in the last 24 hours. Try again later.` }
                : { state: "can" },
    );
  }
  return out;
}

/**
 * The community's owner refunds one of its payments (never its admins or shop staff: the money is the owner's). The
 * same path as Klique's refunds (the share off the payment or a waiting payout, free Hype back as free, once), with a
 * reason the buyer sees; it's in the moderation log and, flagged by count, in the community's history in Admin.
 */
export async function ownerRefund(viewer: IUser, slug: string, paymentId: string, reason: string, leaveGroup = false): Promise<{ refunded: number }> {
  const why = reason.trim();
  if (!why) throw badRequest("Say why: the buyer sees it.");
  const { resolveSpaceFor } = await import("./spaces.service");
  const { space, access } = await resolveSpaceFor(viewer, slug);
  if (access.role !== "owner") throw forbidden("Only the community's owner can refund.");
  const c = space.community;
  const pay = Types.ObjectId.isValid(paymentId) ? await Payment.findOne({ _id: paymentId, communityId: c._id, kind: { $in: ["shop", "group", "donation"] } }).lean<IPayment>() : null;
  if (!pay) throw notFound("We couldn't find that payment.");
  const state = (await refundStates(c._id, [pay])).get(sid(pay._id));
  if (state?.state === "done") throw conflict("It was already refunded.");
  if (state?.state === "no") throw forbidden(state.why);
  // never more than the community has: what's available, or the payout still waiting that it's part of
  const { communityOwed } = await import("./money.service");
  const { Payout } = await import("../models/Money");
  const waiting = pay.payoutId ? !!(await Payout.exists({ _id: pay.payoutId, status: "requested" })) : false;
  const { available } = await communityOwed(c._id);
  if (!waiting && available < pay.net) throw forbidden(`Your community's balance is too low for this refund (₦${available.toLocaleString("en-NG")} available).`);
  const buyer = await (await import("../models/User")).User.findById(pay.userId).select("displayName").lean<{ displayName: string }>();
  if (!buyer) throw forbidden("That person's account is gone, so there's no one to give the Hype back to.");
  let refunded: number;
  if (pay.kind === "shop") {
    const purchase = await ShopPurchase.findOne({ paymentId: pay._id }).select("_id").lean<{ _id: Types.ObjectId }>();
    if (!purchase) throw conflict("It was already refunded.");
    refunded = (await refundPurchase(viewer, sid(purchase._id), why, "owner")).refunded;
  } else if (pay.kind === "donation") refunded = (await refundCauseGift(viewer, pay._id, why, undefined, "owner")).refunded;
  else refunded = (await refundGroupPayment(viewer, pay.userId, pay._id, why, leaveGroup, "owner")).refunded;
  await Payment.updateOne({ _id: pay._id }, { $set: { refundedById: viewer._id, refundReason: why.slice(0, 300), ...(pay.refundedAt ? {} : { refundedAt: new Date() }) } });
  const { ModAction } = await import("../models/ModAction");
  // a gift given anonymously stays so in the community's own log: no name, no person (Dec 2026)
  const hidden = pay.kind === "donation" && pay.message === "anonymous";
  const forWhat = pay.kind === "donation" ? "a contribution to a cause" : pay.message || "a payment";
  await ModAction.create({ communityId: c._id, actorId: viewer._id, action: "refund", targetType: hidden ? "cause" : "member", targetId: hidden ? (pay.buttonId ?? null) : pay.userId, label: `${refunded.toLocaleString("en-NG")} Hype to ${hidden ? "an anonymous contributor" : (buyer?.displayName ?? "someone")} for ${forWhat}: ${why}`.slice(0, 240), authorId: hidden ? null : pay.userId }).catch(() => {});
  return { refunded };
}
