import "server-only";
import { Types } from "mongoose";
import { SHOP_AUTO_REPLY, SHOP_INBOX_TEXT_MAX, SHOP_NEW_CHATS_HOUR, SHOP_QUICK_DEFAULT, SHOP_QUICK_LEN, SHOP_QUICK_MAX, SHOP_THANKS, shopAwayLine } from "@/lib/shop";
import type { ConversationDTO, MyShopInboxDTO, ShopInboxDTO, ShopInboxSettingsDTO } from "@/lib/types";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../http/errors";
import { limitShared } from "../http/rate-limit";
import { Community, type ICommunity, type ShopInboxConfig } from "../models/Community";
import { CommunityRole } from "../models/CommunityRole";
import { Conversation, shopChatKey, type IConversation } from "../models/Conversation";
import { Membership } from "../models/Membership";
import { Message } from "../models/Message";
import { User, type IUser } from "../models/User";
import { loadBriefs } from "../serializers";
import { sid } from "./helpers";
import { notify } from "./push.service";
import { emitDm } from "./realtime";
import { shopClosedNow } from "./shop-moderation.service";

/*
 * The shop's own inbox (Dec 2026). Buyers message the shop, not its owner: a chat whose only participant is the buyer
 * (models/Conversation `shop`), answered as the shop by whoever runs it ("Who runs the shop": the owner; the owner and
 * admins, the default; or those plus a role. Products and messages only, never money). The people who run it see it
 * under the Shop button in Messages, never mixed with their own chats, with its own unread count (`unread.shop`).
 * Buyers see the shop's name and the community's picture, never who answered. The shop can't write to people who
 * never wrote to it (the thank-you after a digital purchase is the one thing it sends first). Old buyer-owner DMs stay
 * personal. The chat itself (sending, reading, editing) is messaging.service, which calls in here.
 */

const PAGE = 30;
const DAY_MS = 86_400_000;

type ShopCommunity = Pick<ICommunity, "_id" | "slug" | "name" | "coverImage" | "ownerId" | "shop" | "shopClosed">;
const SHOP_FIELDS = "slug name coverImage ownerId shop shopClosed";

/** the shop's name in chats: its sign's own name, or "<community> Shop" */
export function shopChatName(c: Pick<ICommunity, "name" | "shop">): string {
  const sign = c.shop?.signName?.trim();
  return sign && sign.toLowerCase() !== "shop" ? sign : `${c.name} Shop`;
}

/** closed by its owner (turned off) or by Klique: chats stay readable, nobody sends */
export const shopChatClosed = (c: Pick<ICommunity, "shop" | "shopClosed">) => !c.shop?.on || !!shopClosedNow(c);

/** "the admins" among the chosen roles (they're a membership level, not a custom role) */
export const RUN_ADMINS = "admin";

/**
 * Who runs the shop (Dec 2026): only its owner; the owner and admins (unset: the default); or the owner and the roles
 * they choose ("roles"), one or more, the admins being one of the choices (RUN_ADMINS), so a role can run it without
 * the admins. The older "role" (admins plus one role) reads as "roles" with the admins and that role picked.
 * Products and shop messages only: money is always the owner's alone (money.service checks the owner itself).
 */
export function runConfigOf(c: Pick<ICommunity, "shop">): { by: "owner" | "admins" | "roles"; admins: boolean; roleIds: string[] } {
  const by = c.shop?.runBy ?? "admins";
  if (by === "owner") return { by, admins: false, roleIds: [] };
  if (by === "admins") return { by, admins: true, roleIds: [] };
  if (by === "role") return { by: "roles", admins: true, roleIds: c.shop?.runRoleId ? [sid(c.shop.runRoleId)] : [] };
  const picks = c.shop?.runRoles ?? [];
  return { by: "roles", admins: picks.includes(RUN_ADMINS), roleIds: picks.filter((x) => x !== RUN_ADMINS) };
}

