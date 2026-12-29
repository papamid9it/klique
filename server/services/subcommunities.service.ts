import type { z } from "zod";
import { r2Config } from "../env";
import { keyFromUrl } from "./r2";
import { deleteUploads } from "./media.service";
import type { SubcommunityDTO, UserBrief } from "@/lib/types";
import { LIMITS } from "@/lib/constants";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../http/errors";
import { rateLimit, rateLimitShared } from "../http/rate-limit";
import type { ICommunity } from "../models/Community";
import { Membership, type IMembership } from "../models/Membership";
import { GroupPass, Subcommunity, type IGroupPass, type ISubcommunity } from "../models/Subcommunity";
import { PAID_GROUP_FEE_PERCENT } from "@/lib/shop";
import { HYPE_ENABLED } from "@/lib/hype";
import { isSuspended } from "../policies/standing";
import type { Types } from "mongoose";
import { User, type IUser } from "../models/User";
import { canCreateGroup, spaceAccess, subAccessFrom } from "../policies/access";
import { isSiteAdmin } from "../policies/hosting";
import { ensureDefaultGroupChannels } from "./channels.service";
import { GHOST, loadBriefs, toBrief, toSubcommunity } from "../serializers";
import { hiddenUserIds } from "./blocks";
import { notify } from "./push.service";
import type { subCreateSchema, subUpdateSchema } from "../validators/schemas";
import { escapeRegex, purgeSpaceData, recountMembers, sid, uniqueSubSlug } from "./helpers";
import { joinPointsShort, resolveSpace, resolveSpaceFor } from "./spaces.service";
import { assertCanCreateGroup } from "./space-limits";

/**
 * The groups of `community` that `viewer` may see, with their access. Every group is private: you see the
 * groups you're in; the community's owner and site admins see them all.
 */
async function visibleSubs(viewer: IUser | null, community: ICommunity) {
  const subs = await Subcommunity.find({ communityId: community._id })
    .sort({ memberCount: -1, createdAt: 1 })
    .lean<ISubcommunity[]>();
  if (!subs.length || !viewer) return [];

  const memberships = await Membership.find({ userId: viewer._id, communityId: community._id }).lean<IMembership[]>();
  const parentM = memberships.find((m) => !m.subcommunityId) ?? null;
  const bySub = new Map(memberships.filter((m) => m.subcommunityId).map((m) => [sid(m.subcommunityId!), m]));

  // a paid group shows to every member of the community (not one banned from it), as a preview with its price
  const inCommunity = parentM?.status === "active";
  const paid = new Set((await GroupPass.find({ userId: viewer._id, subcommunityId: { $in: subs.map((s) => s._id) } }).select("subcommunityId").lean<{ subcommunityId: Types.ObjectId }[]>()).map((p) => sid(p.subcommunityId)));
  const owner = String(community.ownerId) === sid(viewer._id) || isSiteAdmin(viewer);
  return subs
    .map((s) => {
      const access = subAccessFrom(community, parentM, bySub.get(sid(s._id)) ?? null, isSiteAdmin(viewer), viewer.points ?? 0);
      const preview = !access.canView && (s.price ?? 0) > 0 && inCommunity && bySub.get(sid(s._id))?.status !== "banned";
      return { sub: s, access, preview, paid: paid.has(sid(s._id)), owner };
    })
    .filter(({ access, preview }) => access.canView || preview);
}

export async function countVisibleSubs(viewer: IUser | null, community: ICommunity): Promise<number> {
  return (await visibleSubs(viewer, community)).length;
}

export async function listSubcommunities(viewer: IUser | null, slug: string): Promise<SubcommunityDTO[]> {
  const space = await resolveSpace(slug);
  const parentAccess = await spaceAccess(space, viewer);
  if (!parentAccess.canView) throw forbidden("Join this community to see its groups.");

  const rows = await visibleSubs(viewer, space.community);
  return rows.map(({ sub, access, preview, paid, owner }) => toSubcommunity(sub, space.community, access, { preview, paid, owner }));
}

