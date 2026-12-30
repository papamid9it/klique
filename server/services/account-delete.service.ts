import "server-only";
import type { Types } from "mongoose";
import { verifyPassword } from "../auth/password";
import { ApiError, conflict } from "../http/errors";
import { AuthToken } from "../models/AuthToken";
import { ChannelMember, ChannelRead } from "../models/Channel";
import { Community, type ICommunity } from "../models/Community";
import { Event, type IEvent } from "../models/Event";
import { Friendship } from "../models/Friendship";
import { Membership, type IMembership } from "../models/Membership";
import { MembershipRequest } from "../models/MembershipRequest";
import { PushToken } from "../models/PushToken";
import { Reaction } from "../models/Reaction";
import { Rsvp, SavedEvent } from "../models/Rsvp";
import { Block } from "../models/Safety";
import { Subcommunity, type ISubcommunity } from "../models/Subcommunity";
import { User, type IUser } from "../models/User";
import { WebPushSubscription } from "../models/WebPushSubscription";
import { SavedSticker } from "../models/SavedSticker";
import { SavedPost } from "../models/SavedPost";
import { purgeEvent } from "./events.service";
import { removeUserFromCrews } from "./crews.service";
import { recountMembers, recountRsvps } from "./helpers";
import { deleteUploads } from "./media.service";
import { Subscription, type ISubscription } from "../models/Subscription";
import { cancelSubscription } from "./subscriptions.service";

/**
 * "Delete my account". Removes the person and everything that's only theirs: memberships, RSVPs, saves,
 * friendships, blocks, devices, the events they host and their pictures. What they said in shared spaces
 * (chat messages, posts, DMs) stays so conversations still make sense, shown as "Deleted user".
 *
 * Communities they own must be handed over or deleted first, so members are never left without an owner.
 * Groups they own inside someone else's community go to that community's owner.
 */
/**
 * A Lite or Pro plan bought in the App Store or Google Play that still renews: Klique can't stop it (only the person
 * can, in their store), so the delete screen says so first (Apple's rule for apps with subscriptions).
 */
export async function renewingStorePlan(userId: Types.ObjectId): Promise<"apple" | "google" | null> {
  const sub = await Subscription.findOne({ userId, source: "store", status: { $in: ["active", "attention"] } }).select("store").lean<Pick<ISubscription, "store">>();
  return sub?.store?.autoRenew ? sub.store.platform : null;
}

export async function ownedCommunities(userId: Types.ObjectId) {
  return Community.find({ ownerId: userId }).select("slug name").lean<Pick<ICommunity, "slug" | "name">[]>();
}

