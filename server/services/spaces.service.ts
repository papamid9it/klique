import { after } from "next/server";
import { isKlique } from "./klique-id";
import { audienceRefusal, LIMITS } from "@/lib/constants";
import { planOf } from "./subscriptions.service";
import type { GroupPower } from "@/lib/roles";
import type { Types } from "mongoose";
import { deleteUploads } from "./media.service";
import type {
  InviteDTO,
  InvitePreviewDTO,
  JoinResult,
  MemberDTO,
  MembershipRequestDTO,
  Paginated,
  PostDTO,
  Role,
  MembersPage,
} from "@/lib/types";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../http/errors";
import { ChannelMember } from "../models/Channel";
import { Community, type ICommunity } from "../models/Community";
import { Invitation, type IInvitation } from "../models/Invitation";
import { Membership, type IMembership } from "../models/Membership";
import { MembershipRequest, type IMembershipRequest } from "../models/MembershipRequest";
import { Post, type IPost } from "../models/Post";
import { GroupPass, Subcommunity, type ISubcommunity } from "../models/Subcommunity";
import { User, type IUser } from "../models/User";
import {
  assertCanManage,
  assertCanPost,
  assertCanView,
  assertSubVisibleOrHidden,
  canSetRole,
  GROUP_MOD_RANK,
  gateOf,
  groupPowersOf,
  pointsShort,
  postBanOf,
  kliqueBanOf,
  eventBanOf,
  spaceAccess,
  type Space,
  type SpaceAccess,
  canSeeMembers,
} from "../policies/access";
import { loadBriefs, ONLINE_WINDOW_MS, toPosts } from "../serializers";
import { escapeRegex, newInviteCode, recountMembers, sid } from "./helpers";
import { limitShared, rateLimitShared } from "../http/rate-limit";
import { notify } from "./push.service";
import { leaveSpaceCrews } from "./crews.service";
import { assertCanJoinCommunity, assertCanTakeCommunity } from "./space-limits";
import { checkAnswers, shownAnswers } from "./screening.service";
import { timeoutOf } from "../policies/access";
import { ModAction } from "../models/ModAction";
import { isSiteAdmin } from "../policies/hosting";
import { isSuspended } from "../policies/standing";
import { ADMIN_RANK, can } from "../policies/access";
import { SpaceLeave } from "../models/SpaceLeave";
import { HeldPenalty } from "../models/HeldPenalty";

/* ------------------------------------------------------------------ */
/* Resolving a space from URL params                                   */
/* ------------------------------------------------------------------ */

export async function resolveSpace(slug: string, subSlug?: string): Promise<Space> {
  const community = await Community.findOne({ slug: slug.toLowerCase() }).lean<ICommunity>();
  if (!community) throw notFound("We couldn't find that community.");
  if (!subSlug) return { community, sub: null };
  const sub = await Subcommunity.findOne({ communityId: community._id, slug: subSlug.toLowerCase() }).lean<ISubcommunity>();
  if (!sub) throw notFound("We couldn't find that group.");
  return { community, sub };
}

/** Resolve + authorise visibility in one step. Private groups 404 for outsiders, and so do 18+ communities for under-18s. */
export async function resolveSpaceFor(viewer: IUser | null, slug: string, subSlug?: string) {
  const space = await resolveSpace(slug, subSlug);
  const access = await spaceAccess(space, viewer);
  assertAdultGate(access);
  assertSubVisibleOrHidden(space, access);
  return { space, access };
}

/** An 18+ community this person may not enter: not found for under-18s, otherwise what they still need to do. */
export function assertAdultGate(access: SpaceAccess) {
  const gate = access.adultGate;
  if (!gate) return;
  if (gate === "under_18") throw notFound("We couldn't find that community.");
  throw new ApiError(403, ADULT_GATE_MESSAGE[gate], { code: "age_gate", errors: { gate } });
}

const ADULT_GATE_MESSAGE: Record<Exclude<NonNullable<SpaceAccess["adultGate"]>, "under_18">, string> = {
  sign_in: "Sign in to see this community. It's for people 18 and over.",
  dob_required: "This community is for people 18 and over. Add your date of birth to continue.",
  confirm_adult: "This community is for people 18 and over. Confirm you're 18 or older to continue.",
  explicit_optin: "This community shows explicit content. Turn on Show explicit content in Settings to see it.",
};

const spaceFilter = (space: Space) => ({
  communityId: space.community._id,
  subcommunityId: space.sub?._id ?? null,
});

const spaceLabel = (space: Space) => (space.sub ? space.sub.name : space.community.name);

/* ------------------------------------------------------------------ */
/* Joining & leaving                                                   */
/* ------------------------------------------------------------------ */

const running = (b: { until: Date | null } | null | undefined) => !!b && (b.until === null || +new Date(b.until) > Date.now());

/**
 * Leaving (or being removed from) a community deletes the membership, and with it any timeout or posts / kliques /
 * events ban still running: leave-and-rejoin wiped them (Dec 2026). Kept aside here, put back by restoreHeld.
 */
async function holdPenalties(communityId: Types.ObjectId, userId: Types.ObjectId) {
  const m = await Membership.findOne({ userId, communityId, subcommunityId: null }).select("timeoutUntil timeoutReason timeoutById postBan kliqueBan eventBan role status").lean<IMembership>();
  if (!m || m.status !== "active" || m.role === "owner") return;
  const timeout = m.timeoutUntil && +new Date(m.timeoutUntil) > Date.now() ? new Date(m.timeoutUntil) : null;
  const bans = { postBan: running(m.postBan) ? m.postBan! : null, kliqueBan: running(m.kliqueBan) ? m.kliqueBan! : null, eventBan: running(m.eventBan) ? m.eventBan! : null };
  const ends = [timeout, ...Object.values(bans).map((b) => (b ? (b.until ? new Date(b.until) : new Date(Date.now() + 365 * 86_400_000)) : null))].filter((d): d is Date => !!d);
  if (!ends.length) {
    await HeldPenalty.deleteOne({ communityId, userId });
    return;
  }
  await HeldPenalty.updateOne(
    { communityId, userId },
    { $set: { timeoutUntil: timeout, timeoutReason: timeout ? (m.timeoutReason ?? null) : null, timeoutById: timeout ? (m.timeoutById ?? null) : null, ...bans, expiresAt: new Date(Math.max(...ends.map(Number))) } },
    { upsert: true },
  ).catch((e) => console.warn("[leave] couldn't keep their timeout:", (e as Error).message));
}

/** Back in the community: what was still running when they left comes back with them (holdPenalties). */
async function restoreHeld(communityId: Types.ObjectId, userId: Types.ObjectId) {
  const h = await HeldPenalty.findOneAndDelete({ communityId, userId }).lean<import("../models/HeldPenalty").IHeldPenalty>();
  if (!h) return;
  const timeout = h.timeoutUntil && +new Date(h.timeoutUntil) > Date.now();
  const set = {
    ...(timeout ? { timeoutUntil: h.timeoutUntil, timeoutReason: h.timeoutReason, timeoutById: h.timeoutById } : {}),
    ...(running(h.postBan) ? { postBan: h.postBan } : {}),
    ...(running(h.kliqueBan) ? { kliqueBan: h.kliqueBan } : {}),
    ...(running(h.eventBan) ? { eventBan: h.eventBan } : {}),
  };
  if (Object.keys(set).length) await Membership.updateOne({ userId, communityId, subcommunityId: null, role: { $ne: "owner" } }, { $set: set });
}

async function addMember(space: Space, userId: Types.ObjectId, role: Role = "member") {
  const res = await Membership.updateOne(
    { userId, ...spaceFilter(space) },
    { $setOnInsert: { role }, $set: { status: "active" } },
    { upsert: true },
  );
  if (!space.sub && res.upsertedCount) await restoreHeld(space.community._id, userId);
  // a new member of the community (or one coming back): the greeting in its chosen channel; its bots hear about it.
  // The greeting runs with after(): fired and forgotten, the post could be frozen with the function and never appear.
  if (!space.sub && (res.upsertedCount || res.modifiedCount)) {
    const { greetNewMember } = await import("./welcome.service");
    const greet = () => greetNewMember(space.community, userId);
    try {
      after(greet);
    } catch {
      void greet();
    }
    const joiner = (await loadBriefs([userId])).get(sid(userId)) ?? { id: sid(userId) };
    void import("./bots.service").then((b) => b.emitBotEvent(space.community._id, "member.join", { user: joiner }));
  }
  await MembershipRequest.updateMany(
    { userId, ...spaceFilter(space), status: "pending" },
    { status: "approved", decidedAt: new Date() },
  );
  await recountMembers(space.community._id, space.sub?._id ?? null);
}

