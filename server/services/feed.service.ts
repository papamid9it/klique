import { REACTIONS } from "@/lib/reactions";
import "server-only";
import { Types, type QueryFilter } from "mongoose";
import type { z } from "zod";
import type { FeedCommentDTO, FeedPostDTO, FeedSidebarDTO, HomeFeedItem, Paginated, PostTargetDTO, ReactionDTO, WhoReactedDTO } from "@/lib/types";
import type { ReactionKind } from "@/lib/reactions";
import { badRequest, forbidden, notFound } from "../http/errors";
import { rateLimit, rateLimitShared } from "../http/rate-limit";
import { after } from "next/server";
import { AppSetting } from "../models/AppSetting";
import { FeedSeen } from "../models/FeedSeen";
import { PostView } from "../models/PostView";
import { SavedPost } from "../models/SavedPost";
import { emitPost, emitRemoved } from "./realtime";
import { Community, type ICommunity } from "../models/Community";
import { FeedComment, FeedPost, FeedVote, type IFeedComment, type IFeedPost } from "../models/FeedPost";
import { Membership, type IMembership } from "../models/Membership";
import type { IUser } from "../models/User";
import { assertNotPostBanned, assertCanView, outranks, spaceAccess, type Space, type SpaceAccess } from "../policies/access";
import { GHOST, loadBriefs } from "../serializers";
import { removableBy, standings } from "./roles.service";
import { listedFilter } from "../policies/standing";
import type { feedCommentSchema, feedPostSchema } from "../validators/schemas";
import { blockedEitherWay, hiddenUserIds } from "./blocks";
import { adultGate } from "../policies/adult";
import { sid } from "./helpers";
import { awardPointsLater } from "./points.service";
import { deleteUploads } from "./media.service";
import { notify, notifyReaction, withdrawReaction } from "./push.service";
import { purgeReactions, summarizeReactions, toggleReaction } from "./reactions";
import { previewOf } from "./replies";
import { TEXT_CARD_MAX, textStyleOf } from "@/lib/feedText";
import { assertStickerUrl, noteStickerUse, stickerSource } from "./stickers.service";
import { isSiteAdmin } from "../policies/hosting";
import { logModDelete } from "./admin-audit";
import { refsFor, resolveText, whoCanSee } from "./tags.service";
import { assertNotTimedOut } from "../policies/access";
import { checkAutoMod } from "./automod.service";

const PAGE = 10;
const COMMENT_CAP = 500;
type Role = IMembership["role"];
const isManager = (r?: Role | null) => r === "owner" || r === "admin";
const fileUrls = (p: Pick<IFeedPost, "media">) => p.media.flatMap((m) => [m.url, m.poster]);

/** Posts live in the community (not in its groups), and only when the community has turned them on. */
function assertFeed(space: Space) {
  if (space.sub) throw notFound("Posts live in the community, not in a group.");
  if ((space.community.feedPolicy ?? "off") === "off") throw notFound("This community doesn't have posts turned on.");
}

/** Owners and admins always; members too when the community lets them (and they have the points it asks for). */
function canPostIn(c: Pick<ICommunity, "feedPolicy">, access: SpaceAccess) {
  const policy = c.feedPolicy ?? "off";
  return policy !== "off" && !access.banned && !access.postBan && (access.canManage || (policy === "members" && access.canPost && !access.pointsToPost));
}

/* ------------------------------------------------------------------ */
/* Serialisation                                                       */
/* ------------------------------------------------------------------ */

/** Posts → DTOs in a few batched queries; works across communities (the home feed), with the viewer's real role in each. */
async function toPosts(rows: IFeedPost[], viewer: IUser | null): Promise<FeedPostDTO[]> {
  const refOf = await refsFor(rows);
  const siteAdmin = !!viewer && isSiteAdmin(viewer);
  if (!rows.length) return [];
  const communityIds = [...new Set(rows.map((r) => sid(r.communityId)))];
  const [authors, communities, votes, roles, authorRoles, saves] = await Promise.all([
    loadBriefs(rows.map((r) => r.authorId)),
    Community.find({ _id: { $in: communityIds } }).select("slug name interest coverImage privacy explicit verified official postTags").lean<Pick<ICommunity, "_id" | "slug" | "name" | "interest" | "coverImage" | "privacy" | "explicit" | "verified" | "official" | "postTags">[]>(),
    viewer ? FeedVote.find({ userId: viewer._id, postId: { $in: rows.map((r) => r._id) } }).select("postId value").lean<{ postId: Types.ObjectId; value: 1 | -1 }[]>() : [],
    viewer ? Membership.find({ userId: viewer._id, communityId: { $in: communityIds }, subcommunityId: null, status: "active" }).select("communityId role").lean<Pick<IMembership, "communityId" | "role">[]>() : [],
    Membership.find({ communityId: { $in: communityIds }, subcommunityId: null, status: "active", userId: { $in: rows.map((r) => r.authorId) } }).select("communityId userId role").lean<Pick<IMembership, "communityId" | "userId" | "role">[]>(),
    // which of these you saved (only yours: saves are private)
    viewer ? SavedPost.find({ userId: viewer._id, postId: { $in: rows.map((r) => r._id) } }).select("postId").lean<{ postId: Types.ObjectId }[]>() : [],
  ]);
  const savedSet = new Set(saves.map((x) => sid(x.postId)));
  const byCommunity = new Map(communities.map((c) => [sid(c._id), c]));
  // role emojis on pictures: only for a page of one community's posts (that's where they show)
  const badges = communityIds.length === 1 ? await standings(rows[0].communityId, rows.map((r) => r.authorId)) : null;
  // "Delete messages" (Dec 2026): a page of one community's posts
  const removable = communityIds.length === 1 ? await removableBy(rows[0].communityId, viewer?._id, rows.map((r) => r.authorId)) : () => false;
  const voteOf = new Map(votes.map((v) => [sid(v.postId), v.value]));
  const roleIn = new Map(roles.map((m) => [sid(m.communityId), m.role]));
  const authorRole = new Map(authorRoles.map((m) => [`${sid(m.communityId)}:${sid(m.userId)}`, m.role]));
  const me = viewer ? sid(viewer._id) : "";
  return rows.flatMap((p) => {
    const author = authors.get(sid(p.authorId));
    const c = byCommunity.get(sid(p.communityId));
    if (!author || !c) return [];
    const role = roleIn.get(sid(p.communityId));
    const mine = !!me && sid(p.authorId) === me;
    const target = authorRole.get(`${sid(p.communityId)}:${sid(p.authorId)}`);
    // its tag as the community has it now (renamed: the new name; removed: none)
    const tag = p.tagId ? c.postTags?.find((g) => sid(g._id) === sid(p.tagId!)) : undefined;
    return [
      {
        id: sid(p._id),
        community: { id: sid(c._id), slug: c.slug, name: c.name, interest: c.interest, coverImage: c.coverImage ?? null, privacy: c.privacy, explicit: !!c.explicit, verified: !!c.verified || !!c.official },
        author,
        ...(badges?.get(sid(p.authorId))?.badge ? { roleBadge: badges.get(sid(p.authorId))!.badge } : {}),
        caption: p.caption,
        tags: p.tags ?? [],
        refs: refOf(p),
        title: p.title ?? "",
        postTag: tag ? { id: sid(tag._id), name: tag.name, color: tag.color } : null,
        explicit: !!p.explicit,
        spoiler: !!p.spoiler,
        allowDownload: !p.noDownload,
        canDownload: !p.noDownload || mine || siteAdmin,
        ...(p.plainBackdrop ? { plainBackdrop: true } : {}),
        mediaFit: p.mediaFit ?? "cover",
        textBg: p.media.length ? null : (p.textBg ?? null),
        media: p.media.map((m) => ({ kind: m.kind, url: m.url, poster: m.poster ?? null, aspect: m.aspect ?? null, frame: m.frame ?? null })),
        upCount: p.upCount,
        downCount: p.downCount,
        myVote: voteOf.get(sid(p._id)) ?? 0,
        commentCount: p.commentCount,
        viewCount: p.viewCount ?? 0,
        saved: savedSet.has(sid(p._id)),
        createdAt: p.createdAt.toISOString(),
        editedAt: p.editedAt ? p.editedAt.toISOString() : null,
        isMember: role !== undefined,
        canEdit: mine && role !== undefined,
        // owners/admins remove anyone they outrank; site admins remove anything
        canDelete: mine || siteAdmin || (isManager(role) && (target === undefined || outranks(role ?? null, target))) || removable(p.authorId),
      },
    ];
  });
}

