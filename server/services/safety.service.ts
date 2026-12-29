import { dropFriendship } from "./friends.service";
import { FeedPost } from "../models/FeedPost";
import type { Types } from "mongoose";
import type { z } from "zod";
import type { BlockedUserDTO } from "@/lib/types";
import { badRequest, notFound } from "../http/errors";
import { limitShared, rateLimitShared } from "../http/rate-limit";
import { Channel, ChannelMember, ChannelMessage, type IChannel, type IChannelMessage } from "../models/Channel";
import { Community, type ICommunity } from "../models/Community";
import { Conversation } from "../models/Conversation";
import { Ad } from "../models/Ad";
import { Event, type IEvent } from "../models/Event";
import { Message, type IMessage } from "../models/Message";
import { Post, type IPost } from "../models/Post";
import { Block, Report } from "../models/Safety";
import { Crew } from "../models/Crew";
import { Subcommunity, type ISubcommunity } from "../models/Subcommunity";
import { User, type IUser } from "../models/User";
import { canSeeChannel, canViewEvent, spaceAccess } from "../policies/access";
import { toBrief } from "../serializers";
import type { reportSchema } from "../validators/schemas";
import { sid } from "./helpers";
import { ShopItem } from "../models/ShopItem";

/* ------------------------------ blocking ---------------------------- */

export async function blockUser(viewer: IUser, handle: string) {
  const target = await User.findOne({ handle }).select("_id").lean<{ _id: Types.ObjectId }>();
  if (!target) throw notFound("We couldn't find anyone with that handle.");
  if (sid(target._id) === sid(viewer._id)) throw badRequest("You can't block yourself.");
  await Block.updateOne({ blockerId: viewer._id, blockedId: target._id }, {}, { upsert: true });
  await dropFriendship(viewer._id, target._id); // blocking ends any friendship or pending request
  return { blocked: true };
}

export async function unblockUser(viewer: IUser, handle: string) {
  const target = await User.findOne({ handle }).select("_id").lean<{ _id: Types.ObjectId }>();
  if (!target) throw notFound("We couldn't find anyone with that handle.");
  await Block.deleteOne({ blockerId: viewer._id, blockedId: target._id });
  return { blocked: false };
}

/** Newest first, `limit` at a time; `before` is the last one's blockedAt for the next page. */
export async function listBlocked(viewer: IUser, limit = 200, before?: string): Promise<BlockedUserDTO[]> {
  const rows = await Block.find({ blockerId: viewer._id, ...(before ? { createdAt: { $lt: new Date(before) } } : {}) })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean<{ blockedId: Types.ObjectId; createdAt: Date }[]>();
  const users = await User.find({ _id: { $in: rows.map((r) => r.blockedId) } })
    .select("handle displayName avatarUrl avatarFrame nameEffect plan planUntil email country city")
    .lean<IUser[]>();
  const map = new Map(users.map((u) => [sid(u._id), u]));
  return rows.flatMap((r) => {
    const u = map.get(sid(r.blockedId));
    return u ? [{ user: toBrief(u), blockedAt: r.createdAt.toISOString() }] : [];
  });
}

/* ------------------------------ reporting --------------------------- */

/**
 * You can only report what you are allowed to see. This also stops the report
 * endpoint being used to probe whether a private thing exists.
 */
