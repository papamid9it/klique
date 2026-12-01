import { Schema, type Types } from "mongoose";
import { defineModel } from "./define";

/**
 * A community's Shop (Dec 2026): what its owner and admins list. Physical items are sold by the seller directly
 * (people message or call them: Apple and Google don't allow paying for physical goods in the apps); `digital` is
 * kept for later (unlocked with Hype), but nothing buys one yet. `views` and `taps` (Message / Call) are for the
 * seller's dashboard.
 */
export interface IShopItem {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  kind: "physical" | "digital";
  name: string;
  description: string;
  /** naira for a physical item; Hype for a digital one (later) */
  price: number;
  imageUrl: string | null;
  /** hidden from buyers (the seller still sees it) */
  hidden: boolean;
  position: number;
  views: number;
  taps: number;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const ShopItemSchema = new Schema<IShopItem>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    kind: { type: String, enum: ["physical", "digital"], default: "physical" },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: "", maxlength: 600 },
    price: { type: Number, required: true, min: 0, max: 100_000_000 },
    imageUrl: { type: String, default: null },
    hidden: { type: Boolean, default: false },
    position: { type: Number, default: 0 },
    views: { type: Number, default: 0 },
    taps: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);
ShopItemSchema.index({ communityId: 1, position: 1 });

export const ShopItem = defineModel<IShopItem>("ShopItem", ShopItemSchema);
