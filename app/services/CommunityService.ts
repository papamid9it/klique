import ApiClient from "@/app/ApiCore";
import type { Reach } from "@/lib/places";
import type { CityId, InterestId } from "@/lib/constants";

/** a cause as its owner writes it: goal in Hype (null: no goal) */
export type CauseInput = { label: string; verb?: string; title: string; description?: string; imageUrl?: string | null; goalHype?: number | null; main?: boolean };
import type { CommunityCardDTO, CommunityDTO, CommunityPrivacy, Envelope, GroupPolicy, MyCommunityDTO, Paginated, SidebarDTO, CommunityDashboardDTO, CommunityReviewDTO, CauseDTO, CausesDTO, CauseSupporterDTO, GrowthStatsDTO, VerificationDTO, Move, ShopDTO, ShopItemDTO, ShopItemInput, ShopStatsDTO, ShopSaleDTO, ShopDecorShopDTO, ShopProductPreviewDTO, ShopPreviewDTO, ShopReportDTO, ShopPurchaseDTO, ShopReviewDTO, ShopReviewsDTO, ChatMediaKind, ChatMediaPageDTO } from "@/lib/types";

const api = new ApiClient();

export interface CommunityListParams {
  /** where to look, e.g. "country:GH" (see lib/places.ts) */
  where?: string;
  /** "1": the place was picked in the filter: only communities based there */
  only?: "1";
  interest?: InterestId;
  q?: string;
  /** "joined" lists the signed-in user's communities (including private ones they belong to). */
  scope?: "discover" | "joined";
  page?: number;
}

export interface CommunityInput {
  audience?: "everyone" | "women" | "men";
  name: string;
  description?: string;
  interest: InterestId;
  country: string;
  region: string;
  /** "" when it reaches further than a city */
  city: CityId;
  /** set only when it reaches a whole continent */
  continent?: string;
  /** what was picked: a city, a state, a country, a continent or worldwide (the server checks the fields fill it) */
  reach?: Reach;
  neighborhood?: string;
  privacy?: CommunityPrivacy;
  /** 18+ (private only), and allowing explicit content (18+ only) */
  adult?: boolean;
  explicit?: boolean;
  groupPolicy?: GroupPolicy;
  /** the Posts section (pictures and videos): off, or who may post */
  feedPolicy?: GroupPolicy;
  /** the board and the community's own kliques, on or off */
  boardsOn?: boolean;
  kliquesOn?: boolean;
  /** the setup's ticked box: the community rules and terms (Dec 2026) */
  agreeTerms?: boolean;
  /** Community tabs (Dec 2026): Chat and Events on or off (Posts is feedPolicy, Kliques kliquesOn) */
  chatOn?: boolean;
  eventsOn?: boolean;
  /** its tags for posts, the whole list in order (lib/postTags); a kept tag keeps its id */
  postTags?: { id?: string; name: string; color: string }[];
  /** points needed to join and to post (0: anyone) */
  minPointsJoin?: number;
  minPointsPost?: number;
  /** members may send events in for approval */
  memberEvents?: boolean;
  /** auto-pause after 3 declined suggestions (Dec 2026, off by default) */
  eventAutoPause?: boolean;
  /** members may use @everyone / @here */
  membersMassMention?: boolean;
  /** the member list shows how many are online (owner only) */
  showOnline?: boolean;
  /** "Show member count" (owner and admins): off, only they see the number */
  showMemberCount?: boolean;
  coverImage?: string | null;
}

