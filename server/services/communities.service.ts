import { reviewCounts } from "./review.service";
import { mainCauseOf } from "./causes.service";
import { canGoLive, liveOf } from "./live.service";
import { searchFilter } from "./search-terms";
import { audienceRefusal } from "@/lib/constants";
import { countriesOf, getCityEntry, getCountry, inPlaceFilter, parseScope, placeForReach, reachError, reachFilter, reachOf, type Reach, type ReachPlace, type Scope } from "@/lib/places";
import { forgetAdultCommunities, isAdult } from "../policies/adult";
import { deleteUploads } from "./media.service";
import { sameFile } from "@/lib/focal";
import { assertVerified } from "./account.service";
import { Types, type QueryFilter } from "mongoose";
import { remember } from "../cache";
import type { z } from "zod";
import type { CommunityCardDTO, CommunityDTO, Paginated } from "@/lib/types";
import { ApiError, forbidden, notFound, unauthorized } from "../http/errors";
import { rateLimitShared } from "../http/rate-limit";
import { Community, type ICommunity } from "../models/Community";
import { Event } from "../models/Event";
import { Crew } from "../models/Crew";
import { FeedPost } from "../models/FeedPost";
import { ShopItem } from "../models/ShopItem";
import { eventsOn, kliquesOn } from "../policies/features";
import { Membership } from "../models/Membership";
import { Subcommunity, type ISubcommunity } from "../models/Subcommunity";
import { User, type IUser } from "../models/User";
import { spaceAccess } from "../policies/access";
import { ensureDefaultChannels } from "./channels.service";
import { Channel, ChannelCategory } from "../models/Channel";
import { emitCommunity, emitRooms } from "./realtime";
import { ONLINE_WINDOW_MS, toCommunityCards, toCommunityDetail } from "../serializers";
import type { communityCreateSchema, communityListQuery, communityUpdateSchema } from "../validators/schemas";
import { PAGE_SIZE, purgeSpaceData, recountMembers, sid, uniqueCommunitySlug } from "./helpers";
import { resolveSpace } from "./spaces.service";
import { countVisibleSubs } from "./subcommunities.service";
import { listedFilter, standingOf } from "../policies/standing";
import { isSiteAdmin } from "../policies/hosting";
import { assertCanCreateCommunity } from "./space-limits";

type ListQuery = z.infer<typeof communityListQuery>;

/**
 * Paid owners' communities count as this many members ahead, so only a much bigger community stays above: Pro twice
 * Lite's (Dec 2026), in Discover and in search (where the best name match still comes first).
 */
const COMMUNITY_BOOST = { lite: 500, pro: 1000 };
/** And verified ones (checked by hand by the Klique team) this many: they rank above what's only paid for. */
const VERIFIED_BOOST = 2000;

/** Everyone on Lite, and everyone on Pro, now (checked at most every 5 minutes). */
const paidOwnerIds = async (plan: "lite" | "pro") =>
  (await remember("paid-owners", plan, 300, async () => (await User.find({ plan, planUntil: { $gt: new Date() } }).select("_id").limit(50_000).lean<{ _id: Types.ObjectId }[]>()).map((u) => String(u._id)))).map((id: string) => new Types.ObjectId(id));

/** Adds `rank`, for browsing and search: members, plus a lift for verified communities and for Lite and Pro owners'. */
/** how much a community's own place lifts it for someone looking from there (its city > state > country > continent) */
const PLACE_BOOST = { city: 8000, region: 6000, country: 4000, continent: 1000 };

/**
 * A community's place never hides it from anyone: it ranks higher for people in or looking at that place. The
 * closest match counts (same city, else same state, else same country, else same continent).
 */
function placeBoost(near: Scope | null | undefined): Record<string, unknown> | 0 {
  if (!near || near.level === "world") return 0;
  const branches: { case: Record<string, unknown>; then: number }[] = [];
  if (near.level === "continent") {
    branches.push({ case: { $in: ["$country", countriesOf(near.continent).map((c) => c.code)] }, then: PLACE_BOOST.continent });
  } else {
    const region = near.level === "region" ? near.region : near.level === "city" ? (getCityEntry(near.country, near.city)?.region ?? "") : "";
    if (near.level === "city") branches.push({ case: { $and: [{ $eq: ["$country", near.country] }, { $eq: ["$city", near.city] }] }, then: PLACE_BOOST.city });
    if (region) branches.push({ case: { $and: [{ $eq: ["$country", near.country] }, { $eq: ["$region", region] }] }, then: PLACE_BOOST.region });
    branches.push({ case: { $eq: ["$country", near.country] }, then: PLACE_BOOST.country });
    const continent = getCountry(near.country)?.continent;
    if (continent) branches.push({ case: { $in: ["$country", countriesOf(continent).map((c) => c.code)] }, then: PLACE_BOOST.continent });
    // reaching the whole continent counts as being on it
    if (continent) branches.push({ case: { $eq: ["$continent", continent] }, then: PLACE_BOOST.continent });
  }
  return { $switch: { branches, default: 0 } };
}

