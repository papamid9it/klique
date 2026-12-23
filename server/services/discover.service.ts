import { searchPosts, searchTags } from "./tags.service";
import { feedCards } from "./feed.service";
import { communityRankStage } from "./communities.service";
import type { InterestId } from "@/lib/constants";
import { notOverFilter } from "@/lib/event-time";
import { parseScope, scopeFilter, scopeFromPlace, scopeToString } from "@/lib/places";
import { visibleCategories } from "@/lib/constants";
import { dateRangeFor, startOfLagosDay } from "@/lib/dates";
import type { CommunityCardDTO, DiscoverDTO, EventDTO, SearchResultsDTO } from "@/lib/types";
import { Community, type ICommunity } from "../models/Community";
import { Event, type IEvent } from "../models/Event";
import { Membership } from "../models/Membership";
import { Rsvp } from "../models/Rsvp";
import type { IUser } from "../models/User";
import { eventVisibilityFilter } from "../policies/access";
import { toCommunityCards, toEvents } from "../serializers";
import { User } from "../models/User";
import { toBrief } from "../serializers";
import { hiddenUserIds } from "./blocks";
import { listCommunities } from "./communities.service";
import { listEvents } from "./events.service";
import { kliqueId } from "./klique-id";
import { mixEvents, mixEventsSteady } from "./event-mix";
import { matchScore, searchFilter } from "./search-terms";
import type { z } from "zod";
import { listedFilter } from "../policies/standing";
import type { searchQuery } from "../validators/schemas";

const DAY_MS = 24 * 60 * 60 * 1000;

/** How many upcoming events Home can draw on, besides the rows it always has. */
const HOME_EVENTS = 40;
/** how many events lead the phone's Home (its slider) */
const HOME_SLIDER = 5;