/**
 * The points a community asks for to get in, or into one of its groups (0: fine). Lite and Pro don't need them, site
 * admins never do, and the Klique community never asks.
 */
export function joinPointsShort(community: ICommunity, person: Pick<IUser, "points" | "email" | "plan" | "planUntil">): number {
  return planOf(person) === "free" ? pointsShort(community.minPointsJoin, null, gateOf(person), !!community.official) : 0;
}

export async function joinSpace(
  viewer: IUser,
  space: Space,
  input: { message?: string; inviteCode?: string; answers?: Record<string, string | boolean> },
  access: SpaceAccess,
): Promise<JoinResult> {
  if (access.isMember) return { status: "already_member", message: `You're already in ${spaceLabel(space)}.` };
  // the community's owner and admins (and Klique's) can step into any of its groups themselves (Dec 2026: Join), the
  // group's size limit still counts; a paid one is for the community's owner and Klique only (admins pay like anyone)
  if (space.sub && !input.inviteCode && !access.banned && (isSiteAdmin(viewer) || access.parentRole === "owner" || (access.parentRole === "admin" && !((space.sub.price ?? 0) > 0)))) {
    const inGroup = await Membership.countDocuments({ ...spaceFilter(space), status: "active" });
    if (inGroup >= LIMITS.groupMembers) throw conflict(`This group is full (${LIMITS.groupMembers} people).`);
    await addMember(space, viewer._id);
    return { status: "joined", message: `You joined ${spaceLabel(space)}.` };
  }
  // groups are private: its owner adds people from the community, or sends them its invite link
  if (space.sub && !input.inviteCode) throw forbidden("Groups are private. Ask the group's owner to add you or send you a link.");
  if (access.banned) throw forbidden("You can't join this one.");
  // suspended by Klique: nobody joins until it's lifted
  if (isSuspended(space.community)) throw forbidden(`${space.community.name} is suspended for breaking Klique's rules, so nobody can join right now.`);
  // before anything else, so an invite link is no way round it either
  const refusal = audienceRefusal(space.community.audience, viewer.gender);
  if (refusal) throw forbidden(refusal);
  // how many communities their plan lets them be in (asking to join counts too)
  const inCommunity = !!space.sub && access.parentRole !== null;
  if (!space.community.official && !inCommunity) await assertCanJoinCommunity(viewer, space.community._id);
  // the community's entry questions, when it has them on: answered before anything else (invite links too)
  const answers = inCommunity ? [] : checkAnswers(space.community, input.answers);
  const keepAnswers = async () => {
    if (answers.length) await Membership.updateOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null }, { $set: { answers } });
  };

  // 1) Invite link — the one way into a private space without approval (never into a paid group: a link made before it
  //    had a price doesn't get round paying)
  if (input.inviteCode && (space.sub?.price ?? 0) > 0) throw forbidden(`${space.sub!.name} is a paid group. Open it in ${space.community.name} to join.`);
  if (input.inviteCode) {
    if (space.sub) {
      // a link gets you past asking, not past the community's points rule, which its groups use too
      const short = joinPointsShort(space.community, viewer);
      if (short) throw forbidden(`${space.community.name} needs ${short.toLocaleString("en-NG")} points to join. You have ${(viewer.points ?? 0).toLocaleString("en-NG")}.`);
      const inGroup = await Membership.countDocuments({ ...spaceFilter(space), status: "active" });
      if (inGroup >= LIMITS.groupMembers) throw conflict(`This group is full (${LIMITS.groupMembers} people).`);
      await requireParentSeat(viewer, space, true);
    }
    await consumeInvite(input.inviteCode, space);
    await requireParentSeat(viewer, space);
    await addMember(space, viewer._id);
    await keepAnswers();
    return { status: "joined", message: `Welcome to ${spaceLabel(space)}.` };
  }

  const short = joinPointsShort(space.community, viewer);
  if (short) throw forbidden(`${space.community.name} needs ${short.toLocaleString("en-NG")} points to join. You have ${(viewer.points ?? 0).toLocaleString("en-NG")}.`);

  // raid protection (AutoMod) may have locked joining for a while: paused, or through approval
  const { raidLock, noteJoin } = await import("./automod.service");
  const lock = space.sub ? null : raidLock(space.community);
  if (lock === "pause" && access.canJoinDirectly) throw forbidden(`Joining ${space.community.name} is paused for a little while. Try again later.`);

  // "Leavers need an invite" (Dec 2026): someone who left since it was turned on asks to come back (an admin says yes in
  // Join requests); an invite link (above) still lets them straight in
  const left = !space.sub && space.community.leaversNeedInvite && space.community.leaversSince ? await SpaceLeave.findOne({ communityId: space.community._id, subcommunityId: null, userId: viewer._id, leftAt: { $gte: space.community.leaversSince } }).select("leftAt").lean<{ leftAt: Date }>() : null;

  // 2) Open to this person (public community, or a group open to its parent's members).
  if (access.canJoinDirectly && !lock && !left) {
    await addMember(space, viewer._id);
    await keepAnswers();
    void noteJoin(space.community).catch((e) => console.warn("[automod] raid check:", (e as Error).message));
    return { status: "joined", message: `You joined ${spaceLabel(space)}.` };
  }

  // 3) Private community (or a public one whose joins need approval during a raid): ask an admin.
  if (!space.sub && (space.community.privacy === "private" || lock === "approval" || left)) {
    if (access.pendingRequest) {
      return { status: "already_requested", message: "Your request is waiting for an admin." };
    }
    await limitShared(`join-request:${sid(viewer._id)}`, 10, 60 * 60 * 1000, "You've asked to join a lot of communities in the last hour. Try again later.");
    const request = await MembershipRequest.create({
      userId: viewer._id,
      ...spaceFilter(space),
      message: input.message ?? "",
      answers,
      ...(left ? { leftAt: left.leftAt } : {}),
    });
    // the people who decide hear about it, bundled: one line per community however many ask
    const staff = await Membership.find({ communityId: space.community._id, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
    notify(
      staff.map((m) => m.userId),
      { title: left ? `${viewer.displayName} wants to come back to ${space.community.name}` : `${viewer.displayName} wants to join ${space.community.name}`, body: input.message ? `"${input.message}"` : "Tap to review the request.", data: { href: `/communities/${space.community.slug}?settings=requests` } },
      { actorId: viewer._id, action: { kind: "communityRequest", slug: space.community.slug, requestId: sid(request._id) }, category: "admin", pushOnce: true, groupKey: `join-req:${sid(space.community._id)}`, many: (n) => `${n} people want to join ${space.community.name}`, ref: `requests:${sid(space.community._id)}` },
    );
    return { status: "requested", message: "Request sent. An admin will take a look." };
  }

  // 4) Everything else is closed.
  throw forbidden("You can't join this one.");
}

/**
 * Being in a group always means being in its parent community. An invite to a group of a public
 * community therefore also seats you in the community; for a private community you must already
 * be a member (or have been approved), so a group invite can never be a back door into it.
 */
async function requireParentSeat(viewer: IUser, space: Space, checkOnly = false) {
  if (!space.sub) return;
  const parent = await Membership.findOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null }).lean<IMembership>();
  if (parent?.status === "active") return;
  if (parent?.status === "banned") throw forbidden("You can't join this one.");
  if (space.community.privacy === "private") throw forbidden(`Join ${space.community.name} first, then use this invite.`);
  if (checkOnly) return;
  const seat = await Membership.updateOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null }, { $setOnInsert: { role: "member" }, $set: { status: "active" } }, { upsert: true });
  if (seat.upsertedCount) await restoreHeld(space.community._id, viewer._id);
  await recountMembers(space.community._id, null);
}