/** a monthly group: what the viewer's pass says (paid up to, auto-renew, and whether the last renewal fell short) */
async function passOf(viewer: IUser | null, sub: ISubcommunity): Promise<SubcommunityDTO["pass"]> {
  if (!viewer || sub.billing !== "monthly" || !(sub.price ?? 0)) return null;
  const p = await GroupPass.findOne({ subcommunityId: sub._id, userId: viewer._id }).select("until autoRenew lockedPrice lockedUntil priceNotice").lean<IGroupPass>();
  if (!p?.until) return null;
  const short = +p.until <= Date.now();
  const { priceFor } = await import("./group-billing.service");
  const n = p.priceNotice;
  return {
    until: p.until.toISOString(),
    autoRenew: !!p.autoRenew,
    short,
    graceUntil: short && p.autoRenew ? new Date(+p.until + GRACE_DAYS * DAY_MS).toISOString() : null,
    price: priceFor(p, sub),
    priceNotice: n ? { from: n.from, to: n.to, startsOn: new Date(n.startsOn).toISOString() } : null,
  };
}

export async function getSubcommunity(viewer: IUser | null, slug: string, subSlug: string): Promise<SubcommunityDTO> {
  const space = await resolveSpace(slug, subSlug);
  const access = await spaceAccess(space, viewer);
  const owner = !!viewer && (String(space.community.ownerId) === sid(viewer._id) || isSiteAdmin(viewer));
  // the group's owner and admins run it and don't pay for it (Dec 2026): no billing box for them
  const pass = access.role === "owner" || access.role === "admin" ? null : await passOf(viewer, space.sub!);
  // a paid group from outside: its members-of-the-community see what it is and its price, nothing inside
  if (!access.canView && viewer && (space.sub!.price ?? 0) > 0) {
    const [parent, own, pass] = await Promise.all([
      Membership.findOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null }).select("status").lean<Pick<IMembership, "status">>(),
      Membership.findOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: space.sub!._id }).select("status").lean<Pick<IMembership, "status">>(),
      GroupPass.exists({ subcommunityId: space.sub!._id, userId: viewer._id }),
    ]);
    // a monthly group's pass only counts while it's paid up
    const paid = !!pass && (space.sub!.billing !== "monthly" || !!(await passOf(viewer, space.sub!).then((x) => x && !x.short)));
    if (parent?.status === "active" && own?.status !== "banned") return toSubcommunity(space.sub!, space.community, access, { preview: true, paid, owner });
  }
  const checked = await resolveSpaceFor(viewer, slug, subSlug);
  // your own mute for it (Dec 2026, its details page)
  const muted = viewer && checked.access.isMember ? !!(await Membership.exists({ userId: viewer._id, communityId: space.community._id, subcommunityId: space.sub!._id, muted: true })) : false;
  // a handover waiting: shown to the person asked, its owner and the community's owner
  const offer = checked.space.sub!.handover;
  const seesOffer = !!offer && !!viewer && (sid(offer.toId) === sid(viewer._id) || checked.access.role === "owner" || owner);
  const handover = seesOffer ? { to: (await loadBriefs([offer!.toId])).get(sid(offer!.toId)) ?? GHOST, forYou: sid(offer!.toId) === sid(viewer!._id) } : null;
  // the community's owner, a monthly group: how many a price change would tell
  const payers = owner && checked.space.sub!.billing === "monthly" && (checked.space.sub!.price ?? 0) > 0 ? await (await import("./group-billing.service")).payersOf(checked.space.sub!._id) : null;
  return { ...toSubcommunity(checked.space.sub!, checked.space.community, checked.access, { owner, pass }), ...(muted ? { muted: true } : {}), ...(handover ? { handover } : {}), ...(payers !== null ? { payers } : {}) };
}

/** Only the community's owner (or a site admin) sets a group's price: it's the community's money. */
async function assertCanPrice(viewer: IUser, community: ICommunity) {
  if (String(community.ownerId) !== sid(viewer._id) && !isSiteAdmin(viewer)) throw forbidden("Only the community's owner can set a group's price.");
  if (!HYPE_ENABLED) throw badRequest("Paid groups need Hype, which isn't on yet.");
}