/** Popular first: members, a paid owner, verified; `near` lifts the communities based there (it never filters). */
export async function communityRankStage(near?: Scope | null) {
  const [lite, pro] = await Promise.all([paidOwnerIds("lite"), paidOwnerIds("pro")]);
  return {
    $addFields: {
      rank: {
        $add: ["$memberCount", { $cond: [{ $in: ["$ownerId", pro] }, COMMUNITY_BOOST.pro, { $cond: [{ $in: ["$ownerId", lite] }, COMMUNITY_BOOST.lite, 0] }] }, { $cond: [{ $or: [{ $eq: ["$verified", true] }, { $eq: ["$official", true] }] }, VERIFIED_BOOST, 0] }, placeBoost(near)],
      },
    },
  };
}

export async function listCommunities(viewer: IUser | null, q: ListQuery): Promise<Paginated<CommunityCardDTO>> {
  let filter: QueryFilter<ICommunity>;
  // what this person may be shown at all: kept apart so the search and filters below can never replace it
  let allowed: QueryFilter<ICommunity> = {};

  if (q.scope === "joined") {
    if (!viewer) throw unauthorized();
    const ms = await Membership.find({ userId: viewer._id, status: "active", subcommunityId: null })
      .select("communityId")
      .lean<{ communityId: Types.ObjectId }[]>();
    filter = { _id: { $in: ms.map((m) => m.communityId) } };
  } else {
    // Public discovery NEVER includes private communities, whoever is asking.
    // The one exception: a women-only or men-only community shows to the people it's for, or nobody could find it.
    // They only see its locked card, and an 18+ one stays out.
    filter = {};
    const mine = viewer?.gender === "woman" ? "women" : viewer?.gender === "man" ? "men" : null;
    allowed = mine ? { $or: [{ privacy: "public" }, { privacy: "private", audience: mine, adult: { $ne: true } }] } : { privacy: "public" };
  }

  const where = parseScope(q.where);
  // a place picked in the filter (`only`): just communities based there (Dec 2026: picking Lagos still showed every
  // community). Where you live, not picked: it lifts those up the popular list, and the rest still show; newest first
  // and your own keep to it (communities reaching wider count there: a Nigeria-wide one is in Lagos)
  const popular = !(q.sort === "new" || q.scope === "joined");
  if (where && q.only) Object.assign(filter, inPlaceFilter(where));
  else if (where && !popular) Object.assign(filter, reachFilter(where));
  if (q.interest) filter.interest = q.interest;
  if (q.q) {
    Object.assign(filter, searchFilter(q.q, ["name", "description", "neighborhood", "city", "interest"]));
  }
  // added alongside, never in place of, the place's own $or (Newest with a place and Verified kept only Verified)
  if (q.verified) filter.$and = [...((filter.$and as QueryFilter<ICommunity>[] | undefined) ?? []), { $or: [{ verified: true }, { official: true }] }];

  const rows = q.sort === "new" || q.scope === "joined"
    ? await Community.find({ $and: [allowed, filter, ...(q.scope === "joined" ? [] : [listedFilter()])] })
        .sort(q.sort === "new" ? { createdAt: -1 } : { memberCount: -1, createdAt: -1 })
        .skip((q.page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE + 1)
        .lean<ICommunity[]>()
    : await Community.aggregate<ICommunity>([
        // restricted and suspended communities stay out of what people browse (their members still have them)
        { $match: { $and: [allowed, filter, listedFilter()] } },
        await communityRankStage(where),
        { $sort: { rank: -1, createdAt: -1 } },
        { $skip: (q.page - 1) * PAGE_SIZE },
        { $limit: PAGE_SIZE + 1 },
      ]);

  return {
    items: await toCommunityCards(rows.slice(0, PAGE_SIZE), viewer),
    page: q.page,
    hasMore: rows.length > PAGE_SIZE,
  };
}

export async function getCommunity(viewer: IUser | null, slug: string): Promise<CommunityDTO> {
  const space = await resolveSpace(slug);
  const access = await spaceAccess(space, viewer);
  // an 18+ community: under-18s never learn it exists; anyone else not cleared yet gets a page that asks (ageGate)
  if (access.adultGate === "under_18") throw notFound("We couldn't find that community.");

  // the counts and your own "Suppress @everyone and @here" side by side (none depends on another)
  const [subcommunityCount, upcomingEventCount, membership, review, causes, live, goLive] = await Promise.all([
    access.canView ? countVisibleSubs(viewer, space.community) : null,
    access.canView
      ? Event.countDocuments({
          communityId: space.community._id,
          subcommunityId: null,
          cancelled: false,
          review: null,
          startsAt: { $gte: new Date() },
        })
      : null,
    viewer && access.isMember ? Membership.findOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null }).select("suppressEveryone liveMuted seen createdAt").lean<{ suppressEveryone?: boolean; liveMuted?: boolean; seen?: { shop?: Date; events?: Date; kliques?: Date }; createdAt?: Date }>() : null,
    // what's waiting for this viewer to approve (only people who approve things here)
    reviewCounts(viewer, space.community, access),
    // the cause shown under its name (the main one), for people who can see inside
    access.canView ? mainCauseOf(space.community, access.canManage || (!!viewer && isSiteAdmin(viewer))) : null,
    // its live stream now, and whether this viewer may start one
    liveOf(viewer, space.community, access),
    canGoLive(viewer, space.community, access),
  ]);
  // the details, what's new for you and how many are online, all at once (each is a trip to the database)
  const showOnline = access.canView && !space.community.onlineHidden && space.community.memberCount > 0;
  const [dto, news, onlineCount] = await Promise.all([
    toCommunityDetail(space.community, access, { subcommunityCount, upcomingEventCount }),
    viewer && access.isMember && membership ? newsFor(space.community, membership, viewer._id) : Promise.resolve(undefined),
    // how many are online now (unless the owner hid it): the invite card, like Discord's, and a chat room's header.
    // Who's online on Klique is kept for a minute (shared by every invite card), then how many of them are in this one
    showOnline
      ? remember("online-users", "all", 60, async () => (await User.find({ lastSeenAt: { $gte: new Date(Date.now() - ONLINE_WINDOW_MS) }, presence: { $ne: "invisible" } }).select("_id").limit(5000).lean<{ _id: Types.ObjectId }[]>()).map((u) => String(u._id))).then((online: string[]) =>
          online.length ? Membership.countDocuments({ communityId: space.community._id, subcommunityId: null, status: "active", userId: { $in: online.map((id) => new Types.ObjectId(id)) } }) : 0,
        )
      : Promise.resolve(undefined),
  ]);
  if (viewer && access.isMember) {
    dto.suppressEveryone = !!membership?.suppressEveryone;
    dto.liveNotify = !membership?.liveMuted;
    if (news !== undefined) dto.news = news;
  }
  if (review) dto.review = review;
  if (causes) Object.assign(dto, causes);
  dto.live = live;
  if (goLive) dto.canGoLive = true;
  if (onlineCount !== undefined) dto.onlineCount = onlineCount;
  // in trouble with Klique: a suspension shows to everyone, a restriction only to the people who run it
  const standing = standingOf(space.community);
  // "Leavers need an invite" (Dec 2026): its setting for the people who run it; someone who left since it went on asks
  if (space.community.leaversNeedInvite && access.canView) dto.leaversNeedInvite = true;
  if (viewer && !access.isMember && space.community.leaversNeedInvite && space.community.leaversSince) {
    const { SpaceLeave } = await import("../models/SpaceLeave");
    if (await SpaceLeave.exists({ communityId: space.community._id, subcommunityId: null, userId: viewer._id, leftAt: { $gte: space.community.leaversSince } })) dto.leftBefore = true;
  }
  if (standing && (standing.state === "suspended" || access.canManage)) {
    // its owner's appeal still waiting (Dec 2026): the Appeal button says so instead
    const appealed = access.role === "owner" ? !!(await (await import("../models/Appeal")).Appeal.exists({ communityId: space.community._id, kind: "standing", status: "open" })) : false;
    dto.standing = { state: standing.state, until: standing.until ? new Date(standing.until).toISOString() : null, reason: standing.reason, ...(appealed ? { appealed: true } : {}) };
  }
  return dto;
}