export async function discover(viewer: IUser | null, whereParam?: string): Promise<DiscoverDTO> {
  // No place chosen: look in the viewer's own city (everywhere when signed out).
  const scope = parseScope(whereParam) ?? (viewer ? scopeFromPlace(viewer, "city") : parseScope("world")!);
  const place = scopeFilter(scope);
  const mine = new Set<string>(viewer?.interests ?? []);
  // four independent lookups, side by side (one round trip instead of four)
  const [visibility, joinedRows, goingRows, klique] = await Promise.all([
    eventVisibilityFilter(viewer),
    viewer ? Membership.find({ userId: viewer._id, status: "active", subcommunityId: null }).select("communityId").lean<{ communityId: ICommunity["_id"] }[]>() : Promise.resolve([]),
    viewer ? Rsvp.find({ userId: viewer._id, status: "going" }).select("eventId").lean<{ eventId: IEvent["_id"] }[]>() : Promise.resolve([]),
    kliqueId(),
  ]);

  const now = new Date();
  const today = startOfLagosDay(now);
  // not over yet: an event over several days stays on until its end
  const live = { cancelled: false, ...notOverFilter() };
  const joinedIds = joinedRows.map((m) => m.communityId);
  const goingIds = goingRows.map((r) => r.eventId);

  const [upcoming, planRows, communityRows, perDay] = await Promise.all([
    Event.find({ $and: [visibility, { ...place, ...live }] })
      .sort({ startsAt: 1 })
      .limit(120)
      .lean<IEvent[]>(),
    goingIds.length ? Event.find({ $and: [visibility, { _id: { $in: goingIds }, ...live }] }).sort({ startsAt: 1 }).limit(3).lean<IEvent[]>() : Promise.resolve<IEvent[]>([]),
    joinedIds.length
      ? // "From your communities": the ones you chose (Klique's events are already all over the page)
        Event.find({ $and: [visibility, { communityId: { $in: joinedIds, $ne: klique }, ...live, startsAt: { $gte: now } }] }).sort({ startsAt: 1 }).limit(12).lean<IEvent[]>()
      : Promise.resolve<IEvent[]>([]),
    Event.aggregate<{ _id: string; n: number }>([
      { $match: { $and: [visibility, { ...place, cancelled: false, startsAt: { $gte: today, $lt: new Date(+today + 7 * DAY_MS) } }] } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$startsAt", timezone: "Africa/Lagos" } }, n: { $sum: 1 } } },
    ]),
  ]);

  // Mixed, so no one event leads every time: your interests, more people going, your friends going and sooner only
  // raise the odds.
  const who = viewer ? String(viewer._id) : scopeToString(scope);
  const nowMs = +now;
  const weight = (e: { interest: string; goingCount?: number; startsAt: Date | string; friendsGoing?: { count: number } }) => {
    const days = (+new Date(e.startsAt) - nowMs) / DAY_MS;
    const friends = Math.min(e.friendsGoing?.count ?? 0, 5);
    return (mine.has(e.interest) ? 3 : 1) * (1 + Math.log2(1 + (e.goingCount ?? 0)) / 2) * (days <= 7 ? 1.5 : 1) * (1 + friends * 0.6);
  };
  const withId = (e: IEvent) => ({ ...e, id: String(e._id) });
  const ranked = mixEvents(upcoming.map(withId), weight, who, nowMs);
  // The big banner is public-facing: only events open to everyone (never a members-only community or group
  // event), the one with the most people going first; your interests, then the sooner one, break ties.
  const candidates = upcoming.filter((e) => e.audience === "public" && !e.subcommunityId);
  const candidateCommunities = [...new Set(candidates.map((e) => e.communityId).filter(Boolean).map(String))];
  const privateCommunities = new Set(
    candidateCommunities.length ? (await Community.find({ _id: { $in: candidateCommunities }, privacy: { $ne: "public" } }).select("_id").lean<{ _id: ICommunity["_id"] }[]>()).map((c) => String(c._id)) : [],
  );
  const featuredRow = mixEvents(candidates.filter((e) => !e.communityId || !privateCommunities.has(String(e.communityId))).map(withId), weight, `${who}:featured`, nowMs)[0] ?? null;
  const nearRows = ranked.filter((e) => String(e._id) !== String(featuredRow?._id)).slice(0, 6);

  // The themed rows below never repeat an event already shown above them.
  const shown = new Set([featuredRow, ...nearRows].filter(Boolean).map((e) => String(e!._id)));
  const soonMixed = ranked.filter((e) => e.startsAt >= now);
  const pick = (rows: IEvent[], keep: (e: IEvent) => boolean, n = 3) => {
    const out = rows.filter((e) => !shown.has(String(e._id)) && keep(e)).slice(0, n);
    for (const e of out) shown.add(String(e._id));
    return out;
  };
  const weekend = dateRangeFor("weekend", now);
  const soon = soonMixed;
  const weekendRows = pick(soon, (e) => e.startsAt >= weekend.from && (!weekend.to || e.startsAt < weekend.to));
  const fromCommunityRows = pick(communityRows, () => true);
  const freeRows = pick(soon, (e) => e.priceNaira === 0);
  const onlineRows = pick(soon, (e) => e.online);

  // One serializer pass for everything on the page.
  // plenty for Home to scroll through, however many are on, not only the ones in the rows above
  const forYouRows = soonMixed.slice(0, HOME_EVENTS);
  const all = [...new Map([featuredRow, ...nearRows, ...planRows, ...weekendRows, ...fromCommunityRows, ...freeRows, ...onlineRows, ...forYouRows].filter(Boolean).map((e) => [String(e!._id), e!])).values()];
  const dtos = new Map((await toEvents(all, viewer)).map((d) => [d.id, d]));
  const dto = (rows: IEvent[]) => rows.map((e) => dtos.get(String(e._id))).filter((d): d is EventDTO => !!d);
  const featured = featuredRow ? (dtos.get(String(featuredRow._id)) ?? null) : null;
  const eventsNearYou = dto(nearRows);

  const counts7 = new Map(perDay.map((d) => [d._id, d.n]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(+today + i * DAY_MS + 12 * 60 * 60 * 1000).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
    return { day, count: counts7.get(day) ?? 0 };
  });

  // Communities
  const [newRows, suggestedPool] = await Promise.all([
    Community.find({ privacy: "public", ...place, ...listedFilter() }).sort({ createdAt: -1 }).limit(4).lean<ICommunity[]>(),
    // suggestions come from anywhere: the ones based in this place rank higher (communityRankStage), they aren't the only ones
    communityRankStage(scope).then((rank) => Community.aggregate<ICommunity & { rank: number }>([{ $match: { privacy: "public", _id: { $nin: joinedIds } } }, rank, { $sort: { rank: -1, memberCount: -1 } }, { $limit: 30 }])),
  ]);
  const suggestedRows = [...suggestedPool].sort((a, b) => Number(mine.has(b.interest)) - Number(mine.has(a.interest)) || b.rank - a.rank).slice(0, 4);
  const [newCommunities, suggestedCommunities] = await Promise.all([toCommunityCards(newRows, viewer), toCommunityCards(suggestedRows, viewer)]);

  // "Your scenes": the viewer's interests (or the busiest ones, signed out) with upcoming event counts.
  const counts = new Map<string, number>();
  for (const e of upcoming) counts.set(e.interest, (counts.get(e.interest) ?? 0) + 1);
  const interests: InterestId[] = viewer?.interests?.length
    ? viewer.interests
    : visibleCategories().map((c) => c.id).sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0)).slice(0, 4);
  const yourScenes = interests.map((interest) => ({ interest, count: counts.get(interest) ?? 0 }));

  // Home is for finding things: what you host or already said yes to comes after everything new
  const isMine = (d: EventDTO) => d.viewer.isHost || !!d.viewer.rsvp;
  const mixedForYou = mixEvents([...dtos.values()].filter((d) => !d.isPast), weight, `${who}:for-you`, nowMs);
  const eventsForYou = [...mixedForYou.filter((d) => !isMine(d)), ...mixedForYou.filter(isMine)];
  // the phone's Home, ready to show as it is. The slider changes every few minutes (eventsForYou); the events further
  // down keep the same order for this person (only new events join), so the page under the slider stays put. Theirs
  // and the ones they're going to come last there too. The app shows these as sent, so Home can change here alone.
  const homeSlider = eventsForYou.slice(0, HOME_SLIDER);
  const steady = mixEventsSteady([...dtos.values()].filter((d) => !d.isPast), weight, `${who}:below`);
  const homeBelow = [...steady.filter((d) => !isMine(d)), ...steady.filter(isMine)];

  return {
    where: scopeToString(scope),
    eventsForYou,
    homeSlider,
    homeBelow,
    featured,
    eventsNearYou,
    newCommunities,
    suggestedCommunities,
    yourScenes,
    yourPlans: dto(planRows),
    week,
    thisWeekend: dto(weekendRows),
    fromCommunities: dto(fromCommunityRows),
    free: dto(freeRows),
    online: dto(onlineRows),
  };
}

