import { liveOwnEmbeds } from "./link-previews.service";
import { previewWithPost } from "@/lib/post-link";
import { sharedLineOnSend, withSharedPosts } from "./shared-post.service";
import { after } from "next/server";
import { previewLinks } from "@/lib/embed-links";
import { previewFor } from "./unfurl.service";
import type { LinkPreviewDTO } from "@/lib/types";
import { stripFormat } from "@/lib/textFormat";
import { Types } from "mongoose";
import { deleteUploads } from "./media.service";
import { assertStickerUrl, noteStickerUse } from "./stickers.service";
import { createPoll, deletePoll, pollPreview } from "./polls.service";
import type { pollInput } from "../validators/schemas";
import type { z } from "zod";
import type { ChatPinDTO, ConversationDetailDTO, ConversationDTO, MentionDTO, MessageDTO, MessagingEligibility } from "@/lib/types";
import { extractMentionHandles } from "@/lib/mentions";
import { Poll } from "../models/Poll";
import { ApiError, badRequest, forbidden, notFound } from "../http/errors";
import { rateLimit, limitShared, rateLimitShared } from "../http/rate-limit";
import { Conversation, participantKey, type IConversation } from "../models/Conversation";
import { Message, type IMessage } from "../models/Message";
import { Block } from "../models/Safety";
import { User, type IUser } from "../models/User";
import { GHOST, loadBriefs, ONLINE_WINDOW_MS, toBrief } from "../serializers";
import { blockedByMe, blockedEitherWay, hiddenUserIds } from "./blocks";
import { CrewMember } from "../models/Crew";
import { Membership } from "../models/Membership";
import { ADULT_AGE, ageOn } from "../policies/adult";
import { eachFew, sid } from "./helpers";
import { areFriends } from "./friends.service";
import { purgeReactions, summarizeReactions, toggleReaction } from "./reactions";
import { type ReactionKind } from "@/lib/reactions";
import { notify, pushBundleRead } from "./push.service";
import { previewOf, toReplyRef } from "./replies";
import { assertVoiceNote } from "./voice-notes";
import type { ReactionDTO, ReplyRefDTO } from "@/lib/types";
import { emitDm } from "./realtime";
import { normalizeEmoji } from "./emoji.service";
import { cacheGet, cacheSet } from "../cache";
import { Community } from "../models/Community";
import { SHOP_FIELDS, autoReplyAfter, runsShop, shopBlocks, shopChatClosed, shopChatName, shopRunners, type ShopCommunity } from "./shop-inbox.service";
import { SHOP_NO_REPLY_MS, SHOP_QUICK_DEFAULT } from "@/lib/shop";

const PAGE = 40;

/* ------------------------------------------------------------------ */
/* Who can message whom                                                */
/* ------------------------------------------------------------------ */

/**
 * Can `viewer` START a new conversation with `target`?
 * (Existing conversations only re-check blocks — see sendMessage.)
 * Reasons are written for the person being told "no". We never reveal that
 * someone blocked them: that case reads as a generic "unavailable".
 */
export async function messagingEligibility(viewer: IUser | null, target: IUser): Promise<MessagingEligibility> {
  if (!viewer) return { allowed: false, reason: "signed_out", message: "Sign in to send a message." };
  if (sid(viewer._id) === sid(target._id)) return { allowed: false, reason: "self", message: "That's you." };
  // bots don't do DMs (either way)
  if (target.bot || viewer.bot) return { allowed: false, reason: "unavailable", message: "Bots don't take direct messages." };

  if (await blockedByMe(viewer._id, target._id)) {
    return { allowed: false, reason: "blocked", message: `You blocked @${target.handle}. Unblock them to send a message.` };
  }
  if (await blockedEitherWay(viewer._id, target._id)) {
    return { allowed: false, reason: "unavailable", message: "You can't message this person." };
  }
  // already chatting (or a request either way): that chat decides
  const convo = await Conversation.findOne({ participantKey: participantKey(viewer._id, target._id) }).select("_id request").lean<Pick<IConversation, "_id" | "request">>();
  if (convo) {
    const conversationId = sid(convo._id);
    if (convo.request && sid(convo.request.fromId) === sid(viewer._id)) return { allowed: true, request: true, conversationId, wavedAt: await lastWave(convo._id, viewer._id) };
    return { allowed: true, conversationId };
  }
  // Friends can always message each other, whatever the privacy setting says.
  if (await areFriends(viewer._id, target._id)) return { allowed: true };
  // under-18s: only friends (an adult and a minor never start a chat otherwise)
  if (isMinorUser(viewer) || isMinorUser(target)) return { allowed: false, reason: "unavailable", message: "You can't message this person." };
  if (target.dmPolicy === "nobody") {
    return { allowed: false, reason: "policy_nobody", message: `@${target.handle} only takes messages from friends.` };
  }
  // klique mates and fellow community admins chat freely
  if (await chatsFreely(viewer._id, target._id)) return { allowed: true };
  if (target.dmPolicy === "shared") {
    return { allowed: false, reason: "policy_shared", message: `@${target.handle} only takes messages from friends and klique mates. Add them as a friend first.` };
  }
  // anyone else: a wave, as a request
  return { allowed: true, request: true, wavedAt: null };
}

/** when `who` waved in this request: one wave per request (Dec 2026), then they wait for an answer */
async function lastWave(conversationId: Types.ObjectId, who: Types.ObjectId): Promise<string | null> {
  const w = await Message.findOne({ conversationId, senderId: who, wave: true }).sort({ _id: -1 }).select("createdAt").lean<{ createdAt: Date }>();
  return w ? w.createdAt.toISOString() : null;
}

const isMinorUser = (u: Pick<IUser, "dob">) => {
  const age = ageOn(u.dob);
  return age !== null && age < ADULT_AGE;
};

/**
 * Who chats freely besides friends (no request needed): people in the same klique right now, and owners or admins
 * of the same community.
 */
async function chatsFreely(a: Types.ObjectId, b: Types.ObjectId): Promise<boolean> {
  const mine = await CrewMember.find({ userId: a, status: "active", expiresAt: { $gt: new Date() } }).distinct("crewId");
  if (mine.length && (await CrewMember.exists({ userId: b, status: "active", crewId: { $in: mine } }))) return true;
  const runs = await Membership.find({ userId: a, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] } }).distinct("communityId");
  return runs.length > 0 && !!(await Membership.exists({ userId: b, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] }, communityId: { $in: runs } }));
}


/* ------------------------------------------------------------------ */
/* Serialisation                                                       */
/* ------------------------------------------------------------------ */

// hidden pending review reads as removed
const toMessage = (raw: IMessage, viewerId: Types.ObjectId, reactions: ReactionDTO[] = [], replyTo: ReplyRefDTO | null = null): MessageDTO => toMessageShown(raw.hiddenAt && !raw.deletedAt ? { ...raw, deletedAt: raw.hiddenAt } : raw, viewerId, reactions, replyTo);
const toMessageShown = (m: IMessage, viewerId: Types.ObjectId, reactions: ReactionDTO[], replyTo: ReplyRefDTO | null): MessageDTO => ({
  id: sid(m._id),
  conversationId: sid(m.conversationId),
  senderId: sid(m.senderId),
  body: m.deletedAt ? "" : m.body,
  sticker: m.deletedAt ? null : (m.sticker ?? null),
  stickerUrl: m.deletedAt ? null : (m.stickerUrl ?? null),
  images: m.deletedAt ? [] : (m.images ?? []),
  replyTo: m.deletedAt ? null : replyTo,
  reactions: m.deletedAt ? [] : reactions,
  createdAt: m.createdAt.toISOString(),
  mine: sid(m.senderId) === sid(viewerId),
  editedAt: m.deletedAt || !m.editedAt ? null : m.editedAt.toISOString(),
  deleted: !!m.deletedAt,
  // link previews saved with it, or on their way
  ...(m.embeds && !m.deletedAt ? { embeds: m.embeds } : {}),
  ...(m.embedsPending && !m.deletedAt ? { embedsPending: true } : {}),
  // a group chat's owner removed someone else's message
  ...(m.deletedAt && m.deletedById && sid(m.deletedById) !== sid(m.senderId) ? { deletedByAdmin: true } : {}),
  // started from a shop product (Dec 2026): the chat shows its one-line warning about paying
  ...(m.shopItemId ? { fromShop: true } : {}),
  pollId: m.deletedAt || !m.pollId ? null : sid(m.pollId),
  ...(m.wave ? { wave: true } : {}),
  ...(m.auto ? { auto: m.auto } : {}),
});