/** Your "Suppress @everyone and @here" in this community: those stop pinging you here (your @mentions still do). */
export async function setSuppressEveryone(viewer: IUser, slug: string, on: boolean) {
  const space = await resolveSpace(slug);
  const r = await Membership.updateOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null, status: "active" }, { $set: { suppressEveryone: on } });
  if (!r.matchedCount) throw notFound("Join first.");
  return { suppressEveryone: on };
}

/**
 * Something new in its Shop, Events or Kliques since this member last opened them (Dec 2026): a dot, no number.
 * Never opened: since they joined. Your own additions don't count, nor products buyers can't see (hidden).
 */
async function newsFor(c: ICommunity, m: { seen?: { shop?: Date; events?: Date; kliques?: Date; posts?: Date }; createdAt?: Date }, me: Types.ObjectId): Promise<NonNullable<CommunityDTO["news"]>> {
  const since = (k: "shop" | "events" | "kliques" | "posts") => m.seen?.[k] ?? m.createdAt ?? new Date(0);
  const [shop, events, kliques, posts] = await Promise.all([
    c.shop?.on ? ShopItem.exists({ communityId: c._id, removedAt: null, hidden: false, storageHidden: { $ne: true }, createdAt: { $gt: since("shop") }, createdBy: { $ne: me } }) : null,
    eventsOn(c) ? Event.exists({ communityId: c._id, review: null, cancelled: false, createdAt: { $gt: since("events") }, hostId: { $ne: me } }) : null,
    kliquesOn(c) ? Crew.exists({ communityId: c._id, createdAt: { $gt: since("kliques") }, hostId: { $ne: me } }) : null,
    // Posts too (Dec 2026): a new one from someone else since you last opened them
    c.feedPolicy !== "off" ? FeedPost.exists({ communityId: c._id, createdAt: { $gt: since("posts") }, authorId: { $ne: me }, hiddenAt: null }) : null,
  ]);
  return { ...(shop ? { shop: true } : {}), ...(events ? { events: true } : {}), ...(kliques ? { kliques: true } : {}), ...(posts ? { posts: true } : {}) };
}