export async function createSubcommunity(
  viewer: IUser,
  slug: string,
  input: z.infer<typeof subCreateSchema>,
): Promise<SubcommunityDTO> {
  const space = await resolveSpace(slug);
  const access = await spaceAccess(space, viewer);

  if (!canCreateGroup(access)) throw forbidden("Only the owner of this community can start groups.");
  await assertCanCreateGroup(space.community._id);
  await rateLimitShared(`sub-create:${sid(viewer._id)}`, 8, 24 * 60 * 60 * 1000);

  if (input.price) await assertCanPrice(viewer, space.community);
  const subSlug = await uniqueSubSlug(space.community._id, input.name);
  const doc = await Subcommunity.create({
    price: input.price ?? 0,
    billing: input.price && input.billing === "monthly" ? "monthly" : "once",
    communityId: space.community._id,
    slug: subSlug,
    name: input.name,
    description: input.description,
    visibility: "private",
    ownerId: viewer._id,
  });
  await Membership.create({ userId: viewer._id, communityId: space.community._id, subcommunityId: doc._id, role: "owner" });
  await recountMembers(space.community._id, doc._id);
  await ensureDefaultGroupChannels(doc._id, space.community._id, viewer._id);
  return getSubcommunity(viewer, slug, subSlug);
}

export async function updateSubcommunity(
  viewer: IUser,
  slug: string,
  subSlug: string,
  patch: z.infer<typeof subUpdateSchema>,
): Promise<SubcommunityDTO> {
  const { space, access } = await resolveSpaceFor(viewer, slug, subSlug);
  if (!access.canManage) throw forbidden("Only the group's owners and admins can edit it.");

  const set: Partial<ISubcommunity> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.description !== undefined) set.description = patch.description;
  // its price: the community's owner only (a new price is for people joining from now; nobody already in pays again)
  if (patch.price !== undefined && patch.price !== (space.sub!.price ?? 0)) {
    await assertCanPrice(viewer, space.community);
    set.price = patch.price;
  }
  // once or monthly (the community's owner only): people already in keep what they paid for; a group switched to
  // monthly asks its one-off payers nothing more, and new people pay monthly from now
  if (patch.billing !== undefined && patch.billing !== (space.sub!.billing ?? "once")) {
    await assertCanPrice(viewer, space.community);
    set.billing = patch.billing;
  }
  // its picture (Dec 2026): uploads to Klique only; the one it replaces is deleted (by its exact address, if nothing
  // else uses it)
  let oldPicture: string | null = null;
  if (patch.imageUrl !== undefined && patch.imageUrl !== (space.sub!.imageUrl ?? null)) {
    if (patch.imageUrl && r2Config() && !keyFromUrl(patch.imageUrl)) throw badRequest("Upload the group's picture here. Links to other sites can't be used.");
    set.imageUrl = patch.imageUrl;
    oldPicture = space.sub!.imageUrl ?? null;
  }
  await Subcommunity.updateOne({ _id: space.sub!._id }, set);
  if (oldPicture) deleteUploads([oldPicture]);
  // a monthly group's new price: everyone paying for it is told (a rise waits 7 days for them: group-billing)
  if (set.price !== undefined && space.sub!.billing === "monthly" && (set.billing ?? "monthly") === "monthly") {
    const { announcePriceChange } = await import("./group-billing.service");
    await announcePriceChange({ ...space.sub!, price: set.price }, space.community, space.sub!.price ?? 0, set.price ?? 0);
  }
  return getSubcommunity(viewer, slug, subSlug);
}

/** What deleting it would refund (the warning before Delete): people, Hype, and whether it's monthly or one-off. */
export async function groupDeleteCheck(viewer: IUser, slug: string, subSlug: string) {
  const { space, access } = await resolveSpaceFor(viewer, slug, subSlug);
  if (access.role !== "owner" && !access.canModerate) throw forbidden("Only the group's owner or the community's owner can delete it.");
  return (await import("./group-billing.service")).refundPreview(space.sub!);
}