/** everyone who runs the shop: its owner, then the admins and members with a chosen role, as set */
export async function shopRunners(c: Pick<ICommunity, "_id" | "ownerId" | "shop">): Promise<Types.ObjectId[]> {
  const cfg = runConfigOf(c);
  const ids: Types.ObjectId[] = [c.ownerId];
  const or: Record<string, unknown>[] = [];
  if (cfg.admins) or.push({ role: { $in: ["owner", "admin"] } });
  const roles = cfg.roleIds.filter((r) => Types.ObjectId.isValid(r)).map((r) => new Types.ObjectId(r));
  if (roles.length) or.push({ roleIds: { $in: roles } });
  if (or.length) {
    const rows = await Membership.find({ communityId: c._id, subcommunityId: null, status: "active", $or: or }).select("userId").lean<{ userId: Types.ObjectId }[]>();
    ids.push(...rows.map((r) => r.userId));
  }
  return [...new Map(ids.map((id) => [sid(id), id])).values()];
}

/** Does this person run this shop (its products and messages)? Klique's own admins don't read shop chats. */
export async function runsShop(viewer: Pick<IUser, "_id">, c: Pick<ICommunity, "_id" | "ownerId" | "shop">): Promise<boolean> {
  if (sid(c.ownerId) === sid(viewer._id)) return true;
  const cfg = runConfigOf(c);
  if (cfg.by === "owner") return false;
  const m = await Membership.findOne({ communityId: c._id, userId: viewer._id, subcommunityId: null, status: "active" }).select("role roleIds").lean<{ role: string; roleIds?: Types.ObjectId[] }>();
  if (!m) return false;
  if (m.role === "owner") return true;
  if (cfg.admins && m.role === "admin") return true;
  return (m.roleIds ?? []).some((r) => cfg.roleIds.includes(sid(r)));
}

/** The same rule from what resolveSpaceFor already knows (no extra look-up): for loadShop. */
export function runsShopFrom(c: Pick<ICommunity, "shop">, a: { role?: string | null; canManage?: boolean; roleIds?: string[] }): boolean {
  if (a.role === "owner") return true;
  const cfg = runConfigOf(c);
  if (cfg.by === "owner") return false;
  if (cfg.admins && a.canManage) return true;
  return (a.roleIds ?? []).some((r) => cfg.roleIds.includes(String(r)));
}

/**
 * Who may change the shop's products, its look and its settings (Dec 2026, Jonah): everyone who runs it (unset), or
 * only the admins and roles the owner chose; the owner always. Answering messages and orders stays with runsShop.
 */
export function editsShopFrom(c: Pick<ICommunity, "shop">, a: { role?: string | null; canManage?: boolean; roleIds?: string[] }): boolean {
  if (a.role === "owner") return true;
  const picks = c.shop?.editRoles ?? [];
  if (!picks.length) return runsShopFrom(c, a);
  if (picks.includes(RUN_ADMINS) && a.role === "admin") return true;
  return (a.roleIds ?? []).some((r) => picks.includes(String(r)));
}

const inboxOf = (c: Pick<ICommunity, "shop">): ShopInboxConfig => c.shop?.inbox ?? {};

async function loadRunShop(viewer: IUser, slug: string): Promise<ShopCommunity> {
  const c = await Community.findOne({ slug, deletedAt: null }).select(SHOP_FIELDS).lean<ShopCommunity>();
  if (!c || !c.shop?.openedAt) throw notFound("We couldn't find that shop.");
  if (!(await runsShop(viewer, c))) throw forbidden("Only the people who run this shop can see its messages.");
  return c;
}

const briefOfShop = (c: ShopCommunity, unread: number): MyShopInboxDTO => ({
  slug: c.slug,
  name: shopChatName(c),
  avatarUrl: c.coverImage ?? null,
  unread,
  closed: shopChatClosed(c),
  look: c.shop?.look?.on?.back ?? c.shop?.look?.on?.front ?? null,
});

