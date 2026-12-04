import type { z } from "zod";
import type { SubcommunityDTO, UserBrief } from "@/lib/types";
import { LIMITS } from "@/lib/constants";
import { ApiError, badRequest, conflict, forbidden } from "../http/errors";
import { rateLimit, rateLimitShared } from "../http/rate-limit";
import type { ICommunity } from "../models/Community";
import { Membership, type IMembership } from "../models/Membership";
import { GroupPass, Subcommunity, type ISubcommunity } from "../models/Subcommunity";
import { PAID_GROUP_FEE_PERCENT } from "@/lib/shop";
import { HYPE_ENABLED } from "@/lib/gifts";
import { isSuspended } from "../policies/standing";
import type { Types } from "mongoose";
import { User, type IUser } from "../models/User";
import { canCreateGroup, spaceAccess, subAccessFrom } from "../policies/access";
import { isSiteAdmin } from "../policies/hosting";
import { ensureDefaultGroupChannels } from "./channels.service";
import { toBrief, toSubcommunity } from "../serializers";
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

export async function getSubcommunity(viewer: IUser | null, slug: string, subSlug: string): Promise<SubcommunityDTO> {
  const space = await resolveSpace(slug, subSlug);
  const access = await spaceAccess(space, viewer);
  const owner = !!viewer && (String(space.community.ownerId) === sid(viewer._id) || isSiteAdmin(viewer));
  // a paid group from outside: its members-of-the-community see what it is and its price, nothing inside
  if (!access.canView && viewer && (space.sub!.price ?? 0) > 0) {
    const [parent, own, pass] = await Promise.all([
      Membership.findOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null }).select("status").lean<Pick<IMembership, "status">>(),
      Membership.findOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: space.sub!._id }).select("status").lean<Pick<IMembership, "status">>(),
      GroupPass.exists({ subcommunityId: space.sub!._id, userId: viewer._id }),
    ]);
    if (parent?.status === "active" && own?.status !== "banned") return toSubcommunity(space.sub!, space.community, access, { preview: true, paid: !!pass, owner });
  }
  const checked = await resolveSpaceFor(viewer, slug, subSlug);
  return toSubcommunity(checked.space.sub!, checked.space.community, checked.access, { owner });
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
  await Subcommunity.updateOne({ _id: space.sub!._id }, set);
  return getSubcommunity(viewer, slug, subSlug);
}

export async function deleteSubcommunity(viewer: IUser, slug: string, subSlug: string) {
  const { space, access } = await resolveSpaceFor(viewer, slug, subSlug);
  // The group's owner, the community's owner, or a site admin.
  if (access.role !== "owner" && !access.canModerate) throw forbidden("Only the group's owner or the community's owner can delete it.");
  await purgeSpaceData(space.community._id, space.sub!._id);
  // who paid for it: nothing left to come back to (their payments stay in the community's money, as sales)
  await GroupPass.deleteMany({ subcommunityId: space.sub!._id });
  await Subcommunity.deleteOne({ _id: space.sub!._id });
  return { deleted: true };
}

/* ----------------------------- adding people ----------------------------- */

async function managedGroup(viewer: IUser, slug: string, subSlug: string) {
  const { space, access } = await resolveSpaceFor(viewer, slug, subSlug);
  if (!access.canManage) throw forbidden("Only the group's owners and admins can add people.");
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

  // paid before (they left, or were added and left): back in for free
  if (!(await GroupPass.exists({ subcommunityId: sub._id, userId: viewer._id }))) await chargeForGroup(viewer, space.community, sub, price);
  await Membership.updateOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: sub._id }, { $setOnInsert: { role: "member" }, $set: { status: "active" } }, { upsert: true });
  await recountMembers(space.community._id, sub._id);
  return getSubcommunity(viewer, slug, subSlug);
}

async function chargeForGroup(viewer: IUser, community: ICommunity, sub: ISubcommunity, hype: number) {
  const { Payment } = await import("../models/Money");
  const amount = hype * 10;
  const fee = Math.min(amount, Math.round((amount * PAID_GROUP_FEE_PERCENT) / 100));
  // one per person per group: a second tap can't charge twice
  const reference = `kgp_${sid(sub._id)}_${sid(viewer._id)}`;
  // `paid`: what was actually taken (a payment finished later keeps its own amount, even if the price changed since)
  const finish = async (paymentId: Types.ObjectId, paid = hype) => {
    const made = await GroupPass.create({ communityId: community._id, subcommunityId: sub._id, userId: viewer._id, hype: paid, paymentId }).then(() => true, (e: { code?: number }) => (e?.code === 11000 ? false : Promise.reject(e)));
    if (!made) return;
    await Subcommunity.updateOne({ _id: sub._id }, { $inc: { sales: 1, hypeEarned: paid } });
    notify(
      [community.ownerId],
      { title: `${viewer.displayName} joined ${sub.name}`, body: `${paid.toLocaleString("en-NG")} Hype, in ${community.name}.`, data: { href: `/communities/${community.slug}?settings=payouts` } },
      { actorId: viewer._id, category: "admin", groupKey: `group-sales:${sid(sub._id)}`, many: (n) => `${n} people joined ${sub.name}`, ref: `money:${sid(community._id)}` },
    );
  };
  // one left behind by an earlier try that stopped half way (a minute or more old): paid for (its Hype was taken), it's
  // finished now; not paid, it's cleared so this try can go ahead. A fresh one is a tap still going through.
  const earlier = await Payment.findOne({ reference }).lean<{ _id: Types.ObjectId; status: string; createdAt: Date; hype?: number }>();
  if (earlier && (earlier.status === "paid" || Date.now() - +earlier.createdAt > 60_000)) {
    const { HypeEntry } = await import("../models/Gift");
    const charged = earlier.status === "paid" || !!(await HypeEntry.exists({ userId: viewer._id, ref: `group:${sid(earlier._id)}` }));
    if (charged) {
      await Payment.updateOne({ _id: earlier._id, status: "pending" }, { $set: { status: "paid", paidAt: new Date() } });
      return finish(earlier._id, earlier.hype || hype);
    }
    await Payment.deleteOne({ _id: earlier._id, status: "pending" });
  }
  let payId: Types.ObjectId;
  try {
    payId = (await Payment.create({ kind: "group", communityId: community._id, userId: viewer._id, amount, feePercent: PAID_GROUP_FEE_PERCENT, fee, net: amount - fee, hype, message: sub.name.slice(0, 200), reference, status: "pending" }))._id;
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw conflict("That's already on its way. Try again in a moment.");
    throw e;
  }
  const gifts = await import("./gifts.service");
  const balance = await gifts.moveHype(viewer._id, -hype, "group", `${sub.name} in ${community.name}`, `group:${sid(payId)}`);
  if (balance === null) {
    await Payment.deleteOne({ _id: payId, status: "pending" });
    throw new ApiError(402, `You need ${hype.toLocaleString("en-NG")} Hype to join.`, { code: "not_enough_hype" });
  }
  // paid partly or wholly with free Hype (a test purchase, Hype Klique gave): only the paid part is the community's
  const free = await gifts.spendFree(viewer._id, hype);
  const net = free > 0 ? Math.floor(((amount - fee) * (hype - free)) / hype) : amount - fee;
  await Payment.updateOne({ _id: payId }, { $set: { status: "paid", paidAt: new Date(), net } });
  await finish(payId);
}

