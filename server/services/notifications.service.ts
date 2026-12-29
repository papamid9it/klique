import "server-only";
import { Types } from "mongoose";
import type { IChannel } from "../models/Channel";
import { NOTIFY_CATEGORY_IDS, notifyPrefsOf, type NotifyCategory, type NotifyPrefs } from "@/lib/notifications";
import type { NotificationDTO, Paginated, PendingDTO } from "@/lib/types";
import { Notification, type INotification } from "../models/Notification";
import { User, type IUser } from "../models/User";
import { publish, rtChannel } from "./realtime";
import { loadBriefs } from "../serializers";
import { Crew, CrewMember } from "../models/Crew";
import { Event } from "../models/Event";
import { FeedPost } from "../models/FeedPost";
import { Community } from "../models/Community";
import { Membership } from "../models/Membership";
import { MembershipRequest } from "../models/MembershipRequest";
import { notFound } from "../http/errors";
import { sid } from "./helpers";
import { awaitingReview } from "./review-filter";
import { eventEnded } from "@/lib/event-time";

/**
 * Kept out of the inbox and its counts: "… is live" alerts (push only now; older ones were saved under the group key
 * `live:<community>`), and old award notifications (awards were removed in Dec 2026).
 */
// (and klique chat lines, saved before Dec 2026: klique chat is a phone alert only now, like DMs)
/** old award notifications: their category no longer exists */
const OLD_AWARDS = "gifts" as unknown as NotifyCategory;
const HIDDEN = { groupKey: { $not: /^(live|crew-chat):/ }, category: { $ne: OLD_AWARDS } };

/** The bell: your notification inbox, its unread count, and what you want to hear about. */

/**
 * The bell's number: exactly what the list shows. Unread lines about something gone are cleared first (Dec 2026: a
 * badge with nothing behind it looked stuck), the same check the list makes.
 */
export async function unreadNotificationCount(userId: Types.ObjectId | string): Promise<number> {
  // only what the check needs: this runs whenever the bell refreshes (each new DM or notification refreshes it)
  const unread = await Notification.find({ userId, read: false, ...HIDDEN }).sort({ updatedAt: -1 }).limit(200).select("_id href groupKey count updatedAt").lean<INotification[]>();
  if (!unread.length) return 0;
  // the same unread lines checked a moment ago on this server: no need to look again (a deleted thing shows up within a minute)
  const sig = unread.map((r) => sid(r._id)).join(",");
  const last = checkedUnread.get(sid(userId));
  if (last && last.sig === sig && Date.now() - last.at < 60_000) return unread.length < 200 ? unread.length : Notification.countDocuments({ userId, read: false, ...HIDDEN });
  const gone = await goneLines(userId, unread);
  if (!gone.size) {
    if (checkedUnread.size > 5000) checkedUnread.clear();
    checkedUnread.set(sid(userId), { sig, at: Date.now() });
  }
  if (gone.size) await Notification.deleteMany({ _id: { $in: [...gone].map((id) => unread.find((r) => sid(r._id) === id)!._id) } });
  if (unread.length < 200) return unread.length - gone.size;
  return Notification.countDocuments({ userId, read: false, ...HIDDEN });
}

/** whose unread lines were last found all fine, and when (per server, a minute) */
const checkedUnread = new Map<string, { sig: string; at: number }>();
const ID = "([a-f0-9]{24})";
/**
 * Lines that point at something that's gone, so they'd open to nothing (Dec 2026). Instagram and Reddit do the same: a
 * deleted post's likes vanish from the activity list. Gone means: a klique called off, a post, event or board post
 * deleted, a community or group deleted, a room removed (or the one message a line is about deleted), a chat deleted for
 * yourself after the line came. Lines about you (removed from a group, banned, a request turned down) point at things
 * that still exist, so they stay: they're the message itself.
 */
