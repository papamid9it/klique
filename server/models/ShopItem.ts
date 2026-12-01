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
  /** naira (digital items too, for now: bought from the seller like physical ones) */
  price: number;
  /** a discount: the sale price in naira, until `saleEndsAt` (null: until it's taken off) */
  salePrice: number | null;
  saleEndsAt: Date | null;
  /** the cover (images[0]), kept for older apps */
  imageUrl: string | null;
  /** up to 8 photos (lib/shop SHOP_MAX_PHOTOS), the first is the cover */
  images: string[];
  category: string;
  soldOut: boolean;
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
    salePrice: { type: Number, default: null, min: 0 },
    saleEndsAt: { type: Date, default: null },
    imageUrl: { type: String, default: null },
    images: { type: [String], default: [] },
    category: { type: String, default: "", maxlength: 24 },
    soldOut: { type: Boolean, default: false },
    hidden: { type: Boolean, default: false },
    position: { type: Number, default: 0 },
    views: { type: Number, default: 0 },
    taps: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);
ShopItemSchema.index({ communityId: 1, position: 1 });

/**
 * One item's views and leads for one day (the seller's dashboard: the last 7 and 30 days). `day` is "YYYY-MM-DD" (UTC).
 * Kept 400 days.
 */
export interface IShopStat {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  itemId: Types.ObjectId;
  day: string;
  views: number;
  leads: number;
  expiresAt: Date;
}

const ShopStatSchema = new Schema<IShopStat>({
  communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
  itemId: { type: Schema.Types.ObjectId, ref: "ShopItem", required: true },
  day: { type: String, required: true },
  views: { type: Number, default: 0 },
  leads: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
});
ShopStatSchema.index({ itemId: 1, day: 1 }, { unique: true });
ShopStatSchema.index({ communityId: 1, day: 1 });
ShopStatSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ShopStat = defineModel<IShopStat>("ShopStat", ShopStatSchema);

export const ShopItem = defineModel<IShopItem>("ShopItem", ShopItemSchema);
