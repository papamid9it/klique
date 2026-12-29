import { EVENT_DAYS_AHEAD } from "@/lib/constants";
import { searchFilter } from "./search-terms";
import { Types, type QueryFilter } from "mongoose";
import { awaitingReview } from "./review-filter";
import { EVENT_FALLBACK_MS, eventEnded, notOverFilter } from "@/lib/event-time";
import { assertCanHostInSpace, assertCanHostPublic, canHostInSpace, isSiteAdmin } from "../policies/hosting";
import { deleteUploads } from "./media.service";
import { sameFile } from "@/lib/focal";
import { assertVerified } from "./account.service";
import type { z } from "zod";
import { dateRangeFor, startOfLagosDay, type DateFilter } from "@/lib/dates";
import { currencyOf, getCountry, getRegion, parseScope, regionsOf, scopeFilter, scopeToString, type Scope } from "@/lib/places";
import type { AttendeesDTO, EventDTO, Paginated, UserBrief } from "@/lib/types";
import { LIMITS } from "@/lib/constants";
import { ApiError, conflict, forbidden, notFound, unauthorized } from "../http/errors";
import { limitShared } from "../http/rate-limit";
import { Community, type ICommunity } from "../models/Community";
import { Event, type IEvent } from "../models/Event";
import { Rsvp, SavedEvent } from "../models/Rsvp";
import { Subcommunity, type ISubcommunity } from "../models/Subcommunity";
import { User, type IUser } from "../models/User";
import {
  audienceFor,
  canSeeEventInFeeds,
  canViewEvent,
  eventVisibilityFilter,
  publishedEvents,
  canReviewEvent,
  assertCanPost,
  eventBanMessage,
  eventBanOf,
  can,
  spaceAccess,
  type Space,
} from "../policies/access";
import { loadBriefs, toEvents } from "../serializers";
import type { eventCreateSchema, eventListQuery, eventOverviewQuery, eventUpdateSchema } from "../validators/schemas";
import { hiddenUserIds } from "./blocks";
import { friendIdSet } from "./friends.service";
import { DEFAULT_ZONE, sentZone } from "@/lib/timezones";
import { zoneSuffix } from "@/lib/format";
import { Friendship, type IFriendship } from "../models/Friendship";
import { assertPlace, PAGE_SIZE, recountRsvps, sid } from "./helpers";
import { notify } from "./push.service";
import { resolveSpaceFor } from "./spaces.service";
import { purgeCrews, syncCrewExpiry } from "./crews.service";
import { ensureKlique, isKlique } from "./klique.service";
import { Membership, type IMembership } from "../models/Membership";
import { CommunityRole } from "../models/CommunityRole";
import { logModDelete } from "./admin-audit";
import { emitRemoved } from "./realtime";
import { CrewMember } from "../models/Crew";

/** Events stay "upcoming" until 3 hours after they start (when no end time is set). */
/** events stay listed until they're over: up to this long after they start when there's no end time */
const LINGER_MS = EVENT_FALLBACK_MS;

type ListQuery = z.infer<typeof eventListQuery>;

/* ------------------------------------------------------------------ */
/* Listing & search                                                    */
/* ------------------------------------------------------------------ */

/** A community's owner (or a site admin) pins one of its events, so it comes first on the community's events. */
export async function setEventPin(viewer: IUser, id: string, on: boolean) {
  const e = await Event.findById(id).lean<IEvent>();
  if (!e || !e.communityId) throw notFound("We couldn't find that event.");
  const c = await Community.findById(e.communityId).select("ownerId").lean<{ ownerId: Types.ObjectId }>();
  if (!isSiteAdmin(viewer) && String(c?.ownerId) !== String(viewer._id)) throw forbidden("Only the owner of this community can pin its events.");
  if (on) {
    const now = await Event.countDocuments({ communityId: e.communityId, subcommunityId: e.subcommunityId ?? null, pinnedAt: { $ne: null }, _id: { $ne: e._id }, startsAt: { $gte: new Date() }, cancelled: false });
    if (now >= LIMITS.pinnedEvents) throw conflict(`You can pin ${LIMITS.pinnedEvents} events. Unpin one first.`);
  }
  await Event.updateOne({ _id: e._id }, { $set: { pinnedAt: on ? new Date() : null } });
  return { id, pinned: on };
}

export async function listEvents(viewer: IUser | null, q: ListQuery): Promise<Paginated<EventDTO>> {
  const now = new Date();
  const and: QueryFilter<IEvent>[] = [{ cancelled: false }];

  // time window
  const recent = new Date(now.getTime() - LINGER_MS);
  if (q.past) {
    // over: started a while ago, and (an event over several days) its end has passed too
    and.push({ startsAt: { $lt: recent } }, { $or: [{ endsAt: null }, { endsAt: { $lt: now } }] });
  } else if (q.day) {
    // One calendar day (Lagos time), still hiding what has already finished; an event over several days shows on each of them
    const start = startOfLagosDay(new Date(`${q.day}T12:00:00+01:00`));
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    const from = start > recent ? start : recent;
    and.push({ $or: [{ startsAt: { $gte: from, $lt: end } }, { startsAt: { $lt: end }, endsAt: { $gte: start > now ? start : now } }] });
  } else if (q.date !== "any") {
    const { from, to } = dateRangeFor(q.date as DateFilter, now);
    and.push({ startsAt: to ? { $gte: from, $lt: to } : { $gte: from } });
  } else {
    and.push(notOverFilter(+now) as QueryFilter<IEvent>);
  }

  const where = parseScope(q.where);
  if (where) and.push(scopeFilter(where) as QueryFilter<IEvent>);
  if (q.format === "online") and.push({ online: true });
  if (q.format === "stream") and.push({ streamed: true });
  if (q.format === "in-person") and.push({ online: { $ne: true } });
  if (q.interest) and.push({ interest: q.interest });
  if (q.price === "free") and.push({ priceNaira: 0 });
  if (q.price === "paid") and.push({ priceNaira: { $gt: 0 } });
  if (q.q) {
    and.push(searchFilter(q.q, ["title", "venue", "neighborhood", "description", "city", "interest"]) as QueryFilter<IEvent>);
  }

  // your own events sent in for approval (waiting, or turned down, with the reason): only you see them
  if (q.scope === "submitted") {
    if (!viewer) throw unauthorized();
    const rows = await Event.find({ hostId: viewer._id, review: { $in: ["pending", "rejected"] }, cancelled: false }).sort({ createdAt: -1 }).skip((q.page - 1) * PAGE_SIZE).limit(PAGE_SIZE + 1).lean<IEvent[]>();
    return { items: await toEvents(rows.slice(0, PAGE_SIZE), viewer), page: q.page, hasMore: rows.length > PAGE_SIZE };
  }

  // Events inside one community / group: whoever may see that space sees its events. That's how a public
  // community shows visitors what's on before they join; everywhere else, events are for members only.
  if (q.community) {
    const { space, access } = await resolveSpaceFor(viewer, q.community, q.sub);
    if (!access.canView) throw forbidden("Join to see events here.");
    and.push({ communityId: space.community._id, subcommunityId: space.sub?._id ?? null }, publishedEvents(viewer));
  } else {
    and.push(await eventVisibilityFilter(viewer));
  }

  if (q.scope !== "all") {
    if (!viewer) throw unauthorized();
    if (q.scope === "hosted") {
      and.push({ hostId: viewer._id });
    } else if (q.scope === "mine") {
      // everything of yours: what you host and what you said you'd go to
      const rows = await Rsvp.find({ userId: viewer._id, status: "going" }).select("eventId").lean<{ eventId: Types.ObjectId }[]>();
      and.push({ $or: [{ hostId: viewer._id }, { _id: { $in: rows.map((r) => r.eventId) } }] });
    } else if (q.scope === "going") {
      const rows = await Rsvp.find({ userId: viewer._id, status: "going" }).select("eventId").lean<{ eventId: Types.ObjectId }[]>();
      and.push({ _id: { $in: rows.map((r) => r.eventId) } });
    } else {
      const rows = await SavedEvent.find({ userId: viewer._id }).select("eventId").lean<{ eventId: Types.ObjectId }[]>();
      and.push({ _id: { $in: rows.map((r) => r.eventId) } });
    }
  }

  const rows = await Event.find({ $and: and })
    // a community's own list: what its owner pinned comes first
    .sort(q.sort === "new" ? { createdAt: -1 } : q.sort === "popular" ? { goingCount: -1, startsAt: 1 } : q.community && !q.past ? { pinnedAt: -1, startsAt: 1 } : { startsAt: q.past ? -1 : 1 })
    .skip((q.page - 1) * PAGE_SIZE)
    .limit(PAGE_SIZE + 1)
    .lean<IEvent[]>();

  return {
    items: await toEvents(rows.slice(0, PAGE_SIZE), viewer),
    page: q.page,
    hasMore: rows.length > PAGE_SIZE,
  };
}