async function unreadByShop(ids: Types.ObjectId[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await Conversation.aggregate<{ _id: Types.ObjectId; n: number }>([
    { $match: { "shop.communityId": { $in: ids }, "unread.shop": { $gt: 0 } } },
    { $group: { _id: "$shop.communityId", n: { $sum: "$unread.shop" } } },
  ]);
  return new Map(rows.map((r) => [sid(r._id), r.n]));
}

/** The shops you run, for the Shop button at the top of Messages: each with its own unread count. */
export async function myShopInboxes(viewer: IUser): Promise<MyShopInboxDTO[]> {
  const ms = await Membership.find({ userId: viewer._id, subcommunityId: null, status: "active", $or: [{ role: { $in: ["owner", "admin"] } }, { "roleIds.0": { $exists: true } }] }).select("communityId").lean<{ communityId: Types.ObjectId }[]>();
  const owned = await Community.find({ ownerId: viewer._id, deletedAt: null }).select("_id").lean<{ _id: Types.ObjectId }[]>();
  const ids = [...new Map([...ms.map((m) => m.communityId), ...owned.map((o) => o._id)].map((x) => [sid(x), x])).values()];
  if (!ids.length) return [];
  const shops = await Community.find({ _id: { $in: ids }, deletedAt: null, "shop.openedAt": { $ne: null } }).select(SHOP_FIELDS).lean<ShopCommunity[]>();
  const mine: ShopCommunity[] = [];
  for (const c of shops) if (await runsShop(viewer, c)) mine.push(c);
  const unread = await unreadByShop(mine.map((c) => c._id));
  return mine.map((c) => briefOfShop(c, unread.get(sid(c._id)) ?? 0)).sort((a, b) => b.unread - a.unread || a.name.localeCompare(b.name));
}

/** The shop's chats, newest first: search by the buyer's name or handle, or what was said last. */
export async function shopInbox(viewer: IUser, slug: string, opts: { q?: string; before?: string } = {}): Promise<ShopInboxDTO> {
  const c = await loadRunShop(viewer, slug);
  const q = opts.q?.trim().slice(0, 60) ?? "";
  const filter: Record<string, unknown> = { "shop.communityId": c._id, lastMessage: { $ne: null } };
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const people = await User.find({ $or: [{ displayName: rx }, { handle: rx }] }).select("_id").limit(200).lean<{ _id: Types.ObjectId }[]>();
    filter.$or = [{ "shop.buyerId": { $in: people.map((p) => p._id) } }, { "lastMessage.body": rx }];
  }
  if (opts.before && !Number.isNaN(Date.parse(opts.before))) filter.lastMessageAt = { $lt: new Date(opts.before) };
  const rows = await Conversation.find(filter).sort({ lastMessageAt: -1 }).limit(PAGE + 1).lean<IConversation[]>();
  const { shopChatRows } = await import("./messaging.service");
  const chats: ConversationDTO[] = await shopChatRows(rows.slice(0, PAGE), viewer);
  const unread = await unreadByShop([c._id]);
  return { shop: { ...briefOfShop(c, unread.get(sid(c._id)) ?? 0), communityName: c.name }, chats, hasMore: rows.length > PAGE };
}

/** Mark all as read: every chat in the shop's inbox. */
export async function markShopRead(viewer: IUser, slug: string) {
  const c = await loadRunShop(viewer, slug);
  const res = await Conversation.updateMany({ "shop.communityId": c._id, "unread.shop": { $gt: 0 } }, { $set: { "unread.shop": 0 } });
  if (res.modifiedCount) emitDm(await shopRunners(c), c._id);
  return { read: true };
}

async function loadShopChat(viewer: IUser, slug: string, id: string) {
  const c = await loadRunShop(viewer, slug);
  if (!Types.ObjectId.isValid(id)) throw notFound("We couldn't find that chat.");
  const convo = await Conversation.findOne({ _id: id, "shop.communityId": c._id }).lean<IConversation>();
  if (!convo?.shop) throw notFound("We couldn't find that chat.");
  return { c, convo, shop: convo.shop };
}