export async function leaveSpace(viewer: IUser, space: Space, access: SpaceAccess): Promise<{ left: boolean; cancelledRequest: boolean }> {
  if (!access.isMember) {
    const cancelled = await MembershipRequest.deleteOne({ userId: viewer._id, ...spaceFilter(space), status: "pending" });
    if (cancelled.deletedCount) return { left: false, cancelledRequest: true };
    throw conflict("You're not a member of this one.");
  }
  if (access.role === "owner") {
    throw conflict("Owners can't leave. Delete it instead, or ask a member to take over.");
  }
  // for now nobody leaves Klique HQ (Admin → System can open it up: hq-setting)
  if (!space.sub && isKlique(space.community) && (await (await import("./hq-setting")).hqSetting()).locked) throw conflict("Everyone's in Klique HQ for now: it's where announcements and Klique's own events are, so it can't be left.");

  // remembered (Dec 2026): a group's owner sees who left, and "Leavers need an invite" knows who's coming back. Leaving
  // the community takes them out of its groups too, so those count as left (their way)
  const groupsToo = space.sub ? [] : await Membership.find({ userId: viewer._id, communityId: space.community._id, subcommunityId: { $ne: null }, status: "active" }).select("subcommunityId").lean<{ subcommunityId: Types.ObjectId }[]>();
  const leftAt = new Date();
  await SpaceLeave.bulkWrite([
    { updateOne: { filter: { userId: viewer._id, communityId: space.community._id, subcommunityId: space.sub?._id ?? null }, update: { $set: { leftAt, how: "left" } }, upsert: true } },
    ...groupsToo.map((g) => ({ updateOne: { filter: { userId: viewer._id, communityId: space.community._id, subcommunityId: g.subcommunityId }, update: { $set: { leftAt, how: "left_community" as const } }, upsert: true } })),
  ]).catch((e) => console.warn("[leave] couldn't note it:", (e as Error).message));
  if (!space.sub) await holdPenalties(space.community._id, viewer._id);
  await Membership.deleteOne({ userId: viewer._id, ...spaceFilter(space) });
  await ChannelMember.deleteMany({ userId: viewer._id, ...spaceFilter(space) });
  await stopGroupRenewals([viewer._id], space.community._id, space.sub?._id ?? null);
  await recountMembers(space.community._id, space.sub?._id ?? null);
  if (!space.sub) await dropParentOnlyGroups(space.community._id, [viewer._id]);
  // their crews here go with it (the leave button warned them)
  await leaveSpaceCrews(viewer._id, space.community._id, space.sub?._id ?? null);
  if (!space.sub) void import("./bots.service").then((b) => b.emitBotEvent(space.community._id, "member.leave", { user: { id: sid(viewer._id), handle: viewer.handle }, reason: "left" }));
  // their notifications about it go too (they chose to leave: mentions, replies, events there), and the bell catches up
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const about = space.sub ? new RegExp(`^/communities/${esc(space.community.slug)}\\?(?:.*&)?g=${esc(space.sub.slug)}(?:[&#]|$)`) : new RegExp(`^/communities/${esc(space.community.slug)}(?:[/?#]|$)`);
  const { Notification } = await import("../models/Notification");
  const dropped = await Notification.deleteMany({ userId: viewer._id, href: about }).catch(() => null);
  if (dropped?.deletedCount) {
    const rt = await import("./realtime");
    rt.publish([rt.rtChannel.user(viewer._id)], { type: "notify", category: "read", ref: null, inbox: true });
  }
  return { left: true, cancelledRequest: false };
}

/**
 * Out of a monthly paid group (left it, or its community; removed; banned): its auto-renew goes off, so the daily
 * renewal never charges someone who isn't in it. What they already paid for stays theirs until it ends (joining again
 * before then is free, and turns auto-renew back on). `subId` null: every group in the community.
 */
export async function stopGroupRenewals(userIds: Types.ObjectId[], communityId: Types.ObjectId, subId: Types.ObjectId | null) {
  if (!userIds.length) return;
  await GroupPass.updateMany({ userId: { $in: userIds }, communityId, ...(subId ? { subcommunityId: subId } : {}), autoRenew: true }, { $set: { autoRenew: false } });
}

/**
 * Group members are always members of the parent, so leaving or being removed from the
 * parent takes you out of its groups (and off their private channels) too.
 */
async function dropParentOnlyGroups(communityId: Types.ObjectId, userIds: Types.ObjectId[]) {
  const subs = await Subcommunity.find({ communityId }).select("_id").lean<{ _id: Types.ObjectId }[]>();
  if (!subs.length) return;
  await Membership.deleteMany({ userId: { $in: userIds }, subcommunityId: { $in: subs.map((s) => s._id) } });
  await ChannelMember.deleteMany({ userId: { $in: userIds }, communityId });
  await Promise.all(subs.map((s) => recountMembers(communityId, s._id)));
}

/* ------------------------------------------------------------------ */
/* Members & roles                                                     */
/* ------------------------------------------------------------------ */

/** Roles in this community that can moderate (remove, ban, time out, delete, or run channels, roles or events); not bots' own roles. */
async function staffRoleIds(space: Space): Promise<Types.ObjectId[]> {
  const { CommunityRole } = await import("../models/CommunityRole");
  const rows = await CommunityRole.find({ communityId: space.community._id, botAppId: null, permissions: { $in: ["kick", "ban", "timeout", "deleteMessages", "manageChannels", "manageRoles", "manageEvents", "viewModLog"] } }).select("_id").lean<{ _id: Types.ObjectId }[]>();
  return rows.map((r) => r._id);
}