export async function createReport(viewer: IUser, input: z.infer<typeof reportSchema>) {
  await limitShared(`report:${sid(viewer._id)}`, 10, 60 * 60 * 1000, "You've sent a lot of reports in the last hour. Try again later.");
  // and 30 a day: reporting is for real problems, not for flooding the team's queue
  await limitShared(`report-day:${sid(viewer._id)}`, 30, 24 * 60 * 60 * 1000, "You've sent a lot of reports today. Try again tomorrow.");
  let communityId: Types.ObjectId | null = null;

  switch (input.targetType) {
    case "user": {
      const u = await User.exists({ _id: input.targetId });
      if (!u) throw notFound();
      if (input.targetId === sid(viewer._id)) throw badRequest("You can't report yourself.");
      break;
    }
    case "post": {
      const post = await Post.findById(input.targetId).lean<IPost>();
      if (!post) throw notFound();
      const space = await loadSpace(post.communityId, post.subcommunityId);
      if (!(await spaceAccess(space, viewer)).canView) throw notFound();
      communityId = post.communityId;
      break;
    }
    case "shopItem": {
      // a shop's product (Dec 2026), to Klique itself (its owner and admins get their own reports in the shop)
      const x = await ShopItem.findById(input.targetId).select("communityId").lean<{ communityId: Types.ObjectId }>();
      if (!x) throw notFound();
      const space = await loadSpace(x.communityId, null);
      if (!(await spaceAccess(space, viewer)).canView) throw notFound();
      communityId = x.communityId;
      break;
    }
    case "shopReview": {
      // a review of a shop item (Dec 2026), to Klique: anyone who can see the shop (its seller can't delete reviews)
      const { ShopReview } = await import("../models/ShopItem");
      const r = await ShopReview.findById(input.targetId).select("communityId userId").lean<{ communityId: Types.ObjectId; userId: Types.ObjectId }>();
      if (!r) throw notFound();
      if (sid(r.userId) === sid(viewer._id)) throw badRequest("You can't report your own review.");
      const space = await loadSpace(r.communityId, null);
      if (!(await spaceAccess(space, viewer)).canView) throw notFound();
      communityId = r.communityId;
      break;
    }
    case "ad": {
      if (!(await Ad.exists({ _id: input.targetId }))) throw notFound();
      break;
    }
    case "feedPost": {
      const post = await FeedPost.findById(input.targetId).select("communityId authorId").lean<{ communityId: Types.ObjectId; authorId: Types.ObjectId }>();
      if (!post) throw notFound();
      const space = await loadSpace(post.communityId, null);
      if (!(await spaceAccess(space, viewer)).canView) throw notFound();
      if (sid(post.authorId) === sid(viewer._id)) throw badRequest("You can't report yourself.");
      communityId = post.communityId;
      break;
    }
    case "klique": {
      // anyone who can see a klique can report it (the service checks age and access when it's opened)
      const k = await Crew.findById(input.targetId).select("hostId communityId").lean<{ hostId: Types.ObjectId; communityId: Types.ObjectId | null }>();
      if (!k) throw notFound();
      if (sid(k.hostId) === sid(viewer._id)) throw badRequest("You can't report your own klique.");
      communityId = k.communityId;
      break;
    }
    case "live": {
      // a live stream: anyone who can see inside its community (not its own host)
      const { LiveStream } = await import("../models/Live");
      const s = await LiveStream.findById(input.targetId).select("communityId hostId").lean<{ communityId: Types.ObjectId; hostId: Types.ObjectId }>();
      if (!s) throw notFound();
      const space = await loadSpace(s.communityId, null);
      if (!(await spaceAccess(space, viewer)).canView) throw notFound();
      if (sid(s.hostId) === sid(viewer._id)) throw badRequest("You can't report your own stream.");
      communityId = s.communityId;
      break;
    }
    case "event": {
      const event = await Event.findById(input.targetId).lean<IEvent>();
      if (!event || !(await canViewEvent(event, viewer))) throw notFound();
      communityId = event.communityId;
      break;
    }
    case "community": {
      const community = await Community.findById(input.targetId).lean<ICommunity>();
      if (!community) throw notFound();
      const access = await spaceAccess({ community, sub: null }, viewer);
      if (!access.canView && community.privacy === "private") throw notFound();
      communityId = community._id;
      break;
    }
    case "subcommunity": {
      const sub = await Subcommunity.findById(input.targetId).lean<ISubcommunity>();
      if (!sub) throw notFound();
      const space = await loadSpace(sub.communityId, sub._id);
      const access = await spaceAccess(space, viewer);
      if (!access.canView) throw notFound();
      communityId = sub.communityId;
      break;
    }
    case "channelMessage": {
      const msg = await ChannelMessage.findById(input.targetId).lean<IChannelMessage>();
      if (!msg || msg.deletedAt) throw notFound();
      const channel = await Channel.findById(msg.channelId).lean<IChannel>();
      if (!channel) throw notFound();
      const space = await loadSpace(channel.communityId, channel.subcommunityId ?? null);
      const access = await spaceAccess(space, viewer);
      const invited = channel.visibility === "invite" && !!(await ChannelMember.exists({ channelId: channel._id, userId: viewer._id }));
      if (!canSeeChannel(channel, access, invited)) throw notFound();
      if (sid(msg.authorId) === sid(viewer._id)) throw badRequest("You can't report yourself.");
      communityId = channel.communityId;
      break;
    }
    case "topic": {
      // a board post (Dec 2026): anyone who can see inside its community, not its own author
      const { Topic } = await import("../models/Topic");
      const t = await Topic.findById(input.targetId).select("communityId authorId").lean<{ communityId: Types.ObjectId; authorId: Types.ObjectId }>();
      if (!t) throw notFound();
      if (!(await spaceAccess(await loadSpace(t.communityId, null), viewer)).canView) throw notFound();
      if (sid(t.authorId) === sid(viewer._id)) throw badRequest("You can't report yourself.");
      communityId = t.communityId;
      break;
    }
    case "feedComment": {
      // a comment on a photo or video post (Dec 2026)
      const { FeedComment } = await import("../models/FeedPost");
      const cm = await FeedComment.findById(input.targetId).select("communityId authorId deletedAt").lean<{ communityId: Types.ObjectId; authorId: Types.ObjectId; deletedAt?: Date | null }>();
      if (!cm || cm.deletedAt) throw notFound();
      if (!(await spaceAccess(await loadSpace(cm.communityId, null), viewer)).canView) throw notFound();
      if (sid(cm.authorId) === sid(viewer._id)) throw badRequest("You can't report yourself.");
      communityId = cm.communityId;
      break;
    }
    case "crewMessage": {
      // a message in a klique's chat (Dec 2026): only someone in that klique
      const { CrewMessage, CrewMember, Crew: CrewModel } = await import("../models/Crew");
      const m = await CrewMessage.findById(input.targetId).select("crewId userId deletedAt").lean<{ crewId: Types.ObjectId; userId: Types.ObjectId; deletedAt?: Date | null }>();
      if (!m || m.deletedAt) throw notFound();
      if (!(await CrewMember.exists({ crewId: m.crewId, userId: viewer._id, status: "active" }))) throw notFound();
      if (sid(m.userId) === sid(viewer._id)) throw badRequest("You can't report yourself.");
      communityId = (await CrewModel.findById(m.crewId).select("communityId").lean<{ communityId: Types.ObjectId | null }>())?.communityId ?? null;
      break;
    }
    case "message": {
      const msg = await Message.findById(input.targetId).lean<IMessage>();
      if (!msg) throw notFound();
      // Only a participant can report a message — and not their own.
      const mine = await Conversation.exists({ _id: msg.conversationId, participants: viewer._id });
      if (!mine || sid(msg.senderId) === sid(viewer._id)) throw notFound();
      break;
    }
  }

  // a minor or something shared without consent: hidden at once until an admin decides, top of their queue;
  // anything from an 18+ community comes next
  const urgent = input.reason === "minor";
  // hidden at once only for the first few a day from one person: a false "minor" report can't be used to make anyone's
  // posts vanish (past that the report still goes to the top of the queue, it just doesn't hide anything by itself)
  if (urgent && (await underHideLimit(viewer._id))) await hidePendingReview(input.targetType, input.targetId);
  const priority = urgent ? 2 : communityId && (await Community.exists({ _id: communityId, adult: true })) ? 1 : 0;
  try {
    await Report.create({
      reporterId: viewer._id,
      targetType: input.targetType,
      targetId: input.targetId,
      communityId,
      reason: input.reason,
      details: input.details ?? "",
      priority,
    });
  } catch (err) {
    // Same person reporting the same thing twice while the first is still open: treat as success.
    if ((err as { code?: number }).code !== 11000) throw err;
  }
  return { reported: true };
}