export async function deleteAccount(viewer: IUser, input: { password?: string; confirm: string }) {
  const user = await User.findById(viewer._id).select("+passwordHash").lean<IUser>();
  if (!user) throw new ApiError(401, "Please sign in again.");

  if (input.confirm.trim().replace(/^@/, "").toLowerCase() !== user.handle.toLowerCase()) {
    throw new ApiError(422, "Type your handle exactly to confirm.", { errors: { confirm: "That doesn't match your handle." }, code: "validation_failed" });
  }
  if (user.passwordHash && !(await verifyPassword(input.password ?? "", user.passwordHash))) {
    throw new ApiError(422, "That isn't your password.", { errors: { password: "That isn't your password." }, code: "validation_failed" });
  }

  const owned = await ownedCommunities(user._id);
  if (owned.length) {
    throw conflict(`You own ${owned.map((c) => c.name).join(", ")}. Make someone else the owner (Members → Make owner) or delete ${owned.length === 1 ? "it" : "them"} first.`);
  }

  // A Lite/Pro plan that renews is stopped first, so Paystack never charges a deleted account. If Paystack can't be
  // reached, nothing is deleted yet: better to ask them to try again than to leave the card being charged.
  const sub = await Subscription.findOne({ userId: user._id }).select("source status").lean<Pick<ISubscription, "source" | "status">>();
  if (sub?.source === "paystack" && (sub.status === "active" || sub.status === "attention")) {
    try {
      await cancelSubscription(user);
    } catch {
      throw conflict("We couldn't stop your Lite or Pro subscription just now. Cancel it in Settings → Plan & points, then delete your account.");
    }
  }

  // Groups they run in other people's communities go to that community's owner.
  const groups = await Subcommunity.find({ ownerId: user._id }).select("_id communityId").lean<Pick<ISubcommunity, "_id" | "communityId">[]>();
  for (const g of groups) {
    const parent = await Community.findById(g.communityId).select("ownerId").lean<Pick<ICommunity, "ownerId">>();
    if (!parent) continue;
    await Subcommunity.updateOne({ _id: g._id }, { ownerId: parent.ownerId });
    await Membership.updateOne(
      { userId: parent.ownerId, communityId: g.communityId, subcommunityId: g._id },
      { $set: { role: "owner", status: "active" } },
      { upsert: true },
    );
  }

  await removeUserFromCrews(user._id);
  // their posts, comments, loves and board likes (Dec 2026): gone, and the counts put right
  await (await import("./feed.service")).purgeUserPosts(user._id);
  // their board posts too (Dec 2026, Jonah), with what hangs on them, and their board comments
  await (await import("./topics.service")).purgeUserTopics(user._id);
  const hosted = await Event.find({ hostId: user._id }).select("_id coverImage title startsAt cancelled review").lean<Pick<IEvent, "_id" | "coverImage" | "title" | "startsAt" | "cancelled" | "review">[]>();
  for (const e of hosted) {
    // people going to one still to come hear it's off (Dec 2026: it just vanished)
    if (!e.cancelled && !e.review && +e.startsAt > Date.now()) {
      const going = await Rsvp.find({ eventId: e._id, status: "going", userId: { $ne: user._id } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
      if (going.length) (await import("./push.service")).notify(going.map((g) => g.userId), { title: "Event cancelled", body: `${e.title} is off: its host left Klique.`, data: { href: "/events" } }, { category: "events", ref: `event:${String(e._id)}` });
    }
    await purgeEvent(e);
  }

  // their saved stickers' own pictures (Dec 2026): once the rows go, nothing would ever clean them up. Only those no
  // message, comment or anyone else's tray still uses (usedAnywhere: exact links; a check that fails keeps the file)
  const stickerUrls = (await SavedSticker.find({ userId: user._id }).select("url").lean<{ url: string }[]>()).map((x) => x.url);

  const [memberships, rsvps] = await Promise.all([
    Membership.find({ userId: user._id }).select("communityId subcommunityId").lean<Pick<IMembership, "communityId" | "subcommunityId">[]>(),
    Rsvp.find({ userId: user._id }).select("eventId").lean<{ eventId: Types.ObjectId }[]>(),
  ]);

  await Promise.all([
    Membership.deleteMany({ userId: user._id }),
    // paid groups they paid for (the payments stay in each community's money, as sales)
    import("../models/Subcommunity").then((m) => m.GroupPass.deleteMany({ userId: user._id })),
    MembershipRequest.deleteMany({ userId: user._id }),
    ChannelMember.deleteMany({ userId: user._id }),
    ChannelRead.deleteMany({ userId: user._id }),
    Rsvp.deleteMany({ userId: user._id }),
    SavedEvent.deleteMany({ userId: user._id }),
    SavedSticker.deleteMany({ userId: user._id }),
    // their saved posts (private to them: nothing of theirs is kept)
    SavedPost.deleteMany({ userId: user._id }),
    Friendship.deleteMany({ $or: [{ requesterId: user._id }, { recipientId: user._id }] }),
    Block.deleteMany({ $or: [{ blockerId: user._id }, { blockedId: user._id }] }),
    Reaction.deleteMany({ userId: user._id }),
    PushToken.deleteMany({ userId: user._id }),
    WebPushSubscription.deleteMany({ userId: user._id }),
    AuthToken.deleteMany({ userId: user._id }),
    // their own notifications (Dec 2026): private to them, nothing to keep
    import("../models/Notification").then((m) => m.Notification.deleteMany({ userId: user._id })),
  ]);

  // group chats they're in (Dec 2026): they leave, as "Leave group" does, so the rest can still run it. The one they
  // started passes to the next member. What they wrote stays, shown as "Deleted user", like every chat.
  const { Conversation } = await import("../models/Conversation");
  const chats = await Conversation.find({ participants: user._id, "group.ownerId": { $exists: true } }).select("_id participants group.ownerId").lean<{ _id: Types.ObjectId; participants: Types.ObjectId[]; group: { ownerId: Types.ObjectId } }[]>();
  for (const c of chats) {
    const rest = c.participants.filter((p) => String(p) !== String(user._id));
    if (!rest.length) {
      // nobody left in it: it goes with its files, as when the last person leaves
      const { Message } = await import("../models/Message");
      const files = await Message.find({ conversationId: c._id, "images.0": { $exists: true } }).select("images").lean<{ images: string[] }[]>();
      deleteUploads(files.flatMap((m) => m.images));
      await Promise.all([Message.deleteMany({ conversationId: c._id }), Conversation.deleteOne({ _id: c._id })]);
      continue;
    }
    const handOver = String(c.group.ownerId) === String(user._id);
    await Conversation.updateOne({ _id: c._id }, { $pull: { participants: user._id }, $unset: { [`unread.${String(user._id)}`]: 1 }, ...(handOver ? { $set: { "group.ownerId": rest[0] } } : {}) });
    if (handOver) (await import("./push.service")).notify([rest[0]], { title: "Group chat", body: "You now run this group.", data: { type: "dm", conversationId: String(c._id) } }, { category: "messages", ref: `dm:${String(c._id)}` });
  }

  const spaces = new Map(memberships.map((m) => [`${m.communityId}:${m.subcommunityId ?? ""}`, m]));
  await Promise.all([...spaces.values()].map((m) => recountMembers(m.communityId, m.subcommunityId ?? null)));
  await Promise.all([...new Set(rsvps.map((r) => String(r.eventId)))].map((id) => recountRsvps(rsvps.find((r) => String(r.eventId) === id)!.eventId)));

  await User.deleteOne({ _id: user._id });
  if (stickerUrls.length) {
    const { usedAnywhere } = await import("./media-sweep");
    for (const url of stickerUrls) if (!(await usedAnywhere([url], []).catch(() => true))) deleteUploads([url]);
  }
  deleteUploads([user.avatarUrl, user.bannerUrl, ...(user.media ?? []).flatMap((m) => [m.url, m.poster])]);
  return { deleted: true };
}