async function toComments(rows: IFeedComment[], viewer: IUser | null, managerRole: Role | null): Promise<FeedCommentDTO[]> {
  if (!rows.length) return [];
  const refOf = await refsFor(rows);
  const [authors, reactions, authorRoles] = await Promise.all([
    loadBriefs(rows.map((r) => r.authorId)),
    summarizeReactions("feedComment", rows.map((r) => r._id), viewer?._id ?? null),
    isManager(managerRole) ? Membership.find({ communityId: rows[0].communityId, subcommunityId: null, status: "active", userId: { $in: rows.map((r) => r.authorId) } }).select("userId role").lean<Pick<IMembership, "userId" | "role">[]>() : [],
  ]);
  const roleOf = new Map(authorRoles.map((m) => [sid(m.userId), m.role]));
  const badges = await standings(rows[0].communityId, rows.map((r) => r.authorId));
  const removable = await removableBy(rows[0].communityId, viewer?._id, rows.map((r) => r.authorId));
  const me = viewer ? sid(viewer._id) : "";
  return rows.flatMap((c) => {
    // a deleted account's comment stays as "Deleted user" (dropping it left its replies hanging and the count wrong)
    const author = authors.get(sid(c.authorId)) ?? GHOST;
    const gone = !!c.deletedAt;
    const target = roleOf.get(sid(c.authorId));
    return [
      {
        id: sid(c._id),
        postId: sid(c.postId),
        refs: gone ? { users: [], communities: [] } : refOf(c),
        parentId: c.parentId ? sid(c.parentId) : null,
        body: gone ? "" : c.body,
        sticker: gone ? null : (c.sticker ?? null),
        stickerUrl: gone ? null : (c.stickerUrl ?? null),
        image: gone ? null : (c.image ?? null),
        deleted: gone,
        createdAt: c.createdAt.toISOString(),
        editedAt: !gone && c.editedAt ? c.editedAt.toISOString() : null,
        author,
        ...(badges.get(sid(c.authorId))?.badge ? { roleBadge: badges.get(sid(c.authorId))!.badge } : {}),
        reactions: gone ? [] : (reactions.get(sid(c._id)) ?? []),
        canEdit: !gone && sid(c.authorId) === me,
        canDelete: !gone && (sid(c.authorId) === me || (!!viewer && isSiteAdmin(viewer)) || (isManager(managerRole) && (target === undefined || outranks(managerRole, target))) || removable(c.authorId)),
      },
    ];
  });
}

/* ------------------------------------------------------------------ */
/* A community's posts                                                 */
/* ------------------------------------------------------------------ */

/** Newest first. `at` (from page 1) leaves out what was posted since, so later pages don't shift. */
export async function listPosts(viewer: IUser | null, space: Space, access: SpaceAccess, page: number, at?: number, tag?: string, order: "new" | "popular" = "new", since: "any" | "today" | "week" | "month" | "year" = "any"): Promise<Paginated<FeedPostDTO> & { at: number }> {
  assertFeed(space);
  assertCanView(access, "posts");
  const hidden = await hiddenUserIds(viewer?._id ?? null);
  const now = at && at <= Date.now() && at > Date.now() - 24 * HOUR ? at : Date.now();
  // how far back: today, the last 7, 30 or 365 days, or all of it
  const back = { any: 0, today: 1, week: 7, month: 30, year: 365 }[since] * 86_400_000;
  const match = { communityId: space.community._id, ...(tag ? { tagId: Types.ObjectId.isValid(tag) ? new Types.ObjectId(tag) : null } : {}), createdAt: { $lte: new Date(now), ...(back ? { $gte: new Date(now - back) } : {}) }, hiddenAt: null, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) };
  const rows =
    order === "popular"
      ? // most love and comments (a comment counts twice), then newest
        await fullPosts(
          await FeedPost.aggregate<Pick<IFeedPost, "_id">>([
            { $match: match },
            { $addFields: { popular: { $add: ["$upCount", { $multiply: [2, "$commentCount"] }] } } },
            { $sort: { popular: -1, createdAt: -1, _id: -1 } },
            { $skip: (page - 1) * PAGE },
            { $limit: PAGE + 1 },
            { $project: { _id: 1 } },
          ]),
        )
      : // (_id breaks ties: two posts in the same millisecond could show twice, or not at all, across a page edge)
        await FeedPost.find(match).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * PAGE).limit(PAGE + 1).lean<IFeedPost[]>();
  return { items: await toPosts(rows.slice(0, PAGE), viewer), page, hasMore: rows.length > PAGE, at: now };
}

/** The communities you can post to right now, for choosing one: you're in it, it has Posts on, and it lets you post. */
export async function postTargets(viewer: IUser): Promise<PostTargetDTO[]> {
  const mine = await Membership.find({ userId: viewer._id, status: "active", subcommunityId: null }).select("communityId").lean<{ communityId: Types.ObjectId }[]>();
  if (!mine.length) return [];
  const communities = await Community.find({ _id: { $in: mine.map((m) => m.communityId) }, feedPolicy: { $in: ["admins", "members"] } }).sort({ name: 1 }).lean<ICommunity[]>();
  const allowed = await Promise.all(
    communities.map(async (community) => {
      const access = await spaceAccess({ community, sub: null }, viewer);
      if (!canPostIn(community, access)) return false;
      try {
        assertNotTimedOut(access);
        return true;
      } catch {
        return false;
      }
    }),
  );
  return communities.filter((_, i) => allowed[i]).map((c) => ({ slug: c.slug, name: c.name, coverImage: c.coverImage ?? null, postTags: (c.postTags ?? []).map((g) => ({ id: sid(g._id), name: g.name, color: g.color })) }));
}

export async function createPost(viewer: IUser, space: Space, access: SpaceAccess, input: z.infer<typeof feedPostSchema>): Promise<FeedPostDTO> {
  assertNotTimedOut(access);
  assertNotPostBanned(access);
  assertFeed(space);
  if (!canPostIn(space.community, access)) throw forbidden(space.community.feedPolicy === "admins" ? "Only owners and admins post here." : access.pointsToPost ? `You need ${access.pointsToPost.toLocaleString("en-NG")} points to post here.` : "Join this community to post.");
  // the same send again (a double click, a retry): the post it already made, not a second one
  const again = input.clientKey ? await FeedPost.findOne({ authorId: viewer._id, clientKey: input.clientKey }).lean<IFeedPost>() : null;
  if (again) return (await toPosts([again], viewer))[0];
  await rateLimitShared(`feed-post:${sid(viewer._id)}`, 15, 60 * 60_000);
  // posts are pictures and videos (Dec 2026): no words-only posts
  if (!input.media?.length) throw badRequest("Add a photo or video. Posts are pictures and videos.");
  // only what was uploaded here (Dec 2026): a link to another site would skip the size and safety checks every upload
  // gets, could change or vanish after posting, and is never cleaned up (as ads do; no storage set up: anything goes)
  const [{ r2Config }, { keyFromUrl }] = await Promise.all([import("../env"), import("./r2")]);
  if (r2Config() && input.media.some((m) => !keyFromUrl(m.url) || (m.poster && !keyFromUrl(m.poster)))) throw badRequest("Upload the picture or video here. Links to other sites can't be posted.");
  await checkAutoMod(space, viewer, access, { text: `${input.title ?? ""} ${input.caption}`.trim(), where: "Posts" });
  // a title and a card colour only mean something on a post without pictures or a video
  const style = textStyleOf(input);
  const refs = await resolveText(viewer, `${input.title ?? ""} ${input.caption}`);
  let doc;
  try {
    doc = await FeedPost.create({
    ...(input.clientKey ? { clientKey: input.clientKey } : {}),
    communityId: space.community._id,
    authorId: viewer._id,
    caption: input.caption,
    tags: refs.tags,
    mentionIds: refs.userIds,
    communityRefIds: refs.communityIds,
    // every post has a title now (pictures and videos too, shown above them)
    title: input.title,
    tagId: tagIdIn(space, input.tagId),
    plainBackdrop: input.plainBackdrop,
    mediaFit: input.media.length ? input.mediaFit : "cover",
    textBg: style === "card" ? (input.textBg ?? "sunset") : null,
    // only a community that allows explicit content takes explicit posts
    explicit: !!space.community.explicit && input.explicit,
    spoiler: !!input.spoiler,
    ...(input.allowDownload === false ? { noDownload: true } : {}),
    media: input.media.map((m) => ({ kind: m.kind, url: m.url, poster: m.poster ?? null, aspect: m.aspect ?? null, frame: m.frame ?? null })),
    });
  } catch (e) {
    // two copies of the same send at the same moment: the other one won, so hand back that post
    const made = (e as { code?: number }).code === 11000 && input.clientKey ? await FeedPost.findOne({ authorId: viewer._id, clientKey: input.clientKey }).lean<IFeedPost>() : null;
    if (made) return (await toPosts([made], viewer))[0];
    throw e;
  }
  await tellTagged(viewer, space, refs.userIds, `/p/${sid(doc._id)}`, input.caption, "post");
  return (await toPosts([doc.toObject() as IFeedPost], viewer))[0];
}

/** One of the community's own tags (lib/postTags), checked; none when not given. */
function tagIdIn(space: Space, tagId: string | null | undefined): Types.ObjectId | null {
  if (!tagId) return null;
  const tag = (space.community.postTags ?? []).find((g) => sid(g._id) === tagId);
  if (!tag) throw badRequest("That tag isn't in this community any more. Pick another.");
  return tag._id;
}

/** "X tagged you in a post/comment" to the people tagged who can see it (never the author). */
async function tellTagged(viewer: IUser, space: Space, userIds: Types.ObjectId[], href: string, text: string, what: "post" | "comment") {
  const to = (await whoCanSee(space.community, userIds)).filter((id) => sid(id) !== sid(viewer._id));
  if (!to.length) return;
  notify(to, { title: `${viewer.displayName} tagged you in a ${what}`, body: `${text.slice(0, 120)} · ${space.community.name}`, data: { href } }, { actorId: viewer._id, category: "mentions", groupKey: `feed-tag:${href}`, many: (n) => `${n} people tagged you`, ref: `feed-tag:${href}` });
}

