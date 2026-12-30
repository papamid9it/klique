import { liveOwnEmbeds } from "./link-previews.service";
import { Types } from "mongoose";
import { pendingFor, previewsLater, relinked } from "./link-previews.service";
import { boardsOn } from "../policies/features";
import { withoutAdult } from "../policies/adult";
import { deleteUploads } from "./media.service";
import type { z } from "zod";
import type { Paginated, TopicCommentDTO, TopicDTO, TopicDetailDTO, WhoReactedDTO } from "@/lib/types";
import { ApiError, badRequest, forbidden, notFound } from "../http/errors";
import { rateLimit, rateLimitShared } from "../http/rate-limit";
import { Community, type ICommunity } from "../models/Community";
import { Membership, type IMembership } from "../models/Membership";
import { Board, Topic, TopicComment, TopicFollow, TopicLike, type ITopic, type ITopicComment } from "../models/Topic";
import { deleteTopicThread, ensureTopicThread, listMessages, purgeUserBoardComments, syncTopicThread } from "./channels.service";
import { stripFormat } from "@/lib/textFormat";
import { assertCanPost, assertCanView, assertNotPostBanned, assertNotTimedOut, outranks, postBanOf, type Space, type SpaceAccess } from "../policies/access";
import { loadBriefs } from "../serializers";
import type { commentCreateSchema, commentUpdateSchema, topicCreateSchema, topicListQuery, topicUpdateSchema } from "../validators/schemas";
import { ensureBoards, resolveBoard, canPostIn } from "./boards.service";
import { LIMITS, TRENDING_MIN_COMMENTS } from "@/lib/constants";
import { emitRemoved, emitTopic } from "./realtime";
import { blockedEitherWay, hiddenUserIds } from "./blocks";
import { escapeRegex, sid, topicFileUrls } from "./helpers";
import type { IUser } from "../models/User";
import { awardPointsLater } from "./points.service";
import { notify, notifyReaction, withdrawReaction } from "./push.service";
import { isSiteAdmin } from "../policies/hosting";
import { logModDelete } from "./admin-audit";
import { checkAutoMod } from "./automod.service";

const PAGE = 10;
type Role = IMembership["role"];
const isManager = (r?: Role) => r === "owner" || r === "admin";
/** a manager outranks everyone below them; a plain member (no row) is outranked by any manager */
const outranksAuthor = (actor: Role | null, target?: Role) => isManager(actor ?? undefined) && (target === undefined || outranks(actor, target));

/** Topics belong to a community (not to its groups). */
function assertCommunity(space: Space) {
  if (space.sub) throw notFound("Topics live in the community, not in a group.");
  if (!boardsOn(space.community)) throw notFound("This community doesn't have a board.");
}

/* ------------------------------------------------------------------ */
/* Serialisation                                                       */
/* ------------------------------------------------------------------ */

/**
 * Turns topic rows into DTOs in a handful of batched queries. Works for one community's board and for
 * the mixed home feed: the viewer's role is looked up per community, so permissions are always the real ones.
 */
