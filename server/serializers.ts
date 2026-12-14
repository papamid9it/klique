import { activePlan } from "@/lib/plans";
import { boardsOn, kliquesOn, chatOn, eventsOn } from "./policies/features";
import { DEFAULT_ZONE } from "@/lib/timezones";
import type { SocialLink } from "@/lib/socials";
import { eventEndMs } from "@/lib/event-time";
import type { Types } from "mongoose";
import { isAdult } from "./policies/adult";
import { Payment } from "./models/Money";
import { canHostInSpace, isSiteAdmin } from "./policies/hosting";
import { isKlique } from "./services/klique-id";
import type {
  CommunityCardDTO,
  CommunityDTO,
  CommunitySetupDTO,
  EventDTO,
  PostDTO,
  SubcommunityDTO,
  UserBrief,
  UserMe,
  UserProfile,
  ViewerAccess,
} from "@/lib/types";
import { Community, type ICommunity } from "./models/Community";
import { Crew } from "./models/Crew";
import { Event, type IEvent } from "./models/Event";
import { LiveStream, type ILiveStream } from "./models/Live";
import { FeedPost } from "./models/FeedPost";
import { Membership, type IMembership } from "./models/Membership";
import { MembershipRequest } from "./models/MembershipRequest";
import type { IPost } from "./models/Post";
import { Channel, ChannelMessage } from "./models/Channel";
import { Rsvp, SavedEvent } from "./models/Rsvp";
import { Friendship } from "./models/Friendship";
import { Subcommunity, type ISubcommunity } from "./models/Subcommunity";
import { User, type IUser } from "./models/User";
import { shopBadge } from "./services/shop.service";
import { canCreateGroup, canSeeMembers, communityAccessFrom, gateOf, type SpaceAccess } from "./policies/access";

const sid = (id: Types.ObjectId | string) => String(id);

/** Strip the server-only access fields before sending to a client. */
export function viewerAccess(a: SpaceAccess): ViewerAccess {
  return {
    role: a.role,
    isMember: a.isMember,
    pendingRequest: a.pendingRequest,
    canManage: a.canManage,
    canSeeMembers: canSeeMembers(a),
    canView: a.canView,
    canPost: a.canPost,
    ...(a.canModerate ? { canModerate: true } : {}),
    ...(a.pointsToPost ? { pointsToPost: a.pointsToPost } : {}),
    ...(a.timedOutUntil ? { timedOutUntil: a.timedOutUntil } : {}),
    ...(a.postBan ? { postBan: a.postBan } : {}),
    ...(a.perms?.length ? { perms: a.perms } : {}),
    ...(a.needsRules ? { needsRules: true } : {}),
    ...(a.welcomePending ? { welcomePending: true } : {}),
  };
}

/* ------------------------------- users ------------------------------ */

export const toBrief = (u: Pick<IUser, "_id" | "handle" | "displayName" | "avatarUrl" | "country" | "city"> & Partial<Pick<IUser, "avatarFrame" | "nameEffect" | "plan" | "planUntil" | "bot" | "email">>): UserBrief => ({
  id: sid(u._id),
  handle: u.handle,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl ?? null,
  avatarFrame: u.avatarFrame ?? null,
  nameEffect: u.nameEffect ?? null,
  badge: badgeOf(u),
  country: u.country ?? "NG",
  city: u.city,
  ...(u.bot ? { bot: true } : {}),
});

/**
 * The badge by their name: "team" for Klique's own people (site admins, ADMIN_EMAILS), else "lite" or "pro" while
 * they're on that plan (lib/plans). One badge per person; the team one wins. Worked out here only, never set by anyone.
 */
const badgeOf = (u: Partial<Pick<IUser, "plan" | "planUntil" | "email">>): UserBrief["badge"] => {
  if (u.email && isSiteAdmin({ email: u.email })) return "team";
  const p = activePlan(u);
  return p === "free" ? null : p;
};