async function loadPost(space: Space, postId: string): Promise<IFeedPost> {
  if (!Types.ObjectId.isValid(postId)) throw notFound("That post is gone.");
  // hidden pending review (a "minor or non-consensual" report): gone until an admin decides
  const p = await FeedPost.findOne({ _id: postId, communityId: space.community._id, hiddenAt: null }).lean<IFeedPost>();
  if (!p) throw notFound("That post is gone.");
  return p;
}

/** The community a post lives in, for its own link (/p/[id]); not found when the post is gone or hidden. */
export async function postCommunitySlug(postId: string): Promise<string> {
  if (!Types.ObjectId.isValid(postId)) throw notFound("That post is gone.");
  const p = await FeedPost.findOne({ _id: postId, hiddenAt: null }).select("communityId").lean<Pick<IFeedPost, "communityId">>();
  const c = p && (await Community.findById(p.communityId).select("slug").lean<Pick<ICommunity, "slug">>());
  if (!c) throw notFound("That post is gone.");
  return c.slug;
}

export async function getPost(viewer: IUser | null, space: Space, access: SpaceAccess, postId: string): Promise<FeedPostDTO> {
  assertFeed(space);
  assertCanView(access, "this post");
  const [dto] = await toPosts([await loadPost(space, postId)], viewer);
  if (!dto) throw notFound("That post is gone.");
  return dto;
}

export async function editCaption(viewer: IUser, space: Space, access: SpaceAccess, postId: string, caption: string): Promise<FeedPostDTO> {
  // timed out: no saying something new by editing what's already there (Dec 2026)
  assertNotTimedOut(access);
  assertNotPostBanned(access);
  assertFeed(space);
  const p = await loadPost(space, postId);
  if (sid(p.authorId) !== sid(viewer._id) || !access.isMember) throw forbidden("You can only edit your own posts.");
  // a text post keeps some text, and long text keeps a title (lib/feedText)
  if (!p.media.length && !caption) throw badRequest("A post without pictures or a video needs some text.");
  if (!p.media.length && caption.length > TEXT_CARD_MAX && !p.title) throw badRequest(`Keep it under ${TEXT_CARD_MAX} characters: longer posts need a title.`);
  // the community's auto filters on an edit too (Dec 2026): nothing blocked can be edited in afterwards
  if (caption.trim() !== (p.caption ?? "").trim()) await checkAutoMod(space, viewer, access, { text: `${p.title ?? ""} ${caption}`.trim(), where: "Posts (an edit)" });
  const refs = await resolveText(viewer, `${p.title ?? ""} ${caption}`);
  await FeedPost.updateOne({ _id: p._id }, { $set: { caption, tags: refs.tags, mentionIds: refs.userIds, communityRefIds: refs.communityIds, editedAt: new Date() } });
  // only people newly tagged hear about it
  const before = new Set((p.mentionIds ?? []).map((id) => sid(id)));
  await tellTagged(viewer, space, refs.userIds.filter((id) => !before.has(sid(id))), `/p/${sid(p._id)}`, caption, "post");
  return getPost(viewer, space, access, postId);
}

/** Change how a post's picture or video shows in its frame (its author). */
export async function setPostMediaFit(viewer: IUser, space: Space, access: SpaceAccess, postId: string, fit: "cover" | "black" | "backdrop"): Promise<FeedPostDTO> {
  assertFeed(space);
  const p = await loadPost(space, postId);
  if (sid(p.authorId) !== sid(viewer._id) || !access.isMember) throw forbidden("You can only edit your own posts.");
  await FeedPost.updateOne({ _id: p._id }, { $set: { mediaFit: fit } });
  return getPost(viewer, space, access, postId);
}

/** Mark a post explicit or not (blurred until tapped): its author, or the community's owner and admins; only where explicit content is allowed. */
export async function setPostExplicit(viewer: IUser, space: Space, access: SpaceAccess, postId: string, on: boolean): Promise<FeedPostDTO> {
  assertFeed(space);
  if (on && !space.community.explicit) throw badRequest("Only a community that allows explicit content can have explicit posts.");
  const p = await loadPost(space, postId);
  if (!((sid(p.authorId) === sid(viewer._id) && access.isMember) || access.canManage)) throw forbidden("Only the poster and this community's owner and admins can do that.");
  await FeedPost.updateOne({ _id: p._id }, { $set: { explicit: on } });
  return getPost(viewer, space, access, postId);
}

/** Change a post's tag (or take it off): its author, or the community's owner and admins, like Reddit's flair. */
export async function setPostTag(viewer: IUser, space: Space, access: SpaceAccess, postId: string, tagId: string | null): Promise<FeedPostDTO> {
  assertFeed(space);
  const p = await loadPost(space, postId);
  if (!((sid(p.authorId) === sid(viewer._id) && access.isMember) || access.canManage)) throw forbidden("Only the poster and this community's owner and admins can do that.");
  await FeedPost.updateOne({ _id: p._id }, { $set: { tagId: tagIdIn(space, tagId) } });
  return getPost(viewer, space, access, postId);
}

/** Mark a post a spoiler or not (blurred until tapped): its author, or the community's owner and admins, like Reddit. */
export async function setPostSpoiler(viewer: IUser, space: Space, access: SpaceAccess, postId: string, on: boolean): Promise<FeedPostDTO> {
  assertFeed(space);
  const p = await loadPost(space, postId);
  if (!((sid(p.authorId) === sid(viewer._id) && access.isMember) || access.canManage)) throw forbidden("Only the poster and this community's owner and admins can do that.");
  await FeedPost.updateOne({ _id: p._id }, { $set: { spoiler: on } });
  return getPost(viewer, space, access, postId);
}

/** Whether others may save it to their phone: its poster only (like TikTok's "Allow downloads"). */
export async function setPostDownload(viewer: IUser, space: Space, access: SpaceAccess, postId: string, on: boolean): Promise<FeedPostDTO> {
  assertFeed(space);
  const p = await loadPost(space, postId);
  if (sid(p.authorId) !== sid(viewer._id)) throw forbidden("Only the person who posted it decides that.");
  await FeedPost.updateOne({ _id: p._id }, on ? { $unset: { noDownload: 1 } } : { $set: { noDownload: true } });
  return getPost(viewer, space, access, postId);
}

export async function deletePost(viewer: IUser, space: Space, access: SpaceAccess, postId: string) {
  assertFeed(space);
  const p = await loadPost(space, postId);
  const asAdmin = sid(p.authorId) !== sid(viewer._id) && isSiteAdmin(viewer);
  if (sid(p.authorId) !== sid(viewer._id) && !asAdmin) {
    await (await import("./roles.service")).assertMayRemove(access, p.communityId, p.authorId, "a post");
  }
  const comments = await FeedComment.find({ postId: p._id }).select("_id image").lean<{ _id: Types.ObjectId; image?: string | null }[]>();
  await Promise.all([purgeReactions("feedComment", comments.map((c) => c._id)), FeedComment.deleteMany({ postId: p._id }), FeedVote.deleteMany({ postId: p._id }), FeedPost.deleteOne({ _id: p._id })]);
  deleteUploads([...fileUrls(p), ...comments.map((c) => c.image)]);
  emitRemoved(p.communityId, "post", p._id);
  if (sid(p.authorId) !== sid(viewer._id)) await logModDelete(viewer, { communityId: p.communityId, authorId: p.authorId }, "feedPost", p._id, `Post in ${space.community.name}: ${(p.title || p.caption).slice(0, 80)}`);
  return { deleted: true };
}