async function toTopics(rows: ITopic[], viewer: IUser | null): Promise<TopicDTO[]> {
  const siteAdmin = !!viewer && isSiteAdmin(viewer);
  if (!rows.length) return [];
  const communityIds = [...new Set(rows.map((r) => sid(r.communityId)))];
  const boardIds = [...new Set(rows.flatMap((r) => (r.boardId ? [sid(r.boardId)] : [])))];
  const [authors, communities, liked, roles, authorRoles, boards, follows] = await Promise.all([
    loadBriefs(rows.map((r) => r.authorId)),
    Community.find({ _id: { $in: communityIds } }).select("slug name interest coverImage postTags").lean<Pick<ICommunity, "_id" | "slug" | "name" | "interest" | "coverImage" | "postTags">[]>(),
    viewer ? TopicLike.find({ userId: viewer._id, targetType: "topic", targetId: { $in: rows.map((r) => r._id) } }).select("targetId").lean<{ targetId: Types.ObjectId }[]>() : [],
    viewer ? Membership.find({ userId: viewer._id, communityId: { $in: communityIds }, subcommunityId: null, status: "active" }).select("communityId role status postBan").lean<Pick<IMembership, "communityId" | "role" | "status" | "postBan">[]>() : [],
    Membership.find({ communityId: { $in: communityIds }, subcommunityId: null, status: "active", userId: { $in: rows.map((r) => r.authorId) } }).select("communityId userId role").lean<Pick<IMembership, "communityId" | "userId" | "role">[]>(),
    boardIds.length ? Board.find({ _id: { $in: boardIds } }).select("slug name").lean<{ _id: Types.ObjectId; slug: string; name: string }[]>() : [],
    viewer ? TopicFollow.find({ userId: viewer._id, topicId: { $in: rows.map((r) => r._id) } }).select("topicId").lean<{ topicId: Types.ObjectId }[]>() : [],
  ]);
  const followed = new Set(follows.map((f) => sid(f.topicId)));
  const boardById = new Map(boards.map((b) => [sid(b._id), b]));
  const likedSet = new Set(liked.map((l) => sid(l.targetId)));
  const roleIn = new Map(roles.map((m) => [sid(m.communityId), m.role]));
  const stoppedIn = new Set(roles.filter((m) => postBanOf(m)).map((m) => sid(m.communityId)));
  const authorRole = new Map(authorRoles.map((m) => [`${sid(m.communityId)}:${sid(m.userId)}`, m.role]));
  const byCommunity = new Map(communities.map((c) => [sid(c._id), c]));
  const me = viewer ? sid(viewer._id) : "";
  // "Delete messages" (Dec 2026): a page of one community's board posts
  const { removableBy } = await import("./roles.service");
  const removable = communityIds.length === 1 ? await removableBy(rows[0].communityId, viewer?._id, rows.map((r) => r.authorId)) : () => false;

  return liveOwnEmbeds(rows.flatMap((t) => {
    const author = authors.get(sid(t.authorId));
    const c = byCommunity.get(sid(t.communityId));
    if (!author || !c) return [];
    const role = roleIn.get(sid(t.communityId));
    const member = role !== undefined;
    const mine = !!me && sid(t.authorId) === me;
    const target = authorRole.get(`${sid(t.communityId)}:${sid(t.authorId)}`);
    const moderator = isManager(role);
    // its community tag as the community has it now (renamed: the new name; removed: none)
    const tag = t.tagId ? c.postTags?.find((g) => sid(g._id) === sid(t.tagId!)) : undefined;
    return [
      {
        id: sid(t._id),
        board: (() => {
          const b = t.boardId ? boardById.get(sid(t.boardId)) : undefined;
          return b ? { id: sid(b._id), slug: b.slug, name: b.name } : { id: "", slug: "topics", name: "Topics" };
        })(),
        title: t.title,
        body: t.body,
        ...(t.embeds ? { embeds: t.embeds } : {}),
        ...(t.embedsPending ? { embedsPending: true } : {}),
        media: t.media?.length ? t.media.map((m) => ({ kind: m.kind, url: m.url, poster: m.poster ?? null })) : t.imageUrl ? [{ kind: "image" as const, url: t.imageUrl, poster: null }] : [],
        pinned: t.pinned,
        locked: t.locked,
        likeCount: t.likeCount,
        commentCount: t.commentCount,
        tags: t.tags ?? [],
        postTag: tag ? { id: sid(tag._id), name: tag.name, color: tag.color } : null,
        liked: likedSet.has(sid(t._id)),
        following: followed.has(sid(t._id)),
        createdAt: t.createdAt.toISOString(),
        editedAt: t.editedAt ? t.editedAt.toISOString() : null,
        lastActivityAt: t.lastActivityAt.toISOString(),
        author,
        community: { id: sid(c._id), slug: c.slug, name: c.name, interest: c.interest, coverImage: c.coverImage ?? null },
        // authors edit their own; owners/admins may also edit anyone they outrank
        canEdit: (mine && member) || (moderator && target !== undefined && outranks(role ?? null, target)),
        canDelete: mine || siteAdmin || (moderator && (target === undefined || outranks(role ?? null, target))) || removable(t.authorId),
        canModerate: moderator,
        canLike: member,
        canComment: member && !stoppedIn.has(sid(t.communityId)) && (!t.locked || moderator),
      },
    ];
  }));
}

async function toComments(rows: ITopicComment[], viewer: IUser | null, topic: TopicDTO): Promise<TopicCommentDTO[]> {
  if (!rows.length) return [];
  const [authors, liked, authorRoles, myM] = await Promise.all([
    loadBriefs(rows.map((r) => r.authorId)),
    viewer ? TopicLike.find({ userId: viewer._id, targetType: "comment", targetId: { $in: rows.map((r) => r._id) } }).select("targetId").lean<{ targetId: Types.ObjectId }[]>() : [],
    topic.canModerate
      ? Membership.find({ communityId: topic.community.id, subcommunityId: null, status: "active", userId: { $in: rows.map((r) => r.authorId) } }).select("userId role").lean<Pick<IMembership, "userId" | "role">[]>()
      : [],
    viewer && topic.canModerate ? Membership.findOne({ communityId: topic.community.id, subcommunityId: null, status: "active", userId: viewer._id }).select("role").lean<Pick<IMembership, "role">>() : null,
  ]);
  const myRole = myM?.role ?? null;
  const likedSet = new Set(liked.map((l) => sid(l.targetId)));
  const roleOf = new Map(authorRoles.map((m) => [sid(m.userId), m.role]));
  const me = viewer ? sid(viewer._id) : "";
  const removable = await (await import("./roles.service")).removableBy(topic.community.id, viewer?._id, rows.map((r) => r.authorId));
  return liveOwnEmbeds(rows.flatMap((c) => {
    const author = authors.get(sid(c.authorId));
    if (!author) return [];
    const mine = !!me && sid(c.authorId) === me;
    const gone = !!c.deletedAt;
    return [
      {
        id: sid(c._id),
        topicId: sid(c.topicId),
        parentId: c.parentId ? sid(c.parentId) : null,
        body: gone ? "" : c.body,
        ...(c.embeds && !gone ? { embeds: c.embeds } : {}),
        ...(c.embedsPending && !gone ? { embedsPending: true } : {}),
        likeCount: gone ? 0 : c.likeCount,
        liked: !gone && likedSet.has(sid(c._id)),
        deleted: gone,
        createdAt: c.createdAt.toISOString(),
        editedAt: gone || !c.editedAt ? null : c.editedAt.toISOString(),
        author,
        canEdit: !gone && ((mine && topic.canComment) || (topic.canModerate && outranksAuthor(myRole, roleOf.get(sid(c.authorId))))),
        // owners/admins may edit and remove comments from anyone they outrank (the server re-checks rank)
        canDelete: !gone && (mine || (!!viewer && isSiteAdmin(viewer)) || (topic.canModerate && outranksAuthor(myRole, roleOf.get(sid(c.authorId)))) || removable(c.authorId)),
      },
    ];
  }));
}

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