/** Someone counts as here when the app or site heard from them this recently (any signed-in request bumps lastSeenAt). */
export const ONLINE_WINDOW_MS = 5 * 60_000;
/**
 * The status others see: what they picked (Online, Idle, Do not disturb), but only while they're really around.
 * Away longer than ONLINE_WINDOW_MS, or Invisible, shows no dot at all (offline), like Discord. You see your own
 * picked status from your own account (UserMe), never this.
 */
export function shownPresence(u: Pick<IUser, "presence" | "lastSeenAt">): IUser["presence"] & string {
  const picked = u.presence ?? "online";
  if (picked === "invisible") return "invisible";
  const seen = u.lastSeenAt ? +new Date(u.lastSeenAt) : 0;
  return Date.now() - seen <= ONLINE_WINDOW_MS ? picked : "invisible";
}

export const toProfile = (u: IUser): UserProfile => ({
  ...toBrief(u),
  bio: u.bio,
  socials: (u.socials ?? []) as SocialLink[],
  bannerUrl: u.bannerUrl ?? null,
  bannerColor: u.bannerColor ?? null,
  region: u.region ?? "",
  neighborhood: u.neighborhood,
  interests: u.interests,
  joinedAt: u.createdAt.toISOString(),
  points: u.points ?? 0,
  pronouns: u.pronouns ?? "",
  presence: shownPresence(u),
  profileTheme: u.profileTheme ?? null,
  profileEffect: u.profileEffect ?? null,
  media: (u.media ?? []).map((m) => ({ kind: m.kind, url: m.url, poster: m.poster ?? null })),
});

export const toMe = (u: IUser, unreadMessages = 0, unreadNotifications = 0): UserMe => ({
  ...toProfile(u),
  // your own status is the one you picked: the "away for a while, so offline" rule is only for how others see you
  // (on opening the app the server hasn't heard from you yet, and you'd see yourself as Invisible)
  presence: u.presence ?? "online",
  email: u.email,
  emailVerified: !!u.emailVerifiedAt,
  onboarded: !!u.onboardedAt,
  // the first-time "join your first community" tour on Home: only new accounts, once (Dec 2026)
  joinTip: u.joinTip === "pending",
  hasPassword: u.hasPassword !== false,
  googleLinked: !!u.googleId,
  mood: u.mood,
  privacy: { profileVisibility: u.profileVisibility, attendancePublic: u.attendancePublic, createdCommunitiesPublic: u.createdCommunitiesPublic !== false, communityReachPublic: u.communityReachPublic !== false },
  dmPolicy: u.dmPolicy,
  unreadMessages,
  unreadNotifications,
  hype: u.hype ?? 0,
  isAdmin: isSiteAdmin(u),
  dob: u.dob ? u.dob.toISOString().slice(0, 10) : null,
  dobLocked: !!u.dobSetAt,
  gender: u.gender ?? "unspecified",
  isAdult: isAdult(u),
  adultConfirmed: !!u.adultConfirmedAt,
  explicitOnAt: u.explicitOptInAt ? u.explicitOptInAt.toISOString() : null,
});

const BRIEF_FIELDS = "handle displayName avatarUrl avatarFrame nameEffect plan planUntil email country city bot";

export async function loadBriefs(ids: (Types.ObjectId | string)[]): Promise<Map<string, UserBrief>> {
  const unique = [...new Set(ids.map(sid))];
  if (!unique.length) return new Map();
  const users = await User.find({ _id: { $in: unique } })
    .select(BRIEF_FIELDS)
    .lean<IUser[]>();
  return new Map(users.map((u) => [sid(u._id), toBrief(u)]));
}

export const GHOST: UserBrief = { id: "", handle: "deleted", displayName: "Deleted user", avatarUrl: null, country: "NG", city: "lagos" };

/* ---------------------------- communities --------------------------- */

/**
 * Cards for a list of communities. Viewer access is resolved in two batched
 * queries rather than one per card.
 */
