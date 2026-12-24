import { Schema, type Model, type Types } from "mongoose";
import { defineModel } from "./define";

/**
 * Who viewed a post in the last day (Dec 2026, view counts): one row per person (or, signed out, per hashed IP) per
 * post, so a view counts once a day. MongoDB deletes each row a day later (TTL index). Needs `npm run db:indexes`.
 */
export interface IPostView {
  _id: Types.ObjectId;
  postId: Types.ObjectId;
  /** "u:<user id>" or "ip:<hash>" */
  who: string;
  at: Date;
}

const PostViewSchema = new Schema<IPostView>(
  {
    postId: { type: Schema.Types.ObjectId, ref: "FeedPost", required: true },
    who: { type: String, required: true, maxlength: 80 },
    at: { type: Date, required: true },
  },
  { versionKey: false },
);
PostViewSchema.index({ postId: 1, who: 1 }, { unique: true });
PostViewSchema.index({ at: 1 }, { expireAfterSeconds: 24 * 3600 });

export const PostView: Model<IPostView> = defineModel<IPostView>("PostView", PostViewSchema);