export async function deleteSubcommunity(viewer: IUser, slug: string, subSlug: string) {
  const { space, access } = await resolveSpaceFor(viewer, slug, subSlug);
  // The group's owner, the community's owner, or a site admin.
  if (access.role !== "owner" && !access.canModerate) throw forbidden("Only the group's owner or the community's owner can delete it.");
  // who paid for it: their Hype back first (a monthly month running, the unused part; a one-off in the last 30 days, all
  // of it), while the passes still say who paid what
  // the group goes first, so a renewal or a join paying at this very moment finds it gone and hands its Hype straight
  // back (chargeForGroup); then everyone owed is refunded, read from the payments themselves
  await Subcommunity.deleteOne({ _id: space.sub!._id });
  await (await import("./group-billing.service")).refundOnDelete(space.sub!, space.community);
  await purgeSpaceData(space.community._id, space.sub!._id);
  await GroupPass.deleteMany({ subcommunityId: space.sub!._id });
  return { deleted: true };
}

/* ----------------------------- adding people ----------------------------- */

async function managedGroup(viewer: IUser, slug: string, subSlug: string) {
  const { space, access } = await resolveSpaceFor(viewer, slug, subSlug);
  // only the group's owner adds people (Dec 2026, Jonah), and the community's owner and Klique's admins (canModerate)
  if (access.role !== "owner" && !access.canModerate) throw forbidden("Only the group's owner can add people.");
  return space;
}

/** People in the community who could be added to the group (not in it yet), matching a name or @handle. */
export async function addableMembers(viewer: IUser, slug: string, subSlug: string, q: string): Promise<UserBrief[]> {
  const space = await managedGroup(viewer, slug, subSlug);
  rateLimit(`group-add-search:${sid(viewer._id)}`, 120, 60_000);
  const inGroup = await Membership.find({ communityId: space.community._id, subcommunityId: space.sub!._id, status: "active" }).select("userId").lean<Pick<IMembership, "userId">[]>();
  const hidden = await hiddenUserIds(viewer._id);
  const exclude = [...inGroup.map((m) => m.userId), ...hidden];
  const parentIds = (
    await Membership.find({ communityId: space.community._id, subcommunityId: null, status: "active", userId: { $nin: exclude } })
      .select("userId")
      .limit(2000)
      .lean<Pick<IMembership, "userId">[]>()
  ).map((m) => m.userId);
  const text = q.trim().replace(/^@/, "");
  const rx = text ? new RegExp(escapeRegex(text), "i") : null;
  const users = await User.find({ _id: { $in: parentIds }, ...(rx ? { $or: [{ handle: rx }, { displayName: rx }] } : {}) })
    .select("handle displayName avatarUrl avatarFrame nameEffect plan planUntil email country city")
    .sort({ displayName: 1 })
    .limit(20)
    .lean<IUser[]>();
  return users.map(toBrief);
}

/** Add community members to the group. Groups hold at most LIMITS.groupMembers people. */
export async function addGroupMembers(viewer: IUser, slug: string, subSlug: string, userIds: string[]) {
  const space = await managedGroup(viewer, slug, subSlug);
  const ids = [...new Set(userIds)];
  if (!ids.length) throw badRequest("Pick at least one person to add.");
  // only people in the community; someone banned from the group can be let back in by adding them
  const parents = await Membership.find({ communityId: space.community._id, subcommunityId: null, status: "active", userId: { $in: ids } }).select("userId").lean<Pick<IMembership, "userId">[]>();
  if (parents.length !== ids.length) throw badRequest(`Only members of ${space.community.name} can be added to its groups.`);
  const already = await Membership.find({ communityId: space.community._id, subcommunityId: space.sub!._id, status: "active", userId: { $in: ids } }).select("userId").lean<Pick<IMembership, "userId">[]>();
  const fresh = ids.filter((id) => !already.some((m) => sid(m.userId) === id));
  // groups use their community's points rule
  const min = space.community.minPointsJoin ?? 0;
  if (min && fresh.length) {
    const people = await User.find({ _id: { $in: fresh } }).select("handle email points plan planUntil").lean<Pick<IUser, "_id" | "handle" | "email" | "points" | "plan" | "planUntil">[]>();
    const short = people.filter((u) => joinPointsShort(space.community, u));
    if (short.length) throw forbidden(`${space.community.name} needs ${min.toLocaleString("en-NG")} points. ${short.map((u) => `@${u.handle}`).join(", ")} ${short.length === 1 ? "doesn't" : "don't"} have enough yet.`);
  }
  const count = await Membership.countDocuments({ communityId: space.community._id, subcommunityId: space.sub!._id, status: "active" });
  const room = LIMITS.groupMembers - count;
  if (fresh.length > room) {
    throw new ApiError(409, room <= 0 ? `This group is full (${LIMITS.groupMembers} people).` : `This group has room for ${room} more ${room === 1 ? "person" : "people"} (${LIMITS.groupMembers} max).`, { code: "group_full" });
  }
  for (const id of fresh) {
    await Membership.updateOne(
      { userId: id, communityId: space.community._id, subcommunityId: space.sub!._id },
      { $setOnInsert: { role: "member" }, $set: { status: "active" } },
      { upsert: true },
    );
  }
  await recountMembers(space.community._id, space.sub!._id);
  if (fresh.length) notify(fresh, { title: space.sub!.name, body: `${viewer.displayName} added you to this group in ${space.community.name}.`, data: { type: "group", communitySlug: space.community.slug, subSlug: space.sub!.slug } }, { actorId: viewer._id, category: "community", ref: `community:${String(space.community._id)}` });
  return { added: fresh.length, memberCount: count + fresh.length };
}

