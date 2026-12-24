import "server-only";
import type { Types } from "mongoose";
import { ChannelMember } from "../models/Channel";
import { Community, type ICommunity } from "../models/Community";
import { Membership } from "../models/Membership";
import { GroupPass, Subcommunity, type IGroupPass, type ISubcommunity } from "../models/Subcommunity";
import { User, type IUser } from "../models/User";
import { recountMembers, sid } from "./helpers";
import { notify } from "./push.service";
import { chargeForGroup, GRACE_DAYS, periodKey } from "./subcommunities.service";

/*
 * Monthly paid groups (Dec 2026), run once a day (the daily cron):
 *  1. three days before a renewal, someone without enough Hype for it hears so (once a month), with a way to top up;
 *  2. on the day, the month's Hype comes out of their balance (one payment per person, group and month: the payment's
 *     reference makes a second run that day a no-op), the community getting its usual share;
 *  3. short of Hype on the day, they keep access for 3 more days (and hear about it); after that, or at the end of a
 *     month with auto-renew off, they're out of the group (paying again lets them back in).
 * Only people still in the group are charged or warned: someone who left (or was removed or banned) has auto-renew
 * turned off then (spaces.service stopGroupRenewals), and is checked again here before any charge.
 */

const DAY_MS = 86_400_000;
const BATCH = 2000;

type Loaded = { sub: ISubcommunity; community: ICommunity };

async function loader() {
  const subs = new Map<string, Loaded | null>();
  return async (id: Types.ObjectId): Promise<Loaded | null> => {
    const key = sid(id);
    if (subs.has(key)) return subs.get(key)!;
    const sub = await Subcommunity.findById(id).lean<ISubcommunity>();
    const community = sub ? await Community.findById(sub.communityId).lean<ICommunity>() : null;
    const v = sub && community && sub.billing === "monthly" && (sub.price ?? 0) > 0 ? { sub, community } : null;
    subs.set(key, v);
    return v;
  };
}

const groupHref = (l: Loaded) => `/communities/${l.community.slug}?g=${l.sub.slug}`;

/** still in the group (any role, not banned): only they renew */
const inGroup = async (p: IGroupPass, l: Loaded) => !!(await Membership.exists({ userId: p.userId, communityId: l.community._id, subcommunityId: l.sub._id, status: "active" }));
/** not in the group any more: no more renewals (what they paid for runs out as usual) */
const stopRenewing = (p: IGroupPass) => GroupPass.updateOne({ _id: p._id, autoRenew: true }, { $set: { autoRenew: false } });

/** the lapsed passes are handled a page at a time, oldest first, for up to this long per run (the rest the next day) */
const LAPSE_PAGE = 500;
const LAPSE_MS = 60_000;

