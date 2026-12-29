import { Schema, type Model, type Types } from "mongoose";
import { defineModel } from "./define";

/**
 * A smaller group that lives inside exactly ONE parent community.
 *  - visibility "parent":  visible to, and freely joinable by, members of the parent community
 *  - visibility "private": invisible to everyone except its members; entry by invite link or admin approval
 */
export interface ISubcommunity {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  slug: string;
  name: string;
  description: string;
  visibility: "parent" | "private";
  ownerId: Types.ObjectId;
  /** its owner offered it to someone in it (Dec 2026): nothing changes until they accept */
  handover?: { toId: Types.ObjectId; byId: Types.ObjectId; at: Date } | null;
  memberCount: number;
  /** its own picture (Dec 2026), uploaded to Klique; none: its letter icon */
  imageUrl?: string | null;
  /** a paid group (Dec 2026): Hype to join, set by the community's owner; 0 or none: added by its admins as usual */
  price?: number;
  /** a paid group's price is for good ("once", the default) or every month ("monthly", auto-renewed: Dec 2026) */
  billing?: "once" | "monthly";
  /** Hype taken for it so far, and how many have paid */
  hypeEarned?: number;
  sales?: number;
  /** starter channels created once */
  channelsReady?: boolean;
  /** points (lib/points) someone needs to be added, and to post. 0: anyone. */
  createdAt: Date;
  updatedAt: Date;
}

const SubcommunitySchema = new Schema<ISubcommunity>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true, index: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: "", maxlength: 1200 },
    visibility: { type: String, enum: ["parent", "private"], default: "parent" },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    handover: { type: new Schema({ toId: { type: Schema.Types.ObjectId, required: true }, byId: { type: Schema.Types.ObjectId, required: true }, at: { type: Date, required: true } }, { _id: false }), default: null },
    memberCount: { type: Number, default: 0 },
    imageUrl: { type: String, default: null },
    price: { type: Number, default: 0, min: 0 },
    billing: { type: String, enum: ["once", "monthly"], default: "once" },
    hypeEarned: { type: Number, default: 0 },
    sales: { type: Number, default: 0 },
    channelsReady: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// A slug is unique within its parent community.
SubcommunitySchema.index({ communityId: 1, slug: 1 }, { unique: true });

export const Subcommunity: Model<ISubcommunity> = defineModel<ISubcommunity>("Subcommunity", SubcommunitySchema);

/**
 * Someone paid to join a paid group. A one-off price: for as long as the group exists (leaving and coming back is
 * free; being removed or banned isn't refunded). A monthly one (Dec 2026): paid until `until`, renewed from their Hype
 * on that day while `autoRenew` is on (server/services/group-renewals.service); short of Hype, they have 3 more days,
 * then they're out of the group until they pay again.
 */
export interface IGroupPass {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  subcommunityId: Types.ObjectId;
  userId: Types.ObjectId;
  hype: number;
  paymentId: Types.ObjectId | null;
  /** monthly groups: paid up to here (null or none: a one-off price, for good) */
  until?: Date | null;
  /** monthly groups: take the next month's Hype on `until` (on when they join; turning it off keeps it to `until`) */
  autoRenew?: boolean;
  /** told they're short of Hype for the coming renewal (once a period) */
  warnedAt?: Date | null;
  /** monthly groups: the daily run already handled its lapse (took them out); cleared when they pay again */
  endedAt?: Date | null;
  /**
   * The group's price went up (Dec 2026): renewals due before `lockedUntil` (7 days after they were told) still pay
   * `lockedPrice`, never more than the price now. A drop needs no lock: it's the price at the next renewal.
   */
  lockedPrice?: number | null;
  lockedUntil?: Date | null;
  /** the change they were told about, shown once as a pop-up in the group until they answer it */
  priceNotice?: { from: number; to: number; startsOn: Date } | null;
  createdAt: Date;
}
const GroupPassSchema = new Schema<IGroupPass>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    subcommunityId: { type: Schema.Types.ObjectId, ref: "Subcommunity", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    hype: { type: Number, required: true, min: 0 },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", default: null },
    until: { type: Date, default: null },
    autoRenew: { type: Boolean, default: false },
    warnedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    lockedPrice: { type: Number, default: null },
    lockedUntil: { type: Date, default: null },
    priceNotice: { type: { from: Number, to: Number, startsOn: Date, _id: false }, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
GroupPassSchema.index({ subcommunityId: 1, userId: 1 }, { unique: true });
// the daily renewal run: the monthly passes coming due, by date
GroupPassSchema.index({ until: 1 }, { partialFilterExpression: { until: { $type: "date" } } });
export const GroupPass: Model<IGroupPass> = defineModel<IGroupPass>("GroupPass", GroupPassSchema);