/* ----------------------------- paid groups ----------------------------- */

/**
 * Join a paid group by paying its price in Hype (Dec 2026). Like unlocking a shop's digital item: the Hype is taken in
 * one step that never goes below zero; the community gets 90% (Klique keeps PAID_GROUP_FEE_PERCENT) as a Payment, paid
 * out through Payouts. Once paid, for as long as the group exists: leaving and coming back is free; being removed or
 * banned isn't refunded. Only members of its community can join, and never someone banned from the group.
 */
export async function joinPaidGroup(viewer: IUser, slug: string, subSlug: string, expected?: number): Promise<SubcommunityDTO> {
  const space = await resolveSpace(slug, subSlug);
  const sub = space.sub!;
  const price = sub.price ?? 0;
  if (price <= 0) throw badRequest("This group isn't paid. Ask one of its admins to add you.");
  // the price they saw: changed since (the owner just set a new one), they see it before paying it
  if (expected !== undefined && expected !== price) throw new ApiError(409, `The price just changed to ${price.toLocaleString("en-NG")} Hype.`, { code: "price_changed" });
  if (!HYPE_ENABLED) throw badRequest("Joining with Hype is coming soon.");
  // suspended by Klique: nobody joins (or pays) until it's lifted
  if (isSuspended(space.community)) throw forbidden(`${space.community.name} is suspended for breaking Klique's rules, so nobody can join right now.`);
  const [parent, own] = await Promise.all([
    Membership.findOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null }).select("status").lean<Pick<IMembership, "status">>(),
    Membership.findOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: sub._id }).select("status").lean<Pick<IMembership, "status">>(),
  ]);
  if (parent?.status !== "active") throw forbidden(`Join ${space.community.name} first.`);
  if (own?.status === "banned") throw forbidden("You can't join this group.");
  if (own?.status === "active") return getSubcommunity(viewer, slug, subSlug);
  // the community's points rule applies to its groups too
  const short = joinPointsShort(space.community, viewer);
  if (short) throw forbidden(`${space.community.name} needs ${short.toLocaleString("en-NG")} points. You have ${(viewer.points ?? 0).toLocaleString("en-NG")}.`);
  const inGroup = await Membership.countDocuments({ communityId: space.community._id, subcommunityId: sub._id, status: "active" });
  if (inGroup >= LIMITS.groupMembers) throw conflict(`This group is full (${LIMITS.groupMembers} people).`);
  await rateLimitShared(`group-buy:${sid(viewer._id)}`, 20, 60 * 60 * 1000);

  if (sub.billing === "monthly") {
    // monthly: back in for free while it's paid up; else this month is paid now
    const p = await GroupPass.findOne({ subcommunityId: sub._id, userId: viewer._id }).select("until").lean<{ until?: Date | null }>();
    // a pass from when it was a one-off price (no `until`) stays good for good
    if (!p || (p.until && +p.until <= Date.now())) await chargeForGroup(viewer, space.community, sub, price, periodKey(new Date()));
    // back in while it's paid up: free, and auto-renew stays off until they say (Dec 2026, Jonah: the apps ask "Pay
    // every month after that?" straight after; nothing is charged without that answer)
  } else if (!(await GroupPass.exists({ subcommunityId: sub._id, userId: viewer._id }))) {
    // paid before (they left, or were added and left): back in for free
    await chargeForGroup(viewer, space.community, sub, price);
  }
  await Membership.updateOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: sub._id }, { $setOnInsert: { role: "member" }, $set: { status: "active" } }, { upsert: true });
  await recountMembers(space.community._id, sub._id);
  return getSubcommunity(viewer, slug, subSlug);
}

