import "server-only";
import type { Types } from "mongoose";
import type { ICommunity } from "../models/Community";
import { Membership } from "../models/Membership";
import { GroupPass, type IGroupPass, type ISubcommunity } from "../models/Subcommunity";
import { sid } from "./helpers";
import { notify } from "./push.service";

/*
 * Paid groups' price changes and refunds (Dec 2026, Jonah):
 *  - a price rise never reaches anyone sooner than 7 days after they're told: renewals before then pay the old price;
 *    a drop is the price at the next renewal. Everyone paying monthly hears it, and sees it once in the group;
 *  - deleting a paid group gives Hype back at once: a monthly one, the unused part of the month running; a one-off one,
 *    in full to anyone who paid in the last 30 days. Nothing else refunds (leaving, removal, a lapse, a price change).
 */

const DAY_MS = 86_400_000;
export const PRICE_NOTICE_DAYS = 7;
/** a one-off group deleted: who paid within this long gets it all back */
export const ONE_OFF_REFUND_DAYS = 30;

const addMonth = (d: Date) => {
  const x = new Date(d);
  x.setUTCMonth(x.getUTCMonth() + 1);
  return x;
};
const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
const hype = (n: number) => `${n.toLocaleString("en-NG")} Hype`;

/** what a monthly pass's next renewal costs: the price now, or the old one while a rise is still inside its notice */
export function priceFor(p: Pick<IGroupPass, "until" | "lockedPrice" | "lockedUntil">, sub: Pick<ISubcommunity, "price">): number {
  const now = sub.price ?? 0;
  if (p.lockedPrice == null || !p.lockedUntil || !p.until || +p.until >= +p.lockedUntil) return now;
  return Math.min(p.lockedPrice, now);
}

/** monthly payers now: a pass not ended, paid up or in its grace days (the owner's "this tells N people") */
export async function payersOf(subId: Types.ObjectId): Promise<number> {
  return GroupPass.countDocuments({ subcommunityId: subId, until: { $type: "date", $gt: new Date(Date.now() - 3 * DAY_MS) }, endedAt: null });
}

/**
 * The community's owner changed a monthly group's price: everyone paying for it hears the old price, the new one and the
 * day it first applies to them. A rise: their first renewal 7 or more days from now; a drop: their next renewal.
 */
export async function announcePriceChange(sub: ISubcommunity, community: Pick<ICommunity, "_id" | "slug" | "name">, before: number, after: number) {
  if (sub.billing !== "monthly" || before === after || !before || !after) return;
  const now = new Date();
  const lockTo = new Date(+now + PRICE_NOTICE_DAYS * DAY_MS);
  const rise = after > before;
  const passes = await GroupPass.find({ subcommunityId: sub._id, until: { $type: "date", $gt: new Date(+now - 3 * DAY_MS) }, endedAt: null }).lean<IGroupPass[]>();
  if (!passes.length) return;
  // the group's owner and admins don't pay (Dec 2026): not told either
  const staff = new Set((await Membership.find({ subcommunityId: sub._id, userId: { $in: passes.map((p) => p.userId) }, role: { $in: ["owner", "admin"] } }).select("userId").lean<{ userId: Types.ObjectId }[]>()).map((m) => sid(m.userId)));
  const href = `/communities/${community.slug}?g=${sub.slug}`;
  for (const p of passes) {
    if (staff.has(sid(p.userId))) continue;
    // what they'd pay before this change (an earlier rise still in its notice counts)
    const was = priceFor(p, { price: before });
    let starts = new Date(p.until!);
    if (+starts < +now) starts = now; // in its grace days: due now
    if (rise) while (+starts < +lockTo) starts = addMonth(starts);
    await GroupPass.updateOne(
      { _id: p._id },
      { $set: { ...(rise ? { lockedPrice: was, lockedUntil: starts } : {}), priceNotice: { from: was, to: after, startsOn: starts } } },
    );
    notify(
      [p.userId],
      { title: `${sub.name}'s price is changing`, body: `From ${hype(was)} to ${hype(after)} a month, from ${day(starts)}. You can turn off auto-renew any time in the group.`, data: { href } },
      { category: "community", ref: `group-price:${sid(sub._id)}` },
    );
  }
}

type Refund = { userId: Types.ObjectId; paymentId: Types.ObjectId; hype: number; part: boolean };

/** a monthly payment's period start, from its reference (kgp_<group>_<person>_<yyyymmdd>) */
const periodStart = (reference: string): Date | null => {
  const m = /_(\d{4})(\d{2})(\d{2})$/.exec(reference);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
};

/**
 * What deleting a group would give back now, to whom (the owner sees the totals first). Read from the group's payments
 * themselves, not from who holds a pass, so a renewal that went through a moment ago is in it too. Monthly: the part of
 * the month each payment paid for that hasn't been used; once: everything paid in the last 30 days. Never one already
 * refunded (by the owner or Klique), and never more than was paid.
 */