/* ------------------------------------------------------------------ */
/* Overview: the numbers behind the events page's side panel           */
/* ------------------------------------------------------------------ */

export interface PlaceCount {
  /** the scope string that drills into this place, e.g. "country:GH" */
  scope: string;
  count: number;
}
export interface EventsOverview {
  where: string;
  total: number;
  online: number;
  /** busiest places one level below the current scope */
  places: PlaceCount[];
  /** upcoming events per Lagos calendar day (YYYY-MM-DD), next 60 days */
  days: Record<string, number>;
}

/** The child of `scope` that a stored place falls under (null when the scope can't be split further). */
function childScopeOf(scope: Scope, p: { country: string; region: string; city: string }): Scope | null {
  switch (scope.level) {
    case "world": {
      const continent = getCountry(p.country)?.continent;
      return continent ? { level: "continent", continent } : null;
    }
    case "continent": return { level: "country", country: p.country };
    case "country":
      if (regionsOf(scope.country).length && getRegion(scope.country, p.region)) return { level: "region", country: scope.country, region: p.region };
      return p.city ? { level: "city", country: scope.country, city: p.city } : null;
    case "region": return p.city ? { level: "city", country: scope.country, city: p.city } : null;
    case "city": return null;
  }
}

export async function eventsOverview(viewer: IUser | null, q: z.infer<typeof eventOverviewQuery>): Promise<EventsOverview> {
  const scope = parseScope(q.where) ?? { level: "world" as const };
  const now = new Date();
  const base: QueryFilter<IEvent>[] = [
    await eventVisibilityFilter(viewer),
    { cancelled: false },
    notOverFilter(+now) as QueryFilter<IEvent>,
    scopeFilter(scope) as QueryFilter<IEvent>,
  ];
  if (q.interest) base.push({ interest: q.interest });

  const [groups, dayRows, online] = await Promise.all([
    Event.aggregate<{ _id: { country: string; region: string; city: string }; n: number }>([
      { $match: { $and: base } },
      { $group: { _id: { country: "$country", region: "$region", city: "$city" }, n: { $sum: 1 } } },
    ]),
    Event.aggregate<{ _id: string; n: number }>([
      { $match: { $and: [...base, { startsAt: { $lt: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000) } }] } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$startsAt", timezone: "Africa/Lagos" } }, n: { $sum: 1 } } },
    ]),
    Event.countDocuments({ $and: [...base, { online: true }] }),
  ]);

  const byChild = new Map<string, number>();
  let total = 0;
  for (const g of groups) {
    total += g.n;
    const child = childScopeOf(scope, { country: g._id.country ?? "NG", region: g._id.region ?? "", city: g._id.city });
    if (!child) continue;
    const key = scopeToString(child);
    byChild.set(key, (byChild.get(key) ?? 0) + g.n);
  }
  const places = [...byChild.entries()].map(([scope, count]) => ({ scope, count })).sort((a, b) => b.count - a.count).slice(0, 12);
  return { where: scopeToString(scope), total, online, places, days: Object.fromEntries(dayRows.map((d) => [d._id, d.n])) };
}

async function loadVisibleEvent(viewer: IUser | null, id: string): Promise<IEvent> {
  const event = await Event.findById(id).lean<IEvent>();
  // Hidden events look exactly like missing ones.
  if (!event || !(await canViewEvent(event, viewer))) throw notFound("We couldn't find that event.");
  return event;
}

export async function getEvent(viewer: IUser | null, id: string): Promise<EventDTO> {
  const event = await loadVisibleEvent(viewer, id);
  const dto = (await toEvents([event], viewer))[0];
  // waiting for approval: may this viewer decide?
  if (event.review === "pending" && (await canReviewEvent(event, viewer))) dto.viewer.canReview = true;
  // may delete it: also a community role with "Manage events" (lists only know owners and admins)
  if (!dto.viewer.canDelete && (await canReviewEvent(event, viewer))) dto.viewer.canDelete = true;
  return dto;
}

/* ------------------------------------------------------------------ */
/* Create / update / delete                                            */
/* ------------------------------------------------------------------ */

/** how far ahead an event can start (lib/constants EVENT_DAYS_AHEAD) */
function validateTimes(startsAt: Date, endsAt: Date | null | undefined, mustBeFuture: boolean, timeSet = true) {
  const errors: Record<string, string> = {};
  // no time (Dec 2026): it's saved as 9am of its day, so later the same day it's still fine (until that day is over)
  if (mustBeFuture && startsAt.getTime() < Date.now() - (timeSet ? 60 * 60 * 1000 : 15 * 60 * 60 * 1000)) {
    errors.startsAt = timeSet ? "Pick a start time in the future." : "Pick today or a later day.";
  }
  // at most a month ahead (Dec 2026, Jonah: the app's calendar, the website's date field and here all agree)
  // (a day's grace: the last day the pickers offer can start at any time on it, in any zone)
  if (mustBeFuture && startsAt.getTime() > Date.now() + (EVENT_DAYS_AHEAD + 1) * 24 * 60 * 60 * 1000) {
    errors.startsAt = `Events can be set up to a month ahead. Pick a date on or before ${new Date(Date.now() + EVENT_DAYS_AHEAD * 24 * 60 * 60 * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}.`;
  }
  if (endsAt && endsAt <= startsAt) errors.endsAt = "The end has to be after the start.";
  if (Object.keys(errors).length) throw new ApiError(422, Object.values(errors)[0], { errors });
}