type ListQuery = z.infer<typeof topicListQuery>;

export async function listTopics(viewer: IUser | null, space: Space, access: SpaceAccess, q: ListQuery): Promise<Paginated<TopicDTO>> {
  assertCommunity(space);
  assertCanView(access, "topics");
  const [hidden, boards] = await Promise.all([hiddenUserIds(viewer?._id ?? null), ensureBoards(space, space.community.ownerId)]);
  const match: Record<string, unknown> = { communityId: space.community._id };
  if (q.board) {
    const b = boards.find((x) => x.slug === q.board);
    if (!b) throw notFound("That board doesn't exist.");
    match.boardId = b._id;
  }
  if (hidden.length) match.authorId = { $nin: hidden };
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), "i");
    match.$or = [{ title: rx }, { body: rx }, { tags: q.q.toLowerCase() }];
  }
  // a community tag (its id), or an older post's typed tag
  if (q.tag) {
    if (/^[a-f0-9]{24}$/.test(q.tag)) match.tagId = new Types.ObjectId(q.tag);
    else match.tags = q.tag;
  }
  // "Mine": only your own posts (signed out: none)
  if (q.mine) match.authorId = viewer ? viewer._id : null;
  // "Following": only the posts you follow (signed out: none)
  if (q.following) {
    const ids = viewer ? (await TopicFollow.find({ userId: viewer._id }).select("topicId").lean<{ topicId: Types.ObjectId }[]>()).map((x) => x.topicId) : [];
    match._id = { $in: ids };
  }
  const skip = (q.page - 1) * PAGE;
  let rows: ITopic[];
  if (q.sort === "hot") {
    // Reddit-ish: engagement divided by age, so fresh and well-liked topics rise and old ones sink.
    const now = Date.now();
    rows = await Topic.aggregate<ITopic>([
      { $match: match },
      {
        $addFields: {
          hot: {
            $divide: [
              { $add: ["$likeCount", { $multiply: ["$commentCount", 2] }, 1] },
              { $pow: [{ $add: [{ $divide: [{ $subtract: [new Date(now), "$createdAt"] }, 3_600_000] }, 2] }, 1.4] },
            ],
          },
        },
      },
      { $sort: { pinned: -1, hot: -1, _id: -1 } },
      { $skip: skip },
      { $limit: PAGE + 1 },
    ]);
  } else {
    const sort: Record<string, 1 | -1> =
      q.sort === "top" ? { pinned: -1, likeCount: -1, createdAt: -1, _id: -1 } : q.sort === "active" ? { pinned: -1, lastActivityAt: -1, _id: -1 } : { pinned: -1, createdAt: -1, _id: -1 };
    rows = await Topic.find(match).sort(sort).skip(skip).limit(PAGE + 1).lean<ITopic[]>();
  }
  return { items: await toTopics(rows.slice(0, PAGE), viewer), page: q.page, hasMore: rows.length > PAGE };
}

/** Topics from the communities you belong to, newest first: the home feed mixes these with events. */
export async function topicFeed(viewer: IUser, limit = 8): Promise<TopicDTO[]> {
  const mine = await Membership.find({ userId: viewer._id, subcommunityId: null, status: "active" }).select("communityId").lean<Pick<IMembership, "communityId">[]>();
  if (!mine.length) return [];
  const hidden = await hiddenUserIds(viewer._id);
  // 18+ communities' topics stay inside them
  // 18+ ones, and ones with their board switched off
  const boardless = await Community.find({ _id: { $in: mine.map((m) => m.communityId) }, boardsOff: true }).distinct("_id");
  const rows = await Topic.find({ communityId: { $in: await withoutAdult(mine.map((m) => m.communityId)), $nin: boardless }, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean<ITopic[]>();
  return toTopics(rows, viewer);
}

/**
 * Home "trending": topics with at least TRENDING_MIN_COMMENTS comments and recent activity, most commented first.
 * Only topics the viewer may see (public communities, or ones they belong to). An empty list means "show nothing".
 */
export async function trendingTopics(viewer: IUser | null, limit = 5): Promise<TopicDTO[]> {
  const since = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000);
  const hidden = await hiddenUserIds(viewer?._id ?? null);
  const pool = await Topic.find({ commentCount: { $gte: TRENDING_MIN_COMMENTS }, lastActivityAt: { $gte: since }, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) })
    .sort({ commentCount: -1, lastActivityAt: -1 })
    .limit(limit * 4)
    .lean<ITopic[]>();
  if (!pool.length) return [];
  const ids = await withoutAdult([...new Set(pool.map((t) => sid(t.communityId)))]);
  const [communities, mine] = await Promise.all([
    Community.find({ _id: { $in: ids }, boardsOff: { $ne: true } }).select("privacy").lean<Pick<ICommunity, "_id" | "privacy">[]>(),
    viewer ? Membership.find({ userId: viewer._id, communityId: { $in: ids }, subcommunityId: null, status: "active" }).select("communityId").lean<Pick<IMembership, "communityId">[]>() : [],
  ]);
  const member = new Set(mine.map((m) => sid(m.communityId)));
  const open = new Set(communities.filter((c) => c.privacy === "public" || member.has(sid(c._id))).map((c) => sid(c._id)));
  return toTopics(pool.filter((t) => open.has(sid(t.communityId))).slice(0, limit), viewer);
}