export async function toCommunityCards(
  communities: ICommunity[],
  viewer: IUser | null,
): Promise<CommunityCardDTO[]> {
  if (!communities.length) return [];
  const ids = communities.map((c) => c._id);

  let memberships = new Map<string, IMembership>();
  let pending = new Set<string>();
  if (viewer) {
    const [ms, reqs] = await Promise.all([
      Membership.find({ userId: viewer._id, communityId: { $in: ids }, subcommunityId: null }).lean<IMembership[]>(),
      MembershipRequest.find({
        userId: viewer._id,
        communityId: { $in: ids },
        subcommunityId: null,
        status: "pending",
      })
        .select("communityId")
        .lean<{ communityId: Types.ObjectId }[]>(),
    ]);
    memberships = new Map(ms.map((m) => [sid(m.communityId), m]));
    pending = new Set(reqs.map((r) => sid(r.communityId)));
  }

  return communities.map((c) => {
    const access = communityAccessFrom(c, memberships.get(sid(c._id)) ?? null, pending.has(sid(c._id)), gateOf(viewer));
    return communityCard(c, access);
  });
}

export function communityCard(c: ICommunity, access: SpaceAccess): CommunityCardDTO {
  // site admins see every community without joining it
  const locked = c.privacy === "private" && !access.canView;
  return {
    id: sid(c._id),
    slug: c.slug,
    name: c.name,
    official: !!c.official,
    verified: !!c.verified || isKlique(c),
    screening: !!c.screening?.enabled && (c.screening.questions?.length ?? 0) > 0,
    description: locked ? "" : c.description,
    interest: c.interest,
    country: c.country ?? "NG",
    region: c.region ?? "",
    city: c.city ?? "",
    // reaching a whole continent: its id (country, region and city are then ""); worldwide: all four ""
    continent: c.continent ?? "",
    neighborhood: c.neighborhood,
    privacy: c.privacy,
    memberCount: locked ? null : c.memberCount,
    coverImage: locked ? null : c.coverImage,
    locked,
    // points minimums (never on Klique)
    minPointsJoin: c.official ? 0 : (c.minPointsJoin ?? 0),
    minPointsPost: c.official ? 0 : (c.minPointsPost ?? 0),
    adult: !!c.adult,
    explicit: !!c.explicit,
    audience: c.audience ?? "everyone",
    viewer: viewerAccess(access),
  };
}

/** how long a new community's owner sees the "get started" checklist */
const SETUP_DAYS = 14;

/**
 * The owner's first-steps checklist for a new community: a description (any), a first message or post,
 * five people besides them, and a first event. Only for the owner, only in the first two weeks.
 */
async function setupOf(c: ICommunity, access: SpaceAccess): Promise<CommunitySetupDTO | null> {
  if (access.role !== "owner" || c.official || Date.now() - +c.createdAt > SETUP_DAYS * 86_400_000) return null;
  // chat: any message of theirs in one of its rooms (by room, so the {channelId, authorId} index does the work)
  const rooms = await Channel.find({ communityId: c._id }).distinct("_id");
  const [chat, post, event] = await Promise.all([
    ChannelMessage.exists({ channelId: { $in: rooms }, authorId: c.ownerId, deletedAt: null }),
    FeedPost.exists({ communityId: c._id, authorId: c.ownerId }),
    Event.exists({ communityId: c._id }),
  ]);
  return { about: !!(c.description ?? "").trim(), welcome: !!(chat || post), invited: (c.memberCount ?? 0) >= 6, event: !!event, seen: c.goalsSeen ?? [] };
}