export async function listMembers(
  viewer: IUser,
  space: Space,
  access: SpaceAccess,
  page: number,
  q?: string,
  filter?: "online" | "admins" | "new" | "timedout",
): Promise<MembersPage> {
  // A community's member list is for its owner, admins and moderators (canSeeMembers); a group's (small and
  // private) for its members. Site admins see both.
  if (space.sub ? !access.isMember && !access.canModerate : !canSeeMembers(access)) throw forbidden(space.sub ? "Join to see who's in here." : "Only the community's admins can see its member list.");

  const size = 24;
  const base: Record<string, unknown> = { ...spaceFilter(space), status: "active" as const };
  // who's here now: heard from in the last few minutes, and not Invisible (the same rule as the green dot)
  const onlineIds = async () => (await User.find({ lastSeenAt: { $gte: new Date(Date.now() - ONLINE_WINDOW_MS) }, presence: { $ne: "invisible" } }).select("_id").limit(5000).lean<{ _id: Types.ObjectId }[]>()).map((u) => u._id);
  // the owner can hide who's online (a new community looks empty otherwise): no count, no Online filter
  const onlineHidden = !!space.community.onlineHidden;
  if (onlineHidden && filter === "online") filter = undefined;
  const [online, total] = page === 1
    ? await Promise.all([onlineHidden ? undefined : onlineIds().then((ids) => Membership.countDocuments({ ...spaceFilter(space), status: "active", userId: { $in: ids } })), Membership.countDocuments({ ...spaceFilter(space), status: "active" })])
    : [undefined, undefined];
  if (filter === "online") base.userId = { $in: await onlineIds() };
  if (filter === "new") base.createdAt = { $gte: new Date(Date.now() - 14 * 86_400_000) };
  // timed out right now (the phone app's Members, Nov 2026)
  if (filter === "timedout") base.timeoutUntil = { $gt: new Date() };
  // Name search: match display name or handle, then keep only those people's memberships.
  if (q) {
    const rx = new RegExp(escapeRegex(q.replace(/^@/, "")), "i");
    const ids = await User.find({ $or: [{ displayName: rx }, { handle: rx }] }).select("_id").limit(1000).lean<{ _id: Types.ObjectId }[]>();
    // with Online too: only the people who are both
    const within = base.userId ? new Set(((base.userId as { $in: Types.ObjectId[] }).$in).map(String)) : null;
    base.userId = { $in: ids.map((u) => u._id).filter((id) => !within || within.has(String(id))) };
  }
  const [managers, rows] = await Promise.all([
    page === 1
      ? Membership.find({ ...base, role: { $in: ["owner", "admin"] } })
          .sort({ role: 1, createdAt: 1 }) // "admin" < "owner" alphabetically; fixed below
          .lean<IMembership[]>()
      : [],
    filter === "admins"
      ? // the owner and admins come above; then members whose roles let them moderate (a "Moderator" role and the like)
        staffRoleIds(space).then((ids) => (ids.length ? Membership.find({ ...base, role: "member", roleIds: { $in: ids } }).sort({ createdAt: 1 }).skip((page - 1) * size).limit(size + 1).lean<IMembership[]>() : []))
      : Membership.find({ ...base, role: "member" })
          // New: the newest first
          .sort({ createdAt: filter === "new" ? -1 : 1 })
          .skip((page - 1) * size)
          .limit(size + 1)
          .lean<IMembership[]>(),
  ]);

  const hasMore = rows.length > size;
  const ordered = [...managers.sort((a, b) => (a.role === b.role ? 0 : a.role === "owner" ? -1 : 1)), ...rows.slice(0, size)];
  const briefs = await loadBriefs(ordered.map((m) => m.userId));
  // their roles and rank in the community: you act only on people below you, with the matching permission
  const { standings } = await import("./roles.service");
  const standing = await standings(space.community._id, ordered.map((m) => m.userId));
  const myRank = access.rank ?? 0;

  const items: MemberDTO[] = ordered.flatMap((m) => {
    const user = briefs.get(sid(m.userId));
    if (!user) return [];
    const isSelf = sid(m.userId) === sid(viewer._id);
    const st = standing.get(sid(m.userId));
    const theirRank = space.sub ? Math.max(st?.rank ?? 0, m.role === "owner" ? 1e9 : m.role === "admin" ? ADMIN_RANK : groupPowersOf(m).length ? GROUP_MOD_RANK : 0) : (st?.rank ?? 0);
    const below = !isSelf && m.role !== "owner" && theirRank < myRank;
    return [
      {
        user,
        role: m.role,
        joinedAt: m.createdAt.toISOString(),
        canChangeRole: !isSelf && canSetRole(access.role, m.role, m.role === "admin" ? "member" : "admin"),
        canRemove: below && (can(access, "kick") || can(access, "ban")),
        ...(!space.sub && (access.canManage || isSiteAdmin(viewer)) ? { postBan: postBanOf(m), kliqueBan: kliqueBanOf(m), eventBan: eventBanOf(m), canPostBan: !isSelf && m.role !== "owner" && (isSiteAdmin(viewer) || theirRank < myRank) } : {}),
        // a pass to go live for a while (only plain members need one: the owner and admins can always)
        ...(!space.sub && (access.canManage || isSiteAdmin(viewer)) && m.role === "member" && !space.community.adult ? { livePassUntil: m.livePassUntil && +new Date(m.livePassUntil) > Date.now() ? new Date(m.livePassUntil).toISOString() : null, canLivePass: !isSelf } : {}),
        ...(space.sub ? { title: m.title ?? null, powers: groupPowersOf(m) as GroupPower[], canEditMod: access.role === "owner" || access.canModerate } : {}),
        ...(!space.sub ? { roles: st?.roles ?? [], roleBadge: st?.badge ?? null, canEditRoles: can(access, "manageRoles") && (below || (isSelf && m.role !== "owner")) } : {}),
        // timeouts are community-wide (set from the community, not a group)
        ...(!space.sub && (can(access, "timeout") || access.canManage) ? { canTimeout: below && can(access, "timeout"), timedOutUntil: timeoutOf(m), timeoutReason: timeoutOf(m) ? (m.timeoutReason ?? null) : null } : {}),
        // what they answered to the entry questions: for the owner and admins only
        ...(access.canManage && m.answers?.length ? { answers: shownAnswers(space.community, m.answers) } : {}),
      },
    ];
  });
  return { items, page, hasMore, ...(total !== undefined ? { total, online } : {}), ...(onlineHidden ? { onlineHidden: true } : {}) };
}

async function targetMembership(space: Space, userId: string): Promise<IMembership> {
  const m = await Membership.findOne({ userId, ...spaceFilter(space), status: "active" }).lean<IMembership>();
  if (!m) throw notFound("That person isn't a member.");
  return m;
}

export async function changeRole(viewer: IUser, space: Space, access: SpaceAccess, userId: string, role: Exclude<Role, "owner">) {
  assertCanManage(access);
  const target = await targetMembership(space, userId);
  if (sid(target.userId) === sid(viewer._id)) throw forbidden("You can't change your own role.");
  // in a group: its owner, and the community's owner and Klique's admins (canModerate there)
  if (!canSetRole(space.sub && access.canModerate ? "owner" : access.role, target.role, role)) throw forbidden("Only the owner can change roles.");
  await Membership.updateOne({ _id: target._id }, { role });
  // a paid monthly group's admin back to a plain member: their month starts now (staff don't pay, Dec 2026)
  if (space.sub && target.role !== "member" && role === "member") await (await import("./group-renewals.service")).restartGroupMonth(space.community._id, space.sub._id, [target.userId]);
  // the community's Admin role (custom roles) follows "admin"
  if (!space.sub) await (await import("./roles.service")).syncAdminRole(space.community._id, target.userId, role === "admin");
  if (role !== target.role) {
    const href = space.sub ? `/communities/${space.community.slug}?g=${space.sub.slug}` : `/communities/${space.community.slug}`;
    notify(
      [target.userId],
      role === "admin"
        ? { title: `You're now an admin of ${spaceLabel(space)}`, body: `${viewer.displayName} made you an admin. You can manage members, channels and events there.`, data: { href } }
        : { title: `You're no longer an admin of ${spaceLabel(space)}`, body: "You're still a member.", data: { href } },
      { category: "community", ref: `community:${sid(space.community._id)}` },
    );
  }
  return { userId, role };
}

/** A group's owner names someone (a moderator, or whatever title they like) and picks what they can do in the group. */
export async function setGroupMod(viewer: IUser, space: Space, access: SpaceAccess, userId: string, input: { title: string; powers: GroupPower[] }) {
  if (!space.sub) throw badRequest("Titles are for groups. Communities have roles.");
  if (access.role !== "owner" && !access.canModerate) throw forbidden("Only the group's owner can do that.");
  const target = await targetMembership(space, userId);
  const title = input.title.trim() || null;
  const powers = [...new Set(input.powers)];
  await Membership.updateOne({ _id: target._id }, { title, powers });
  const before = groupPowersOf(target);
  if (powers.length && !before.length && sid(target.userId) !== sid(viewer._id)) {
    notify([target.userId], { title: `You're ${title ?? "a moderator"} in ${space.sub.name}`, body: `${viewer.displayName} gave you new powers in this group.`, data: { href: `/communities/${space.community.slug}?g=${space.sub.slug}` } }, { category: "community", ref: `community:${sid(space.community._id)}` });
  }
  return { userId, title, powers };
}