/** `reviewedImport`: a site admin posting events the finder found, after review (many at once is expected). */
/** what a streamed event shows for where it is */
export const STREAM_VENUE = "Live on Klique";

/** Only an event in a community (not a group, not 18+) can be streamed on Klique. */
function assertStreamable(space: { community: ICommunity; sub: unknown } | null) {
  if (!space || space.sub) throw new ApiError(422, "Stream events in a community, not a group.", { errors: { streamed: "Not in a group" } });
  if (space.community.adult) throw new ApiError(422, "18+ communities can't go live on Klique.", { errors: { streamed: "Not in 18+ communities" } });
}

/**
 * `reviewedImport`: a site admin posting from the finder (no daily limit). `trustedBot`: a bot the community let post
 * events (Settings → Bots, "Post events"): it posts straight away, as an admin would, never as a member's submission.
 */
export async function createEvent(viewer: IUser, input: z.infer<typeof eventCreateSchema>, opts: { reviewedImport?: boolean; trustedBot?: boolean } = {}): Promise<EventDTO> {
  assertVerified(viewer);
  if (!(opts.reviewedImport && isSiteAdmin(viewer))) await limitShared(`event-create:${sid(viewer._id)}`, 20, 24 * 60 * 60 * 1000, "You can post up to 20 events a day. Try again tomorrow.");
  assertPlace(input, true);
  validateTimes(input.startsAt, input.endsAt, true, input.timeSet !== false);

  let space: Space | null = null;
  // a member's event: it waits for the space's owner or an admin to approve it
  let submitted = false;
  if (input.communitySlug) {
    const resolved = await resolveSpaceFor(viewer, input.communitySlug, input.subSlug);
    // Klique's events go to everyone, so only site admins post there; elsewhere the space's owner and admins
    // post straight away, and members (when the community allows it) send theirs in for approval
    if (isKlique(resolved.space.community)) {
      if (!isSiteAdmin(viewer)) throw forbidden("Only the Klique team posts events in Klique. Post it in your own community.");
      if (!input.interest) throw new ApiError(422, "Pick an interest for this event.", { errors: { interest: "Pick an interest" } });
    } else if (!isSiteAdmin(viewer) && !opts.trustedBot && !canHostInSpace(resolved.access)) {
      if (!resolved.access.isMember || resolved.space.community.memberEvents === false) assertCanHostInSpace(viewer, resolved.access);
      assertCanPost(resolved.access);
      // stopped from suggesting events here (by an admin, or paused after 3 declined: Dec 2026)
      const row = await Membership.findOne({ userId: viewer._id, communityId: resolved.space.community._id, subcommunityId: null }).select("eventBan role status").lean<Pick<IMembership, "eventBan" | "role" | "status">>();
      const ban = eventBanOf(row);
      if (ban) throw new ApiError(403, eventBanMessage(ban, resolved.space.community.name), { code: "event_ban" });
      // at most 3 waiting at once: the admins look at those before more come in
      if ((await Event.countDocuments({ hostId: viewer._id, communityId: resolved.space.community._id, ...awaitingReview() })) >= MAX_PENDING_SUGGESTIONS) {
        throw new ApiError(429, `You have ${MAX_PENDING_SUGGESTIONS} events waiting for approval here. Wait for the admins to look at them first.`, { code: "event_pending_limit" });
      }
      await limitShared(`event-submit:${sid(viewer._id)}:${sid(resolved.space.community._id)}`, 5, 24 * 60 * 60 * 1000, "You can suggest up to 5 events a day here. Try again tomorrow.");
      submitted = true;
    }
    // the owner switched Events off (Community tabs)
    if (resolved.space.community.eventsOff) throw forbidden(`${resolved.space.community.name} doesn't have events.`);
    space = resolved.space;
  } else if (input.subSlug) {
    throw new ApiError(422, "Choose the community this group belongs to.", { errors: { communitySlug: "Required with a group" } });
  } else {
    assertCanHostPublic(viewer); // site admins only
    // every event lives in a community: Klique's own (for everyone) go into the default Klique community
    if (!input.interest) throw new ApiError(422, "Pick an interest for this event.", { errors: { interest: "Pick an interest" } });
    const klique = await ensureKlique(viewer._id);
    if (!klique) throw new ApiError(500, "Klique's community isn't set up yet.");
    space = { community: klique, sub: null };
  }

  // streamed on Klique: an online event in a community (not a group: one stream at a time is the community's)
  if (input.streamed) assertStreamable(space);

  const interest = input.interest ?? space?.community.interest;
  if (!interest) throw new ApiError(422, "Pick an interest for this event.", { errors: { interest: "Pick an interest" } });

  const doc = await Event.create({
    hostId: viewer._id,
    communityId: space?.community._id ?? null,
    subcommunityId: space?.sub?._id ?? null,
    audience: audienceFor(space),
    title: input.title,
    description: input.description,
    interest,
    country: input.country,
    region: input.region,
    city: input.city,
    online: input.online || input.streamed,
    streamed: input.streamed,
    timeSet: input.timeSet !== false,
    timeZone: sentZone(input.timeZone),
    // a live event on Klique is free (Dec 2026, Jonah): no price and no ticket link
    ticketUrl: input.streamed ? null : input.ticketUrl || null,
    ticketLabel: input.streamed ? "" : (input.ticketLabel ?? ""),
    onlineUrl: input.online && !input.streamed ? input.onlineUrl || null : null,
    currency: input.currency ?? currencyOf(input.country),
    neighborhood: input.neighborhood,
    venue: input.streamed ? STREAM_VENUE : input.venue,
    startsAt: input.startsAt,
    endsAt: input.endsAt ?? null,
    // online (a link, or live on Klique) is always free (Dec 2026, Jonah); only in person can be paid or not decided
    priceNaira: input.streamed || input.online ? 0 : input.priceNaira,
    capacity: input.capacity ?? null,
    coverImage: input.coverImage || null,
    review: submitted ? "pending" : null,
  });

  // Hosts are automatically going.
  await Rsvp.create({ eventId: doc._id, userId: viewer._id, status: "going" });
  await recountRsvps(doc._id);

  if (submitted && space) await askReviewers(doc, space, viewer);
  else if (space) {
    await announceEvent(doc, space, viewer._id);
    // bots belong to the community: a private group's events stay with the group
    if (!space.sub) void import("./bots.service").then((b) => b.emitBotEvent(space.community._id, "event.create", { event: { id: sid(doc._id), title: doc.title, startsAt: doc.startsAt, venue: doc.venue } }));
  }
  return getEvent(viewer, sid(doc._id));
}

/**
 * Tell the people in the community (or group) about a new event. Not for Klique: that's everyone, and its events
 * are on everyone's homepage already.
 */
