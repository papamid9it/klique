import type { LinkPreviewDTO } from "@/lib/types";
import type { MessageCard } from "@/lib/cards";
import { Schema, model, models, type Model, type Types } from "mongoose";
import { defineModel } from "./define";

/**
 * Chat structure of a community, Discord-style:
 *   community → categories → channels → messages
 * Channels belong to the community (not to groups).
 */
/** A role's say over a channel (or a whole category): allow or deny seeing it and posting in it; null = as usual. */
/**
 * One role's say in a room (or a category's rooms): seeing it, posting, and pinging everyone (Dec 2026: "allow" only).
 * The rooms' "Roles I choose" picks are kept here too, so there is one list per room, not two.
 */
export interface RoleOverride {
  roleId: Types.ObjectId;
  view: "allow" | "deny" | null;
  post: "allow" | "deny" | null;
  ping?: "allow" | null;
}
const OverrideSchema = new Schema<RoleOverride>({ roleId: { type: Schema.Types.ObjectId, required: true }, view: { type: String, enum: ["allow", "deny", null], default: null }, post: { type: String, enum: ["allow", "deny", null], default: null }, ping: { type: String, enum: ["allow", null], default: undefined } }, { _id: false });

export interface IChannelCategory {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  name: string;
  position: number;
  /** role overrides for every channel in it (a channel's own override for a role wins) */
  overrides?: RoleOverride[];
  createdAt: Date;
}