/** The owner hands the space to another member; they stay on as an admin. A group goes by handOverGroup instead. */
export async function transferOwnership(viewer: IUser, space: Space, access: SpaceAccess, userId: string) {
  // (a separate name, so the rest below still reads space.sub as it was)
  const isGroup = !!space.sub;
  if (isGroup) return handOverGroup(viewer, space, access, userId);
  if (access.role !== "owner") throw forbidden("Only the owner can hand this over.");
  const target = await targetMembership(space, userId);
  if (sid(target.userId) === sid(viewer._id)) throw conflict("You already own this.");
  if (!space.sub && space.community.audience && space.community.audience !== "everyone") {
    const next = await User.findById(target.userId).select("gender").lean<Pick<IUser, "gender">>();
    if (audienceRefusal(space.community.audience, next?.gender)) throw forbidden(`This community is for ${space.community.audience} only, so its owner has to be too.`);
  }
  // a community counts toward the new owner's plan limit (groups have no per-person limit)
  if (!space.sub) {
    const next = await User.findById(target.userId).lean<IUser>();
    if (next) await assertCanTakeCommunity(next);
  }
  await Membership.updateOne({ _id: target._id }, { role: "owner" });
  await Membership.updateOne({ userId: viewer._id, ...spaceFilter(space) }, { role: "admin" });
  if (space.sub) await Subcommunity.updateOne({ _id: space.sub._id }, { ownerId: target.userId });
  // the old owner's bank details saved on the community go with them: the new owner is paid to their own payout method
  else await Community.updateOne({ _id: space.community._id }, { ownerId: target.userId, payoutBank: null });
  // the new owner hears about it (the old one stays on as an admin)
  const name = space.sub?.name ?? space.community.name;
  const href = space.sub ? `/communities/${space.community.slug}?g=${space.sub.slug}` : `/communities/${space.community.slug}`;
  // a community's money goes with it (Dec 2026): both are told plainly; a payout already asked for still goes to the
  // old owner's payout method (it was sent with the request)
  const money = !space.sub;
  notify([target.userId], { title: `You now own ${name}`, body: `${viewer.displayName} handed ${space.sub ? "this group" : "this community"} over to you. They stay on as an admin.${money ? " Its money (shop sales, paid groups, causes) and payouts are yours now: add your payout method in Settings." : ""}`, data: { href } }, { actorId: viewer._id, category: "community", ref: `community:${sid(space.community._id)}` });
  if (money) notify([viewer._id], { title: `${name} has a new owner`, body: "Its money and payouts go to the new owner from now on. A payout you already asked for is still paid to you.", data: { href } }, { category: "community", ref: `community-handover:${sid(space.community._id)}` });
  return { ownerId: userId };
}

/* ------------------------------ handing a group over ------------------------------ */

const groupHref = (space: Space) => `/communities/${space.community.slug}?g=${space.sub!.slug}`;
const runsCommunity = (viewer: IUser, space: Space) => sid(space.community.ownerId) === sid(viewer._id) || isSiteAdmin(viewer);

/**
 * Hand a group over (Dec 2026). Its owner offers it to someone already in it, who has to accept before anything
 * changes. The community's owner (or Klique) hands it over at once instead, to anyone in it, or takes it back
 * themselves (`userId` their own), whoever runs it now and even when its owner has left. A paid group's money is the
 * community's, so nothing about money moves.
 */
export async function handOverGroup(viewer: IUser, space: Space, access: SpaceAccess, userId: string) {
  const sub = space.sub!;
  const boss = runsCommunity(viewer, space);
  if (!boss && access.role !== "owner") throw forbidden("Only the group's owner or the community's owner can hand it over.");
  if (sid(sub.ownerId) === userId) throw conflict("They already own it.");
  // the community's owner taking it back: they needn't be in it yet
  if (boss && userId === sid(viewer._id)) {
    await finishGroupHandover(space, viewer._id, viewer);
    return { ownerId: userId, done: true };
  }
  const target = await targetMembership(space, userId);
  if (target.status !== "active") throw badRequest("They have to be in the group.");
  if (boss) {
    await finishGroupHandover(space, target.userId, viewer);
    return { ownerId: userId, done: true };
  }
  await Subcommunity.updateOne({ _id: sub._id }, { $set: { handover: { toId: target.userId, byId: viewer._id, at: new Date() } } });
  notify([target.userId], { title: `${viewer.displayName} wants to hand ${sub.name} to you`, body: "Open the group's details to accept or say no. Nothing changes until you accept.", data: { href: groupHref(space) } }, { actorId: viewer._id, category: "community", ref: `group-handover:${sid(sub._id)}` });
  return { offered: true, toId: userId };
}

/** The person offered a group accepts or says no; its owner (or the community's owner) can take the offer back. */
export async function answerGroupHandover(viewer: IUser, space: Space, access: SpaceAccess, accept: boolean) {
  const sub = space.sub!;
  const offer = sub.handover;
  if (!offer) throw conflict("There's no handover waiting.");
  const forMe = sid(offer.toId) === sid(viewer._id);
  if (!forMe && access.role !== "owner" && !runsCommunity(viewer, space)) throw forbidden("That handover isn't yours to answer.");
  if (forMe && accept) {
    // still the same owner who offered it, and still in it
    if (sid(sub.ownerId) !== sid(offer.byId)) {
      await Subcommunity.updateOne({ _id: sub._id }, { $set: { handover: null } });
      throw conflict("The group changed hands since, so that offer has ended.");
    }
    // still in the group (Dec 2026: someone removed or banned after the offer could still accept it, and the ban was
    // undone by becoming its owner)
    const mine = await Membership.findOne({ communityId: space.community._id, subcommunityId: sub._id, userId: viewer._id }).select("status").lean<{ status: string }>();
    if (mine?.status !== "active") {
      await Subcommunity.updateOne({ _id: sub._id }, { $set: { handover: null } });
      throw conflict("You're not in the group any more, so that offer has ended.");
    }
    await finishGroupHandover(space, viewer._id, null);
    return { accepted: true };
  }
  await Subcommunity.updateOne({ _id: sub._id }, { $set: { handover: null } });
  if (forMe) notify([offer.byId], { title: `${viewer.displayName} said no to owning ${sub.name}`, body: "It's still yours.", data: { href: groupHref(space) } }, { actorId: viewer._id, category: "community", ref: `group-handover:${sid(sub._id)}` });
  return { accepted: false };
}

/**
 * The group changes hands: the new owner is its owner (added to it if the community's owner took it back), the old
 * owner keeps no more than an ordinary member (whatever else they had in the community stays), and everyone in it hears.
 */
