import { Schema, type Model, type Types } from "mongoose";
import { defineModel } from "./define";

/**
 * Money that flows to a community (lib/money): donations to one of its donation buttons and causes, shop sales and
 * paid groups. Klique keeps a fee (set by a site admin) and the rest is the community's, paid out
 * to its owner's bank on request. All amounts are whole naira.
 */

/** A "Donate" button on a community, with an optional goal. `raised` and `donors` count paid donations. */
export interface IDonationButton {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  title: string;
  description: string;
  /** naira; null: no goal, no progress bar */
  goal: number | null;
  raised: number;
  donors: number;
  active: boolean;
  position: number;
  createdAt: Date;
  /**
   * Causes (they replaced donation buttons: people give Hype). `label`: the button's own words ("Support the venue
   * fund"); `main`: the one shown under the community's name; goal and total in Hype.
   */
  label?: string;
  main?: boolean;
  imageUrl?: string | null;
  goalHype?: number | null;
  raisedHype?: number;
  /** the goal whose reaching was announced (causes.service goalReached): a new, higher goal is announced afresh */
  goalReachedFor?: number | null;
  /** the one word on its button ("Give", "Donate", "Support"…) */
  verb?: string;
}

const DonationButtonSchema = new Schema<IDonationButton>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    title: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: "", maxlength: 300 },
    goal: { type: Number, default: null, min: 1 },
    raised: { type: Number, default: 0, min: 0 },
    donors: { type: Number, default: 0, min: 0 },
    active: { type: Boolean, default: true },
    position: { type: Number, default: 0 },
    label: { type: String, default: "", maxlength: 40 },
    main: { type: Boolean, default: false },
    imageUrl: { type: String, default: null },
    goalHype: { type: Number, default: null, min: 1 },
    raisedHype: { type: Number, default: 0, min: 0 },
    goalReachedFor: { type: Number, default: null },
    verb: { type: String, default: "Give", maxlength: 12 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
DonationButtonSchema.index({ communityId: 1, position: 1 });

export const DonationButton: Model<IDonationButton> = defineModel<IDonationButton>("DonationButton", DonationButtonSchema);

/**
 * One payment to a community: a donation ("kdn_…"), a shop sale or a paid group. The fee is fixed when it's made, so
 * later fee changes never touch it. A payout claims it (`payoutId`).
 */
export interface IPayment {
  _id: Types.ObjectId;
  /** "shop": a digital item unlocked with Hype (Dec 2026; `message` is the item's name). "group": joining a paid group
   *  (`message` is the group's name) */
  kind: "donation" | "shop" | "group";
  communityId: Types.ObjectId;
  buttonId: Types.ObjectId | null;
  eventId: Types.ObjectId | null;
  userId: Types.ObjectId;
  /** how many (1 for a donation) */
  quantity: number;
  /** what the person paid */
  amount: number;
  feePercent: number;
  fee: number;
  /** amount − fee: the community's */
  net: number;
  /** a gift to a cause: the Hype given (amount is its naira worth then) */
  hype?: number;
  message: string;
  reference: string;
  status: "pending" | "paid" | "refunded";
  paidAt: Date | null;
  refundedAt: Date | null;
  /** what went back to them (amount − fee) */
  refundAmount: number;
  /** refunded by the community's owner (Dec 2026; not set when Klique did it), and why */
  refundedById?: Types.ObjectId | null;
  refundReason?: string | null;
  payoutId: Types.ObjectId | null;
  createdAt: Date;
}

const PaymentSchema = new Schema<IPayment>(
  {
    kind: { type: String, enum: ["donation", "shop", "group"], required: true },
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    buttonId: { type: Schema.Types.ObjectId, ref: "DonationButton", default: null },
    eventId: { type: Schema.Types.ObjectId, ref: "Event", default: null },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    quantity: { type: Number, default: 1, min: 1 },
    amount: { type: Number, required: true, min: 1 },
    feePercent: { type: Number, required: true, min: 0 },
    fee: { type: Number, required: true, min: 0 },
    net: { type: Number, required: true, min: 0 },
    hype: { type: Number, default: 0, min: 0 },
    message: { type: String, default: "", maxlength: 200 },
    reference: { type: String, required: true, unique: true },
    status: { type: String, enum: ["pending", "paid", "refunded"], default: "pending" },
    paidAt: { type: Date, default: null },
    refundedAt: { type: Date, default: null },
    refundAmount: { type: Number, default: 0 },
    refundedById: { type: Schema.Types.ObjectId, default: null },
    refundReason: { type: String, default: null, maxlength: 300 },
    payoutId: { type: Schema.Types.ObjectId, ref: "Payout", default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
PaymentSchema.index({ communityId: 1, status: 1, payoutId: 1 });
// a shop's Sales list (Dec 2026): its payments of one kind, newest first
PaymentSchema.index({ communityId: 1, kind: 1, _id: -1 });
PaymentSchema.index({ eventId: 1, status: 1 });
// a cause's gifts (Dec 2026): its supporters list newest first, who gave, a refund's "another gift of theirs"
PaymentSchema.index({ buttonId: 1, status: 1, _id: -1 }, { partialFilterExpression: { buttonId: { $type: "objectId" } } });
PaymentSchema.index({ userId: 1, createdAt: -1 });
PaymentSchema.index({ communityId: 1, createdAt: -1 });

export const Payment: Model<IPayment> = defineModel<IPayment>("Payment", PaymentSchema);

export interface PayoutBank {
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  /** false when the bank couldn't confirm the name (Paystack off or down) and the owner typed it: admins check it first */
  nameChecked?: boolean;
}

/**
 * A community owner asking for the community's money. It claims every paid payment not yet paid out; a site admin
 * sends the transfer and marks it paid (or turns it down, which releases those payments again).
 */
export interface IPayout {
  _id: Types.ObjectId;
  /** always "community": a community's money (causes, donations, shop, paid groups). (Award earnings payouts were removed in Dec 2026; none were ever made.) */
  kind?: "community";
  communityId: Types.ObjectId | null;
  /** the day it's due (lib/hype payoutDayFor) */
  dueOn?: Date | null;
  requestedById: Types.ObjectId;
  amount: number;
  /** refunds made after an earlier payout, taken out of this one (naira; given back if it's turned down) */
  clawback?: number;
  /** a bank account, or for someone outside Nigeria a crypto wallet: bankCode "crypto:<network>", the network's name,
   *  and the wallet address in accountNumber */
  bank: PayoutBank;
  /** outside Nigeria: what to send in US dollars (USDT), and the naira-per-dollar rate it was locked at when asked */
  usd?: number | null;
  rate?: number | null;
  status: "requested" | "paid" | "rejected";
  /** the bank transfer's reference, once paid */
  reference: string;
  note: string;
  decidedById: Types.ObjectId | null;
  decidedAt: Date | null;
  createdAt: Date;
}

const bankSchema = new Schema<PayoutBank>({ bankCode: { type: String, default: "" }, bankName: { type: String, required: true, maxlength: 80 }, accountNumber: { type: String, required: true, maxlength: 64 }, accountName: { type: String, required: true, maxlength: 120 }, nameChecked: { type: Boolean } }, { _id: false });

const PayoutSchema = new Schema<IPayout>(
  {
    kind: { type: String, enum: ["community"], default: "community" },
    communityId: { type: Schema.Types.ObjectId, ref: "Community", default: null },
    dueOn: { type: Date, default: null },
    requestedById: { type: Schema.Types.ObjectId, ref: "User", required: true },
    amount: { type: Number, required: true, min: 1 },
    clawback: { type: Number, default: 0 },
    bank: { type: bankSchema, required: true },
    usd: { type: Number, default: null },
    rate: { type: Number, default: null },
    status: { type: String, enum: ["requested", "paid", "rejected"], default: "requested" },
    reference: { type: String, default: "", maxlength: 120 },
    note: { type: String, default: "", maxlength: 300 },
    decidedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
PayoutSchema.index({ communityId: 1, createdAt: -1 });
PayoutSchema.index({ status: 1, createdAt: 1 });
PayoutSchema.index({ kind: 1, requestedById: 1, createdAt: -1 });

export const Payout: Model<IPayout> = defineModel<IPayout>("Payout", PayoutSchema);