/** Mark a chat as done (or not): it shows as done in the shop's list until the buyer writes again. */
export async function setShopChatDone(viewer: IUser, slug: string, id: string, done: boolean) {
  const { c, convo } = await loadShopChat(viewer, slug, id);
  // an order still open in it: not done yet (Dec 2026), so nothing in progress gets lost from the list
  if (done) {
    const { ShopOrder } = await import("../models/ShopOrder");
    const open = await ShopOrder.findOne({ conversationId: convo._id, stage: { $in: ["new", "packed", "sent"] } }).select("number").lean<{ number: number }>();
    if (open) throw conflict(`Order #${open.number} is still open. Mark it done or cancel it first.`);
  }
  await Conversation.updateOne({ _id: convo._id }, { $set: { "shop.doneAt": done ? new Date() : null, ...(done ? { "unread.shop": 0 } : {}) } });
  emitDm(await shopRunners(c), convo._id);
  return { done };
}

/** Block a buyer from messaging the shop (not from the community), or unblock them. */
export async function setShopBlock(viewer: IUser, slug: string, buyerId: string, on: boolean) {
  const c = await loadRunShop(viewer, slug);
  if (!Types.ObjectId.isValid(buyerId)) throw notFound("We couldn't find that person.");
  const id = new Types.ObjectId(buyerId);
  if (on && (await runsShop({ _id: id }, c))) throw badRequest("They run this shop with you.");
  await Community.updateOne({ _id: c._id }, on ? { $addToSet: { "shop.blocked": id } } : { $pull: { "shop.blocked": id } });
  const convo = await Conversation.findOne({ participantKey: shopChatKey(c._id, id) }).select("_id").lean<{ _id: Types.ObjectId }>();
  if (convo) emitDm([id, ...(await shopRunners(c))], convo._id);
  return { blocked: on };
}

export const shopBlocks = (c: Pick<ICommunity, "shop">, buyerId: Types.ObjectId | string) => (c.shop?.blocked ?? []).some((b) => sid(b) === sid(buyerId));

/* ------------------------------- settings ------------------------------- */

function settingsDto(c: ShopCommunity, viewer: IUser, roles: { id: string; name: string }[], blocked: ConversationDTO["other"][]): ShopInboxSettingsDTO {
  const inbox = inboxOf(c);
  return {
    autoReply: { on: !!inbox.autoReply?.on, text: inbox.autoReply?.text || SHOP_AUTO_REPLY },
    away: { on: !!inbox.away?.on, text: inbox.away?.text ?? "", until: inbox.away?.until ? new Date(inbox.away.until).toISOString() : null },
    thanks: { on: !!inbox.thanks?.on, text: inbox.thanks?.text || SHOP_THANKS },
    quick: inbox.quick ?? SHOP_QUICK_DEFAULT,
    runBy: runConfigOf(c).by,
    runRoles: [...(runConfigOf(c).by === "roles" && runConfigOf(c).admins ? [RUN_ADMINS] : []), ...runConfigOf(c).roleIds],
    editRoles: c.shop?.editRoles?.length ? c.shop.editRoles : null,
    roles,
    canSetRunBy: sid(c.ownerId) === sid(viewer._id),
    blocked,
  };
}

async function settingsFor(c: ShopCommunity, viewer: IUser): Promise<ShopInboxSettingsDTO> {
  const [roles, briefs] = await Promise.all([
    CommunityRole.find({ communityId: c._id, botAppId: null }).sort({ position: -1 }).select("name builtin").lean<{ _id: Types.ObjectId; name: string; builtin: string | null }[]>(),
    loadBriefs(c.shop?.blocked ?? []),
  ]);
  return settingsDto(c, viewer, roles.filter((r) => r.builtin !== "admin").map((r) => ({ id: sid(r._id), name: r.name })), [...briefs.values()]);
}