/** At most 3 instant hides a day from one person (a counter in the cache; no cache: the same limit kept in memory). */
async function underHideLimit(userId: Types.ObjectId): Promise<boolean> {
  try {
    await rateLimitShared(`report-hide:${sid(userId)}`, 3, 24 * 60 * 60 * 1000);
    return true;
  } catch {
    return false;
  }
}

/** Hide a reported post or message until an admin decides (dismissing the report shows it again). */
async function hidePendingReview(targetType: string, targetId: string) {
  const set = { $set: { hiddenAt: new Date() } };
  if (targetType === "feedPost") await FeedPost.updateOne({ _id: targetId, hiddenAt: null }, set);
  if (targetType === "channelMessage") await ChannelMessage.updateOne({ _id: targetId, hiddenAt: null }, set);
  if (targetType === "message") await Message.updateOne({ _id: targetId, hiddenAt: null }, set);
}

/** A dismissed report: whatever it hid comes back. */
export async function unhideAfterReview(targetType: string, targetId: Types.ObjectId) {
  const unset = { $set: { hiddenAt: null } };
  if (targetType === "feedPost") await FeedPost.updateOne({ _id: targetId }, unset);
  if (targetType === "channelMessage") await ChannelMessage.updateOne({ _id: targetId }, unset);
  if (targetType === "message") await Message.updateOne({ _id: targetId }, unset);
}

async function loadSpace(communityId: Types.ObjectId, subId: Types.ObjectId | null) {
  const community = await Community.findById(communityId).lean<ICommunity>();
  if (!community) throw notFound();
  const sub = subId ? await Subcommunity.findById(subId).lean<ISubcommunity>() : null;
  if (subId && !sub) throw notFound();
  return { community, sub };
}