/** a monthly period's key: the day it starts ("20261207"), so each month is charged once at most */
export const periodKey = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
/** one month on from a day (the 31st of January → the 3rd of March, as Date does; close enough for a month's access) */
export const addMonth = (d: Date) => {
  const x = new Date(d);
  x.setUTCMonth(x.getUTCMonth() + 1);
  return x;
};
export const GRACE_DAYS = 3;
const DAY_MS = 86_400_000;

/**
 * Take a group's Hype from someone (once, or one monthly `period`: its reference makes a second try for the same
 * period a no-op). A monthly payment pays up to a month from the period's start; `renewing` is the renewal run.
 */
export async function chargeForGroup(viewer: Pick<IUser, "_id" | "displayName">, community: ICommunity, sub: ISubcommunity, hype: number, period?: string, from?: Date) {
  const { Payment } = await import("../models/Money");
  const amount = hype * 10;
  const fee = Math.min(amount, Math.round((amount * PAID_GROUP_FEE_PERCENT) / 100));
  // one per person per group (and per month, for a monthly one): a second tap can't charge twice
  const reference = `kgp_${sid(sub._id)}_${sid(viewer._id)}${period ? `_${period}` : ""}`;
  // `paid`: what was actually taken (a payment finished later keeps its own amount, even if the price changed since)
  const finish = async (paymentId: Types.ObjectId, paid = hype) => {
    let made: boolean;
    if (period) {
      // monthly: paid up to a month from this period's start (setting it, not adding, so a second finish can't add more)
      const until = addMonth(from ?? new Date());
      const before = await GroupPass.findOneAndUpdate(
        { subcommunityId: sub._id, userId: viewer._id },
        { $set: { until, warnedAt: null, endedAt: null, paymentId }, $max: { hype: paid }, $setOnInsert: { communityId: community._id, autoRenew: true } },
        { upsert: true, returnDocument: "before" },
      ).lean<{ until?: Date | null }>();
      made = !before || !before.until || +before.until < +until;
    } else {
      made = await GroupPass.create({ communityId: community._id, subcommunityId: sub._id, userId: viewer._id, hype: paid, paymentId }).then(() => true, (e: { code?: number }) => (e?.code === 11000 ? false : Promise.reject(e)));
    }
    if (!made) return;
    await Subcommunity.updateOne({ _id: sub._id }, { $inc: { sales: 1, hypeEarned: paid } });
    // a renewal: the member hears it went through too (Dec 2026), bundled like other notices
    if (from)
      notify(
        [viewer._id],
        { title: `Renewed ${sub.name}`, body: `${paid.toLocaleString("en-NG")} Hype for another month, to ${addMonth(from).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" })}.`, data: { href: `/communities/${community.slug}?g=${sub.slug}` } },
        { category: "community", groupKey: `group-renewed:${sid(viewer._id)}`, many: (n) => `${n} groups renewed`, ref: `community:${sid(community._id)}` },
      );
    // the community's owner and admins (Dec 2026, Jonah): who paid and how much, to its payouts. The money is the
    // community's, so only they see amounts
    const runners = (await Membership.find({ communityId: community._id, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] } }).select("userId").lean<{ userId: Types.ObjectId }[]>()).map((m) => m.userId);
    const money = [...new Map([community.ownerId, ...runners].map((id) => [sid(id), id])).values()].filter((id) => sid(id) !== sid(viewer._id));
    notify(
      money,
      { title: from ? `${viewer.displayName} renewed ${sub.name}` : `${viewer.displayName} joined ${sub.name}`, body: `${paid.toLocaleString("en-NG")} Hype${period ? " for a month" : ""}, in ${community.name}.`, data: { href: `/communities/${community.slug}?settings=payouts` } },
      { actorId: viewer._id, category: "admin", groupKey: `group-sales:${sid(sub._id)}`, many: (n) => `${n} people joined or renewed ${sub.name}`, ref: `money:${sid(community._id)}`, pushOnce: true, rebuzzAfter: 60 * 60 },
    );
    // the group's own owner, when they aren't one of those: who's coming in, no money (Dec 2026, Jonah)
    // (still in the community: a group owner who left hears nothing)
    if (sub.ownerId && sid(sub.ownerId) !== sid(viewer._id) && !money.some((id) => sid(id) === sid(sub.ownerId)) && (await Membership.exists({ userId: sub.ownerId, communityId: community._id, subcommunityId: null, status: "active" }))) {
      notify(
        [sub.ownerId],
        { title: from ? `${viewer.displayName} renewed ${sub.name}` : `${viewer.displayName} joined ${sub.name}`, body: from ? "They're staying another month." : "A new member of your group.", data: { href: `/communities/${community.slug}?g=${sub.slug}` } },
        { actorId: viewer._id, category: "admin", groupKey: `group-joins:${sid(sub._id)}`, many: (n) => `${n} people joined or renewed ${sub.name}`, ref: `community:${sid(community._id)}`, pushOnce: true, rebuzzAfter: 60 * 60 },
      );
    }
  };
  // one left behind by an earlier try that stopped half way (a minute or more old): paid for (its Hype was taken), it's
  // finished now; not paid, it's cleared so this try can go ahead. A fresh one is a tap still going through.
  const earlier = await Payment.findOne({ reference }).lean<{ _id: Types.ObjectId; status: string; createdAt: Date; hype?: number }>();
  if (earlier && (earlier.status === "paid" || Date.now() - +earlier.createdAt > 60_000)) {
    const { HypeEntry } = await import("../models/Hype");
    const charged = earlier.status === "paid" || !!(await HypeEntry.exists({ userId: viewer._id, ref: `group:${sid(earlier._id)}` }));
    if (charged) {
      await Payment.updateOne({ _id: earlier._id, status: "pending" }, { $set: { status: "paid", paidAt: new Date() } });
      return finish(earlier._id, earlier.hype || hype);
    }
    await Payment.deleteOne({ _id: earlier._id, status: "pending" });
  }
  let payId: Types.ObjectId;
  try {
    payId = (await Payment.create({ kind: "group", communityId: community._id, userId: viewer._id, amount, feePercent: PAID_GROUP_FEE_PERCENT, fee, net: amount - fee, hype, message: `${sub.name.slice(0, 180)}${period ? " (monthly)" : ""}`, reference, status: "pending" }))._id;
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw conflict("That's already on its way. Try again in a moment.");
    throw e;
  }
  const gifts = await import("./hype.service");
  const balance = await gifts.moveHype(viewer._id, -hype, "group", `${sub.name} in ${community.name}`, `group:${sid(payId)}`);
  if (balance === null) {
    await Payment.deleteOne({ _id: payId, status: "pending" });
    throw new ApiError(402, `You need ${hype.toLocaleString("en-NG")} Hype ${period ? "for this month" : "to join"}.`, { code: "not_enough_hype" });
  }
  // paid partly or wholly with free Hype (a test purchase, Hype Klique gave): only the paid part is the community's
  const free = await gifts.spendFree(viewer._id, hype);
  const net = free > 0 ? Math.floor(((amount - fee) * (hype - free)) / hype) : amount - fee;
  await Payment.updateOne({ _id: payId }, { $set: { status: "paid", paidAt: new Date(), net } });
  // the group was deleted while this was going through (its refunds have already run): the Hype goes straight back
  if (!(await Subcommunity.exists({ _id: sub._id }))) {
    const claimed = await Payment.findOneAndUpdate({ _id: payId, status: "paid", refundedAt: null }, { $set: { status: "refunded", refundedAt: new Date(), refundAmount: amount } }, { returnDocument: "before" }).lean<{ amount: number; fee: number; net: number }>();
    if (claimed) {
      await gifts.moveHype(viewer._id, hype, "refund", `Refund: ${sub.name.slice(0, 60)} (deleted)`, `group-refund:${sid(payId)}`);
      await (await import("./shop-moderation.service")).freeHypeBack(viewer._id, claimed, hype);
    }
    throw notFound("That group was just deleted. Your Hype is back.");
  }
  await finish(payId);
}

