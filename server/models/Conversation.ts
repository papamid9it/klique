import { Schema, model, models, type Model, type Types } from "mongoose";

/**
 * A private one-to-one conversation. `participantKey` is the two user ids
 * sorted and joined, with a unique index, so there can only ever be ONE
 * conversation per pair — even under concurrent "start a chat" requests.
 */
export interface IConversation {
  _id: Types.ObjectId;
  participants: Types.ObjectId[];
  participantKey: string;
  lastMessage: { body: string; senderId: Types.ObjectId; createdAt: Date } | null;
  lastMessageAt: Date;
  /** unread message count per participant, keyed by user id */
  unread: Record<string, number>;
  /**
   * A message request (Instagram style): someone who can't chat with them freely sent ONE text message; it waits in
   * the other person's Requests until they accept (or reply), delete it (silently) or block. null: a normal chat.
   */
  request?: { fromId: Types.ObjectId; at: Date } | null;
  /** when each person deleted the chat for themselves (Dec 2026, like WhatsApp): they see nothing older, and it's out of
   *  their list until a newer message comes. The other side keeps everything. Keyed by user id */
  cleared?: Record<string, Date>;
  /** who muted it, and until when (null: until they unmute): no push for them, unread still counts (Nov 2026) */
  mutes?: { userId: Types.ObjectId; until: Date | null }[];
  /** a group of friends (up to LIMITS.chatGroupMembers), not a chat between two people */
  group?: {
    name: string;
    ownerId: Types.ObjectId;
    /** the group's photo (one of our uploads); none: the members' pictures stand in */
    image?: string | null;
    /** what the group is for */
    description?: string;
    /** members (not only the owner) may change the photo, name and description, and pin messages */
    membersCanEdit?: boolean;
    /** pinned messages, newest first, at most 3 (WhatsApp's limit): a 4th pushes the oldest off */
    pins?: { messageId: Types.ObjectId; byId: Types.ObjectId; at: Date }[];
  } | null;
  /**
   * A chat with a community's shop (Dec 2026): the buyer is its only participant; whoever runs the shop answers it as
   * the shop (shop-inbox.service). The shop side's unread count is `unread.shop`.
   */
  shop?: {
    communityId: Types.ObjectId;
    buyerId: Types.ObjectId;
    /** the shop marked it as done */
    doneAt?: Date | null;
    /** the last auto-reply (one a day per chat) */
    autoAt?: Date | null;
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

const ConversationSchema = new Schema<IConversation>(
  {
    participants: {
      type: [{ type: Schema.Types.ObjectId, ref: "User" }],
      validate: [
        function (this: IConversation, v: unknown[]) {
          return this.group ? v.length >= 1 : this.shop ? v.length === 1 : v.length === 2;
        },
        "A conversation has exactly two participants.",
      ],
      required: true,
    },
    participantKey: { type: String, required: true, unique: true },
    lastMessage: {
      type: new Schema(
        {
          body: String,
          senderId: { type: Schema.Types.ObjectId, ref: "User" },
          createdAt: Date,
        },
        { _id: false },
      ),
      default: null,
    },
    lastMessageAt: { type: Date, default: () => new Date() },
    unread: { type: Schema.Types.Mixed, default: {} },
    cleared: { type: Schema.Types.Mixed, default: undefined },
    group: {
      type: new Schema(
        {
          name: { type: String, maxlength: 60 },
          ownerId: { type: Schema.Types.ObjectId, ref: "User" },
          image: { type: String, default: null, maxlength: 2000 },
          description: { type: String, default: "", maxlength: 500 },
          membersCanEdit: { type: Boolean, default: false },
          pins: { type: [new Schema({ messageId: { type: Schema.Types.ObjectId, required: true }, byId: { type: Schema.Types.ObjectId, required: true }, at: { type: Date, required: true } }, { _id: false })], default: [] },
        },
        { _id: false },
      ),
      default: null,
    },
    request: { type: new Schema({ fromId: { type: Schema.Types.ObjectId, ref: "User" }, at: Date }, { _id: false }), default: null },
    mutes: { type: [new Schema({ userId: { type: Schema.Types.ObjectId, ref: "User", required: true }, until: { type: Date, default: null } }, { _id: false })], default: [] },
    shop: {
      type: new Schema({ communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true }, buyerId: { type: Schema.Types.ObjectId, ref: "User", required: true }, doneAt: { type: Date, default: null }, autoAt: { type: Date, default: null } }, { _id: false }),
      default: undefined,
    },
  },
  { timestamps: true, minimize: false },
);

ConversationSchema.index({ participants: 1, lastMessageAt: -1 });
// a shop's inbox, newest first (shop-inbox.service)
ConversationSchema.index({ "shop.communityId": 1, lastMessageAt: -1 }, { partialFilterExpression: { "shop.communityId": { $type: "objectId" } } });

export const Conversation: Model<IConversation> =
  (models.Conversation as Model<IConversation>) || model<IConversation>("Conversation", ConversationSchema);

/** the one chat between a buyer and a community's shop */
export const shopChatKey = (communityId: Types.ObjectId | string, buyerId: Types.ObjectId | string) => `shop:${String(communityId)}:${String(buyerId)}`;

export function participantKey(a: Types.ObjectId | string, b: Types.ObjectId | string) {
  return [String(a), String(b)].sort().join(":");
}
