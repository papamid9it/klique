"use client";

import { CampaignService, type MyPromotion } from "@/app/services/CampaignService";
import { useApi } from "@/lib/hooks/useApi";

/**
 * Your ad for this event or community, if one is still going (Dec 2026): then the event page and the community menu
 * show "See promotion" (to it in Ads Manager) instead of "Promote". `null` while loading or when there's none.
 */
export function useMyPromotion(of: { event?: string; community?: string }, enabled: boolean): MyPromotion | null {
  const id = of.event ?? of.community ?? "";
  const { data } = useApi(enabled && id ? () => CampaignService.current(of) : null, [enabled, id], { key: `my-promotion:${of.event ? "e" : "c"}:${id}` });
  return data ?? null;
}

/** where "See promotion" goes: that ad, picked out in Ads Manager's list */
export const promotionHref = (p: MyPromotion) => `/ads?tab=ads&ad=${p.id}`;

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** a few words on where it is: "Waiting for review", "Ready to pay", "Starts 28 Dec", "Running · ends 30 Dec" */
export function promotionLine(p: MyPromotion, now = Date.now()): string {
  if (p.status === "pending") return "Waiting for review";
  if (p.status === "changes") return "Needs changes";
  if (p.status === "approved") return "Approved · ready to pay";
  if (p.startsAt && Date.parse(p.startsAt) > now) return `Starts ${day(p.startsAt)}`;
  return p.endsAt ? `Running · ends ${day(p.endsAt)}` : "Running";
}