export async function getShopInboxSettings(viewer: IUser, slug: string): Promise<ShopInboxSettingsDTO> {
  return settingsFor(await loadRunShop(viewer, slug), viewer);
}

export interface ShopInboxPatch {
  autoReply?: { on: boolean; text: string };
  away?: { on: boolean; text: string; until: string | null };
  thanks?: { on: boolean; text: string };
  quick?: string[];
  runBy?: "owner" | "admins" | "roles";
  /** with "roles": the chosen roles' ids, and RUN_ADMINS for the admins */
  runRoles?: string[];
  /** who may change products: null, everyone who runs the shop; else the admins (RUN_ADMINS) and roles chosen */
  editRoles?: string[] | null;
}

export async function updateShopInboxSettings(viewer: IUser, slug: string, patch: ShopInboxPatch): Promise<ShopInboxSettingsDTO> {
  const c = await loadRunShop(viewer, slug);
  const clip = (s: string) => s.trim().slice(0, SHOP_INBOX_TEXT_MAX);
  const set: Record<string, unknown> = {};
  if (patch.autoReply) set["shop.inbox.autoReply"] = { on: patch.autoReply.on, text: clip(patch.autoReply.text) || SHOP_AUTO_REPLY };
  if (patch.thanks) set["shop.inbox.thanks"] = { on: patch.thanks.on, text: clip(patch.thanks.text) || SHOP_THANKS };
  if (patch.away) {
    const until = patch.away.until && !Number.isNaN(Date.parse(patch.away.until)) ? new Date(patch.away.until) : null;
    set["shop.inbox.away"] = { on: patch.away.on, text: clip(patch.away.text), until };
  }
  if (patch.quick) {
    const next = [...new Set(patch.quick.map((q) => q.trim().slice(0, SHOP_QUICK_LEN)).filter(Boolean))];
    // up to 2 (Dec 2026); a shop that saved more before keeps those, but nothing new goes in past 2
    const had = inboxOf(c).quick ?? SHOP_QUICK_DEFAULT;
    if (next.length > SHOP_QUICK_MAX && next.some((q) => !had.includes(q))) throw badRequest(`A shop has up to ${SHOP_QUICK_MAX} quick replies. Remove one to add another.`);
    set["shop.inbox.quick"] = next.slice(0, Math.max(SHOP_QUICK_MAX, had.length));
  }
  if (patch.runBy !== undefined || patch.runRoles !== undefined) {
    // who runs the shop is the owner's alone
    if (sid(c.ownerId) !== sid(viewer._id)) throw forbidden("Only the community's owner can choose who runs the shop.");
    const by = patch.runBy ?? runConfigOf(c).by;
    let picks: string[] = [];
    if (by === "roles") {
      const want = [...new Set(patch.runRoles ?? [])];
      const ids = want.filter((x) => x !== RUN_ADMINS && Types.ObjectId.isValid(x));
      const found = ids.length ? await CommunityRole.find({ _id: { $in: ids }, communityId: c._id, botAppId: null, builtin: { $ne: "admin" } }).select("_id").lean<{ _id: Types.ObjectId }[]>() : [];
      picks = [...(want.includes(RUN_ADMINS) ? [RUN_ADMINS] : []), ...found.map((r) => sid(r._id))];
      if (!picks.length) throw badRequest("Pick at least one role.");
    }
    set["shop.runBy"] = by;
    set["shop.runRoles"] = picks;
    set["shop.runRoleId"] = null;
  }
  if (patch.editRoles !== undefined) {
    if (sid(c.ownerId) !== sid(viewer._id)) throw forbidden("Only the community's owner can choose who changes the products.");
    let picks: string[] | null = null;
    if (patch.editRoles) {
      const want = [...new Set(patch.editRoles)];
      const ids = want.filter((x) => x !== RUN_ADMINS && Types.ObjectId.isValid(x));
      const found = ids.length ? await CommunityRole.find({ _id: { $in: ids }, communityId: c._id, botAppId: null, builtin: { $ne: "admin" } }).select("_id").lean<{ _id: Types.ObjectId }[]>() : [];
      picks = [...(want.includes(RUN_ADMINS) ? [RUN_ADMINS] : []), ...found.map((r) => sid(r._id))];
      if (!picks.length) throw badRequest("Pick the admins or at least one role.");
    }
    set["shop.editRoles"] = picks;
  }
  // shop.inbox was null (or unset): fill it whole, since a path inside null can't be set
  if (!c.shop?.inbox && Object.keys(set).some((k) => k.startsWith("shop.inbox."))) {
    const whole: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(set)) {
      if (!k.startsWith("shop.inbox.")) continue;
      whole[k.slice("shop.inbox.".length)] = v;
      delete set[k];
    }
    set["shop.inbox"] = whole;
  }
  if (Object.keys(set).length) await Community.updateOne({ _id: c._id }, { $set: set });
  const fresh = await Community.findById(c._id).select(SHOP_FIELDS).lean<ShopCommunity>();
  return settingsFor(fresh ?? c, viewer);
}