/** whether this person muted it (and it hasn't run out) */
function mutedFor(c: IConversation, userId: Types.ObjectId | string, now = new Date()): { muted?: boolean; mutedUntil?: string | null } {
  const m = (c.mutes ?? []).find((x) => sid(x.userId) === sid(userId));
  if (!m || (m.until && m.until <= now)) return {};
  return { muted: true, mutedUntil: m.until ? m.until.toISOString() : null };
}

/** Mute a DM or group chat for yourself: 8 hours, a week, or until you unmute (`null`: unmute). */
export async function setConversationMute(viewer: IUser, id: string, span: "8h" | "week" | "always" | null): Promise<{ muted: boolean; mutedUntil: string | null }> {
  const convo = await loadMyConversation(viewer, id);
  await Conversation.updateOne({ _id: convo._id }, { $pull: { mutes: { userId: viewer._id } } });
  if (!span) return { muted: false, mutedUntil: null };
  const until = span === "8h" ? new Date(Date.now() + 8 * 3_600_000) : span === "week" ? new Date(Date.now() + 7 * 86_400_000) : null;
  await Conversation.updateOne({ _id: convo._id }, { $push: { mutes: { userId: viewer._id, until } } });
  return { muted: true, mutedUntil: until ? until.toISOString() : null };
}

const otherParticipant = (c: IConversation, viewerId: Types.ObjectId) =>
  c.participants.find((p) => sid(p) !== sid(viewerId)) ?? c.participants[0];

async function toConversations(rows: IConversation[], viewer: IUser): Promise<ConversationDTO[]> {
  if (!rows.length) return [];
  const others = rows.filter((c) => !c.group).map((c) => otherParticipant(c, viewer._id));
  const [briefs, myBlocks, seen] = await Promise.all([
    loadBriefs(others),
    Block.find({ blockerId: viewer._id, blockedId: { $in: others } }).select("blockedId").lean<{ blockedId: Types.ObjectId }[]>(),
    User.find({ _id: { $in: others } }).select("_id lastSeenAt presence").lean<{ _id: Types.ObjectId; lastSeenAt?: Date | null; presence?: string }[]>(),
  ]);
  // "Active now" / "Active 5m ago" (only within a day), never for someone who's Invisible
  const presenceOf = new Map(seen.map((u) => {
    if (u.presence === "invisible" || !u.lastSeenAt) return [sid(u._id), null] as const;
    const ago = Date.now() - +u.lastSeenAt;
    return [sid(u._id), ago <= ONLINE_WINDOW_MS ? { online: true, lastSeenAt: u.lastSeenAt.toISOString() } : ago <= 86_400_000 ? { online: false, lastSeenAt: u.lastSeenAt.toISOString() } : null] as const;
  }));
  const now = new Date();
  const blocked = new Set(myBlocks.map((b) => sid(b.blockedId)));
  const pinnedChats = new Set((viewer.pins?.chats ?? []).map(sid));
  const shopIds = rows.flatMap((c) => (c.shop ? [c.shop.communityId] : []));
  const shops = new Map(shopIds.length ? (await Community.find({ _id: { $in: shopIds } }).select(SHOP_FIELDS).lean<ShopCommunity[]>()).map((x) => [sid(x._id), x]) : []);

  return rows.map((c): ConversationDTO => {
    if (c.shop) {
      const sh = shops.get(sid(c.shop.communityId)) ?? null;
      const side = shopSide(c, viewer._id) ? ("shop" as const) : ("buyer" as const);
      const buyerId = sid(c.shop.buyerId);
      const buyer = briefs.get(buyerId) ?? { id: buyerId, handle: "deleted", displayName: "Deleted user", avatarUrl: null, country: "NG", city: "lagos" as const };
      const name = sh ? shopChatName(sh) : "Shop";
      const avatarUrl = sh?.coverImage ?? null;
      return {
        id: sid(c._id),
        other: side === "buyer" ? { id: sid(c.shop.communityId), handle: "", displayName: name, avatarUrl, country: "NG", city: "lagos" as const } : buyer,
        lastMessage: c.lastMessage
          ? { body: stripFormat(previewWithPost(c.lastMessage.body)), senderId: sid(c.lastMessage.senderId), createdAt: c.lastMessage.createdAt.toISOString(), mine: side === "shop" ? sid(c.lastMessage.senderId) !== buyerId : sid(c.lastMessage.senderId) === sid(viewer._id) }
          : null,
        unreadCount: Number(c.unread?.[unreadKey(c, viewer._id)] ?? 0),
        pinned: side === "buyer" && pinnedChats.has(sid(c._id)),
        ...mutedFor(c, viewer._id, now),
        updatedAt: c.lastMessageAt.toISOString(),
        blockedByMe: false,
        request: null,
        shop: { slug: sh?.slug ?? "", name, avatarUrl, side, closed: sh ? shopChatClosed(sh) : true, ...(side === "shop" ? { done: !!c.shop.doneAt, blocked: !!sh && shopBlocks(sh, buyerId), buyerHandle: buyer.handle } : {}) },
      };
    }
    const otherId = sid(otherParticipant(c, viewer._id));
    const other = c.group ? { id: sid(c._id), handle: "", displayName: c.group.name, avatarUrl: c.group.image ?? null, country: "NG", city: "lagos" as const } : briefs.get(otherId) ?? { id: otherId, handle: "deleted", displayName: "Deleted user", avatarUrl: null, country: "NG", city: "lagos" as const };
    return {
      id: sid(c._id),
      other,
      lastMessage: c.lastMessage
        ? {
            body: stripFormat(previewWithPost(c.lastMessage.body)),
            senderId: sid(c.lastMessage.senderId),
            createdAt: c.lastMessage.createdAt.toISOString(),
            mine: sid(c.lastMessage.senderId) === sid(viewer._id),
          }
        : null,
      unreadCount: Number(c.unread?.[sid(viewer._id)] ?? 0),
      pinned: pinnedChats.has(sid(c._id)),
      ...mutedFor(c, viewer._id, now),
      ...(c.group ? {} : { presence: presenceOf.get(otherId) ?? null }),
      ...(c.group ? { group: { memberCount: c.participants.length, mine: sid(c.group.ownerId) === sid(viewer._id), image: c.group.image ?? null, canEdit: sid(c.group.ownerId) === sid(viewer._id) || !!c.group.membersCanEdit } } : {}),
      updatedAt: c.lastMessageAt.toISOString(),
      blockedByMe: !c.group && blocked.has(otherId),
      request: c.request ? { fromMe: sid(c.request.fromId) === sid(viewer._id) } : null,
    };
  });
}

/**
 * Load a conversation ONLY if `viewer` is one of its participants (or, for a shop chat, runs the shop: Dec 2026);
 * otherwise it doesn't exist.
 */
export async function loadMyConversation(viewer: IUser, id: string): Promise<IConversation> {
  const convo = await Conversation.findOne({ _id: id, participants: viewer._id }).lean<IConversation>();
  if (convo) return convo;
  const shopChat = Types.ObjectId.isValid(id) ? await Conversation.findOne({ _id: id, "shop.communityId": { $type: "objectId" } }).lean<IConversation>() : null;
  if (shopChat?.shop) {
    const c = await shopOf(shopChat.shop.communityId);
    if (c && (await runsShop(viewer, c))) return shopChat;
  }
  throw notFound("We couldn't find that conversation.");
}

/** when this person deleted the chat for themselves (null: never): they see nothing from before it */
export const clearedFor = (c: Pick<IConversation, "cleared">, viewerId: Types.ObjectId | string): Date | null => {
  const at = c.cleared?.[sid(viewerId)];
  return at ? new Date(at) : null;
};
/** out of their list: deleted for themselves, and nothing new since */
const clearedOut = (c: Pick<IConversation, "cleared" | "lastMessageAt">, viewerId: Types.ObjectId | string) => {
  const at = clearedFor(c, viewerId);
  return !!at && +c.lastMessageAt <= +at;
};

