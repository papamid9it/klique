import ApiClient from "@/app/ApiCore";
import type { AdPricing } from "@/lib/ads";
import type { AdCampaignDTO, AdCampaignInput, Envelope, PayProvider } from "@/lib/types";

const api = new ApiClient();

/** Ads people send in (yours), and the admin side of reviewing them. */
/** an ad of yours that's still going: waiting for review or payment, booked, or running */
export type MyPromotion = { id: string; status: string; startsAt: string | null; endsAt: string | null };

export const CampaignService = {
  pricing: () => api.get<Envelope<AdPricing>>("/api/ads/pricing"),
  mine: () => api.get<Envelope<AdCampaignDTO[]>>("/api/me/ads"),
  /** your ad for this event or community that's still going (null: none), for "See promotion" */
  current: (of: { event?: string; community?: string }) => api.get<Envelope<MyPromotion | null>>("/api/me/ads/current", of),
  get: (id: string) => api.get<Envelope<AdCampaignDTO>>(`/api/me/ads/${id}`),
  submit: (input: AdCampaignInput) => api.post<Envelope<AdCampaignDTO>>("/api/me/ads", input),
  update: (id: string, input: AdCampaignInput) => api.patch<Envelope<AdCampaignDTO>>(`/api/me/ads/${id}`, input),
  cancel: (id: string) => api.post<Envelope<AdCampaignDTO>>(`/api/me/ads/${id}/cancel`),
  pay: (id: string, provider?: PayProvider) => api.post<Envelope<{ authorizationUrl: string; reference: string }>>(`/api/me/ads/${id}/pay`, { provider }),
  verify: (reference: string) => api.post<Envelope<AdCampaignDTO>>("/api/me/ads/verify", { reference }),

  adminList: (status: "review" | "approved" | "running" | "all", cursor?: string) => api.get<Envelope<AdCampaignDTO[]>>("/api/admin/ad-campaigns", { status, ...(cursor ? { cursor } : {}) }),
  review: (id: string, action: "approve" | "changes" | "reject" | "mark-paid" | "refunded", note = "") => api.post<Envelope<AdCampaignDTO>>(`/api/admin/ad-campaigns/${id}`, { action, note }),
  adminPricing: () => api.get<Envelope<AdPricing>>("/api/admin/ad-pricing"),
  setPricing: (p: Partial<AdPricing>) => api.put<Envelope<AdPricing>>("/api/admin/ad-pricing", p),
};
