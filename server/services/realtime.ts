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

export const emitChannel = (communityId: Types.ObjectId | string, channelId: Types.ObjectId | string) =>
  publish([rtChannel.community(communityId)], { type: "channel", communityId: String(communityId), channelId: String(channelId) });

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

/** A short-lived, listen-only Ably token limited to this person's own channels. */
export async function realtimeToken(viewer: IUser): Promise<RealtimeTokenDTO> {
  const c = client();
  if (!c) throw new ApiError(503, "Realtime isn't set up on this server (ABLY_API_KEY).", { code: "realtime_not_configured" });
  const [mine, groups] = await Promise.all([
    Membership.find({ userId: viewer._id, subcommunityId: null, status: "active" }).select("communityId").limit(MAX_COMMUNITIES).lean<{ communityId: Types.ObjectId }[]>(),
    Membership.find({ userId: viewer._id, subcommunityId: { $ne: null }, status: "active" }).select("subcommunityId").limit(MAX_COMMUNITIES).lean<{ subcommunityId: Types.ObjectId }[]>(),
  ]);
  const channels = [rtChannel.user(viewer._id), ...mine.map((m) => rtChannel.community(m.communityId)), ...groups.map((g) => rtChannel.group(g.subcommunityId))];
  const capability: Record<string, string[]> = {};
  for (const name of channels) capability[name] = ["subscribe"];
  const tokenRequest = await c.auth.createTokenRequest({ clientId: String(viewer._id), capability: JSON.stringify(capability), ttl: 60 * 60 * 1000 });
  return { tokenRequest: tokenRequest as unknown as Record<string, unknown>, channels };
}
