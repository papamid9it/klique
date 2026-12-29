import { Schema, type Model, type Types } from "mongoose";
import { defineModel } from "./define";

/**
 * Hype (lib/hype.ts). The balance lives on the user (`User.giftHype`, changed only with atomic $inc, never below zero);
 * every change also writes one HypeEntry, so the history explains the balance. (Awards were removed in Dec 2026: their
 * old "gifts" and "giftsends" collections stay in the database, unread. Old history lines of kind "gift" still show.)
 */

export type HypeEntryKind = "topup" | "gift" | "grant" | "revoke" | "refund" | "cause" | "shop" | "group";

/** One change to someone's gift Hype. */
export interface IHypeEntry {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  /** + added, − spent */
  amount: number;
  balanceAfter: number;
  kind: HypeEntryKind;
  note: string;
  /** the top-up's reference, or the gift sent */
  ref: string | null;
  /** a shop look's spend: how much of it was free Hype (a refund gives that part back as free) */
  free?: number;
  /** a shop look's spend: what was paid towards each look */
  looks?: Record<string, number>;
  /** a shop look's spend refunded by Klique (the claim: once) */
  refundedAt?: Date;
  byId: Types.ObjectId | null;
  createdAt: Date;
}

const HypeEntrySchema = new Schema<IHypeEntry>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    kind: { type: String, enum: ["topup", "gift", "grant", "revoke", "refund", "cause", "shop", "group"], required: true },
    note: { type: String, default: "", maxlength: 300 },
    ref: { type: String, default: null },
    /** a spend paid partly with free Hype, where the payment doesn't say (shop looks): how much was free */
    free: { type: Number, default: undefined },
    looks: { type: Schema.Types.Mixed, default: undefined },
    refundedAt: { type: Date, default: undefined },
    byId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "hypeentries" },
);
HypeEntrySchema.index({ userId: 1, createdAt: -1 });
export const HypeEntry: Model<IHypeEntry> = defineModel<IHypeEntry>("HypeEntry", HypeEntrySchema);

/** A Hype top-up: on the website with Paystack ("khy_…"), or in the app with Apple or Google (the store's transaction id). */
export interface IHypeTopup {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  platform: "web" | "apple" | "google";
  hype: number;
  /** what they paid, naira */
  amount: number;
  /** what the store keeps, naira (0 on the web) */
  storeFee: number;
  /** the web pack picked, or the store's product id ("custom" for a typed amount) */
  pack: string;
  /** Paystack reference, or "apple:<id>" / "google:<order id>": unique, so one payment credits once */
  reference: string;
  /** a website top-up: the company that took it (unset: Paystack, as before there was a choice) */
  provider?: "paystack" | "flutterwave" | "opay";
  /** paid in dollars (Dec 2026, lib/fx): the dollar amount asked, in cents, locked when the checkout opened */
  charge?: { currency: "USD"; minor: number } | null;
  status: "pending" | "paid";
  /** a store sandbox purchase (only accepted with STORE_IAP_ALLOW_TEST=1) */
  test: boolean;
  paidAt: Date | null;
  /** set once when a paid top-up from before credits were all-or-nothing is found without its Hype and credited then */
  repairedAt?: Date | null;
  createdAt: Date;
}

const HypeTopupSchema = new Schema<IHypeTopup>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    platform: { type: String, enum: ["web", "apple", "google"], required: true },
    hype: { type: Number, required: true, min: 1 },
    amount: { type: Number, required: true, min: 0 },
    storeFee: { type: Number, default: 0 },
    pack: { type: String, default: "custom", maxlength: 40 },
    reference: { type: String, required: true, unique: true },
    provider: { type: String, enum: ["paystack", "flutterwave", "opay"], default: undefined },
    charge: { type: new Schema({ currency: { type: String, enum: ["USD"], required: true }, minor: { type: Number, required: true, min: 1 } }, { _id: false }), default: null },
    status: { type: String, enum: ["pending", "paid"], default: "pending" },
    test: { type: Boolean, default: false },
    paidAt: { type: Date, default: null },
    repairedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "hypetopups" },
);
HypeTopupSchema.index({ status: 1, paidAt: -1 });
HypeTopupSchema.index({ userId: 1, createdAt: -1 });
export const HypeTopup: Model<IHypeTopup> = defineModel<IHypeTopup>("HypeTopup", HypeTopupSchema);