/** Vote up (1), down (-1) or take your vote back (0). Members only. Returns the post's fresh counts. */
export async function vote(viewer: IUser, space: Space, access: SpaceAccess, postId: string, value: 1 | -1 | 0): Promise<Pick<FeedPostDTO, "upCount" | "downCount" | "myVote">> {
  assertNotTimedOut(access);
  assertFeed(space);
  // anyone signed in may vote on a public community's posts (suggested posts in the home feed); private ones need you in
  if (access.banned || (!access.isMember && space.community.privacy !== "public")) throw forbidden("Join this community to vote.");
  rateLimit(`feed-vote:${sid(viewer._id)}`, 120, 60_000);
  const p = await loadPost(space, postId);
  // no new love across a block (taking one back is always fine)
  if (value !== 0 && (await blockedEitherWay(viewer._id, p.authorId))) throw forbidden("You can't love this post.");
  // read the old vote and write the new one in one step, so two quick clicks can't both count
  const who = { postId: p._id, userId: viewer._id };
  const before =
    value === 0
      ? await FeedVote.findOneAndDelete(who).select("value").lean<{ value: 1 | -1 }>()
      : await FeedVote.findOneAndUpdate(who, { $set: { value }, $setOnInsert: { createdAt: new Date() } }, { upsert: true, returnDocument: "before" }).select("value").lean<{ value: 1 | -1 }>();
  const was = before?.value ?? 0;
  if (was !== value) {
    const inc = { upCount: (value === 1 ? 1 : 0) - (was === 1 ? 1 : 0), downCount: (value === -1 ? 1 : 0) - (was === -1 ? 1 : 0) };
    await FeedPost.updateOne({ _id: p._id }, { $inc: inc });
    // love earns the author points (older apps can still send a downvote: it's kept, but counts for nothing) (once per person per post, however often it's taken back and given again)
    if (value === 1) awardPointsLater(p.authorId, "postUpvote", `feed:${sid(p._id)}:${sid(viewer._id)}`, viewer._id);
    // the author (and anyone with it open) sees the new love at once
    emitPost(p.communityId, p._id);
    // and hears about it (bundled: "Amara and 12 others loved your post"), never for your own
    // once per person per post: taking it back and giving it again never tells them twice, and taking it back takes them off the line
    const words = { one: (name: string) => `${name} loved your post`, many: (n: number) => `${n} people loved your post` };
    if (value === 1) void notifyReaction(p.authorId, viewer, `love:${sid(p._id)}`, { title: words.one(viewer.displayName), body: (p.title || p.caption).slice(0, 120), data: { href: `/p/${sid(p._id)}` } }, words, { category: "likes", ref: `love:${sid(p._id)}` }).catch(() => {});
    else if (was === 1) void withdrawReaction(p.authorId, viewer._id, `love:${sid(p._id)}`, words).catch(() => {});
  }
  const fresh = await FeedPost.findById(p._id).select("upCount downCount").lean<Pick<IFeedPost, "upCount" | "downCount">>();
  return { upCount: Math.max(0, fresh?.upCount ?? 0), downCount: Math.max(0, fresh?.downCount ?? 0), myVote: value };
}

/** Beside a community's Posts on wide screens: who posted the most this week, and how well it went down. */
export async function feedSidebar(viewer: IUser | null, space: Space, access: SpaceAccess): Promise<FeedSidebarDTO> {
  assertFeed(space);
  assertCanView(access, "posts");
  const hidden = await hiddenUserIds(viewer?._id ?? null);
  const rows = await FeedPost.aggregate<{ _id: Types.ObjectId; posts: number; upvotes: number }>([
    { $match: { communityId: space.community._id, createdAt: { $gte: new Date(Date.now() - 7 * 24 * HOUR) }, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) } },
    { $group: { _id: "$authorId", posts: { $sum: 1 }, upvotes: { $sum: "$upCount" } } },
    { $sort: { upvotes: -1, posts: -1 } },
    { $limit: 3 },
  ]);
  const people = await loadBriefs(rows.map((r) => r._id));
  return { topPosters: rows.flatMap((r) => (people.has(sid(r._id)) ? [{ user: people.get(sid(r._id))!, posts: r.posts, upvotes: r.upvotes }] : [])) };
}

/* ------------------------------------------------------------------ */
/* Comments                                                            */
/* ------------------------------------------------------------------ */

/** "See older comments" (Dec 2026): this many more each time, above the ones already shown */
export const OLDER_COMMENTS_PAGE = 100;

export async function listComments(viewer: IUser | null, space: Space, access: SpaceAccess, postId: string, before?: string | null): Promise<FeedCommentDTO[]> {
  assertFeed(space);
  assertCanView(access, "this post");
  const p = await loadPost(space, postId);
  const hidden = await hiddenUserIds(viewer?._id ?? null);
  // older ones (`before`: the oldest comment already shown): the next page up, oldest first, as they were made
  if (before !== undefined && before !== null) {
    if (!Types.ObjectId.isValid(before)) return [];
    const older = (await FeedComment.find({ postId: p._id, _id: { $lt: new Types.ObjectId(before) }, gone: { $ne: true }, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) }).sort({ _id: -1 }).limit(OLDER_COMMENTS_PAGE).lean<IFeedComment[]>()).reverse();
    return toComments(older, viewer, access.role);
  }
  // the newest COMMENT_CAP, oldest first (a post with more used to stop at its first 500: new comments never showed)
  const rows = (await FeedComment.find({ postId: p._id, gone: { $ne: true }, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) }).sort({ _id: -1 }).limit(COMMENT_CAP).lean<IFeedComment[]>()).reverse();
  const list = await toComments(rows, viewer, access.role);
  // Lite and Pro members' comments come first; replies stay with what they answer
  const paid = (c: FeedCommentDTO) => (!c.parentId && c.author.badge ? 1 : 0);
  return list.map((c, at) => ({ c, at })).sort((a, b) => paid(b.c) - paid(a.c) || a.at - b.at).map((x) => x.c);
}

export async function addComment(viewer: IUser, space: Space, access: SpaceAccess, postId: string, input: z.infer<typeof feedCommentSchema>): Promise<FeedCommentDTO> {
  assertNotTimedOut(access);
  assertNotPostBanned(access);
  assertFeed(space);
  if (!access.isMember || access.banned) throw forbidden("Join this community to comment.");
  const again = input.clientKey ? await FeedComment.findOne({ authorId: viewer._id, clientKey: input.clientKey }).lean<IFeedComment>() : null;
  if (again) return (await toComments([again], viewer, access.role ?? null))[0];
  await rateLimitShared(`feed-comment:${sid(viewer._id)}`, 30, 5 * 60_000);
  await checkAutoMod(space, viewer, access, { text: input.body ?? "", where: "a post's comments" });
  const sticker = input.sticker ?? null;
  const stickerUrl = input.stickerUrl && !sticker ? assertStickerUrl(input.stickerUrl) : null;
  // a picture or GIF (Dec 2026): only what was uploaded here (so it was resized and checked like every upload) or a
  // GIPHY GIF; a link to anywhere else can't be posted
  const image = input.image && !sticker && !stickerUrl ? commentImage(input.image) : null;
  if (image) await assertFreshUpload(viewer, image);
  const p = await loadPost(space, postId);
  // a block either way with whoever posted it (Dec 2026, Jonah): no comment, said plainly (never who blocked whom)
  if (await blockedEitherWay(viewer._id, p.authorId)) throw forbidden("You can't comment on this post.");
  let parent: Pick<IFeedComment, "_id" | "authorId" | "deletedAt"> | null = null;
  if (input.parentId) {
    // (a comment taken away altogether can't be answered: the reply would hang under nothing)
    parent = Types.ObjectId.isValid(input.parentId) ? await FeedComment.findOne({ _id: input.parentId, postId: p._id, gone: { $ne: true } }).select("_id authorId deletedAt").lean<Pick<IFeedComment, "_id" | "authorId" | "deletedAt">>() : null;
    if (!parent) throw badRequest("The comment you're replying to is gone.");
    if (!parent.deletedAt && (await blockedEitherWay(viewer._id, parent.authorId))) throw forbidden("You can't reply to this comment.");
  }
  const refs = await resolveText(viewer, input.body);
  let doc;
  try {
    doc = await FeedComment.create({ ...(input.clientKey ? { clientKey: input.clientKey } : {}), postId: p._id, communityId: p.communityId, authorId: viewer._id, parentId: parent?._id ?? null, body: input.body, sticker, stickerUrl, ...(image ? { image } : {}), mentionIds: refs.userIds, communityRefIds: refs.communityIds, tags: refs.tags });
  } catch (e) {
    const made = (e as { code?: number }).code === 11000 && input.clientKey ? await FeedComment.findOne({ authorId: viewer._id, clientKey: input.clientKey }).lean<IFeedComment>() : null;
    if (made) return (await toComments([made], viewer, access.role ?? null))[0];
    throw e;
  }
  await FeedPost.updateOne({ _id: p._id }, { $inc: { commentCount: 1 } });
  // open copies of the post get the new comment (and its count) at once
  emitPost(p.communityId, p._id);
  noteStickerUse(viewer._id, stickerUrl);
  // a picture is named, never shown, in the notification ("📷 Photo", "GIF")
  const said = (image && !input.body.trim() ? (isGif(image) ? "GIF" : "📷 Photo") : previewOf({ body: input.body, sticker, stickerUrl })).slice(0, 140);
  // the post's author and the person answered hear about it (never yourself), bundled per post
  // &c: the post opens at this comment, its thread open
  const href = `/p/${sid(p._id)}?c=${sid(doc._id)}`;
  const me = sid(viewer._id);
  const told = new Set<string>([me]);
  if (parent && !parent.deletedAt && !told.has(sid(parent.authorId))) {
    told.add(sid(parent.authorId));
    notify([parent.authorId], { title: `${viewer.displayName} replied to your comment`, body: said, data: { href } }, { actorId: viewer._id, category: "replies", groupKey: `feed:${sid(p._id)}`, many: (n) => `${n} new replies on your post`, ref: `feed:${sid(p._id)}` });
  }
  // people tagged in it (once each; not the people already told above)
  await tellTagged(viewer, space, refs.userIds.filter((id) => !told.has(sid(id)) && sid(id) !== sid(p.authorId)), href, input.body, "comment");
  if (!told.has(sid(p.authorId))) {
    notify([p.authorId], { title: `${viewer.displayName} commented on your post`, body: said, data: { href } }, { actorId: viewer._id, category: "replies", groupKey: `feed:${sid(p._id)}`, many: (n) => `${n} new comments on your post`, ref: `feed:${sid(p._id)}` });
  }
  return (await toComments([doc.toObject() as IFeedComment], viewer, access.role))[0];
}