/**
 * Delete a chat for yourself (Dec 2026, as WhatsApp does): it leaves your list, opening it again starts empty, and
 * your unread count for it goes. The other person keeps their copy, and their next message starts it again for you
 * with only what's new. Nothing is removed for anyone else: no messages and no pictures (others still see them). A
 * group chat: you stay in it (leaving is its own thing); a shop chat: the same, for the buyer.
 */
export async function deleteChatForMe(viewer: IUser, id: string) {
  const convo = await loadMyConversation(viewer, id);
  if (shopSide(convo, viewer._id)) throw badRequest("This is the shop's chat: mark it done instead.");
  await Conversation.updateOne({ _id: convo._id }, { $set: { [`cleared.${sid(viewer._id)}`]: new Date(), [`unread.${sid(viewer._id)}`]: 0 } });
  // off your pinned chats too
  await User.updateOne({ _id: viewer._id }, { $pull: { "pins.chats": convo._id } }).catch(() => {});
  emitDm([viewer._id], convo._id);
  return { deleted: true };
}

/* shop chats (Dec 2026; shop-inbox.service): the buyer is the only participant, the shop's people answer as the shop */

const shopOf = (communityId: Types.ObjectId) => Community.findById(communityId).select(SHOP_FIELDS).lean<ShopCommunity>();
/** a shop chat seen by whoever runs the shop (not by its buyer) */
const shopSide = (c: Pick<IConversation, "shop">, viewerId: Types.ObjectId | string) => !!c.shop && sid(c.shop.buyerId) !== sid(viewerId);
/** the unread count this viewer reads: a shop chat's people share the shop's */
const unreadKey = (c: Pick<IConversation, "shop">, viewerId: Types.ObjectId | string) => (shopSide(c, viewerId) ? "shop" : sid(viewerId));
/** everyone a change in this chat goes to: its participants, plus whoever runs the shop for a shop chat */
async function audienceOf(c: IConversation): Promise<Types.ObjectId[]> {
  if (!c.shop) return c.participants;
  const sh = await shopOf(c.shop.communityId);
  return sh ? [...c.participants, ...(await shopRunners(sh))] : c.participants;
}

/** The shop hasn't answered the buyer for 48 hours: the note with its phone (the auto-reply doesn't count as an answer). */
async function shopNoReply(convo: IConversation, sh: ShopCommunity): Promise<{ phone: string | null } | undefined> {
  const answered = await Message.findOne({ conversationId: convo._id, asShop: true, auto: { $exists: false }, deletedAt: null }).sort({ _id: -1 }).select("createdAt").lean<{ createdAt: Date }>();
  const waiting = await Message.findOne({ conversationId: convo._id, senderId: convo.shop!.buyerId, deletedAt: null, ...(answered ? { createdAt: { $gt: answered.createdAt } } : {}) }).sort({ _id: 1 }).select("createdAt").lean<{ createdAt: Date }>();
  if (!waiting || Date.now() - +waiting.createdAt < SHOP_NO_REPLY_MS) return undefined;
  return { phone: sh.shop?.phone ?? null };
}

/** a shop's chats, for its inbox (shop-inbox.service) */
export const shopChatRows = (rows: IConversation[], viewer: IUser) => toConversations(rows, viewer);

/* ------------------------------------------------------------------ */
/* Inbox                                                               */
/* ------------------------------------------------------------------ */