/**
 * A monthly group: turn auto-renew on or off. Off keeps access until the paid month ends; on again before then, it
 * renews as usual. Turned on while it's lapsed (in the 3 days' grace), this month is paid right away.
 */
/** The price-change pop-up answered ("Keep it"): it isn't shown again. */
export async function seenGroupPrice(viewer: IUser, slug: string, subSlug: string): Promise<SubcommunityDTO> {
  const space = await resolveSpace(slug, subSlug);
  await GroupPass.updateOne({ subcommunityId: space.sub!._id, userId: viewer._id }, { $set: { priceNotice: null } });
  return getSubcommunity(viewer, slug, subSlug);
}

export async function setGroupAutoRenew(viewer: IUser, slug: string, subSlug: string, on: boolean): Promise<SubcommunityDTO> {
  const space = await resolveSpace(slug, subSlug);
  const sub = space.sub!;
  if (sub.billing !== "monthly") throw badRequest("This group isn't paid monthly.");
  const p = await GroupPass.findOne({ subcommunityId: sub._id, userId: viewer._id }).lean<IGroupPass>();
  if (!p?.until) throw notFound("You're not paying for this group.");
  // past the grace days (out of the group by now): joining again is the way back
  if (on && (p.endedAt || +p.until <= Date.now() - GRACE_DAYS * DAY_MS)) throw badRequest("Your month here has ended. Join the group again to come back.");
  // answering the price-change pop-up either way clears it
  await GroupPass.updateOne({ subcommunityId: sub._id, userId: viewer._id }, { $set: { autoRenew: on, priceNotice: null } });
  // lapsed but still in the grace days: pay now (it may say there isn't enough Hype: a 402 the app turns into a top-up)
  // from the day it was due, the same as the daily retry (paying a day late gives no free days)
  if (on && +p.until <= Date.now()) await chargeForGroup(viewer, space.community, sub, (await import("./group-billing.service")).priceFor(p, sub), periodKey(p.until), p.until);
  return getSubcommunity(viewer, slug, subSlug);
}