async function loadTopic(space: Space, topicId: string): Promise<ITopic> {
  if (!Types.ObjectId.isValid(topicId)) throw notFound("That topic is gone.");
  const t = await Topic.findOne({ _id: topicId, communityId: space.community._id }).lean<ITopic>();
  if (!t) throw notFound("That topic is gone.");
  return t;
}

/** One post, its chat (made on first open; see ensureTopicThread) and the chat's newest page, so it opens in one go. */
export async function getTopic(viewer: IUser | null, space: Space, access: SpaceAccess, topicId: string): Promise<TopicDetailDTO> {
  assertCommunity(space);
  assertCanView(access, "this topic");
  const row = await loadTopic(space, topicId);
  // the post's details and its thread don't need each other: fetched side by side
  const [[topic], thread] = await Promise.all([toTopics([row], viewer), ensureTopicThread(viewer, access, row)]);
  if (!topic) throw notFound("That topic is gone.");
  return { topic, thread, messages: await listMessages(viewer, space, access, thread.slug, {}) };
}

/** "Hot sauce", "Lagos " → "hot sauce", "lagos": short, lowercase, at most three, no repeats. */
const cleanTags = (tags: string[] | undefined) => [...new Set((tags ?? []).map((t) => t.trim().toLowerCase().replace(/\s+/g, " ").slice(0, LIMITS.topicTag)).filter(Boolean))].slice(0, LIMITS.topicTags);

/** One of the community's tags (lib/postTags), checked; none when not given. */
function tagIdIn(space: Space, tagId: string | null | undefined): Types.ObjectId | null {
  if (!tagId) return null;
  const tag = (space.community.postTags ?? []).find((g) => sid(g._id) === tagId);
  if (!tag) throw badRequest("That tag isn't in this community any more. Pick another.");
  return tag._id;
}

/** Follow a post (hear about new replies) or stop. */
export async function setFollow(viewer: IUser, space: Space, access: SpaceAccess, topicId: string, on: boolean): Promise<{ following: boolean }> {
  assertCommunity(space);
  assertCanView(access, "this topic");
  const t = await loadTopic(space, topicId);
  // your own post you always follow (Jonah's call, Dec 2026): you hear about every reply to it
  if (!on && sid(t.authorId) === sid(viewer._id)) throw forbidden("You always follow your own posts.");
  if (on) await TopicFollow.updateOne({ topicId: t._id, userId: viewer._id }, { $setOnInsert: { topicId: t._id, userId: viewer._id } }, { upsert: true });
  else await TopicFollow.deleteOne({ topicId: t._id, userId: viewer._id });
  return { following: on };
}

/** "X tagged you in a board post", for the people tagged in it who can see the community (one line per post). */
async function tellTaggedInPost(viewer: IUser, space: Space, topicId: Types.ObjectId, boardSlug: string, text: string, only?: Types.ObjectId[]) {
  const { resolveText, whoCanSee } = await import("./tags.service");
  const tagged = only ?? (await resolveText(viewer, text)).userIds;
  const to = (await whoCanSee(space.community, tagged)).filter((id) => sid(id) !== sid(viewer._id));
  if (!to.length) return;
  const href = `/communities/${space.community.slug}?view=topics&b=${boardSlug}&t=${sid(topicId)}`;
  notify(to, { title: `${viewer.displayName} tagged you in a board post`, body: `${text.trim().slice(0, 120)} · ${space.community.name}`, data: { href } }, { actorId: viewer._id, category: "mentions", groupKey: `topic-tag:${sid(topicId)}`, many: (n) => `${n} people tagged you`, ref: `topic-tag:${sid(topicId)}` });
}

export async function createTopic(viewer: IUser, space: Space, access: SpaceAccess, input: z.infer<typeof topicCreateSchema>): Promise<TopicDTO> {
  assertCommunity(space);
  assertCanPost(access);
  assertNotPostBanned(access);
  // the same send again (a double tap, a retry on a slow connection): the post it already made, not a second one
  if (input.clientKey) {
    const again = await Topic.findOne({ communityId: space.community._id, authorId: viewer._id, clientKey: input.clientKey, createdAt: { $gte: new Date(Date.now() - 30 * 60_000) } }).lean<ITopic>();
    if (again) return (await toTopics([again], viewer))[0];
  }
  const board = await resolveBoard(space, input.board);
  await checkAutoMod(space, viewer, access, { text: `${input.title} ${input.body ?? ""}`.trim(), where: `the ${board.name} board` });
  if (!canPostIn(board, access)) throw forbidden(`Only owners and admins can post in ${board.name}.`);
  await rateLimitShared(`topic:${sid(viewer._id)}`, 10, 10 * 60_000);
  const doc = await Topic.create({ ...(input.clientKey ? { clientKey: input.clientKey } : {}), communityId: space.community._id, boardId: board._id, authorId: viewer._id, title: input.title, body: input.body ?? "", media: (input.media ?? []).map((m) => ({ kind: m.kind, url: m.url, poster: m.poster ?? null })), tags: cleanTags(input.tags), tagId: tagIdIn(space, input.tagId), ...pendingFor(input.body ?? "") });
  await TopicFollow.create({ topicId: doc._id, userId: viewer._id }); // you hear about replies to your own post
  // @name in the post tells that person, as in a reply or a feed post (Dec 2026), if they can see it; never the author
  void tellTaggedInPost(viewer, space, doc._id, board.slug, `${input.title} ${input.body ?? ""}`).catch(() => {});
  // its link previews, after it's saved (Dec 2026)
  const said = input.body ?? "";
  previewsLater(said, async (embeds) => (await Topic.updateOne({ _id: doc._id, body: said }, { $set: { embeds }, $unset: { embedsPending: 1 } })).modifiedCount > 0, () => emitTopic(space.community._id, doc._id));
  return (await toTopics([doc.toObject() as ITopic], viewer))[0];
}