async function announceEvent(doc: IEvent, space: Space, hostId: Types.ObjectId) {
  if (isKlique(space.community)) return;
  const members = await Membership.find({ communityId: space.community._id, subcommunityId: space.sub?._id ?? null, status: "active", userId: { $ne: hostId } })
    .select("userId")
    .limit(1000)
    .lean<{ userId: Types.ObjectId }[]>();
  notify(
    members.map((m) => m.userId),
    { title: `New event in ${space.sub?.name ?? space.community.name}`, body: `${doc.title} · ${when(doc.startsAt, doc.timeZone, doc.timeSet)}`, data: { type: "event", id: sid(doc._id) } },
    // several new events from one place bundle into one line
    // one buzz for a run of new events until they look (several posted in a row don't buzz everyone several times)
    { pushOnce: true, image: doc.coverImage ?? null, action: { kind: "event", eventId: sid(doc._id) }, category: "events", groupKey: `new-events:${sid(space.sub?._id ?? space.community._id)}`, many: (n) => `${n} new events in ${space.sub?.name ?? space.community.name}`, ref: `event:${sid(doc._id)}` },
  );
}

/**
 * The people who can approve a member's event: the space's owners and admins (and a group's community owner), and
 * anyone whose community role has "Manage events".
 */
async function reviewersOf(space: Space): Promise<Types.ObjectId[]> {
  const approvers = await CommunityRole.find({ communityId: space.community._id, botAppId: null, permissions: "manageEvents" }).select("_id").lean<{ _id: Types.ObjectId }[]>();
  const rows = await Membership.find({
    communityId: space.community._id,
    status: "active",
    $or: [
      { subcommunityId: space.sub?._id ?? null, role: { $in: ["owner", "admin"] } },
      ...(space.sub ? [{ subcommunityId: null, role: "owner" as const }] : []),
      ...(approvers.length ? [{ subcommunityId: null, roleIds: { $in: approvers.map((r) => r._id) } }] : []),
    ],
  })
    .select("userId")
    .lean<{ userId: Types.ObjectId }[]>();
  return [...new Map(rows.map((r) => [sid(r.userId), r.userId])).values()];
}

async function askReviewers(doc: IEvent, space: Space, host: IUser) {
  const place = space.sub?.name ?? space.community.name;
  notify(
    (await reviewersOf(space)).filter((id) => sid(id) !== sid(host._id)),
    { title: `${host.displayName} sent an event for ${place}`, body: `${doc.title} · ${when(doc.startsAt, doc.timeZone, doc.timeSet)}. Approve it to post it.`, data: { type: "event", id: sid(doc._id) } },
    { actorId: host._id, image: doc.coverImage ?? null, action: { kind: "eventReview", eventId: sid(doc._id) }, category: "admin", groupKey: `event-review:${sid(space.sub?._id ?? space.community._id)}`, many: (n) => `${n} events waiting for approval in ${place}`, ref: `event-review:${sid(doc._id)}` },
  );
}

/**
 * The space's owner or an admin approves a member's event (it's posted, and the community hears about it) or turns
 * it down with a reason the host sees. Deciding twice, or on an event that isn't waiting, is refused.
 */
export async function reviewEvent(viewer: IUser, id: string, decision: "approve" | "reject", reason = ""): Promise<EventDTO> {
  const event = await Event.findById(id).lean<IEvent>();
  if (!event || !(await canReviewEvent(event, viewer))) throw notFound("We couldn't find that event.");
  if (event.review !== "pending") throw conflict(event.review === "rejected" ? "This event was already turned down." : "This event is already posted.");
  const why = reason.trim();
  if (decision === "reject" && !why) throw new ApiError(422, "Say why, so the host can fix it.", { errors: { reason: "Required" } });
  // posting it now would announce something already off or past (Dec 2026): turn it down instead
  if (decision === "approve" && event.cancelled) throw conflict("The host cancelled this event. Turn it down instead.");
  if (decision === "approve" && eventEnded(event)) throw conflict("This event has already ended. Turn it down instead.");
  const claimed = await Event.updateOne({ _id: event._id, review: "pending" }, { $set: { review: decision === "approve" ? null : "rejected", reviewReason: decision === "approve" ? "" : why, reviewedById: viewer._id, reviewedAt: new Date() } });
  if (!claimed.modifiedCount) throw conflict("Someone else just decided on this event.");

  const community = await Community.findById(event.communityId).lean<ICommunity>();
  const sub = event.subcommunityId ? await Subcommunity.findById(event.subcommunityId).lean<ISubcommunity>() : null;
  const place = sub?.name ?? community?.name ?? "the community";
  if (decision === "approve") {
    notify([event.hostId], { title: `Your event is up in ${place}`, body: `${event.title} was approved.`, data: { type: "event", id: sid(event._id) } }, { actorId: viewer._id, image: event.coverImage ?? null, category: "events", ref: `event-review:${sid(event._id)}` });
    if (community) await announceEvent(event, { community, sub }, event.hostId);
  } else {
    notify([event.hostId], { title: `Your event wasn't approved in ${place}`, body: `${event.title}: ${why}`, data: { type: "event", id: sid(event._id) } }, { actorId: viewer._id, image: event.coverImage ?? null, category: "events", ref: `event-review:${sid(event._id)}` });
    if (community) await maybeAutoPause(viewer, community, event.hostId);
  }
  return getEvent(viewer, id);
}

/** At most this many of one member's suggestions wait in a community at once (Dec 2026). */
const MAX_PENDING_SUGGESTIONS = 3;

/**
 * The community's "Auto-pause after 3 declines" (Dec 2026, off unless the owner turns it on): a member with 3
 * suggestions declined in 30 days can't suggest events there for 7 days, and is told why. A longer stop an admin
 * already set is left as it is.
 */
async function maybeAutoPause(viewer: IUser, community: Pick<ICommunity, "_id" | "name" | "slug" | "eventAutoPause">, hostId: Types.ObjectId) {
  if (!community.eventAutoPause) return;
  const declined = await Event.countDocuments({ hostId, communityId: community._id, review: "rejected", reviewedAt: { $gte: new Date(Date.now() - 30 * 86_400_000) } });
  if (declined < 3) return;
  const row = await Membership.findOne({ userId: hostId, communityId: community._id, subcommunityId: null }).select("_id eventBan role status").lean<Pick<IMembership, "_id" | "eventBan" | "role" | "status">>();
  if (!row || row.role !== "member") return;
  const until = new Date(Date.now() + 7 * 86_400_000);
  const now = eventBanOf(row);
  if (now && (!now.until || +new Date(now.until) >= +until)) return;
  const reason = "3 of your event suggestions were declined in the last 30 days";
  await Membership.updateOne({ _id: row._id }, { $set: { eventBan: { until, reason, byId: viewer._id, auto: true } } });
  const { ModAction } = await import("../models/ModAction");
  const who = await User.findById(hostId).select("displayName").lean<{ displayName: string }>();
  await ModAction.create({ communityId: community._id, actorId: viewer._id, action: "eventban", targetType: "member", targetId: hostId, label: `${who?.displayName ?? "someone"}: paused for 7 days after 3 declined events`, authorId: hostId }).catch(() => undefined);
  notify([hostId], { title: `You can't suggest events in ${community.name} for 7 days`, body: `${reason}. You're still in the community and can still go to its events and chat.`, data: { href: `/communities/${community.slug}` } }, { category: "community", ref: `eventban:${sid(community._id)}` });
}

