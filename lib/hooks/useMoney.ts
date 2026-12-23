"use client";

import { useSyncExternalStore } from "react";
import ApiClient from "@/app/ApiCore";
import { useApi } from "@/lib/hooks/useApi";
import { DEFAULT_NAIRA_PER_USD, DEFAULT_USD_PRICES, cleanUsd, formatMoney, hypeUsd, showNaira, type Currency, type UsdPrices } from "@/lib/fx";
import type { Envelope } from "@/lib/types";

type Fx = { currency: Currency; nairaPerUsd: number; usd: UsdPrices; credit: string | null };
const api = new ApiClient();

/** the currency the server stamped on this browser (proxy.ts, from where the request came from) */
const cookieCurrency = (): Currency | null => {
  const m = /(?:^|;\s*)klique_cur=(NGN|USD)\b/.exec(typeof document === "undefined" ? "" : document.cookie);
  return (m?.[1] as Currency | undefined) ?? null;
};
const noSubscribe = () => () => {};

/**
 * Money in this person's currency (Dec 2026, lib/fx): naira in Nigeria, US dollars elsewhere. Plans and Hype use
 * their fixed dollar prices; anything else is the naira at today's rate. The currency comes from a cookie the server
 * sets (so the first paint is already right); until it's known, prices show "…" rather than the wrong currency.
 */
export function useMoney() {
  const { data } = useApi(() => api.get<Envelope<Fx>>("/api/fx", undefined, { ttl: 300 }), [], { key: "fx" });
  // read before the first paint on the browser; on the server (and the static shell) it's unknown
  const stamped = useSyncExternalStore(noSubscribe, cookieCurrency, () => null);
  const currency: Currency | null = data?.currency ?? stamped;
  const fx = { nairaPerUsd: data?.nairaPerUsd ?? DEFAULT_NAIRA_PER_USD, usd: data?.usd ?? DEFAULT_USD_PRICES, credit: data?.credit ?? null };
  const usd = currency === "USD";
  const wait = "…";
  return {
    currency: currency ?? "NGN",
    /** known yet (from the cookie or the server)? */
    known: currency !== null,
    usd,
    rate: fx.nairaPerUsd,
    /** "Rates by ExchangeRate-API" when the live rate is theirs (show it small near dollar conversions) */
    credit: usd ? fx.credit : null,
    /** any naira amount: as it is, or in dollars at the rate */
    naira: (n: number) => (currency ? showNaira(n, currency, fx.nairaPerUsd) : wait),
    /** Lite or Pro, a month */
    plan: (plan: "lite" | "pro", naira: number) => (!currency ? wait : usd ? formatMoney(fx.usd[plan], "USD") : formatMoney(naira, "NGN")),
    /** this much Hype, bought for this many naira */
    hype: (hype: number, naira: number) => (!currency ? wait : usd ? formatMoney(hypeUsd(hype, fx.usd), "USD") : formatMoney(naira, "NGN")),
    /** what a checkout of this naira price asks for (ads: rounded up to a clean price) */
    checkout: (naira: number) => (!currency ? wait : usd ? formatMoney(cleanUsd(naira / fx.nairaPerUsd), "USD") : formatMoney(naira, "NGN")),
  };
}
