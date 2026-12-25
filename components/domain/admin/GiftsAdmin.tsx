"use client";

import { useEffect, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { GiftService } from "@/app/services/GiftService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import type { GiftConfig } from "@/lib/gifts";
import { useApi } from "@/lib/hooks/useApi";
import type { AdminStuckTopupDTO } from "@/lib/types";
import { Badge, Panel, StatCard } from "./AdminParts";

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
const day = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const PLATFORM = { web: "Website (Paystack)", apple: "iPhone (Apple)", google: "Android (Google)" } as const;

/** Top-ups that may be paid without their Hype yet: shown only when there are some, with a button to check them now. */
function StuckTopups() {
  const toast = useToast();
  const { data, setData } = useApi(() => GiftService.adminStuckTopups(), []);
  const [busy, setBusy] = useState(false);
  if (!data?.length) return null;
  async function retry() {
    setBusy(true);
    try {
      const res = await GiftService.adminRetryTopups();
      setData(res.data.stuck);
      toast(res.data.credited ? `${res.data.credited} credited` : "Nothing new was paid", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel
      title={`Top-ups not credited yet (${data.length})`}
      action={
        <Button size="sm" loading={busy} onClick={() => void retry()}>
          Check again
        </Button>
      }
    >
      <ul className="divide-y divide-line text-sm">
        {data.map((t: AdminStuckTopupDTO) => (
          <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
            <span className="font-semibold">{t.user ? `${t.user.displayName} @${t.user.handle}` : "Deleted account"}</span>
            <span>
              {t.hype.toLocaleString("en-NG")} Hype · {naira(t.amount)}
            </span>
            <span className="text-ink-muted">{PLATFORM[t.platform]}</span>
            <Badge>Paid, Hype missing</Badge>
            <span className="ml-auto font-mono text-xs text-ink-muted">
              {t.reference} · {day(t.createdAt)}
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t border-line px-4 py-2.5 text-xs text-ink-muted">Checked again every day too, along with website checkouts that never got an answer from Paystack.</p>
    </Panel>
  );
}

export function GiftsDashboard() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [group, setGroup] = useState<"day" | "month">("day");
  const q = { from: from || undefined, to: to || undefined, group };
  const { data, loading, error, reload } = useApi(() => GiftService.adminReport(q), [from, to, group], { keepPrevious: true });
  const csv = (kind: "purchases" | "sends") => `/api/admin/gifts/report?${new URLSearchParams({ csv: kind, ...(from ? { from } : {}), ...(to ? { to } : {}) })}`;
  const max = Math.max(1, ...(data?.bought.series.map((s) => s.amount) ?? [1]));
  return (
    <div className="space-y-5">
      <StuckTopups />
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[13px]">
          <span className="mb-1 block font-medium">From</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 rounded-control border border-line bg-surface px-2" />
        </label>
        <label className="text-[13px]">
          <span className="mb-1 block font-medium">To</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-control border border-line bg-surface px-2" />
        </label>
        <label className="text-[13px]">
          <span className="mb-1 block font-medium">Group by</span>
          <select value={group} onChange={(e) => setGroup(e.target.value as "day" | "month")} className="h-9 rounded-control border border-line bg-surface px-2">
            <option value="day">Day</option>
            <option value="month">Month</option>
          </select>
        </label>
        <div className="ml-auto flex gap-2">
          <Button size="sm" href={csv("purchases")}>
            <Icon name="download" size={14} /> Purchases CSV
          </Button>
        </div>
      </div>
      {loading && !data ? (
        <Skeleton className="h-72 w-full rounded-card" />
      ) : error || !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon="coin" label="Hype bought" value={naira(data.bought.total.amount)} hint={`${data.bought.total.count} purchases · ${data.bought.total.hype.toLocaleString("en-NG")} Hype`} />
          </div>
          <Panel title="By platform">
            <ul className="divide-y divide-line">
              {data.bought.byPlatform.map((p) => (
                <li key={p.platform} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="w-44 font-medium">{PLATFORM[p.platform]}</span>
                  <span className="font-mono tabular-nums">{naira(p.amount)}</span>
                  <span className="text-ink-muted">{p.count} purchases</span>
                  <span className="text-ink-muted">store fees {naira(p.fees)}</span>
                  <span className="ml-auto font-mono text-ink-muted tabular-nums">net {naira(p.amount - p.fees)}</span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title={`Hype bought, by ${group}`}>
            {data.bought.series.length === 0 ? (
              <p className="px-4 py-3 text-sm text-ink-muted">Nothing in this range.</p>
            ) : (
              <ul className="space-y-1 px-4 py-3">
                {data.bought.series.map((s) => (
                  <li key={s.period} className="flex items-center gap-3 text-[13px]">
                    <span className="w-24 font-mono text-ink-muted">{s.period}</span>
                    <span className="h-3 rounded-full bg-accent" style={{ width: `${Math.max(2, (s.amount / max) * 60)}%` }} />
                    <span className="font-mono tabular-nums">{naira(s.amount)}</span>
                    <span className="text-ink-muted">({s.count})</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Who bought Hype">
            {data.purchases.length === 0 ? (
              <p className="px-4 py-3 text-sm text-ink-muted">No purchases in this range.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="text-ink-muted">
                    <tr>
                      {["When", "Who", "Where", "Pack", "Hype", "Paid", "Store fee", "Reference"].map((h) => (
                        <th key={h} className="px-3 py-2 font-medium">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.purchases.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2 whitespace-nowrap">{day(p.paidAt)}</td>
                        <td className="px-3 py-2">@{p.user.handle}</td>
                        <td className="px-3 py-2">{p.platform}{p.test && <Badge tone="bad">test</Badge>}</td>
                        <td className="px-3 py-2">{p.pack}</td>
                        <td className="px-3 py-2 font-mono">{p.hype.toLocaleString("en-NG")}</td>
                        <td className="px-3 py-2 font-mono">{naira(p.amount)}</td>
                        <td className="px-3 py-2 font-mono">{naira(p.storeFee)}</td>
                        <td className="max-w-48 truncate px-3 py-2 font-mono text-ink-muted">{p.reference}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

/** Admin → Hype → Settings: the top-up packs and store fees. Awards were removed (Dec 2026). */
export function GiftsSettings() {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => GiftService.adminConfig(), []);
  const [draft, setDraft] = useState<GiftConfig | null>(null);
  useEffect(() => {
    if (data) setDraft(data);
  }, [data]);
  const [busy, setBusy] = useState(false);
  if (loading && !data) return <Skeleton className="h-72 w-full rounded-card" />;
  if (error || !data || !draft) return <ErrorState message={error} onRetry={reload} />;
  const num = (v: string) => Math.round(Number(v.replace(/[^\d]/g, "")) || 0);
  async function save() {
    setBusy(true);
    try {
      const res = await GiftService.adminSetConfig(draft!);
      setData(res.data);
      toast("Saved", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="max-w-2xl space-y-5">
      <TextField maxLength={200} label="Website packs (₦, comma separated)" value={draft.webPacks.join(", ")} onChange={(e) => setDraft({ ...draft, webPacks: e.target.value.split(",").map((x) => num(x)).filter((x) => x > 0) })} hint="Any amount up to ₦500,000 can also be typed in." />
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">Phone app packs (must match App Store Connect and Play Console)</legend>
        <p className="text-xs text-ink-muted">Add each pack&apos;s US dollar price from Play Console, for your records.</p>
        {draft.storePacks.map((p, i) => (
          <div key={p.productId} className="flex flex-wrap items-end gap-2">
            <span className="w-28 font-mono text-[13px]">{p.productId}</span>
            <div className="w-28">
              <TextField label="Hype" value={String(p.hype)} readOnly />
            </div>
            <div className="w-36">
              <TextField label="Store price (₦)" inputMode="numeric" value={String(p.price)} onChange={(e) => setDraft({ ...draft, storePacks: draft.storePacks.map((x, k) => (k === i ? { ...x, price: num(e.target.value) } : x)) })} hint={`web: ₦${(p.hype * 10).toLocaleString("en-NG")}`} />
            </div>
            <div className="w-32">
              {/* Play Console's US dollar price, for records */}
              <TextField label="Play price ($)" inputMode="decimal" value={p.usd ? String(p.usd) : ""} placeholder="e.g. 8.99" onChange={(e) => setDraft({ ...draft, storePacks: draft.storePacks.map((x, k) => (k === i ? { ...x, usd: Number(e.target.value.replace(/[^\d.]/g, "")) || undefined } : x)) })} hint={p.usd ? `₦${Math.round(p.price / p.usd).toLocaleString("en-NG")} = $1` : "Play Console, USD"} />
            </div>
          </div>
        ))}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Apple keeps (%)" inputMode="numeric" value={String(draft.storeFeePercent.apple)} onChange={(e) => setDraft({ ...draft, storeFeePercent: { ...draft.storeFeePercent, apple: Math.min(50, num(e.target.value)) } })} />
        <TextField label="Google keeps (%)" inputMode="numeric" value={String(draft.storeFeePercent.google)} onChange={(e) => setDraft({ ...draft, storeFeePercent: { ...draft.storeFeePercent, google: Math.min(50, num(e.target.value)) } })} />
      </div>
      <Button variant="primary" loading={busy} onClick={() => void save()}>
        Save settings
      </Button>
    </div>
  );
}