/** A comment's picture or GIF, checked: our own upload (a photo) or a GIPHY GIF, normalised; anything else is a 400. */
function commentImage(raw: string): string {
  const url = stickerSource(raw);
  if (!url || /\/mock\//.test(url) && process.env.NODE_ENV === "production") throw badRequest("Upload the picture here, or pick a GIF. Links to other sites can't be posted.");
  return url;
}
/**
 * A comment's own picture must be one this person just uploaded and that nothing else uses yet (Dec 2026): someone
 * else's photo (copied from their post) or a file already in another comment would be deleted with this comment.
 * GIPHY GIFs are never ours to delete, so they can be used anywhere.
 */
async function assertFreshUpload(viewer: IUser, url: string) {
  const [{ r2Config }, { parseUpload }] = await Promise.all([import("../env"), import("./media.service")]);
  const up = r2Config() ? parseUpload(url) : null;
  if (!up) return;
  const [{ UploadLog }, { usedAnywhere }] = await Promise.all([import("../models/UploadLog"), import("./media-sweep")]);
  const fresh = await UploadLog.exists({ _id: up.base, userId: sid(viewer._id) });
  if (!fresh || (await usedAnywhere([url], []))) throw badRequest("Add the picture again: pick it from your device.");
}
const isGif = (url: string) => /giphy\.com\//i.test(url) || /\.gif$/i.test(url);

async function loadComment(postId: string, commentId: string) {
  if (!Types.ObjectId.isValid(commentId)) throw notFound("That comment is gone.");
  const c = await FeedComment.findOne({ _id: commentId, postId }).lean<IFeedComment>();
  if (!c || c.deletedAt) throw notFound("That comment is gone.");
  return c;
}

/** Change your own comment's text (a sticker stays; with no sticker, some text has to stay too). */
export async function editComment(viewer: IUser, space: Space, access: SpaceAccess, postId: string, commentId: string, body: string, removeImage = false): Promise<FeedCommentDTO> {
  assertNotTimedOut(access);
  assertNotPostBanned(access);
  assertFeed(space);
  const p = await loadPost(space, postId);
  const c = await loadComment(sid(p._id), commentId);
  if (sid(c.authorId) !== sid(viewer._id) || !access.isMember) throw forbidden("You can only edit your own comments.");
  // "Remove picture" (Dec 2026): the words stay; a comment can't be left with nothing
  const dropImage = removeImage && !!c.image;
  if (!body && !c.sticker && !c.stickerUrl && !(c.image && !dropImage)) throw badRequest(dropImage ? "Write something to keep the comment, or delete it." : "Write something, or delete the comment.");
  // the community's auto filters on an edit too (Dec 2026)
  if (body.trim() !== (c.body ?? "").trim()) await checkAutoMod(space, viewer, access, { text: body, where: "a post's comments (an edit)" });
  const refs = await resolveText(viewer, body);
  // only while it's still there (deleted a moment ago, by you or a moderator: the edit doesn't bring its words back)
  const saved = await FeedComment.updateOne({ _id: c._id, deletedAt: null }, { $set: { body, mentionIds: refs.userIds, communityRefIds: refs.communityIds, tags: refs.tags, editedAt: new Date() }, ...(dropImage ? { $unset: { image: 1 } } : {}) });
  if (!saved.matchedCount) throw notFound("That comment is gone.");
  // the file goes once the edit is saved, by its own key
  if (dropImage) deleteUploads([c.image]);
  const before = new Set((c.mentionIds ?? []).map((id) => sid(id)));
  await tellTagged(viewer, space, refs.userIds.filter((id) => !before.has(sid(id))), `/p/${sid(p._id)}?c=${sid(c._id)}`, body, "comment");
  return (await toComments([{ ...c, body, mentionIds: refs.userIds, communityRefIds: refs.communityIds, editedAt: new Date(), image: dropImage ? null : c.image }], viewer, access.role))[0];
}

export async function deleteComment(viewer: IUser, space: Space, access: SpaceAccess, postId: string, commentId: string) {
  assertFeed(space);
  const p = await loadPost(space, postId);
  const c = await loadComment(sid(p._id), commentId);
  const asAdmin = sid(c.authorId) !== sid(viewer._id) && isSiteAdmin(viewer);
  if (sid(c.authorId) !== sid(viewer._id) && !asAdmin) {
    await (await import("./roles.service")).assertMayRemove(access, p.communityId, c.authorId, "a comment");
  }
  // with replies under it, the row stays as "Comment deleted" so they keep their place; with none, it goes altogether
  const hasReplies = !!(await FeedComment.exists({ postId: p._id, parentId: c._id, gone: { $ne: true } }));
  await Promise.all([FeedComment.updateOne({ _id: c._id }, { $set: { body: "", sticker: null, stickerUrl: null, deletedAt: new Date(), ...(hasReplies ? {} : { gone: true }) }, $unset: { image: 1 } }), FeedPost.updateOne({ _id: p._id, commentCount: { $gt: 0 } }, { $inc: { commentCount: -1 } }), purgeReactions("feedComment", [c._id])]);
  deleteUploads([c.image]);
  // its parent was a "Comment deleted" kept only for its replies, and this was the last: the parent goes too
  if (c.parentId && !(await FeedComment.exists({ postId: p._id, parentId: c.parentId, gone: { $ne: true } }))) await FeedComment.updateOne({ _id: c.parentId, deletedAt: { $ne: null } }, { $set: { gone: true } });
  if (sid(c.authorId) !== sid(viewer._id)) await logModDelete(viewer, { communityId: p.communityId, authorId: c.authorId }, "feedPost", p._id, `Comment on a post in ${space.community.name}: ${c.body.slice(0, 80)}`, `/p/${sid(p._id)}`);
  return { deleted: true };
}

/** An emoji reaction on a comment (one per person; the same one again takes it back). */
export async function reactToComment(viewer: IUser, space: Space, access: SpaceAccess, postId: string, commentId: string, kind: ReactionKind): Promise<ReactionDTO[]> {
  assertNotTimedOut(access);
  assertFeed(space);
  if (!access.isMember || access.banned) throw forbidden("Join this community to react.");
  rateLimit(`react:${sid(viewer._id)}`, 60, 30_000);
  const p = await loadPost(space, postId);
  const c = await loadComment(sid(p._id), commentId);
  if (await blockedEitherWay(viewer._id, c.authorId)) throw forbidden("You can't react to this comment.");
  const out = await toggleReaction("feedComment", c._id, viewer._id, kind);
  emitPost(p.communityId, p._id);
  // a reaction added (not taken off) to someone else's comment: they hear about it, bundled per comment
  // once per person per comment: switching emoji or taking it off and back never tells them again; taking it off takes them off the line
  const words = { one: (name: string) => `${name} reacted to your comment`, many: (n: number) => `${n} people reacted to your comment` };
  if (out.some((r) => r.mine && r.kind === kind)) {
    const emoji = REACTIONS.find((r) => r.id === kind)?.emoji ?? "";
    void notifyReaction(c.authorId, viewer, `react:${sid(c._id)}`, { title: `${viewer.displayName} reacted ${emoji} to your comment`, body: (c.body || "").slice(0, 120), data: { href: `/p/${sid(p._id)}?c=${sid(c._id)}` } }, words, { category: "likes", ref: `react:${sid(c._id)}` }).catch(() => {});
  } else if (!out.some((r) => r.mine)) void withdrawReaction(c.authorId, viewer._id, `react:${sid(c._id)}`, words).catch(() => {});
  return out;
}

/* ------------------------------------------------------------------ */
/* Home feed                                                           */
/* ------------------------------------------------------------------ */

const HOUR = 3_600_000;
/** Newer, busier posts first; videos rank above pictures, and pictures above text-only posts (still shown, lower). */
/** All that ranking needs: Home and reels rank hundreds of posts for every page, and only draw a few. */
const RANK_FIELDS = "communityId authorId upCount commentCount createdAt media.kind";
/** The whole posts for the few on this page, in the same order. */
async function fullPosts(rows: Pick<IFeedPost, "_id">[]): Promise<IFeedPost[]> {
  const byId = new Map((await FeedPost.find({ _id: { $in: rows.map((r) => r._id) } }).lean<IFeedPost[]>()).map((p) => [sid(p._id), p]));
  return rows.flatMap((r) => byId.get(sid(r._id)) ?? []);
}

/** Verified communities' posts (checked by hand by the Klique team) rank this much higher in your feed, and more among suggestions and reels. */
const VERIFIED_LIFT = 1.5;
const VERIFIED_SUGGEST_LIFT = 2.5;
type RankedCommunity = { _id: Types.ObjectId; verified?: boolean; official?: boolean; interest?: string };
/** communities about something this person is into */
const interestsOf = (list: RankedCommunity[], viewer: IUser) => new Set(list.filter((c) => c.interest && (viewer.interests ?? []).includes(c.interest as never)).map((c) => sid(c._id)));
const verifiedSet = (list: RankedCommunity[]) => new Set(list.filter((c) => c.verified || c.official).map((c) => sid(c._id)));
const liftedRank = (p: IFeedPost, now: number, verified: Set<string>, lift = VERIFIED_LIFT) => rank(p, now) * (verified.has(sid(p.communityId)) ? lift : 1);

function rank(p: IFeedPost, now: number) {
  const engagement = 1 + Math.max(0, p.upCount) + p.commentCount * 0.5;
  const media = p.media.some((m) => m.kind === "video") ? 1.8 : p.media.length ? 1.5 : 0.6;
  return (engagement * media) / Math.pow((now - p.createdAt.getTime()) / HOUR + 2, 1.3);
}

/**
 * Text-only posts never open the feed and come at most one in four: each waits until at least three posts with
 * pictures or a video have gone by since the last one (they still all show, at the end if they run out).
 * Deterministic, so pages still line up.
 */
function spaceOutText(ranked: IFeedPost[]): IFeedPost[] {
  const out: IFeedPost[] = [];
  const waiting: IFeedPost[] = [];
  let sinceText = 0;
  for (const p of ranked) {
    if (!p.media.length) {
      waiting.push(p);
    } else {
      out.push(p);
      sinceText++;
    }
    if (sinceText >= 3 && waiting.length) {
      out.push(waiting.shift()!);
      sinceText = 0;
    }
  }
  return [...out, ...waiting];
}

/**
 * Variety: never more than two in a row from the same community or the same person, so one busy community (or one
 * keen poster) can't fill the screen. Ones that would make a third wait for the next gap. Deterministic.
 */
function spreadOut(ranked: IFeedPost[]): IFeedPost[] {
  const out: IFeedPost[] = [];
  const waiting: IFeedPost[] = [];
  const third = (p: IFeedPost) => {
    const [a, b] = [out[out.length - 1], out[out.length - 2]];
    if (!a || !b) return false;
    const c = sid(p.communityId);
    const u = sid(p.authorId);
    return (sid(a.communityId) === c && sid(b.communityId) === c) || (sid(a.authorId) === u && sid(b.authorId) === u);
  };
  for (const p of ranked) {
    // something held back that fits now goes first
    const i = waiting.findIndex((w) => !third(w));
    if (i >= 0) out.push(...waiting.splice(i, 1));
    if (third(p)) waiting.push(p);
    else out.push(p);
  }
  return [...out, ...waiting];
}

/** shown before (on an earlier visit): this far down, so what's new comes first */
const SEEN_SINK = 0.25;
/** your interests: this much higher */
const INTEREST_LIFT = 1.2;

/** What Home or Reels showed this person before this visit began (`before`), for the last week. */
async function seenBefore(userId: Types.ObjectId, where: "home" | "reels", before: number): Promise<Set<string>> {
  const rows = await FeedSeen.find({ userId, where, at: { $lt: new Date(before) } }).select("postId").limit(5000).lean<{ postId: Types.ObjectId }[]>();
  return new Set(rows.map((r) => sid(r.postId)));
}

/** Note what this page showed (after the answer has gone, never in its way). */
function noteSeen(userId: Types.ObjectId, where: "home" | "reels", postIds: Types.ObjectId[]) {
  if (!postIds.length) return;
  const at = new Date();
  const write = () => FeedSeen.bulkWrite(postIds.map((postId) => ({ updateOne: { filter: { userId, where, postId }, update: { $setOnInsert: { userId, where, postId, at } }, upsert: true } })), { ordered: false }).then(() => undefined, () => undefined);
  try {
    after(write);
  } catch {
    void write();
  }
}

/** after how many of your own posts a suggested one comes in */
const SUGGEST_EVERY = 5;

/**
 * Posts from your communities, best first (see rank), a page at a time, with suggested posts from public
 * communities you're not in mixed in: one after every SUGGEST_EVERY of yours, then only suggestions once yours run
 * out, so the feed keeps going. Suggestions are what's taking off (the same rank: recent votes and comments), with
 * pictures and video first; never from private communities, people you've hidden, or a community whose points
 * minimum you can't meet yet. Each appears once (marked `trending`, shown with Join).
 */
/**
 * Reels: pictures and videos only, one after another, full screen. Mostly videos, with a photo in every few; text posts
 * never, and nothing explicit or 18+. From your communities, then what's taking off elsewhere. `start`: the post they
 * tapped comes first.
 */
/** What reels may show: not 18+ or explicit, with Posts on, public or your own. */
// (public ones you're not in: never one Klique has restricted or suspended, as in Discover; yours still show)
const reelCommunities = (mineIds: Types.ObjectId[]): QueryFilter<ICommunity> => ({ adult: { $ne: true }, explicit: { $ne: true }, feedPolicy: { $in: ["admins", "members"] }, $or: [{ _id: { $in: mineIds } }, { privacy: "public", ...listedFilter() }] });

const REELS_SETTING = "reelsEnabled";
const recentVideos = () => ({ "media.kind": "video" as const, explicit: { $ne: true }, spoiler: { $ne: true }, hiddenAt: null, createdAt: { $gte: new Date(Date.now() - 30 * 24 * HOUR) } });

/** Klique's own switch for reels: off until the team decides there's enough on the app. Tapping a post then just opens it. */
export async function reelsSetting(): Promise<{ on: boolean; recentVideos: number }> {
  const [row, videos] = await Promise.all([AppSetting.findById(REELS_SETTING).lean<{ value?: unknown }>(), FeedPost.countDocuments(recentVideos())]);
  return { on: row?.value === true, recentVideos: videos };
}

export async function setReelsSetting(on: boolean) {
  await AppSetting.updateOne({ _id: REELS_SETTING }, { $set: { value: on } }, { upsert: true });
  return reelsSetting();
}

/** Reels are always on now (Dec 2026): the team's old switch and the "enough videos" check are gone. Kept as a no-op for the routes. */
export async function assertReelsOn() {}

/** Do posts open in reels for this person? Always (Dec 2026): tapping a picture or video opens the viewer. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function reelsReady(_viewer: IUser): Promise<{ ready: boolean; on: boolean }> {
  return { ready: true, on: true };
}

export async function reelsFeed(viewer: IUser, page: number, at?: number, start?: string): Promise<{ items: FeedPostDTO[]; page: number; hasMore: boolean; at: number }> {
  const mine = await Membership.find({ userId: viewer._id, subcommunityId: null, status: "active" }).select("communityId").lean<Pick<IMembership, "communityId">[]>();
  const mineIds = mine.map((m) => m.communityId);
  const [communities, hidden] = await Promise.all([
    Community.find(reelCommunities(mineIds)).sort({ verified: -1, official: -1 }).select("_id verified official interest").limit(800).lean<RankedCommunity[]>(),
    hiddenUserIds(viewer._id),
  ]);
  const now = at && at <= Date.now() && at > Date.now() - 24 * HOUR ? at : Date.now();
  const rows = await FeedPost.find({ communityId: { $in: communities.map((c) => c._id) }, "media.0": { $exists: true }, explicit: { $ne: true }, spoiler: { $ne: true }, hiddenAt: null, createdAt: { $gte: new Date(now - 90 * 24 * HOUR), $lte: new Date(now) }, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) }).select(RANK_FIELDS).sort({ createdAt: -1 }).limit(500).lean<IFeedPost[]>();
  const yours = new Set(mineIds.map(sid));
  const lifted = verifiedSet(communities);
  // already shown on an earlier visit: further down; your interests: a little higher
  const seen = await seenBefore(viewer._id, "reels", now);
  const liked = interestsOf(communities, viewer);
  const score = (p: IFeedPost) => (liftedRank(p, now, lifted, VERIFIED_SUGGEST_LIFT) + (yours.has(sid(p.communityId)) ? 1 : 0)) * (seen.has(sid(p._id)) ? SEEN_SINK : 1) * (liked.has(sid(p.communityId)) ? INTEREST_LIFT : 1);
  const byScore = (a: IFeedPost, b: IFeedPost) => score(b) - score(a) || (sid(b._id) > sid(a._id) ? 1 : -1);
  const videos = spreadOut(rows.filter((p) => p.media.some((m) => m.kind === "video")).sort(byScore));
  const photos = spreadOut(rows.filter((p) => !p.media.some((m) => m.kind === "video")).sort(byScore));
  // three videos, then a photo; whichever runs out, the other carries on
  const mixed: IFeedPost[] = [];
  for (let v = 0, ph = 0; v < videos.length || ph < photos.length; ) {
    for (let n = 0; n < 3 && v < videos.length; n++) mixed.push(videos[v++]);
    if (ph < photos.length) mixed.push(photos[ph++]);
  }
  // the post they tapped comes first if they may see it, even from a community reels leave out (their own 18+ one)
  const startRow = start && Types.ObjectId.isValid(start) ? await FeedPost.findOne({ _id: start, "media.0": { $exists: true }, hiddenAt: null, explicit: { $ne: true }, spoiler: { $ne: true } }).select(RANK_FIELDS).lean<IFeedPost>() : null;
  const tapped = startRow && (await Community.exists({ _id: startRow.communityId, explicit: { $ne: true }, $or: [{ _id: { $in: mineIds } }, { privacy: "public", adult: { $ne: true } }] })) ? startRow : null;
  const ordered = tapped ? [tapped, ...mixed.filter((p) => sid(p._id) !== sid(tapped._id))] : mixed;
  const slice = await fullPosts(ordered.slice((page - 1) * PAGE, page * PAGE));
  noteSeen(viewer._id, "reels", slice.map((p) => p._id));
  return { items: await toPosts(slice, viewer), page, hasMore: ordered.length > page * PAGE, at: now };
}

export async function homeFeed(viewer: IUser, page: number, at?: number): Promise<{ items: HomeFeedItem[]; page: number; hasMore: boolean; at: number }> {
  const mine = await Membership.find({ userId: viewer._id, subcommunityId: null, status: "active" }).select("communityId").lean<Pick<IMembership, "communityId">[]>();
  const mineIds = mine.map((m) => m.communityId);
  const [open, hidden, elsewhere] = await Promise.all([
    // 18+ communities' posts stay inside them
    Community.find({ _id: { $in: mineIds }, feedPolicy: { $in: ["admins", "members"] }, adult: { $ne: true } }).select("_id verified official interest").lean<RankedCommunity[]>(),
    hiddenUserIds(viewer._id),
    // verified ones first, so a long list never leaves them out
    // (never one Klique has restricted or suspended: they're kept out of browsing, as in Discover)
    Community.find({ _id: { $nin: mineIds }, privacy: "public", ...listedFilter(), feedPolicy: { $in: ["admins", "members"] }, $or: [{ minPointsJoin: { $exists: false } }, { minPointsJoin: { $lte: viewer.points ?? 0 } }] }).sort({ verified: -1, official: -1 }).select("_id verified official interest").limit(500).lean<RankedCommunity[]>(),
  ]);
  const lifted = verifiedSet([...open, ...elsewhere]);
  const liked = interestsOf([...open, ...elsewhere], viewer);
  // later pages rank as of page 1 and leave out what was posted since, so the pages line up
  const now = at && at <= Date.now() && at > Date.now() - 24 * HOUR ? at : Date.now();
  const notHidden = { hiddenAt: null, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) };
  // (what you saw on an earlier visit is asked for at the same time)
  const [pool, suggestions, seen] = await Promise.all([
    open.length ? FeedPost.find({ communityId: { $in: open.map((c) => c._id) }, createdAt: { $gte: new Date(now - 60 * 24 * HOUR), $lte: new Date(now) }, ...notHidden }).select(RANK_FIELDS).sort({ createdAt: -1 }).limit(400).lean<IFeedPost[]>() : [],
    elsewhere.length ? FeedPost.find({ communityId: { $in: elsewhere.map((c) => c._id) }, createdAt: { $gte: new Date(now - 14 * 24 * HOUR), $lte: new Date(now) }, ...notHidden }).select(RANK_FIELDS).sort({ createdAt: -1 }).limit(200).lean<IFeedPost[]>() : [],
    seenBefore(viewer._id, "home", now),
  ]);
  // ties broken by id, so every page sees the same order and pages never overlap
  const idOrder = (a: IFeedPost, b: IFeedPost) => (sid(b._id) > sid(a._id) ? 1 : sid(b._id) < sid(a._id) ? -1 : 0);
  // shown on an earlier visit: further down (what's new comes first); your interests: a little higher
  const adjust = (p: IFeedPost) => (seen.has(sid(p._id)) ? SEEN_SINK : 1) * (liked.has(sid(p.communityId)) ? INTEREST_LIFT : 1);
  const homeRank = (p: IFeedPost, lift?: number) => liftedRank(p, now, lifted, lift) * adjust(p);
  pool.sort((a, b) => homeRank(b) - homeRank(a) || idOrder(a, b));
  // what's taking off, pictures and video first
  suggestions.sort((a, b) => Number(b.media.length > 0) - Number(a.media.length > 0) || homeRank(b, VERIFIED_SUGGEST_LIFT) - homeRank(a, VERIFIED_SUGGEST_LIFT) || idOrder(a, b));

  // yours with a suggestion after every few, then suggestions only (the same order every time, so pages line up)
  const merged: { post: IFeedPost; trending: boolean }[] = [];
  let s = 0;
  spaceOutText(spreadOut(pool)).forEach((p, i) => {
    merged.push({ post: p, trending: false });
    if ((i + 1) % SUGGEST_EVERY === 0 && s < suggestions.length) merged.push({ post: suggestions[s++], trending: true });
  });
  while (s < suggestions.length) merged.push({ post: suggestions[s++], trending: true });

  const slice = merged.slice((page - 1) * PAGE, page * PAGE);
  noteSeen(viewer._id, "home", slice.map((x) => x.post._id));
  const dtos = await toPosts(await fullPosts(slice.map((x) => x.post)), viewer);
  const byId = new Map(dtos.map((d) => [d.id, d]));
  const items: HomeFeedItem[] = slice.flatMap((x) => (byId.has(sid(x.post._id)) ? [{ post: byId.get(sid(x.post._id))!, trending: x.trending }] : []));
  return { items, page, hasMore: merged.length > page * PAGE, at: now };
}

/**
 * Home's Popular tab: the posts with the most love and comments (a comment counts double) from the last day or week,
 * in your communities and public ones (never 18+ or explicit), text posts included. Ranked once per `at`, so pages
 * line up while you scroll.
 */
export async function popularFeed(viewer: IUser, page: number, range: "auto" | "today" | "week", at?: number): Promise<{ items: HomeFeedItem[]; page: number; hasMore: boolean; at: number }> {
  // no choice to make: today's, unless today has fewer than 5 popular posts (then the last 7 days)
  if (range === "auto") {
    const today = await popularFeed(viewer, 1, "today", at);
    const week = today.items.length < 5 && !today.hasMore;
    return week ? popularFeed(viewer, page, "week", at) : page === 1 ? today : popularFeed(viewer, page, "today", at);
  }
  const mine = await Membership.find({ userId: viewer._id, subcommunityId: null, status: "active" }).select("communityId").lean<Pick<IMembership, "communityId">[]>();
  const mineIds = mine.map((m) => m.communityId);
  const [open, hidden, elsewhere] = await Promise.all([
    Community.find({ _id: { $in: mineIds }, feedPolicy: { $in: ["admins", "members"] }, adult: { $ne: true }, explicit: { $ne: true } }).select("_id").lean<{ _id: Types.ObjectId }[]>(),
    hiddenUserIds(viewer._id),
    Community.find({ _id: { $nin: mineIds }, privacy: "public", ...listedFilter(), adult: { $ne: true }, explicit: { $ne: true }, feedPolicy: { $in: ["admins", "members"] } }).select("_id").limit(1000).lean<{ _id: Types.ObjectId }[]>(),
  ]);
  const now = at && at <= Date.now() && at > Date.now() - 24 * HOUR ? at : Date.now();
  const since = new Date(now - (range === "today" ? 24 : 7 * 24) * HOUR);
  const ids = [...open, ...elsewhere].map((c) => c._id);
  if (!ids.length) return { items: [], page, hasMore: false, at: now };
  const rows = await FeedPost.aggregate<{ _id: Types.ObjectId }>([
    { $match: { communityId: { $in: ids }, createdAt: { $gte: since, $lte: new Date(now) }, hiddenAt: null, explicit: { $ne: true }, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) } },
    { $addFields: { popular: { $add: ["$upCount", { $multiply: [2, "$commentCount"] }] } } },
    { $match: { popular: { $gt: 0 } } },
    { $sort: { popular: -1, _id: -1 } },
    { $skip: (page - 1) * PAGE },
    { $limit: PAGE + 1 },
    { $project: { _id: 1 } },
  ]);
  const order = rows.slice(0, PAGE).map((r) => r._id);
  const full = await FeedPost.find({ _id: { $in: order } }).lean<IFeedPost[]>();
  const byId = new Map(full.map((p) => [sid(p._id), p]));
  const dtos = await toPosts(order.flatMap((id) => (byId.has(sid(id)) ? [byId.get(sid(id))!] : [])), viewer);
  return { items: dtos.map((post) => ({ post, trending: false })), page, hasMore: rows.length > PAGE, at: now };
}

