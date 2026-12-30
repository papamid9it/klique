import ApiClient from "@/app/ApiCore";
import type { ReactionKind } from "@/lib/reactions";
import type { Envelope, FeedCommentDTO, FeedPostDTO, SharedPostDTO, FeedSidebarDTO, HomeFeedItem, Paginated, ReactionDTO, TopicMediaDTO, WhoReactedDTO } from "@/lib/types";

const api = new ApiClient();
const base = (slug: string) => `/api/communities/${slug}/feed`;

/** A community's Posts section (pictures and videos, votes, nested comments) and the home feed. Same service for web, mobile and desktop. */
export const FeedService = {
  /** `tag`: only posts with one of the community's tags (lib/postTags) */
  list: (slug: string, page = 1, at?: number, tag?: string | null, order: "new" | "popular" = "new", since: "any" | "today" | "week" | "month" | "year" = "any") =>
    api.get<Envelope<Paginated<FeedPostDTO> & { at: number }>>(base(slug), { page, ...(at ? { at } : {}), ...(tag ? { tag } : {}), ...(order !== "new" ? { order } : {}), ...(since !== "any" ? { since } : {}) }),
  sidebar: (slug: string) => api.get<Envelope<FeedSidebarDTO>>(`${base(slug)}/sidebar`),
  /** pictures or a video (caption optional), or text: a title (needed past lib/feedText TEXT_CARD_MAX) and a card colour */
  create: (slug: string, input: { caption: string; title?: string; textBg?: string; explicit?: boolean; spoiler?: boolean; plainBackdrop?: boolean; mediaFit?: "cover" | "black" | "backdrop"; media: TopicMediaDTO[]; clientKey?: string; tagId?: string; allowDownload?: boolean }) => api.post<Envelope<FeedPostDTO>>(base(slug), input),
  /** its poster: others may save it, or not (like TikTok's "Allow downloads") */
  setDownload: (slug: string, postId: string, allowDownload: boolean) => api.patch<Envelope<FeedPostDTO>>(`${base(slug)}/${postId}`, { allowDownload }),
  get: (slug: string, postId: string) => api.get<Envelope<FeedPostDTO>>(`${base(slug)}/${postId}`),
  editCaption: (slug: string, postId: string, caption: string) => api.patch<Envelope<FeedPostDTO>>(`${base(slug)}/${postId}`, { caption }),
  /** mark a post explicit or not (its poster, or the community's owner and admins; explicit communities only) */
  setExplicit: (slug: string, postId: string, explicit: boolean) => api.patch<Envelope<FeedPostDTO>>(`${base(slug)}/${postId}`, { explicit }),
  /** a spoiler: blurred until tapped (the poster, or the community's owner and admins) */
  setSpoiler: (slug: string, postId: string, spoiler: boolean) => api.patch<Envelope<FeedPostDTO>>(`${base(slug)}/${postId}`, { spoiler }),
  /** how a picture or video shows in the post's frame (its author) */
  setMediaFit: (slug: string, postId: string, mediaFit: "cover" | "black" | "backdrop") => api.patch<Envelope<FeedPostDTO>>(`${base(slug)}/${postId}`, { mediaFit }),
  remove: (slug: string, postId: string) => api.delete<Envelope<{ deleted: boolean }>>(`${base(slug)}/${postId}`),
  /** 1 up, -1 down, 0 take it back */
  /** who loved it */
  loves: (slug: string, postId: string) => api.get<Envelope<WhoReactedDTO>>(`${base(slug)}/${postId}/vote`),
  /** who reacted to a comment, and with what */
  reactors: (slug: string, postId: string, commentId: string) => api.get<Envelope<WhoReactedDTO>>(`${base(slug)}/${postId}/comments/${commentId}/reactions`),
  /** save a post for later, or unsave it (only you see your saves) */
  setSaved: (postId: string, saved: boolean) => api.put<Envelope<{ saved: boolean }>>(`/api/posts/${postId}/save`, { saved }),
  /** your saved posts, newest saved first */
  saved: (page = 1) => api.get<Envelope<Paginated<FeedPostDTO>>>("/api/me/saved-posts", { page }),
  vote: (slug: string, postId: string, value: 1 | -1 | 0) => api.post<Envelope<Pick<FeedPostDTO, "upCount" | "downCount" | "myVote">>>(`${base(slug)}/${postId}/vote`, { value }),
  /** a post by its own link (/p/[id]), wherever it lives */
  byId: (id: string) => api.get<Envelope<FeedPostDTO>>(`/api/posts/${id}`),
  /** Klique posts shared in chats, as you may see them (the ones a live message brought) */
  sharedCards: (ids: string[]) => api.post<Envelope<Record<string, SharedPostDTO>>>("/api/shared-posts", { ids }),
  comments: (slug: string, postId: string, before?: string) => api.get<Envelope<FeedCommentDTO[]>>(`${base(slug)}/${postId}/comments${before ? `?before=${before}` : ""}`),
  /** text, a sticker (built-in or saved), or both */
  comment: (slug: string, postId: string, input: { body: string; sticker?: string; stickerUrl?: string; image?: string; parentId?: string; clientKey?: string }) => api.post<Envelope<FeedCommentDTO>>(`${base(slug)}/${postId}/comments`, input),
  /** change your own comment's text */
  editComment: (slug: string, postId: string, commentId: string, body: string, removeImage = false) => api.patch<Envelope<FeedCommentDTO>>(`${base(slug)}/${postId}/comments/${commentId}`, { body, ...(removeImage ? { removeImage } : {}) }),
  removeComment: (slug: string, postId: string, commentId: string) => api.delete<Envelope<{ deleted: boolean }>>(`${base(slug)}/${postId}/comments/${commentId}`),
  react: (slug: string, postId: string, commentId: string, kind: ReactionKind) => api.post<Envelope<ReactionDTO[]>>(`${base(slug)}/${postId}/comments/${commentId}/reactions`, { kind }),
  /** posts from your communities, best first, with a trending one from elsewhere now and then */
  /** full-screen pictures and videos (`start`: the post tapped comes first) */
  reels: (page = 1, at?: number, start?: string) => api.get<Envelope<{ items: FeedPostDTO[]; page: number; hasMore: boolean; at: number }>>("/api/reels", { page, ...(at ? { at } : {}), ...(start ? { start } : {}) }),
  reelsReady: () => api.get<Envelope<{ ready: boolean; on: boolean }>>("/api/reels/ready"),
  /** Home's Popular tab: most love and comments today or this week */
  popular: (range: "auto" | "today" | "week", page = 1, at?: number) => api.get<Envelope<{ items: HomeFeedItem[]; page: number; hasMore: boolean; at: number }>>("/api/me/feed", { sort: "popular", range, page, ...(at ? { at } : {}) }),
  home: (page = 1, at?: number) => api.get<Envelope<{ items: HomeFeedItem[]; page: number; hasMore: boolean; at: number }>>("/api/me/feed", at ? { page, at } : { page }),
};

/** A one-off id for a single send (a post, a comment), so sending it twice makes one. */
export const newClientKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