/** You opened its Shop, Events or Kliques: their dot goes. */
export async function markSeen(viewer: IUser, slug: string, part: "shop" | "events" | "kliques" | "posts") {
  const space = await resolveSpace(slug);
  await Membership.updateOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null, status: "active" }, { $set: { [`seen.${part}`]: new Date() } });
  return { seen: part };
}

/** Your "Live streams" notifications in this community ("… is live in …"): on unless you turn them off. */
export async function setLiveNotify(viewer: IUser, slug: string, on: boolean) {
  const space = await resolveSpace(slug);
  const r = await Membership.updateOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null, status: "active" }, { $set: { liveMuted: !on } });
  if (!r.matchedCount) throw notFound("Join first.");
  return { liveNotify: on };
}

/** Your own mute for a whole community: its chat stops notifying you, and its unread dot goes. */
/** Your own mute for one of its groups (Dec 2026): no notifications from its rooms, and they don't count as new. */
export async function setGroupMuted(viewer: IUser, slug: string, subSlug: string, muted: boolean) {
  const space = await resolveSpace(slug, subSlug);
  if (!space.sub) throw notFound("We couldn't find that group.");
  const r = await Membership.updateOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: space.sub._id, status: "active" }, { $set: { muted } });
  if (!r.matchedCount) throw notFound("Join the group first.");
  return { muted };
}

export async function setCommunityMuted(viewer: IUser, slug: string, muted: boolean) {
  const space = await resolveSpace(slug);
  const r = await Membership.updateOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null, status: "active" }, { $set: { muted } });
  if (!r.matchedCount) throw notFound("Join first.");
  return { muted };
}

/**
 * The 18+ and explicit flags (policies/adult): 18+ only on a private community, explicit only on an 18+ one, and
 * only set by someone who could enter it themselves (so they're never locked out of their own community).
 */