export async function toCommunityDetail(
  c: ICommunity,
  access: SpaceAccess,
  extra: { subcommunityCount: number | null; upcomingEventCount: number | null; inviteCode?: string },
): Promise<CommunityDTO> {
  const card = communityCard(c, access);
  const [owner, setup] = await Promise.all([card.locked ? null : loadBriefs([c.ownerId]).then((m) => m.get(sid(c.ownerId)) ?? null), setupOf(c, access)]);
  return {
    ...card,
    ...(setup ? { setup } : {}),
    createdAt: c.createdAt.toISOString(),
    ageGate: access.adultGate ?? null,
    groupPolicy: c.groupPolicy ?? "admins",
    canCreateGroup: canCreateGroup(access),
    feedPolicy: c.feedPolicy ?? "off",
    boardsOn: boardsOn(c),
    postTags: (c.postTags ?? []).map((g) => ({ id: sid(g._id), name: g.name, color: g.color })),
    kliquesOn: kliquesOn(c),
    chatOn: chatOn(c),
    eventsOn: eventsOn(c),
    // its Shop, while it's open (the community page's Shop button)
    shop: card.locked ? null : await shopBadge(c),
    // the Posts section: owners/admins when it's on, everyone who's a member when members may post
    canPostToFeed: (c.feedPolicy ?? "off") !== "off" && !access.banned && !access.postBan && (access.canManage || (c.feedPolicy === "members" && access.canPost && !access.pointsToPost)),
    // Klique: only site admins post its events (its owner here; the others from Admin → Events)
    canHostEvents: isKlique(c) ? access.role === "owner" : canHostInSpace(access),
    memberEvents: c.memberEvents !== false,
    ...(c.eventAutoPause ? { eventAutoPause: true } : {}),
    ...(access.eventBan ? { eventBan: access.eventBan } : {}),
    membersMassMention: !!c.membersMassMention,
    showOnline: !c.onlineHidden,
    canSubmitEvents: !isKlique(c) && !canHostInSpace(access) && access.isMember && !access.banned && c.memberEvents !== false,
    owner,
    subcommunityCount: card.locked ? null : extra.subcommunityCount,
    upcomingEventCount: card.locked ? null : extra.upcomingEventCount,
    ...(extra.inviteCode ? { inviteCode: extra.inviteCode } : {}),
  };
}

export function toSubcommunity(
  s: ISubcommunity,
  parent: ICommunity,
  access: SpaceAccess,
  opts: { redact?: boolean; preview?: boolean; paid?: boolean; owner?: boolean; pass?: SubcommunityDTO["pass"] } = {},
): SubcommunityDTO {
  // A parent moderator who is not a member sees only that the group exists (a paid group's preview shows what it is).
  const redact = !opts.preview && (opts.redact ?? (!access.canView && access.canModerate));
  return {
    id: sid(s._id),
    slug: s.slug,
    name: s.name,
    description: redact ? "" : s.description,
    visibility: s.visibility,
    memberCount: redact ? null : s.memberCount,
    // a group has no points rules of its own: its community's apply
    minPointsJoin: parent.official ? 0 : (parent.minPointsJoin ?? 0),
    minPointsPost: parent.official ? 0 : (parent.minPointsPost ?? 0),
    locked: redact || !!opts.preview,
    price: s.price ?? 0,
    billing: s.billing ?? "once",
    ...(opts.pass ? { pass: opts.pass } : {}),
    ...(opts.preview ? { preview: true } : {}),
    ...(opts.paid ? { paid: true } : {}),
    ...(opts.owner && (s.price ?? 0) > 0 ? { earnings: { hype: s.hypeEarned ?? 0, sales: s.sales ?? 0 } } : {}),
    ...(opts.owner ? { canPrice: true } : {}),
    createdAt: s.createdAt.toISOString(),
    parent: {
      id: sid(parent._id),
      slug: parent.slug,
      name: parent.name,
      country: parent.country ?? "NG",
      region: parent.region ?? "",
      city: parent.city,
      interest: parent.interest,
      privacy: parent.privacy,
    },
    viewer: viewerAccess(access),
    ...(redact ? { moderationOnly: true } : {}),
  };
}

export async function toPosts(posts: IPost[], opts: { canDelete: (p: IPost) => boolean }): Promise<PostDTO[]> {
  const authors = await loadBriefs(posts.map((p) => p.authorId));
  return posts.map((p) => ({
    id: sid(p._id),
    body: p.body,
    imageUrl: p.imageUrl,
    pinned: p.pinned,
    createdAt: p.createdAt.toISOString(),
    author: authors.get(sid(p.authorId)) ?? GHOST,
    canDelete: opts.canDelete(p),
  }));
}