/** Post cards for any list of posts (the tag pages use it). */
export const feedCards = (rows: IFeedPost[], viewer: IUser | null) => toPosts(rows, viewer);

/** Who loved a post (newest first). Anyone who can see the post. */
export async function whoLoved(viewer: IUser | null, space: Space, access: SpaceAccess, postId: string): Promise<WhoReactedDTO> {
  assertFeed(space);
  assertCanView(access, "this post");
  const p = await loadPost(space, postId);
  const hidden = await hiddenUserIds(viewer?._id ?? null);
  const rows = await FeedVote.find({ postId: p._id, value: 1, ...(hidden.length ? { userId: { $nin: hidden } } : {}) }).sort({ createdAt: -1 }).limit(200).select("userId").lean<{ userId: Types.ObjectId }[]>();
  const people = await loadBriefs(rows.map((r) => r.userId));
  return { items: rows.flatMap((r) => (people.get(sid(r.userId)) ? [{ user: people.get(sid(r.userId))! }] : [])), total: Math.max(0, p.upCount) };
}

/** Who reacted to a comment, and with what (newest first). */
export async function whoReactedToComment(viewer: IUser | null, space: Space, access: SpaceAccess, postId: string, commentId: string): Promise<WhoReactedDTO> {
  assertFeed(space);
  assertCanView(access, "this post");
  const p = await loadPost(space, postId);
  const c = await loadComment(sid(p._id), commentId);
  const hidden = await hiddenUserIds(viewer?._id ?? null);
  const { Reaction } = await import("../models/Reaction");
  const rows = await Reaction.find({ targetType: "feedComment", targetId: c._id, ...(hidden.length ? { userId: { $nin: hidden } } : {}) }).sort({ _id: -1 }).limit(200).select("userId kind").lean<{ userId: Types.ObjectId; kind: string }[]>();
  const people = await loadBriefs(rows.map((r) => r.userId));
  return { items: rows.flatMap((r) => (people.get(sid(r.userId)) ? [{ user: people.get(sid(r.userId))!, kind: r.kind }] : [])), total: rows.length };
}

