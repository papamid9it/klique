import ApiClient from "@/app/ApiCore";
import type { HypeConfig } from "@/lib/hype";
import type { AdminHypeReportDTO, AdminStuckTopupDTO, Envelope, HypeBalanceDTO, PayProvider } from "@/lib/types";

const api = new ApiClient();

/** Hype: your balance and top-ups, and Admin → Hype. Same service for web, mobile and desktop. */
export const HypeService = {
  wallet: (before?: string) => api.get<Envelope<HypeBalanceDTO>>("/api/me/hype", before ? { before } : undefined),
  topup: (amount: number, provider?: PayProvider, back?: string) => api.post<Envelope<{ authorizationUrl: string; reference: string }>>("/api/me/hype/topup", { amount, provider, back }),
  verify: (reference: string) => api.post<Envelope<{ paid: boolean; hype: number; balance: number }>>("/api/me/hype/verify", { reference }),

  adminConfig: () => api.get<Envelope<HypeConfig>>("/api/admin/hype/config"),
  adminSetConfig: (c: Partial<HypeConfig>) => api.patch<Envelope<HypeConfig>>("/api/admin/hype/config", c),
  adminReport: (q: { from?: string; to?: string; group?: "day" | "month" }) => api.get<Envelope<AdminHypeReportDTO>>("/api/admin/hype/report", q),
  adminStuckTopups: () => api.get<Envelope<AdminStuckTopupDTO[]>>("/api/admin/hype/topups"),
  adminRetryTopups: () => api.post<Envelope<{ checked: number; credited: number; stuck: AdminStuckTopupDTO[] }>>("/api/admin/hype/topups", {}),
  adminGrant: (userId: string, amount: number, note: string) => api.post<Envelope<{ balance: number }>>("/api/admin/hype/grant", { userId, amount, note }),
};
