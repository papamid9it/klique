import { withApi } from "@/server/http/api";
import { shopSetting } from "@/server/services/shop-setting";
import type { LookDesign } from "@/lib/look-design";

/**
 * The shop looks made or changed in Admin → Shop (lib/look-design), for the website and the app to draw (Dec 2026):
 * so a new or changed look shows everywhere with no app update. Drafts stay out (only Admin sees them).
 */
export const GET = withApi({ auth: "none" }, async () => {
  const s = await shopSetting();
  const designs: Record<string, LookDesign> = Object.fromEntries(Object.entries(s.designs ?? {}).filter(([, d]) => !d.draft));
  return { designs };
});
