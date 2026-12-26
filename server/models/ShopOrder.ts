import { Schema, type Types } from "mongoose";
import { defineModel } from "./define";

export type ShopOrderStage = "new" | "packed" | "sent" | "done" | "cancelled";

/**
 * An order a shop makes from a buyer's chat (Dec 2026): what was agreed (products, how many, the price), and its
 * stage. Paying happens outside Klique (as with every physical sale), so an order records the agreement and takes no
 * money. The buyer's name is kept on it, so a shop's records stay whole if they delete their account.
 */
export interface IShopOrder {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  /** #1043: counted per shop */
  number: number;
  buyerId: Types.ObjectId;
  buyerName: string;
  conversationId: Types.ObjectId;
  /** `choice`: the product's options picked (Dec 2026), its stock moves on that combination */
  lines: { itemId: Types.ObjectId | null; name: string; qty: number; price: number; choice?: string[] }[];
  total: number;
  note: string;
  stage: ShopOrderStage;
  /** each step: what it became, when, and who moved it */
  history: { stage: ShopOrderStage; at: Date; byId: Types.ObjectId }[];
  cancelledBy: "shop" | "buyer" | null;
  cancelledAt: Date | null;
  /** when the shop marked it Sent (the shop may confirm it SHOP_ORDER_SHOP_CONFIRM_MS later; it closes by itself SHOP_ORDER_AUTO_DONE_MS later), and the buyer's one reminder */
  sentAt?: Date | null;
  remindedAt?: Date | null;
  /** how it became Done: the buyer tapped Product received, it closed by itself 14 days after Sent, or the shop confirmed it (3 days after Sent) */
  doneBy?: "buyer" | "auto" | "shop" | null;
  /** its products' stock was taken off (once sent, or done without being sent); a cancel after that puts it back */
  stockTaken?: boolean;
  /** the buyer was asked once to review it */
  reviewAskedAt?: Date | null;
  createdById: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const ShopOrderSchema = new Schema<IShopOrder>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    number: { type: Number, required: true },
    buyerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    buyerName: { type: String, default: "", maxlength: 80 },
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    lines: {
      type: [new Schema({ itemId: { type: Schema.Types.ObjectId, default: null }, name: { type: String, required: true, maxlength: 120 }, qty: { type: Number, required: true, min: 1, max: 999 }, price: { type: Number, required: true, min: 0, max: 100_000_000 }, choice: { type: [String], default: undefined } }, { _id: false })],
      validate: [(v: unknown[]) => v.length >= 1 && v.length <= 20, "An order has 1 to 20 lines."],
    },
    total: { type: Number, required: true, min: 0 },
    note: { type: String, default: "", maxlength: 500 },
    stage: { type: String, enum: ["new", "packed", "sent", "done", "cancelled"], default: "new" },
    history: { type: [new Schema({ stage: String, at: Date, byId: Schema.Types.ObjectId }, { _id: false })], default: [] },
    cancelledBy: { type: String, enum: ["shop", "buyer", null], default: null },
    cancelledAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    remindedAt: { type: Date, default: null },
    doneBy: { type: String, enum: ["buyer", "auto", "shop", null], default: null },
    stockTaken: { type: Boolean, default: false },
    reviewAskedAt: { type: Date, default: null },
    createdById: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);
// the shop's Orders tab (by stage, newest first), the buyer's own list, and one number per shop
ShopOrderSchema.index({ communityId: 1, stage: 1, createdAt: -1 });
ShopOrderSchema.index({ communityId: 1, createdAt: -1 });
ShopOrderSchema.index({ buyerId: 1, createdAt: -1 });
ShopOrderSchema.index({ communityId: 1, number: 1 }, { unique: true });
// the job closing sent orders after 3 days (and reminding the day before)
ShopOrderSchema.index({ stage: 1, sentAt: 1 });

export const ShopOrder = defineModel<IShopOrder>("ShopOrder", ShopOrderSchema);
