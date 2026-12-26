import type { LinkPreviewDTO } from "@/lib/types";
import { Schema, type Model, type Types } from "mongoose";
import { defineModel } from "./define";

export interface IMessage {
  _id: Types.ObjectId;
  conversationId: Types.ObjectId;
  senderId: Types.ObjectId;
  body: string;
  sticker: string | null;
  /** a picture sticker (someone's saved sticker: one of our uploads); the message has no text then */
  stickerUrl?: string | null;
  images: string[];
  replyToId: Types.ObjectId | null;
  /** group chats: members tagged with @handle (only people in the group) */
  mentions?: Types.ObjectId[];
  /** a poll posted with this message (models/Poll) */
  pollId?: Types.ObjectId | null;
  /** set when the sender changed the text after sending */
  editedAt: Date | null;
  /** soft delete ("unsend"): the row stays so the timeline and reports keep their place */
  deletedAt: Date | null;
  /** link previews fetched when it was sent (LinkPreviewDTO); pending: still being fetched */
  embeds?: LinkPreviewDTO[];
  embedsPending?: boolean;
  /** who deleted it: the sender, or a group chat's owner ("Deleted by an admin") */
  deletedById?: Types.ObjectId | null;
  /** hidden pending review (a "minor or non-consensual" report): shown as removed until an admin decides */
  hiddenAt?: Date | null;
  /** a wave: the only thing someone can send while their message request waits (Dec 2026) */
  wave?: boolean;
  /** a shop inquiry: "Hi, I'm interested in …" about this item, sent at most once per buyer (Dec 2026) */
  shopItemId?: Types.ObjectId | null;
  /** a shop chat (Dec 2026): sent as the shop by whoever runs it (`senderId`, shown only to the shop's people) */
  asShop?: boolean;
  /** sent by the shop on its own: the auto-reply, away mode, or the thank-you after a digital purchase */
  auto?: "reply" | "away" | "thanks";
  /** a shop chat: the order this line is about (its card shows the order as it is now) */
  orderId?: Types.ObjectId | null;
  /** the sender's id for it (a resend on a slow connection finds this one instead of saving a copy) */
  clientKey?: string;
  createdAt: Date;
}

const MessageSchema = new Schema<IMessage>(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    senderId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    body: { type: String, default: "", trim: true, maxlength: 2000 },
    sticker: { type: String, default: null, maxlength: 20 },
    stickerUrl: { type: String, default: null, maxlength: 600 },
    images: { type: [String], default: [] },
    replyToId: { type: Schema.Types.ObjectId, default: null },
    pollId: { type: Schema.Types.ObjectId, ref: "Poll", default: null },
    mentions: { type: [Schema.Types.ObjectId], default: undefined },
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    deletedById: { type: Schema.Types.ObjectId, default: null },
    embeds: { type: [Schema.Types.Mixed], default: undefined },
    embedsPending: { type: Boolean, default: undefined },
    hiddenAt: { type: Date, default: null },
    wave: { type: Boolean, default: undefined },
    shopItemId: { type: Schema.Types.ObjectId, default: undefined },
    clientKey: { type: String, default: undefined, maxlength: 64 },
    asShop: { type: Boolean, default: undefined },
    auto: { type: String, enum: ["reply", "away", "thanks"], default: undefined },
    orderId: { type: Schema.Types.ObjectId, default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

MessageSchema.index({ conversationId: 1, createdAt: -1 });
// a chat's pages are read newest first by _id (messaging.service getConversation): without this, a long chat was
// sorted in memory each time it opened (Dec 2026)
MessageSchema.index({ conversationId: 1, _id: -1 });
// "asked about this shop item": who may review a physical item (only the shop questions are in it)
MessageSchema.index({ shopItemId: 1, senderId: 1 }, { partialFilterExpression: { shopItemId: { $type: "objectId" } } });

export const Message: Model<IMessage> = defineModel<IMessage>("Message", MessageSchema);