async function finishGroupHandover(space: Space, toId: Types.ObjectId, by: IUser | null) {
  const sub = space.sub!;
  const filter = { communityId: space.community._id, subcommunityId: sub._id };
  const old = await Membership.find({ ...filter, role: "owner", userId: { $ne: toId } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
  await Membership.updateMany({ ...filter, role: "owner", userId: { $ne: toId } }, { $set: { role: "member" } });
  // the old owner, now a plain member of a paid monthly group: their month starts now (staff don't pay, Dec 2026)
  await (await import("./group-renewals.service")).restartGroupMonth(space.community._id, sub._id, old.map((m) => m.userId));
  const had = await Membership.findOne({ ...filter, userId: toId }).select("_id").lean<{ _id: Types.ObjectId }>();
  if (had) await Membership.updateOne({ _id: had._id }, { $set: { role: "owner", status: "active" } });
  else {
    await Membership.create({ ...filter, userId: toId, role: "owner", status: "active" });
    await recountMembers(space.community._id, sub._id).catch(() => {});
  }
  await Subcommunity.updateOne({ _id: sub._id }, { $set: { ownerId: toId, handover: null } });
  const who = await User.findById(toId).select("displayName").lean<{ displayName: string }>();
  const members = (await Membership.find({ ...filter, status: "active", userId: { $ne: toId } }).select("userId").lean<{ userId: Types.ObjectId }[]>()).map((m) => m.userId);
  notify([toId], { title: `You now own ${sub.name}`, body: by ? `${by.displayName} handed this group to you.` : "The group is yours now.", data: { href: groupHref(space) } }, { ...(by ? { actorId: by._id } : {}), category: "community", ref: `group-handover:${sid(sub._id)}` });
  if (members.length) notify(members, { title: `${sub.name} has a new owner`, body: `${who?.displayName ?? "Someone"} owns this group now.`, data: { href: groupHref(space) } }, { category: "community", ref: `group-owner:${sid(sub._id)}` });
}

/** how long a timeout can be: 60 seconds, 5 or 10 minutes, an hour, a day, a week */
export const TIMEOUT_SECONDS = [60, 300, 600, 3600, 86_400, 604_800] as const;

/**
 * Time someone out in the community (an owner or admin above them; site admins too): until it runs out they can read
 * but not post, react, vote or start events or kliques there or in its groups. `seconds: 0` lifts it early. They're
 * told, with the reason; it goes in the moderation log.
 */
export async function setTimeout_(viewer: IUser, space: Space, access: SpaceAccess, userId: string, seconds: number, reason: string) {
  if (space.sub) throw badRequest("Time people out from the community, not a group.");
  if (!can(access, "timeout") && !isSiteAdmin(viewer)) throw forbidden("You don't have permission to time people out.");
  const target = await targetMembership(space, userId);
  if (sid(target.userId) === sid(viewer._id)) throw forbidden("You can't time yourself out.");
  if (!isSiteAdmin(viewer) && (await rankOf(space, target.userId)) >= (access.rank ?? 0)) throw forbidden("You can't time out someone at or above your own rank.");
  if (target.role === "owner") throw forbidden("The owner can't be timed out.");
  const lifting = seconds === 0;
  if (!lifting && !(TIMEOUT_SECONDS as readonly number[]).includes(seconds)) throw badRequest("Pick how long.");
  const until = lifting ? null : new Date(Date.now() + seconds * 1000);
  await Membership.updateOne({ _id: target._id }, { $set: { timeoutUntil: until, timeoutReason: lifting ? null : reason.trim().slice(0, 300) || null, timeoutById: lifting ? null : viewer._id } });
  const who = await User.findById(target.userId).select("displayName").lean<{ displayName: string }>();
  await ModAction.create({ communityId: space.community._id, actorId: viewer._id, action: lifting ? "timeout.remove" : "timeout", targetType: "member", targetId: target.userId, label: lifting ? `${who?.displayName ?? "Someone"}` : `${who?.displayName ?? "Someone"} for ${durationLabel(seconds)}${reason.trim() ? `: ${reason.trim().slice(0, 150)}` : ""}`, authorId: target.userId }).catch(() => {});
  const href = `/communities/${space.community.slug}`;
  notify(
    [target.userId],
    lifting
      ? { title: `Your timeout in ${space.community.name} was lifted`, body: "You can post and react again.", data: { href } }
      : { title: `You're timed out in ${space.community.name} for ${durationLabel(seconds)}`, body: reason.trim() ? `Reason: ${reason.trim().slice(0, 150)}. You can still read.` : "You can still read, but not post or react until it ends.", data: { href } },
    { category: "community", ref: `timeout:${sid(space.community._id)}` },
  );
  return { userId, timedOutUntil: until?.toISOString() ?? null };
}

/**
 * An owner or admin stops someone writing in the Posts section and on Boards: for a while (seconds), until it's lifted
 * (null), or lifts it (0). They stay in the community and can still chat, react and go to events.
 */
export async function setPostBan(viewer: IUser, space: Space, access: SpaceAccess, userId: string, seconds: number | null, reason: string) {
  if (space.sub) throw badRequest("Posts and Boards belong to the community, so do this from the community.");
  const siteAdmin = isSiteAdmin(viewer);
  if (!access.canManage && !siteAdmin) throw forbidden("Only the community's owner and admins can do that.");
  const target = await targetMembership(space, userId);
  if (sid(target.userId) === sid(viewer._id)) throw forbidden("You can't do that to yourself.");
  if (target.role === "owner") throw forbidden("The owner can't be stopped from posting.");
  if (!siteAdmin && (await rankOf(space, target.userId)) >= (access.rank ?? 0)) throw forbidden("You can't do that to someone at or above your own rank.");
  const lifting = seconds === 0;
  if (seconds !== null && !lifting && !(TIMEOUT_SECONDS as readonly number[]).includes(seconds)) throw badRequest("Pick how long.");
  const why = reason.trim().slice(0, 300);
  const until = seconds ? new Date(Date.now() + seconds * 1000) : null;
  const postBan = lifting ? null : { until, reason: why, byId: viewer._id };
  await Membership.updateOne({ _id: target._id }, { $set: { postBan } });
  const who = await User.findById(target.userId).select("displayName").lean<{ displayName: string }>();
  await ModAction.create({ communityId: space.community._id, actorId: viewer._id, action: lifting ? "postban.remove" : "postban", targetType: "member", targetId: target.userId, label: `${who?.displayName ?? "someone"}${!lifting && why ? `: ${why}` : ""}`, authorId: target.userId });
  const href = `/communities/${space.community.slug}`;
  const forHow = seconds ? ` for ${durationLabel(seconds)}` : "";
  notify(
    [target.userId],
    lifting
      ? { title: `You can write in ${space.community.name}'s Posts and Boards again`, body: "An admin lifted the limit.", data: { href } }
      : { title: `You can't write in ${space.community.name}'s Posts or Boards${forHow}`, body: `${why ? `Reason: ${why.slice(0, 150)}. ` : ""}You're still in the community and can still chat.`, data: { href } },
    { category: "community", ref: `postban:${sid(space.community._id)}` },
  );
  return { userId, postBan: lifting ? null : { until: until?.toISOString() ?? null, reason: why || null } };
}

/**
 * An owner or admin stops someone using the community's kliques (starting, joining, chatting in them): for a while
 * (seconds), until it's lifted (null), or lifts it (0). They stay in the community and can still chat and post.
 */
export async function setKliqueBan(viewer: IUser, space: Space, access: SpaceAccess, userId: string, seconds: number | null, reason: string) {
  if (space.sub) throw badRequest("Kliques belong to the community, so do this from the community.");
  const siteAdmin = isSiteAdmin(viewer);
  if (!access.canManage && !siteAdmin) throw forbidden("Only the community's owner and admins can do that.");
  const target = await targetMembership(space, userId);
  if (sid(target.userId) === sid(viewer._id)) throw forbidden("You can't do that to yourself.");
  if (target.role === "owner") throw forbidden("The owner can't be stopped from kliques.");
  if (!siteAdmin && (await rankOf(space, target.userId)) >= (access.rank ?? 0)) throw forbidden("You can't do that to someone at or above your own rank.");
  const lifting = seconds === 0;
  if (seconds !== null && !lifting && !(TIMEOUT_SECONDS as readonly number[]).includes(seconds)) throw badRequest("Pick how long.");
  const why = reason.trim().slice(0, 300);
  const until = seconds ? new Date(Date.now() + seconds * 1000) : null;
  await Membership.updateOne({ _id: target._id }, { $set: { kliqueBan: lifting ? null : { until, reason: why, byId: viewer._id } } });
  const who = await User.findById(target.userId).select("displayName").lean<{ displayName: string }>();
  await ModAction.create({ communityId: space.community._id, actorId: viewer._id, action: lifting ? "kliqueban.remove" : "kliqueban", targetType: "member", targetId: target.userId, label: `${who?.displayName ?? "someone"}${!lifting && why ? `: ${why}` : ""}`, authorId: target.userId });
  const href = `/communities/${space.community.slug}`;
  const forHow = seconds ? ` for ${durationLabel(seconds)}` : "";
  notify(
    [target.userId],
    lifting
      ? { title: `You can use ${space.community.name}'s kliques again`, body: "An admin lifted the limit.", data: { href } }
      : { title: `You can't use ${space.community.name}'s kliques${forHow}`, body: `${why ? `Reason: ${why.slice(0, 150)}. ` : ""}You're still in the community and can still chat and post.`, data: { href } },
    { category: "community", ref: `kliqueban:${sid(space.community._id)}` },
  );
  return { userId, kliqueBan: lifting ? null : { until: until?.toISOString() ?? null, reason: why || null } };
}

/**
 * Stop someone suggesting events here (Dec 2026): for a while (seconds), until it's lifted (null), or lift it (0). The
 * owner, admins, and anyone who may review events (Manage events). They stay a member and can still go and chat.
 */
export async function setEventBan(viewer: IUser, space: Space, access: SpaceAccess, userId: string, seconds: number | null, reason: string) {
  if (space.sub) throw badRequest("Do this from the community, not the group.");
  const siteAdmin = isSiteAdmin(viewer);
  if (!access.canManage && !can(access, "manageEvents") && !siteAdmin) throw forbidden("Only the community's owner, admins and event reviewers can do that.");
  const target = await targetMembership(space, userId);
  if (sid(target.userId) === sid(viewer._id)) throw forbidden("You can't do that to yourself.");
  if (target.role === "owner") throw forbidden("The owner can't be stopped from events.");
  if (!siteAdmin && (await rankOf(space, target.userId)) >= (access.rank ?? 0)) throw forbidden("You can't do that to someone at or above your own rank.");
  const lifting = seconds === 0;
  if (seconds !== null && !lifting && !([...TIMEOUT_SECONDS, 30 * 86_400] as number[]).includes(seconds)) throw badRequest("Pick how long.");
  const why = reason.trim().slice(0, 300);
  const until = seconds ? new Date(Date.now() + seconds * 1000) : null;
  await Membership.updateOne({ _id: target._id }, { $set: { eventBan: lifting ? null : { until, reason: why, byId: viewer._id } } });
  const who = await User.findById(target.userId).select("displayName").lean<{ displayName: string }>();
  await ModAction.create({ communityId: space.community._id, actorId: viewer._id, action: lifting ? "eventban.remove" : "eventban", targetType: "member", targetId: target.userId, label: `${who?.displayName ?? "someone"}${!lifting && why ? `: ${why}` : ""}`, authorId: target.userId });
  const href = `/communities/${space.community.slug}`;
  const forHow = seconds ? ` for ${durationLabel(seconds)}` : "";
  notify(
    [target.userId],
    lifting
      ? { title: `You can suggest events in ${space.community.name} again`, body: "An admin lifted the limit.", data: { href } }
      : { title: `You can't suggest events in ${space.community.name}${forHow}`, body: `${why ? `Reason: ${why.slice(0, 150)}. ` : ""}You're still in the community and can still go to its events and chat.`, data: { href } },
    { category: "community", ref: `eventban:${sid(space.community._id)}` },
  );
  return { userId, eventBan: lifting ? null : { until: until?.toISOString() ?? null, reason: why || null } };
}

/** "60 seconds", "5 minutes", "1 hour", "1 day", "1 week" */
export function durationLabel(seconds: number): string {
  if (seconds < 120) return `${seconds} seconds`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} ${seconds === 3600 ? "hour" : "hours"}`;
  if (seconds < 604_800) return `${Math.round(seconds / 86_400)} ${seconds === 86_400 ? "day" : "days"}`;
  if (seconds >= 30 * 86_400) return "30 days";
  return "1 week";
}

/** Someone's rank in the community (their roles; owner highest), and in a group its own admins above its members. */
async function rankOf(space: Space, userId: Types.ObjectId): Promise<number> {
  const { standings } = await import("./roles.service");
  const inCommunity = (await standings(space.community._id, [userId])).get(sid(userId))?.rank ?? 0;
  if (!space.sub) return inCommunity;
  const m = await Membership.findOne({ ...spaceFilter(space), userId, status: "active" }).select("role powers").lean<Pick<IMembership, "role" | "powers">>();
  return Math.max(inCommunity, m?.role === "owner" ? 1e9 : m?.role === "admin" ? ADMIN_RANK : groupPowersOf(m).length ? GROUP_MOD_RANK : 0);
}

export async function removeMember(viewer: IUser, space: Space, access: SpaceAccess, userId: string, ban: boolean) {
  if (!can(access, ban ? "ban" : "kick")) throw forbidden(ban ? "You don't have permission to ban people." : "You don't have permission to remove people.");
  const target = await targetMembership(space, userId);
  if (sid(target.userId) === sid(viewer._id)) throw forbidden("Use “Leave” to remove yourself.");
  if (target.role === "owner" || (await rankOf(space, target.userId)) >= (access.rank ?? 0)) throw forbidden("You can't remove someone at or above your own rank.");

  void ModAction.create({ communityId: space.community._id, actorId: viewer._id, action: ban ? "ban" : "kick", targetType: "member", targetId: target.userId, label: (await User.findById(target.userId).select("displayName").lean<{ displayName: string }>())?.displayName ?? "Someone", authorId: target.userId }).catch(() => {});
  // a group handover waiting for them ends with it (Dec 2026)
  if (space.sub?.handover && sid(space.sub.handover.toId) === sid(target.userId)) await Subcommunity.updateOne({ _id: space.sub._id }, { $set: { handover: null } });
  // banned: the row stays, marked banned (that's what keeps them out). Removed: it goes, keeping any running timeout
  if (ban) await Membership.updateOne({ _id: target._id }, { status: "banned", role: "member", roleIds: [], title: null, powers: [], postBan: null });
  else {
    if (!space.sub) await holdPenalties(space.community._id, target.userId);
    await Membership.deleteOne({ _id: target._id });
  }
  await ChannelMember.deleteMany({ userId: target.userId, ...spaceFilter(space) });
  await stopGroupRenewals([target.userId], space.community._id, space.sub?._id ?? null);
  notify(
    [target.userId],
    ban
      ? { title: `You were banned from ${spaceLabel(space)}`, body: `${space.sub ? "You can't come back to this group." : "You can't join this community again."} If you think that's a mistake, contact its owner.`, data: { href: "/communities" } }
      : { title: `You were removed from ${spaceLabel(space)}`, body: space.sub ? "An admin of this group removed you." : "You can join again.", data: { href: `/communities/${space.community.slug}` } },
    { category: "community", ref: `removed:${sid(space.sub?._id ?? space.community._id)}` },
  );

  await recountMembers(space.community._id, space.sub?._id ?? null);
  if (!space.sub) await dropParentOnlyGroups(space.community._id, [target.userId]);
  await leaveSpaceCrews(target.userId, space.community._id, space.sub?._id ?? null);
  if (!space.sub) void import("./bots.service").then((b) => b.emitBotEvent(space.community._id, "member.leave", { user: { id: sid(target.userId) }, reason: ban ? "banned" : "removed" }));
  return { userId, removed: true, banned: ban };
}

