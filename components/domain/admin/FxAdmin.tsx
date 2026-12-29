"use client";

import { useState } from "react";
import ApiClient, { errorMessage } from "@/app/ApiCore";
import { SubscriptionService } from "@/app/services/SubscriptionService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { useApi, useNow } from "@/lib/hooks/useApi";
import { cleanUsd, FX_CREDIT, hypeUsd, type FxConfig } from "@/lib/fx";
import type { Envelope } from "@/lib/types";

const api = new ApiClient();

/**
 * Admin → Plans → Dollar prices (Dec 2026, lib/fx): people outside Nigeria see and pay US dollars. The rate is fetched
 * every day (or the admin types their own), and Lite, Pro and Hype have fixed dollar prices so they come out clean.
 */
/** the live rate counts as out of date after this many days (the daily fetch has failed since) */
const STALE_DAYS = 2;

export function FxAdmin() {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => api.get<Envelope<FxConfig>>("/api/admin/fx"), [], { key: "admin-fx" });
  const plans = useApi(() => SubscriptionService.adminConfig(), [], { key: "admin-plans" });
  const [draft, setDraft] = useState<{ override: string; lite: string; pro: string; hype100: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "fetch" | null>(null);
  const nowAt = useNow();
  if (loading && !data) return <Skeleton className="h-64 w-full rounded-card" />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  const d = draft ?? { override: data.override ? String(data.override) : "", lite: String(data.usd.lite), pro: String(data.usd.pro), hype100: String(data.usd.hype100) };
  const set = (k: keyof typeof d, v: string) => setDraft({ ...d, [k]: v.replace(/[^\d.]/g, "").slice(0, 10) });
  const overrideBad = !!d.override && !(Number(d.override) >= 100 && Number(d.override) <= 100_000);
  const rate = (!overrideBad && Number(d.override)) || data.live?.rate || data.nairaPerUsd;
  // how old the live rate in use is, in whole days, once it's over 2 (null: fresh, or an admin's own rate in use)
  const ageDays = data.source === "live" && data.live ? Math.floor(((nowAt ? +nowAt : +new Date(data.live.at)) - +new Date(data.live.at)) / 86_400_000) : null;
  const stale = ageDays !== null && ageDays >= STALE_DAYS ? ageDays : null;
  // the plans' naira prices (Admin → Plans above), for the suggestions
  const lite = plans.data?.prices.lite ?? 2000;
  const pro = plans.data?.prices.pro ?? 5000;
  const usd = { lite: Number(d.lite) || 0, pro: Number(d.pro) || 0, hype100: Number(d.hype100) || 0 };

  async function save() {
    setBusy("save");
    try {
      const res = await api.put<Envelope<FxConfig>>("/api/admin/fx", { override: d.override ? Number(d.override) : null, usd });
      setData(res.data);
      setDraft(null);
      toast("Dollar prices saved", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }
  async function fetchNow() {
    setBusy("fetch");
    try {
      const res = await api.post<Envelope<{ rate: number | null; kept: boolean; fx: FxConfig }>>("/api/admin/fx");
      setData(res.data.fx);
      toast(res.data.rate ? (res.data.kept ? `Today's rate ₦${res.data.rate} moved too far, so the last one was kept.` : `Rate updated: ₦${res.data.rate} for $1`) : "Couldn't reach the rate sites. The last rate is kept.", res.data.rate && !res.data.kept ? "success" : "error");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-4 rounded-card border border-line bg-surface p-4">
      <div>
        <h3 className="text-base font-semibold">Dollar prices</h3>
        <p className="text-sm text-ink-muted">People in Nigeria see and pay naira. Everyone else sees and pays US dollars, through Flutterwave. Lite, Pro and Hype use the fixed prices below; everything else (ads, the shop, earnings, payouts) uses the rate.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="rounded-control border border-line bg-raised p-3 text-sm">
          <p className="text-ink-muted">In use now</p>
          <p className="text-lg font-semibold">₦{data.nairaPerUsd.toLocaleString("en-NG")} = $1</p>
          <p className="text-xs text-ink-muted">
            {data.source === "admin" ? "Your own rate" : data.source === "live" ? `Live, from ${data.live?.from}, ${new Date(data.live!.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "Not fetched yet: the starting rate"}
          </p>
          {/* the live sources failing for days (Dec 2026): the last good rate goes on being used, so say how old it is */}
          {stale !== null ? (
            <p className="mt-2 rounded-control bg-danger/10 px-2 py-1.5 text-xs font-semibold text-danger">
              This rate is {stale} days old: the daily fetch hasn&apos;t worked since. Everyone abroad is still being charged at ₦{data.nairaPerUsd.toLocaleString("en-NG")} = $1. Set your own rate below if it&apos;s moved.
            </p>
          ) : null}
        </div>
        <TextField label="Your own rate (₦ for $1)" hint="Empty: use the live rate, fetched every day." error={overrideBad ? "Between ₦100 and ₦100,000" : undefined} value={d.override} onChange={(e) => set("override", e.target.value)} inputMode="decimal" placeholder={data.live ? String(data.live.rate) : "1400"} />
        <Button onClick={() => void fetchNow()} loading={busy === "fetch"}>
          Fetch today&apos;s rate
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Lite, a month ($)" value={d.lite} onChange={(e) => set("lite", e.target.value)} inputMode="decimal" hint={`₦${lite.toLocaleString("en-NG")} is $${(lite / rate).toFixed(2)} at the rate`} />
        <TextField label="Pro, a month ($)" value={d.pro} onChange={(e) => set("pro", e.target.value)} inputMode="decimal" hint={`₦${pro.toLocaleString("en-NG")} is $${(pro / rate).toFixed(2)} at the rate`} />
        <TextField label="100 Hype ($)" value={d.hype100} onChange={(e) => set("hype100", e.target.value)} inputMode="decimal" hint={`Packs scale from it: 500 Hype is $${hypeUsd(500, usd).toFixed(2)}`} />
      </div>
      <p className="text-xs text-ink-muted">
        Suggested at today&apos;s rate: Lite ${cleanUsd(lite / rate).toFixed(2)}, Pro ${cleanUsd(pro / rate).toFixed(2)}, 100 Hype ${cleanUsd(1000 / rate).toFixed(2)}. Prices end in .49 or .99. Live rates: {FX_CREDIT}.
      </p>
      <div className="flex justify-end gap-2">
        {draft && <Button onClick={() => setDraft(null)}>Undo changes</Button>}
        <Button variant="primary" loading={busy === "save"} disabled={!draft || overrideBad || !(usd.lite >= 0.29 && usd.pro >= 0.29 && usd.hype100 >= 0.29)} onClick={() => void save()}>
          Save dollar prices
        </Button>
      </div>
    </section>
  );
}
