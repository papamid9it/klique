import "server-only";
import { Types } from "mongoose";
import type { ChatMediaItemDTO, ChatMediaKind, ChatMediaPageDTO, UserBrief } from "@/lib/types";
import { ChannelMessage, type IChannelMessage } from "../models/Channel";
import { Message, type IMessage } from "../models/Message";
import type { IUser } from "../models/User";
import { badRequest, forbidden } from "../http/errors";
import { assertCanView } from "../policies/access";
import { loadBriefs } from "../serializers";
import { hiddenUserIds } from "./blocks";
import { listChannels } from "./channels.service";
import { sid } from "./helpers";
import { clearedFor, loadMyConversation } from "./messaging.service";
import { resolveSpaceFor } from "./spaces.service";
import { linkMatches } from "@/lib/automod";

/**
 * The pictures and links shared in chat (Nov 2026: a community's details, and a DM's or group's info, like WhatsApp's
 * "Media, links and docs"). Members only; newest first; paged with `before` (the last item's time). Only addresses
 * and who and when: the app loads a picture only when it's tapped.
 */

const PAGE = 60;
/** messages read to count links: a body is short, but a busy space's whole history isn't needed for a count */
const LINK_COUNT_SCAN = 5000;

export type { ChatMediaKind, ChatMediaItemDTO, ChatMediaPageDTO } from "@/lib/types";

function flatten<T extends { _id: Types.ObjectId; images?: string[]; body?: string; createdAt: Date }>(rows: T[], kind: ChatMediaKind, authorOf: (r: T) => Types.ObjectId | null, roomOf: (r: T) => { id: string; name: string } | null, briefs: Map<string, UserBrief>): ChatMediaItemDTO[] {
  return rows.flatMap((r): ChatMediaItemDTO[] => {
    const a = authorOf(r);
    const room = roomOf(r);
    const base = { messageId: sid(r._id), channelId: room?.id ?? null, channelName: room?.name ?? null, author: a ? (briefs.get(sid(a)) ?? null) : null, at: r.createdAt.toISOString() };
    if (kind === "media") return (r.images ?? []).map((url) => ({ ...base, kind: "image" as const, url }));
    // the one link rule (lib/automod linkMatches): "google.com" and "www.x.com" too, as https://
    return [...new Set(linkMatches(r.body ?? "").map((l) => l.url))].map((url) => ({ ...base, kind: "link" as const, url }));
  });
}