/* ------------------------------- events ----------------------------- */


/** friends shown by name on an event (the rest are a count) */
const FRIENDS_SHOWN = 12;

/**
 * For each event: how many of your friends are going, and the first few of them. Only friends who show their RSVPs
 * ("Show my RSVPs" in Privacy) count, so turning that off keeps you out of everyone's "friends going".
 */
async function friendsGoingTo(eventIds: Types.ObjectId[], viewerId: Types.ObjectId): Promise<Map<string, { count: number; people: UserBrief[] }>> {
  const out = new Map<string, { count: number; people: UserBrief[] }>();
  if (!eventIds.length) return out;
  const links = await Friendship.find({ status: "accepted", $or: [{ requesterId: viewerId }, { recipientId: viewerId }] })
    .select("requesterId recipientId")
    .limit(2000)
    .lean<{ requesterId: Types.ObjectId; recipientId: Types.ObjectId }[]>();
  if (!links.length) return out;
  const friendIds = links.map((l) => (sid(l.requesterId) === sid(viewerId) ? l.recipientId : l.requesterId));
  const rows = await Rsvp.find({ eventId: { $in: eventIds }, userId: { $in: friendIds }, status: "going" }).select("eventId userId createdAt").sort({ createdAt: -1 }).lean<{ eventId: Types.ObjectId; userId: Types.ObjectId }[]>();
  if (!rows.length) return out;
  const hidden = new Set((await User.find({ _id: { $in: [...new Set(rows.map((r) => sid(r.userId)))] }, attendancePublic: false }).select("_id").lean<{ _id: Types.ObjectId }[]>()).map((u) => sid(u._id)));
  const byEvent = new Map<string, Types.ObjectId[]>();
  for (const r of rows) {
    if (hidden.has(sid(r.userId))) continue;
    const list = byEvent.get(sid(r.eventId)) ?? [];
    list.push(r.userId);
    byEvent.set(sid(r.eventId), list);
  }
  const shownIds = new Map([...byEvent.values()].flatMap((l) => l.slice(0, FRIENDS_SHOWN)).map((x) => [sid(x), x]));
  const briefs = await loadBriefs([...shownIds.values()]);
  for (const [eventId, ids] of byEvent) out.set(eventId, { count: ids.length, people: ids.slice(0, FRIENDS_SHOWN).flatMap((x) => briefs.get(sid(x)) ?? []) });
  return out;
}

