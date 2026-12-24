import { Schema, type Model, type Types } from "mongoose";
import { defineModel } from "./define";

/**
 * Posts someone saved (Dec 2026), for their own Saved tab. Private: nobody else sees who saved what or how many did.
 * Needs `npm run db:indexes`.
 */
export interface ISavedPost {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  postId: Types.ObjectId;
  at: Date;
}

const SavedPostSchema = new Schema<ISavedPost>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    postId: { type: Schema.Types.ObjectId, ref: "FeedPost", required: true },
    at: { type: Date, required: true },
  },
  { versionKey: false },
);
SavedPostSchema.index({ userId: 1, postId: 1 }, { unique: true });
SavedPostSchema.index({ userId: 1, at: -1 });

export const SavedPost: Model<ISavedPost> = defineModel<ISavedPost>("SavedPost", SavedPostSchema);
