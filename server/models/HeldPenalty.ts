import { Schema, type Types } from "mongoose";
import { defineModel } from "./define";

type Ban = { until: Date | null; reason?: string; byId?: Types.ObjectId; auto?: boolean } | null;

/**
 * A timeout or ban from posts, kliques or events that was still running when its person left or was removed from a
 * community (Dec 2026). Leaving deletes the membership, so without this, leave-and-rejoin wiped it. Put back when
 * they join again (spaces.service restoreHeld); deleted then, or by the TTL once everything in it has run out.
 */
export interface IHeldPenalty {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  userId: Types.ObjectId;
  timeoutUntil: Date | null;
  timeoutReason: string | null;
  timeoutById: Types.ObjectId | null;
  postBan: Ban;
  kliqueBan: Ban;
  eventBan: Ban;
  expiresAt: Date;
}

const ban = { type: { until: Date, reason: String, byId: Schema.Types.ObjectId, auto: Boolean, _id: false }, default: null };

const HeldPenaltySchema = new Schema<IHeldPenalty>({
  communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  timeoutUntil: { type: Date, default: null },
  timeoutReason: { type: String, default: null },
  timeoutById: { type: Schema.Types.ObjectId, default: null },
  postBan: ban,
  kliqueBan: ban,
  eventBan: ban,
  expiresAt: { type: Date, required: true },
});

HeldPenaltySchema.index({ communityId: 1, userId: 1 }, { unique: true });
HeldPenaltySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const HeldPenalty = defineModel<IHeldPenalty>("HeldPenalty", HeldPenaltySchema);