export const CommunityService = {
  /** a community's QR code link (Dec 2026); a private one's owner and admins can make a new code */
  qr: (slug: string) => api.get<Envelope<{ url: string; private: boolean; canRenew: boolean }>>(`/api/communities/${slug}/qr`),
  renewQr: (slug: string) => api.post<Envelope<{ url: string; private: boolean; canRenew: boolean }>>(`/api/communities/${slug}/qr`),
  /** a scanned or opened QR code: the community's join card (a private one needs the code) */
  scanQr: (slug: string, key?: string | null) => api.get<Envelope<{ community: CommunityCardDTO; private: boolean }>>(`/api/c/${encodeURIComponent(slug)}`, key ? { k: key } : undefined),
  list: (params: CommunityListParams = {}) => api.get<Envelope<Paginated<CommunityCardDTO>>>("/api/communities", { ...params }, { ttl: 30 }),
  /** the switcher rail: communities you belong to, with unread + mention counts */
  mine: () => api.get<Envelope<MyCommunityDTO[]>>("/api/me/communities", undefined, { ttl: 20 }),
  /** everything you can see there: read up to the newest message */
  markRead: (slug: string) => api.post<Envelope<{ read: boolean }>>(`/api/communities/${slug}/read`),
  /** a community's shared pictures, videos and files ("media"), or links, from the rooms you can read (one room: `channel`) */
  media: (slug: string, q: { kind?: ChatMediaKind; channel?: string | null; before?: string | null } = {}) => api.get<Envelope<ChatMediaPageDTO>>(`/api/communities/${slug}/media`, { ...(q.kind ? { kind: q.kind } : {}), ...(q.channel ? { channel: q.channel } : {}), ...(q.before ? { before: q.before } : {}) }),
  setMuted: (slug: string, muted: boolean) => api.put<Envelope<{ muted: boolean }>>(`/api/communities/${slug}/mute`, { muted }),
  /** header, channels and boards of up to 20 communities in one request (preloading) */
  sidebars: (slugs: string[]) => api.get<Envelope<Record<string, SidebarDTO | null>>>("/api/me/sidebars", { slugs: slugs.join(",") }),
  get: (slug: string) => api.get<Envelope<CommunityDTO>>(`/api/communities/${slug}`, undefined, { ttl: 15 }),
  create: (input: CommunityInput) => api.post<Envelope<CommunityDTO>>("/api/communities", input),
  /** you opened its Shop, Events or Kliques: their "something new" dot goes */
  seen: (slug: string, part: "shop" | "events" | "kliques" | "posts") => api.post<Envelope<{ seen: string }>>(`/api/communities/${slug}/seen`, { part }),
  /** the owner saw a start card "well done" sheet: it shows once, on any device (Dec 2026) */
  startSeen: (slug: string, sheet: "invited" | "ready") => api.post<Envelope<{ seen: string }>>(`/api/communities/${slug}/start-seen`, { sheet }),
  /** a shop's Message button: "Hi, I'm interested in …" to the seller, once per buyer and item (then just the chat) */
  /** with the size and colour picked (Dec 2026), when it has options */
  askSeller: (slug: string, id: string, choice?: string[] | null) => api.post<Envelope<{ conversationId: string; sent: boolean }>>(`/api/communities/${slug}/shop/items/${id}/ask`, choice?.length ? { choice } : undefined),
  update: (slug: string, patch: Partial<CommunityInput> & { moveBoards?: Move; mainChannel?: string | null; leaversNeedInvite?: boolean }) => api.patch<Envelope<CommunityDTO>>(`/api/communities/${slug}`, patch),
  /** the owner's dashboard: members and growth, what's waiting for approval, this week (owners and admins) */
  dashboard: (slug: string) => api.get<Envelope<CommunityDashboardDTO>>(`/api/communities/${slug}/dashboard`),
  /** "To review": members' events waiting for approval, and how many join requests (people who approve things) */
  /** causes: what the community raises Hype for (anyone who can see it), and making, changing and ending them (owner, admins) */
  causes: (slug: string) => api.get<Envelope<CausesDTO>>(`/api/communities/${slug}/causes`),
  saveCause: (slug: string, input: CauseInput, id?: string) => (id ? api.patch<Envelope<CauseDTO>>(`/api/communities/${slug}/causes/${id}`, input) : api.post<Envelope<CauseDTO>>(`/api/communities/${slug}/causes`, input)),
  /** who gave to a cause, 30 at a time (the community's owner and admins only) */
  causeSupporters: (slug: string, id: string, after?: string | null) => api.get<Envelope<{ items: CauseSupporterDTO[]; nextCursor: string | null; total: number }>>(`/api/communities/${slug}/causes/${id}/supporters`, after ? { after } : undefined),
  endCause: (slug: string, id: string) => api.delete<Envelope<{ ended: boolean }>>(`/api/communities/${slug}/causes/${id}`),
  /** give Hype to a cause: a gift, never refunded */
  giveToCause: (slug: string, id: string, input: { hype: number; clientKey: string; anonymous?: boolean; agree: true }) => api.post<Envelope<{ balance: number; cause: CauseDTO }>>(`/api/communities/${slug}/causes/${id}/give`, input),
  /** the Shop (Dec 2026): what buyers see; its owner and admins manage it (items, name, number); the owner opens it */
  shop: (slug: string) => api.get<Envelope<ShopDTO>>(`/api/communities/${slug}/shop`),
  /** "Problem with this purchase" (Dec 2026): to Klique, which tells the buyer how it goes */
  complainGift: (giftId: string, input: { reason: string; details?: string }) => api.post<Envelope<{ received: boolean }>>(`/api/me/cause-gifts/${giftId}/complaint`, input),
  complainPurchase: (purchaseId: string, input: { reason: string; details?: string }) => api.post<Envelope<{ received: boolean }>>(`/api/me/shop-purchases/${purchaseId}/complaint`, input),
  /** the owner appeals Klique's decision (Dec 2026): the shop closed, a take-down, or money held */
  appeal: (slug: string, input: { kind: "shop_closed" | "takedown" | "money_hold" | "standing"; itemId?: string | null; message: string }) => api.post<Envelope<{ sent: boolean }>>(`/api/communities/${slug}/appeals`, input),
  updateShop: (slug: string, patch: { sale?: { percent: number; startsAt?: string | null; endsAt: string; name?: string; scope?: "all" | "category" | "items"; category?: string; itemIds?: string[] } | null; delivery?: { areas: string; fee: number | null; pickup: string } | null; on?: boolean; name?: string; signName?: string | null; tagline?: string; phone?: string | null; /** the setup's ticked box: the Seller Terms */ agreeTerms?: boolean }) => api.patch<Envelope<ShopDTO>>(`/api/communities/${slug}/shop`, patch),
  /** an item's reviews, a page at a time (`stars`: only those), and writing, removing and answering them */
  shopReviews: (slug: string, id: string, q: { before?: string; stars?: number } = {}) => api.get<Envelope<ShopReviewsDTO>>(`/api/communities/${slug}/shop/items/${id}/reviews`, q),
  reviewShopItem: (slug: string, id: string, input: { stars: number; body?: string }) => api.post<Envelope<ShopReviewDTO>>(`/api/communities/${slug}/shop/items/${id}/reviews`, input),
  removeShopReview: (slug: string, id: string) => api.delete<Envelope<{ deleted: boolean }>>(`/api/communities/${slug}/shop/items/${id}/reviews`),
  replyShopReview: (slug: string, reviewId: string, text: string) => api.post<Envelope<{ reply: string; repliedAt: string }>>(`/api/communities/${slug}/shop/reviews/${reviewId}/reply`, { text }),
  addShopItem: (slug: string, input: ShopItemInput) => api.post<Envelope<ShopItemDTO>>(`/api/communities/${slug}/shop/items`, input),
  /** the shop's categories, in order; `was`: a renamed one's old name (its products follow); left out: deleted */
  setShopCategories: (slug: string, categories: { name: string; was?: string | null }[]) => api.put<Envelope<ShopDTO>>(`/api/communities/${slug}/shop/categories`, { categories }),
  updateShopItem: (slug: string, id: string, input: Partial<ShopItemInput>) => api.patch<Envelope<ShopItemDTO>>(`/api/communities/${slug}/shop/items/${id}`, input),
  removeShopItem: (slug: string, id: string) => api.delete<Envelope<{ removed: boolean }>>(`/api/communities/${slug}/shop/items/${id}`),
  shopStats: (slug: string) => api.get<Envelope<ShopStatsDTO>>(`/api/communities/${slug}/shop/stats`),
  /** the shop's digital sales (owner): newest first, `before` for the next page */
  shopSales: (slug: string, before?: string | null) => api.get<Envelope<{ items: ShopSaleDTO[]; next: string | null }>>(`/api/communities/${slug}/shop/sales`, before ? { before } : undefined),
  /** Decorate: the shop looks on sale, the owner's Hype, what the shop owns and wears */
  shopLooks: (slug: string) => api.get<Envelope<ShopDecorShopDTO>>(`/api/communities/${slug}/shop/decor`),
  /** shop looks: put parts on (a look's key) or take them off (null); bought once, kept forever. `expect`: the total shown */
  /** take a look off your shop's Decorate list, or put it back (it stays yours) */
  hideShopLook: (slug: string, key: string, hidden: boolean) => api.patch<Envelope<ShopDecorShopDTO>>(`/api/communities/${slug}/shop/look`, { key, hidden }),
  setShopLook: (slug: string, parts: Partial<Record<"front" | "back" | "cards" | "tags" | "btn", string | null>>, expect: number) => api.put<Envelope<ShopDecorShopDTO>>(`/api/communities/${slug}/shop/look`, { parts, expect }),
  /** pins (Dec 2026): pin to the top, unpin, or move among the pins (owner and admins; a fifth needs `replace`) */
  pinShopItem: (slug: string, id: string, action: "pin" | "unpin" | "earlier" | "later", replace?: string | null) => api.put<Envelope<ShopDTO>>(`/api/communities/${slug}/shop/items/${id}/pin`, { action, replace: replace ?? null }),
  /** a shared product for someone who hasn't joined (public communities): that one product */
  shopProductPreview: (slug: string, id: string) => api.get<Envelope<ShopProductPreviewDTO>>(`/api/communities/${slug}/shop/items/${id}/preview`),
  shopPreview: (slug: string) => api.get<Envelope<ShopPreviewDTO>>(`/api/communities/${slug}/shop/preview`),
  reportShopItem: (slug: string, id: string, input: { reason: string; details?: string }) => api.post<Envelope<{ reported: boolean }>>(`/api/communities/${slug}/shop/items/${id}/report`, input),
  shopReports: (slug: string, before?: string | null, limit = 30) => api.get<Envelope<ShopReportDTO[]>>(`/api/communities/${slug}/shop/reports?${new URLSearchParams({ limit: String(limit), ...(before ? { before } : {}) })}`),
  dismissShopReport: (slug: string, id: string) => api.delete<Envelope<{ dismissed: boolean }>>(`/api/communities/${slug}/shop/reports/${id}`),
  signShopFile: (slug: string, id: string, f: { name: string; type: string; size: number }) => api.post<Envelope<{ uploadUrl: string; headers: Record<string, string>; key: string }>>(`/api/communities/${slug}/shop/items/${id}/files/sign`, f),
  addShopFile: (slug: string, id: string, f: { key: string; name: string; type: string; size: number }) => api.post<Envelope<ShopItemDTO>>(`/api/communities/${slug}/shop/items/${id}/files`, f),
  removeShopFile: (slug: string, id: string, key: string) => api.delete<Envelope<ShopItemDTO>>(`/api/communities/${slug}/shop/items/${id}/files?key=${encodeURIComponent(key)}`),
  downloadShopFile: (slug: string, id: string, key: string) => api.get<Envelope<{ url: string; name: string }>>(`/api/communities/${slug}/shop/items/${id}/files/download`, { key }),
  unlockShopItem: (slug: string, id: string) => api.post<Envelope<ShopItemDTO>>(`/api/communities/${slug}/shop/items/${id}/unlock`, {}),
  myShopPurchases: (before?: string | null, limit = 30) => api.get<Envelope<ShopPurchaseDTO[]>>(`/api/me/shop-purchases?${new URLSearchParams({ limit: String(limit), ...(before ? { before } : {}) })}`),
  countShopItem: (slug: string, id: string, what: "view" | "tap") => api.post<Envelope<{ ok: boolean }>>(`/api/communities/${slug}/shop/items/${id}/tap`, { what }),
  review: (slug: string, after?: string | null) => api.get<Envelope<CommunityReviewDTO>>(`/api/communities/${slug}/review`, after ? { after } : undefined),
  growth: (slug: string) => api.get<Envelope<GrowthStatsDTO>>(`/api/communities/${slug}/growth`),
  remove: (slug: string) => api.delete<Envelope<{ deleted: boolean }>>(`/api/communities/${slug}`),
  /** the Verified check: where it stands, and applying for it (the owner) */
  verification: (slug: string) => api.get<Envelope<VerificationDTO>>(`/api/communities/${slug}/verification`),
  applyForVerification: (slug: string) => api.post<Envelope<VerificationDTO>>(`/api/communities/${slug}/verification`),
};
