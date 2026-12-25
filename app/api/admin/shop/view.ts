import { SHOP_TRIAL_DAYS, lookOffers, lookPrices, shopSetting, storageCaps } from "@/server/services/shop-setting";
import type { AdminShopDTO } from "@/lib/types";

/** Admin → Shop: everything the page shows, with every look's design (drafts too) */
export const view = async (): Promise<AdminShopDTO> => {
  const s = await shopSetting();
  return { needsPro: s.needsPro, trialDays: s.trialDays ?? SHOP_TRIAL_DAYS, looks: lookOffers(s), partPrices: lookPrices(s).part, storage: storageCaps(s), designs: s.designs ?? {} };
};
