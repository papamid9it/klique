import { Schema, model, models, type Model, type Types } from "mongoose";

export interface IBlock {
  _id: Types.ObjectId;
  blockerId: Types.ObjectId;
  blockedId: Types.ObjectId;
  createdAt: Date;
}

const BlockSchema = new Schema<IBlock>(
  {
    blockerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    blockedId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
BlockSchema.index({ blockerId: 1, blockedId: 1 }, { unique: true });
BlockSchema.index({ blockedId: 1 });

export const Block: Model<IBlock> = (models.Block as Model<IBlock>) || model<IBlock>("Block", BlockSchema);

export interface IReport {
  _id: Types.ObjectId;
  reporterId: Types.ObjectId;
  targetType: "shopOrder" | "user" | "post" | "event" | "community" | "subcommunity" | "message" | "channelMessage" | "ad" | "feedPost" | "klique" | "live" | "shopItem" | "shopReview" | "shopPurchase" | "causeGift" | "topic" | "feedComment" | "crewMessage";
  targetId: Types.ObjectId;
  /** extra routing context so a moderator knows where the target lives */
  communityId: Types.ObjectId | null;
  reason: string;
  details: string;
  status: "open" | "reviewing" | "actioned" | "dismissed";
  /** 2: involves a minor or isn't consensual (the content is hidden at once); 1: from an 18+ community; 0: the rest */
  priority: number;
  createdAt: Date;
}

const ReportSchema = new Schema<IReport>(
  {
    reporterId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    targetType: {
      type: String,
      enum: ["shopOrder", "user", "post", "event", "community", "subcommunity", "message", "channelMessage", "ad", "feedPost", "klique", "live", "shopItem", "shopReview", "shopPurchase", "causeGift", "topic", "feedComment", "crewMessage"],
      required: true,
    },
    targetId: { type: Schema.Types.ObjectId, required: true },
    communityId: { type: Schema.Types.ObjectId, ref: "Community", default: null },
    reason: { type: String, required: true },
    details: { type: String, default: "", maxlength: 1000 },
    status: { type: String, enum: ["open", "reviewing", "actioned", "dismissed"], default: "open" },
    priority: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
ReportSchema.index({ status: 1, createdAt: -1 });
// a community's own Reports tab (Dec 2026): its open ones, newest first
ReportSchema.index({ communityId: 1, status: 1, createdAt: -1 });
// One open report per reporter per target — stops accidental double-submits.
ReportSchema.index(
  { reporterId: 1, targetType: 1, targetId: 1 },
  { unique: true, partialFilterExpression: { status: "open" } },
);

export const Report: Model<IReport> = (models.Report as Model<IReport>) || model<IReport>("Report", ReportSchema);