export async function updateTopic(viewer: IUser, space: Space, access: SpaceAccess, topicId: string, patch: z.infer<typeof topicUpdateSchema>): Promise<TopicDTO> {
  assertCommunity(space);
  assertCanView(access, "this topic");
  const t = await loadTopic(space, topicId);
  const mine = sid(t.authorId) === sid(viewer._id);
  // timed out: their own post's words can't change until it ends (Dec 2026); a moderator tidying it still can
  if (mine && !access.canModerate) assertNotTimedOut(access);
  if (mine) assertNotPostBanned(access);
  const set: Record<string, unknown> = {};

  const touchesContent = patch.title !== undefined || patch.body !== undefined || patch.media !== undefined || patch.tags !== undefined || patch.tagId !== undefined;
  if (touchesContent) {
    // the community's auto filters on the author's own edit too (Dec 2026): nothing blocked can be edited in afterwards
    if (mine && (patch.title !== undefined || patch.body !== undefined) && (`${patch.title ?? t.title} ${patch.body ?? t.body ?? ""}`.trim() !== `${t.title} ${t.body ?? ""}`.trim())) await checkAutoMod(space, viewer, access, { text: `${patch.title ?? t.title} ${patch.body ?? t.body ?? ""}`.trim(), where: `the board (an edit)` });
    if (!(mine && access.isMember)) {
      const authorM = mine ? null : await Membership.findOne({ communityId: t.communityId, subcommunityId: null, userId: t.authorId, status: "active" }).select("role").lean<Pick<IMembership, "role">>();
      if (!access.canManage || !(authorM === null || outranks(access.role, authorM.role))) throw forbidden("You can only edit your own topics.");
    }
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.body !== undefined) set.body = patch.body;
    if (patch.tags !== undefined) set.tags = cleanTags(patch.tags);
    if (patch.tagId !== undefined) set.tagId = tagIdIn(space, patch.tagId);
    if (patch.media !== undefined) {
      set.media = patch.media.map((m) => ({ kind: m.kind, url: m.url, poster: m.poster ?? null }));
      set.imageUrl = null;
    }
    set.editedAt = new Date();
  }
  if (patch.pinned !== undefined || patch.locked !== undefined) {
    if (!access.canManage) throw forbidden("Only owners and admins can pin or lock topics.");
    if (patch.pinned !== undefined) set.pinned = patch.pinned;
    if (patch.locked !== undefined) set.locked = patch.locked;
  }
  if (touchesContent) {
    const body = (set.body as string | undefined) ?? t.body;
    const media = (set.media as unknown[] | undefined) ?? (t.media?.length ? t.media : t.imageUrl ? [t.imageUrl] : []);
    if (!body.trim() && media.length === 0) throw new ApiError(422, "Write something, or add a picture or video.", { errors: { body: "Write something, or add a picture or video" } });
  }
  if (Object.keys(set).length) {
    rateLimit(`topic-edit:${sid(viewer._id)}`, 40, 60_000);
    await Topic.updateOne({ _id: t._id }, { $set: set });
    // someone newly tagged by the edit hears about it (once: people already tagged when it was written aren't told again)
    if (mine && (patch.title !== undefined || patch.body !== undefined) && t.boardId) {
      const { resolveText } = await import("./tags.service");
      const before = new Set((await resolveText(viewer, `${t.title} ${t.body ?? ""}`)).userIds.map(sid));
      const after = await resolveText(viewer, `${(set.title as string | undefined) ?? t.title} ${(set.body as string | undefined) ?? t.body ?? ""}`);
      const added = after.userIds.filter((id) => !before.has(sid(id)));
      if (added.length) {
        const b = await Board.findById(t.boardId).select("slug").lean<{ slug: string }>();
        if (b) void tellTaggedInPost(viewer, space, t._id, b.slug, `${(set.title as string | undefined) ?? t.title} ${(set.body as string | undefined) ?? t.body ?? ""}`, added).catch(() => {});
      }
    }
    // files dropped by the edit (removed pictures/videos, or the old single image) leave storage
    if (set.media !== undefined) {
      const kept = new Set(topicFileUrls({ imageUrl: null, media: set.media as ITopic["media"] }));
      deleteUploads(topicFileUrls(t).filter((u) => u && !kept.has(u)));
    }
  }
  // new links in an edit: their previews are fetched again
  if (set.body !== undefined && relinked(t.body ?? "", set.body as string)) {
    const next = set.body as string;
    await Topic.updateOne({ _id: t._id }, pendingFor(next).embedsPending ? { $set: { embedsPending: true } } : { $set: { embeds: [] }, $unset: { embedsPending: 1 } });
    previewsLater(next, async (embeds) => (await Topic.updateOne({ _id: t._id, body: next }, { $set: { embeds }, $unset: { embedsPending: 1 } })).modifiedCount > 0, () => emitTopic(t.communityId, t._id));
  }
  const fresh = await Topic.findById(t._id).lean<ITopic>();
  if (set.locked !== undefined || set.title !== undefined) await syncTopicThread(fresh as ITopic);
  if (Object.keys(set).length) emitTopic(t.communityId, t._id);
  return (await toTopics([fresh as ITopic], viewer))[0];
}