export async function renewGroupPasses(now = new Date()): Promise<{ warned: number; renewed: number; short: number; ended: number }> {
  const load = await loader();
  let warned = 0;
  let renewed = 0;
  let short = 0;
  let ended = 0;

  // 1. coming up in 3 days, auto-renew on, not enough Hype: tell them (once a month)
  const soon = await GroupPass.find({ until: { $type: "date", $gt: now, $lte: new Date(+now + GRACE_DAYS * DAY_MS) }, autoRenew: true, warnedAt: null }).limit(BATCH).lean<IGroupPass[]>();
  for (const p of soon) {
    const l = await load(p.subcommunityId);
    if (!l) continue;
    if (!(await inGroup(p, l))) {
      await stopRenewing(p);
      continue;
    }
    // the Hype groups are paid with (giftHype; the old `hype` field is the retired one)
    const u = await User.findById(p.userId).select("giftHype").lean<Pick<IUser, "giftHype">>();
    if ((u?.giftHype ?? 0) >= (l.sub.price ?? 0)) continue;
    await GroupPass.updateOne({ _id: p._id }, { $set: { warnedAt: now } });
    notify([p.userId], { title: `Top up to keep ${l.sub.name}`, body: `It renews on ${p.until!.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} for ${(l.sub.price ?? 0).toLocaleString("en-NG")} Hype, and you don't have enough yet.`, data: { href: groupHref(l) } }, { category: "community", ref: `community:${sid(l.community._id)}` });
    warned++;
  }

  // 2. due (and still in the grace days), auto-renew on: take this month's Hype
  const due = await GroupPass.find({ until: { $type: "date", $lte: now, $gt: new Date(+now - GRACE_DAYS * DAY_MS) }, autoRenew: true }).limit(BATCH).lean<IGroupPass[]>();
  for (const p of due) {
    const l = await load(p.subcommunityId);
    if (!l) continue;
    // left, removed or banned since: never charged; their month ends as it would with auto-renew off
    if (!(await inGroup(p, l))) {
      await stopRenewing(p);
      continue;
    }
    const u = await User.findById(p.userId).select("displayName").lean<Pick<IUser, "_id" | "displayName">>();
    if (!u) continue;
    try {
      // the period is the day it was due, so the month runs on without a gap (and a second run that day pays nothing)
      await chargeForGroup(u, l.community, l.sub, l.sub.price ?? 0, periodKey(p.until!), p.until!);
      renewed++;
    } catch (e) {
      if ((e as { code?: string })?.code !== "not_enough_hype") {
        console.warn("[group renew]", sid(p._id), (e as Error)?.message);
        continue;
      }
      // short: say so once for this lapse (the warning before it was for the same month, so it's sent again here)
      if (!p.warnedAt || +p.warnedAt < +p.until!) {
        await GroupPass.updateOne({ _id: p._id }, { $set: { warnedAt: now } });
        const ends = new Date(+p.until! + GRACE_DAYS * DAY_MS).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
        notify([p.userId], { title: `${l.sub.name} couldn't renew`, body: `You need ${(l.sub.price ?? 0).toLocaleString("en-NG")} Hype. Top up by ${ends} to keep your place.`, data: { href: groupHref(l) } }, { category: "community", ref: `community:${sid(l.community._id)}` });
      }
      short++;
    }
  }

  // 3. lapsed: auto-renew off and the month is over, or 3 days past due without paying. Out of the group. Every lapsed
  // pass not handled yet, oldest first, a page at a time (each one marked handled, so none is looked at twice and none
  // is left behind however many there are); a run stops after a minute and the next day carries on
  const started = Date.now();
  const lapsed: Record<string, unknown> = { endedAt: null, $or: [{ autoRenew: false, until: { $type: "date", $lte: now } }, { until: { $type: "date", $lte: new Date(+now - GRACE_DAYS * DAY_MS) } }] };
  const failed: Types.ObjectId[] = [];
  while (Date.now() - started < LAPSE_MS) {
    const over = await GroupPass.find({ ...lapsed, ...(failed.length ? { _id: { $nin: failed } } : {}) }).sort({ until: 1, _id: 1 }).limit(LAPSE_PAGE).lean<IGroupPass[]>();
    if (!over.length) break;
    for (const p of over) {
      // claimed first (only while it's still lapsed: paying again at this moment moves `until` and clears endedAt)
      const claimed = await GroupPass.updateOne({ _id: p._id, endedAt: null, until: p.until }, { $set: { endedAt: now } });
      if (!claimed.modifiedCount) continue;
      const l = await load(p.subcommunityId);
      if (!l) continue;
      // the group's owner and admins stay (they run it); members leave. Stopped half way: handed back for the next run
      let gone: { deletedCount?: number };
      try {
        gone = await Membership.deleteOne({ userId: p.userId, communityId: l.community._id, subcommunityId: l.sub._id, role: "member" });
        if (gone.deletedCount) {
          await ChannelMember.deleteMany({ userId: p.userId, communityId: l.community._id, subcommunityId: l.sub._id });
          await recountMembers(l.community._id, l.sub._id);
        }
      } catch (e) {
        await GroupPass.updateOne({ _id: p._id, endedAt: now }, { $set: { endedAt: null } }).catch(() => undefined);
        failed.push(p._id);
        console.warn("[group renew] lapse", sid(p._id), (e as Error)?.message);
        continue;
      }
      if (!gone.deletedCount) continue;
      notify([p.userId], { title: `Your month in ${l.sub.name} has ended`, body: `Join again for ${(l.sub.price ?? 0).toLocaleString("en-NG")} Hype a month whenever you like.`, data: { href: groupHref(l) } }, { category: "community", ref: `community:${sid(l.community._id)}` });
      ended++;
    }
    if (over.length < LAPSE_PAGE) break;
  }
  return { warned, renewed, short, ended };
}