export async function listConversations(viewer: IUser): Promise<ConversationDTO[]> {
  // requests sent TO you wait in Requests, not here
  const rows = await Conversation.find({ participants: viewer._id, lastMessage: { $ne: null }, $or: [{ request: null }, { request: { $exists: false } }, { "request.fromId": viewer._id }] })
    .sort({ lastMessageAt: -1 })
    .limit(60)
    .lean<IConversation[]>();
  const list = await toConversations(rows.filter((r) => !clearedOut(r, viewer._id)), viewer);
  // the ones you pinned come first (a pinned chat older than the 60 newest too)
  const pinned = viewer.pins?.chats ?? [];
  const missing = pinned.filter((id) => !rows.some((r) => sid(r._id) === sid(id)));
  const older = missing.length ? await toConversations(await Conversation.find({ _id: { $in: missing }, participants: viewer._id, lastMessage: { $ne: null } }).lean<IConversation[]>(), viewer) : [];
  return [...older, ...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
}

/**
 * The Messages count: only what the chat list shows (Dec 2026: a badge with nothing to open looked stuck). Requests sent
 * to you wait in Requests with their own count, and a chat you deleted for yourself counts again only once someone
 * writes in it after that.
 */
export async function unreadTotal(userId: Types.ObjectId | string): Promise<number> {
  const key = `unread.${sid(userId)}`;
  const rows = await Conversation.find({ participants: userId, [key]: { $gt: 0 }, $or: [{ request: null }, { request: { $exists: false } }, { "request.fromId": userId }] })
    .select("unread cleared lastMessageAt")
    .lean<Pick<IConversation, "unread" | "cleared" | "lastMessageAt">[]>();
  return rows.filter((c) => !clearedOut(c, userId)).reduce((sum, c) => sum + Number(c.unread?.[sid(userId)] ?? 0), 0);
}

/* ------------------------------------------------------------------ */
/* One conversation                                                    */
/* ------------------------------------------------------------------ */

/** The messages these rows answer, as small quotes. One query for the messages, one for who wrote them. */
async function replyRefs(rows: IMessage[]): Promise<Map<string, ReplyRefDTO>> {
  // (a shop chat's own messages are quoted as "The shop", never by who sent them)
  const ids = [...new Set(rows.map((r) => (r.replyToId ? sid(r.replyToId) : "")).filter(Boolean))];
  if (!ids.length) return new Map();
  const targets = await Message.find({ _id: { $in: ids }, conversationId: rows[0].conversationId }).lean<IMessage[]>();
  const authors = await User.find({ _id: { $in: targets.map((t) => t.senderId) } }).select("displayName").lean<{ _id: Types.ObjectId; displayName: string }[]>();
  const name = new Map(authors.map((a) => [sid(a._id), a.displayName]));
  return new Map(targets.map((t) => [sid(t._id), toReplyRef(t, t.asShop ? "The shop" : (name.get(sid(t.senderId)) ?? "Someone"))]));
}

/** the people these messages tag, by id (one lookup for the page) */
async function mentionsOf(messages: IMessage[]): Promise<Map<string, MentionDTO>> {
  const ids = [...new Map(messages.flatMap((m) => (m.deletedAt ? [] : (m.mentions ?? []))).map((x) => [sid(x), x])).values()];
  if (!ids.length) return new Map();
  const briefs = await loadBriefs(ids);
  return new Map([...briefs].map(([id, b]) => [id, { id: b.id, handle: b.handle, displayName: b.displayName }]));
}
const withMentions = (m: IMessage, tagged: Map<string, MentionDTO>) => {
  if (m.deletedAt || !m.mentions?.length) return {};
  const list = m.mentions.map((x) => tagged.get(sid(x))).filter((x): x is MentionDTO => !!x);
  return list.length ? { mentions: list } : {};
};

/** each poll's question, by id */
async function pollQuestions(ids: Types.ObjectId[]): Promise<Map<string, string>> {
  const rows = await Poll.find({ _id: { $in: ids } }).select("question").lean<{ _id: Types.ObjectId; question: string }[]>();
  return new Map(rows.map((r) => [sid(r._id), r.question]));
}

/** A group's pinned messages, newest first: a line of each and who sent it (deleted ones drop out). */
export async function pinsOf(convo: IConversation): Promise<ChatPinDTO[]> {
  const pins = convo.group?.pins ?? [];
  if (!pins.length) return [];
  const rows = await Message.find({ _id: { $in: pins.map((p) => p.messageId) }, conversationId: convo._id, deletedAt: null, hiddenAt: null }).lean<IMessage[]>();
  const byId = new Map(rows.map((r) => [sid(r._id), r]));
  const names = await loadBriefs(rows.map((r) => r.senderId));
  const polls = rows.some((r) => r.pollId) ? await pollQuestions(rows.flatMap((r) => (r.pollId ? [r.pollId] : []))) : new Map<string, string>();
  return pins.flatMap((p) => {
    const m = byId.get(sid(p.messageId));
    if (!m) return [];
    const text = m.pollId ? pollPreview(polls.get(sid(m.pollId)) ?? "") : previewOf({ body: m.body, sticker: m.sticker ?? undefined, stickerUrl: m.stickerUrl ?? undefined, images: m.images ?? [] });
    return [{ id: sid(m._id), text: stripFormat(text), sender: names.get(sid(m.senderId))?.displayName ?? "Someone", at: p.at.toISOString() }];
  });
}

async function detail(viewer: IUser, convo: IConversation, messages: IMessage[], hasMore: boolean): Promise<ConversationDetailDTO> {
  const [dto] = await toConversations([convo], viewer);
  const otherId = otherParticipant(convo, viewer._id);
  // a shop chat: the buyer and the shop, not two people (personal blocks don't apply; the shop's own block does)
  const blocked = convo.group || convo.shop ? false : await blockedEitherWay(viewer._id, otherId);
  const senders = convo.group ? await loadBriefs(messages.map((m) => m.senderId)) : null;
  const ourSide = shopSide(convo, viewer._id);
  let shopCannot: string | undefined;
  let shopNoReplyNote: { phone: string | null } | undefined;
  let quickReplies: string[] | undefined;
  let staffNames: Map<string, { displayName: string }> | null = null;
  if (convo.shop) {
    const sh = await shopOf(convo.shop.communityId);
    if (!sh || shopChatClosed(sh)) shopCannot = "The shop is closed. You can read this chat, but you can't send new messages.";
    else if (shopBlocks(sh, convo.shop.buyerId)) shopCannot = ourSide ? "You blocked them from the shop. Unblock them to reply." : "You can't message this shop.";
    if (ourSide) {
      quickReplies = sh?.shop?.inbox?.quick ?? SHOP_QUICK_DEFAULT;
      staffNames = await loadBriefs(messages.filter((m) => m.asShop && !m.auto).map((m) => m.senderId));
    } else if (sh && !shopCannot) shopNoReplyNote = await shopNoReply(convo, sh);
  }
  // a shop chat's orders (Dec 2026, Jonah): behind the Orders button at the top for both sides, never cards in the chat
  // (its lines about them are plain messages)
  const orderSvc = convo.shop ? await import("./shop-orders.service") : null;
  const [chatOrders, orderSummary] = orderSvc ? await Promise.all([orderSvc.ordersIn(convo, ourSide ? "shop" : "buyer"), orderSvc.ordersSummary(convo, ourSide ? "shop" : "buyer")]) : [undefined, undefined];
  // the shop's people see which of them answered; the buyer only ever sees the shop
  const shopView = (raw: MessageDTO, m: IMessage): MessageDTO => {
    const dto = raw;
    if (!convo.shop) return dto;
    if (ourSide) return m.asShop ? { ...dto, mine: true, shopBy: m.auto ? "Auto-reply" : (staffNames?.get(sid(m.senderId))?.displayName ?? "Someone"), ...(sid(m.senderId) !== sid(viewer._id) || m.auto ? { byOther: true } : {}) } : dto;
    return m.asShop ? { ...dto, senderId: sid(convo.shop.communityId), mine: false } : dto;
  };

  let cannotSendReason: string | undefined = shopCannot;
  if (blocked) cannotSendReason = dto.blockedByMe ? `You blocked @${dto.other.handle}. Unblock them to send a message.` : "You can't message this person.";
  // a request you sent: one wave until they accept
  let waiting: { wavedAt: string | null } | undefined;
  if (!blocked && convo.request && sid(convo.request.fromId) === sid(viewer._id)) {
    waiting = { wavedAt: await lastWave(convo._id, viewer._id) };
    cannotSendReason = `Waiting for @${dto.other.handle} to accept. You can wave until then.`;
  }

  const reactionMap = await summarizeReactions("dm", messages.map((m) => m._id), viewer._id);
  const replies = await replyRefs(messages);
  const [tagged, pins] = await Promise.all([mentionsOf(messages), convo.group ? pinsOf(convo) : Promise.resolve(undefined)]);
  return {
    conversation: dto,
    // a shared post's card, as this viewer may see it (one look-up for the page)
    messages: await liveOwnEmbeds(await withSharedPosts(viewer, messages.map((m) => shopView({ ...toMessage(m, viewer._id, reactionMap.get(sid(m._id)) ?? [], m.replyToId ? (replies.get(sid(m.replyToId)) ?? null) : null), ...(senders ? { sender: senders.get(sid(m.senderId)) ?? GHOST } : {}), ...withMentions(m, tagged) }, m)))),
    hasMore,
    canSend: !blocked && !waiting && !shopCannot,
    ...(shopNoReplyNote ? { shopNoReply: shopNoReplyNote } : {}),
    ...(quickReplies ? { quickReplies } : {}),
    ...(chatOrders && orderSummary ? { orders: chatOrders.items, ordersMore: chatOrders.hasMore, ordersOpen: orderSummary.open, orderArriving: orderSummary.arriving } : {}),
    ...(cannotSendReason ? { cannotSendReason } : {}),
    ...(waiting ? { waiting } : {}),
    ...(pins ? { pins } : {}),
  };
}

export async function getConversation(viewer: IUser, id: string, before?: string, peek = false): Promise<ConversationDetailDTO> {
  const convo = await loadMyConversation(viewer, id);
  const cleared = clearedFor(convo, viewer._id);
  const rows = await Message.find({ conversationId: convo._id, ...(before ? { _id: { $lt: before } } : {}), ...(cleared ? { createdAt: { $gt: cleared } } : {}) })
    .sort({ _id: -1 })
    .limit(PAGE + 1)
    .lean<IMessage[]>();
  const hasMore = rows.length > PAGE;
  const messages = rows.slice(0, PAGE).reverse();

  // Opening the latest page counts as reading (not when the app is only loading it ahead of time).
  if (!before && !peek) {
    await Conversation.updateOne({ _id: convo._id }, { $set: { [`unread.${unreadKey(convo, viewer._id)}`]: 0 } });
    convo.unread = { ...(convo.unread ?? {}), [unreadKey(convo, viewer._id)]: 0 };
  }
  return detail(viewer, convo, messages, hasMore);
}

/**
 * Mark a chat read. With `upTo` (archiving it from a list, Dec 2026): only when nothing newer has come since, so a
 * message that arrives at that moment is never marked read unseen (the chat comes back with it unread instead).
 */
/** a group chat's "buzzed once" bundle (push.service pushOnce + noInbox), forgotten when it's read */
const groupChatKey = (id: Types.ObjectId | string) => `group-chat:${sid(id)}`;

export async function markRead(viewer: IUser, id: string, upTo?: Date) {
  const convo = await loadMyConversation(viewer, id);
  // read: the next message in a group chat buzzes again
  if (convo.group) void pushBundleRead(groupChatKey(convo._id), viewer._id);
  const key = unreadKey(convo, viewer._id);
  const was = Number(convo.unread?.[key] ?? 0);
  if (upTo && +convo.lastMessageAt > +upTo) return { read: false };
  const r = await Conversation.updateOne({ _id: convo._id, ...(upTo ? { lastMessageAt: { $lte: upTo } } : {}) }, { $set: { [`unread.${key}`]: 0 } });
  if (upTo && !r.matchedCount) return { read: false };
  // read here: your other devices (and the badges) catch up at once. Only when something was unread, so reading
  // again (the open chat reloading on this event) sends nothing more. A shop chat: everyone who runs the shop
  if (was > 0) emitDm(key === "shop" ? await audienceOf(convo) : [viewer._id], convo._id);
  return { read: true };
}

/* ------------------------------------------------------------------ */
/* Start & send                                                        */
/* ------------------------------------------------------------------ */

export async function startConversation(viewer: IUser, handle: string, firstMessage?: string): Promise<ConversationDetailDTO> {
  const target = await User.findOne({ handle }).lean<IUser>();
  if (!target) throw notFound("We couldn't find anyone with that handle.");

  const key = participantKey(viewer._id, target._id);
  let convo = await Conversation.findOne({ participantKey: key }).lean<IConversation>();

  if (!convo) {
    const eligibility = await messagingEligibility(viewer, target);
    if (!eligibility.allowed) throw new ApiError(403, eligibility.message ?? "You can't message this person.", { code: `dm_${eligibility.reason}` });

    try {
      const created = await Conversation.create({
        participants: [viewer._id, target._id],
        participantKey: key,
        unread: { [sid(viewer._id)]: 0, [sid(target._id)]: 0 },
        // not someone they chat with freely: it starts as a message request
        request: eligibility.request ? { fromId: viewer._id, at: new Date() } : null,
      });
      convo = created.toObject() as IConversation;
    } catch (err) {
      // Two people starting a chat at the same instant: the unique key guarantees one winner.
      if ((err as { code?: number }).code === 11000) convo = await Conversation.findOne({ participantKey: key }).lean<IConversation>();
      else throw err;
    }
  }
  if (!convo) throw notFound("We couldn't start that conversation.");

  // a request waits for a wave (waveAt), never a typed first message
  if (firstMessage && !(convo.request && sid(convo.request.fromId) === sid(viewer._id))) await sendMessage(viewer, sid(convo._id), firstMessage);
  return getConversation(viewer, sid(convo._id));
}

export async function sendMessage(viewer: IUser, id: string, input: string | { body: string; sticker?: string; stickerUrl?: string; images?: string[]; replyToId?: string; poll?: z.infer<typeof pollInput>; /** the phone's id for this message: a resend after a slow answer gives back the one already saved */ clientKey?: string; /** a buyer asking the shop about a product (shop-inbox.service) */ shopItemId?: string }): Promise<MessageDTO> {
  const { body: raw, sticker, images = [], replyToId } = typeof input === "string" ? { body: input, sticker: undefined, images: [], replyToId: undefined } : input;
  // custom emoji in DMs: Pro members' (from communities they're in)
  const body = await normalizeEmoji(viewer, null, raw);
  const stickerUrl = typeof input !== "string" && input.stickerUrl && !sticker ? assertStickerUrl(input.stickerUrl) : null;
  assertVoiceNote(images, true);
  await rateLimitShared(`dm:${sid(viewer._id)}`, 40, 60_000);
  const convo = await loadMyConversation(viewer, id);
  // a product attached (the buyer's side of a shop chat): only one of that shop's own that buyers can still see
  // (checked after the chat is known to be yours, so a made-up id is a plain "not found", never a crash)
  if (typeof input !== "string" && input.shopItemId) {
    const { ShopItem } = await import("../models/ShopItem");
    const ok = !!convo.shop && Types.ObjectId.isValid(input.shopItemId) && !!(await ShopItem.exists({ _id: input.shopItemId, communityId: convo.shop.communityId, removedAt: null, hidden: { $ne: true }, storageHidden: { $ne: true }, takedown: null }));
    if (!ok) input = { ...input, shopItemId: undefined };
  }
  // sent before but the answer never came back (a slow connection): the same message, not a second copy
  const clientKey = typeof input === "string" ? undefined : input.clientKey;
  if (clientKey) {
    const again = await Message.findOne({ conversationId: convo._id, createdAt: { $gte: new Date(Date.now() - 15 * 60_000) }, senderId: viewer._id, clientKey }).lean<IMessage>();
    if (again) {
      const replies = await replyRefs([again]);
      return (await withSharedPosts(viewer, [{ ...toMessage(again, viewer._id, [], again.replyToId ? (replies.get(sid(again.replyToId)) ?? null) : null), ...withMentions(again, await mentionsOf([again])) }]))[0];
    }
  }
  const otherId = otherParticipant(convo, viewer._id);
  // a shop chat (Dec 2026): the shop's people write as the shop; closed or blocked, nobody does
  const asShop = shopSide(convo, viewer._id);
  const sh = convo.shop ? await shopOf(convo.shop.communityId) : null;
  if (convo.shop) {
    if (!sh || shopChatClosed(sh)) throw forbidden("The shop is closed, so this chat can only be read.");
    if (shopBlocks(sh, convo.shop.buyerId)) throw forbidden(asShop ? "You blocked them from the shop. Unblock them to reply." : "You can't message this shop.");
  }
  // what a buyer writes in a shop chat: the shop's community's auto filters (Dec 2026)
  if (convo.shop && sh && !asShop) {
    const { checkCommunityAutoMod } = await import("./automod.service");
    await checkCommunityAutoMod(sh._id, viewer, body, `${shopChatName(sh)}'s chat`);
  }
  // everyone else who gets it (a buyer's message counts on the shop's own unread)
  const others = convo.shop ? (asShop ? [convo.shop.buyerId] : []) : convo.group ? convo.participants.filter((p) => sid(p) !== sid(viewer._id)) : [otherId];

  if (!convo.group && !convo.shop && (await blockedEitherWay(viewer._id, otherId))) {
    throw forbidden((await blockedByMe(viewer._id, otherId)) ? "You blocked this person. Unblock them to send a message." : "You can't message this person.");
  }

  // a message request: the sender can only wave (waveAt) until it's accepted (Dec 2026); the person it's for accepts
  // it by replying
  let pendingRequest = !!convo.request;
  if (convo.request) {
    if (sid(convo.request.fromId) === sid(viewer._id)) {
      throw forbidden("They haven't accepted yet. You can wave until then.");
    } else {
      await Conversation.updateOne({ _id: convo._id }, { $set: { request: null } });
      pendingRequest = false;
    }
  }

  // you can only answer a message that is in this same conversation
  const replyTarget = replyToId ? await Message.findOne({ _id: replyToId, conversationId: convo._id }).select("_id").lean() : null;
  // polls are for groups (channels, group chats, crews); a conversation here is always just the two of you
  if (typeof input !== "string" && input.poll && convo.participants.length < 3) throw badRequest("Polls are for group chats, not one-to-one messages.");
  // a poll rides on its own message (anything else sent with it is dropped)
  const poll = typeof input !== "string" && input.poll ? await createPoll(viewer, { scope: "dm", targetId: convo._id }, input.poll) : null;
  // group chats: @handle tags only people in the group (anyone else stays plain text)
  const mentions = convo.group && !poll ? await groupMentions(viewer, convo, body) : [];
  const msg = poll
    ? await Message.create({ conversationId: convo._id, senderId: viewer._id, body: "", images: [], pollId: poll._id, replyToId: replyTarget?._id ?? null })
    : await Message.create({ conversationId: convo._id, senderId: viewer._id, body, sticker: sticker ?? null, stickerUrl, images, replyToId: replyTarget?._id ?? null, ...(clientKey ? { clientKey } : {}), ...(mentions.length ? { mentions } : {}), ...(previewLinks(body).length ? { embedsPending: true } : {}), ...(asShop ? { asShop: true } : {}), ...(convo.shop && !asShop && typeof input !== "string" && input.shopItemId && Types.ObjectId.isValid(input.shopItemId) ? { shopItemId: new Types.ObjectId(input.shopItemId) } : {}) });
  if (!poll) fetchEmbedsLater(msg._id, body, convo);
  noteStickerUse(viewer._id, stickerUrl);
  const preview = poll ? pollPreview(poll.question) : await sharedLineOnSend(body, previewOf({ body, sticker, stickerUrl, images }));
  await Conversation.updateOne(
    { _id: convo._id },
    {
      $set: {
        lastMessage: { body: preview, senderId: viewer._id, createdAt: msg.createdAt },
        lastMessageAt: msg.createdAt,
        [`unread.${unreadKey(convo, viewer._id)}`]: 0,
        // the buyer wrote again: it isn't done any more
        ...(convo.shop && !asShop ? { "shop.doneAt": null } : {}),
      },
      // a request isn't counted as unread (it shows as a small count on Requests instead)
      ...(pendingRequest ? {} : { $inc: Object.fromEntries([...others.map((p) => [`unread.${sid(p)}`, 1]), ...(convo.shop && !asShop ? [["unread.shop", 1]] : [])]) }),
    },
  );
  const row = msg.toObject() as IMessage;
  const replies = await replyRefs([row]);
  const sent: MessageDTO = { ...toMessage(row, viewer._id, [], row.replyToId ? (replies.get(sid(row.replyToId)) ?? null) : null), ...withMentions(row, await mentionsOf([row])), ...(asShop ? { shopBy: viewer.displayName } : {}) };
  if (convo.shop && sh) {
    // a shop chat: everyone reloads it (each side sees it its own way), and hears about it as the shop
    emitDm(await audienceOf(convo), convo._id);
    const name = shopChatName(sh);
    const data = { type: "dm", conversationId: sid(convo._id), messageId: sid(msg._id) };
    const ref = `dm:${sid(convo._id)}`;
    if (asShop) {
      if (!mutedFor(convo, convo.shop.buyerId).muted) notify([convo.shop.buyerId], { title: name, body: preview, data }, { category: "messages", ref });
    } else {
      const runners = (await shopRunners(sh)).filter((p) => !mutedFor(convo, p).muted);
      notify(runners, { title: name, body: `${viewer.displayName}: ${preview}`, data }, { actorId: viewer._id, category: "messages", ref: `shop${ref}` });
      after(() => autoReplyAfter(convo, sh).catch((e) => console.warn("[shop auto-reply]", (e as Error)?.message)));
    }
    return (await withSharedPosts(viewer, [sent]))[0];
  }
  // the message itself rides along, so the other side's open chat shows it at once (no reload first)
  const live = convo.group ? { ...sent, sender: toBrief(viewer) } : sent;
  emitDm([viewer._id, ...others], convo._id, live);
  // and in the phone notification too (when it's small: a notification holds about 4KB in all), so tapping it opens
  // the chat with the message already there, even when the app was closed
  const asText = JSON.stringify(live);
  // the very message too, so tapping it opens the chat right there (a mention or reply in a busy group)
  const dmData = { type: "dm", conversationId: sid(convo._id), messageId: sid(msg._id), ...(asText.length <= 2000 ? { message: asText } : {}) };
  // a request (someone who isn't your friend writing first): it waits in Requests, and you hear about it once, as a
  // decision to make (the Friends setting), not as a chat buzz
  if (convo.group) {
    // someone who blocked the sender stays in the group, but isn't buzzed for them
    const blockers = new Set((await Block.find({ blockerId: { $in: others }, blockedId: viewer._id }).select("blockerId").lean<{ blockerId: Types.ObjectId }[]>()).map((b) => sid(b.blockerId)));
    const tagged = new Set(mentions.map(sid));
    // muted it: no buzz (the unread count still goes up)
    const reach = others.filter((p) => !blockers.has(sid(p)) && !mutedFor(convo, p).muted);
    // tagged people hear it as "mentioned you"; everyone else as a normal group message
    const tagPeople = reach.filter((p) => tagged.has(sid(p)));
    const rest = reach.filter((p) => !tagged.has(sid(p)));
    if (tagPeople.length) notify(tagPeople, { title: convo.group.name, body: `${viewer.displayName} mentioned you: ${preview}`, data: dmData }, { actorId: viewer._id, category: "messages", ref: `dm:${sid(convo._id)}` });
    // a busy group chat (Dec 2026): one buzz per chat, then quiet until they read it (or 15 minutes pass), the way a
    // klique chat works; tags above still buzz each time
    if (rest.length) notify(rest, { title: convo.group.name, body: `${viewer.displayName}: ${preview}`, data: dmData }, { actorId: viewer._id, category: "messages", ref: `dm:${sid(convo._id)}`, groupKey: groupChatKey(convo._id), pushOnce: true, noInbox: true });
  } else if (!pendingRequest) {
    // muted it: no buzz (the unread count still goes up)
    if (!mutedFor(convo, otherId).muted) notify([otherId], { title: viewer.displayName, body: preview, data: dmData }, { actorId: viewer._id, category: "messages", ref: `dm:${sid(convo._id)}` });
  } else notify([otherId], { title: `${viewer.displayName} wants to message you`, body: preview, data: { type: "dm", conversationId: sid(convo._id) } }, { actorId: viewer._id, category: "friends", groupKey: "msg-req", many: (n) => `${n} new message requests`, ref: `dm:${sid(convo._id)}` });
  // the sender's own copy gets the post's card (the live copy above never carries one: each side asks for its own)
  return (await withSharedPosts(viewer, [sent]))[0];
}

export { toBrief };

/** The group members a message tags with @handle (never yourself, never someone outside the group). */
async function groupMentions(viewer: IUser, convo: IConversation, body: string): Promise<Types.ObjectId[]> {
  const handles = extractMentionHandles(body);
  if (!handles.length) return [];
  const users = await User.find({ handle: { $in: handles }, _id: { $in: convo.participants, $ne: viewer._id } }).select("_id").lean<{ _id: Types.ObjectId }[]>();
  return users.map((u) => u._id);
}

/* ------------------------------------------------------------------ */
/* Reactions                                                           */
/* ------------------------------------------------------------------ */

export async function reactToMessage(viewer: IUser, id: string, messageId: string, kind: ReactionKind): Promise<ReactionDTO[]> {
  rateLimit(`react:${sid(viewer._id)}`, 60, 30_000);
  const convo = await loadMyConversation(viewer, id);
  if (!convo.group && !convo.shop && (await blockedEitherWay(viewer._id, otherParticipant(convo, viewer._id)))) throw forbidden("You can't react in this conversation.");
  const msg = await Message.findOne({ _id: messageId, conversationId: convo._id }).select("_id").lean();
  if (!msg) throw notFound("We couldn't find that message.");
  const reactions = await toggleReaction("dm", msg._id, viewer._id, kind);
  emitDm(await audienceOf(convo), convo._id);
  return reactions;
}

export async function reactionsFor(viewer: IUser, id: string, ids: string[]): Promise<Record<string, ReactionDTO[]>> {
  const convo = await loadMyConversation(viewer, id);
  const valid = await Message.find({ _id: { $in: ids }, conversationId: convo._id }).select("_id").lean<{ _id: Types.ObjectId }[]>();
  const map = await summarizeReactions("dm", valid.map((v) => v._id), viewer._id);
  return Object.fromEntries(valid.map((v) => [sid(v._id), map.get(sid(v._id)) ?? []]));
}

/* ------------------------------------------------------------------ */
/* Edit & unsend (your own messages only)                              */
/* ------------------------------------------------------------------ */

async function loadOwnMessage(viewer: IUser, id: string, messageId: string) {
  const convo = await loadMyConversation(viewer, id);
  const msg = await Message.findOne({ _id: messageId, conversationId: convo._id }).lean<IMessage>();
  if (!msg) throw notFound("We couldn't find that message.");
  if (sid(msg.senderId) !== sid(viewer._id)) throw forbidden("You can only change your own messages.");
  if (msg.deletedAt) throw notFound("That message was deleted.");
  return { convo, msg };
}

/** Keep the inbox preview in step when the newest message changes. */
async function refreshPreview(convo: IConversation, msg: IMessage, preview: string) {
  const isLast = convo.lastMessage && sid(convo.lastMessage.senderId) === sid(msg.senderId) && convo.lastMessage.createdAt.getTime() === msg.createdAt.getTime();
  if (isLast) await Conversation.updateOne({ _id: convo._id }, { $set: { "lastMessage.body": preview } });
}

/**
 * Link previews, like Discord: fetched once by the server just after a message is sent, saved on it with each
 * picture's size, then the chat is told to update. Everyone gets them with the message from then on: nothing loads in
 * afterwards and pushes the chat around. (The same as community chat: channels.service.)
 */
function fetchEmbedsLater(messageId: Types.ObjectId, body: string, convo: Pick<IConversation, "_id" | "participants">) {
  const links = previewLinks(body);
  if (!links.length) return;
  after(async () => {
    // keyed by the link exactly as written, which is what the apps look it up by
    const found = (await Promise.all(links.map((u) => previewFor(u).then((p) => (p ? { ...p, url: u } : null), () => null)))).filter((p): p is LinkPreviewDTO => !!p);
    const res = await Message.updateOne({ _id: messageId, body, deletedAt: null }, { $set: { embeds: found }, $unset: { embedsPending: 1 } });
    if (res.modifiedCount) emitDm(convo.participants, convo._id);
  });
}

export async function editMessage(viewer: IUser, id: string, messageId: string, body: string): Promise<MessageDTO> {
  rateLimit(`dm-edit:${sid(viewer._id)}`, 30, 60_000);
  const { convo, msg } = await loadOwnMessage(viewer, id, messageId);
  if (msg.sticker || msg.stickerUrl) throw forbidden("Stickers can't be edited. Delete it and send another.");
  if (msg.pollId) throw forbidden("Polls can't be edited. Delete it and start another.");
  if (!convo.group && !convo.shop && (await blockedEitherWay(viewer._id, otherParticipant(convo, viewer._id)))) throw forbidden("You can't change messages in this conversation.");
  const next = (await normalizeEmoji(viewer, null, body)).trim();
  // a buyer's edit in a shop chat: the shop's community's auto filters too
  if (convo.shop && !shopSide(convo, viewer._id) && next !== msg.body) {
    const { checkCommunityAutoMod } = await import("./automod.service");
    await checkCommunityAutoMod(convo.shop.communityId, viewer, next, "a shop chat (an edit)");
  }
  const replies = await replyRefs([msg]);
  const reply = msg.replyToId ? (replies.get(sid(msg.replyToId)) ?? null) : null;
  if (next === msg.body) return toMessage(msg, viewer._id, (await summarizeReactions("dm", [msg._id], viewer._id)).get(sid(msg._id)) ?? [], reply);
  const editedAt = new Date();
  // new links: their previews are fetched again
  const relink = previewLinks(next).join(" ") !== previewLinks(msg.body).join(" ");
  const embedSet = relink ? (previewLinks(next).length ? { embedsPending: true } : { embeds: [] as LinkPreviewDTO[] }) : {};
  await Message.updateOne({ _id: msg._id }, { $set: { body: next, editedAt, ...embedSet } });
  if (relink) fetchEmbedsLater(msg._id, next, convo);
  await refreshPreview(convo, msg, next.slice(0, 140));
  emitDm(await audienceOf(convo), convo._id);
  const fresh = { ...msg, body: next, editedAt, ...embedSet };
  return toMessage(fresh, viewer._id, (await summarizeReactions("dm", [msg._id], viewer._id)).get(sid(msg._id)) ?? [], reply);
}

export async function deleteMessage(viewer: IUser, id: string, messageId: string, opts: { quiet?: boolean } = {}) {
  // your own message; in a group chat its owner may remove anyone's too (shown as "Deleted by an admin")
  const convo = await loadMyConversation(viewer, id);
  const msg = await Message.findOne({ _id: messageId, conversationId: convo._id }).lean<IMessage>();
  if (!msg) throw notFound("We couldn't find that message.");
  if (msg.deletedAt) throw notFound("That message was deleted.");
  const own = sid(msg.senderId) === sid(viewer._id);
  if (!own && !(convo.group && sid(convo.group.ownerId) === sid(viewer._id))) throw forbidden("You can only delete your own messages.");
  await Message.updateOne({ _id: msg._id }, { $set: { body: "", sticker: null, stickerUrl: null, images: [], deletedAt: new Date(), deletedById: viewer._id } });
  deleteUploads(msg.images ?? []); // its photos and videos go with it
  await deletePoll(msg.pollId);
  await refreshPreview(convo, msg, "Message deleted");
  // one at a time: open chats reload now; in a batch, once at the end (a reload halfway shows some as not deleted)
  if (!opts.quiet) emitDm(await audienceOf(convo), convo._id);
  return { deleted: true };
}

/**
 * Several of your messages at once (Select mode, like WhatsApp), each by the same rule as deleting one. Any that
 * can't go (someone else's, already gone) are skipped and counted, not a reason to stop.
 */
export async function deleteMessages(viewer: IUser, id: string, ids: string[]): Promise<{ deleted: string[]; skipped: number }> {
  const unique = [...new Set(ids)];
  // already deleted (on another device, say): they're gone, so they count as deleted
  const convo0 = await loadMyConversation(viewer, id);
  const already = (await Message.find({ _id: { $in: unique }, conversationId: convo0._id, deletedAt: { $ne: null } }).select("_id").lean<{ _id: Types.ObjectId }[]>()).map((m) => sid(m._id));
  // a few at a time (one by one, a big batch ran out of time halfway and only some went)
  const deleted = [...already, ...(await eachFew(unique.filter((x) => !already.includes(x)), (messageId) => deleteMessage(viewer, id, messageId, { quiet: true })))];
  // everyone in the chat reloads once, with all of them gone
  if (deleted.length) {
    const convo = await loadMyConversation(viewer, id);
    emitDm(await audienceOf(convo), convo._id);
  }
  return { deleted, skipped: new Set(ids).size - deleted.length };
}

/* ------------------------------------------------------------------ */
/* Message requests                                                    */
/* ------------------------------------------------------------------ */

/** Message requests sent to you, newest first (accept, delete or block each). */
export async function listRequests(viewer: IUser): Promise<ConversationDTO[]> {
  const rows = await Conversation.find({ participants: viewer._id, "request.fromId": { $ne: viewer._id, $exists: true }, lastMessage: { $ne: null } }).sort({ lastMessageAt: -1 }).limit(60).lean<IConversation[]>();
  const hidden = new Set((await hiddenUserIds(viewer._id)).map(sid));
  return toConversations(rows.filter((c) => !hidden.has(sid(otherParticipant(c, viewer._id))) && !clearedOut(c, viewer._id)), viewer);
}

/**
 * How many message requests are waiting for you (a small count on Requests, not the unread badge): exactly the ones the
 * Requests list shows, so not from someone blocked either way, nor one you deleted (Dec 2026: it counted those too).
 */
export async function requestCount(viewer: IUser): Promise<number> {
  const rows = await Conversation.find({ participants: viewer._id, "request.fromId": { $ne: viewer._id, $exists: true }, lastMessage: { $ne: null } }).select("participants cleared lastMessageAt").limit(200).lean<IConversation[]>();
  if (!rows.length) return 0;
  const hidden = new Set((await hiddenUserIds(viewer._id)).map(sid));
  return rows.filter((c) => !hidden.has(sid(otherParticipant(c, viewer._id))) && !clearedOut(c, viewer._id)).length;
}

/**
 * Answer a message request: accept (it becomes a normal chat), delete (gone for both; the sender isn't told), or block
 * (blocks them and deletes it).
 */
/** a message request this person deleted: its sender waits before starting another (30 days) */
const requestDeletedKey = (from: Types.ObjectId | string, to: Types.ObjectId | string) => `dm-req-deleted:${sid(from)}:${sid(to)}`;

export async function decideMessageRequest(viewer: IUser, id: string, action: "accept" | "delete" | "block") {
  const convo = await loadMyConversation(viewer, id);
  if (!convo.request || sid(convo.request.fromId) === sid(viewer._id)) throw badRequest("That isn't a request for you.");
  const otherId = otherParticipant(convo, viewer._id);
  if (action === "accept") {
    const unread = await Message.countDocuments({ conversationId: convo._id, senderId: otherId });
    await Conversation.updateOne({ _id: convo._id }, { $set: { request: null, [`unread.${sid(viewer._id)}`]: unread } });
    emitDm([viewer._id, otherId], convo._id);
    return { accepted: true };
  }
  if (action === "block") {
    await Block.updateOne({ blockerId: viewer._id, blockedId: otherId }, {}, { upsert: true });
    // the same as blocking from a profile (safety.service): a friend request between them goes too
    await (await import("./friends.service")).dropFriendship(viewer._id, otherId);
  }
  // deleted: they can't start another request to this person for a while (waves and shop questions), so "delete"
  // really ends it rather than inviting the next one
  else await cacheSet(requestDeletedKey(otherId, viewer._id), 1, 30 * 24 * 60 * 60).catch(() => {});
  const msgs = await Message.find({ conversationId: convo._id }).select("_id images").lean<Pick<IMessage, "_id" | "images">[]>();
  // a request deleted or blocked: its pictures and videos go from storage too
  deleteUploads(msgs.flatMap((m) => m.images ?? []));
  await Promise.all([Message.deleteMany({ conversationId: convo._id }), purgeReactions("dm", msgs.map((m) => m._id)), Conversation.deleteOne({ _id: convo._id })]);
  return { deleted: true, blocked: action === "block" };
}

/* ------------------------------------------------------------------ */
/* Waves                                                               */
/* ------------------------------------------------------------------ */

/**
 * Wave at someone (Dec 2026): the way to reach someone you can't chat with freely. It starts a message request (or
 * adds to yours) with a 👋 they see in Message requests as "<name> waved at you"; one per request, and nothing else until
 * they accept. Someone you can already chat with: nothing is sent, and `chat` says to open the chat instead.
 */
export async function waveAt(viewer: IUser, handle: string): Promise<{ conversationId: string; chat?: boolean; wavedAt?: string }> {
  const target = await User.findOne({ handle: handle.toLowerCase() }).lean<IUser>();
  if (!target) throw notFound("We couldn't find anyone with that handle.");
  await limitShared(`wave:${sid(viewer._id)}`, 30, 60 * 60_000, "You've waved at a lot of people in the last hour. Try again later.");
  await limitShared(`wave-day:${sid(viewer._id)}`, 60, 24 * 60 * 60_000, "You've waved at a lot of people today. Try again tomorrow.");
  const eligibility = await messagingEligibility(viewer, target);
  if (!eligibility.allowed) throw new ApiError(403, eligibility.message ?? "You can't message this person.", { code: `dm_${eligibility.reason}` });
  if (!eligibility.request) {
    // free to chat: the chat itself (started if it's new)
    const d = eligibility.conversationId ? null : await startConversation(viewer, target.handle);
    return { conversationId: eligibility.conversationId ?? d!.conversation.id, chat: true };
  }
  // one wave per request: then it's theirs to answer (Dec 2026; it was one a day, which could hound someone)
  if (eligibility.wavedAt) throw new ApiError(429, `You've already waved at @${target.handle}. Wait for them to accept your request.`, { code: "wave_once" });
  // they deleted your last request lately: not again for a while (the words don't say they deleted it)
  if (await cacheGet<number>(requestDeletedKey(viewer._id, target._id)).catch(() => null)) throw new ApiError(429, `You can't wave at @${target.handle} right now.`, { code: "wave_cooldown" });

  const key = participantKey(viewer._id, target._id);
  let convo = await Conversation.findOne({ participantKey: key }).lean<IConversation>();
  if (!convo) {
    try {
      const made = await Conversation.create({ participants: [viewer._id, target._id], participantKey: key, unread: { [sid(viewer._id)]: 0, [sid(target._id)]: 0 }, request: { fromId: viewer._id, at: new Date() } });
      convo = made.toObject() as IConversation;
    } catch (err) {
      if ((err as { code?: number }).code === 11000) convo = await Conversation.findOne({ participantKey: key }).lean<IConversation>();
      else throw err;
    }
  }
  if (!convo) throw notFound("We couldn't start that conversation.");
  // one wave per request (checked again here: two taps at once)
  if (await Message.exists({ conversationId: convo._id, senderId: viewer._id, wave: true })) throw new ApiError(429, `You've already waved at @${target.handle}. Wait for them to accept your request.`, { code: "wave_once" });
  const msg = await Message.create({ conversationId: convo._id, senderId: viewer._id, body: "👋", sticker: null, images: [], wave: true });
  const preview = "👋 Waved";
  await Conversation.updateOne({ _id: convo._id }, { $set: { lastMessage: { body: preview, senderId: viewer._id, createdAt: msg.createdAt }, lastMessageAt: msg.createdAt, [`unread.${sid(viewer._id)}`]: 0 } });
  emitDm([viewer._id, target._id], convo._id, toMessage(msg.toObject() as IMessage, viewer._id));
  notify([target._id], { title: `${viewer.displayName} waved at you 👋`, body: "Accept to chat back.", data: { type: "dm", conversationId: sid(convo._id) } }, { actorId: viewer._id, category: "friends", groupKey: "msg-req", many: (n) => `${n} new message requests`, ref: `dm:${sid(convo._id)}` });
  return { conversationId: sid(convo._id), wavedAt: msg.createdAt.toISOString() };
}

/* ------------------------------------------------------------------ */
/* Shop inquiries                                                      */
/* ------------------------------------------------------------------ */

/**
 * "Hi, I'm interested in …" from a shop's Message button (Dec 2026): sent at most once per buyer and item (tapping again
 * just opens the chat), with no wave needed. A seller listed the item, so it reaches them even when they only take
 * messages from friends: as a message request when they don't chat freely, and the buyer then waits until they reply. Blocks and
 * the under-18 rule still apply.
 */
export async function askAboutItem(viewer: IUser, sellerId: Types.ObjectId, itemId: Types.ObjectId, body: string): Promise<{ conversationId: string; sent: boolean }> {
  const seller = await User.findById(sellerId).lean<IUser>();
  if (!seller) throw notFound("We couldn't find the seller.");
  if (sid(seller._id) === sid(viewer._id)) throw badRequest("That's your own shop.");
  const key = participantKey(viewer._id, seller._id);
  let convo = await Conversation.findOne({ participantKey: key }).lean<IConversation>();
  if (convo && (await blockedEitherWay(viewer._id, seller._id))) throw forbidden("You can't message this person.");
  if (!convo && (await cacheGet<number>(requestDeletedKey(viewer._id, seller._id)).catch(() => null))) throw new ApiError(429, "You can't message this seller right now.", { code: "dm_cooldown" });
  if (!convo) {
    const e = await messagingEligibility(viewer, seller);
    // their "friends only" setting doesn't stop a question about something they're selling: it starts as a request
    const policyOnly = e.reason === "policy_nobody" || e.reason === "policy_shared";
    if (!e.allowed && !policyOnly) throw new ApiError(403, e.message ?? "You can't message this person.", { code: `dm_${e.reason}` });
    try {
      const made = await Conversation.create({ participants: [viewer._id, seller._id], participantKey: key, unread: { [sid(viewer._id)]: 0, [sid(seller._id)]: 0 }, request: e.allowed && !e.request ? null : { fromId: viewer._id, at: new Date() } });
      convo = made.toObject() as IConversation;
    } catch (err) {
      if ((err as { code?: number }).code === 11000) convo = await Conversation.findOne({ participantKey: key }).lean<IConversation>();
      else throw err;
    }
  }
  if (!convo) throw notFound("We couldn't start that conversation.");
  const conversationId = sid(convo._id);
  // asked about this item already: just the chat
  if (await Message.exists({ conversationId: convo._id, senderId: viewer._id, shopItemId: itemId })) return { conversationId, sent: false };
  // not spam (Dec 2026): one question per product (above), and at most 5 products asked about a day, to the same seller
  const today = await Message.countDocuments({ conversationId: convo._id, senderId: viewer._id, shopItemId: { $ne: null }, createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60_000) } });
  if (today >= 5) return { conversationId, sent: false };
  await limitShared(`shop-ask:${sid(viewer._id)}`, 30, 60 * 60_000, "You've asked a lot of sellers in the last hour. Try again later.");
  // a request the seller sent you: asking answers it (the same as replying)
  if (convo.request && sid(convo.request.fromId) !== sid(viewer._id)) await Conversation.updateOne({ _id: convo._id }, { $set: { request: null } });
  const pending = !!convo.request && sid(convo.request.fromId) === sid(viewer._id);
  const msg = await Message.create({ conversationId: convo._id, senderId: viewer._id, body, sticker: null, images: [], shopItemId: itemId });
  const preview = previewOf({ body });
  await Conversation.updateOne(
    { _id: convo._id },
    { $set: { lastMessage: { body: preview, senderId: viewer._id, createdAt: msg.createdAt }, lastMessageAt: msg.createdAt, [`unread.${sid(viewer._id)}`]: 0 }, ...(pending ? {} : { $inc: { [`unread.${sid(seller._id)}`]: 1 } }) },
  );
  emitDm([viewer._id, seller._id], convo._id, toMessage(msg.toObject() as IMessage, viewer._id));
  const data = { type: "dm", conversationId, messageId: sid(msg._id) };
  if (pending) notify([seller._id], { title: `${viewer.displayName} asked about your item`, body: preview, data }, { actorId: viewer._id, category: "friends", groupKey: "msg-req", many: (n) => `${n} new message requests`, ref: `dm:${conversationId}` });
  else if (!mutedFor(convo, seller._id).muted) notify([seller._id], { title: viewer.displayName, body: preview, data }, { actorId: viewer._id, category: "messages", ref: `dm:${conversationId}` });
  return { conversationId, sent: true };
}

/** A shop chat's next page of orders (Dec 2026): "See more" in its Orders pop-up, newest first. Either side of the chat. */
export async function chatOrdersPage(viewer: IUser, id: string, before?: string, size?: number) {
  const convo = await loadMyConversation(viewer, id);
  if (!convo.shop) return { items: [], hasMore: false };
  return (await import("./shop-orders.service")).ordersIn(convo, shopSide(convo, viewer._id) ? "shop" : "buyer", before, size);
}