async function assertAdultFlags(viewer: IUser, next: { privacy: string; adult: boolean; explicit: boolean }) {
  if (next.explicit && !next.adult) throw new ApiError(422, "Only an 18+ community can allow explicit content.", { errors: { explicit: "Make it 18+ first" } });
  if (next.adult && next.privacy !== "private") throw new ApiError(422, "Only a private community can be 18+.", { errors: { adult: "Make it private first" } });
  if (!next.adult) return;
  if (!viewer.dob) throw new ApiError(422, "Add your date of birth in Settings first: only people 18 and over can run an 18+ community.", { errors: { adult: "Add your date of birth first" } });
  if (!isAdult(viewer)) throw forbidden("Only people 18 and over can run an 18+ community.");
  if (next.explicit && !viewer.explicitOptInAt) throw new ApiError(422, "Turn on Show explicit content in Settings first.", { errors: { explicit: "Turn on Show explicit content first" } });
  // marking it 18+ is their own "I'm 18 or older"
  if (!viewer.adultConfirmedAt) await User.updateOne({ _id: viewer._id }, { $set: { adultConfirmedAt: new Date() } });
}

export async function createCommunity(viewer: IUser, input: z.infer<typeof communityCreateSchema>): Promise<CommunityDTO> {
  assertVerified(viewer);
  // a city, a state, a country, a continent or the world (lib/places reach): only what that reach uses is kept
  const place = placeForReach(input.reach ?? reachOf(input), input);
  assertReach(place, input.reach);
  await assertAdultFlags(viewer, { privacy: input.privacy, adult: input.adult, explicit: input.explicit });
  if (input.audience !== "everyone") {
    if (input.privacy !== "private") throw new ApiError(422, "Women-only and men-only communities have to be private.", { code: "audience_private" });
    const refusal = audienceRefusal(input.audience, viewer.gender);
    if (refusal) throw forbidden(`Only ${input.audience} can start this kind of community. If that's you, set your gender in your profile settings first.`);
  }
  await assertCanCreateCommunity(viewer);
  // Chat always, and at least one of Events, Posts and Kliques (Dec 2026, Jonah: two tabs at least)
  if (input.eventsOn === false && input.kliquesOn === false && (input.feedPolicy ?? "off") === "off") throw new ApiError(422, "Keep at least one of Events, Posts and Kliques on, as well as Chat.", { code: "features_none" });
  await rateLimitShared(`community-create:${sid(viewer._id)}`, 5, 24 * 60 * 60 * 1000);
  const slug = await uniqueCommunitySlug(input.name);
  const doc = await Community.create({
    // agreed to the community rules and terms in the setup (like a shop's Seller Terms)
    ...(input.agreeTerms ? { termsAt: new Date(), termsBy: viewer._id } : {}),
    slug,
    name: input.name,
    description: input.description,
    interest: input.interest,
    ...place,
    neighborhood: place.city ? input.neighborhood : "",
    privacy: input.privacy,
    groupPolicy: input.groupPolicy,
    feedPolicy: input.feedPolicy,
    // what's in it (only what's switched off is stored)
    ...(input.eventsOn === false ? { eventsOff: true } : {}),
    ...(input.kliquesOn === false ? { kliquesOff: true } : {}),
    coverImage: input.coverImage || null,
    adult: input.adult,
    explicit: input.adult && input.explicit,
    audience: input.audience,
    ownerId: viewer._id,
  });
  if (input.adult) forgetAdultCommunities();
  await Membership.create({ userId: viewer._id, communityId: doc._id, subcommunityId: null, role: "owner" });
  await recountMembers(doc._id, null);
  await ensureDefaultChannels(doc._id, viewer._id);
  return getCommunity(viewer, slug);
}