/* --------------------------- buyers write to the shop --------------------------- */

/**
 * A buyer opens their chat with a shop (its Message button, or a product's): made the first time they write. Not for
 * the shop's own people, a closed shop, or someone the shop blocked; a few new shop chats an hour at most.
 */
export async function openShopChat(viewer: IUser, c: ShopCommunity, first?: { body: string; itemId?: Types.ObjectId }): Promise<{ conversationId: string; sent: boolean }> {
  if (await runsShop(viewer, c)) throw badRequest("You run this shop: its messages are under Shop in Messages.");
  const key = shopChatKey(c._id, viewer._id);
  let convo = await Conversation.findOne({ participantKey: key }).lean<IConversation>();
  if (shopBlocks(c, viewer._id)) throw forbidden("You can't message this shop.");
  if (!convo) {
    if (shopChatClosed(c)) throw forbidden("This shop is closed, so it isn't taking messages.");
    await limitShared(`shop-chat-new:${sid(viewer._id)}`, SHOP_NEW_CHATS_HOUR, 60 * 60_000, "You've started a lot of shop chats in the last hour. Try again later.");
    try {
      const made = await Conversation.create({ participants: [viewer._id], participantKey: key, unread: { [sid(viewer._id)]: 0, shop: 0 }, shop: { communityId: c._id, buyerId: viewer._id } });
      convo = made.toObject() as IConversation;
    } catch (err) {
      if ((err as { code?: number }).code === 11000) convo = await Conversation.findOne({ participantKey: key }).lean<IConversation>();
      else throw err;
    }
  }
  if (!convo) throw notFound("We couldn't start that chat.");
  const conversationId = sid(convo._id);
  if (!first) return { conversationId, sent: false };
  if (shopChatClosed(c)) return { conversationId, sent: false };
  // asked about this product already: just the chat (and at most 5 products asked about a day)
  if (first.itemId) {
    if (await Message.exists({ conversationId: convo._id, senderId: viewer._id, shopItemId: first.itemId, body: first.body })) return { conversationId, sent: false };
    const today = await Message.countDocuments({ conversationId: convo._id, senderId: viewer._id, shopItemId: { $ne: null }, createdAt: { $gte: new Date(Date.now() - DAY_MS) } });
    if (today >= 5) return { conversationId, sent: false };
  }
  const { sendMessage } = await import("./messaging.service");
  await sendMessage(viewer, conversationId, { body: first.body, ...(first.itemId ? { shopItemId: sid(first.itemId) } : {}) });
  return { conversationId, sent: true };
}