/* ------------------------------------------------------------------ */
/* Join requests (private communities)                                 */
/* ------------------------------------------------------------------ */

/** pending join requests, oldest first, a page at a time (Dec 2026): `after` (a request's time) for the next ones; no `limit`: 100 */
export async function listRequests(space: Space, access: SpaceAccess, page: { after?: string; limit?: number } = {}): Promise<MembershipRequestDTO[]> {
  assertCanManage(access);
  // private communities, and public ones that asked for approval during a raid
  if (space.sub) return [];
  const after = page.after ? new Date(page.after) : null;
  const rows = await MembershipRequest.find({ ...spaceFilter(space), status: "pending", ...(after && !Number.isNaN(+after) ? { createdAt: { $gt: after } } : {}) })
    .sort({ createdAt: 1, _id: 1 })
    .limit(Math.max(1, Math.min(100, page.limit ?? 100)))
    .lean<IMembershipRequest[]>();
  const briefs = await loadBriefs(rows.map((r) => r.userId));
  return rows.flatMap((r) => {
    const user = briefs.get(sid(r.userId));
    return user ? [{ id: sid(r._id), user, message: r.message, answers: r.answers ?? [], status: r.status, createdAt: r.createdAt.toISOString(), ...(r.leftAt ? { leftAt: r.leftAt.toISOString() } : {}) }] : [];
  });
}

export async function decideRequest(
  viewer: IUser,
  space: Space,
  access: SpaceAccess,
  requestId: string,
  action: "approve" | "reject",
) {
  assertCanManage(access);
  const req = await MembershipRequest.findOne({ _id: requestId, ...spaceFilter(space), status: "pending" }).lean<IMembershipRequest>();
  if (!req) throw notFound("That request was already handled.");

  if (action === "approve") {
    const existing = await Membership.findOne({ userId: req.userId, ...spaceFilter(space) }).lean<IMembership>();
    if (existing?.status === "banned") throw forbidden("That person is banned from here.");
    if (!space.sub && space.community.audience && space.community.audience !== "everyone") {
      const asker = await User.findById(req.userId).select("gender").lean<Pick<IUser, "gender">>();
      if (audienceRefusal(space.community.audience, asker?.gender)) throw forbidden(`This community is for ${space.community.audience} only, so they can't be approved.`);
    }
    await addMember(space, req.userId); // also marks the request approved
    // their answers to the entry questions go with them
    if (req.answers?.length && !space.sub) await Membership.updateOne({ userId: req.userId, communityId: space.community._id, subcommunityId: null }, { $set: { answers: req.answers } });
    await MembershipRequest.updateOne({ _id: req._id }, { decidedBy: viewer._id });
    notify([req.userId], { title: `You're in ${spaceLabel(space)}`, body: "Your request to join was approved. Come say hi.", data: { href: `/communities/${space.community.slug}` } }, { category: "community", ref: `community:${sid(space.community._id)}` });
  } else {
    await MembershipRequest.updateOne({ _id: req._id }, { status: "rejected", decidedBy: viewer._id, decidedAt: new Date() });
  }
  return { requestId, action };
}

