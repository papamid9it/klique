import ApiClient from "@/app/ApiCore";
import type { LookDesign } from "@/lib/look-design";
import type { AdminSpendDTO, UserBrief, AdminAppealDTO, AdminCommunityRow, AdminEventFilter, AdminEventRow, AdminOverviewDTO, AdminSummaryDTO, AdminUserDTO, AdminUserDetailDTO, AdminUserFilter, AuditEntryDTO, DraftBulkResult, DraftDTO, FinderQueryDTO, FinderRunDTO, SavedSearchDTO, DraftPatch, DraftStatus, Envelope, Paginated, ReportAction, ReportDTO, ReportStatus, SourceDTO, SystemStatusDTO, PaymentsSettingDTO, PayProvider, AdminShopDTO, AdminLookUsageDTO, AdminLookShopDTO } from "@/lib/types";

const api = new ApiClient();

/** Site-admin tools behind /admin. Every call answers 403 for anyone not in ADMIN_EMAILS. */
export const AdminService = {
  /** fresh: counted now (the console, after acting); otherwise up to a minute old (the account bar's badge) */
  summary: (fresh = true) => api.get<Envelope<AdminSummaryDTO>>("/api/admin/summary", fresh ? { fresh: 1 } : undefined),

  reports: (status: ReportStatus, page = 1) => api.get<Envelope<Paginated<ReportDTO>>>("/api/admin/reports", { status, page }),
  actOnReport: (id: string, action: ReportAction, note?: string) => api.post<Envelope<{ status: ReportStatus }>>(`/api/admin/reports/${id}`, { action, note }),

  overview: (days = 30) => api.get<Envelope<AdminOverviewDTO>>("/api/admin/overview", { days }),
  system: () => api.get<Envelope<SystemStatusDTO>>("/api/admin/system"),
  payments: () => api.get<Envelope<PaymentsSettingDTO>>("/api/admin/payments"),
  hq: () => api.get<Envelope<{ autoJoin: boolean; locked: boolean }>>("/api/admin/hq"),
  setHq: (patch: Partial<{ autoJoin: boolean; locked: boolean }>) => api.put<Envelope<{ autoJoin: boolean; locked: boolean }>>("/api/admin/hq", patch),
  setPayments: (patch: Partial<Record<PayProvider | "donations", boolean>>) => api.put<Envelope<PaymentsSettingDTO>>("/api/admin/payments", patch),
  /** Admin → Plans: "Shop needs Pro" (off: every community's shop is free; on: Pro, each community's first month free) */
  shop: () => api.get<Envelope<AdminShopDTO>>("/api/admin/shop"),
  setShop: (patch: { needsPro?: boolean; trialDays?: number; looks?: Record<string, { price?: number; on?: boolean; name?: string; desc?: string }>; parts?: Partial<Record<"front" | "back" | "cards" | "tags" | "btn", { price: number }>>; storage?: Partial<Record<"free" | "lite" | "pro", number>> }) => api.put<Envelope<AdminShopDTO>>("/api/admin/shop", patch),
  /** Admin → Shop: a look's colours, font, front, pieces and button, saved whole (lib/look-design) */
  saveLookDesign: (key: string, design: LookDesign) => api.put<Envelope<AdminShopDTO>>(`/api/admin/shop/designs/${encodeURIComponent(key)}`, design),
  /** a drawn look back to how it ships */
  resetLookDesign: (key: string) => api.delete<Envelope<AdminShopDTO>>(`/api/admin/shop/designs/${encodeURIComponent(key)}`),
  /** a new look from a template, as a draft */
  newLook: (b: { base: string; name: string; price: number }) => api.post<Envelope<{ key: string; shop: AdminShopDTO }>>("/api/admin/shop/designs", b),
  /** Admin → Shop: shops using each look, and owning it without using it */
  lookUsage: () => api.get<Envelope<AdminLookUsageDTO>>("/api/admin/shop/looks"),
  /** the communities with one look, a page at a time */
  lookShops: (key: string, tab: "using" | "owns", q = "", cursor?: string | null) => api.get<Envelope<{ items: AdminLookShopDTO[]; nextCursor: string | null }>>(`/api/admin/shop/looks/${encodeURIComponent(key)}?${new URLSearchParams({ tab, q, ...(cursor ? { cursor } : {}) })}`),
  reels: () => api.get<Envelope<{ on: boolean; recentVideos: number }>>("/api/admin/reels"),
  setReels: (on: boolean) => api.put<Envelope<{ on: boolean; recentVideos: number }>>("/api/admin/reels", { on }),
  audit: (params: { page?: number; q?: string; action?: string }) => api.get<Envelope<Paginated<AuditEntryDTO>>>("/api/admin/audit", params),

  users: (params: { filter?: AdminUserFilter; q?: string; page?: number }) => api.get<Envelope<Paginated<AdminUserDTO>>>("/api/admin/users", params),
  user: (id: string) => api.get<Envelope<AdminUserDetailDTO>>(`/api/admin/users/${id}`),
  updateUser: (id: string, patch: { gender?: "woman" | "man" | "unspecified"; suspended?: boolean; signOut?: true; reason?: string }) => api.patch<Envelope<AdminUserDTO>>(`/api/admin/users/${id}`, patch),

  events: (params: { filter?: AdminEventFilter; q?: string; page?: number }) => api.get<Envelope<Paginated<AdminEventRow>>>("/api/admin/events", params),
  setEventCancelled: (id: string, cancelled: boolean, note = "") => api.patch<Envelope<{ cancelled: boolean }>>(`/api/admin/events/${id}`, { cancelled, note }),
  deleteEvent: (id: string, note = "") => api.delete<Envelope<{ deleted: boolean }>>(`/api/admin/events/${id}`, { note }),

  communities: (params: { sort?: "members" | "new"; q?: string; page?: number; adult?: "1"; verification?: "1" }) => api.get<Envelope<Paginated<AdminCommunityRow>>>("/api/admin/communities", params),
  /** take a community's 18+ flag (and with it explicit content) or just its explicit flag off */
  communityFlags: (id: string, input: { adult?: false; explicit?: false; verified?: boolean; rejectVerification?: true; note?: string }) => api.patch<Envelope<{ adult?: boolean; explicit?: boolean; verified?: boolean }>>(`/api/admin/communities/${id}`, input),
  deleteCommunity: (id: string, note = "", banOwner = false) => api.delete<Envelope<{ deleted: boolean }>>(`/api/admin/communities/${id}`, { note, ...(banOwner ? { banOwner: "1" } : {}) }),
  /** give someone extra on top of their plan for a month (n = 0 takes it away) */
  /** take someone's Lite or Pro away (Free at once); `store`: bought in that store, cancel or refund it there too */
  removePlan: (userId: string, reason: string) => api.post<Envelope<{ store: "apple" | "google" | null }>>(`/api/admin/users/${userId}/plan`, { reason }),
  /** take someone's Hype away: a number, or "all"; says how much actually went (never below zero) */
  /** their Hype spends (shop, paid groups, shop looks), each refundable once */
  handOverCommunity: (slug: string, handle: string) => api.post<Envelope<{ owner: string }>>(`/api/admin/communities/${slug}/owner`, { handle }),
  refundCauseGift: (paymentId: string, reason: string) => api.post<Envelope<{ refunded: number }>>(`/api/admin/cause-gifts/${paymentId}/refund`, { reason }),
  spends: (userId: string) => api.get<Envelope<AdminSpendDTO[]>>(`/api/admin/users/${userId}/spends`),
  refundSpend: (userId: string, entryId: string, reason: string, leaveGroup?: boolean) => api.post<Envelope<{ refunded: number }>>(`/api/admin/users/${userId}/spends`, { entryId, reason, ...(leaveGroup ? { leaveGroup } : {}) }),
  removeHype: (userId: string, amount: number | "all", reason: string) => api.post<Envelope<{ removed: number; balance: number }>>(`/api/admin/users/${userId}/hype`, { amount, reason }),
  setExtra: (userId: string, kind: "kliqueStart" | "kliqueIn" | "communityCreate" | "communityJoin", n: number) => api.post<Envelope<{ kind: string; n: number; until: string | null }>>(`/api/admin/users/${userId}/extras`, { kind, n }),
  /** warn its owner, restrict, suspend (days, or none: until lifted) or lift; the owner sees the reason */
  /** Dec 2026: hold a community's money, close its shop, its moderation history, and owners' appeals */
  moneyHold: (id: string, hold: boolean, reason: string) => api.put<Envelope<{ held: boolean }>>(`/api/admin/communities/${id}/money-hold`, { hold, reason }),
  shopClose: (id: string, close: boolean, reason: string, until: string | null) => api.put<Envelope<{ closed: boolean }>>(`/api/admin/communities/${id}/shop`, { close, reason, until }),
  history: (id: string, before?: string | null) => api.get<Envelope<{ items: { id: string; action: string; note: string; label: string; by: UserBrief | null; at: string }[]; next: string | null; counts: Record<string, number>; appeals: number; reports: number; complaints: number; ownerRefunds?: { n: number; hype: number; unusual: boolean } }>>(`/api/admin/communities/${id}/history`, before ? { before } : undefined),
  appeals: (status: "open" | "all", before?: string | null) => api.get<Envelope<{ items: AdminAppealDTO[]; next: string | null }>>("/api/admin/appeals", { status, ...(before ? { before } : {}) }),
  decideAppeal: (id: string, lift: boolean, reply: string) => api.post<Envelope<{ status: string }>>(`/api/admin/appeals/${id}`, { lift, reply }),
  communityStanding: (id: string, input: { action: "warn" | "restrict" | "suspend" | "lift"; days?: number | null; reason: string }) => api.post<Envelope<{ standing: AdminCommunityRow["standing"] }>>(`/api/admin/communities/${id}/standing`, input),

  drafts: (status: DraftStatus) => api.get<Envelope<DraftDTO[]>>("/api/admin/drafts", { status }),
  /** read one link (and the event pages it lists): returns a finder job to step through */
  importLink: (url: string) => api.post<Envelope<FinderRunDTO>>("/api/admin/drafts", { url }),
  /** a flyer (already uploaded): the AI reads it into drafts */
  importFlyer: (input: { imageUrl: string; link?: string; note?: string }) => api.post<Envelope<{ added: number; duplicates: number; drafts: DraftDTO[] }>>("/api/admin/drafts/flyer", input),
  bulkDrafts: (ids: string[], action: "approve" | "reject", where: { communitySlug?: string; subSlug?: string } = {}) => api.post<Envelope<DraftBulkResult>>("/api/admin/drafts/bulk", { ids, action, ...where }),
  /* event finder: a search is a job, worked a step at a time by the page */
  startSearch: (q: FinderQueryDTO) => api.post<Envelope<FinderRunDTO>>("/api/admin/finder/runs", q),
  stepSearch: (id: string) => api.post<Envelope<FinderRunDTO>>(`/api/admin/finder/runs/${id}/step`),
  recentRuns: () => api.get<Envelope<FinderRunDTO[]>>("/api/admin/finder/runs"),
  savedSearches: () => api.get<Envelope<SavedSearchDTO[]>>("/api/admin/finder/searches"),
  saveSearch: (q: Omit<SavedSearchDTO, "id" | "lastRunAt" | "lastAdded" | "daily">) => api.post<Envelope<SavedSearchDTO>>("/api/admin/finder/searches", q),
  updateSearch: (id: string, patch: { daily?: boolean; name?: string; days?: number }) => api.patch<Envelope<SavedSearchDTO>>(`/api/admin/finder/searches/${id}`, patch),
  removeSearch: (id: string) => api.delete<Envelope<{ removed: boolean }>>(`/api/admin/finder/searches/${id}`),
  runSearch: (id: string) => api.post<Envelope<FinderRunDTO>>(`/api/admin/finder/searches/${id}/run`),
  updateDraft: (id: string, patch: DraftPatch) => api.patch<Envelope<DraftDTO>>(`/api/admin/drafts/${id}`, patch),
  approveDraft: (id: string, patch: DraftPatch = {}, where: { communitySlug?: string; subSlug?: string } = {}) => api.post<Envelope<{ eventId: string }>>(`/api/admin/drafts/${id}/approve`, { ...patch, ...where }),
  rejectDraft: (id: string) => api.post<Envelope<{ rejected: boolean }>>(`/api/admin/drafts/${id}/reject`),

  sources: () => api.get<Envelope<SourceDTO[]>>("/api/admin/sources"),
  addSource: (url: string, name = "") => api.post<Envelope<SourceDTO>>("/api/admin/sources", { url, name }),
  removeSource: (id: string) => api.delete<Envelope<{ removed: boolean }>>(`/api/admin/sources/${id}`),
  runSources: () => api.post<Envelope<FinderRunDTO>>("/api/admin/sources/run"),
};