// voice notes aren't pictures: they're left out of Media (they ride alone in a message's pictures, under /voice/)
// links: anything that could hold one (a dot between letters); linkMatches then decides, so "e.g." finds no link
const kindFilter = (kind: ChatMediaKind) => (kind === "media" ? { "images.0": { $exists: true, $not: /\/voice\// } } : { body: { $regex: "[a-z0-9-]\\.[a-z]{2,}", $options: "i" } });

/**
 * How many pictures and videos, and how many links (Dec 2026: it counted messages, so an album of 7 photos sent as one
 * message counted 1). Pictures are summed on the database; links are found in the messages' words by the same rule as
 * the list.
 */
async function countShared(model: typeof ChannelMessage | typeof Message, base: Record<string, unknown>): Promise<{ media: number; links: number }> {
  const [m] = await (model as typeof Message).aggregate<{ n: number }>([{ $match: { ...base, ...kindFilter("media") } }, { $group: { _id: null, n: { $sum: { $size: "$images" } } } }]);
  const bodies = await (model as typeof Message).find({ ...base, ...kindFilter("links") }).select("body").sort({ createdAt: -1 }).limit(LINK_COUNT_SCAN).lean<{ body?: string }[]>();
  const links = bodies.reduce((n, b) => n + new Set(linkMatches(b.body ?? "").map((l) => l.url)).size, 0);
  return { media: m?.n ?? 0, links };
}
const beforeFilter = (before?: string | null) => {
  if (!before) return {};
  const d = new Date(before);
  if (Number.isNaN(+d)) throw badRequest("That page doesn't look right.");
  return { createdAt: { $lt: d } };
};

/** A community's (or one of its rooms') pictures or links, from the rooms the viewer can read. */
export async function communityChatMedia(viewer: IUser, slug: string, opts: { kind: ChatMediaKind; channel?: string | null; before?: string | null; sub?: string | null }): Promise<ChatMediaPageDTO> {
  // `sub`: one of its groups (Dec 2026): that group's own rooms only. A community's never include its groups' rooms
  // (listChannels gives a space's own rooms), nor threads, board posts or feed posts
  const { space, access } = await resolveSpaceFor(viewer, slug, opts.sub ?? undefined);
  assertCanView(access, opts.sub ? "this group" : "this community");
  if (!access.isMember && !access.canModerate) throw forbidden("Join to see what's shared here.");
  const listed = await listChannels(viewer, space, access);
  const rooms = listed.channels.filter((c) => c.type !== "voice").map((c) => ({ id: c.id, name: c.name, slug: c.slug }));
  const chosen = opts.channel ? rooms.filter((r) => r.slug === opts.channel || r.id === opts.channel) : rooms;
  if (!chosen.length) return { items: [], next: null, ...(opts.before ? {} : { counts: { media: 0, links: 0 }, channels: rooms.map(({ id, name }) => ({ id, name })) }) };
  const ids = chosen.map((r) => new Types.ObjectId(r.id));
  const hidden = await hiddenUserIds(viewer._id);
  // (not one hidden while Klique looks at a report about it: Dec 2026, the Media tab still showed those)
  const base = { channelId: { $in: ids }, deletedAt: null, hiddenAt: null, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) };
  const rows = await ChannelMessage.find({ ...base, ...kindFilter(opts.kind), ...beforeFilter(opts.before) }).select("_id channelId authorId images body createdAt").sort({ createdAt: -1 }).limit(PAGE + 1).lean<IChannelMessage[]>();
  const page = rows.slice(0, PAGE);
  const briefs = await loadBriefs(page.map((r) => r.authorId).filter(Boolean));
  const roomName = new Map(rooms.map((r) => [r.id, r]));
  const items = flatten(page, opts.kind, (r) => r.authorId ?? null, (r) => {
    const room = roomName.get(sid(r.channelId));
    return room ? { id: room.id, name: room.name } : null;
  }, briefs);
  const first = !opts.before;
  const { media, links } = first ? await countShared(ChannelMessage, base) : { media: 0, links: 0 };
  return {
    items,
    next: rows.length > PAGE ? page[page.length - 1].createdAt.toISOString() : null,
    ...(first ? { counts: { media, links }, channels: rooms.map(({ id, name }) => ({ id, name })) } : {}),
  };
}

/** A DM's or group chat's pictures or links (its own members only). */
export async function conversationMedia(viewer: IUser, id: string, opts: { kind: ChatMediaKind; before?: string | null }): Promise<ChatMediaPageDTO> {
  const convo = await loadMyConversation(viewer, id);
  const cleared = clearedFor(convo, viewer._id);
  const base = { conversationId: convo._id, deletedAt: null, hiddenAt: null, ...(cleared ? { createdAt: { $gt: cleared } } : {}) };
  const rows = await Message.find({ ...base, ...kindFilter(opts.kind), ...beforeFilter(opts.before) }).select("_id senderId images body createdAt").sort({ createdAt: -1 }).limit(PAGE + 1).lean<IMessage[]>();
  const page = rows.slice(0, PAGE);
  const briefs = await loadBriefs(page.map((r) => r.senderId));
  const items = flatten(page, opts.kind, (r) => r.senderId, () => null, briefs);
  const first = !opts.before;
  const { media, links } = first ? await countShared(Message, base) : { media: 0, links: 0 };
  return { items, next: rows.length > PAGE ? page[page.length - 1].createdAt.toISOString() : null, ...(first ? { counts: { media, links } } : {}) };
}
