import "server-only";
import { Types } from "mongoose";
import type { SharedPostDTO } from "@/lib/types";
import { sharedPostIn, sharedPostLabel } from "@/lib/post-link";
import { appUrl } from "../env";
import { Community, type ICommunity } from "../models/Community";
import { FeedPost, type IFeedPost } from "../models/FeedPost";
import { Membership } from "../models/Membership";
import type { IUser } from "../models/User";
import { adultGate } from "../policies/adult";
import { isSiteAdmin } from "../policies/hosting";
import { hiddenUserIds } from "./blocks";
import { sid } from "./helpers";

/*
 * Klique posts shared in chats (Dec 2026, the approved "Shared posts in chat" design). A message only carries the
 * post's link; what its card shows is worked out here for each viewer (never the sender), in a few queries for a whole
 * page of messages. Anything this viewer can't see (gone, hidden, a private community they're not in, blocked either
 * way, an 18+ community they can't enter, an explicit post) comes back as { ok: false } and nothing else. Only the
 * community shows on the card, never who posted it (Jonah, Dec 2026).
 */

const ourHosts = () => {
  try {
    return [new URL(appUrl()).hostname.toLowerCase()];
  } catch {
    return [];
  }
};
/** the post link a message's card is for (the first one) */
export const postLinkOf = (body: string | null | undefined) => (body ? sharedPostIn(body, ourHosts()) : null);

type C = Pick<ICommunity, "_id" | "name" | "coverImage" | "privacy" | "adult" | "explicit">;
type P = Pick<IFeedPost, "_id" | "communityId" | "authorId" | "caption" | "title" | "media" | "explicit" | "spoiler" | "viewCount" | "textBg" | "hiddenAt">;

/** Up to 100 posts at once, as `viewer` may see them. */
export async function sharedPostsFor(viewer: IUser | null, ids: string[]): Promise<Map<string, SharedPostDTO>> {
  const want = [...new Set(ids.filter((id) => Types.ObjectId.isValid(id)).map((id) => id.toLowerCase()))].slice(0, 100);
  const out = new Map<string, SharedPostDTO>(want.map((id) => [id, { id, ok: false }]));
  if (!want.length) return out;
  const admin = !!viewer && isSiteAdmin(viewer);
  const [posts, hidden] = await Promise.all([
    FeedPost.find({ _id: { $in: want }, hiddenAt: null }).select("communityId authorId caption title media explicit spoiler viewCount textBg hiddenAt").lean<P[]>(),
    hiddenUserIds(viewer?._id ?? null),
  ]);
  if (!posts.length) return out;
  const communityIds = [...new Set(posts.map((p) => sid(p.communityId)))];
  const [communities, memberships] = await Promise.all([
    Community.find({ _id: { $in: communityIds } }).select("name coverImage privacy adult explicit").lean<C[]>(),
    viewer ? Membership.find({ userId: viewer._id, communityId: { $in: communityIds }, subcommunityId: null, status: "active" }).select("communityId").lean<{ communityId: Types.ObjectId }[]>() : Promise.resolve([] as { communityId: Types.ObjectId }[]),
  ]);
  const byId = new Map(communities.map((c) => [sid(c._id), c]));
  const member = new Set(memberships.map((m) => sid(m.communityId)));
  const blocked = new Set(hidden.map((x) => sid(x)));
  for (const p of posts) {
    const c = byId.get(sid(p.communityId));
    if (!c) continue;
    if (blocked.has(sid(p.authorId))) continue;
    if (!admin && c.privacy !== "public" && !member.has(sid(c._id))) continue;
    if (!admin && adultGate(c, viewer)) continue;
    // explicit posts never show in a chat (the phone app never shows them at all)
    if (p.explicit) continue;
    const first = p.media?.[0];
    const kind = !first ? "text" : first.kind === "video" ? "video" : "photo";
    out.set(sid(p._id), {
      id: sid(p._id),
      ok: true,
      kind,
      cover: p.spoiler || !first ? null : first.kind === "video" ? (first.poster ?? null) : first.url,
      aspect: first?.aspect ?? null,
      count: p.media?.length ?? 0,
      community: { name: c.name, picture: c.coverImage ?? null },
      caption: (p.title || p.caption || "").replace(/\s+/g, " ").trim().slice(0, 140),
      views: p.viewCount ?? 0,
      ...(kind === "text" ? { textBg: p.textBg ?? null } : {}),
      ...(p.spoiler ? { spoiler: true } : {}),
    });
  }
  return out;
}

/** Puts each message's shared post card on it (a page of messages: one look-up for all of them). */
export async function withSharedPosts<T extends { body: string; deleted?: boolean; sharedPost?: SharedPostDTO }>(viewer: IUser | null, rows: T[]): Promise<T[]> {
  const links = rows.map((r) => (r.deleted ? null : postLinkOf(r.body)));
  if (!links.some(Boolean)) return rows;
  const found = await sharedPostsFor(viewer, links.flatMap((l) => (l ? [l.id] : [])));
  return rows.map((r, i) => (links[i] ? { ...r, sharedPost: found.get(links[i]!.id) ?? { id: links[i]!.id, ok: false } } : r));
}

/**
 * "Shared a video" / "Shared a photo" for a chat list and a notification, worked out once when it's sent. Only for a
 * post anyone may see (a public community's, not 18+, not explicit); any other is "Shared a post", so the line saved
 * on the chat never says more about a private post than that.
 */
export async function sharedLineOnSend(body: string, line: string): Promise<string> {
  const link = postLinkOf(body);
  if (!link || line !== sharedPostLabel(null)) return line;
  const p = await FeedPost.findOne({ _id: link.id, hiddenAt: null }).select("communityId media explicit").lean<Pick<IFeedPost, "communityId" | "media" | "explicit">>();
  if (!p || p.explicit) return line;
  const c = await Community.findById(p.communityId).select("privacy adult").lean<Pick<ICommunity, "privacy" | "adult">>();
  if (!c || c.privacy !== "public" || c.adult) return line;
  return sharedPostLabel(!p.media?.length ? "text" : p.media[0].kind === "video" ? "video" : "photo");
}