/* ------------------------------------------------------------------ */
/* Invite links                                                        */
/* ------------------------------------------------------------------ */

const isInviteOnly = (space: Space) => !!space.sub || space.community.privacy === "private";

export function inviteActive(i: IInvitation, now = new Date()): { active: boolean; reason?: "expired" | "revoked" | "used_up" } {
  if (i.revokedAt) return { active: false, reason: "revoked" };
  if (i.expiresAt && i.expiresAt <= now) return { active: false, reason: "expired" };
  if (i.maxUses !== null && i.uses >= i.maxUses) return { active: false, reason: "used_up" };
  return { active: true };
}

const toInvite = (i: IInvitation): InviteDTO => ({
  id: sid(i._id),
  code: i.code,
  createdAt: i.createdAt.toISOString(),
  expiresAt: i.expiresAt ? i.expiresAt.toISOString() : null,
  maxUses: i.maxUses,
  uses: i.uses,
  revoked: !!i.revokedAt,
  active: inviteActive(i).active,
});

/** a group's invite links are its owner's (Dec 2026, Jonah), and the community's owner and Klique's admins */
function assertInviter(space: Space, access: SpaceAccess) {
  assertCanManage(access);
  if (space.sub && access.role !== "owner" && !access.canModerate) throw forbidden("Only the group's owner can make invite links.");
}

export async function listInvites(space: Space, access: SpaceAccess): Promise<InviteDTO[]> {
  assertInviter(space, access);
  const rows = await Invitation.find({ ...spaceFilter(space) }).sort({ createdAt: -1 }).limit(50).lean<IInvitation[]>();
  return rows.map(toInvite);
}

export async function createInvite(
  viewer: IUser,
  space: Space,
  access: SpaceAccess,
  input: { expiresInDays?: number; maxUses?: number },
): Promise<InviteDTO> {
  assertInviter(space, access);
  if (!isInviteOnly(space)) {
    throw badRequest("Invite links are for private spaces. Open ones can just share their normal link.");
  }
  // a paid group: a link would let anyone in for free; people join by paying (its admins can still add people)
  if ((space.sub?.price ?? 0) > 0) throw badRequest("Paid groups don't have invite links: people join by paying. You can still add people yourself.");
  const doc = await Invitation.create({
    code: newInviteCode(),
    ...spaceFilter(space),
    createdBy: viewer._id,
    expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
    maxUses: input.maxUses ?? null,
  });
  return toInvite(doc.toObject() as IInvitation);
}

export async function revokeInvite(space: Space, access: SpaceAccess, inviteId: string) {
  assertInviter(space, access);
  const res = await Invitation.updateOne({ _id: inviteId, ...spaceFilter(space), revokedAt: null }, { revokedAt: new Date() });
  if (!res.matchedCount) throw notFound("That invite link doesn't exist or was already revoked.");
  return { inviteId, revoked: true };
}

/** Atomically use up one invite slot — validates the code belongs to THIS space. */
async function consumeInvite(code: string, space: Space) {
  const now = new Date();
  const updated = await Invitation.findOneAndUpdate(
    {
      code,
      ...spaceFilter(space),
      revokedAt: null,
      $and: [
        { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
        { $expr: { $or: [{ $eq: ["$maxUses", null] }, { $lt: ["$uses", "$maxUses"] }] } },
      ],
    },
    { $inc: { uses: 1 } },
  ).lean<IInvitation>();
  if (!updated) throw forbidden("That invite link isn't valid any more.");
}

export async function loadInvite(code: string) {
  const invite = await Invitation.findOne({ code }).lean<IInvitation>();
  if (!invite) return null;
  const community = await Community.findById(invite.communityId).lean<ICommunity>();
  if (!community) return null;
  const sub = invite.subcommunityId ? await Subcommunity.findById(invite.subcommunityId).lean<ISubcommunity>() : null;
  if (invite.subcommunityId && !sub) return null;
  return { invite, space: { community, sub } as Space };
}

/** What an invite link may show BEFORE joining. Deliberately minimal — no posts, members or events. */
export async function previewInvite(code: string, viewer: IUser | null): Promise<InvitePreviewDTO> {
  const loaded = await loadInvite(code);
  if (!loaded) return { code, valid: false, reason: "not_found", target: null, alreadyMember: false };

  const { invite, space } = loaded;
  const state = inviteActive(invite);
  const alreadyMember = viewer ? (await spaceAccess(space, viewer)).isMember : false;

  return {
    code,
    valid: state.active,
    reason: state.reason,
    alreadyMember,
    target: {
      kind: space.sub ? "subcommunity" : "community",
      name: space.sub ? space.sub.name : space.community.name,
      country: space.community.country ?? "NG",
      region: space.community.region ?? "",
      city: space.community.city,
      interest: space.community.interest,
      slug: space.sub ? space.sub.slug : space.community.slug,
      ...(space.sub ? { parentName: space.community.name, parentSlug: space.community.slug } : {}),
      // a valid invite shows the community's size (private ones too), unless its owner hides it
      ...(!space.sub && state.active ? { memberCount: space.community.memberCountHidden ? null : (space.community.memberCount ?? 0) } : {}),
    },
  };
}

export async function acceptInvite(code: string, viewer: IUser): Promise<JoinResult & { slug: string; parentSlug?: string }> {
  const loaded = await loadInvite(code);
  if (!loaded) throw notFound("That invite link doesn't exist.");
  const { space } = loaded;
  const access = await spaceAccess(space, viewer);
  const result = await joinSpace(viewer, space, { inviteCode: code }, access);
  return {
    ...result,
    slug: space.sub ? space.sub.slug : space.community.slug,
    ...(space.sub ? { parentSlug: space.community.slug } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Posts / updates                                                     */
/* ------------------------------------------------------------------ */

export async function listPosts(viewer: IUser | null, space: Space, access: SpaceAccess, page: number): Promise<Paginated<PostDTO>> {
  assertCanView(access, "posts");
  const size = 10;
  const rows = await Post.find({ ...spaceFilter(space) })
    .sort({ pinned: -1, createdAt: -1 })
    .skip((page - 1) * size)
    .limit(size + 1)
    .lean<IPost[]>();
  const items = await toPosts(rows.slice(0, size), { canDelete: (p) => canDeletePost(viewer, access, p, space) });
  return { items, page, hasMore: rows.length > size };
}

function canDeletePost(viewer: IUser | null, access: SpaceAccess, post: IPost, space: Space) {
  if (!viewer) return false;
  if (sid(post.authorId) === sid(viewer._id)) return true;
  if (access.canManage) return true;
  return !!space.sub && access.canModerate;
}

export async function createPost(viewer: IUser, space: Space, access: SpaceAccess, input: { body: string; imageUrl?: string | null }) {
  assertCanPost(access);
  await rateLimitShared(`post:${sid(viewer._id)}`, 20, 10 * 60 * 1000);
  const doc = await Post.create({
    ...spaceFilter(space),
    authorId: viewer._id,
    body: input.body,
    imageUrl: input.imageUrl || null,
  });
  const [dto] = await toPosts([doc.toObject() as IPost], { canDelete: () => true });
  return dto;
}

export async function deletePost(viewer: IUser, space: Space, access: SpaceAccess, postId: string) {
  assertCanView(access, "this post");
  const post = await Post.findOne({ _id: postId, ...spaceFilter(space) }).lean<IPost>();
  if (!post) throw notFound("That post is gone.");
  if (!canDeletePost(viewer, access, post, space)) throw forbidden("You can only delete your own posts.");
  await Post.deleteOne({ _id: post._id });
  deleteUploads([post.imageUrl]);
  return { postId, deleted: true };
}
