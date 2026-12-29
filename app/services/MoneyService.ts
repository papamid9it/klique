export type PayoutMethodDTO = { payoutTo: "bank" | "crypto"; method: { bankName: string; accountName: string; bankCode: string; accountNumber: string } | null };
export type AccountLookupDTO = { status: "found"; accountName: string } | { status: "not_found" } | { status: "unavailable" };
import ApiClient from "@/app/ApiCore";
import type { MoneyConfig } from "@/lib/money";
import type { CommunityMoneyDTO, Envelope, PayoutDTO } from "@/lib/types";

const api = new ApiClient();

/** Community money and payouts (lib/money), and the admin side. */
export const MoneyService = {
  verify: (reference: string) => api.post<Envelope<{ paid: boolean; kind: "donation"; amount: number }>>("/api/payments/verify", { reference }),
  money: (slug: string) => api.get<Envelope<CommunityMoneyDTO>>(`/api/communities/${slug}/money`),
  /** the community's owner refunds one of its Hype payments (a shop unlock or a paid group), with a reason the buyer sees */
  refund: (slug: string, paymentId: string, reason: string, leaveGroup?: boolean) => api.post<Envelope<{ refunded: number }>>(`/api/communities/${slug}/money/refund`, { paymentId, reason, ...(leaveGroup ? { leaveGroup } : {}) }),
  banks: () => api.get<Envelope<{ code: string; name: string }[]>>("/api/banks"),
  /** your payout method for community money (one for all your communities) */
  payoutMethod: () => api.get<Envelope<PayoutMethodDTO>>("/api/me/payout-method"),
  /** whose account this is, as the bank has it ("unavailable": the bank can't be asked right now, so the name is typed) */
  resolveAccount: (bankCode: string, accountNumber: string) => api.get<Envelope<AccountLookupDTO>>("/api/me/payout-method/resolve", { bankCode, accountNumber }),
  setPayoutMethod: (input: { bankCode?: string; bankName?: string; accountNumber?: string; accountName?: string; network?: string; address?: string; agreeTerms?: boolean }) => api.put<Envelope<PayoutMethodDTO>>("/api/me/payout-method", input),
  requestPayout: (slug: string, input: { useSaved?: boolean; bankCode?: string; bankName?: string; accountNumber?: string; accountName?: string; network?: string; address?: string }) => api.post<Envelope<CommunityMoneyDTO>>(`/api/communities/${slug}/payouts`, input),

  adminPayouts: (status: "requested" | "paid" | "rejected" | "all", cursor?: string) => api.get<Envelope<PayoutDTO[]>>("/api/admin/payouts", { status, ...(cursor ? { cursor } : {}) }),
  decidePayout: (id: string, decision: "paid" | "rejected", input: { reference?: string; note?: string }) => api.post<Envelope<PayoutDTO>>(`/api/admin/payouts/${id}`, { decision, ...input }),
  config: () => api.get<Envelope<MoneyConfig>>("/api/admin/money/config"),
  setConfig: (c: Partial<MoneyConfig>) => api.put<Envelope<MoneyConfig>>("/api/admin/money/config", c),
};