/**
 * Views (Dec 2026, like TikTok and Instagram): the apps send the posts someone really looked at (a video watched 2
 * seconds, a picture open for 1), a few at a time. Each person counts once a day per post (signed out: per hashed
 * IP); the poster's own looks don't count. One write for the new ones, one to add them up.
 */
export async function countViews(viewer: IUser | null, ipKey: string, ids: string[]): Promise<{ counted: number }> {
  const unique = [...new Set(ids)].filter((x) => Types.ObjectId.isValid(x)).slice(0, 30);
  if (!unique.length) return { counted: 0 };
  const posts = await FeedPost.find({ _id: { $in: unique } }).select("_id authorId").lean<{ _id: Types.ObjectId; authorId: Types.ObjectId }[]>();
  const theirs = posts.filter((p) => !viewer || sid(p.authorId) !== sid(viewer._id));
  if (!theirs.length) return { counted: 0 };
  const who = viewer ? `u:${sid(viewer._id)}` : `ip:${ipKey}`;
  const at = new Date();
  const res = await PostView.bulkWrite(theirs.map((p) => ({ updateOne: { filter: { postId: p._id, who }, update: { $setOnInsert: { postId: p._id, who, at } }, upsert: true } })), { ordered: false }).catch((e: { result?: { upsertedIds?: Record<string, unknown> } }) => e?.result ?? null);
  // (two counts for the same person at the same moment: one of them clashes, the rest still count)
  const fresh = res ? Object.keys(res.upsertedIds ?? {}).map((i) => theirs[Number(i)]._id) : [];
  if (fresh.length) await FeedPost.updateMany({ _id: { $in: fresh } }, { $inc: { viewCount: 1 } });
  return { counted: fresh.length };
}