async function refundsOf(sub: ISubcommunity): Promise<Refund[]> {
  const { Payment } = await import("../models/Money");
  const now = Date.now();
  const pays = await Payment.find({ kind: "group", communityId: sub.communityId, reference: { $regex: `^kgp_${sid(sub._id)}_` }, status: "paid", refundedAt: null })
    .select("_id userId hype paidAt reference")
    .lean<{ _id: Types.ObjectId; userId: Types.ObjectId; hype?: number; paidAt: Date | null; reference: string }[]>();
  const out: Refund[] = [];
  for (const pay of pays) {
    const paid = pay.hype ?? 0;
    if (!paid) continue;
    const start = periodStart(pay.reference);
    if (start) {
      const until = addMonth(start);
      if (+until <= now) continue;
      const left = Math.floor((paid * (+until - Math.max(now, +start))) / Math.max(1, +until - +start));
      if (left > 0) out.push({ userId: pay.userId, paymentId: pay._id, hype: Math.min(paid, left), part: left < paid });
    } else if (pay.paidAt && now - +pay.paidAt <= ONE_OFF_REFUND_DAYS * DAY_MS) {
      out.push({ userId: pay.userId, paymentId: pay._id, hype: paid, part: false });
    }
  }
  // people whose account is gone: nothing to give back to (their payment stays as it is)
  const { User } = await import("../models/User");
  const alive = new Set((await User.find({ _id: { $in: out.map((r) => r.userId) } }).select("_id").lean<{ _id: Types.ObjectId }[]>()).map((u) => sid(u._id)));
  return out.filter((r) => alive.has(sid(r.userId)));
}

export async function refundPreview(sub: ISubcommunity): Promise<{ people: number; hype: number; billing: "once" | "monthly" }> {
  const r = await refundsOf(sub);
  return { people: r.length, hype: r.reduce((n, x) => n + x.hype, 0), billing: sub.billing === "monthly" ? "monthly" : "once" };
}

/**
 * The group is being deleted: everyone owed gets their Hype back at once, and hears it. Each payment once (its
 * `refundedAt` is claimed first). The community's share comes off its earnings exactly as a shop refund's does
 * (clawBackShare): off the payment, a waiting payout shrinks, or, already paid out, off the next payout.
 */
export async function refundOnDelete(sub: ISubcommunity, community: Pick<ICommunity, "_id" | "slug" | "name" | "ownerId">): Promise<{ people: number; hype: number }> {
  const { Payment } = await import("../models/Money");
  const gifts = await import("./hype.service");
  const refunds = await refundsOf(sub);
  let people = 0;
  let total = 0;
  for (const r of refunds) {
    // one going wrong never stops the others, nor the deletion (it's logged for Klique to finish by hand)
    try {
    const pay = await Payment.findOneAndUpdate({ _id: r.paymentId, status: "paid", refundedAt: null }, { $set: { refundedAt: new Date() } }, { returnDocument: "after" }).lean<{ _id: Types.ObjectId; communityId: Types.ObjectId; hype?: number; net: number; amount: number; fee: number; payoutId: Types.ObjectId | null; status: string }>();
    if (!pay) continue;
    const paid = pay.hype || r.hype;
    const share = Math.min(pay.net, Math.round((pay.net * r.hype) / Math.max(1, paid)));
    const value = Math.round((pay.amount * r.hype) / Math.max(1, paid));
    // the share comes back exactly as a shop refund's does (shop-moderation clawBackShare): off the payment, or a
    // payout still waiting shrinks, or, paid out already, off the next payout
    await Payment.updateOne({ _id: pay._id }, { $set: { refundAmount: value, ...(r.part ? {} : { status: "refunded" }) } });
    await (await import("./shop-moderation.service")).clawBackShare(pay, share, !r.part);
    await gifts.moveHype(r.userId, r.hype, "refund", `Refund: ${sub.name.slice(0, 60)} (deleted)`, `group-refund:${sid(pay._id)}`);
    // paid partly with free Hype: that part comes back as free Hype (the one rule, shop-moderation freeHypeBack)
    await (await import("./shop-moderation.service")).freeHypeBack(r.userId, pay, r.hype);
    notify(
      [r.userId],
      { title: `${sub.name} was deleted`, body: `${hype(r.hype)} is back in your balance${r.part ? " for the days you hadn't used" : ""}. It's in your Hype history.`, data: { href: "/settings?tab=hype" } },
      { category: "community", ref: `group-refund:${sid(sub._id)}` },
    );
    people++;
    total += r.hype;
    } catch (e) {
      console.error("[group delete] refund", sid(r.paymentId), (e as Error)?.message);
    }
  }
  if (people)
    notify(
      [community.ownerId],
      { title: `${sub.name}: ${people === 1 ? "1 person" : `${people} people`} refunded`, body: `${hype(total)} went back as the group was deleted. Its share comes off ${community.name}'s earnings.`, data: { href: `/communities/${community.slug}?settings=payouts` } },
      { category: "admin", ref: `money:${sid(community._id)}` },
    );
  return { people, hype: total };
}