const CategorySchema = new Schema<IChannelCategory>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    position: { type: Number, default: 0 },
    overrides: { type: [OverrideSchema], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
CategorySchema.index({ communityId: 1, position: 1 });
CategorySchema.index({ communityId: 1, name: 1 }, { unique: true });

export const ChannelCategory: Model<IChannelCategory> =
  (models.ChannelCategory as Model<IChannelCategory>) || model<IChannelCategory>("ChannelCategory", CategorySchema);

export type ChannelType = "text" | "announcement" | "voice";
/**
 * Who sees a room: "all" everyone who can see the space · "managers" owners/admins only · "staff" owners, admins and
 * moderators · "roles" owners, admins and the picked roles (viewRoles) · "invite" a private room with a guest list
 */
export type ChannelVisibility = "all" | "managers" | "staff" | "roles" | "invite";
/** Who writes in a room (Dec 2026), the same choices without the guest list; unset: what the room always did */
export type ChannelPostPolicy = "all" | "managers" | "staff" | "roles";

export interface IChannel {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  /** set for a group's channel; null for the community's own */
  subcommunityId: Types.ObjectId | null;
  categoryId: Types.ObjectId | null;
  slug: string;
  name: string;
  topic: string;
  /** "announcement": everyone reads, only owner/admins post. */
  type: ChannelType;
  /** "managers": hidden from regular members entirely (a staff room). */
  visibility: ChannelVisibility;
  /** who may write here; unset: owners and admins in an announcement room, everyone who sees it in any other */
  postPolicy?: ChannelPostPolicy | null;
  /** who may ping everyone here (@everyone, @here, @all, @channel); unset: the community's rule (Members may use @everyone) */
  pingPolicy?: ChannelPostPolicy | null;
  // ("roles" for any of the three: owners, admins and the roles allowed in `overrides`)
  position: number;
  /** slow mode: seconds each person waits between messages (0 = off); owners/admins don't wait */
  slowModeSec: number;
  /** voice notes may be sent here (Dec 2026): off until the owner switches them on (a thread follows its room) */
  voiceNotes?: boolean;
  /** set on a board post's own chat (its replies): hidden from the channel list, opened from the post */
  topicId?: Types.ObjectId | null;
  /** a thread started from a message (hidden from the channel list): its channel, and the message it hangs off */
  parentChannelId?: Types.ObjectId | null;
  threadOf?: Types.ObjectId | null;
  /** role overrides on this channel */
  overrides?: RoleOverride[];
  /** a copy of its category's overrides (kept in step when the category's change or the channel moves) */
  categoryOverrides?: RoleOverride[];
  /** denormalised for the unread dot and "last active" */
  lastMessageId: Types.ObjectId | null;
  lastMessageAt: Date | null;
  createdById: Types.ObjectId;
  createdAt: Date;
}

const ChannelSchema = new Schema<IChannel>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    subcommunityId: { type: Schema.Types.ObjectId, ref: "Subcommunity", default: null },
    categoryId: { type: Schema.Types.ObjectId, ref: "ChannelCategory", default: null },
    slug: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    topic: { type: String, default: "", maxlength: 200 },
    type: { type: String, enum: ["text", "announcement", "voice"], default: "text" },
    visibility: { type: String, enum: ["all", "managers", "staff", "roles", "invite"], default: "all" },
    postPolicy: { type: String, enum: ["all", "managers", "staff", "roles", null], default: undefined },
    pingPolicy: { type: String, enum: ["all", "managers", "staff", "roles", null], default: undefined },
    position: { type: Number, default: 0 },
    parentChannelId: { type: Schema.Types.ObjectId, default: null },
    threadOf: { type: Schema.Types.ObjectId, default: null },
    overrides: { type: [OverrideSchema], default: [] },
    categoryOverrides: { type: [OverrideSchema], default: [] },
    slowModeSec: { type: Number, default: 0, min: 0, max: 3600 },
    voiceNotes: { type: Boolean, default: undefined },
    lastMessageId: { type: Schema.Types.ObjectId, default: null },
    lastMessageAt: { type: Date, default: null },
    topicId: { type: Schema.Types.ObjectId, ref: "Topic", default: null },
    createdById: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
ChannelSchema.index({ parentChannelId: 1, lastMessageAt: -1 }, { partialFilterExpression: { parentChannelId: { $type: "objectId" } } });
ChannelSchema.index({ communityId: 1, subcommunityId: 1, slug: 1 }, { unique: true });
ChannelSchema.index({ communityId: 1, subcommunityId: 1, categoryId: 1, position: 1 });
ChannelSchema.index({ topicId: 1 }, { sparse: true });

export const Channel: Model<IChannel> = defineModel<IChannel>("Channel", ChannelSchema);

/**
 * The slug index changed shape when groups got channels. `syncIndexes` drops the old one, once per
 * process, so databases created by an earlier version keep working.
 */
let indexesSynced: Promise<void> | null = null;
export function ensureChannelIndexes(): Promise<void> {
  indexesSynced ??= Channel.syncIndexes().then(
    () => undefined,
    () => {
      indexesSynced = null;
    },
  );
  return indexesSynced;
}

export interface IChannelMessage {
  _id: Types.ObjectId;
  channelId: Types.ObjectId;
  communityId: Types.ObjectId;
  authorId: Types.ObjectId;
  body: string;
  sticker: string | null;
  /** a picture sticker (someone's saved sticker: one of our uploads); the message has no text then */
  stickerUrl?: string | null;
  images: string[];
  replyToId: Types.ObjectId | null;
  /** a poll posted with this message (models/Poll) */
  pollId?: Types.ObjectId | null;
  /** set when an owner or admin pins it to the channel */
  pinnedAt: Date | null;
  pinnedById: Types.ObjectId | null;
  /** people tagged with @handle (resolved and access-checked on the server) */
  mentions: Types.ObjectId[];
  /**
   * A mass mention that pinged: "everyone" (all who can see the channel; counted for each reader unless they
   * suppress it) or "here" (the people online when it was sent, who are also put in `mentions`).
   */
  massMention?: "everyone" | "here" | null;
  /** set when the author changed the text after posting */
  editedAt: Date | null;
  /** soft delete: the row stays so the timeline doesn't jump and reports keep their target */
  deletedAt: Date | null;
  /** deleted and taken out of the chat altogether (no "deleted" line): nobody had replied, or a moderator removed it */
  gone?: boolean;
  /** hidden pending review (a "minor or non-consensual" report): shown as removed until an admin decides */
  hiddenAt?: Date | null;
  deletedById: Types.ObjectId | null;
  /** a thread started from this message: its channel, name, how many replies and when the last one came */
  thread?: { channelId: Types.ObjectId; slug: string; name: string; count: number; lastAt: Date | null; lastBy?: string | null } | null;
  /** posted by a channel webhook (a bot): shown with its name and picture and a "BOT" tag; authorId is the community's owner */
  webhook?: { id: Types.ObjectId; name: string; avatarUrl: string | null } | null;
  /** cards a bot or webhook posted (lib/cards; checked by server/services/cards) */
  cards?: MessageCard[] | null;
  /** a line from Klique itself (someone removed from a live): shown small and grey */
  notice?: boolean;
  embeds?: LinkPreviewDTO[];
  embedsPending?: boolean;
  /** the sender's id for it (a resend on a slow connection finds this one instead of saving a copy) */
  clientKey?: string;
  createdAt: Date;
}

const MessageSchema = new Schema<IChannelMessage>(
  {
    channelId: { type: Schema.Types.ObjectId, ref: "Channel", required: true },
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    authorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    body: { type: String, default: "", maxlength: 2000 },
    sticker: { type: String, default: null, maxlength: 20 },
    stickerUrl: { type: String, default: null, maxlength: 600 },
    images: { type: [String], default: [] },
    replyToId: { type: Schema.Types.ObjectId, default: null },
    pollId: { type: Schema.Types.ObjectId, ref: "Poll", default: null },
    pinnedAt: { type: Date, default: null },
    pinnedById: { type: Schema.Types.ObjectId, default: null },
    mentions: { type: [Schema.Types.ObjectId], default: [] },
    massMention: { type: String, enum: ["everyone", "here", null], default: null },
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    gone: { type: Boolean, default: undefined },
    deletedById: { type: Schema.Types.ObjectId, default: null },
    thread: { type: new Schema({ channelId: Schema.Types.ObjectId, slug: String, name: String, count: { type: Number, default: 0 }, lastAt: { type: Date, default: null }, lastBy: { type: String, default: null } }, { _id: false }), default: null },
    webhook: { type: new Schema({ id: { type: Schema.Types.ObjectId }, name: { type: String, maxlength: 80 }, avatarUrl: { type: String, default: null } }, { _id: false }), default: null },
    cards: { type: [Schema.Types.Mixed], default: undefined },
    notice: { type: Boolean, default: undefined },
    // link previews fetched when it was sent (LinkPreviewDTO); pending: still being fetched
    embeds: { type: [Schema.Types.Mixed], default: undefined },
    embedsPending: { type: Boolean, default: undefined },
    hiddenAt: { type: Date, default: null },
    clientKey: { type: String, default: undefined, maxlength: 64 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
// Cursor pagination walks _id (time-ordered) within a channel.
MessageSchema.index({ channelId: 1, _id: -1 });
MessageSchema.index({ channelId: 1, mentions: 1, _id: 1 });
// slow mode: someone's latest message in a channel
MessageSchema.index({ channelId: 1, authorId: 1, _id: -1 });
MessageSchema.index({ channelId: 1, pinnedAt: -1 }, { partialFilterExpression: { pinnedAt: { $type: "date" } } });

export const ChannelMessage: Model<IChannelMessage> =
  defineModel<IChannelMessage>("ChannelMessage", MessageSchema);

export interface IChannelRead {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  channelId: Types.ObjectId;
  communityId: Types.ObjectId;
  lastReadMessageId: Types.ObjectId | null;
  /** you muted this channel: it stops notifying you and its unread count goes (an @mention still shows a badge) */
  muted?: boolean;
}

const ReadSchema = new Schema<IChannelRead>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  channelId: { type: Schema.Types.ObjectId, ref: "Channel", required: true },
  communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
  lastReadMessageId: { type: Schema.Types.ObjectId, default: null },
  muted: { type: Boolean, default: false },
});
ReadSchema.index({ userId: 1, channelId: 1 }, { unique: true });
ReadSchema.index({ userId: 1, communityId: 1 });

export const ChannelRead: Model<IChannelRead> =
  (models.ChannelRead as Model<IChannelRead>) || model<IChannelRead>("ChannelRead", ReadSchema);

/** The guest list of a private ("invite") channel. Owners/admins of the space can always see it too. */
export interface IChannelMember {
  _id: Types.ObjectId;
  channelId: Types.ObjectId;
  userId: Types.ObjectId;
  communityId: Types.ObjectId;
  subcommunityId: Types.ObjectId | null;
  addedById: Types.ObjectId;
  createdAt: Date;
}

const ChannelMemberSchema = new Schema<IChannelMember>(
  {
    channelId: { type: Schema.Types.ObjectId, ref: "Channel", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    subcommunityId: { type: Schema.Types.ObjectId, ref: "Subcommunity", default: null },
    addedById: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
ChannelMemberSchema.index({ channelId: 1, userId: 1 }, { unique: true });
ChannelMemberSchema.index({ userId: 1, communityId: 1 });

export const ChannelMember: Model<IChannelMember> =
  (models.ChannelMember as Model<IChannelMember>) || model<IChannelMember>("ChannelMember", ChannelMemberSchema);
