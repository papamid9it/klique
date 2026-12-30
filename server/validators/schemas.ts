import { MAX_AD_INTERESTS } from "@/lib/ads";
import { CHAT_IMAGES_MAX } from "@/lib/media-size";
import { z } from "zod";
import { PAID_GROUP_MAX_HYPE } from "@/lib/shop";
import { DATE_FILTERS } from "@/lib/dates";
import { DM_POLICIES, LIMITS, MEDIA_FIT_IDS, MIN_AGE, PRESENCES, PROFILE_VISIBILITY, REPORT_REASONS, SLOW_MODE_STEPS } from "@/lib/constants";
import { FRAME_IDS, NAME_EFFECT_IDS } from "@/lib/cosmetics";
import { STORED_MOOD_PREFS, toMoodPref } from "@/lib/moods";
import { GROUP_POWERS, GROUP_TITLE_MAX } from "@/lib/roles";
import { REACTION_IDS, STICKER_IDS } from "@/lib/reactions";
import { SOCIAL_IDS, socialHandle, socialOf, type SocialId } from "@/lib/socials";
import { FEED_TITLE_MAX, TEXT_BACKGROUND_IDS, TEXT_CARD_MAX } from "@/lib/feedText";
import { NOTIFY_CATEGORY_IDS } from "@/lib/notifications";
import { MAX_CAUSE_GIFT } from "@/lib/money";
import { POST_TAG_COLOR_IDS, POST_TAG_NAME_MAX, POST_TAGS_MAX } from "@/lib/postTags";
import { blankToUndef, handle, httpUrl, interestId, objectId, pageQuery, placeDefault, placeOptional, placeReach, placeReachOptional, placeRequired, whereParam } from "./common";

/**
 * Klique is for adults (Dec 2026, as the Terms say): a date of birth under 18 can't sign up, and a Google sign-in that's
 * asked for one can't go on with it. lib/constants MIN_AGE.
 */
const oldEnough = (v: string) => {
  const d = new Date(`${v}T00:00:00Z`);
  const now = new Date();
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  if (now.getUTCMonth() < d.getUTCMonth() || (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())) age--;
  return age >= MIN_AGE;
};
const OLD_ENOUGH_MESSAGE = `You need to be ${MIN_AGE} or older to use Klique.`;

const text = (max: number, min = 0) => z.string().trim().min(min).max(max);
const optText = (max: number) => z.string().trim().max(max).optional();

/** URL field where "" or null clears the value and undefined leaves it unchanged. */
const clearableUrl = z.union([httpUrl, z.literal(""), z.null()]).optional();

const isoDate = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date and time")
  .transform((v) => new Date(v));

/* -------------------------------- auth ------------------------------ */

const emailField = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));
const newPassword = z.string().min(8, "Use at least 8 characters").max(72, "Use at most 72 characters");
const mailToken = z.string().trim().min(20, "This link is incomplete").max(200);

export const signupSchema = z.object({
  email: emailField,
  password: newPassword,
  displayName: text(LIMITS.displayName, 1).pipe(z.string().min(1, "Tell us what to call you")),
  handle,
  ...placeDefault,
  /** date of birth, "YYYY-MM-DD" (keeps 18+ communities to adults; set once) */
  dob: z
    .string({ error: "Add your date of birth" })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Add your date of birth")
    .refine((v) => { const d = Date.parse(`${v}T00:00:00Z`); return !Number.isNaN(d) && d < Date.now() && d > Date.parse("1900-01-01T00:00:00Z"); }, "Enter your real date of birth")
    .refine(oldEnough, OLD_ENOUGH_MESSAGE),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1, "Enter your password").max(200),
});

export const forgotPasswordSchema = z.object({ email: emailField });
export const resetPasswordSchema = z.object({ token: mailToken, password: newPassword });
export const appCodeSchema = z.object({ code: mailToken, verifier: z.string().trim().min(32).max(200) });
export const googleIdTokenSchema = z.object({ idToken: z.string().trim().min(20).max(5000) });
export const verifyEmailSchema = z.object({ token: mailToken });
export const changePasswordSchema = z.object({
  /** not needed for accounts that signed up with Google and have no password yet */
  currentPassword: z.string().max(200).optional(),
  newPassword,
});

/* ------------------------------- profile ---------------------------- */