const SHOWN_WITH_ALL = 6;

/**
 * Search everything at once, or one kind of thing. A filter that only makes sense for one kind narrows the results to
 * that kind: "Free" leaves out people and communities, "Verified" leaves out events and people. @name looks for people.
 * Both lists reuse the list services, so search can never see more than browsing can.
 */
export async function search(viewer: IUser | null, input: z.infer<typeof searchQuery>): Promise<SearchResultsDTO> {
  const { q, where, type, interest, when, price, format, past, verified, sort } = input;
  const eventOnly = when !== "any" || price !== "any" || format !== "any" || past;
  const person = /^@\S+$/.test(q);
  const wants = (kind: "communities" | "events" | "people" | "posts" | "tags") => {
    if (type !== "all") return type === kind;
    if (person) return kind === "people";
    // posts and tags: not when the search is narrowed to events (dates, price) or verified communities
    if (kind === "posts" || kind === "tags") return !eventOnly && !verified && !interest;
    if (kind === "communities") return !eventOnly;
    if (kind === "events") return !verified;
    return !eventOnly && !verified && !interest;
  };
  const cap = type === "all" ? SHOWN_WITH_ALL : Infinity;
  const [communityRows, eventRows, people] = await Promise.all([
    wants("communities") ? listCommunities(viewer, { q, where, interest, page: 1, scope: "discover", verified, only: false, sort: sort === "new" ? "new" : "popular" }).then((r) => r.items) : Promise.resolve([] as CommunityCardDTO[]),
    wants("events") ? listEvents(viewer, { q, where, interest, page: 1, price, format, date: when, scope: "all", past, sort: sort === "new" ? "new" : sort === "popular" ? "popular" : "soonest" }).then((r) => r.items) : Promise.resolve([] as EventDTO[]),
    wants("people") ? searchPeople(viewer, q, where, type === "people" ? 24 : 8) : Promise.resolve([]),
  ]);
  const [posts, tags] = await Promise.all([
    wants("posts") ? searchPosts(viewer, q, type === "posts" ? 30 : 6, feedCards) : Promise.resolve([]),
    wants("tags") ? searchTags(q, type === "tags" ? 30 : 6) : Promise.resolve([]),
  ]);
  // best match first: a name that is what you typed beats one that only mentions it
  const rank = <T,>(rows: T[], name: (r: T) => string) => (sort === "best" ? [...rows].sort((a, b) => matchScore(name(b), q) - matchScore(name(a), q)) : rows);
  return {
    query: q,
    communities: rank(communityRows, (c) => c.name).slice(0, cap),
    events: rank(eventRows, (e) => e.title).slice(0, cap),
    people: rank(people, (p) => p.displayName),
    posts,
    tags,
  };
}

async function searchPeople(viewer: IUser | null, q: string, where?: string, limit = 8) {
  const scope = parseScope(where);
  const hidden = await hiddenUserIds(viewer?._id ?? null);
  const rows = await User.find({
    profileVisibility: viewer ? { $ne: "private" } : "public",
    _id: { $nin: [...hidden, ...(viewer ? [viewer._id] : [])] },
    ...scopeFilter(scope),
    ...searchFilter(q, ["handle", "displayName"]),
  })
    .limit(limit)
    .select("handle displayName avatarUrl avatarFrame nameEffect plan planUntil email country city")
    .lean<IUser[]>();
  return rows.map(toBrief);
}
