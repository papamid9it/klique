import ApiClient from "@/app/ApiCore";
import type { Envelope, MyShopInboxDTO, ShopInboxDTO, ShopInboxSettingsDTO } from "@/lib/types";

const api = new ApiClient();

/** The shop's own inbox (Dec 2026): the shops you run, their chats and their inbox settings. */
export const ShopInboxService = {
  mine: () => api.get<Envelope<MyShopInboxDTO[]>>("/api/shop-inbox"),
  chats: (slug: string, q: { q?: string; before?: string } = {}) => api.get<Envelope<ShopInboxDTO>>(`/api/shop-inbox/${slug}`, { ...(q.q ? { q: q.q } : {}), ...(q.before ? { before: q.before } : {}) }),
  readAll: (slug: string) => api.post<Envelope<{ read: boolean }>>(`/api/shop-inbox/${slug}/read`),
  done: (slug: string, id: string, done: boolean) => api.patch<Envelope<{ done: boolean }>>(`/api/shop-inbox/${slug}/chats/${id}`, { done }),
  block: (slug: string, userId: string, on: boolean) => api.post<Envelope<{ blocked: boolean }>>(`/api/shop-inbox/${slug}/block`, { userId, on }),
  settings: (slug: string) => api.get<Envelope<ShopInboxSettingsDTO>>(`/api/shop-inbox/${slug}/settings`),
  saveSettings: (slug: string, patch: Partial<{ autoReply: { on: boolean; text: string }; away: { on: boolean; text: string; until: string | null }; thanks: { on: boolean; text: string }; quick: string[]; runBy: "owner" | "admins" | "role"; runRoleId: string | null }>) => api.patch<Envelope<ShopInboxSettingsDTO>>(`/api/shop-inbox/${slug}/settings`, patch),
  /** a buyer's chat with the shop (made when they first write) */
  message: (slug: string) => api.post<Envelope<{ conversationId: string; sent: boolean }>>(`/api/communities/${slug}/shop/message`),
};