export async function updateCommunity(viewer: IUser, slug: string, patch: z.infer<typeof communityUpdateSchema>): Promise<CommunityDTO> {
  const space = await resolveSpace(slug);
  const access = await spaceAccess(space, viewer);
  if (!access.canManage) throw forbidden("Only owners and admins can edit this community.");
  if (patch.privacy && patch.privacy !== space.community.privacy && access.role !== "owner") {
    throw forbidden("Only the owner can change whether a community is public or private.");
  }
  if (patch.privacy === "public" && space.community.audience && space.community.audience !== "everyone") {
    throw new ApiError(422, "A women-only or men-only community has to stay private.", { code: "audience_private" });
  }

  const set: Partial<ICommunity> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.interest !== undefined) set.interest = patch.interest as ICommunity["interest"];
  // the place is sent whole (country, region, city, continent): its reach is read from which are set
  if (patch.country !== undefined || patch.region !== undefined || patch.city !== undefined || patch.continent !== undefined) {
    const place = placeForReach(patch.reach ?? reachOf(patch), patch);
    assertReach(place, patch.reach);
    Object.assign(set, place);
    if (!place.city) set.neighborhood = "";
  }
  if (patch.neighborhood !== undefined && set.neighborhood === undefined) set.neighborhood = patch.neighborhood;
  if (patch.coverImage) set.coverImage = patch.coverImage;
  // a cover can be replaced, not taken away (older communities that never had one can still save)
  else if (patch.coverImage !== undefined && space.community.coverImage) throw new ApiError(422, "A community needs a cover image. Upload a new one to replace it.", { errors: { coverImage: "Upload a new one to replace it" } });
  if (patch.privacy !== undefined) set.privacy = patch.privacy;
  // "Leavers need an invite" (Dec 2026): only people who leave after it's turned on (nobody who left before is locked out)
  if (patch.leaversNeedInvite !== undefined && patch.leaversNeedInvite !== !!space.community.leaversNeedInvite) {
    set.leaversNeedInvite = patch.leaversNeedInvite;
    set.leaversSince = patch.leaversNeedInvite ? new Date() : null;
  }
  if (patch.groupPolicy !== undefined) set.groupPolicy = patch.groupPolicy;
  if (patch.feedPolicy !== undefined) set.feedPolicy = patch.feedPolicy;
  if (patch.boardsOn !== undefined) set.boardsOff = !patch.boardsOn;
  // the tags list, whole: a tag sent back with its id keeps it (and its posts keep it); new ones get one
  if (patch.postTags !== undefined) {
    const had = new Set((space.community.postTags ?? []).map((g) => sid(g._id)));
    set.postTags = patch.postTags.map((g) => ({ _id: g.id && had.has(g.id) ? new Types.ObjectId(g.id) : new Types.ObjectId(), name: g.name, color: g.color }));
  }
  if (patch.kliquesOn !== undefined) set.kliquesOff = !patch.kliquesOn;
  // Chat can't be turned off (Dec 2026, Jonah); one saved off before comes back on
  if (patch.chatOn === false) throw new ApiError(422, "Chat is always on in a community.", { code: "chat_always" });
  if (patch.chatOn === true) set.chatOff = false;
  if (patch.eventsOn !== undefined) set.eventsOff = !patch.eventsOn;
  // Chat, and at least one of Events, Posts and Kliques: two tabs at least
  if (patch.eventsOn !== undefined || patch.kliquesOn !== undefined || patch.feedPolicy !== undefined) {
    const next = { ...space.community, ...set };
    if (!eventsOn(next) && !kliquesOn(next) && (next.feedPolicy ?? "off") === "off") throw new ApiError(422, "Keep at least one of Events, Posts and Kliques on, as well as Chat.", { code: "features_none" });
  }
  if (patch.memberEvents !== undefined) set.memberEvents = patch.memberEvents;
  if (patch.eventAutoPause !== undefined) set.eventAutoPause = patch.eventAutoPause;
  if (patch.membersMassMention !== undefined) set.membersMassMention = patch.membersMassMention;
  // the member count: owners and admins with settings rights
  if (patch.showMemberCount !== undefined) set.memberCountHidden = !patch.showMemberCount;
  if (patch.showOnline !== undefined) {
    if (access.role !== "owner") throw forbidden("Only the owner can change whether the member list shows who's online.");
    set.onlineHidden = !patch.showOnline;
  }
  // 18+ and explicit: checked against what the community will be after this change
  if (patch.adult !== undefined || patch.explicit !== undefined || patch.privacy !== undefined) {
    const next = { privacy: patch.privacy ?? space.community.privacy, adult: patch.adult ?? !!space.community.adult, explicit: patch.explicit ?? !!space.community.explicit };
    if (!next.adult) next.explicit = false;
    if (next.adult !== !!space.community.adult || next.explicit !== !!space.community.explicit || next.privacy !== space.community.privacy) {
      if (access.role !== "owner" && (next.adult !== !!space.community.adult || next.explicit !== !!space.community.explicit)) throw forbidden("Only the owner can change whether this community is 18+.");
      await assertAdultFlags(viewer, next);
      set.adult = next.adult;
      set.explicit = next.explicit;
      forgetAdultCommunities();
    }
  }
  // the Klique community never asks for points
  if (!space.community.official) {
    if (patch.minPointsJoin !== undefined) set.minPointsJoin = patch.minPointsJoin;
    if (patch.minPointsPost !== undefined) set.minPointsPost = patch.minPointsPost;
  }

  // the Boards section among the channel list's sections (the loose channels, then each category)
  if (patch.moveBoards) set.boardsAt = await movedBoardsAt(space.community, patch.moveBoards);

  // the main chat room: a text or announcement channel of the community itself (not a group's, not a thread)
  if (patch.mainChannel !== undefined) {
    if (patch.mainChannel === null) set.mainChannelId = null;
    else {
      const ch = await Channel.findOne({ communityId: space.community._id, subcommunityId: null, slug: patch.mainChannel, threadOf: null, type: { $in: ["text", "announcement"] } }).select("_id").lean<{ _id: Types.ObjectId }>();
      if (!ch) throw new ApiError(422, "Pick one of this community's chat rooms.");
      set.mainChannelId = ch._id;
    }
  }

  await Community.updateOne({ _id: space.community._id }, set);
  // members with it open see the change at once (its name, picture, tabs…), without reloading
  emitCommunity(space.community._id, space.community.slug);
  if (set.boardsAt !== undefined || set.mainChannelId !== undefined) emitRooms(space.community._id); // open channel lists follow
  if (set.coverImage !== undefined && space.community.coverImage && !sameFile(space.community.coverImage, set.coverImage)) deleteUploads([space.community.coverImage]);

  // now public: anyone waiting on a join request can simply join; their request goes, and they're told (it stayed on
  // "Asked" with no way in otherwise)
  if (patch.privacy === "public" && space.community.privacy !== "public") {
    const { MembershipRequest } = await import("../models/MembershipRequest");
    const waiting = await MembershipRequest.find({ communityId: space.community._id, subcommunityId: null, status: "pending" }).select("userId").lean<{ userId: Types.ObjectId }[]>();
    if (waiting.length) {
      await MembershipRequest.deleteMany({ communityId: space.community._id, subcommunityId: null, status: "pending" });
      const { notify } = await import("./push.service");
      notify(waiting.map((w) => w.userId), { title: `${space.community.name} is open now`, body: "You asked to join: it's public now, so you can join straight away.", data: { href: `/communities/${space.community.slug}` } }, { category: "community", ref: `community:${sid(space.community._id)}` });
    }
  }
  // Events hosted directly in this community inherit its privacy — keep them in sync.
  if (patch.privacy && patch.privacy !== space.community.privacy) {
    await Event.updateMany(
      { communityId: space.community._id, subcommunityId: null },
      { audience: patch.privacy === "public" ? "public" : "community" },
    );
  }
  return getCommunity(viewer, slug);
}

