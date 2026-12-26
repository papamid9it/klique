import { Schema, type Types } from "mongoose";
import type { ShopOptions } from "@/lib/shop";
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
  /** physical: in `currency`; digital: naira (sold in Hype at ₦10 each), `localPrice` being what the seller typed */
  price: number;
  /** the currency the seller priced it in (Dec 2026; "NGN" before) */
  currency?: string;
  /** digital priced in another currency: what the seller typed (price and sale price), shown again when editing */
  localPrice?: number | null;
  localSale?: number | null;
  /** hidden from buyers because the shop went over its file storage (shop-storage.service); not the seller's `hidden` */
  storageHidden?: boolean;
  /** a discount: the sale price in naira, until `saleEndsAt` (null: until it's taken off) */
  salePrice: number | null;
  saleEndsAt: Date | null;
  /** the cover (images[0]), kept for older apps */
  imageUrl: string | null;
  /** up to 4 photos (lib/shop SHOP_MAX_PHOTOS; 8 before Dec 2026), the first is the cover */
  images: string[];
  category: string;
  soldOut: boolean;
  /** how many are left (physical); null: not counted. 0 marks it sold out by itself */
  stock?: number | null;
  /** physical (Dec 2026): Size, Colour… with extra prices, a photo per choice and stock per combination (lib/shop) */
  options?: ShopOptions | null;
  /** digital: its files, kept private (lib/shop: up to 5, 500 MB each, 2 GB a shop); bought ones download on signed links */
  files: { key: string; name: string; size: number; type: string }[];
  /** digital sales, and the Hype paid for them */
  sales: number;
  hypeEarned: number;
  /** hidden from buyers (the seller still sees it) */
  hidden: boolean;
  /** Klique asked its owner to take it down (Dec 2026): hidden from buyers until they act or an appeal lifts it */
  takedown?: { reason: string; at: Date; by: Types.ObjectId } | null;
  /**
   * taken out of the shop by its seller after people bought it (Dec 2026): gone from the shop, search and the seller's
   * list, can't be bought, and its files no longer count toward the shop's room; buyers keep it (and its files) in My
   * purchases. Never-bought items are deleted outright instead.
   */
  removedAt?: Date | null;
  /** buttons to the seller's links, each with its own label (lib/shop: up to 3) */
  links?: { label: string; url: string }[];
  /** digital: a link buyers get once they unlock it (a course, a Drive folder…), instead of or as well as files; kept
   *  private like the files (only the seller, admins and buyers ever see it) */
  unlockUrl?: string | null;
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
    currency: { type: String, default: "NGN", maxlength: 3 },
    localPrice: { type: Number, default: null },
    localSale: { type: Number, default: null },
    storageHidden: { type: Boolean, default: false },
    salePrice: { type: Number, default: null, min: 0 },
    saleEndsAt: { type: Date, default: null },
    imageUrl: { type: String, default: null },
    images: { type: [String], default: [] },
    category: { type: String, default: "", maxlength: 24 },
    soldOut: { type: Boolean, default: false },
    stock: { type: Number, default: null },
    options: { type: Schema.Types.Mixed, default: null },
    files: { type: [{ key: String, name: String, size: Number, type: { type: String }, _id: false }], default: [] },
    sales: { type: Number, default: 0 },
    hypeEarned: { type: Number, default: 0 },
    hidden: { type: Boolean, default: false },
    takedown: { type: { reason: String, at: Date, by: Schema.Types.ObjectId, _id: false }, default: null },
    removedAt: { type: Date, default: null },
    links: { type: [{ label: { type: String, maxlength: 30 }, url: { type: String, maxlength: 500 }, _id: false }], default: undefined },
    unlockUrl: { type: String, maxlength: 500, default: null },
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

/**
 * A digital item someone unlocked (with Hype, or free): one per person per item. Their key to its files, for good
 * (no refunds, like causes). `paymentId`: the community's share, in the Payments that Payouts pays out.
 */
export interface IShopPurchase {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  itemId: Types.ObjectId;
  userId: Types.ObjectId;
  hype: number;
  paymentId: Types.ObjectId | null;
  createdAt: Date;
}

const ShopPurchaseSchema = new Schema<IShopPurchase>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    itemId: { type: Schema.Types.ObjectId, ref: "ShopItem", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    hype: { type: Number, default: 0 },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
ShopPurchaseSchema.index({ itemId: 1, userId: 1 }, { unique: true });
ShopPurchaseSchema.index({ userId: 1, createdAt: -1 });
// the shop's dashboard: its latest orders, and orders a day
ShopPurchaseSchema.index({ communityId: 1, createdAt: -1 });

export const ShopPurchase = defineModel<IShopPurchase>("ShopPurchase", ShopPurchaseSchema);

/**
 * A buyer reporting a shop item to the community's owner and admins (not to Klique): one per person per item. The
 * seller's dashboard lists them (Reports) until they're dismissed.
 */
export interface IShopReport {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  itemId: Types.ObjectId;
  userId: Types.ObjectId;
  reason: string;
  details: string;
  createdAt: Date;
}

const ShopReportSchema = new Schema<IShopReport>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    itemId: { type: Schema.Types.ObjectId, ref: "ShopItem", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    reason: { type: String, required: true, maxlength: 40 },
    details: { type: String, default: "", maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
ShopReportSchema.index({ itemId: 1, userId: 1 }, { unique: true });
ShopReportSchema.index({ communityId: 1, createdAt: -1 });

export const ShopReport = defineModel<IShopReport>("ShopReport", ShopReportSchema);

export const ShopItem = defineModel<IShopItem>("ShopItem", ShopItemSchema);

/**
 * A buyer's review of a shop item (Dec 2026): 1–5 stars and a few words, one per person per item (writing again
 * changes it). Only someone who unlocked a digital item, or messaged the seller about a physical one, can review it
 * (server/services/shop-reviews.service). The seller may reply once; they can report a review (to Klique) but not
 * delete it.
 */
export interface IShopReview {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  itemId: Types.ObjectId;
  userId: Types.ObjectId;
  stars: number;
  body: string;
  reply: string | null;
  repliedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ShopReviewSchema = new Schema<IShopReview>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    itemId: { type: Schema.Types.ObjectId, ref: "ShopItem", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    stars: { type: Number, required: true, min: 1, max: 5 },
    body: { type: String, default: "", maxlength: 600 },
    reply: { type: String, default: null, maxlength: 400 },
    repliedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
ShopReviewSchema.index({ itemId: 1, userId: 1 }, { unique: true });
// an item's reviews, newest first (and by stars, for the filters)
ShopReviewSchema.index({ itemId: 1, createdAt: -1 });
ShopReviewSchema.index({ itemId: 1, stars: 1, createdAt: -1 });
// a shop's reviews (its rating, and its owner's list)
ShopReviewSchema.index({ communityId: 1, createdAt: -1 });

export const ShopReview = defineModel<IShopReview>("ShopReview", ShopReviewSchema);
