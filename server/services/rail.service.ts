import type { Types } from "mongoose";
import { clipKeepingEmoji } from "@/lib/emoji-tokens";
import { mediaWord } from "./replies";
import type { MyCommunityDTO } from "@/lib/types";
import { Channel, ChannelMember, ChannelMessage, ChannelRead, type IChannel, type IChannelRead } from "../models/Channel";
import { Community, type ICommunity } from "../models/Community";
import { Membership, type IMembership } from "../models/Membership";
import { LiveStream } from "../models/Live";
import type { IUser } from "../models/User";
import { channelVisibleToRole, groupPowersOf, rolePowers } from "../policies/access";
import { CommunityRole, type ICommunityRole } from "../models/CommunityRole";
import { Crew, CrewMember } from "../models/Crew";
import { crewUnreadCounts } from "./crews.service";
import { sid } from "./helpers";
import { isKlique } from "./klique-id";
import { loadBriefs } from "../serializers";
import { hiddenUserIds } from "./blocks";
import { threadMentions } from "./thread-mentions";
import { stripFormat } from "@/lib/textFormat";
import { Event } from "../models/Event";
import { Topic } from "../models/Topic";

const ZERO = "000000000000000000000000";

/**
 * The communities in the switcher rail: everything you're a member of, with whether anything is
 * unread and how many unread messages tag you. Each channel is checked against the role you hold
 * in ITS space, so a staff room or a private channel you're not in never lights up your rail.
 */
/** the most memberships the side rail ever reads (communities and their groups; plans allow 200 joined plus 25 owned) */
const RAIL_MAX = 1000;

