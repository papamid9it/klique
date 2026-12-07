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

export async function renewGroupPasses(now = new Date()): Promise<{ warned: number; renewed: number; short: number; ended: number }> {
  const load = await loader();
  let warned = 0;
  let renewed = 0;
  let short = 0;
  let ended = 0;

  // 1. coming up in 3 days, auto-renew on, not enough Hype: tell them (once a month)
  const soon = await GroupPass.find({ until: { $gt: now, $lte: new Date(+now + GRACE_DAYS * DAY_MS) }, autoRenew: true, warnedAt: null }).limit(BATCH).lean<IGroupPass[]>();
  for (const p of soon) {
    const l = await load(p.subcommunityId);
    if (!l) continue;
    const u = await User.findById(p.userId).select("hype").lean<{ hype?: number }>();
    if ((u?.hype ?? 0) >= (l.sub.price ?? 0)) continue;
    await GroupPass.updateOne({ _id: p._id }, { $set: { warnedAt: now } });
    notify([p.userId], { title: `Top up to keep ${l.sub.name}`, body: `It renews on ${p.until!.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} for ${(l.sub.price ?? 0).toLocaleString("en-NG")} Hype, and you don't have enough yet.`, data: { href: groupHref(l) } }, { category: "community", ref: `community:${sid(l.community._id)}` });
    warned++;
  }

  // 2. due (and still in the grace days), auto-renew on: take this month's Hype
  const due = await GroupPass.find({ until: { $lte: now, $gt: new Date(+now - GRACE_DAYS * DAY_MS) }, autoRenew: true }).limit(BATCH).lean<IGroupPass[]>();
  for (const p of due) {
    const l = await load(p.subcommunityId);
    if (!l) continue;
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

  // 3. lapsed: auto-renew off and the month is over, or 3 days past due without paying. Out of the group
  const over = await GroupPass.find({ $or: [{ autoRenew: false, until: { $lte: now } }, { until: { $lte: new Date(+now - GRACE_DAYS * DAY_MS) } }] }).limit(BATCH).lean<IGroupPass[]>();
  for (const p of over) {
    const l = await load(p.subcommunityId);
    if (!l) continue;
    // the group's owner and admins stay (they run it); members leave
    const gone = await Membership.deleteOne({ userId: p.userId, communityId: l.community._id, subcommunityId: l.sub._id, role: "member" });
    if (!gone.deletedCount) continue;
    await ChannelMember.deleteMany({ userId: p.userId, communityId: l.community._id, subcommunityId: l.sub._id });
    await recountMembers(l.community._id, l.sub._id);
    notify([p.userId], { title: `Your month in ${l.sub.name} has ended`, body: `Join again for ${(l.sub.price ?? 0).toLocaleString("en-NG")} Hype a month whenever you like.`, data: { href: groupHref(l) } }, { category: "community", ref: `community:${sid(l.community._id)}` });
    ended++;
  }
  return { warned, renewed, short, ended };
}