/**
 * Save a post for later, or unsave it (Dec 2026). Private: only you see your saves, nobody sees how many a post has.
 * You can save what you can see.
 */
export async function setSaved(viewer: IUser, space: Space, access: SpaceAccess, postId: string, saved: boolean): Promise<{ saved: boolean }> {
  assertFeed(space);
  assertCanView(access, "this post");
  const post = await loadPost(space, postId);
  await rateLimitShared(`save-post:${sid(viewer._id)}`, 120, 60_000);
  if (saved) await SavedPost.updateOne({ userId: viewer._id, postId: post._id }, { $setOnInsert: { userId: viewer._id, postId: post._id, at: new Date() } }, { upsert: true });
  else await SavedPost.deleteOne({ userId: viewer._id, postId: post._id });
  return { saved };
}

/**
 * Your saved posts, newest saved first, a page at a time. A post that's gone, or that you can't see any more (you left
 * its private community, you blocked its poster), quietly drops out.
 */
export async function savedPosts(viewer: IUser, page: number): Promise<Paginated<FeedPostDTO>> {
  const size = 30;
  const rows = await SavedPost.find({ userId: viewer._id }).sort({ at: -1 }).skip((page - 1) * size).limit(size + 1).lean<{ postId: Types.ObjectId }[]>();
  const ids = rows.slice(0, size).map((r) => r.postId);
  const [posts, hidden, mine] = await Promise.all([
    FeedPost.find({ _id: { $in: ids }, hiddenAt: null }).lean<IFeedPost[]>(),
    hiddenUserIds(viewer._id),
    Membership.find({ userId: viewer._id, subcommunityId: null, status: "active" }).select("communityId").lean<Pick<IMembership, "communityId">[]>(),
  ]);
  const hiddenSet = new Set(hidden.map(sid));
  const mineSet = new Set(mine.map((m) => sid(m.communityId)));
  const spaces = await Community.find({ _id: { $in: [...new Set(posts.map((p) => sid(p.communityId)))] } }).select("privacy adult explicit").lean<Pick<ICommunity, "_id" | "privacy" | "adult" | "explicit">[]>();
  const open = new Set(spaces.filter((c) => c.privacy === "public").map((c) => sid(c._id)));
  // an 18+ community they can't go into now (age, explicit content turned off): its saved posts stay out of the list
  const gated = new Set(isSiteAdmin(viewer) ? [] : spaces.filter((c) => adultGate(c, viewer)).map((c) => sid(c._id)));
  const byId = new Map(posts.map((p) => [sid(p._id), p]));
  const visible = ids.flatMap((id) => {
    const p = byId.get(sid(id));
    return p && !hiddenSet.has(sid(p.authorId)) && !gated.has(sid(p.communityId)) && (mineSet.has(sid(p.communityId)) || open.has(sid(p.communityId))) ? [p] : [];
  });
  return { items: await toPosts(visible, viewer), page, hasMore: rows.length > size };
}

/**
 * Someone deleting their account (Dec 2026, Jonah: "clean"): their posts go (with their comments, loves and files),
 * their comments on others' posts go (or stay as "Comment deleted" where replies hang under them), and their loves
 * and board likes come off the counts. Run before the account itself is removed.
 */
/** how many posts or comments are cleared at once */
const PURGE_BATCH = 20;

export async function purgeUserPosts(userId: Types.ObjectId) {
  // their posts, whole
  const posts = await FeedPost.find({ authorId: userId }).select("_id communityId media").lean<Pick<IFeedPost, "_id" | "communityId" | "media">[]>();
  // (a few at a time, so someone with thousands of posts never runs into the request's time limit)
  for (let i = 0; i < posts.length; i += PURGE_BATCH) {
    await Promise.all(
      posts.slice(i, i + PURGE_BATCH).map(async (p) => {
        const comments = await FeedComment.find({ postId: p._id }).select("_id image").lean<{ _id: Types.ObjectId; image?: string | null }[]>();
        await Promise.all([purgeReactions("feedComment", comments.map((c) => c._id)), FeedComment.deleteMany({ postId: p._id }), FeedVote.deleteMany({ postId: p._id }), FeedPost.deleteOne({ _id: p._id }), SavedPost.deleteMany({ postId: p._id })]);
        // its files, by their own keys (deleteUploads: only ours, never by listing), and its comments' pictures
        deleteUploads([...fileUrls(p), ...comments.map((c) => c.image)]);
        emitRemoved(p.communityId, "post", p._id);
      }),
    );
  }
  // their comments on other people's posts: as deleteComment does, one count off each
  const mine = await FeedComment.find({ authorId: userId, deletedAt: null }).select("_id postId parentId image").lean<Pick<IFeedComment, "_id" | "postId" | "parentId" | "image">[]>();
  for (let i = 0; i < mine.length; i += PURGE_BATCH) {
    await Promise.all(
      mine.slice(i, i + PURGE_BATCH).map(async (c) => {
        const hasReplies = !!(await FeedComment.exists({ postId: c.postId, parentId: c._id, gone: { $ne: true }, authorId: { $ne: userId } }));
        await Promise.all([
          FeedComment.updateOne({ _id: c._id }, { $set: { body: "", sticker: null, stickerUrl: null, deletedAt: new Date(), ...(hasReplies ? {} : { gone: true }) }, $unset: { image: 1 } }),
          FeedPost.updateOne({ _id: c.postId, commentCount: { $gt: 0 } }, { $inc: { commentCount: -1 } }),
          Promise.resolve(deleteUploads([c.image])),
          purgeReactions("feedComment", [c._id]),
        ]);
      }),
    );
  }
  // their loves: off each post's count
  const votes = await FeedVote.find({ userId }).select("postId value").lean<{ postId: Types.ObjectId; value: 1 | -1 }[]>();
  if (votes.length) {
    await FeedPost.bulkWrite(votes.map((v) => ({ updateOne: { filter: { _id: v.postId, [v.value === 1 ? "upCount" : "downCount"]: { $gt: 0 } }, update: { $inc: v.value === 1 ? { upCount: -1 } : { downCount: -1 } } } })), { ordered: false }).catch(() => undefined);
    await FeedVote.deleteMany({ userId });
  }
  // their board likes: off each post's or comment's count
  const { Topic, TopicComment, TopicLike } = await import("../models/Topic");
  const likes = await TopicLike.find({ userId }).select("targetType targetId").lean<{ targetType: "topic" | "comment"; targetId: Types.ObjectId }[]>();
  const onTopics = likes.filter((l) => l.targetType === "topic").map((l) => l.targetId);
  const onComments = likes.filter((l) => l.targetType === "comment").map((l) => l.targetId);
  await Promise.all([
    onTopics.length ? Topic.updateMany({ _id: { $in: onTopics }, likeCount: { $gt: 0 } }, { $inc: { likeCount: -1 } }) : null,
    onComments.length ? TopicComment.updateMany({ _id: { $in: onComments }, likeCount: { $gt: 0 } }, { $inc: { likeCount: -1 } }) : null,
  ]);
  await TopicLike.deleteMany({ userId });
}
