import { Schema, model, models, type Model, type Types } from "mongoose";
import { ALL_AD_PLACEMENTS as AD_PLACEMENTS, AD_REACHES, type AdPlacement, type AdReach } from "@/lib/ads";

/**
 * An ad someone asked to run. The steps: they submit it ("pending") → a site admin approves it, asks for
 * changes, or rejects it → once approved they pay (Paystack, Apple or Google in the phone app, or an admin marks it paid) → it becomes a live
 * Ad for the days they bought, then ends. Every step notifies them.
 */
export type CampaignStatus = "pending" | "changes" | "rejected" | "approved" | "paid" | "cancelled";

/** A change to a paid ad, waiting for review (see `revision`). */
export interface AdRevision {
  advertiser: string;
  title: string;
  body: string;
  imageUrl: string | null;
  videoUrl: string | null;
  ctaLabel: string;
  url: string;
  interests: string[];
  anyone: boolean;
  at: Date;
}

export interface IAdCampaign {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  kind: "event" | "community" | "brand";
  eventId: Types.ObjectId | null;
  communityId: Types.ObjectId | null;
  /** brand ads (and the wording for event/community ads, filled in from them) */
  advertiser: string;
  title: string;
  body: string;
  imageUrl: string | null;
  /** your own ad: a video instead (imageUrl is then its first frame), shown full screen between reels */
  videoUrl?: string | null;
  ctaLabel: string;
  url: string;
  placements: AdPlacement[];
  /** the interests it targets (empty: anyone; an event's ad without `anyone` falls back to the event's own) */
  interests?: string[];
  /** "Anyone" picked: everyone in the place, whatever they're into (Dec 2026) */
  anyone?: boolean;
  /**
   * A change to a running (or scheduled) ad, waiting for an admin (Dec 2026): its words, picture, link and who it's for.
   * No new payment: where, how wide and how long stay as paid. The ad runs as it was until it's approved. One at a time.
   */
  revision?: AdRevision | null;
  reach: AdReach;
  /** for city/country reach: "city:NG:lagos" or "country:NG" */
  place: string | null;
  days: number;
  /** when they'd like it to start (null = as soon as it's paid) */
  startOn: Date | null;
  /** naira, worked out by the server at submission (and again if edited) */
  amount: number;
  currency: string;
  status: CampaignStatus;
  /** the admin's reason, for "changes" and "rejected" */
  reviewNote: string;
  reviewedBy: Types.ObjectId | null;
  reviewedAt: Date | null;
  paymentRef: string | null;
  /** checkouts started before this one (the ad was changed or paid with another company): a late payment on one of them
   *  still finds this ad, and is flagged for an admin instead of being lost (Dec 2026) */
  pastRefs?: string[];
  /** when the current checkout was started: cancelling is held back for an hour after, in case it's being paid */
  paymentStartedAt?: Date | null;
  /** paid in dollars (Dec 2026, lib/fx): the dollar amount asked, in cents, locked when the checkout opened */
  paymentCharge?: { currency: "USD"; minor: number } | null;
  /** money that came in for this ad when it couldn't start it (cancelled, changed, a different amount): refund it */
  /** `currency`: "USD" for a dollar payment (amount in dollars); older ones without it were naira */
  latePayment?: { reference: string; amount: number; at: Date; currency?: "NGN" | "USD" } | null;
  /** it stopped before its days ran out (Dec 2026): why, and (Klique's doing only) what's owed back for the days left */
  stoppedEarly?: { at: Date; cause: "klique" | "owner"; reason: string; unusedDays: number; refund: { amount: number; currency: "NGN" | "USD" } | null } | null;
  /** the Paystack checkout for paymentRef, reused if they press Pay again */
  paymentUrl: string | null;
  paymentMethod: "paystack" | "flutterwave" | "opay" | "manual" | "apple" | "google" | null;
  /** the company paymentRef's checkout is with (unset: Paystack) */
  paymentProvider?: "paystack" | "flutterwave" | "opay" | null;
  paidAt: Date | null;
  /** the running ad, once paid */
  adId: Types.ObjectId | null;
  startsAt: Date | null;
  endsAt: Date | null;
  endingSoonSentAt: Date | null;
  endedSentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const AdCampaignSchema = new Schema<IAdCampaign>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, enum: ["event", "community", "brand"], required: true },
    eventId: { type: Schema.Types.ObjectId, ref: "Event", default: null },
    communityId: { type: Schema.Types.ObjectId, ref: "Community", default: null },
    advertiser: { type: String, default: "", maxlength: 80 },
    title: { type: String, default: "", maxlength: 120 },
    body: { type: String, default: "", maxlength: 200 },
    imageUrl: { type: String, default: null },
    videoUrl: { type: String, default: null },
    ctaLabel: { type: String, default: "Learn more", maxlength: 24 },
    url: { type: String, default: "", maxlength: 1000 },
    placements: { type: [String], enum: AD_PLACEMENTS.map((p) => p.id), default: [] },
    interests: { type: [String], default: [] },
    anyone: { type: Boolean, default: false },
    revision: { type: Schema.Types.Mixed, default: null },
    reach: { type: String, enum: AD_REACHES.map((r) => r.id), default: "city" },
    place: { type: String, default: null },
    days: { type: Number, required: true, min: 1, max: 365 },
    startOn: { type: Date, default: null },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "NGN" },
    status: { type: String, enum: ["pending", "changes", "rejected", "approved", "paid", "cancelled"], default: "pending" },
    reviewNote: { type: String, default: "", maxlength: 500 },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
    paymentRef: { type: String, default: null },
    pastRefs: { type: [String], default: [] },
    paymentStartedAt: { type: Date, default: null },
    paymentCharge: { type: new Schema({ currency: { type: String, enum: ["USD"], required: true }, minor: { type: Number, required: true, min: 1 } }, { _id: false }), default: null },
    latePayment: { type: Schema.Types.Mixed, default: null },
    stoppedEarly: { type: Schema.Types.Mixed, default: null },
    paymentUrl: { type: String, default: null },
    paymentMethod: { type: String, enum: ["paystack", "flutterwave", "opay", "manual", "apple", "google", null], default: null },
    paymentProvider: { type: String, enum: ["paystack", "flutterwave", "opay", null], default: null },
    paidAt: { type: Date, default: null },
    adId: { type: Schema.Types.ObjectId, ref: "Ad", default: null },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    endingSoonSentAt: { type: Date, default: null },
    endedSentAt: { type: Date, default: null },
  },
  { timestamps: true },
);

AdCampaignSchema.index({ userId: 1, createdAt: -1 });
AdCampaignSchema.index({ status: 1, createdAt: 1 });
AdCampaignSchema.index({ paymentRef: 1 }, { unique: true, partialFilterExpression: { paymentRef: { $type: "string" } } });
AdCampaignSchema.index({ pastRefs: 1 });
AdCampaignSchema.index({ status: 1, endsAt: 1 });

export const AdCampaign: Model<IAdCampaign> = (models.AdCampaign as Model<IAdCampaign>) || model<IAdCampaign>("AdCampaign", AdCampaignSchema);