export async function myCommunities(viewer: IUser): Promise<MyCommunityDTO[]> {
  // never unbounded: joining is capped by plan (Pro 200, plus the ones you own); this is the hard stop, oldest first as before
  const memberships = await Membership.find({ userId: viewer._id, status: "active" }).sort({ _id: 1 }).limit(RAIL_MAX).lean<IMembership[]>();
  const parentRole = new Map<string, IMembership["role"]>();
  const groupRole = new Map<string, IMembership["role"]>();
  for (const m of memberships) {
    if (m.subcommunityId) groupRole.set(sid(m.subcommunityId), m.role);
    else parentRole.set(sid(m.communityId), m.role);
  }
  if (!parentRole.size) return [];

  const ids = [...parentRole.keys()];
  // eslint-disable-next-line prefer-const
  let [communities, channels, reads, guest, lives] = await Promise.all([
    Community.find({ _id: { $in: ids } }).lean<ICommunity[]>(),
    Channel.find({ communityId: { $in: ids }, topicId: null, parentChannelId: null }).select("communityId subcommunityId name visibility overrides categoryOverrides lastMessageId lastMessageAt").lean<IChannel[]>(),
    ChannelRead.find({ userId: viewer._id, communityId: { $in: ids } }).lean<IChannelRead[]>(),
    ChannelMember.find({ userId: viewer._id, communityId: { $in: ids } }).select("channelId").lean<{ channelId: Types.ObjectId }[]>(),
    // who's live right now (a ring and LIVE on the community in your lists)
    LiveStream.find({ communityId: { $in: ids }, status: "live" }).select("_id communityId hostId").lean<{ _id: Types.ObjectId; communityId: Types.ObjectId; hostId: Types.ObjectId }[]>(),
  ]);
  // only streams that are really still on: one whose phone went quiet (closed without ending) is ended here (Dec 2026:
  // Home kept showing LIVE long after)
  lives = await (await import("./live.service")).stillLive(lives);
  const liveIn = new Set(lives.map((l) => sid(l.communityId)));
  const readBy = new Map(reads.map((r) => [sid(r.channelId), r.lastReadMessageId ? sid(r.lastReadMessageId) : null]));
  const mutedChannels = new Set(reads.filter((r) => r.muted).map((r) => sid(r.channelId)));
  // a muted group (Dec 2026): its rooms count as muted ones
  const mutedGroups = new Set(memberships.filter((m) => m.muted && m.subcommunityId).map((m) => sid(m.subcommunityId!)));
  for (const ch of channels) if (ch.subcommunityId && mutedGroups.has(sid(ch.subcommunityId))) mutedChannels.add(sid(ch._id));
  const mutedCommunities = new Set(memberships.filter((m) => m.muted && !m.subcommunityId).map((m) => sid(m.communityId)));
  const guestOf = new Set(guest.map((g) => sid(g.channelId)));

  const byCommunity = new Map<string, { unread: IChannel[]; last: Date | null; crewUnread?: boolean; lastChannel?: IChannel }>();
  for (const c of communities) byCommunity.set(sid(c._id), { unread: [], last: null });
  // what each community's roles let them do (staff rooms, and rooms for picked roles), the same rule as opening a room
  const held = memberships.filter((m) => !m.subcommunityId && m.roleIds?.length);
  const roleRows = held.length ? await CommunityRole.find({ _id: { $in: held.flatMap((m) => m.roleIds ?? []) } }).select("_id communityId position permissions").lean<Pick<ICommunityRole, "_id" | "communityId" | "position" | "permissions">[]>() : [];
  const factsIn = new Map(memberships.filter((m) => !m.subcommunityId).map((m) => {
    const mine = roleRows.filter((r) => sid(r.communityId) === sid(m.communityId) && (m.roleIds ?? []).some((id) => sid(id) === sid(r._id)));
    const p = rolePowers(m.role, mine);
    return [sid(m.communityId), { perms: p.perms as string[], roleIds: p.roleIds }];
  }));
  // the rooms you can see (their threads' mentions count too)
  const seen: IChannel[] = [];
  const groupRow = new Map(memberships.filter((m) => m.subcommunityId).map((m) => [sid(m.subcommunityId!), m]));
  for (const ch of channels) {
    const role = ch.subcommunityId ? (groupRole.get(sid(ch.subcommunityId)) ?? null) : (parentRole.get(sid(ch.communityId)) ?? null);
    const base = factsIn.get(sid(ch.communityId)) ?? { perms: [], roleIds: [] };
    const overseer = !!ch.subcommunityId && ["owner", "admin"].includes(parentRole.get(sid(ch.communityId)) ?? "");
    const facts = ch.subcommunityId ? { ...base, perms: [...base.perms, ...groupPowersOf(groupRow.get(sid(ch.subcommunityId)))] } : base;
    if (!channelVisibleToRole(ch, overseer && role ? "admin" : role, guestOf.has(sid(ch._id)), facts)) continue;
    const slot = byCommunity.get(sid(ch.communityId));
    if (!slot) continue;
    if (ch.lastMessageAt && (!slot.last || ch.lastMessageAt > slot.last)) {
      slot.last = ch.lastMessageAt;
      // the room (of the main community) the latest message is in: its preview shows in your list
      if (!ch.subcommunityId && ch.lastMessageId) slot.lastChannel = ch;
    }
    seen.push(ch);
    const last = ch.lastMessageId ? sid(ch.lastMessageId) : null;
    const read = readBy.get(sid(ch._id));
    if (last && (!read || last > read)) slot.unread.push(ch);
  }

  // Unread @mentions and unread message counts (both capped), only for channels that actually have unread.
  const mentionTotals = new Map<string, number>();
  const unreadTotals = new Map<string, number>();
  const mentionIn = new Map<string, string>();
  const add = (m: Map<string, number>, k: string, n: number) => n && m.set(k, (m.get(k) ?? 0) + n);
  const toCount = [...byCommunity.values()].flatMap((v) => v.unread).slice(0, 60);
  // what the rooms show: not your own messages, and not those of someone blocked either way (the rooms hide them)
  const notThem = { $nin: [viewer._id, ...(toCount.length || seen.length ? await hiddenUserIds(viewer._id) : [])] };
  // @everyone counts as a mention, the same as inside the community (its rooms' @ counts), unless you suppress it there
  const quietIn = new Set(memberships.filter((m) => !m.subcommunityId && m.suppressEveryone).map((m) => sid(m.communityId)));
  await Promise.all(
    toCount.map(async (ch) => {
      const after = readBy.get(sid(ch._id)) ?? ZERO;
      const [n, u] = await Promise.all([
        ChannelMessage.countDocuments({ channelId: ch._id, ...(quietIn.has(sid(ch.communityId)) ? { mentions: viewer._id } : { $or: [{ mentions: viewer._id }, { massMention: "everyone" }] }), authorId: notThem, deletedAt: null, _id: { $gt: after } }, { limit: 100 }),
        ChannelMessage.countDocuments({ channelId: ch._id, authorId: notThem, deletedAt: null, _id: { $gt: after } }, { limit: 100 }),
      ]);
      add(mentionTotals, sid(ch.communityId), n);
      // where you were mentioned, for the list's line ("You were mentioned in #picks")
      if (n && !mentionIn.has(sid(ch.communityId))) mentionIn.set(sid(ch.communityId), ch.name);
      // muted: only an @mention still counts
      if (!mutedChannels.has(sid(ch._id))) add(unreadTotals, sid(ch.communityId), u);
    }),
  );
  // mentions in threads you haven't read, on their room's community (Dec 2026, like Discord)
  const inThreads = await threadMentions(viewer._id, seen, (id) => readBy.get(id), notThem, (id) => quietIn.has(id));
  const roomOf = new Map(seen.map((ch) => [sid(ch._id), ch]));
  for (const [id, n] of inThreads) {
    const ch = roomOf.get(id);
    if (!ch) continue;
    add(mentionTotals, sid(ch.communityId), n);
    if (!mentionIn.has(sid(ch.communityId))) mentionIn.set(sid(ch.communityId), ch.name);
  }
  // ...and your crews' chats there
  const inCrews = await CrewMember.find({ userId: viewer._id, status: "active" }).select("crewId").lean<{ crewId: Types.ObjectId }[]>();
  if (inCrews.length) {
    const crews = await Crew.find({ _id: { $in: inCrews.map((r) => r.crewId) }, communityId: { $in: ids } }).select("communityId").lean<{ _id: Types.ObjectId; communityId: Types.ObjectId }[]>();
    const counts = await crewUnreadCounts(viewer._id, crews.map((c) => c._id));
    for (const c of crews) {
      const n = counts.get(sid(c._id)) ?? 0;
      add(unreadTotals, sid(c.communityId), n);
      const slot = byCommunity.get(sid(c.communityId));
      if (n && slot) slot.crewUnread = true;
    }
  }

  // One line per community for the list (Dec 2026, like a chat list), most important first: an unread mention, someone
  // live, then the newest of its last chat message (rooms you can read only), a new event or a new board post. A
  // handful of queries for the whole list, never one per community.
  const since = new Date(Date.now() - 14 * 86_400_000);
  const lastIds = [...byCommunity.values()].flatMap((v) => (v.lastChannel?.lastMessageId ? [v.lastChannel.lastMessageId] : []));
  const [lastRows, events, topics, hidden] = await Promise.all([
    lastIds.length ? ChannelMessage.find({ _id: { $in: lastIds }, deletedAt: null }).select("_id channelId authorId body images sticker webhook createdAt").lean<{ _id: Types.ObjectId; channelId: Types.ObjectId; authorId?: Types.ObjectId | null; body?: string; images?: string[]; sticker?: string | null; webhook?: { name?: string } | null; createdAt: Date }[]>() : [],
    Event.find({ communityId: { $in: ids }, subcommunityId: null, review: null, cancelled: { $ne: true }, createdAt: { $gte: since } }).select("communityId title createdAt").sort({ createdAt: -1 }).limit(300).lean<{ communityId: Types.ObjectId; title: string; createdAt: Date }[]>(),
    Topic.find({ communityId: { $in: ids }, createdAt: { $gte: since } }).select("communityId title createdAt").sort({ createdAt: -1 }).limit(300).lean<{ communityId: Types.ObjectId; title: string; createdAt: Date }[]>(),
    hiddenUserIds(viewer._id),
  ]);
  const hiddenSet = new Set(hidden.map(sid));
  const briefs = await loadBriefs([...lastRows.flatMap((r) => (r.authorId ? [r.authorId] : [])), ...lives.map((l) => l.hostId)]);
  const firstName = (id: Types.ObjectId) => (sid(id) === sid(viewer._id) ? "You" : (briefs.get(sid(id))?.displayName.split(" ")[0] ?? "Someone"));
  const lastByChannel = new Map(lastRows.map((r) => [sid(r.channelId), r]));
  const newestEvent = new Map<string, { title: string; createdAt: Date }>();
  for (const e of events) if (!newestEvent.has(sid(e.communityId))) newestEvent.set(sid(e.communityId), e);
  const newestTopic = new Map<string, { title: string; createdAt: Date }>();
  for (const x of topics) if (!newestTopic.has(sid(x.communityId))) newestTopic.set(sid(x.communityId), x);
  const liveHost = new Map(lives.map((l) => [sid(l.communityId), l.hostId]));
  // a custom emoji is never cut in half (the list shows it as a picture)
  const clip = (t: string) => clipKeepingEmoji(t, 80);
  const previewFor = (communityId: string, slot: { lastChannel?: IChannel }): MyCommunityDTO["preview"] => {
    const mentioned = mentionIn.get(communityId);
    if (mentioned) return { kind: "mention", channelName: mentioned, text: `You were mentioned in #${mentioned}`, at: null };
    const host = liveHost.get(communityId);
    if (host) return { kind: "live", authorName: firstName(host), text: `${firstName(host) === "You" ? "You're" : `${firstName(host)} is`} live`, at: null };
    const options: NonNullable<MyCommunityDTO["preview"]>[] = [];
    const r = slot.lastChannel ? lastByChannel.get(sid(slot.lastChannel._id)) : undefined;
    if (slot.lastChannel && r && !(r.authorId && hiddenSet.has(sid(r.authorId)))) {
      const text = stripFormat(r.body ?? "").replace(/\s+/g, " ").trim() || (r.images?.length ? mediaWord(r.images) : r.sticker ? "Sticker" : "");
      if (text) options.push({ kind: "message", channelName: slot.lastChannel.name, authorName: r.authorId ? firstName(r.authorId) : (r.webhook?.name ?? "Bot"), text: clip(text), at: r.createdAt.toISOString() });
    }
    const ev = newestEvent.get(communityId);
    if (ev) options.push({ kind: "event", text: clip(`New event: ${ev.title}`), at: ev.createdAt.toISOString() });
    const tp = newestTopic.get(communityId);
    if (tp) options.push({ kind: "board", channelName: "board", text: clip(tp.title), at: tp.createdAt.toISOString() });
    return options.sort((x, y) => (y.at ?? "").localeCompare(x.at ?? ""))[0] ?? null;
  };

  const pinned = new Set((viewer.pins?.communities ?? []).map(sid));
  // Klique HQ while nobody may leave it (Admin → System)
  const hqLocked = (await (await import("./hq-setting")).hqSetting()).locked;
  return communities
    .map((c): MyCommunityDTO => {
      const slot = byCommunity.get(sid(c._id))!;
      return {
        id: sid(c._id),
        slug: c.slug,
        name: c.name,
        interest: c.interest,
        coverImage: c.coverImage,
        privacy: c.privacy,
        verified: !!c.verified || !!c.official,
        role: parentRole.get(sid(c._id))!,
        ...(hqLocked && isKlique(c) ? { noLeave: true } : {}),
        // new for you only when someone else wrote something you haven't seen (Dec 2026): your own last message, or a room
        // you've never opened that has nothing new from others, no longer makes it look unread with no count
        unread: !mutedCommunities.has(sid(c._id)) && ((unreadTotals.get(sid(c._id)) ?? 0) > 0 || (mentionTotals.get(sid(c._id)) ?? 0) > 0),
        unreadCount: mutedCommunities.has(sid(c._id)) ? 0 : Math.min(100, unreadTotals.get(sid(c._id)) ?? 0),
        ...(mutedCommunities.has(sid(c._id)) ? { muted: true } : {}),
        ...(pinned.has(sid(c._id)) ? { pinned: true } : {}),
        ...(liveIn.has(sid(c._id)) ? { live: true } : {}),
        mentions: Math.min(100, mentionTotals.get(sid(c._id)) ?? 0),
        lastActivityAt: (slot.last ?? null)?.toISOString() ?? null,
        preview: previewFor(sid(c._id), slot),
      };
    })
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || Number(b.mentions > 0) - Number(a.mentions > 0) || Number(b.unread) - Number(a.unread) || (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? "") || a.name.localeCompare(b.name));
}