export async function deleteTopic(viewer: IUser, space: Space, access: SpaceAccess, topicId: string) {
  assertCommunity(space);
  assertCanView(access, "this topic");
  const t = await loadTopic(space, topicId);
  const asAdmin = sid(t.authorId) !== sid(viewer._id) && isSiteAdmin(viewer);
  if (sid(t.authorId) !== sid(viewer._id) && !asAdmin) {
    await (await import("./roles.service")).assertMayRemove(access, t.communityId, t.authorId, "a board post");
  }
  await Promise.all([TopicComment.deleteMany({ topicId: t._id }), TopicLike.deleteMany({ topicId: t._id }), TopicFollow.deleteMany({ topicId: t._id }), deleteTopicThread(t._id), Topic.deleteOne({ _id: t._id })]);
  deleteUploads(topicFileUrls(t));
  emitRemoved(t.communityId, "topic", t._id);
  if (sid(t.authorId) !== sid(viewer._id)) await logModDelete(viewer, { communityId: t.communityId, authorId: t.authorId }, "topic", t._id, `Board post in ${space.community.name}: ${t.title.slice(0, 80)}`);
  return { deleted: true };
}

/* ------------------------------------------------------------------ */
/* Comments                                                            */
/* ------------------------------------------------------------------ */

async function topicForComment(space: Space, access: SpaceAccess, topicId: string) {
  assertCommunity(space);
  assertCanView(access, "this topic");
  return loadTopic(space, topicId);
}

export async function createComment(viewer: IUser, space: Space, access: SpaceAccess, topicId: string, input: z.infer<typeof commentCreateSchema>): Promise<TopicCommentDTO> {
  const t = await topicForComment(space, access, topicId);
  assertCanPost(access);
  assertNotPostBanned(access);
  if (t.locked && !access.canManage) throw forbidden("This topic is locked.");
  // a block either way with whoever posted it (Dec 2026, Jonah): no comment, said plainly
  if (await blockedEitherWay(viewer._id, t.authorId)) throw forbidden("You can't comment on this post.");
  // the same reply again (a double tap, a retry): the one already made
  if (input.clientKey) {
    const again = await TopicComment.findOne({ topicId: t._id, authorId: viewer._id, clientKey: input.clientKey }).lean<ITopicComment>();
    if (again) {
      const [topic] = await toTopics([t], viewer);
      return (await toComments([again], viewer, topic))[0];
    }
  }
  await rateLimitShared(`comment:${sid(viewer._id)}`, 30, 5 * 60_000);
  await checkAutoMod(space, viewer, access, { text: input.body ?? "", where: `"${t.title}"` });
  let parentId: Types.ObjectId | null = null;
  let parentAuthor: Types.ObjectId | null = null;
  if (input.parentId) {
    const parent = await TopicComment.findOne({ _id: input.parentId, topicId: t._id }).select("_id deletedAt authorId").lean<Pick<ITopicComment, "_id" | "deletedAt" | "authorId">>();
    if (!parent) throw notFound("The comment you're replying to is gone.");
    if (!parent.deletedAt && (await blockedEitherWay(viewer._id, parent.authorId))) throw forbidden("You can't reply to this comment.");
    parentId = parent._id;
    parentAuthor = parent.deletedAt ? null : parent.authorId;
  }
  const doc = await TopicComment.create({ topicId: t._id, communityId: t.communityId, authorId: viewer._id, parentId, body: input.body, ...(input.clientKey ? { clientKey: input.clientKey } : {}), ...pendingFor(input.body ?? "") });
  // its link previews, after it's saved (Dec 2026)
  const said = input.body ?? "";
  previewsLater(said, async (embeds) => (await TopicComment.updateOne({ _id: doc._id, body: said, deletedAt: null }, { $set: { embeds }, $unset: { embedsPending: 1 } })).modifiedCount > 0, () => emitTopic(t.communityId, t._id));
  emitTopic(t.communityId, t._id);
  await Topic.updateOne({ _id: t._id }, { $inc: { commentCount: 1 }, $set: { lastActivityAt: doc.createdAt } });
  // the topic's author and the person answered hear about it (never yourself), bundled per topic
  const board = await Board.findById(t.boardId).select("slug").lean<{ slug: string }>();
  const href = `/communities/${space.community.slug}?view=topics${board ? `&b=${board.slug}` : ""}&t=${sid(t._id)}`;
  const me = sid(viewer._id);
  if (parentAuthor && sid(parentAuthor) !== me) {
    notify([parentAuthor], { title: `${viewer.displayName} replied to your comment`, body: stripFormat(input.body).slice(0, 140), data: { href } }, { actorId: viewer._id, category: "replies", groupKey: `topic:${sid(t._id)}`, many: (n) => `${n} new replies and comments on "${t.title}"`, ref: `topic:${sid(t._id)}`, pushOnce: true, rebuzzAfter: 15 * 60 });
  }
  if (sid(t.authorId) !== me && (!parentAuthor || sid(parentAuthor) !== sid(t.authorId))) {
    notify([t.authorId], { title: `${viewer.displayName} commented on "${t.title}"`, body: stripFormat(input.body).slice(0, 140), data: { href } }, { actorId: viewer._id, category: "replies", groupKey: `topic:${sid(t._id)}`, many: (n) => `${n} new comments on "${t.title}"`, ref: `topic:${sid(t._id)}`, pushOnce: true, rebuzzAfter: 15 * 60 });
  }
  const [topic] = await toTopics([{ ...t, commentCount: t.commentCount + 1 }], viewer);
  return (await toComments([doc.toObject() as ITopicComment], viewer, topic))[0];
}