/**
 * "Decline all from this person" (Dec 2026): every suggestion of theirs waiting in this event's community that the
 * reviewer may decide on, declined with one reason, and one notification for the lot.
 */
export async function declineAllFrom(viewer: IUser, id: string, reason: string): Promise<{ declined: number }> {
  const event = await Event.findById(id).lean<IEvent>();
  if (!event || !event.communityId || !(await canReviewEvent(event, viewer))) throw notFound("We couldn't find that event.");
  const why = reason.trim();
  if (!why) throw new ApiError(422, "Say why, so they can fix it.", { errors: { reason: "Required" } });
  const rows = await Event.find({ hostId: event.hostId, communityId: event.communityId, review: "pending", cancelled: false }).lean<IEvent[]>();
  const mine: IEvent[] = [];
  for (const e of rows) if (await canReviewEvent(e, viewer)) mine.push(e);
  if (!mine.length) return { declined: 0 };
  const done = await Event.updateMany({ _id: { $in: mine.map((e) => e._id) }, review: "pending" }, { $set: { review: "rejected", reviewReason: why, reviewedById: viewer._id, reviewedAt: new Date() } });
  const community = await Community.findById(event.communityId).lean<ICommunity>();
  const place = community?.name ?? "the community";
  const n = done.modifiedCount;
  if (n) notify([event.hostId], { title: `${n === 1 ? "Your event wasn't" : `${n} of your events weren't`} approved in ${place}`, body: why, data: community ? { href: `/communities/${community.slug}` } : { type: "event", id: sid(event._id) } }, { actorId: viewer._id, category: "events", ref: `event-review-all:${sid(event.communityId)}` });
  if (community && n) await maybeAutoPause(viewer, community, event.hostId);
  return { declined: n };
}

/**
 * A page of members' events waiting in a community (and its groups) for this person, oldest first: `after` is the
 * last one already shown. Only those they may decide on are sent, so a page can hold fewer than `limit`.
 */
/** How many waiting events in a community this person may decide on (the badge): the same check as the list's. */
export async function countReviewable(viewer: IUser, communityId: Types.ObjectId): Promise<number> {
  const rows = await Event.find({ communityId, ...awaitingReview() }).select("communityId subcommunityId").limit(500).lean<Pick<IEvent, "communityId" | "subcommunityId">[]>();
  // one permission check per place (the community, or each group), not per event
  const allowed = new Map<string, boolean>();
  let n = 0;
  for (const e of rows) {
    const key = String(e.subcommunityId ?? "");
    if (!allowed.has(key)) allowed.set(key, await canReviewEvent(e, viewer));
    if (allowed.get(key)) n++;
  }
  return n;
}

export async function pendingEventsPage(viewer: IUser, communityId: Types.ObjectId, opts: { limit?: number; after?: string | null } = {}): Promise<{ events: EventDTO[]; nextCursor: string | null }> {
  const limit = opts.limit ?? 20;
  const after = opts.after && Types.ObjectId.isValid(opts.after) ? new Types.ObjectId(opts.after) : null;
  const rows = await Event.find({ communityId, ...awaitingReview(), ...(after ? { _id: { $gt: after } } : {}) }).sort({ _id: 1 }).limit(limit + 1).lean<IEvent[]>();
  const page = rows.slice(0, limit);
  const mine: IEvent[] = [];
  for (const e of page) if (await canReviewEvent(e, viewer)) mine.push(e);
  return { events: await toEvents(mine, viewer), nextCursor: rows.length > limit ? sid(page[page.length - 1]._id) : null };
}

/** Members' events waiting in a community (and its groups) for this owner or admin, oldest first. */
export async function pendingEvents(viewer: IUser, communityId: Types.ObjectId): Promise<EventDTO[]> {
  const rows = await Event.find({ communityId, ...awaitingReview() }).sort({ createdAt: 1 }).limit(100).lean<IEvent[]>();
  const mine: IEvent[] = [];
  for (const e of rows) if (await canReviewEvent(e, viewer)) mine.push(e);
  return toEvents(mine, viewer);
}

/** "Sat 18 Oct, 4:00 PM" in the event's zone, with its name when it isn't Lagos ("… 4:00 PM EST") */
/** "Sat 28 Dec, 7:00 pm"; with no time set (`timeSet` false), the day alone: "Sat 28 Dec" */
export const when = (d: Date, zone?: string | null, timeSet?: boolean | null) =>
  timeSet === false
    ? d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: zone || DEFAULT_ZONE })
    : d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: zone || DEFAULT_ZONE }) + zoneSuffix(d, zone);

/** What an edit changed that someone going would want to know (a new picture, say, isn't worth a notification). */
function whatChanged(event: IEvent, set: Partial<IEvent>): string[] {
  const moved = <T,>(next: T | undefined, now: T) => next !== undefined && (next ?? "") !== (now ?? "");
  const out: string[] = [];
  if (moved(set.title, event.title)) out.push("the name");
  if (moved(set.description, event.description)) out.push("the details");
  if (moved(set.priceNaira, event.priceNaira) || moved(set.currency, event.currency)) out.push("the price");
  if (set.endsAt !== undefined && +new Date(set.endsAt ?? 0) !== +new Date(event.endsAt ?? 0)) out.push("the end time");
  if (moved(set.online, event.online) || moved(set.onlineUrl, event.onlineUrl)) out.push("how to join");
  if (moved(set.ticketUrl, event.ticketUrl) || moved(set.ticketLabel, event.ticketLabel)) out.push("the ticket link");
  if (moved(set.city, event.city) || moved(set.neighborhood, event.neighborhood)) out.push("the area");
  return out;
}

