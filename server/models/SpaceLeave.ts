import { Schema, type Types } from "mongoose";
import { defineModel } from "./define";

/**
 * Someone left a community or one of its groups (Dec 2026): the last time, one row per person per place. A group's
 * owner sees who left (and when); a community with "Leavers need an invite" on asks returning people to ask first.
 * `how`: they left it themselves, left its community (which takes you out of its groups), or a paid month ran out.
 */
export interface ISpaceLeave {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  subcommunityId: Types.ObjectId | null;
  userId: Types.ObjectId;
  leftAt: Date;
  how: "left" | "left_community" | "lapsed";
}

const SpaceLeaveSchema = new Schema<ISpaceLeave>({
  communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
  subcommunityId: { type: Schema.Types.ObjectId, ref: "Subcommunity", default: null },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  leftAt: { type: Date, required: true },
  how: { type: String, enum: ["left", "left_community", "lapsed"], default: "left" },
});

SpaceLeaveSchema.index({ communityId: 1, subcommunityId: 1, userId: 1 }, { unique: true });
SpaceLeaveSchema.index({ communityId: 1, subcommunityId: 1, leftAt: -1 });

export const SpaceLeave = defineModel<ISpaceLeave>("SpaceLeave", SpaceLeaveSchema);
