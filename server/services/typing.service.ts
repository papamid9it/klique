import "server-only";
import { Types } from "mongoose";
import type { TypingDTO, TypingTarget } from "@/lib/types";
import { notFound } from "../http/errors";
import { rateLimit } from "../http/rate-limit";
import { Conversation, type IConversation } from "../models/Conversation";
import type { IUser } from "../models/User";
import { typingChannel } from "./channels.service";
import { typingCrew } from "./crews.service";
import { sid } from "./helpers";
import { publish, rtChannel } from "./realtime";
import { resolveSpaceFor } from "./spaces.service";

/**
 * "X is typing…": who's typing where, for a few seconds after each sign of it. Browsers send one every few seconds
 * while someone types, and one when they stop (sent, cleared, left). With Ably the others hear it at once; without
 * it they ask (GET) every few seconds. Kept in this server's memory only: it's gone in seconds anyway, and with
 * several servers and no Ably a typer on another one simply isn't shown.
 */
const TTL = 6_000;
const live = new Map<string, Map<string, { name: string; until: number }>>();

function sweep(where: string) {
  const m = live.get(where);
  if (!m) return null;
  const now = Date.now();
  for (const [id, t] of m) if (t.until < now) m.delete(id);
  if (!m.size) live.delete(where);
  return live.get(where) ?? null;
}

/**
 * Shared by every server (Dec 2026): the live site runs on several, so a phone or browser asking "who's typing?"
 * (no live connection) could reach one that never heard the typer. Kept a few seconds in the shared cache too; this
 * server's own copy is merged with it. Two commands per sign of typing at most, and only reads while someone asks.
 */
async function loadShared(where: string) {
  const { cacheGet } = await import("../cache");
  const saved = await cacheGet<Record<string, { name: string; until: number }>>(`typing:${where}`).catch(() => null);
  if (!saved) return;
  const m = live.get(where) ?? new Map<string, { name: string; until: number }>();
  for (const [id, t] of Object.entries(saved)) if (!m.has(id) || m.get(id)!.until < t.until) m.set(id, t);
  if (m.size) live.set(where, m);
}
async function saveShared(where: string) {
  const { cacheSet, cacheDel } = await import("../cache");
  const m = sweep(where);
  if (!m?.size) return void (await cacheDel(`typing:${where}`).catch(() => {}));
  await cacheSet(`typing:${where}`, Object.fromEntries(m), Math.ceil(TTL / 1000) + 2).catch(() => {});
}

/** Where a chat's typing lives, after checking the person may post in it, and who should hear about it. */
/**
 * A shop's chat (Dec 2026): a buyer talks to the shop, never to whoever answers, so to the buyer a staff member typing
 * is the shop typing (its name, never theirs). The staff see the buyer by name, and each other.
 */
type ShopSide = { buyer: string; staff: string[]; shopId: string; shopName: string; viewerIsStaff: boolean };

async function resolve(viewer: IUser, t: TypingTarget): Promise<{ where: string; channels: string[]; shop?: ShopSide }> {
  if (t.kind === "channel") {
    const { space, access } = await resolveSpaceFor(viewer, t.slug, t.sub ?? undefined);
    const channel = await typingChannel(viewer, space, access, t.channel);
    // only the people looking at that room hear who's typing (Dec 2026): its own channel, not the whole community (or
    // group), so a busy community isn't told about every room, and nobody hears who's typing in a room they can't see
    return { where: `ch:${sid(channel._id)}`, channels: [rtChannel.room(channel._id)] };
  }
  if (t.kind === "dm") {
    if (!Types.ObjectId.isValid(t.id)) throw notFound("We couldn't find that conversation.");
    const c = await Conversation.findById(t.id).select("participants shop").lean<Pick<IConversation, "participants" | "shop">>();
    if (!c) throw notFound("We couldn't find that conversation.");
    if (c.shop) {
      // the buyer, and whoever runs the shop (shop-inbox shopRunners): nobody else hears it
      const { Community } = await import("../models/Community");
      const community = await Community.findById(c.shop.communityId).select("_id ownerId shop name").lean<import("../models/Community").ICommunity>();
      if (!community) throw notFound("We couldn't find that conversation.");
      const { shopRunners } = await import("./shop-inbox.service");
      const staff = (await shopRunners(community)).map(sid);
      const buyer = sid(c.shop.buyerId);
      const me = sid(viewer._id);
      if (me !== buyer && !staff.includes(me)) throw notFound("We couldn't find that conversation.");
      const shop: ShopSide = { buyer, staff, shopId: `shop:${sid(community._id)}`, shopName: community.shop?.signName || community.shop?.name || community.name, viewerIsStaff: me !== buyer };
      return { where: `dm:${t.id}`, channels: [buyer, ...staff].map((u) => rtChannel.user(u)), shop };
    }
    if (!c.participants.some((p) => sid(p) === sid(viewer._id))) throw notFound("We couldn't find that conversation.");
    return { where: `dm:${t.id}`, channels: c.participants.map((p) => rtChannel.user(p)) };
  }
  const crew = await typingCrew(viewer, t.id);
  return { where: `crew:${sid(crew.id)}`, channels: crew.members.map((m) => rtChannel.user(m)) };
}

const others = (where: string, viewer: IUser, shop?: ShopSide): TypingDTO => {
  const list = [...(sweep(where) ?? new Map()).entries()].filter(([id]) => id !== sid(viewer._id));
  // the buyer of a shop's chat: any of its staff typing is the shop typing, once
  if (shop && !shop.viewerIsStaff) {
    const staffTyping = list.some(([id]) => shop.staff.includes(id));
    return { where, typing: [...list.filter(([id]) => !shop.staff.includes(id)).map(([id, t]) => ({ id, name: t.name })), ...(staffTyping ? [{ id: shop.shopId, name: shop.shopName }] : [])] };
  }
  return { where, typing: list.map(([id, t]) => ({ id, name: t.name })) };
};

/** Who else is typing in this chat. */
export async function whoIsTyping(viewer: IUser, t: TypingTarget): Promise<TypingDTO> {
  const r = await resolve(viewer, t);
  await loadShared(r.where);
  return others(r.where, viewer, r.shop);
}

/** They're typing (`on`), or stopped. The others hear it live when Ably is set up. */
export async function setTyping(viewer: IUser, t: TypingTarget, on: boolean): Promise<TypingDTO> {
  rateLimit(`typing:${sid(viewer._id)}`, 60, 60_000);
  const { where, channels, shop } = await resolve(viewer, t);
  await loadShared(where);
  const me = sid(viewer._id);
  const m = sweep(where) ?? new Map<string, { name: string; until: number }>();
  const was = m.has(me);
  if (on) m.set(me, { name: viewer.displayName, until: Date.now() + TTL });
  else m.delete(me);
  if (m.size) live.set(where, m);
  else live.delete(where);
  await saveShared(where);
  // a ping when it starts and every few seconds while it lasts (the browser throttles), and one when it stops
  if (on || was) {
    if (shop?.viewerIsStaff) {
      // the buyer sees the shop typing; the other staff see who
      publish([rtChannel.user(shop.buyer)], { type: "typing", where, user: { id: shop.shopId, name: shop.shopName }, on });
      publish(shop.staff.filter((u) => u !== me).map((u) => rtChannel.user(u)), { type: "typing", where, user: { id: me, name: viewer.displayName }, on });
    } else publish(channels, { type: "typing", where, user: { id: me, name: viewer.displayName }, on });
  }
  return others(where, viewer, shop);
}
