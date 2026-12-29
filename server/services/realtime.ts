import * as Ably from "ably";
import { after } from "next/server";
import type { Types } from "mongoose";
import type { RealtimeEvent, RealtimeTokenDTO, MessageDTO } from "@/lib/types";
import { ApiError } from "../http/errors";
import { ablyKey } from "../env";
import { Membership } from "../models/Membership";
import type { IUser } from "../models/User";

/**
 * Realtime = Ably pub/sub. The server publishes a small ping ("something changed in channel X") after a write;
 * open clients receive it instantly and fetch the real content through the normal, permission-checked API.
 * Nothing sensitive travels over Ably. Without ABLY_API_KEY every call here is a quiet no-op.
 */
let rest: Ably.Rest | null | undefined;
const client = () => (rest !== undefined ? rest : (rest = ablyKey() ? new Ably.Rest({ key: ablyKey()! }) : null));

export const rtChannel = {
  user: (id: Types.ObjectId | string) => `user:${String(id)}`,
  community: (id: Types.ObjectId | string) => `community:${String(id)}`,
  /** a private group's own channel: only its members may listen (typing in its rooms, which names who's there) */
  group: (id: Types.ObjectId | string) => `group:${String(id)}`,
  /** one room (Dec 2026, big chats): only the people looking at it listen, each let in by the token after a check */
  room: (id: Types.ObjectId | string) => `room:${String(id)}`,
};

/** Their own account changed (a plan given, bought or ended): their open apps load it again at once. */
export function accountChanged(userId: Types.ObjectId | string) {
  publish([rtChannel.user(userId)], { type: "account" });
}

/** Fire-and-forget: never slows or fails the request that caused it. */
export function publish(channels: string[], event: RealtimeEvent) {
  const c = client();
  if (!c || channels.length === 0) return;
  const run = async () => {
    await Promise.all(
      channels.map((name) =>
        c.channels
          .get(name)
          .publish("e", event)
          .catch((err: unknown) => console.warn("[realtime] publish failed:", (err as Error)?.message)),
      ),
    );
  };
  try {
    after(run); // runs once the response is on its way (also keeps serverless functions alive for it)
  } catch {
    void run(); // outside a request (seed scripts, tests)
  }
}

/** The same, waited for (inside work already running after the response, where `after` can't be used again). */
export async function publishNow(channels: string[], event: RealtimeEvent) {
  const c = client();
  if (!c || channels.length === 0) return;
  await Promise.all(channels.map((name) => c.channels.get(name).publish("e", event).catch((err: unknown) => console.warn("[realtime] publish failed:", (err as Error)?.message))));
}

/**
 * Something changed in a room (Dec 2026, big chats): told on the room's own channel, so only the people looking at it
 * hear it (and fetch it). `messageId`: it's only a new message, so open chats fetch just what's after the newest they
 * have; edits, deletions, reactions and pins send it without, and those chats refresh what's on screen. The rest of
 * the community gets one small "something's new here" for its lists and dots, at most about every 8 seconds
 * (communityActivity), not one per message.
 */
export const emitChannel = (communityId: Types.ObjectId | string, channelId: Types.ObjectId | string, messageId?: Types.ObjectId | string) => {
  publish([rtChannel.room(channelId)], { type: "channel", communityId: String(communityId), channelId: String(channelId), ...(messageId ? { messageId: String(messageId) } : {}) });
  communityActivity(communityId, channelId);
};

// the lists that use it reload at most every 8–15 seconds anyway: one every 8 seconds per community is plenty (and the
// delayed one below stays well inside any server's time limit for work after the answer)
const ACTIVITY_MS = 8_000;
/**
 * The community's lists (the rail, Home, its rooms' unread counts) hear that something changed: at once for the first
 * in a while, then at most once more ~8 seconds on (the last change of a burst is never left out), whatever the number
 * of messages or servers (a claim in the shared cache).
 */
export function communityActivity(communityId: Types.ObjectId | string, channelId?: Types.ObjectId | string) {
  const cid = String(communityId);
  const event = { type: "activity" as const, communityId: cid, ...(channelId ? { channelId: String(channelId) } : {}) };
  if (!client()) return;
  const run = async () => {
    const { cacheClaim } = await import("../cache");
    if (await cacheClaim(`rt-activity:${cid}`, ACTIVITY_MS)) return publishNow([rtChannel.community(cid)], event);
    // inside the quiet time: one more at its end carries everything since (one per community, not one per message)
    if (!(await cacheClaim(`rt-activity-tail:${cid}`, ACTIVITY_MS))) return;
    // sent as its claim runs out: anything after it starts a new round, so nothing is left unsaid
    await new Promise((r) => setTimeout(r, ACTIVITY_MS));
    await publishNow([rtChannel.community(cid)], { type: "activity", communityId: cid });
  };
  try {
    after(() => run().catch(() => {}));
  } catch {
    void run().catch(() => {});
  }
}

/** A community's list of rooms changed (a room or category made, moved or removed): its members' lists reload. */
export const emitRooms = (communityId: Types.ObjectId | string) => publish([rtChannel.community(communityId)], { type: "activity", communityId: String(communityId) });