async function ownComment(viewer: IUser, topic: ITopic, commentId: string) {
  if (!Types.ObjectId.isValid(commentId)) throw notFound("That comment is gone.");
  const c = await TopicComment.findOne({ _id: commentId, topicId: topic._id }).lean<ITopicComment>();
  if (!c || c.deletedAt) throw notFound("That comment is gone.");
  return { c, mine: sid(c.authorId) === sid(viewer._id) };
}

export async function updateComment(viewer: IUser, space: Space, access: SpaceAccess, topicId: string, commentId: string, input: z.infer<typeof commentUpdateSchema>): Promise<TopicCommentDTO> {
  const t = await topicForComment(space, access, topicId);
  const { c, mine } = await ownComment(viewer, t, commentId);
  if (mine && !access.canModerate) assertNotTimedOut(access);
  if (mine) assertNotPostBanned(access);
  if (!(mine && access.isMember)) {
    const authorM = mine ? null : await Membership.findOne({ communityId: t.communityId, subcommunityId: null, userId: c.authorId, status: "active" }).select("role").lean<Pick<IMembership, "role">>();
    if (!access.canManage || !(authorM === null || outranks(access.role, authorM.role))) throw forbidden("You can only edit your own comments.");
  }
  if (t.locked && !access.canManage) throw forbidden("This topic is locked.");
  rateLimit(`comment-edit:${sid(viewer._id)}`, 30, 60_000);
  if (mine && input.body !== c.body) await checkAutoMod(space, viewer, access, { text: input.body ?? "", where: `"${t.title}" (an edit)` });
  const editedAt = input.body === c.body ? c.editedAt : new Date();
  const relink = relinked(c.body ?? "", input.body ?? "");
  await TopicComment.updateOne({ _id: c._id }, relink ? (pendingFor(input.body ?? "").embedsPending ? { $set: { body: input.body, editedAt, embedsPending: true } } : { $set: { body: input.body, editedAt, embeds: [] }, $unset: { embedsPending: 1 } }) : { $set: { body: input.body, editedAt } });
  if (relink) {
    const said = input.body ?? "";
    previewsLater(said, async (embeds) => (await TopicComment.updateOne({ _id: c._id, body: said, deletedAt: null }, { $set: { embeds }, $unset: { embedsPending: 1 } })).modifiedCount > 0, () => emitTopic(t.communityId, t._id));
  }
  emitTopic(t.communityId, t._id);
  const [topic] = await toTopics([t], viewer);
  return (await toComments([{ ...c, body: input.body, editedAt }], viewer, topic))[0];
}

export async function deleteComment(viewer: IUser, space: Space, access: SpaceAccess, topicId: string, commentId: string) {
  const t = await topicForComment(space, access, topicId);
  const { c, mine } = await ownComment(viewer, t, commentId);
  const asAdmin = !mine && isSiteAdmin(viewer);
  if (!mine && !asAdmin) {
    await (await import("./roles.service")).assertMayRemove(access, t.communityId, c.authorId, "a comment");
  }
  await Promise.all([
    TopicComment.updateOne({ _id: c._id }, { $set: { body: "", deletedAt: new Date(), likeCount: 0 } }),
    Topic.updateOne({ _id: t._id, commentCount: { $gt: 0 } }, { $inc: { commentCount: -1 } }),
    TopicLike.deleteMany({ targetType: "comment", targetId: c._id }),
  ]);
  emitTopic(t.communityId, t._id);
  if (!mine) await logModDelete(viewer, { communityId: t.communityId, authorId: c.authorId }, "topic", t._id, `Comment on "${t.title.slice(0, 60)}": ${c.body.slice(0, 80)}`, `/communities/${space.community.slug}?view=topics&t=${sid(t._id)}`);
  return { deleted: true };
}

/* ------------------------------------------------------------------ */
/* Likes                                                               */
/* ------------------------------------------------------------------ */