const listOf = (words: string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

export async function updateEvent(viewer: IUser, id: string, patch: z.infer<typeof eventUpdateSchema>): Promise<EventDTO> {
  const event = await loadVisibleEvent(viewer, id);
  if (sid(event.hostId) !== sid(viewer._id)) throw forbidden("Only the host can edit this event.");

  const startsAt = patch.startsAt ?? event.startsAt;
  const endsAt = patch.endsAt === undefined ? event.endsAt : patch.endsAt;
  // the start is only checked when it really moves: an event set further ahead before the limit can still be edited
  validateTimes(startsAt, endsAt, patch.startsAt !== undefined && +patch.startsAt !== +event.startsAt, (patch.timeSet ?? event.timeSet) !== false);

  if (patch.capacity !== undefined && patch.capacity !== null && patch.capacity < event.goingCount) {
    throw new ApiError(422, `${event.goingCount} people are already going — capacity can't go below that.`, {
      errors: { capacity: "Below current attendance" },
    });
  }

  const set: Partial<IEvent> = {};
  if (patch.title !== undefined) set.title = patch.title;
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.interest !== undefined) set.interest = patch.interest as IEvent["interest"];
  assertPlace(patch, false);
  if (patch.country !== undefined) set.country = patch.country;
  if (patch.region !== undefined) set.region = patch.region;
  if (patch.city !== undefined) set.city = patch.city;
  if (patch.online !== undefined) set.online = patch.online;
  if (patch.ticketUrl !== undefined) set.ticketUrl = patch.ticketUrl || null;
  if (patch.ticketLabel !== undefined) set.ticketLabel = patch.ticketLabel;
  if (patch.onlineUrl !== undefined) set.onlineUrl = patch.onlineUrl || null;
  if (patch.online === false) set.onlineUrl = null;
  if (patch.currency !== undefined) set.currency = patch.currency;
  if (patch.neighborhood !== undefined) set.neighborhood = patch.neighborhood;
  if (patch.venue !== undefined) set.venue = patch.venue;
  if (patch.startsAt !== undefined) set.startsAt = patch.startsAt;
  // moved later (or given a time after the morning's "Today"): its reminder goes again before the new start
  if ((patch.startsAt !== undefined && +patch.startsAt !== +event.startsAt && +patch.startsAt > Date.now()) || (patch.timeSet === true && event.timeSet === false)) {
    set.reminderSentAt = null;
    // and the evening-before one, for the new day
    set.eveReminderSentAt = null;
  }
  // new times come with the zone they were typed in (none: an older app, Lagos)
  if (patch.startsAt !== undefined || patch.endsAt !== undefined || patch.timeZone !== undefined) set.timeZone = sentZone(patch.timeZone);
  if (patch.endsAt !== undefined) set.endsAt = patch.endsAt;
  if (patch.priceNaira !== undefined) set.priceNaira = patch.priceNaira;
  if (patch.capacity !== undefined) set.capacity = patch.capacity;
  if (patch.coverImage !== undefined) set.coverImage = patch.coverImage || null;
  if (patch.timeSet !== undefined) set.timeSet = patch.timeSet;
  if (patch.cancelled !== undefined) set.cancelled = patch.cancelled;
  if (patch.streamed !== undefined) {
    if (patch.streamed) {
      const community = event.communityId ? await Community.findById(event.communityId).lean<ICommunity>() : null;
      assertStreamable(community ? { community, sub: event.subcommunityId ? ({} as ISubcommunity) : null } : null);
      Object.assign(set, { online: true, onlineUrl: null, venue: STREAM_VENUE });
    }
    set.streamed = patch.streamed;
  }
  // a live event on Klique is free (Dec 2026, Jonah): turning one on, or saving one, clears any price and ticket link
  if (patch.streamed ?? event.streamed) Object.assign(set, { priceNaira: 0, ticketUrl: null, ticketLabel: "" });
  // an online event with a link is free too (Dec 2026, Jonah): moving one online clears its price
  else if (patch.online ?? event.online) set.priceNaira = 0;

  // a turned-down event the host has fixed goes back to the owners and admins
  const resubmit = event.review === "rejected" && patch.cancelled !== true;
  // paused from suggesting events there: fixing a turned-down one can't send it in again until the pause ends
  if (resubmit && event.communityId) {
    const row = await Membership.findOne({ userId: viewer._id, communityId: event.communityId, subcommunityId: null }).select("eventBan role status").lean<Pick<IMembership, "eventBan" | "role" | "status">>();
    const ban = eventBanOf(row);
    if (ban) {
      const c = await Community.findById(event.communityId).select("name").lean<{ name: string }>();
      throw new ApiError(403, eventBanMessage(ban, c?.name ?? "this community"), { code: "event_ban" });
    }
  }
  if (resubmit) Object.assign(set, { review: "pending", reviewReason: "" });
  await Event.updateOne({ _id: event._id }, set);
  if (resubmit && event.communityId) {
    const community = await Community.findById(event.communityId).lean<ICommunity>();
    const sub = event.subcommunityId ? await Subcommunity.findById(event.subcommunityId).lean<ISubcommunity>() : null;
    if (community) await askReviewers({ ...event, ...set } as IEvent, { community, sub }, viewer);
  }
  // crews disappear a day after the event: follow a new time
  if (set.startsAt !== undefined || set.endsAt !== undefined) await syncCrewExpiry({ _id: event._id, startsAt: (set.startsAt as Date | undefined) ?? event.startsAt, endsAt: set.endsAt !== undefined ? (set.endsAt as Date | null) : event.endsAt });
  if (set.coverImage !== undefined && event.coverImage && !sameFile(event.coverImage, set.coverImage)) deleteUploads([event.coverImage]);

  // People who said they're going hear about a cancellation, a new time or place, or anything else that changed for them.
  const cancelledNow = patch.cancelled === true && !event.cancelled;
  // its ads stop, and their advertisers are told (the host's doing: no refund) (Dec 2026)
  if (cancelledNow) await (await import("./ad-campaigns.service")).stopAdsFor({ eventIds: [event._id] }, "owner", `"${event.title}" was cancelled by its host.`).catch(() => 0);
  const movedNow = !cancelledNow && patch.startsAt !== undefined && +patch.startsAt !== +event.startsAt;
  const placeNow = !cancelledNow && !movedNow && patch.venue !== undefined && patch.venue.trim() !== (event.venue ?? "").trim() && !!patch.venue.trim();
  const placeMoved = movedNow && patch.venue !== undefined && patch.venue.trim() !== (event.venue ?? "").trim() && !!patch.venue.trim();
  if (placeNow) {
    const going = await Rsvp.find({ eventId: event._id, status: "going", userId: { $ne: viewer._id } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
    notify(going.map((g) => g.userId), { title: "New place", body: `${set.title ?? event.title} is now at ${patch.venue}.`, data: { type: "event", id } }, { category: "events", ref: `event:${id}` });
  }
  if (cancelledNow || movedNow) {
    const going = await Rsvp.find({ eventId: event._id, status: "going", userId: { $ne: viewer._id } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
    // cancelled: people in its kliques who didn't say they're going hear it too (their klique is closed now)
    if (cancelledNow) {
      const inKliques = await kliquePeopleNotGoing(event._id, going.map((g) => g.userId), viewer._id);
      if (inKliques.length) notify(inKliques, { title: "Event cancelled", body: `${set.title ?? event.title} has been cancelled, so your klique for it is closed.`, data: { type: "event", id } }, { category: "events", ref: `event:${id}` });
    }
    notify(
      going.map((g) => g.userId),
      cancelledNow
        ? { title: "Event cancelled", body: `${set.title ?? event.title} has been cancelled.`, data: { type: "event", id } }
        : { title: "New time", body: `${set.title ?? event.title} is now ${when(patch.startsAt as Date, (set.timeZone as string | undefined) ?? event.timeZone, (set.timeSet as boolean | undefined) ?? event.timeSet)}${placeMoved ? ` at ${patch.venue}` : ""}.`, data: { type: "event", id } },
      { category: "events", ref: `event:${id}` },
    );
  }
  const edits = cancelledNow || movedNow || placeNow ? [] : whatChanged(event, set);
  if (edits.length) {
    const going = await Rsvp.find({ eventId: event._id, status: "going", userId: { $ne: viewer._id } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
    // a host fixing things a few times: one line in the inbox, one push
    notify(
      going.map((g) => g.userId),
      { title: "Event updated", body: `${set.title ?? event.title}: ${listOf(edits)} changed.`, data: { type: "event", id } },
      { category: "events", ref: `event:${id}`, groupKey: `event-edit:${id}`, pushOnce: true, many: () => `${set.title ?? event.title} has been updated` },
    );
  }
  return getEvent(viewer, id);
}

/** People in the event's kliques who didn't say they're going (those hear it as going): told their klique is off too. */
async function kliquePeopleNotGoing(eventId: Types.ObjectId, going: Types.ObjectId[], viewerId: Types.ObjectId): Promise<Types.ObjectId[]> {
  const told = new Set([...going.map(String), String(viewerId)]);
  const rows = await CrewMember.find({ eventId, status: "active" }).select("userId").lean<{ userId: Types.ObjectId }[]>();
  return [...new Map(rows.filter((r) => !told.has(String(r.userId))).map((r) => [String(r.userId), r.userId])).values()];
}

export async function deleteEvent(viewer: IUser, id: string) {
  const event = await loadVisibleEvent(viewer, id);
  let allowed = sid(event.hostId) === sid(viewer._id);
  // site admins may delete any event (logged)
  const asAdmin = !allowed && isSiteAdmin(viewer);
  allowed ||= asAdmin;

  // Admins of the space the event lives in may remove it too (moderation).
  if (!allowed && event.communityId) {
    const [community, sub] = await Promise.all([
      Community.findById(event.communityId).lean<ICommunity>(),
      event.subcommunityId ? Subcommunity.findById(event.subcommunityId).lean<ISubcommunity>() : null,
    ]);
    if (community) allowed = can(await spaceAccess({ community, sub }, viewer), "manageEvents");
  }
  if (!allowed) throw forbidden("Only the host or a community admin can delete this event.");

  // people going hear that it's gone (unless it was already cancelled, and they were told then)
  const going = event.cancelled || +event.startsAt < Date.now() ? [] : await Rsvp.find({ eventId: event._id, status: "going", userId: { $ne: viewer._id } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
  // its kliques go with it: their people hear so too (before they're deleted, while we can still find them)
  const inKliques = event.cancelled || +event.startsAt < Date.now() ? [] : await kliquePeopleNotGoing(event._id, going.map((g) => g.userId), viewer._id);
  // its ads stop and their advertisers are told: Klique's doing (a site admin) owes the days left back; the host's or the
  // community's own doesn't (Dec 2026)
  await (await import("./ad-campaigns.service")).stopAdsFor({ eventIds: [event._id] }, asAdmin ? "klique" : "owner", asAdmin ? `Klique removed "${event.title}".` : `"${event.title}" was deleted by its host or community.`).catch(() => 0);
  await purgeEvent(event);
  if (inKliques.length) notify(inKliques, { title: "Klique called off", body: `${event.title} was taken down, so your klique for it is off too.`, data: { href: "/kliques" } }, { category: "crews", ref: `event:${sid(event._id)}` });
  emitRemoved(event.communityId, "event", event._id);
  if (going.length) notify(going.map((g) => g.userId), { title: "Event removed", body: `${event.title} was taken down, so it's off.`, data: { href: "/events" } }, { category: "events", ref: `event:${sid(event._id)}` });
  if (sid(event.hostId) !== sid(viewer._id)) await logModDelete(viewer, { communityId: event.communityId, authorId: event.hostId }, "event", event._id, `Event: ${event.title}`);
  return { deleted: true };
}

/** Delete an event with its RSVPs and saves (no permission check: callers do that). */
export async function purgeEvent(event: Pick<IEvent, "_id" | "coverImage">) {
  await Promise.all([Event.deleteOne({ _id: event._id }), Rsvp.deleteMany({ eventId: event._id }), SavedEvent.deleteMany({ eventId: event._id }), purgeCrews({ eventId: event._id })]);
  deleteUploads([event.coverImage]);
}

/* ------------------------------------------------------------------ */
/* RSVP & save                                                         */
/* ------------------------------------------------------------------ */

/** Going to (or saving) a community's event means joining it first: members are who see its events. */
async function assertCanJoinIn(viewer: IUser, event: IEvent, what: string) {
  if (await canSeeEventInFeeds(event, viewer)) return;
  const c = event.communityId ? await Community.findById(event.communityId).select("name").lean<Pick<ICommunity, "name">>() : null;
  throw forbidden(`Join ${c?.name ?? "the community"} to ${what}.`);
}

export async function setRsvp(viewer: IUser, id: string, status: "going" | "interested"): Promise<EventDTO> {
  const event = await loadVisibleEvent(viewer, id);
  await assertCanJoinIn(viewer, event, "RSVP");
  if (event.cancelled) throw conflict("This event was cancelled.");
  if (event.review) throw conflict(event.review === "pending" ? "This event is waiting for an admin to approve it." : "This event wasn't approved.");
  if (eventEnded(event)) throw conflict("This event has already ended.");

  const existing = await Rsvp.findOne({ eventId: event._id, userId: viewer._id }).lean<{ status: string }>();
  if (status === "going" && existing?.status !== "going" && event.capacity !== null && event.goingCount >= event.capacity) {
    throw conflict("This event is full.");
  }

  await Rsvp.updateOne({ eventId: event._id, userId: viewer._id }, { status }, { upsert: true });
  await recountRsvps(event._id);
  // two people taking the last spot at the same moment: the check above passed for both, so the one over the line
  // goes back to how they were and hears it's full (the count is put right again)
  if (status === "going" && existing?.status !== "going" && event.capacity !== null) {
    const now = await Event.findById(event._id).select("goingCount").lean<{ goingCount: number }>();
    if (now && now.goingCount > event.capacity) {
      if (existing) await Rsvp.updateOne({ eventId: event._id, userId: viewer._id }, { status: existing.status });
      else await Rsvp.deleteOne({ eventId: event._id, userId: viewer._id });
      await recountRsvps(event._id);
      throw conflict("This event is full.");
    }
  }
  return getEvent(viewer, id);
}

export async function removeRsvp(viewer: IUser, id: string): Promise<EventDTO> {
  const event = await loadVisibleEvent(viewer, id);
  if (sid(event.hostId) === sid(viewer._id)) throw conflict("You're hosting this one. Cancel the event instead of leaving it.");
  await Rsvp.deleteOne({ eventId: event._id, userId: viewer._id });
  await recountRsvps(event._id);
  return getEvent(viewer, id);
}

export async function setSaved(viewer: IUser, id: string, saved: boolean): Promise<EventDTO> {
  const event = await loadVisibleEvent(viewer, id);
  // not out yet (waiting for approval, or turned down): nothing to save
  if (saved && event.review) throw conflict(event.review === "pending" ? "This event is waiting for an admin to approve it." : "This event wasn't approved.");
  if (saved) await assertCanJoinIn(viewer, event, "save its events");
  if (saved) await SavedEvent.updateOne({ eventId: event._id, userId: viewer._id }, {}, { upsert: true });
  else await SavedEvent.deleteOne({ eventId: event._id, userId: viewer._id });
  return getEvent(viewer, id);
}

const ATTENDEE_PAGE = 24;
const ATTENDEE_SCAN = 60;

/** The event's host, its community's owners and admins, and site admins: they see everyone going. */
async function runsEvent(viewer: IUser, event: IEvent): Promise<boolean> {
  if (sid(event.hostId) === sid(viewer._id) || isSiteAdmin(viewer)) return true;
  if (!event.communityId) return false;
  const [community, sub] = await Promise.all([Community.findById(event.communityId).lean<ICommunity>(), event.subcommunityId ? Subcommunity.findById(event.subcommunityId).lean<ISubcommunity>() : null]);
  return !!community && (await spaceAccess({ community, sub }, viewer)).canManage;
}

/**
 * Counts are public; names only for signed-in viewers and only for people who made attendance public.
 * A page at a time, oldest first: pass the last page's `nextCursor` as `after` to carry on.
 */
export async function getAttendees(viewer: IUser | null, id: string, after?: string | null): Promise<AttendeesDTO> {
  const event = await loadVisibleEvent(viewer, id);
  const base = { goingCount: event.goingCount, interestedCount: event.interestedCount };
  if (!viewer) return { ...base, people: [], namesHidden: event.goingCount > 0, nextCursor: null };

  const hidden = await hiddenUserIds(viewer._id);
  // only the host, the community's owners and admins and site admins see everyone going; anyone else sees the
  // people they know (friends) who are going and show it, and the count
  if (!(await runsEvent(viewer, event))) {
    if (after) return { ...base, people: [], namesHidden: true, limited: true, nextCursor: null };
    const known = [...(await friendIdSet(viewer._id))].filter((id) => !hidden.some((h) => sid(h) === id));
    const goingIds = known.length ? (await Rsvp.find({ eventId: event._id, status: "going", userId: { $in: known.map((id) => new Types.ObjectId(id)) } }).select("userId").lean<{ userId: Types.ObjectId }[]>()).map((r) => r.userId) : [];
    const people = goingIds.length ? [...(await loadBriefs((await User.find({ _id: { $in: goingIds }, attendancePublic: true }).select("_id").limit(200).lean<{ _id: Types.ObjectId }[]>()).map((u) => u._id))).values()] : [];
    return { ...base, people, namesHidden: event.goingCount > people.length, limited: true, nextCursor: null, friends: people.slice(0, 3), friendCount: people.length };
  }
  const rsvps = await Rsvp.find({
    eventId: event._id,
    status: "going",
    userId: { $nin: hidden },
    ...(after && Types.ObjectId.isValid(after) ? { _id: { $gt: new Types.ObjectId(after) } } : {}),
  })
    .sort({ _id: 1 })
    .limit(ATTENDEE_SCAN)
    .select("userId")
    .lean<{ _id: Types.ObjectId; userId: Types.ObjectId }[]>();

  const SELECT = "handle displayName avatarUrl avatarFrame nameEffect plan planUntil email country city";
  const users = await User.find({
    _id: { $in: rsvps.map((r) => r.userId) },
    $or: [{ attendancePublic: true }, { _id: viewer._id }],
  })
    .select(SELECT)
    .lean<IUser[]>();

  const brief = (u: IUser): UserBrief => ({
    id: sid(u._id),
    handle: u.handle,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl,
    avatarFrame: u.avatarFrame ?? null,
    nameEffect: u.nameEffect ?? null,
    country: u.country ?? "NG",
    city: u.city,
  });

  // in the order they said they were going, skipping anyone who keeps it private
  const byId = new Map(users.map((u) => [sid(u._id), u]));
  const showable = rsvps.filter((r) => byId.has(sid(r.userId)));
  const page = showable.slice(0, ATTENDEE_PAGE);
  const lastRead = showable.length > ATTENDEE_PAGE ? page[page.length - 1] : rsvps.length === ATTENDEE_SCAN ? rsvps[rsvps.length - 1] : null;
  const people = page.map((r) => brief(byId.get(sid(r.userId))!));

  // friends going lead the list, wherever they are in it (the first page says who)
  let friendInfo: { friends?: UserBrief[]; friendCount?: number } = {};
  if (!after) {
    const links = await Friendship.find({ status: "accepted", $or: [{ requesterId: viewer._id }, { recipientId: viewer._id }] })
      .select("requesterId recipientId")
      .limit(2000)
      .lean<Pick<IFriendship, "requesterId" | "recipientId">[]>();
    const friendIds = links.map((l) => (sid(l.requesterId) === sid(viewer._id) ? l.recipientId : l.requesterId)).filter((id) => !hidden.some((h) => sid(h) === sid(id)));
    if (friendIds.length) {
      const goingIds = (await Rsvp.find({ eventId: event._id, status: "going", userId: { $in: friendIds } }).select("userId").lean<{ userId: Types.ObjectId }[]>()).map((r) => r.userId);
      const show = { _id: { $in: goingIds }, attendancePublic: true };
      const [count, rows] = await Promise.all([User.countDocuments(show), User.find(show).select(SELECT).limit(3).lean<IUser[]>()]);
      friendInfo = { friends: rows.map(brief), friendCount: count };
    }
  }
  return { ...base, people, namesHidden: event.goingCount > people.length, nextCursor: lastRead ? sid(lastRead._id) : null, ...friendInfo };
}

/* ------------------------------------------------------------------ */
/* Helpers for profile pages                                           */
/* ------------------------------------------------------------------ */

/** Events `userId` hosts that `viewer` is allowed to see. */
export async function hostedEventsOf(viewer: IUser | null, userId: Types.ObjectId, limit = 6): Promise<EventDTO[]> {
  const rows = await Event.find({ $and: [await eventVisibilityFilter(viewer), { hostId: userId, cancelled: false }] })
    .sort({ startsAt: -1 })
    .limit(limit)
    .lean<IEvent[]>();
  return toEvents(rows, viewer);
}

/** Upcoming events `userId` is going to that `viewer` is allowed to see. */
export async function upcomingRsvpEventsOf(viewer: IUser | null, userId: Types.ObjectId, limit = 8): Promise<EventDTO[]> {
  const rsvps = await Rsvp.find({ userId, status: "going" }).select("eventId").lean<{ eventId: Types.ObjectId }[]>();
  if (!rsvps.length) return [];
  const rows = await Event.find({
    $and: [
      await eventVisibilityFilter(viewer),
      { _id: { $in: rsvps.map((r) => r.eventId) }, cancelled: false },
      notOverFilter() as QueryFilter<IEvent>,
    ],
  })
    .sort({ startsAt: 1 })
    .limit(limit)
    .lean<IEvent[]>();
  return toEvents(rows, viewer);
}
