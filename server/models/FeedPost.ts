import { Schema, type Model, type Types } from "mongoose";
import { defineModel } from "./define";

/**
 * A community's Posts section, Instagram style: pictures (or one video) with a caption, or text on its own
 * (lib/feedText: a coloured card when short, a title and body when long), voted up or down, with
 * Reddit-style nested comments that take emoji reactions. Turned on per community (Community.feedPolicy).
 * Posts from your communities make up the home feed. (Board posts are Topic; a group's updates are Post.)
 */
export interface IFeedPost {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  authorId: Types.ObjectId;
  caption: string;
  /** #tags in the caption, lower-cased (for /tags/<tag>) */
  tags?: string[];
  /** people and communities the caption names (@handle, @community) */
  mentionIds?: Types.ObjectId[];
  communityRefIds?: Types.ObjectId[];
  /** the community's tag it was given (Community.postTags; lib/postTags), if any */
  tagId?: Types.ObjectId | null;
  /** a text post's title (needed when its text is long: lib/feedText) */
  title: string;
  /** a short text post's card background (lib/feedText TEXT_BACKGROUNDS) */
  textBg: string | null;
  /** marked explicit (only in explicit communities): its pictures and video stay blurred until tapped */
  /** in reels, a wider picture or video sits on plain black, not a blurred copy of itself */
  plainBackdrop?: boolean;
  /** how the media shows in its frame (lib/constants MEDIA_FITS); missing on old posts = "cover" */
  mediaFit?: "cover" | "black" | "backdrop";
  explicit?: boolean;
  /** a spoiler (a film, a match…): its picture, video or text card is blurred until tapped, like Reddit's */
  spoiler?: boolean;
  /** others may save its pictures and video to their phone (its poster decides, like TikTok's "Allow downloads"); on unless switched off */
  noDownload?: boolean;
  /** hidden pending review (a "minor or non-consensual" report): nobody but site admins sees it */
  hiddenAt?: Date | null;
  /** a one-off id the app sends with "Post", so a repeat of the same send never makes a second post */
  clientKey?: string | null;
  media: { kind: "image" | "video"; url: string; poster: string | null; aspect?: number | null; frame?: number | null }[];
  /** denormalised vote and comment counts (FeedVote / FeedComment keep them in step) */
  upCount: number;
  downCount: number;
  commentCount: number;
  /** people who viewed it (once a day each: see PostView) */
  viewCount?: number;
  editedAt: Date | null;
  createdAt: Date;
}

const FeedPostSchema = new Schema<IFeedPost>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    authorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    caption: { type: String, default: "", trim: true, maxlength: 2200 },
    tags: { type: [String], default: [] },
    mentionIds: { type: [Schema.Types.ObjectId], default: [] },
    communityRefIds: { type: [Schema.Types.ObjectId], default: [] },
    title: { type: String, default: "", trim: true, maxlength: 120 },
    tagId: { type: Schema.Types.ObjectId, default: null },
    textBg: { type: String, default: null },
    explicit: { type: Boolean, default: false },
    spoiler: { type: Boolean, default: false },
    noDownload: { type: Boolean, default: undefined },
    plainBackdrop: { type: Boolean, default: false },
    mediaFit: { type: String, enum: ["cover", "black", "backdrop"], default: "cover" },
    hiddenAt: { type: Date, default: null },
    clientKey: { type: String, default: undefined },
    media: { type: [new Schema({ kind: { type: String, enum: ["image", "video"], required: true }, url: { type: String, required: true }, poster: { type: String, default: null }, aspect: { type: Number, default: null }, frame: { type: Number, default: null } }, { _id: false })], default: [] },
    upCount: { type: Number, default: 0 },
    downCount: { type: Number, default: 0 },
    commentCount: { type: Number, default: 0 },
    viewCount: { type: Number, default: 0 },
    editedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
FeedPostSchema.index({ communityId: 1, createdAt: -1 });
FeedPostSchema.index({ createdAt: -1 });
FeedPostSchema.index({ authorId: 1, createdAt: -1 });
FeedPostSchema.index({ tags: 1, createdAt: -1 });
// a community's posts with one of its tags (tap a tag); only posts that have one
FeedPostSchema.index({ communityId: 1, tagId: 1, createdAt: -1 }, { partialFilterExpression: { tagId: { $type: "objectId" } } });
// search: words in captions (global search's Posts); run `npm run db:indexes` once to create it
FeedPostSchema.index({ caption: "text" }, { default_language: "none", name: "caption_text" });
// one post per send (only rows that have a key)
FeedPostSchema.index({ authorId: 1, clientKey: 1 }, { unique: true, partialFilterExpression: { clientKey: { $type: "string" } } });

export const FeedPost: Model<IFeedPost> = defineModel<IFeedPost>("FeedPost", FeedPostSchema);

/** One vote per person per post: up (1) or down (-1). */
export interface IFeedVote {
  _id: Types.ObjectId;
  postId: Types.ObjectId;
  userId: Types.ObjectId;
  value: 1 | -1;
  createdAt: Date;
}

const FeedVoteSchema = new Schema<IFeedVote>(
  {
    postId: { type: Schema.Types.ObjectId, ref: "FeedPost", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    value: { type: Number, enum: [1, -1], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
FeedVoteSchema.index({ postId: 1, userId: 1 }, { unique: true });

export const FeedVote: Model<IFeedVote> = defineModel<IFeedVote>("FeedVote", FeedVoteSchema);

/** A comment on a post; `parentId` makes it a reply (nested, Reddit style). Deleted ones stay as placeholders. */
export interface IFeedComment {
  _id: Types.ObjectId;
  postId: Types.ObjectId;
  communityId: Types.ObjectId;
  authorId: Types.ObjectId;
  parentId: Types.ObjectId | null;
  body: string;
  /** a built-in sticker id, or a saved picture sticker's link (lib/reactions, SavedSticker) */
  sticker: string | null;
  stickerUrl: string | null;
  /** one picture or GIF (Dec 2026, Jonah): a Klique upload, or a GIPHY GIF; never a video */
  image?: string | null;
  /** people and communities the comment names (@handle, @community), and its #tags */
  mentionIds?: Types.ObjectId[];
  communityRefIds?: Types.ObjectId[];
  tags?: string[];
  editedAt?: Date | null;
  deletedAt: Date | null;
  /** deleted with nothing under it: left out of the thread altogether (no "Comment deleted" line) */
  gone?: boolean;
  /** a one-off id sent with the comment, so a repeat of the same send never makes a second */
  clientKey?: string | null;
  createdAt: Date;
}

const FeedCommentSchema = new Schema<IFeedComment>(
  {
    postId: { type: Schema.Types.ObjectId, ref: "FeedPost", required: true },
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    authorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    parentId: { type: Schema.Types.ObjectId, ref: "FeedComment", default: null },
    body: { type: String, default: "", maxlength: 2000 },
    sticker: { type: String, default: null },
    stickerUrl: { type: String, default: null },
    image: { type: String, default: undefined },
    mentionIds: { type: [Schema.Types.ObjectId], default: [] },
    communityRefIds: { type: [Schema.Types.ObjectId], default: [] },
    tags: { type: [String], default: [] },
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    gone: { type: Boolean, default: undefined },
    clientKey: { type: String, default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
FeedCommentSchema.index({ postId: 1, _id: 1 });
FeedCommentSchema.index({ authorId: 1, clientKey: 1 }, { unique: true, partialFilterExpression: { clientKey: { $type: "string" } } });

export const FeedComment: Model<IFeedComment> = defineModel<IFeedComment>("FeedComment", FeedCommentSchema);