/** Toggle your like on a topic (`commentId` omitted) or on one of its comments. Returns the new state. */
export async function toggleLike(viewer: IUser, space: Space, access: SpaceAccess, topicId: string, commentId?: string): Promise<{ liked: boolean; likeCount: number }> {
  const t = await topicForComment(space, access, topicId);
  assertCanPost(access);
  rateLimit(`topic-like:${sid(viewer._id)}`, 120, 60_000);
  let targetType: "topic" | "comment" = "topic";
  let targetId = t._id;
  let ownerId = t.authorId;
  let said = t.title;
  if (commentId) {
    const { c } = await ownComment(viewer, t, commentId);
    targetType = "comment";
    targetId = c._id;
    ownerId = c.authorId;
    said = stripFormat(c.body ?? "").slice(0, 120);
  }
  const bump = (by: 1 | -1) =>
    targetType === "topic"
      ? Topic.updateOne(by === -1 ? { _id: targetId, likeCount: { $gt: 0 } } : { _id: targetId }, { $inc: { likeCount: by } })
      : TopicComment.updateOne(by === -1 ? { _id: targetId, likeCount: { $gt: 0 } } : { _id: targetId }, { $inc: { likeCount: by } });
  const what = targetType === "topic" ? "board post" : "comment";
  const words = { one: (name: string) => `${name} liked your ${what}`, many: (n: number) => `${n} people liked your ${what}` };
  const existing = await TopicLike.findOneAndDelete({ userId: viewer._id, targetType, targetId });
  // a new like across a block (Dec 2026, Jonah): refused; taking one back above is always fine
  if (!existing && (await blockedEitherWay(viewer._id, ownerId))) throw forbidden(`You can't like this ${targetType === "topic" ? "post" : "comment"}.`);
  let liked: boolean;
  if (existing) {
    liked = false;
    await bump(-1);
    // took it back: they come off the author's line (and a line with nobody left goes)
    void withdrawReaction(ownerId, viewer._id, `like:${sid(targetId)}`, words).catch(() => {});
  } else {
    try {
      await TopicLike.create({ userId: viewer._id, topicId: t._id, targetType, targetId });
      liked = true;
      await bump(1);
      // an upvote on a board post earns its author points (once per person per post)
      if (targetType === "topic") awardPointsLater(t.authorId, "boardUpvote", `topic:${sid(t._id)}:${sid(viewer._id)}`, viewer._id);
      // its author hears about it (one line per board post or comment, each person once), never for their own
      if (sid(ownerId) !== sid(viewer._id)) {
        const b = t.boardId ? await Board.findById(t.boardId).select("slug").lean<{ slug: string }>() : null;
        const href = `/communities/${space.community.slug}?view=topics${b ? `&b=${b.slug}` : ""}&t=${sid(t._id)}`;
        void notifyReaction(ownerId, viewer, `like:${sid(targetId)}`, { title: words.one(viewer.displayName), body: said, data: { href } }, words, { category: "likes", ref: `like:${sid(targetId)}` }).catch(() => {});
      }
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err; // two taps at once: the like already exists
      liked = true;
    }
  }
  const row = targetType === "topic" ? await Topic.findById(targetId).select("likeCount").lean<{ likeCount: number }>() : await TopicComment.findById(targetId).select("likeCount").lean<{ likeCount: number }>();
  return { liked, likeCount: row?.likeCount ?? 0 };
}

/** Who liked a board post (or one of its comments), newest first. */
export async function whoLiked(viewer: IUser | null, space: Space, access: SpaceAccess, topicId: string, commentId?: string): Promise<WhoReactedDTO> {
  assertCommunity(space);
  assertCanView(access, "this topic");
  const t = await loadTopic(space, topicId);
  let targetType: "topic" | "comment" = "topic";
  let targetId = t._id;
  if (commentId) {
    if (!Types.ObjectId.isValid(commentId)) throw notFound("That comment is gone.");
    targetType = "comment";
    targetId = new Types.ObjectId(commentId);
  }
  const hidden = await hiddenUserIds(viewer?._id ?? null);
  const rows = await TopicLike.find({ targetType, targetId, ...(hidden.length ? { userId: { $nin: hidden } } : {}) }).sort({ _id: -1 }).limit(200).select("userId").lean<{ userId: Types.ObjectId }[]>();
  const people = await loadBriefs(rows.map((r) => r.userId));
  return { items: rows.flatMap((r) => (people.get(sid(r.userId)) ? [{ user: people.get(sid(r.userId))! }] : [])), total: rows.length };
}

/** how many board posts or comments a deleted account's clean-up clears at once */
const PURGE_BATCH = 20;

/**
 * Someone deleting their account (Dec 2026, Jonah): their board posts go whole (with everyone's comments and likes on
 * them, the follows, the post's chat and its files, by their own keys), the same as deleting one; their comments on
 * other people's board posts become "Comment deleted" with each post's count put right. In batches, so a lot of them
 * never runs into the request's time limit.
 */
export async function purgeUserTopics(userId: Types.ObjectId) {
  const mine = await Topic.find({ authorId: userId }).select("_id communityId imageUrl media").lean<Pick<ITopic, "_id" | "communityId" | "imageUrl" | "media">[]>();
  for (let i = 0; i < mine.length; i += PURGE_BATCH) {
    await Promise.all(
      mine.slice(i, i + PURGE_BATCH).map(async (t) => {
        await Promise.all([TopicComment.deleteMany({ topicId: t._id }), TopicLike.deleteMany({ topicId: t._id }), TopicFollow.deleteMany({ topicId: t._id }), deleteTopicThread(t._id), Topic.deleteOne({ _id: t._id })]);
        deleteUploads(topicFileUrls(t));
        emitRemoved(t.communityId, "topic", t._id);
      }),
    );
  }
  const comments = await TopicComment.find({ authorId: userId, deletedAt: null }).select("_id topicId").lean<{ _id: Types.ObjectId; topicId: Types.ObjectId }[]>();
  for (let i = 0; i < comments.length; i += PURGE_BATCH) {
    await Promise.all(
      comments.slice(i, i + PURGE_BATCH).map((c) =>
        Promise.all([
          TopicComment.updateOne({ _id: c._id }, { $set: { body: "", deletedAt: new Date(), likeCount: 0 } }),
          Topic.updateOne({ _id: c.topicId, commentCount: { $gt: 0 } }, { $inc: { commentCount: -1 } }),
          TopicLike.deleteMany({ targetType: "comment", targetId: c._id }),
        ]),
      ),
    );
  }
  // their comments on other people's board posts (messages in each post's hidden chat, Dec 2026)
  await purgeUserBoardComments(userId);
  // and the posts they followed
  await TopicFollow.deleteMany({ userId });
}