export const profileUpdateSchema = z.object({
  displayName: text(LIMITS.displayName, 1).optional(),
  bio: optText(LIMITS.bio),
  pronouns: optText(LIMITS.pronouns),
  gender: z.enum(["woman", "man", "unspecified"]).optional(),
  presence: z.enum(PRESENCES.map((p) => p.id) as [string, ...string[]]).optional(),
  ...placeOptional,
  neighborhood: optText(60),
  interests: z
    .array(interestId)
    // (older accounts picked more before the cap of 5: they can keep them and remove some; users.service stops adding)
    .max(30)
    .transform((a) => [...new Set(a)])
    .refine((a) => a.length >= LIMITS.minInterests, `Pick at least ${LIMITS.minInterests} interests.`)
    .optional(),
  avatarUrl: clearableUrl,
  bannerUrl: clearableUrl,
  bannerColor: z.union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.literal(""), z.null()]).optional(),
  /** the whole list; one username per site */
  socials: z
    .array(z.object({ platform: z.enum(SOCIAL_IDS), handle: z.string().max(200) }))
    .max(SOCIAL_IDS.length)
    .transform((list, ctx) => {
      const out = new Map<string, { platform: SocialId; handle: string }>();
      for (const x of list) {
        const handle = socialHandle(x.platform, x.handle);
        if (handle) out.set(x.platform, { platform: x.platform, handle });
        else ctx.addIssue({ code: "custom", message: `That doesn't look like a ${socialOf(x.platform)?.name} username.` });
      }
      return [...out.values()];
    })
    .optional(),
  avatarFrame: z.union([z.enum(FRAME_IDS as [string, ...string[]]), z.literal(""), z.null()]).optional(),
  nameEffect: z.union([z.enum(NAME_EFFECT_IDS as [string, ...string[]]), z.literal(""), z.null()]).optional(),
  profileTheme: z.object({ primary: z.string().regex(/^#[0-9a-fA-F]{6}$/), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/) }).nullable().optional(),
  profileEffect: z.union([z.string().regex(/^[a-z0-9-]{1,40}$/), z.literal(""), z.null()]).optional(),
  /** date of birth, "YYYY-MM-DD": set once (users.service) */
  dob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date")
    .refine((v) => { const d = Date.parse(`${v}T00:00:00Z`); return !Number.isNaN(d) && d < Date.now() && d > Date.parse("1900-01-01T00:00:00Z"); }, "Enter your real date of birth")
    .refine(oldEnough, OLD_ENOUGH_MESSAGE)
    .optional(),
  // an older app may still send a mood taken out in Dec 2026: saved as where it went
  mood: z.enum(STORED_MOOD_PREFS as [string, ...string[]]).transform(toMoodPref).optional(),
  profileVisibility: z.enum(PROFILE_VISIBILITY.map((p) => p.id) as [string, ...string[]]).optional(),
  attendancePublic: z.boolean().optional(),
  createdCommunitiesPublic: z.boolean().optional(),
  communityReachPublic: z.boolean().optional(),
  dmPolicy: z.enum(DM_POLICIES.map((p) => p.id) as [string, ...string[]]).optional(),
});

export const peopleQuery = pageQuery.extend({
  where: whereParam,
  interest: z.preprocess(blankToUndef, interestId.optional()),
  q: z.preprocess(blankToUndef, z.string().trim().max(60).optional()),
});

/* ----------------------------- communities -------------------------- */

export const communityCreateSchema = z.object({
  name: text(LIMITS.communityName, 3),
  description: text(LIMITS.communityDescription).default(""),
  interest: interestId,
  ...placeReach,
  neighborhood: optText(60).default(""),
  privacy: z.enum(["public", "private"]).default("public"),
  groupPolicy: z.enum(["admins", "members", "off"]).default("admins"),
  feedPolicy: z.enum(["admins", "members", "off"]).default("off"),
  /** required for new communities (it can be replaced later, not removed) */
  coverImage: z.string({ error: "Add a cover image." }).trim().min(1, "Add a cover image.").pipe(httpUrl),
  /** 18+ (private only), and allowing explicit content (18+ only): policies/adult */
  adult: z.boolean().default(false),
  explicit: z.boolean().default(false),
  /** who it's for; women or men only must be private */
  audience: z.enum(["everyone", "women", "men"]).default("everyone"),
  /** "What's in your community?" (Dec 2026): left out = on (older apps) */
  chatOn: z.boolean().optional(),
  eventsOn: z.boolean().optional(),
  kliquesOn: z.boolean().optional(),
  /** the setup's ticked box: the community rules and terms (Dec 2026); older apps don't send it */
  agreeTerms: z.boolean().optional(),
});

/** a points minimum to join or post (lib/points); 0 turns it off */
const minPoints = z.number().int().min(0).max(1_000_000).optional();

export const communityUpdateSchema = z.object({
  name: text(LIMITS.communityName, 3).optional(),
  description: optText(LIMITS.communityDescription),
  interest: interestId.optional(),
  ...placeReachOptional,
  neighborhood: optText(60),
  privacy: z.enum(["public", "private"]).optional(),
  /** people who leave need an invite (or an admin's OK) to come back (Dec 2026; public communities) */
  leaversNeedInvite: z.boolean().optional(),
  groupPolicy: z.enum(["admins", "members", "off"]).optional(),
  feedPolicy: z.enum(["admins", "members", "off"]).optional(),
  /** the community's board and its kliques (policies/features): on or off */
  boardsOn: z.boolean().optional(),
  /** its tags for posts, the whole list in order (lib/postTags); a tag kept keeps its id, so its posts keep it */
  postTags: z
    .array(z.object({ id: objectId.optional(), name: text(POST_TAG_NAME_MAX, 1), color: z.enum(POST_TAG_COLOR_IDS) }))
    .max(POST_TAGS_MAX, `Up to ${POST_TAGS_MAX} tags`)
    .refine((l) => new Set(l.map((g) => g.name.toLowerCase())).size === l.length, "Two tags have the same name.")
    .optional(),
  /** the community's tabs (Dec 2026, "Community tabs"): Chat, Events, Kliques; Posts is feedPolicy (off or who posts) */
  kliquesOn: z.boolean().optional(),
  chatOn: z.boolean().optional(),
  eventsOn: z.boolean().optional(),
  /** move the Boards section up, down, to the top or the bottom of the channel list */
  moveBoards: z.enum(["top", "up", "down", "bottom"]).optional(),
  /** the main chat room, by its slug (null: back to the default, #general) */
  mainChannel: z.string().trim().min(1).max(60).nullable().optional(),
  minPointsJoin: minPoints,
  minPointsPost: minPoints,
  memberEvents: z.boolean().optional(),
  /** auto-pause after 3 declined suggestions (Dec 2026, off by default) */
  eventAutoPause: z.boolean().optional(),
  /** members may use @everyone / @here (owners and admins always can) */
  membersMassMention: z.boolean().optional(),
  /** the member list shows how many are online (owner only) */
  showOnline: z.boolean().optional(),
  /** how many members it has, shown to everyone (on: the start) or only to its owner and admins */
  showMemberCount: z.boolean().optional(),
  coverImage: clearableUrl,
  adult: z.boolean().optional(),
  explicit: z.boolean().optional(),
});

export const communityListQuery = pageQuery.extend({
  where: whereParam,
  interest: z.preprocess(blankToUndef, interestId.optional()),
  q: z.preprocess(blankToUndef, z.string().trim().max(60).optional()),
  scope: z.enum(["discover", "joined"]).default("discover"),
  /** only verified (and Klique's own) communities */
  verified: z.preprocess((v) => v === "1" || v === "true" || v === true, z.boolean()).default(false),
  sort: z.enum(["popular", "new"]).default("popular"),
  /** the place was picked in the filter (not just where the person lives): only communities based there */
  only: z.preprocess((v) => v === "1" || v === "true" || v === true, z.boolean()).default(false),
});

/** a paid group's price in Hype (0: not paid); only the community's owner sets it */
const groupPrice = z.number().int("Whole Hype only").min(0).max(PAID_GROUP_MAX_HYPE, `Up to ${PAID_GROUP_MAX_HYPE.toLocaleString("en-NG")} Hype`);

export const subCreateSchema = z.object({
  name: text(LIMITS.communityName, 3),
  description: text(LIMITS.communityDescription).default(""),
  price: groupPrice.optional(),
  billing: z.enum(["once", "monthly"]).optional(),
});

export const subUpdateSchema = z.object({
  name: text(LIMITS.communityName, 3).optional(),
  description: optText(LIMITS.communityDescription),
  price: groupPrice.optional(),
  billing: z.enum(["once", "monthly"]).optional(),
  /** its picture (an upload to Klique, checked by the service), or null to remove it */
  imageUrl: z.union([z.string().trim().url().max(2000), z.null()]).optional(),
});

export const groupAddSchema = z.object({ userIds: z.array(objectId).min(1, "Pick at least one person").max(50) });
export const groupAddableQuery = z.object({ q: z.string().trim().max(60).default("") });

export const joinSchema = z.object({
  message: optText(LIMITS.requestMessage),
  inviteCode: z.string().trim().max(64).optional(),
  /** answers to the entry questions, by question id ("I agree" boxes: true) */
  answers: z.record(z.string().max(20), z.union([z.string().trim().max(500), z.boolean()])).optional(),
});

/** a community's entry questions (owners and admins) */
export const screeningSchema = z.object({
  enabled: z.boolean(),
  questions: z
    .array(
      z.object({
        id: z.string().trim().regex(/^[a-z0-9]{1,20}$/),
        kind: z.enum(["text", "choice", "agree"]),
        prompt: z.string().trim().min(2, "Write the question").max(200),
        options: z.array(z.string().trim().min(1).max(80)).max(8).default([]),
        required: z.boolean().default(true),
      }),
    )
    .max(5, "Up to 5 questions"),
});

export const chatGroupCreateSchema = z.object({ name: z.string().trim().min(1).max(LIMITS.chatGroupName), memberIds: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(2).max(LIMITS.chatGroupMembers) });
export const chatGroupRenameSchema = z.object({ name: z.string().trim().min(1).max(LIMITS.chatGroupName) });
/** Change a group chat: any of its name, photo (null removes it), description, and whether members may change these */
export const chatGroupEditSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.chatGroupName).optional(),
  image: z.union([z.string().trim().max(2000).regex(/^https:\/\//, "Upload the picture here."), z.null()]).optional(),
  description: z.string().trim().max(LIMITS.chatGroupDescription).optional(),
  membersCanEdit: z.boolean().optional(),
});
export const chatPinSchema = z.object({ messageId: z.string().regex(/^[a-f0-9]{24}$/), on: z.boolean() });
export const chatGroupMembersSchema = z.object({ memberIds: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(LIMITS.chatGroupMembers) });
export const listPinSchema = z.object({ kind: z.enum(["chat", "community"]), id: z.string().max(40), on: z.boolean() });
export const eventPinSchema = z.object({ on: z.boolean() });
export const postBanSchema = z.object({ seconds: z.number().int().min(0).nullable(), reason: z.string().trim().max(300).default("") });
export const roleSchema = z.object({ role: z.enum(["admin", "member"]) });
export const groupModSchema = z.object({ title: z.string().trim().max(GROUP_TITLE_MAX), powers: z.array(z.enum(GROUP_POWERS)).max(GROUP_POWERS.length) });
export const removeMemberSchema = z.object({ ban: z.boolean().optional() });
export const requestDecisionSchema = z.object({ action: z.enum(["approve", "reject"]) });

export const inviteCreateSchema = z.object({
  expiresInDays: z.number().int().min(1).max(90).optional(),
  maxUses: z.number().int().min(1).max(1000).optional(),
});

export const postCreateSchema = z.object({
  body: text(LIMITS.postBody, 1),
  imageUrl: clearableUrl,
});

export const memberListQuery = pageQuery.extend({
  q: z.preprocess(blankToUndef, z.string().trim().max(60).optional()),
  /** online now, owners and admins only, or joined in the last two weeks (newest first) */
  filter: z.preprocess(blankToUndef, z.enum(["online", "admins", "new", "timedout"]).optional()),
});

/** Join answers: search, and one question's answers only (its id) */
export const joinAnswersQuery = pageQuery.extend({
  q: z.preprocess(blankToUndef, z.string().trim().max(60).optional()),
  question: z.preprocess(blankToUndef, z.string().trim().max(40).optional()),
  /** "1": only how many answered since you last opened the page */
  count: z.preprocess(blankToUndef, z.literal("1").optional()),
});

/* -------------------------------- topics ---------------------------- */

export const topicListQuery = pageQuery.extend({
  sort: z.enum(["active", "hot", "new", "top"]).default("active"),
  board: z.preprocess(blankToUndef, z.string().trim().max(40).optional()),
  q: z.preprocess(blankToUndef, z.string().trim().max(60).optional()),
  /** a community tag's id (lib/postTags), or an older post's typed tag */
  tag: z.preprocess(blankToUndef, z.string().trim().toLowerCase().max(40).optional()),
  /** only the posts you follow (yours are followed for you) */
  following: z.preprocess((v) => v === "true" || v === "1" || v === true, z.boolean()).optional(),
  /** only your own posts (Dec 2026: the board's "Mine") */
  mine: z.preprocess((v) => v === "true" || v === "1" || v === true, z.boolean()).optional(),
});
/** http(s) links, or the bundled sample files under /mock/ */
const mediaUrl = z.string().trim().max(2000).refine((v) => /^https?:\/\//i.test(v) || /^\/mock\/[\w.-]+$/.test(v), "Use a full link (https://…)");
const mediaItem = z.object({ kind: z.enum(["image", "video"]), url: mediaUrl, poster: z.union([mediaUrl, z.null()]).optional(), aspect: z.number().min(0.1).max(10).optional().nullable(), frame: z.number().min(0.5).max(2).optional().nullable() });
/** a community post's media: pictures, or one video on its own */
const mediaList = z
  .array(mediaItem)
  .max(LIMITS.feedMedia, `Up to ${LIMITS.feedMedia} pictures`)
  .refine((m) => m.filter((x) => x.kind === "video").length <= 1, "One video per post")
  .refine((m) => !m.some((x) => x.kind === "video") || m.length === 1, "A video can't be mixed with pictures");

/** pictures or a video, text, or both (lib/feedText: short text is a card, long text needs a title) */
/** a one-off id the app makes for one send (posts, comments) */
const clientKey = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
export const feedPostSchema = z
  .object({
    caption: text(LIMITS.feedCaption).default(""),
    title: text(FEED_TITLE_MAX).default(""),
    textBg: z.enum(TEXT_BACKGROUND_IDS, { error: "Pick one of the card colours." }).optional(),
    /** explicit (only in a community that allows explicit content): blurred until tapped */
    explicit: z.boolean().default(false),
    /** a spoiler: blurred until tapped */
    spoiler: z.boolean().default(false),
    /** others may save it to their phone (like TikTok's "Allow downloads") */
    allowDownload: z.boolean().default(true),
    /** in reels: plain black behind a wider picture or video, not a blurred copy of it */
    plainBackdrop: z.boolean().default(false),
    mediaFit: z.enum(MEDIA_FIT_IDS).default("cover"),
    media: mediaList.default([]),
    /** one of the community's tags (lib/postTags), or none */
    tagId: z.preprocess(blankToUndef, objectId.optional()),
    /** a random id per "New post" box: the same send twice makes one post */
    clientKey: clientKey.optional(),
  })
  // posts are pictures and videos only (Dec 2026: no more words-only posts, on the site or in the app)
  .refine((v) => v.media.length > 0, { path: ["media"], message: "Add a picture or a video." })
  // every post has a title (as on Reddit); an older app that sends none gets its caption's first line as the title
  .transform((v) => {
    if (v.title.trim()) return v;
    const title = (v.caption.split("\n").find((l) => l.trim()) ?? "").trim().slice(0, FEED_TITLE_MAX);
    // short text from an older app (one line): it becomes the title, so it isn't shown twice
    return { ...v, title, caption: v.caption.trim() === title ? "" : v.caption };
  })
  // a photo or video post needs no title (the phone app's photo-and-video posts, Nov 2026); words only still need one
  .refine((v) => v.title.trim().length > 0 || v.media.length > 0, { path: ["title"], message: "Add a title." })
  .refine((v) => v.media.length > 0 || v.caption.length <= TEXT_CARD_MAX || v.title.length > 0, { path: ["title"], message: "Add a title for a longer post." });
/** edit a post: its caption (its author), or whether it's explicit (its author, or the community's owner and admins) */
export const feedCaptionSchema = z.object({ caption: text(LIMITS.feedCaption).optional(), explicit: z.boolean().optional(), spoiler: z.boolean().optional(), mediaFit: z.enum(MEDIA_FIT_IDS).optional(), /** change the post's tag (null: none) */ tagId: objectId.nullable().optional(), /** its poster: others may save it, or not */ allowDownload: z.boolean().optional() }).refine((v) => v.caption !== undefined || v.explicit !== undefined || v.spoiler !== undefined || v.mediaFit !== undefined || v.tagId !== undefined || v.allowDownload !== undefined, "Nothing to change.");
/** edit your own comment's text */
export const feedCommentEditSchema = z.object({ body: text(LIMITS.feedComment), /** take the comment's picture or GIF off (Dec 2026); the words stay */ removeImage: z.boolean().optional() });
export const feedVoteSchema = z.object({ value: z.union([z.literal(1), z.literal(-1), z.literal(0)]) });
export const feedCommentSchema = z
  .object({
    body: text(LIMITS.feedComment),
    /** a random id per comment sent: the same send twice makes one comment */
    clientKey: clientKey.optional(),
    sticker: z.enum(STICKER_IDS).optional(),
    /** a saved picture sticker (checked against our uploads by the service) */
    stickerUrl: z.string().trim().min(1).max(600).optional(),
    /** one picture (our upload) or GIF (GIPHY), checked by the service; not with a sticker */
    image: z.string().trim().min(1).max(600).optional(),
    parentId: z.preprocess(blankToUndef, objectId.optional()),
  })
  .refine((v) => v.body.length > 0 || !!v.sticker || !!v.stickerUrl || !!v.image, { message: "Write a comment, or add a picture or sticker.", path: ["body"] })
  .refine((v) => !v.image || (!v.sticker && !v.stickerUrl), { message: "A comment takes a picture or a sticker, not both.", path: ["image"] });
export const feedReactSchema = z.object({ kind: z.enum(REACTION_IDS) });
/** a page of the home feed, or of a community's posts */
/** `at`: when page 1 was made, so later pages rank the same posts the same way (no repeats, no gaps). */
export const homeFeedQuery = pageQuery.extend({
  at: z.coerce.number().int().positive().optional(),
  /** "popular": most love and comments, over `range` */
  sort: z.enum(["foryou", "popular"]).default("foryou"),
  /** "auto": today, or the last 7 days when today is quiet */
  range: z.enum(["auto", "today", "week"]).default("auto"),
  /** a community's posts: only those with this tag of its own (lib/postTags) */
  tag: z.preprocess(blankToUndef, objectId.optional()),
  /** a community's posts: newest first, or most love and comments */
  order: z.enum(["new", "popular"]).default("new"),
  /** a community's posts: only from this long ago */
  since: z.enum(["any", "today", "week", "month", "year"]).default("any"),
});

export const reelsQuery = homeFeedQuery.extend({ start: z.string().max(40).optional() });

export const boardCreateSchema = z.object({
  name: text(LIMITS.boardName, 1).pipe(z.string().min(1, "Give the board a name")).transform((v) => v.toLowerCase()),
  description: text(LIMITS.boardDescription).default(""),
  postPolicy: z.enum(["members", "admins"]).default("members"),
});
export const boardUpdateSchema = z.object({
  name: text(LIMITS.boardName, 1).transform((v) => v.toLowerCase()).optional(),
  description: text(LIMITS.boardDescription).optional(),
  rules: text(LIMITS.boardRules).optional(),
  postPolicy: z.enum(["members", "admins"]).optional(),
  /** move it among the community's boards */
  move: z.enum(["top", "up", "down", "bottom"]).optional(),
});

/** a board post's media: up to a few pictures, or one video on its own (the same rule as community posts) */
const postImage = z
  .array(z.object({ kind: z.enum(["image", "video"]), url: mediaUrl, poster: z.union([mediaUrl, z.null()]).optional() }))
  .max(LIMITS.topicMedia, `Up to ${LIMITS.topicMedia} pictures`)
  .refine((m) => m.filter((x) => x.kind === "video").length <= 1, "One video per post")
  .refine((m) => !m.some((x) => x.kind === "video") || m.length === 1, "A video can't be mixed with pictures");
const postTags = z.array(z.string().trim().max(LIMITS.topicTag, `Tags can be up to ${LIMITS.topicTag} characters`)).max(LIMITS.topicTags, `Up to ${LIMITS.topicTags} tags`);
export const topicCreateSchema = z.object({
  /** which board (its slug); the first board when left out */
  board: z.string().trim().max(40).optional(),
  title: text(LIMITS.topicTitle, 3),
  body: text(LIMITS.topicBody).default(""),
  media: postImage.optional(),
  tags: postTags.optional(),
  /** one of the community's tags (lib/postTags) */
  tagId: z.preprocess(blankToUndef, objectId.optional()),
  /** a random id per "New post" form: the same send twice makes one */
  clientKey: clientKey.optional(),
}).refine((v) => v.body.length > 0 || (v.media?.length ?? 0) > 0, { path: ["body"], message: "Write something, or add a picture or video" });
export const topicUpdateSchema = z.object({
  title: text(LIMITS.topicTitle, 3).optional(),
  body: text(LIMITS.topicBody).optional(),
  media: postImage.optional(),
  tags: postTags.optional(),
  /** change its community tag (null: none) */
  tagId: objectId.nullable().optional(),
  /** owners/admins only */
  pinned: z.boolean().optional(),
  locked: z.boolean().optional(),
});
export const commentCreateSchema = z.object({
  body: text(LIMITS.topicComment, 1),
  parentId: z.preprocess(blankToUndef, objectId.optional()),
  /** a random id per reply: the same send twice makes one */
  clientKey: clientKey.optional(),
});
export const commentUpdateSchema = z.object({ body: text(LIMITS.topicComment, 1) });

/* -------------------------------- events ---------------------------- */

const eventFields = {
  title: text(LIMITS.eventTitle, 3),
  description: text(LIMITS.eventDescription).default(""),
  interest: interestId,
  ...placeRequired,
  neighborhood: optText(60).default(""),
  venue: text(LIMITS.venue, 2),
  startsAt: isoDate,
  endsAt: isoDate.optional().nullable(),
  // null (or left out): not known yet; 0: free
  priceNaira: z.number().int().min(0).max(100_000_000).nullable().default(null),
  /** ISO 4217 code; defaults to the country's currency */
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  online: z.boolean().default(false),
  /** the zone the times were typed in (IANA); the server keeps it only if it fits the place */
  timeZone: z.string().trim().max(64).optional(),
  ticketUrl: clearableUrl,
  ticketLabel: z.string().trim().max(LIMITS.ticketLabel, `Keep it to ${LIMITS.ticketLabel} characters`).optional(),
  onlineUrl: clearableUrl,
  /** streamed live on Klique (online, in a community): its host goes live from the event */
  streamed: z.boolean().default(false),
  /** false: no start time, just the day (its start is sent as 9am in its time zone) */
  timeSet: z.boolean().optional(),
  capacity: z.number().int().min(1).max(100_000).optional().nullable(),
  coverImage: clearableUrl,
};


export const eventCreateSchema = z.object({
  ...eventFields,
  interest: interestId.optional(),
  /** host this event inside a community / subcommunity */
  communitySlug: z.string().trim().max(80).optional(),
  subSlug: z.string().trim().max(80).optional(),
});

export const eventUpdateSchema = z.object({
  title: eventFields.title.optional(),
  description: optText(LIMITS.eventDescription),
  interest: interestId.optional(),
  ...placeOptional,
  neighborhood: optText(60),
  venue: eventFields.venue.optional(),
  startsAt: isoDate.optional(),
  endsAt: isoDate.optional().nullable(),
  priceNaira: z.number().int().min(0).max(100_000_000).nullable().optional(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  online: z.boolean().optional(),
  /** the zone the times were typed in (IANA); the server keeps it only if it fits the place */
  timeZone: z.string().trim().max(64).optional(),
  ticketUrl: clearableUrl,
  ticketLabel: z.string().trim().max(LIMITS.ticketLabel, `Keep it to ${LIMITS.ticketLabel} characters`).optional(),
  onlineUrl: clearableUrl,
  streamed: z.boolean().optional(),
  timeSet: z.boolean().optional(),
  capacity: z.number().int().min(1).max(100_000).optional().nullable(),
  coverImage: clearableUrl,
  cancelled: z.boolean().optional(),
});

export const eventListQuery = pageQuery.extend({
  where: whereParam,
  interest: z.preprocess(blankToUndef, interestId.optional()),
  price: z.enum(["any", "free", "paid"]).default("any"),
  /** "stream": streamed live on Klique */
  format: z.enum(["any", "in-person", "online", "stream"]).default("any"),
  /** one calendar day, YYYY-MM-DD (Lagos time) */
  day: z.preprocess(blankToUndef, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  date: z.enum(DATE_FILTERS.map((d) => d.id) as [string, ...string[]]).default("any"),
  q: z.preprocess(blankToUndef, z.string().trim().max(60).optional()),
  community: z.preprocess(blankToUndef, z.string().trim().max(80).optional()),
  sub: z.preprocess(blankToUndef, z.string().trim().max(80).optional()),
  /** submitted: your own events waiting for approval, or turned down (only you see them) */
  scope: z.enum(["all", "going", "saved", "hosted", "mine", "submitted"]).default("all"),
  past: z.preprocess((v) => v === "true" || v === true, z.boolean()).default(false),
  sort: z.enum(["soonest", "popular", "new"]).default("soonest"),
});

/** The events page's side panel: counts per place and per day for whatever is being looked at. */
export const eventOverviewQuery = z.object({ where: whereParam, interest: z.preprocess(blankToUndef, interestId.optional()) });

export const rsvpSchema = z.object({ status: z.enum(["going", "interested"]).default("going") });

/* ------------------------------ discovery --------------------------- */

export const discoverQuery = z.object({ where: whereParam });
export const searchQuery = z.object({
  q: z.string().trim().min(1, "Type something to search").max(60),
  where: whereParam,
  /** one kind of result, and more of it */
  type: z.enum(["all", "communities", "events", "people", "posts", "tags"]).default("all"),
  interest: z.preprocess(blankToUndef, interestId.optional()),
  /** events only */
  when: z.enum(DATE_FILTERS.map((d) => d.id) as [string, ...string[]]).default("any"),
  price: z.enum(["any", "free", "paid"]).default("any"),
  format: z.enum(["any", "in-person", "online"]).default("any"),
  past: z.preprocess((v) => v === "1" || v === "true" || v === true, z.boolean()).default(false),
  /** communities only */
  verified: z.preprocess((v) => v === "1" || v === "true" || v === true, z.boolean()).default(false),
  /** best match first, the newest, or the most people */
  sort: z.enum(["best", "new", "popular"]).default("best"),
});

/* ------------------------------ messaging --------------------------- */

export const startConversationSchema = z.object({
  handle: handle,
  message: z.string().trim().min(1).max(LIMITS.messageBody).optional(),
});
const stickerUrl = z.string().trim().min(1).max(600);
/** a poll posted in a chat: a question, 2 to 10 answers (each with an emoji if you like), and how long it runs */
export const POLL_HOURS = [1, 4, 8, 24, 72, 168] as const;
export const pollInput = z.object({
  question: text(300, 1),
  answers: z.array(z.object({ text: text(55, 1), emoji: z.preprocess(blankToUndef, z.string().trim().max(16).optional()) })).min(2, "Add at least two answers").max(10, "Up to ten answers"),
  multiple: z.boolean().default(false),
  anonymous: z.boolean().default(false),
  hours: z.number().int().refine((h) => (POLL_HOURS as readonly number[]).includes(h), "Pick how long it runs").default(24),
});
const chatPayload = z
  .object({
    body: z.string().trim().max(2000).default(""),
    sticker: z.enum(STICKER_IDS).optional(),
    /** a saved picture sticker (checked against our uploads by the service) */
    stickerUrl: stickerUrl.optional(),
    images: z.array(mediaUrl).max(CHAT_IMAGES_MAX, `Up to ${CHAT_IMAGES_MAX} pictures per message`).default([]),
    replyToId: objectId.optional(),
    poll: pollInput.optional(),
    /** the app's id for this message, so a resend on a slow connection isn't saved twice */
    clientKey: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
    /** a buyer's message about one of the shop's products (Dec 2026: Buy fills the box and attaches it; sent by them) */
    shopItemId: objectId.optional(),
  })
  .refine((v) => v.body.length > 0 || !!v.sticker || !!v.stickerUrl || v.images.length > 0 || !!v.poll, { message: "Write a message, add a picture or pick a sticker.", path: ["body"] });
export const sendMessageSchema = chatPayload;
export const pollVoteSchema = z.object({ answerIds: z.array(z.string().max(12)).max(10) });
export const editMessageSchema = z.object({ body: z.string().trim().min(1, "A message can't be empty.").max(2000) });
export const messageListQuery = z.object({
  before: z.preprocess(blankToUndef, objectId.optional()),
  /** the app loading a chat ahead of time: doesn't count as reading it */
  peek: z.preprocess((v) => v === "1" || v === "true" || v === true, z.boolean()).default(false),
});

/* -------------------------------- safety ---------------------------- */

export const reportSchema = z.object({
  targetType: z.enum(["user", "post", "event", "community", "subcommunity", "message", "channelMessage", "ad", "feedPost", "klique", "live", "shopItem", "shopReview", "topic", "feedComment", "crewMessage"]),
  targetId: objectId,
  reason: z.enum(REPORT_REASONS.map((r) => r.id) as [string, ...string[]]),
  details: optText(LIMITS.reportDetails),
});

/* -------------------------------- channels -------------------------- */

const channelName = z
  .string()
  .trim()
  .min(2, "Use at least 2 characters")
  .max(40, "Use at most 40 characters")
  .refine((v) => /[a-z0-9]/i.test(v), "Use letters or numbers")
  // room names are small letters (Dec 2026), like Discord
  .transform((v) => v.toLowerCase());

export const channelCreateSchema = z.object({
  name: channelName,
  topic: optText(200),
  type: z.enum(["text", "announcement", "voice"]).default("text"),
  visibility: z.enum(["all", "managers", "staff", "roles", "invite"]).default("all"),
  /** visibility "roles": the roles that see it */
  viewRoles: z.array(objectId).max(50).optional(),
  /** who writes here (unset: the room's usual rule) */
  postPolicy: z.enum(["all", "managers", "staff", "roles"]).optional(),
  postRoles: z.array(objectId).max(50).optional(),
  pingPolicy: z.enum(["all", "managers", "staff", "roles"]).optional(),
  pingRoles: z.array(objectId).max(50).optional(),
  categoryId: objectId.nullable().optional(),
  /** guest list for a private ("invite") channel; must all be members of the space */
  memberIds: z.array(objectId).max(100).optional(),
});

/** a role's allow / deny on a channel or category (custom roles) */
export const roleOverridesSchema = z.array(z.object({ roleId: z.string().regex(/^[a-f0-9]{24}$/i), view: z.enum(["allow", "deny"]).nullable(), post: z.enum(["allow", "deny"]).nullable(), ping: z.enum(["allow"]).nullable().optional() })).max(50);

export const channelUpdateSchema = z.object({
  overrides: roleOverridesSchema.optional(),
  name: channelName.optional(),
  topic: optText(200),
  type: z.enum(["text", "announcement", "voice"]).optional(),
  visibility: z.enum(["all", "managers", "staff", "roles", "invite"]).optional(),
  viewRoles: z.array(objectId).max(50).optional(),
  postPolicy: z.enum(["all", "managers", "staff", "roles"]).optional(),
  postRoles: z.array(objectId).max(50).optional(),
  /** who may ping everyone here (unset: the community's rule) */
  pingPolicy: z.enum(["all", "managers", "staff", "roles"]).optional(),
  pingRoles: z.array(objectId).max(50).optional(),
  categoryId: objectId.nullable().optional(),
  /** move it among the channels of its category (after moving it to another one, if categoryId is sent too) */
  move: z.enum(["top", "up", "down", "bottom"]).optional(),
  /** slow mode in seconds, one of SLOW_MODE_STEPS (0 = off) */
  slowModeSec: z
    .number()
    .int()
    .refine((n) => (SLOW_MODE_STEPS as readonly number[]).includes(n), "Pick one of the slow mode options.")
    .optional(),
  /** voice notes in this room (Dec 2026, off by default) */
  voiceNotes: z.boolean().optional(),
});

export const channelMemberSchema = z.object({ userId: objectId });

export const memberSearchQuery = z.object({ q: z.preprocess(blankToUndef, z.string().trim().max(30).optional()) });

export const unfurlQuery = z.object({ url: z.string().trim().max(2000) });

export const categorySchema = z.object({ name: text(40, 2) });
export const categoryUpdateSchema = z.object({ name: text(40, 2).optional(), overrides: roleOverridesSchema.optional(), move: z.enum(["top", "up", "down", "bottom"]).optional() });

export const chatBodySchema = chatPayload;
export const pinSchema = z.object({ pinned: z.boolean() });
/** several messages at once (chat's Select mode): up to 100 */
export const bulkDeleteSchema = z.object({ ids: z.array(objectId).min(1).max(100) });
export const reactSchema = z.object({ kind: z.enum(REACTION_IDS) });
export const reactionIdsQuery = z.object({ ids: z.string().max(2000).transform((v) => v.split(",").map((x) => x.trim()).filter((x) => /^[a-f0-9]{24}$/i.test(x)).slice(0, 80)) });

export const chatListQuery = z.object({
  before: z.preprocess(blankToUndef, objectId.optional()),
  after: z.preprocess(blankToUndef, objectId.optional()),
});

export const friendRequestSchema = z.object({ handle: handle });
export const friendRespondSchema = z.object({ action: z.enum(["accept", "decline"]) });

/* -------------------------------- uploads --------------------------- */

export const uploadSignSchema = z.object({
  kind: z.enum(["avatar", "photo", "video", "effect", "emoji", "file", "voice"]),
  files: z
    .array(z.object({ variant: z.enum(["main", "sm", "poster"]), type: z.string().max(100), size: z.number().int().min(1).max(5 * 1024 * 1024 * 1024) }))
    .min(1)
    .max(3),
  /** a video for a chat (Dec 2026): its length and size are held to the sender's plan (Admin → Plans) */
  // "ad": a video ad, held to lib/ads AD_VIDEO_* (3 to 60 seconds, 100 MB)
  purpose: z.enum(["chat", "ad"]).optional(),
  seconds: z.number().min(0).max(24 * 3600).optional(),
});

/* ------------------------------- admin ------------------------------ */

export const adminReportsQuery = pageQuery.extend({
  status: z.enum(["open", "reviewing", "actioned", "dismissed"]).default("open"),
});

export const adminReportActionSchema = z.object({
  action: z.enum(["dismiss", "reviewing", "remove", "suspend", "remove-and-suspend", "refund", "takedown"]),
  note: z.string().trim().max(300).default(""),
});

export const adminUsersQuery = pageQuery.extend({
  q: z.string().trim().max(100).default(""),
  filter: z.enum(["all", "new", "admins", "suspended", "unverified"]).default("all"),
});

export const adminEventsQuery = pageQuery.extend({
  q: z.string().trim().max(100).default(""),
  filter: z.enum(["upcoming", "past", "cancelled", "imported"]).default("upcoming"),
});

export const adminCommunitiesQuery = pageQuery.extend({
  q: z.string().trim().max(100).default(""),
  sort: z.enum(["members", "new"]).default("members"),
  /** only the 18+ ones */
  adult: z.enum(["1", "0"]).optional(),
  /** only those waiting to be verified */
  verification: z.literal("1").optional(),
});
/** Admin: take a community's 18+ or explicit flag off */
export const adminCommunityFlagsSchema = z.object({ adult: z.literal(false).optional(), explicit: z.literal(false).optional(), verified: z.boolean().optional(), rejectVerification: z.literal(true).optional(), note: z.string().trim().max(300).optional() });

export const adminAuditQuery = pageQuery.extend({
  q: z.string().trim().max(100).default(""),
  action: z.string().trim().max(40).regex(/^[a-z.]*$/).default(""),
});

export const adminNoteSchema = z.object({ note: z.string().trim().max(300).default("") });

export const adminEventUpdateSchema = z.object({ cancelled: z.boolean(), note: z.string().trim().max(300).default("") });

export const adminUserUpdateSchema = z
  .object({
    suspended: z.boolean().optional(),
    /** correcting someone's gender: only Klique can, after it's set */
    gender: z.enum(["woman", "man", "unspecified"]).optional(),
    /** sign them out on every device */
    signOut: z.literal(true).optional(),
    reason: z.string().trim().max(300).default(""),
  })
  .refine((v) => v.suspended !== undefined || v.signOut || v.gender !== undefined, "Nothing to change");

export const adminDraftsQuery = z.object({ status: z.enum(["pending", "approved", "rejected"]).default("pending") });

export const adminImportSchema = z.object({ url: z.string().trim().min(1, "Paste a link").max(1000) });
/** a flyer to read (already uploaded), with the post's link and caption if there are */
export const adminFlyerSchema = z.object({ imageUrl: z.string().trim().url().max(1000), link: z.string().trim().max(1000).optional(), note: z.string().max(4000).optional() });

/** Settings → Show explicit content: on needs the agreement (users.service setExplicit) */
export const explicitSettingSchema = z.object({ on: z.boolean(), agree: z.boolean().optional() });

/* ------------------------------ event finder ------------------------------ */

const finderPlace = {
  country: z.string().trim().toUpperCase().max(2).default(""),
  region: z.string().trim().toLowerCase().max(40).default(""),
  city: z.string().trim().max(60).default(""),
  interests: z.array(z.string().trim().max(40)).max(30).default([]),
  includeSources: z.boolean().default(true),
};

export const finderSearchSchema = z.object({
  ...finderPlace,
  from: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Pick a start date"),
  to: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Pick an end date"),
  urls: z.array(z.string().trim().max(1000)).max(20).default([]),
});

export const savedSearchSchema = z.object({
  ...finderPlace,
  country: z.string().trim().toUpperCase().length(2, "Pick a country"),
  name: z.string().trim().max(80).default(""),
  days: z.number().int().min(1).max(180).default(30),
});

export const savedSearchPatchSchema = z.object({ daily: z.boolean().optional(), name: z.string().trim().max(80).optional(), days: z.number().int().min(1).max(180).optional() });

/** where approved drafts go: Klique (no slug) or a community / group */
const draftTarget = { communitySlug: z.string().trim().max(80).optional(), subSlug: z.string().trim().max(80).optional() };

export const draftBulkSchema = z.object({
  ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1, "Pick some events").max(100),
  action: z.enum(["approve", "reject"]),
  ...draftTarget,
});

const draftDate = z.union([z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date and time"), z.null()]).optional();

export const adminDraftPatchSchema = z.object({
  title: z.string().max(200).optional(),
  description: z.string().max(4000).optional(),
  interest: interestId.optional(),
  organizerName: z.string().max(120).optional(),
  country: z.string().trim().max(2).optional(),
  region: z.string().trim().toLowerCase().max(40).optional(),
  city: z.string().trim().max(60).optional(),
  venue: z.string().max(200).optional(),
  online: z.boolean().optional(),
  startsAt: draftDate,
  endsAt: draftDate,
  price: z.number().min(0).max(100_000_000).nullable().optional(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  coverImage: z.union([httpUrl, z.literal(""), z.null()]).optional(),
  ...draftTarget,
});

export const adminSourceSchema = z.object({
  url: z.string().trim().min(1, "Paste a link").max(1000),
  name: z.string().trim().max(120).default(""),
});

/* --------------------------------- ads ------------------------------ */

const adSlot = z.enum(["home-feed", "home-rail", "events-list", "event-page", "search", "communities", "for-you", "community-page"]);

export const adServeQuery = z.object({
  slot: adSlot,
  where: z.preprocess(blankToUndef, z.string().max(80).optional()),
  interest: z.preprocess(blankToUndef, interestId.optional()),
  q: z.string().max(100).optional(),
  exclude: z.preprocess(blankToUndef, objectId.optional()),
  // up to 6: the reels feed takes turns between several
  count: z.coerce.number().int().min(1).max(6).default(1),
  // ads this person was just shown here (comma-separated ids): others go first, so each gets its turn
  seen: z.preprocess(blankToUndef, z.string().max(400).optional()),
});

export const adInputSchema = z.object({
  name: z.string().trim().min(1, "Give the ad a name").max(120),
  kind: z.enum(["event", "brand", "community"]),
  eventId: z.union([objectId, z.null()]).optional(),
  communityId: z.union([objectId, z.null()]).optional(),
  advertiser: z.string().max(80).optional(),
  title: z.string().max(120).optional(),
  body: z.string().max(200).optional(),
  imageUrl: z.union([httpUrl, z.literal(""), z.null()]).optional(),
  ctaLabel: z.string().max(24).optional(),
  url: z.string().max(1000).optional(),
  slots: z.array(adSlot).min(1, "Pick at least one spot on the site for this ad").max(5),
  places: z.array(z.string().max(80)).max(20).default([]),
  interests: z.array(interestId).max(20).default([]),
  keywords: z.array(z.string().max(40)).max(20).default([]),
  startsAt: z.union([z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date"), z.null()]).optional(),
  endsAt: z.union([z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date"), z.null()]).optional(),
  weight: z.number().int().min(1).max(10).default(5),
  status: z.enum(["active", "paused"]).optional(),
});

export const adStatusSchema = z.object({ status: z.enum(["active", "paused"]) });

/** ?slugs=a,b,c for the batched community sidebars */
export const sidebarsQuery = z.object({
  slugs: z
    .string()
    .trim()
    .max(2000)
    .transform((v) => v.split(",").map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z0-9-]{1,80}$/.test(x)))
    .pipe(z.array(z.string()).min(1, "Pass at least one community").max(20)),
});

/* ------------------------------ kliques ----------------------------- */

const crewFields = {
  title: text(120, 8),
  /** no longer asked (Dec 2026, Jonah): a klique takes its community's (or its event's); an older app may still send one */
  interest: interestId.optional(),
  coverImage: mediaUrl,
  area: text(40, 2),
  meetupPoint: text(120, 2),
  meetupAt: isoDate,
  /** the zone the times were typed in (IANA); the server keeps it only if it fits the place */
  timeZone: z.string().trim().max(64).optional(),
  note: text(300).default(""),
  joinMode: z.enum(["open", "approval"]).default("approval"),
  maxMembers: z.number().int().min(2, "Leave at least 1 spot for someone else").max(100, "A klique can have up to 99 spots").default(10),
  womenOnly: z.boolean().default(false),
  /** who can join; mixed: so many spots for women, so many for men, the rest for anyone */
  audience: z.enum(["everyone", "women", "men", "mixed"]).default("everyone"),
  womenSpots: z.number().int().min(0).max(99).default(0),
  menSpots: z.number().int().min(0).max(99).default(0),
};

/** an event's klique (the event is in the address) */
/** for an event: what it's about comes from the event's community, whatever is sent */
export const crewCreateSchema = z.object({ ...crewFields, interest: interestId.optional() });
/** which community it's for, by slug; null is all communities, which also needs a place (it has no community to take one from) */
/** where a klique is (lib/places reach): what's set says how wide (a city, a state, a country, a continent, or none: everywhere) */
const kliquePlace = {
  country: z.string().trim().toUpperCase().max(2).optional(),
  region: z.string().trim().max(60).optional(),
  city: z.string().trim().max(60).optional(),
  continent: z.string().trim().max(30).optional(),
};
export const kliqueCreateSchema = z.object({ ...crewFields, community: z.string().trim().min(1).max(80).nullable(), ...kliquePlace });

/* ------------------------------- plans ------------------------------ */

const perPlan = (min: number, max: number) => z.object({ free: z.number().int().min(min).max(max), lite: z.number().int().min(min).max(max), pro: z.number().int().min(min).max(max) }).partial();
/** Admin → Plans: prices (naira a month) and limits; `join.pro: null` (or any null) is "no limit" */
export const planConfigSchema = z.object({
  prices: z.object({ lite: z.number().int().min(100).max(1_000_000), pro: z.number().int().min(100).max(1_000_000) }).partial().optional(),
  create: perPlan(0, 1000).optional(),
  join: z.object({ free: z.number().int().min(0).max(1000).nullable(), lite: z.number().int().min(0).max(1000).nullable(), pro: z.number().int().min(0).max(1000).nullable() }).partial().optional(),
  mediaSlots: perPlan(0, 24).optional(),
  communitiesCreate: perPlan(0, 10_000).optional(),
  communitiesJoin: perPlan(0, 10_000).optional(),
  webhooks: perPlan(0, 50).optional(),
  emojiSlots: perPlan(0, 500).optional(),
  chatVideoMinutes: perPlan(0, 600).optional(),
  chatVideoMB: perPlan(0, 5000).optional(),
  chatFileMB: perPlan(0, 5000).optional(),
  voiceMinutes: perPlan(1, 60).optional(),
});
/** your profile photos and videos, in order (the plan decides how many: profile-media.service) */
export const profileEventsQuery = z.object({ kind: z.enum(["going", "hosting"]) });
export const profileMediaSchema = z.object({ items: z.array(z.object({ kind: z.enum(["image", "video"]), url: mediaUrl, poster: z.union([mediaUrl, z.null()]).default(null) })).max(24, "Up to 24") });
/** which payment company a website checkout goes through (one of those switched on in Admin; left out: the first) */
export const payProviderField = z.enum(["paystack", "flutterwave", "opay"]).optional();
export const payWithSchema = z.object({ provider: payProviderField });
export const planCheckoutSchema = z.object({ plan: z.enum(["lite", "pro"]), provider: payProviderField });
export const planVerifySchema = z.object({ reference: z.string().trim().regex(/^ksb_[a-f0-9]{18}$/) });
/** Admin: give someone days of a plan */
export const planGrantSchema = z.object({ who: z.string().trim().min(1).max(60), plan: z.enum(["lite", "pro"]), days: z.number().int().min(1).max(366) });

/** /kliques and "Kliques for you": `when` is today, this weekend or the next 7 days */
export const homeStyleSchema = z.object({ style: z.enum(["casual", "communities"]), platform: z.enum(["phone", "site", "desktop"]) });

export const kliqueListQuery = z.object({
  interest: z.preprocess(blankToUndef, interestId.optional()),
  when: z.preprocess(blankToUndef, z.enum(["today", "weekend", "week"]).optional()),
  q: z.preprocess(blankToUndef, z.string().trim().max(40).optional()),
  /** one community's kliques (its own and its events'), by slug */
  community: z.preprocess(blankToUndef, z.string().trim().max(80).optional()),
  /** only kliques in communities you're in */
  mine: z.preprocess((v) => v === "1" || v === "true" || v === true, z.boolean()).default(false),
  /** hide kliques with no spots left */
  open: z.preprocess((v) => v === "1" || v === "true" || v === true, z.boolean()).default(false),
  /** a place (lib/places scope: "city:NG:lagos", "country:GH", "world"…); default: your country */
  where: whereParam,
  page: z.coerce.number().int().min(1).max(50).default(1),
  limit: z.coerce.number().int().min(1).max(30).default(12),
});

export const crewUpdateSchema = z
  .object({
    title: crewFields.title.optional(),
    interest: interestId.optional(),
    coverImage: mediaUrl.optional(),
    womenOnly: z.boolean().optional(),
    audience: z.enum(["everyone", "women", "men", "mixed"]).optional(),
    womenSpots: z.number().int().min(0).max(99).optional(),
    menSpots: z.number().int().min(0).max(99).optional(),
    area: crewFields.area.optional(),
    meetupPoint: crewFields.meetupPoint.optional(),
    meetupAt: isoDate.optional(),
    timeZone: z.string().trim().max(64).optional(),
    note: text(300).optional(),
    joinMode: z.enum(["open", "approval"]).optional(),
    maxMembers: z.number().int().min(2).max(100).optional(),
    /** not an event's klique: move it to another community you're in (by slug), or null for All communities (Lite and Pro) */
    community: z.string().trim().min(1).max(80).nullable().optional(),
    /** not an event's klique: where it is (all four together; what's set says how wide) */
    place: z.object(kliquePlace).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

export const crewJoinSchema = z.object({ message: text(200).default("") });
export const crewDecisionSchema = z.object({ accept: z.boolean() });
export const crewMessageSchema = z
  .object({
    body: text(1000).default(""),
    sticker: z.enum(STICKER_IDS).optional(),
    stickerUrl: stickerUrl.optional(),
    images: z.array(mediaUrl).max(CHAT_IMAGES_MAX, `Up to ${CHAT_IMAGES_MAX} pictures per message`).default([]),
    replyToId: z.string().regex(/^[a-f0-9]{24}$/).nullish(),
    poll: pollInput.optional(),
    /** the app's id for this message, so a resend on a slow connection isn't saved twice (as in DMs and chat rooms) */
    clientKey: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
  })
  .refine((v) => v.body.length > 0 || !!v.sticker || !!v.stickerUrl || v.images.length > 0 || !!v.poll, { message: "Write a message, add a picture or pick a sticker.", path: ["body"] });
export const crewEditSchema = z.object({ body: text(1000, 1) });

/* ----------------------------- stickers ----------------------------- */

export const saveStickerSchema = z.object({ url: stickerUrl });
export const reorderStickersSchema = z.object({ ids: z.array(objectId).max(200) });
/** an event's crews: `q` searches where they're coming from; `limit` grows with "Load more" */
export const eventCrewsQuery = z.object({
  q: z.preprocess(blankToUndef, z.string().trim().max(40).optional()),
  limit: z.coerce.number().int().min(1).max(200).default(10),
});

export const crewMessagesQuery = z.object({ after: z.string().regex(/^[a-f0-9]{24}$/).optional(), before: z.string().regex(/^[a-f0-9]{24}$/).optional() });

/* --------------------------- notifications -------------------------- */

export const notificationsQuery = z.object({
  before: z.string().datetime().optional(),
  category: z.enum(NOTIFY_CATEGORY_IDS as [string, ...string[]]).optional(),
  unread: z.preprocess((v) => v === "1" || v === "true", z.boolean()).optional(),
});
export const notificationsReadSchema = z
  .object({ ids: z.array(objectId).max(100).optional(), all: z.literal(true).optional() })
  .refine((v) => v.all || (v.ids && v.ids.length > 0), "Nothing to mark");
const channelPref = z.object({ inApp: z.boolean().optional(), push: z.boolean().optional() });
export const notifyPrefsSchema = z.partialRecord(z.enum(NOTIFY_CATEGORY_IDS as [string, ...string[]]), channelPref);

/* ------------------------------- ad requests ------------------------------ */

export const adCampaignSchema = z.object({
  kind: z.enum(["event", "community", "brand"]),
  eventId: z.string().trim().max(40).optional(),
  communitySlug: z.string().trim().max(80).optional(),
  advertiser: z.string().trim().max(80).optional(),
  title: z.string().trim().max(120).optional(),
  body: z.string().trim().max(200).optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  /** your own ad: a video (imageUrl is then its first frame) */
  videoUrl: z.string().trim().max(1000).nullable().optional(),
  ctaLabel: z.string().trim().max(24).optional(),
  url: z.string().trim().max(1000).optional(),
  placements: z.array(z.string()).min(1, "Pick at least one placement").max(10),
  /** who it's for, as well as where: people into these. Empty: an event's ad takes the event's own interest */
  interests: z.array(interestId).max(MAX_AD_INTERESTS, `Pick up to ${MAX_AD_INTERESTS} interests.`).optional(),
  /** "Anyone": everyone in the place (Dec 2026), interests ignored */
  anyone: z.boolean().optional(),
  reach: z.enum(["city", "region", "country", "world"]),
  place: z.string().trim().max(120).nullable().optional(),
  days: z.number().int().min(1).max(365),
  startOn: isoDate.nullable().optional().transform((d) => (d ? d.toISOString() : null)),
});

const naira = z.number().int().min(0).max(100_000_000);
export const adPricingSchema = z.object({
  perDay: z.partialRecord(z.enum(["home-feed", "home-rail", "events-list", "event-page", "search"]), naira).optional(),
  reach: z.partialRecord(z.enum(["city", "region", "country", "world"]), z.number().min(0.1).max(100)).optional(),
  minDays: z.number().int().min(1).max(365).optional(),
  maxDays: z.number().int().min(1).max(365).optional(),
  interestExtra: z.number().min(0).max(5).optional(),
});

export const adReviewSchema = z.object({ action: z.enum(["approve", "changes", "reject", "mark-paid", "refunded"]), note: z.string().trim().max(500).default("") });
/** `cursor`: the last one shown's time, for the next page (Dec 2026: no admin list loads whole) */
export const adCampaignListQuery = z.object({ status: z.enum(["review", "approved", "running", "all"]).default("review"), cursor: z.string().datetime().optional() });
export const adVerifySchema = z.object({ reference: z.string().trim().min(6).max(80) });
/** a purchase made in the phone app, to check with the store */
/** a Lite or Pro subscription the phone app bought or restored: which one (the store is asked what it is) */
export const storeSubscriptionSchema = z.discriminatedUnion("platform", [
  z.object({ platform: z.literal("apple"), transactionId: z.string().trim().min(1).max(100) }),
  z.object({ platform: z.literal("google"), purchaseToken: z.string().trim().min(1).max(4000) }),
]);
export const adStoreVerifySchema = z.discriminatedUnion("platform", [
  z.object({ platform: z.literal("apple"), transactionId: z.string().trim().min(1).max(64) }),
  z.object({ platform: z.literal("google"), productId: z.string().trim().min(1).max(64), purchaseToken: z.string().trim().min(1).max(2000) }),
]);

/* ------------------------------ Hype (bought) ------------------------------ */

const hypeN = z.number().int().min(0).max(1_000_000);
/** a design you can unlock with Hype (lib/wallet StyleKey) */
const STYLE_KEY_RX = /^(frame|name|theme|effect|anim):[a-z0-9-]+$/;
export const walletConfigSchema = z.object({
  packs: z
    .array(z.object({ id: z.string().trim().regex(/^[a-z0-9-]{1,24}$/), hype: z.number().int().min(1).max(1_000_000), price: z.number().int().min(100).max(10_000_000) }))
    .min(1)
    .max(8)
    .optional(),
  unlockDays: z.number().int().min(1).max(365).optional(),
  defaultPrice: z.object({ frame: hypeN, name: hypeN, theme: hypeN, effect: hypeN, anim: hypeN }).partial().optional(),
  prices: z.record(z.string().regex(STYLE_KEY_RX), hypeN).optional(),
});
export const styleUnlockSchema = z.object({ key: z.string().regex(STYLE_KEY_RX), autoRenew: z.boolean().optional() });
export const autoRenewSchema = z.object({ key: z.string().regex(STYLE_KEY_RX), autoRenew: z.boolean() });
export const buyHypeSchema = z.object({ packId: z.string().trim().min(1).max(24) });
export const hypeHistoryQuery = z.object({ before: z.string().datetime().optional() });
/** Admin → Points → People: give (+) or take (−) Hype or points. */
export const adminAdjustSchema = z.object({ who: z.string().trim().min(1).max(40), currency: z.enum(["hype", "points"]).default("hype"), amount: z.number().int().min(-1_000_000).max(1_000_000), note: z.string().trim().max(200).default("") });
export const adminWalletUserQuery = z.object({ who: z.string().trim().min(1).max(40) });

/* ------------------------------ points (earned) ------------------------------ */

const pointAction = z.enum(["attend", "hostAttendee", "crew", "postUpvote", "boardUpvote", "reaction"]);
export const pointsEarningSchema = z.object({
  actions: z.partialRecord(pointAction, z.number().int().min(0).max(10_000)).optional(),
  caps: z.partialRecord(pointAction, z.number().int().min(0).max(1_000_000)).optional(),
  hostMinAttendees: z.number().int().min(0).max(1000).optional(),
  streamAttendMinutes: z.number().int().min(1).max(600).optional(),
});
/** Admin → Profile effects: an uploaded Lottie JSON, the frame it waits on, a name and a Hype price (null: the default). */
export const profileEffectSchema = z.object({
  name: z.string().trim().min(1, "Give it a name").max(40),
  fileUrl: z.string().trim().url().max(1000).refine((u) => /\.(json|lottie)($|[?#])/i.test(u), "Upload a Lottie: a .lottie or .json file."),
  /** where it waits when it isn't playing (picker tiles, animations off, data saver), 0 to 1 */
  posterFrame: z.number().min(0).max(1).optional(),
  price: z.number().int().min(0).max(1_000_000).nullable().optional(),
  active: z.boolean().optional(),
});

/* ------------------------------ money ------------------------------ */

export const moneyConfigSchema = z.object({
  donationFeePercent: z.number().min(0).max(50).optional(),
  minPayout: z.number().int().min(100).max(10_000_000).optional(),
  causeFeePercent: z.number().min(0).max(90).optional(),
  causeNairaPerHype: z.number().min(0.01).max(10_000).optional(),
  causeMinMembers: z.number().int().min(0).max(1_000_000).optional(),
  causeMinDays: z.number().int().min(0).max(3650).optional(),
});
/** Admin: warn, restrict, suspend (for so many days, or until lifted) or lift, with the reason the owner sees */
export const adminCommunityStandingSchema = z.object({
  action: z.enum(["warn", "restrict", "suspend", "lift"]),
  days: z.number().int().min(1).max(3650).nullable().optional(),
  reason: z.string().trim().max(300).default(""),
});
/** a community's cause: what the button says, what it's for, a goal in Hype (none: no goal), main or not */
export const causeSchema = z.object({
  label: z.string().trim().min(2, "Say what the button says").max(40),
  /** one word for its Give button: Give, Donate, Support… */
  verb: z.string().trim().regex(/^\p{L}{2,12}$/u, "One word, letters only (up to 12)").optional(),
  title: z.string().trim().min(3, "Say what it's for").max(60),
  description: z.string().trim().max(300).optional(),
  imageUrl: z.union([mediaUrl, z.null()]).optional(),
  goalHype: z.number().int().min(10).max(100_000_000).nullable().optional(),
  main: z.boolean().optional(),
});
/** giving to a cause: any whole amount up to 40,000 Hype (lib/money); they must tick that it's a gift (no refunds) */
export const causeGiveSchema = z.object({
  hype: z.number().int().min(1, "Give at least 1 Hype").max(MAX_CAUSE_GIFT, `Up to ${MAX_CAUSE_GIFT.toLocaleString("en-NG")} Hype at once`),
  clientKey: z.string().trim().min(8).max(64),
  anonymous: z.boolean().optional(),
  agree: z.literal(true, { message: "Tick that you understand contributions can't be refunded." }),
});
export const payVerifySchema = z.object({ reference: z.string().trim().regex(/^kdn_[a-f0-9]{18}$/, "That isn't a payment reference.") });
export const payoutRequestSchema = z.object({
  useSaved: z.boolean().optional(),
  bankCode: z.string().trim().max(20).optional(),
  bankName: z.string().trim().max(80).optional(),
  accountNumber: z.string().trim().max(20).optional(),
  accountName: z.string().trim().max(120).optional(),
  /** outside Nigeria: USDT to a wallet (lib/hype CRYPTO_NETWORKS) */
  network: z.enum(["usdt-trc20", "usdt-bep20"]).optional(),
  address: z.string().trim().max(64).optional(),
  /** Settings → Payout method: agreed that fees (network gas, bank transfer charges) come out of the payout */
  agreeTerms: z.boolean().optional(),
});
export const payoutDecisionSchema = z.object({ decision: z.enum(["paid", "rejected"]), reference: z.string().trim().max(120).optional(), note: z.string().trim().max(300).optional() });
export const payoutListQuery = z.object({ status: z.enum(["requested", "paid", "rejected", "all"]).default("requested"), csv: z.enum(["1"]).optional(), cursor: z.string().datetime().optional() });

/** An owner or admin deciding on a member's event: a reason is needed to turn one down. */
export const eventReviewSchema = z.object({ decision: z.enum(["approve", "reject", "reject_all"]), reason: z.string().trim().max(500).default("") });
export const attendanceSchema = z.object({ userIds: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(500), attended: z.boolean() });

/** Admin → Categories: the whole list, in order. */
export const categoriesListSchema = z.object({
  categories: z
    .array(
      z.object({
        id: z.string().trim().min(2).max(30),
        name: z.string().trim().min(1).max(40),
        short: z.string().trim().max(16).optional().default(""),
        glyph: z.string().trim().max(4).optional().default(""),
        hidden: z.boolean().optional(),
      }),
    )
    .min(3)
    .max(60),
});

/** Onboarding step 1: what you're into (at least 3). */
export const onboardingInterestsSchema = z.object({ interests: z.array(interestId).min(LIMITS.minInterests, `Pick at least ${LIMITS.minInterests}.`).max(LIMITS.maxInterests, `Pick up to ${LIMITS.maxInterests}.`) });

/* "is typing…" (server/services/typing.service): which chat, and whether they're typing or stopped */
const slugPart = z.string().trim().min(1).max(80);
export const typingTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("channel"), slug: slugPart, sub: slugPart.nullish(), channel: slugPart }),
  z.object({ kind: z.literal("dm"), id: objectId }),
  z.object({ kind: z.literal("crew"), id: objectId }),
]);
export const typingSchema = z.object({ target: typingTargetSchema, on: z.boolean() });

/* -------------------------------- Hype ------------------------------ */

export const hypeTopupSchema = z.object({
  amount: z.number().int().min(1).max(10_000_000),
  provider: payProviderField,
  /** topping up from a shop, cause or paid group: the page to come back to (a path on this site only) */
  back: z.string().max(500).regex(/^\/(?![\/\\])[^\s]*$/, "A path on this site").optional(),
});
export const hypeStoreTopupSchema = z.discriminatedUnion("platform", [
  z.object({ platform: z.literal("apple"), transactionId: z.string().trim().min(1).max(100) }),
  z.object({ platform: z.literal("google"), productId: z.string().trim().regex(/^hype_\d{1,7}$/), purchaseToken: z.string().trim().min(1).max(4000) }),
]);
export const hypeConfigSchema = z.object({
  webPacks: z.array(z.number().int().min(100).max(500_000)).max(12).optional(),
  storePacks: z.array(z.object({ productId: z.string().regex(/^hype_\d{1,7}$/), hype: z.number().int().min(1).max(1_000_000), price: z.number().int().min(1).max(100_000_000), /** Play Console's US dollar price */ usd: z.number().min(0).max(99_999).optional() })).max(12).optional(),
  storeFeePercent: z.object({ apple: z.number().int().min(0).max(50).optional(), google: z.number().int().min(0).max(50).optional() }).optional(),
});
export const hypeReportQuery = z.object({
  from: z.preprocess(blankToUndef, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  to: z.preprocess(blankToUndef, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  group: z.enum(["day", "month"]).default("day"),
  csv: z.enum(["purchases"]).optional(),
});
export const hypeGrantSchema = z.object({ userId: objectId, amount: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0, "Not zero"), note: z.string().trim().max(200).default("") });
