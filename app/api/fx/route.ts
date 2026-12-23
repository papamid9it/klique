import { withApi } from "@/server/http/api";
import { getFx, viewerCurrency } from "@/server/services/fx.service";
import { FX_CREDIT } from "@/lib/fx";

/**
 * Which money to show this person (Dec 2026, lib/fx): naira in Nigeria, dollars elsewhere (from where they're
 * connecting, else their profile), with the rate and the fixed dollar prices. Public: prices show signed out too.
 */
export const GET = withApi({ auth: "optional" }, async ({ viewer }) => {
  const fx = await getFx();
  const currency = await viewerCurrency(viewer);
  return { currency, nairaPerUsd: fx.nairaPerUsd, usd: fx.usd, credit: fx.source === "live" && fx.live?.from === "open.er-api.com" ? FX_CREDIT : null };
});