/** "Message the shop" (no product): the buyer's chat with it, by the community's address. */
export async function messageShop(viewer: IUser, slug: string) {
  const c = await Community.findOne({ slug, deletedAt: null }).select(SHOP_FIELDS).lean<ShopCommunity>();
  if (!c || !c.shop?.openedAt) throw notFound("We couldn't find that shop.");
  const mine = await Conversation.findOne({ participantKey: shopChatKey(c._id, viewer._id) }).select("_id").lean<{ _id: Types.ObjectId }>();
  if (mine) return { conversationId: sid(mine._id), sent: false };
  if (!c.shop.on) throw new ApiError(403, "This shop is closed, so it isn't taking messages.", { code: "shop_closed" });
  return openShopChat(viewer, c);
}

/**
 * After a buyer writes: the auto-reply (or the away line), at most once a day per chat, and only while nobody from
 * the shop answered in the last day.
 */
export async function autoReplyAfter(convo: IConversation, c: ShopCommunity) {
  const inbox = inboxOf(c);
  const awayOn = !!inbox.away?.on && (!inbox.away.until || +new Date(inbox.away.until) > Date.now());
  if (!awayOn && !inbox.autoReply?.on) return;
  if (convo.shop?.autoAt && Date.now() - +new Date(convo.shop.autoAt) < DAY_MS) return;
  const since = new Date(Date.now() - DAY_MS);
  if (!awayOn && (await Message.exists({ conversationId: convo._id, asShop: true, auto: { $exists: false }, createdAt: { $gte: since } }))) return;
  const claimed = await Conversation.updateOne({ _id: convo._id, $or: [{ "shop.autoAt": null }, { "shop.autoAt": { $lt: since } }] }, { $set: { "shop.autoAt": new Date() } });
  if (!claimed.modifiedCount) return;
  const body = awayOn ? shopAwayLine(inbox.away?.text, inbox.away?.until ?? null) : inbox.autoReply?.text || SHOP_AUTO_REPLY;
  await postAsShop(convo, c, body, awayOn ? "away" : "reply");
}

/** a message from the shop on its own (no person behind it): the auto-reply, away line or thank-you */
async function postAsShop(convo: Pick<IConversation, "_id" | "shop">, c: ShopCommunity, body: string, auto: "reply" | "away" | "thanks") {
  const buyerId = convo.shop!.buyerId;
  const msg = await Message.create({ conversationId: convo._id, senderId: c.ownerId, body, sticker: null, images: [], asShop: true, auto });
  await Conversation.updateOne({ _id: convo._id }, { $set: { lastMessage: { body: body.slice(0, 140), senderId: c.ownerId, createdAt: msg.createdAt }, lastMessageAt: msg.createdAt }, $inc: { [`unread.${sid(buyerId)}`]: 1 } });
  emitDm([buyerId, ...(await shopRunners(c))], convo._id);
  notify([buyerId], { title: shopChatName(c), body: body.slice(0, 140), data: { type: "dm", conversationId: sid(convo._id) } }, { category: "messages", ref: `dm:${sid(convo._id)}` });
}

/** The thank-you after a digital purchase, when the shop turned it on: the one message a shop sends first. */
export async function thankBuyer(communityId: Types.ObjectId, buyerId: Types.ObjectId) {
  const c = await Community.findById(communityId).select(SHOP_FIELDS).lean<ShopCommunity>();
  const thanks = c ? inboxOf(c).thanks : null;
  if (!c || !thanks?.on || shopBlocks(c, buyerId)) return;
  const key = shopChatKey(c._id, buyerId);
  let convo = await Conversation.findOne({ participantKey: key }).lean<IConversation>();
  if (!convo) {
    try {
      convo = (await Conversation.create({ participants: [buyerId], participantKey: key, unread: { [sid(buyerId)]: 0, shop: 0 }, shop: { communityId: c._id, buyerId } })).toObject() as IConversation;
    } catch (err) {
      if ((err as { code?: number }).code === 11000) convo = await Conversation.findOne({ participantKey: key }).lean<IConversation>();
      else throw err;
    }
  }
  if (!convo) return;
  await postAsShop(convo, c, thanks.text || SHOP_THANKS, "thanks");
}

export { SHOP_FIELDS, type ShopCommunity };
