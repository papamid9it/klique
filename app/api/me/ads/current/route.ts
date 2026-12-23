import { withApi } from "@/server/http/api";
import { myCurrentCampaign } from "@/server/services/ad-campaigns.service";

/**
 * Your ad for one event or community that's still going (Dec 2026): waiting for review, waiting for payment, booked
 * or running. The event page and the community menu show "See promotion" instead of "Promote" when there is one.
 *   GET /api/me/ads/current?event=<id>  or  ?community=<id>
 */
export const GET = withApi({ auth: "required" }, async ({ req, viewer }) => {
  const sp = req.nextUrl.searchParams;
  return myCurrentCampaign(viewer, { event: sp.get("event"), community: sp.get("community") });
});