async function goneLines(userId: Types.ObjectId | string, rows: INotification[]): Promise<Set<string>> {
  const gone = new Set<string>();
  const pick = (re: RegExp) => new Map(rows.flatMap((r) => { const m = re.exec(r.href ?? ""); return m ? [[sid(r._id), m[1]] as const] : []; }));
  const check = async (re: RegExp, alive: (ids: string[]) => Promise<Set<string>>) => {
    const found = pick(re);
    if (!found.size) return;
    const ok = await alive([...new Set(found.values())]);
    for (const [line, id] of found) if (!ok.has(id)) gone.add(line);
  };
  const ids = (xs: unknown[]) => new Set(xs.map(String));
  const oids = (xs: string[]) => xs.filter((x) => /^[a-f0-9]{24}$/.test(x));
  await Promise.all([
    check(new RegExp(`^/kliques/${ID}`), async (x) => ids(await Crew.find({ _id: { $in: oids(x) } }).distinct("_id"))),
    check(new RegExp(`^/p/${ID}`), async (x) => ids(await FeedPost.find({ _id: { $in: oids(x) } }).distinct("_id"))),
    check(new RegExp(`^/events/${ID}`), async (x) => ids(await Event.find({ _id: { $in: oids(x) } }).distinct("_id"))),
    check(new RegExp(`[?&]t=${ID}`), async (x) => ids(await (await import("../models/Topic")).Topic.find({ _id: { $in: oids(x) } }).distinct("_id"))),
    check(/^\/communities\/([^/?#]+)/, async (x) => new Set((await Community.find({ slug: { $in: x } }).select("slug").lean<{ slug: string }[]>()).map((c) => c.slug))),
  ]);
  // a group: "/communities/<slug>?…g=<group>"
  const groups = rows.flatMap((r) => { const m = /^\/communities\/([^/?#]+)\?(?:.*&)?g=([^&#]+)/.exec(r.href ?? ""); return m && !gone.has(sid(r._id)) ? [{ line: sid(r._id), slug: m[1], sub: decodeURIComponent(m[2]) }] : []; });
  if (groups.length) {
    const { Subcommunity } = await import("../models/Subcommunity");
    const cs = await Community.find({ slug: { $in: [...new Set(groups.map((g) => g.slug))] } }).select("_id slug").lean<{ _id: Types.ObjectId; slug: string }[]>();
    const subs = await Subcommunity.find({ communityId: { $in: cs.map((c) => c._id) }, slug: { $in: [...new Set(groups.map((g) => g.sub))] } }).select("communityId slug").lean<{ communityId: Types.ObjectId; slug: string }[]>();
    const slugOf = new Map(cs.map((c) => [sid(c._id), c.slug]));
    const there = new Set(subs.map((x) => `${slugOf.get(sid(x.communityId))}/${x.slug}`));
    for (const g of groups) if (!there.has(`${g.slug}/${g.sub}`)) gone.add(g.line);
  }
  // a room's mentions and replies (grouped by "chat:<room>"): the room removed, or the only message it's about deleted
  const rooms = rows.flatMap((r) => { const m = /^chat:([a-f0-9]{24})$/.exec(r.groupKey ?? ""); return m && !gone.has(sid(r._id)) ? [{ r, room: m[1], msg: /[?&]m=([a-f0-9]{24})/.exec(r.href ?? "")?.[1] }] : []; });
  if (rooms.length) {
    const { Channel, ChannelMessage } = await import("../models/Channel");
    const [roomRows, msgs] = await Promise.all([
      Channel.find({ _id: { $in: [...new Set(rooms.map((x) => x.room))] } }).lean<IChannel[]>(),
      ChannelMessage.find({ _id: { $in: rooms.flatMap((x) => (x.msg ? [x.msg] : [])) }, deletedAt: null }).distinct("_id").then(ids),
    ]);
    // a room they can no longer see (its settings changed, they left a group, lost a role): its lines go too, the same
    // rule as opening it (room-readers); a thread goes by its room
    const parents = new Map((await Channel.find({ _id: { $in: roomRows.flatMap((c) => (c.parentChannelId ? [c.parentChannelId] : [])) } }).lean<IChannel[]>()).map((c) => [sid(c._id), c]));
    const { roomReaders } = await import("./room-readers");
    const sees = new Map<string, boolean>();
    for (const c of roomRows) {
      const parent = c.parentChannelId ? parents.get(sid(c.parentChannelId)) : null;
      if (c.parentChannelId && !parent) { sees.set(sid(c._id), false); continue; }
      const rules = parent ? { ...c, visibility: parent.visibility, overrides: parent.overrides, categoryOverrides: parent.categoryOverrides } : c;
      sees.set(sid(c._id), !!(await roomReaders(rules, { only: [new Types.ObjectId(String(userId))] })).length);
    }
    for (const x of rooms) if (!sees.get(x.room) || (x.msg && (x.r.count ?? 1) <= 1 && !msgs.has(x.msg))) gone.add(sid(x.r._id));
  }
  // a chat: gone, or deleted for yourself after the line came
  const chats = rows.flatMap((r) => { const m = new RegExp(`^/messages/${ID}`).exec(r.href ?? ""); return m && !gone.has(sid(r._id)) ? [{ r, id: m[1] }] : []; });
  if (chats.length) {
    const { Conversation } = await import("../models/Conversation");
    const cs = new Map((await Conversation.find({ _id: { $in: [...new Set(chats.map((x) => x.id))] } }).select("cleared").lean<{ _id: Types.ObjectId; cleared?: Record<string, Date> }[]>()).map((c) => [sid(c._id), c]));
    for (const x of chats) {
      const c = cs.get(x.id);
      const cleared = c?.cleared?.[sid(userId)];
      if (!c || (cleared && +new Date(cleared) >= +x.r.updatedAt)) gone.add(sid(x.r._id));
    }
  }
  return gone;
}

/** Lines with the faces of who did them (one batched lookup for the page). */
async function toDtos(rows: INotification[]): Promise<NotificationDTO[]> {
  // event news: whether the event is over (or called off) by now, so the line stops offering "Going"
  const eventIds = [...new Set(rows.flatMap((n) => (n.action?.kind === "event" ? [n.action.eventId] : [])))];
  const [briefs, events] = await Promise.all([
    loadBriefs(rows.flatMap((n) => n.actorIds ?? [])),
    eventIds.length ? Event.find({ _id: { $in: eventIds } }).select("startsAt endsAt cancelled").lean<{ _id: Types.ObjectId; startsAt: Date; endsAt?: Date | null; cancelled?: boolean }[]>() : Promise.resolve([]),
  ]);
  const over = new Map(events.map((e) => [sid(e._id), e.cancelled ? ("cancelled" as const) : eventEnded(e) ? ("ended" as const) : null]));
  return rows.map((n) => ({
    id: sid(n._id),
    category: n.category,
    title: n.title,
    body: n.body,
    href: n.href,
    count: n.count,
    read: n.read,
    updatedAt: n.updatedAt.toISOString(),
    actors: (n.actorIds ?? []).flatMap((a) => (briefs.has(sid(a)) ? [briefs.get(sid(a))!] : [])),
    image: n.image ?? null,
    action: n.action ?? null,
    ...(n.action?.kind === "event" && over.get(n.action.eventId) ? { eventOver: over.get(n.action.eventId)! } : {}),
  }));
}

const PAGE = 30;

/** Newest first; `before` (an ISO time) pages back; narrow to one kind, or to unread ones. Unread counts per kind come along. */
export async function listNotifications(viewer: IUser, q: { before?: string; category?: string; unread?: boolean } = {}): Promise<Paginated<NotificationDTO> & { unread: number; unreadBy: Record<string, number> }> {
  const rows = await Notification.find({
    userId: viewer._id,
    ...HIDDEN,
    ...(q.before ? { updatedAt: { $lt: new Date(q.before) } } : {}),
    ...(q.category ? { category: q.category as INotification["category"] } : {}),
    ...(q.unread ? { read: false } : {}),
  })
    .sort({ updatedAt: -1 })
    .limit(PAGE + 1)
    .lean<INotification[]>();
  // lines about something that's gone point nowhere: dropped for good (goneLines)
  const gone = await goneLines(viewer._id, rows);
  if (gone.size) {
    await Notification.deleteMany({ _id: { $in: rows.filter((r) => gone.has(sid(r._id))).map((r) => r._id) } });
    rows.splice(0, rows.length, ...rows.filter((r) => !gone.has(sid(r._id))));
  }
  // the per-kind counts on the tabs: older unread lines about gone things cleared first too, so they match the list
  await unreadNotificationCount(viewer._id);
  const by = await Notification.aggregate<{ _id: string; n: number }>([{ $match: { userId: viewer._id, read: false, ...HIDDEN } }, { $group: { _id: "$category", n: { $sum: 1 } } }]);
  const unreadBy = Object.fromEntries(by.map((b) => [b._id, b.n]));
  return { items: await toDtos(rows.slice(0, PAGE)), page: 1, hasMore: rows.length > PAGE, unread: by.reduce((s, b) => s + b.n, 0), unreadBy };
}

/** Mark some (or all) as read. Your other open tabs update their bell too. */
export async function markNotificationsRead(viewer: IUser, input: { ids?: string[]; all?: boolean }) {
  if (input.all) await Notification.updateMany({ userId: viewer._id, read: false }, { $set: { read: true } });
  else if (input.ids?.length) await Notification.updateMany({ userId: viewer._id, _id: { $in: input.ids } }, { $set: { read: true } });
  const unread = await unreadNotificationCount(viewer._id);
  publish([rtChannel.user(viewer._id)], { type: "notify", category: "read", ref: null, inbox: true });
  return { unread };
}

/** Mark one line read or unread again. */
export async function setNotificationRead(viewer: IUser, id: string, read: boolean) {
  const res = await Notification.updateOne({ _id: id, userId: viewer._id }, { $set: { read } });
  if (!res.matchedCount) throw notFound("That notification is gone.");
  publish([rtChannel.user(viewer._id)], { type: "notify", category: "read", ref: null, inbox: true });
  return { read, unread: await unreadNotificationCount(viewer._id) };
}

/** Take a line out of your inbox. */
export async function removeNotification(viewer: IUser, id: string) {
  await Notification.deleteOne({ _id: id, userId: viewer._id });
  publish([rtChannel.user(viewer._id)], { type: "notify", category: "read", ref: null, inbox: true });
  return { removed: true, unread: await unreadNotificationCount(viewer._id) };
}

/** Join requests waiting on you: for crews you host, and for private communities you run. */
export async function pendingForMe(viewer: IUser): Promise<PendingDTO> {
  const [hosting, running] = await Promise.all([
    Crew.find({ hostId: viewer._id, expiresAt: { $gt: new Date() } }).select("_id title area").lean<{ _id: Types.ObjectId; title: string; area: string }[]>(),
    Membership.find({ userId: viewer._id, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] } }).select("communityId").lean<{ communityId: Types.ObjectId }[]>(),
  ]);
  const [crewAsks, communityAsks, communities, , toReview] = await Promise.all([
    hosting.length ? CrewMember.find({ crewId: { $in: hosting.map((c) => c._id) }, status: "pending" }).sort({ createdAt: 1 }).limit(20).lean<{ crewId: Types.ObjectId; userId: Types.ObjectId; message?: string }[]>() : [],
    running.length ? MembershipRequest.find({ communityId: { $in: running.map((m) => m.communityId) }, subcommunityId: null, status: "pending" }).sort({ createdAt: 1 }).limit(20).lean<{ _id: Types.ObjectId; communityId: Types.ObjectId; userId: Types.ObjectId; message: string }[]>() : [],
    running.length ? Community.find({ _id: { $in: running.map((m) => m.communityId) } }).select("slug name").lean<{ _id: Types.ObjectId; slug: string; name: string }[]>() : [],
    [] as { _id: Types.ObjectId; title: string }[],
    running.length ? Event.find({ communityId: { $in: running.map((m) => m.communityId) }, subcommunityId: null, ...awaitingReview() }).sort({ createdAt: 1 }).limit(20).select("title hostId communityId").lean<{ _id: Types.ObjectId; title: string; hostId: Types.ObjectId; communityId: Types.ObjectId }[]>() : [],
  ]);
  const briefs = await loadBriefs([...crewAsks.map((a) => a.userId), ...communityAsks.map((a) => a.userId), ...toReview.map((e) => e.hostId)]);
  const crewById = new Map(hosting.map((c) => [sid(c._id), c]));
  const communityById = new Map(communities.map((c) => [sid(c._id), c]));
  return {
    crewRequests: crewAsks.flatMap((a) => {
      const crew = crewById.get(sid(a.crewId));
      const user = briefs.get(sid(a.userId));
      return crew && user ? [{ crewId: sid(crew._id), area: crew.area, eventTitle: crew.title, user, message: a.message ?? "" }] : [];
    }),
    communityRequests: communityAsks.flatMap((a) => {
      const c = communityById.get(sid(a.communityId));
      const user = briefs.get(sid(a.userId));
      return c && user ? [{ slug: c.slug, communityName: c.name, requestId: sid(a._id), user, message: a.message }] : [];
    }),
    eventReviews: toReview.flatMap((e) => {
      const c = communityById.get(sid(e.communityId));
      const user = briefs.get(sid(e.hostId));
      return c && user ? [{ eventId: sid(e._id), title: e.title, communityName: c.name, user }] : [];
    }),
  };
}

export function getNotifyPrefs(viewer: IUser): NotifyPrefs {
  return notifyPrefsOf(viewer.notifyPrefs);
}

export async function updateNotifyPrefs(viewer: IUser, patch: Partial<Record<string, { inApp?: boolean; push?: boolean }>>): Promise<NotifyPrefs> {
  const next = notifyPrefsOf(viewer.notifyPrefs);
  for (const id of NOTIFY_CATEGORY_IDS) {
    const p = patch[id];
    if (!p) continue;
    if (typeof p.inApp === "boolean") next[id].inApp = p.inApp;
    if (typeof p.push === "boolean") next[id].push = p.push;
  }
  await User.updateOne({ _id: viewer._id }, { $set: { notifyPrefs: next } });
  return notifyPrefsOf(next);
}