export async function toEvents(events: IEvent[], viewer: IUser | null): Promise<EventDTO[]> {
  if (!events.length) return [];

  const hostIds = events.map((e) => e.hostId);
  const communityIds = events.map((e) => e.communityId).filter(Boolean) as Types.ObjectId[];
  const subIds = events.map((e) => e.subcommunityId).filter(Boolean) as Types.ObjectId[];
  const eventIds = events.map((e) => e._id);

  const [hosts, communities, subs, rsvps, saved, crewCounts, memberOf] = await Promise.all([
    loadBriefs(hostIds),
    communityIds.length
      ? Community.find({ _id: { $in: communityIds } })
          .select("slug name privacy official adult verified ownerId kliquesOff")
          .lean<Pick<ICommunity, "_id" | "slug" | "name" | "privacy" | "official" | "adult" | "verified" | "ownerId" | "kliquesOff">[]>()
      : [],
    subIds.length
      ? Subcommunity.find({ _id: { $in: subIds } })
          .select("slug name")
          .lean<Pick<ISubcommunity, "_id" | "slug" | "name">[]>()
      : [],
    viewer
      ? Rsvp.find({ userId: viewer._id, eventId: { $in: eventIds } }).lean<{ eventId: Types.ObjectId; status: "going" | "interested" }[]>()
      : [],
    viewer ? SavedEvent.find({ userId: viewer._id, eventId: { $in: eventIds } }).select("eventId").lean<{ eventId: Types.ObjectId }[]>() : [],
    Crew.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { eventId: { $in: eventIds } } }, { $group: { _id: "$eventId", n: { $sum: 1 } } }]),
    viewer && communityIds.length
      ? Membership.find({ userId: viewer._id, communityId: { $in: communityIds }, subcommunityId: null, status: "active" }).select("communityId role").lean<{ communityId: Types.ObjectId; role?: string }[]>()
      : [],
  ]);
  const memberSet = new Set(memberOf.map((m) => sid(m.communityId)));
  // the communities this viewer runs (owner or admin): they may delete its events (a role with "Manage events" is
  // worked out on the event's own page, getEvent)
  const runSet = new Set(memberOf.filter((m) => m.role === "owner" || m.role === "admin").map((m) => sid(m.communityId)));
  const crewMap = new Map(crewCounts.map((c) => [sid(c._id), c.n]));

  const communityMap = new Map(communities.map((c) => [sid(c._id), c]));
  const subMap = new Map(subs.map((s) => [sid(s._id), s]));
  const rsvpMap = new Map(rsvps.map((r) => [sid(r.eventId), r.status]));
  const savedSet = new Set(saved.map((s) => sid(s.eventId)));
  const now = Date.now();

  // chipping in (lib/money): what each has raised, the viewer's units, and whether it's all been paid out
  const chipIn = events.filter((e) => e.contribution).map((e) => e._id);
  const [raisedRows, mineRows] = chipIn.length
    ? await Promise.all([
        Payment.aggregate<{ _id: Types.ObjectId; raised: number; people: Types.ObjectId[]; unpaid: number }>([
          { $match: { eventId: { $in: chipIn }, status: "paid" } },
          { $lookup: { from: "payouts", localField: "payoutId", foreignField: "_id", as: "po" } },
          { $group: { _id: "$eventId", raised: { $sum: "$amount" }, people: { $addToSet: "$userId" }, unpaid: { $sum: { $cond: [{ $eq: [{ $arrayElemAt: ["$po.status", 0] }, "paid"] }, 0, 1] } } } },
        ]),
        viewer ? Payment.aggregate<{ _id: Types.ObjectId; q: number }>([{ $match: { eventId: { $in: chipIn }, status: "paid", userId: viewer._id } }, { $group: { _id: "$eventId", q: { $sum: "$quantity" } } }]) : Promise.resolve([]),
      ])
    : [[], []];
  const raisedMap = new Map(raisedRows.map((r) => [sid(r._id), r]));
  const mineMap = new Map(mineRows.map((r) => [sid(r._id), r.q]));
  const friendsGoing = viewer ? await friendsGoingTo(eventIds, viewer._id) : new Map<string, { count: number; people: UserBrief[] }>();
  // streamed on Klique: which are live right now (with who's on)
  const streamedIds = events.filter((e) => e.streamed).map((e) => e._id);
  const liveRows = streamedIds.length ? await LiveStream.find({ eventId: { $in: streamedIds }, status: "live" }).lean<ILiveStream[]>() : [];
  const liveHosts = liveRows.length ? await loadBriefs(liveRows.map((l) => l.hostId)) : new Map<string, UserBrief>();
  const liveMap = new Map(liveRows.map((l) => [sid(l.eventId!), l]));
  const liveViewers = new Map<string, number>();
  if (liveRows.length) {
    const { viewersOf } = await import("./services/live.service");
    await Promise.all(liveRows.map(async (l) => liveViewers.set(sid(l._id), await viewersOf(l._id))));
  }

  return events.map((e) => {
    const c = e.communityId ? communityMap.get(sid(e.communityId)) : undefined;
    const s = e.subcommunityId ? subMap.get(sid(e.subcommunityId)) : undefined;
    const isHost = !!viewer && sid(e.hostId) === sid(viewer._id);
    const end = eventEndMs(e);
    return {
      id: sid(e._id),
      ...(e.pinnedAt ? { pinned: true } : {}),
      title: e.title,
      description: e.description,
      interest: e.interest,
      country: e.country ?? "NG",
      region: e.region ?? "",
      city: e.city,
      neighborhood: e.neighborhood,
      online: !!e.online,
      ticketUrl: e.ticketUrl ?? null,
      ticketLabel: e.ticketLabel || null,
      onlineUrl: e.online ? (e.onlineUrl ?? null) : null,
      ...(e.streamed
        ? (() => {
            const l = liveMap.get(sid(e._id));
            return {
              streamed: true,
              live: l ? { id: sid(l._id), provider: l.provider, channel: l.channel, title: l.title, status: "live" as const, host: liveHosts.get(sid(l.hostId)) ?? GHOST, startedAt: l.startedAt?.toISOString() ?? null, eventId: sid(e._id), canEnd: !!viewer && sid(l.hostId) === sid(viewer._id), viewers: liveViewers.get(sid(l._id)) ?? 0 } : null,
              ...(isHost && !e.cancelled && end >= now ? { canStream: true } : {}),
            };
          })()
        : {}),
      venue: e.venue,
      startsAt: e.startsAt.toISOString(),
      timeZone: e.timeZone || DEFAULT_ZONE,
      endsAt: e.endsAt ? e.endsAt.toISOString() : null,
      priceNaira: e.priceNaira ?? null,
      currency: e.currency ?? "NGN",
      capacity: e.capacity,
      coverImage: e.coverImage,
      host: hosts.get(sid(e.hostId)) ?? GHOST,
      // an event found elsewhere: who runs it, and its own page ("More info / tickets")
      organizer: e.organizerName || e.sourceUrl ? { name: e.organizerName ?? "", url: e.sourceUrl ?? null } : null,
      community: c ? { slug: c.slug, name: c.name, privacy: c.privacy, official: isKlique(c), adult: !!c.adult, verified: !!c.verified || isKlique(c) } : null,
      subcommunity: s ? { slug: s.slug, name: s.name } : null,
      // its community has kliques off (policies/features): no "go together" kliques for it
      kliquesOn: c ? kliquesOn(c) : true,
      audience: e.audience,
      goingCount: e.goingCount,
      // your friends going (only those who show their RSVPs): faces and a count on cards and the page
      ...(friendsGoing.get(sid(e._id)) ? { friendsGoing: friendsGoing.get(sid(e._id)) } : {}),
      interestedCount: e.interestedCount,
      crewCount: crewMap.get(sid(e._id)) ?? 0,
      isPast: end < now,
      isFull: e.capacity !== null && e.goingCount >= e.capacity,
      review: e.review ? { status: e.review, reason: e.reviewReason ?? "" } : null,
      contribution: e.contribution
        ? (() => {
            const r = raisedMap.get(sid(e._id));
            return { label: e.contribution.label, unitPrice: e.contribution.unitPrice, maxQuantity: e.contribution.maxQuantity, raised: r?.raised ?? 0, contributors: r?.people.length ?? 0, mine: mineMap.get(sid(e._id)) ?? 0, withdrawn: !!r && r.unpaid === 0 };
          })()
        : null,
      viewer: {
        rsvp: rsvpMap.get(sid(e._id)) ?? null,
        saved: savedSet.has(sid(e._id)),
        isHost,
        canEdit: isHost,
        ...(isHost || (viewer && isSiteAdmin(viewer)) || (c && !e.subcommunityId && runSet.has(sid(c._id))) ? { canDelete: true } : {}),
        ...(c && viewer && (String(c.ownerId) === sid(viewer._id) || isSiteAdmin(viewer)) ? { canPin: true } : {}),
        // a community's event (not Klique's): going or saving it means joining the community first
        mustJoin: !isHost && !!c && !isKlique(c) && !memberSet.has(sid(c._id)),
      },
    };
  });
}