/**
 * The Boards section moved one step (or to an end). Its slots are "above section n" for each section of the channel
 * list: the loose channels count as the first section only when the community has any, so no step does nothing.
 */
async function movedBoardsAt(c: ICommunity, move: "top" | "up" | "down" | "bottom"): Promise<number> {
  const [categories, loose] = await Promise.all([
    ChannelCategory.countDocuments({ communityId: c._id }),
    Channel.exists({ communityId: c._id, subcommunityId: null, categoryId: null, topicId: null, parentChannelId: null }),
  ]);
  // the places it can be: before the loose channels (0, only when there are some), then before each category, then last
  const slots = [...(loose ? [0] : []), ...Array.from({ length: categories + 1 }, (_, i) => i + 1)];
  const now = Math.min(Math.max(c.boardsAt ?? 0, 0), categories + 1);
  let at = slots.findIndex((s) => s >= now);
  if (at < 0) at = slots.length - 1;
  const next = move === "top" ? 0 : move === "bottom" ? slots.length - 1 : move === "up" ? Math.max(0, at - 1) : Math.min(slots.length - 1, at + 1);
  return slots[next];
}

/** A community's place must make sense for its reach (a real country, its state, a continent…). */
function assertReach(p: ReachPlace, picked?: Reach) {
  // picked "A state" (or a city) but didn't say which
  if (picked && reachOf(p) !== picked) {
    const field = picked === "city" ? "city" : picked === "region" ? "region" : picked === "continent" ? "continent" : "country";
    const message = picked === "city" ? "Enter a city or town." : picked === "region" ? "Pick a state." : picked === "continent" ? "Pick a continent." : "Pick a country.";
    throw new ApiError(422, message, { errors: { [field]: message } });
  }
  const err = reachError(p);
  if (err) throw new ApiError(422, err.message, { errors: { [err.field]: err.message } });
}