/* ----------------------------- who left ----------------------------- */

/**
 * Who left the group (Dec 2026): themselves, or by leaving the community; newest first, people who came back left
 * out. Its owner (and the community's owner, Klique's admins) only. `before`: the last one's time, for the next page.
 */
export async function groupLeavers(viewer: IUser, slug: string, subSlug: string, before?: string | null): Promise<{ items: { user: UserBrief; leftAt: string; how: "left" | "left_community" | "lapsed" }[]; next: string | null }> {
  const { space, access } = await resolveSpaceFor(viewer, slug, subSlug);
  if (!space.sub) throw notFound("We couldn't find that group.");
  if (access.role !== "owner" && !access.canModerate) throw forbidden("Only the group's owner can see who left.");
  const { SpaceLeave } = await import("../models/SpaceLeave");
  const PAGE = 50;
  const d = before ? new Date(before) : null;
  const rows = await SpaceLeave.find({ communityId: space.community._id, subcommunityId: space.sub._id, ...(d && !Number.isNaN(+d) ? { leftAt: { $lt: d } } : {}) })
    .sort({ leftAt: -1 })
    .limit(PAGE + 1)
    .lean<{ userId: Types.ObjectId; leftAt: Date; how?: "left" | "left_community" | "lapsed" }[]>();
  const page = rows.slice(0, PAGE);
  const back = new Set((await Membership.find({ communityId: space.community._id, subcommunityId: space.sub._id, status: "active", userId: { $in: page.map((r) => r.userId) } }).select("userId").lean<{ userId: Types.ObjectId }[]>()).map((m) => sid(m.userId)));
  const briefs = await loadBriefs(page.filter((r) => !back.has(sid(r.userId))).map((r) => r.userId));
  const items = page.flatMap((r) => {
    const user = briefs.get(sid(r.userId));
    return user && !back.has(sid(r.userId)) ? [{ user, leftAt: r.leftAt.toISOString(), how: r.how ?? "left" }] : [];
  });
  return { items, next: rows.length > PAGE ? page[page.length - 1].leftAt.toISOString() : null };
}