/** Something was deleted: everyone in its community with a list open drops it (no community: nothing to tell). */
export const emitRemoved = (communityId: Types.ObjectId | string | null | undefined, what: "post" | "topic" | "event" | "klique", id: Types.ObjectId | string) => {
  if (communityId) publish([rtChannel.community(communityId)], { type: "removed", what, id: String(id) });
};

/** A post's love, comments or comment reactions changed: everyone in its community with it open refreshes it. */
export const emitPost = (communityId: Types.ObjectId | string, postId: Types.ObjectId | string) => publish([rtChannel.community(communityId)], { type: "post", postId: String(postId) });

/** A community's own settings changed (name, picture, tabs, rules…): its members' open pages and lists reload it. */
export const emitCommunity = (communityId: Types.ObjectId | string, slug: string) =>
  publish([rtChannel.community(communityId)], { type: "community", communityId: String(communityId), slug });

export const emitTopic = (communityId: Types.ObjectId | string, topicId: Types.ObjectId | string) =>
  publish([rtChannel.community(communityId)], { type: "topic", communityId: String(communityId), topicId: String(topicId) });

export const emitDm = (participants: (Types.ObjectId | string)[], conversationId: Types.ObjectId | string, message?: MessageDTO) =>
  publish(
    participants.map((p) => rtChannel.user(p)),
    { type: "dm", conversationId: String(conversationId), ...(message ? { message } : {}) },
  );

// as many as anyone may be in (Pro joins up to 200, Admin → Plans), with room: past it, those chats fall back to checking
const MAX_COMMUNITIES = 250;

/** the most rooms one token listens to (the room open, a thread beside it, a live's chat; a few spare) */
const MAX_ROOMS = 6;

/**
 * May they listen to this room's own channel (Dec 2026): the same rule as reading it. A thread goes by its room; a
 * board post's or a live's chat by its community (anyone who can see the community reads those); everything else by
 * who can see the room (room-readers). Site admins may listen anywhere they may look.
 */
async function mayListenRoom(viewer: IUser, id: string): Promise<boolean> {
  const { Types: T } = await import("mongoose");
  if (!T.ObjectId.isValid(id)) return false;
  const { Channel } = await import("../models/Channel");
  let ch = await Channel.findById(id).lean<import("../models/Channel").IChannel>();
  if (!ch) return false;
  const { isSiteAdmin } = await import("../policies/hosting");
  if (isSiteAdmin(viewer)) return true;
  if (ch.parentChannelId) {
    const parent = await Channel.findById(ch.parentChannelId).lean<import("../models/Channel").IChannel>();
    if (!parent) return false;
    ch = { ...ch, visibility: parent.visibility, overrides: parent.overrides, categoryOverrides: parent.categoryOverrides, subcommunityId: parent.subcommunityId };
  }
  if (ch.topicId) {
    const { Community } = await import("../models/Community");
    const c = await Community.findById(ch.communityId).select("privacy").lean<{ privacy?: string }>();
    if (c?.privacy === "public") return true;
    return !!(await Membership.exists({ userId: viewer._id, communityId: ch.communityId, subcommunityId: null, status: "active" }));
  }
  const { roomReaders } = await import("./room-readers");
  return (await roomReaders(ch, { only: [viewer._id] })).length > 0;
}

/**
 * A short-lived, listen-only Ably token limited to this person's own channels: theirs, their communities' and groups',
 * and the rooms they have open right now (`rooms`, each checked).
 */
export async function realtimeToken(viewer: IUser, rooms: string[] = []): Promise<RealtimeTokenDTO> {
  const c = client();
  if (!c) throw new ApiError(503, "Realtime isn't set up on this server (ABLY_API_KEY).", { code: "realtime_not_configured" });
  const [mine, groups] = await Promise.all([
    Membership.find({ userId: viewer._id, subcommunityId: null, status: "active" }).select("communityId").limit(MAX_COMMUNITIES).lean<{ communityId: Types.ObjectId }[]>(),
    Membership.find({ userId: viewer._id, subcommunityId: { $ne: null }, status: "active" }).select("subcommunityId").limit(MAX_COMMUNITIES).lean<{ subcommunityId: Types.ObjectId }[]>(),
  ]);
  // the newest few (the apps send the most recently opened last)
  const wanted = [...new Set(rooms)].slice(-MAX_ROOMS);
  const allowed = (await Promise.all(wanted.map(async (id) => ((await mayListenRoom(viewer, id).catch(() => false)) ? id : null)))).filter((x): x is string => !!x);
  const channels = [rtChannel.user(viewer._id), ...mine.map((m) => rtChannel.community(m.communityId)), ...groups.map((g) => rtChannel.group(g.subcommunityId)), ...allowed.map((id) => rtChannel.room(id))];
  const capability: Record<string, string[]> = {};
  for (const name of channels) capability[name] = ["subscribe"];
  const tokenRequest = await c.auth.createTokenRequest({ clientId: String(viewer._id), capability: JSON.stringify(capability), ttl: 60 * 60 * 1000 });
  return { tokenRequest: tokenRequest as unknown as Record<string, unknown>, channels };
}