export async function deleteCommunity(viewer: IUser, slug: string) {
  const space = await resolveSpace(slug);
  const access = await spaceAccess(space, viewer);
  if (access.role !== "owner") throw forbidden("Only the owner can delete a community.");
  if (space.community.official) throw forbidden("Official Klique communities can't be deleted: Klique's own events live there.");
  // money it's still owed is paid out first (Dec 2026: deleting stranded the balance with no way to ask for it)
  const { communityOwed } = await import("./money.service");
  // its money held by Klique (an open complaint): not until that's settled
  if (space.community.moneyHold) throw new ApiError(409, "Klique is holding this community's money while a complaint is settled, so it can't be deleted yet.", { code: "money_held" });
  const owed = await communityOwed(space.community._id);
  if (owed.available > 0 || owed.requested > 0) {
    const n = (v: number) => `₦${Math.round(v).toLocaleString("en-NG")}`;
    throw new ApiError(409, owed.requested > 0 && owed.available <= 0
      ? `A payout of ${n(owed.requested)} is on its way to you. You can delete the community once it's paid.`
      : `${space.community.name} is still owed ${n(owed.available + owed.requested)}${owed.requested > 0 ? ` (${n(owed.requested)} of it already asked for)` : ""}. Ask for a payout in Money and wait until it's paid, then you can delete it.`, { code: "money_owed" });
  }
  // its ads (and its events' ads) stop, their advertisers told: the owner's doing, so no refund (Dec 2026)
  await (await import("./ad-campaigns.service")).stopAdsFor({ communityId: space.community._id }, "owner", `${space.community.name} was deleted by its owner.`).catch(() => 0);
  await purgeCommunity(space.community);
  return { deleted: true };
}

/** Delete a community with its groups and everything in them (no permission check: callers do that). */
export async function purgeCommunity(community: Pick<ICommunity, "_id" | "coverImage">) {
  // people going to its events still to come hear they're off (Dec 2026: they just vanished from their plans)
  await tellGoingItsOff(community._id).catch((e) => console.warn("[community delete] events:", (e as Error).message));
  // its own kliques (not tied to an event) go too, and the people in them hear so (they were left behind before)
  await (await import("./crews.service")).callOffCommunityKliques(community._id).catch((e) => console.warn("[community delete] kliques:", (e as Error).message));
  const subs = await Subcommunity.find({ communityId: community._id }).select("_id").lean<Pick<ISubcommunity, "_id">[]>();
  await purgeSpaceData(community._id, null);
  for (const s of subs) await purgeSpaceData(community._id, s._id);
  await Subcommunity.deleteMany({ communityId: community._id });
  // its shop (Dec 2026): things nobody bought go, with their files; things people bought stay theirs (kept as removed,
  // files and all, still in My purchases); its reports, numbers and reviews go
  await (await import("./shop.service")).purgeShop(community._id);
  // who paid for its paid groups: nothing left to come back to
  await (await import("../models/Subcommunity")).GroupPass.deleteMany({ communityId: community._id });
  await Community.deleteOne({ _id: community._id });
  deleteUploads([community.coverImage]);
}

/** Before a community goes: everyone going to one of its events still to come (not the host) is told it's off. */
async function tellGoingItsOff(communityId: Types.ObjectId) {
  const { Event } = await import("../models/Event");
  const { Rsvp } = await import("../models/Rsvp");
  const c = await Community.findById(communityId).select("name").lean<{ name: string }>();
  const events = await Event.find({ communityId, cancelled: false, review: null, startsAt: { $gt: new Date() } }).select("_id title hostId").limit(200).lean<{ _id: Types.ObjectId; title: string; hostId: Types.ObjectId }[]>();
  for (const e of events) {
    const going = await Rsvp.find({ eventId: e._id, status: "going", userId: { $ne: e.hostId } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
    if (going.length) (await import("./push.service")).notify(going.map((g) => g.userId), { title: "Event cancelled", body: `${e.title} is off: ${c?.name ?? "its community"} was deleted.`, data: { href: "/events" } }, { category: "events", ref: `event:${String(e._id)}` });
  }
}
