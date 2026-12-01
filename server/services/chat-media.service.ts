import "server-only";
import { Types } from "mongoose";
import type { UserBrief } from "@/lib/types";
import { ChannelMessage, type IChannelMessage } from "../models/Channel";
import { Message, type IMessage } from "../models/Message";
import type { IUser } from "../models/User";
import { badRequest, forbidden } from "../http/errors";
import { assertCanView } from "../policies/access";
import { loadBriefs } from "../serializers";
import { hiddenUserIds } from "./blocks";
import { listChannels } from "./channels.service";
import { sid } from "./helpers";
import { loadMyConversation } from "./messaging.service";
import { resolveSpaceFor } from "./spaces.service";

/**
 * The pictures and links shared in chat (Nov 2026: a community's details, and a DM's or group's info, like WhatsApp's
 * "Media, links and docs"). Members only; newest first; paged with `before` (the last item's time). Only addresses
 * and who and when: the app loads a picture only when it's tapped.
 */

const PAGE = 60;
const LINK = /https?:\/\/[^\s<>()]+/gi;

export type ChatMediaKind = "media" | "links";
export interface ChatMediaItemDTO {
  /** the message it's in, and (communities) its chat room */
  messageId: string;
  channelId: string | null;
  channelName: string | null;
  kind: "image" | "link";
  url: string;
  author: UserBrief | null;
  at: string;
}
export interface ChatMediaPageDTO {
  items: ChatMediaItemDTO[];
  /** pass as `before` for the next page; null at the end */
  next: string | null;
  /** how many messages with pictures, and with links (first page only) */
  counts?: { media: number; links: number };
  /** the rooms it can be narrowed to (communities, first page only) */
  channels?: { id: string; name: string }[];
}

function flatten<T extends { _id: Types.ObjectId; images?: string[]; body?: string; createdAt: Date }>(rows: T[], kind: ChatMediaKind, authorOf: (r: T) => Types.ObjectId | null, roomOf: (r: T) => { id: string; name: string } | null, briefs: Map<string, UserBrief>): ChatMediaItemDTO[] {
  return rows.flatMap((r): ChatMediaItemDTO[] => {
    const a = authorOf(r);
    const room = roomOf(r);
    const base = { messageId: sid(r._id), channelId: room?.id ?? null, channelName: room?.name ?? null, author: a ? (briefs.get(sid(a)) ?? null) : null, at: r.createdAt.toISOString() };
    if (kind === "media") return (r.images ?? []).map((url) => ({ ...base, kind: "image" as const, url }));
    return [...new Set((r.body ?? "").match(LINK) ?? [])].map((url) => ({ ...base, kind: "link" as const, url: url.replace(/[.,!?)]+$/, "") }));
  });
}

const kindFilter = (kind: ChatMediaKind) => (kind === "media" ? { "images.0": { $exists: true } } : { body: { $regex: "https?://", $options: "i" } });
const beforeFilter = (before?: string | null) => {
  if (!before) return {};
  const d = new Date(before);
  if (Number.isNaN(+d)) throw badRequest("That page doesn't look right.");
  return { createdAt: { $lt: d } };
};

/** A community's (or one of its rooms') pictures or links, from the rooms the viewer can read. */
export async function communityChatMedia(viewer: IUser, slug: string, opts: { kind: ChatMediaKind; channel?: string | null; before?: string | null }): Promise<ChatMediaPageDTO> {
  const { space, access } = await resolveSpaceFor(viewer, slug);
  assertCanView(access, "this community");
  if (!access.isMember && !access.canModerate) throw forbidden("Join to see what's shared here.");
  const listed = await listChannels(viewer, space, access);
  const rooms = listed.channels.filter((c) => c.type !== "voice").map((c) => ({ id: c.id, name: c.name, slug: c.slug }));
  const chosen = opts.channel ? rooms.filter((r) => r.slug === opts.channel || r.id === opts.channel) : rooms;
  if (!chosen.length) return { items: [], next: null, ...(opts.before ? {} : { counts: { media: 0, links: 0 }, channels: rooms.map(({ id, name }) => ({ id, name })) }) };
  const ids = chosen.map((r) => new Types.ObjectId(r.id));
  const hidden = await hiddenUserIds(viewer._id);
  const base = { channelId: { $in: ids }, deletedAt: null, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) };
  const rows = await ChannelMessage.find({ ...base, ...kindFilter(opts.kind), ...beforeFilter(opts.before) }).select("_id channelId authorId images body createdAt").sort({ createdAt: -1 }).limit(PAGE + 1).lean<IChannelMessage[]>();
  const page = rows.slice(0, PAGE);
  const briefs = await loadBriefs(page.map((r) => r.authorId).filter(Boolean));
  const roomName = new Map(rooms.map((r) => [r.id, r]));
  const items = flatten(page, opts.kind, (r) => r.authorId ?? null, (r) => {
    const room = roomName.get(sid(r.channelId));
    return room ? { id: room.id, name: room.name } : null;
  }, briefs);
  const first = !opts.before;
  const [media, links] = first ? await Promise.all([ChannelMessage.countDocuments({ ...base, ...kindFilter("media") }), ChannelMessage.countDocuments({ ...base, ...kindFilter("links") })]) : [0, 0];
  return {
    items,
    next: rows.length > PAGE ? page[page.length - 1].createdAt.toISOString() : null,
    ...(first ? { counts: { media, links }, channels: rooms.map(({ id, name }) => ({ id, name })) } : {}),
  };
}

/** A DM's or group chat's pictures or links (its own members only). */
export async function conversationMedia(viewer: IUser, id: string, opts: { kind: ChatMediaKind; before?: string | null }): Promise<ChatMediaPageDTO> {
  const convo = await loadMyConversation(viewer, id);
  const base = { conversationId: convo._id, deletedAt: null };
  const rows = await Message.find({ ...base, ...kindFilter(opts.kind), ...beforeFilter(opts.before) }).select("_id senderId images body createdAt").sort({ createdAt: -1 }).limit(PAGE + 1).lean<IMessage[]>();
  const page = rows.slice(0, PAGE);
  const briefs = await loadBriefs(page.map((r) => r.senderId));
  const items = flatten(page, opts.kind, (r) => r.senderId, () => null, briefs);
  const first = !opts.before;
  const [media, links] = first ? await Promise.all([Message.countDocuments({ ...base, ...kindFilter("media") }), Message.countDocuments({ ...base, ...kindFilter("links") })]) : [0, 0];
  return { items, next: rows.length > PAGE ? page[page.length - 1].createdAt.toISOString() : null, ...(first ? { counts: { media, links } } : {}) };
}
